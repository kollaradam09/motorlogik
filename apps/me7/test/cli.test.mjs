// The shared map engine, log summaries, the motorlogik-me7 command line and the MCP server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const maps = require("../build/core/maps.js");
const ops = require("../build/core/ops.js");
const { parseLog, summarize } = require("../build/core/logs.js");
const { engineAt, SIM_ECU } = require("../build/kline/simengine.js");
const { parseEcu } = require("../build/kline/ecufile.js");
const { csvHead, csvRow, pickVars } = require("../build/kline/logger.js");

const dir = mkdtempSync(join(tmpdir(), "me7ai-"));
const stock = join(dir, "stock.bin");
writeFileSync(stock, maps.stockImage());
const CLI = join(import.meta.dirname, "../build/cli/motorlogik-me7.js");
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });

test("maps decode with axes", async () => {
  assert.equal((await ops.info(stock)).maps.source, "verified");
  const m = await ops.getMap(stock, "ldrxn");
  assert.equal(m.name, "LDRXN");
  assert.equal(m.rows, 1);
  assert.equal(m.values[0].length, 16);
  assert.equal(m.x.values.length, 16);
  assert.ok(m.x.values[0] < m.x.values[15]);
  await assert.rejects(ops.getMap(stock, "LDRX"), /Did you mean LDRXN/);
});

test("edits go to a new file and only change what was asked", async () => {
  const out = join(dir, "edit.bin");
  await assert.rejects(ops.editFile(stock, stock, [{ map: "LDRXN", set: 100 }]), /new file/);
  const r = await ops.editFile(stock, out, [{ map: "LDRXN", cells: [{ row: 1, col: 16, value: 200 }] }]);
  assert.equal(r.results[0].changed.length, 1);
  assert.match(r.warning, /Checksums are NOT fixed/);
  assert.ok(Math.abs((await ops.getMap(out, "LDRXN")).values[0][15] - 200) < 0.03);
  const d = await ops.compareFiles(stock, out);
  assert.deepEqual(d.maps.map(m => [m.name, m.cells]), [["LDRXN", 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  assert.deepEqual([...readFileSync(stock)].slice(0, 16), [...maps.stockImage()].slice(0, 16));
  await assert.rejects(ops.editFile(stock, out, [{ map: "LDRXN", cells: [{ row: 2, col: 1, value: 1 }] }]), /outside it/);
  const big = await ops.editFile(stock, out, [{ map: "LDRXN", set: 1e9 }]);
  assert.equal(big.clamped.length, 16);
});

test("files that aren't a full 512 KB or 1 MB read are refused", async () => {
  for (const n of [512, 256 * 1024, 768 * 1024, 2 * 1024 * 1024]) {
    const f = join(dir, `size${n}.bin`);
    writeFileSync(f, new Uint8Array(n));
    await assert.rejects(ops.info(f), /512 KB \(524,288 bytes\) or 1 MB \(1,048,576 bytes\)/);
  }
});

test("512 KB reads open: identified by their text, maps only where checks agree", async () => {
  // A made-up 29F400 image: the numbers sit elsewhere than in the 1 MB 8N0906018BH, as in real early 1.8T reads.
  const img = new Uint8Array(0x80000).fill(0xff);
  const put = (at, s) => img.set(Buffer.from(s, "latin1"), at);
  put(0x1447f, "0261206580"); put(0x14489, "1037352756"); put(0x156c6, "06A906032AC");
  const f = join(dir, "small512.bin");
  writeFileSync(f, img);
  const i = maps.binInfo(img);
  assert.equal(i.full, true);
  assert.equal(i.software, "1037352756");
  assert.equal(i.partNumber, "06A906032AC");
  assert.equal(i.known, false);
  const r = await ops.info(f);
  assert.equal(r.maps.source, "auto");
  assert.equal(r.maps.found, 0, "no code to confirm anything, so no map is shown");
  // A definition's map past 512 KB is left out of a 512 KB read, and one inside it is kept.
  const model = { schema: "xdfkit-model/1", categories: [], objects: [
    { id: "INSIDE", key: "INSIDE", address: "0x7FF00", shape: "value", data: { bits: 8, endian: "little", signed: false }, value: { conversion: { factor: 1, offset: 0 }, units: "" } },
    { id: "PAST", key: "PAST", address: "0x9C000", shape: "value", data: { bits: 8, endian: "little", signed: false }, value: { conversion: { factor: 1, offset: 0 }, units: "" } },
  ] };
  const cat = maps.importedCatalog(model, "t.json", img.length);
  assert.deepEqual(cat.maps.map(m => m.n), ["INSIDE"]);
  assert.deepEqual(cat.skipped.map(m => m.n), ["PAST"]);
  assert.equal(maps.importedCatalog(model, "t.json").maps.length, 2, "a 1 MB read keeps both");
  assert.throws(() => maps.importedCatalog({ ...model, objects: model.objects.slice(1) }, "t.json", img.length), /inside a 512 KB file/);
});

test("software Motorlogik ME7 hasn't checked: only confirmed maps, the rest refused with a reason", async () => {
  // The built-in image with another software number and one map moved by 0x40: the stock bytes still
  // find maps, but there's no code to confirm them, so nothing should pass two checks.
  const img = maps.stockImage();
  img.set(Buffer.from("1037369999"), 0x183c8);
  const f = join(dir, "other.bin");
  writeFileSync(f, img);
  process.env.ME7INFO = "none"; // keep the test independent of the bundled tool
  const i = await ops.info(f);
  assert.equal(i.software, "1037369999");
  assert.equal(i.maps.source, "auto");
  assert.equal(i.maps.found + i.maps.missing.length, maps.allMaps().length);
  for (const x of i.maps.missing) assert.ok(x.why.length > 0);
  const lost = i.maps.missing[0].n;
  await assert.rejects(ops.getMap(f, lost), /couldn't confirm/);
  await assert.rejects(ops.editFile(f, join(dir, "o.bin"), [{ map: lost, set: 1 }]), /couldn't confirm/);
  delete process.env.ME7INFO;
});

test("a definition in xdfkit's model becomes maps; builtin names keep their notes", () => {
  const { me7FromModel } = require("../build/core/me7detect.js");
  const model = { categories: [{ id: 1, name: "Extra" }], objects: [
    { id: "LDRXN", shape: "1d", cols: 16, address: "0x1eab4", data: { bits: 16, endian: "little" }, value: { conversion: { factor: 0.0234375, offset: 0 }, units: "%" },
      x: { source: "image", address: "0x1ea94", data: { bits: 16 }, value: { conversion: { factor: 0.25, offset: 0 }, units: "U/min" } } },
    { id: "NEWMAP", shape: "value", address: "0x10000", data: { bits: 8 }, value: { conversion: { factor: 1, offset: 0 } }, categories: [1] },
    { id: "BIG", shape: "value", address: "0x10002", data: { bits: 32 }, value: { conversion: { factor: 1, offset: 0 } } },
  ] };
  const r = me7FromModel(model, maps.allMaps());
  assert.deepEqual(r.maps.map(m => m.n), ["LDRXN", "NEWMAP"]);
  assert.equal(r.maps[0].p, maps.findMap("LDRXN").p);
  assert.equal(r.maps[0].a, 0x1eab4);
  assert.equal(r.maps[0].x.a, 0x1ea94);
  assert.equal(r.maps[1].c, "Extra");
  assert.deepEqual(r.skipped.map(s => s.n), ["BIG"]);
});

test("MAP sensor scaling: stock matches Bosch curve 1, a 3 bar part rescales, the ECU's ceiling is reported", async () => {
  const sensor = require("../build/core/sensor.js");
  const img = maps.stockImage();
  const noCode = join(dir, "nocode.bin"), withCode = join(dir, "sensor.bin"), out = join(dir, "sensor437.bin");
  writeFileSync(noCode, img);
  assert.throws(() => ops.sensorInfo(noCode), /sensor routine/);
  for (const [a, hex] of maps.sensorCode().code) img.set(Buffer.from(hex, "hex"), a);
  writeFileSync(withCode, img);
  const now = ops.sensorInfo(withCode);
  assert.equal(now.now.rawGain, 34624);
  assert.equal(now.now.rawOffset, -420);
  assert.ok(Math.abs(now.now.readsAt040V - 200) < 0.5 && Math.abs(now.now.readsAt465V - 2500) < 1);
  assert.ok(now.now.matches.includes("0 261 230 042"));
  assert.ok(Math.abs(now.ecuCeilingHpa - 2559.96) < 0.01);
  const plan = ops.sensorInfo(withCode, "0281002437").plan;
  assert.deepEqual([plan.scaling.rawGain, plan.scaling.rawOffset], [42165, -1626]);
  assert.equal(plan.range.capped, true);
  assert.throws(() => ops.setSensor(withCode, withCode, "437"), /new file/);
  const w = ops.setSensor(withCode, out, "437");
  assert.match(w.warning, /Checksums are NOT fixed/);
  assert.deepEqual(ops.sensorInfo(out).now.matches, ["0 281 002 437"]);
  assert.deepEqual((await ops.compareFiles(withCode, out)).maps.map(m => m.name).sort(), ["DSLGRAD", "DSLOFS"]);
  const ds = ops.sensorInfo(withCode, "50:0.5,400:4.5").plan;   // 0 281 002 257's printed formula, as end points
  assert.deepEqual([ds.scaling.gain, ds.scaling.offset], [875, 62.5]);
  assert.throws(() => sensor.curveFrom("999"), /No sensor/);
  assert.throws(() => sensor.scalingFor({ p1: 0, u1: 0, p2: 600, u2: 0.5 }), /DSLGRAD holds/);
  const r = run("sensor", withCode, "437");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /658\.828 hPa\/V/);
});

function simLog(from, to, step) {
  const { use } = pickVars(parseEcu(SIM_ECU).measurements);
  let csv = csvHead(use);
  for (let t = from; t < to; t += step) { const p = engineAt(t); csv += csvRow(t - from, use.map(m => p[m.name])); }
  return csv;
}
test("a log with a pull is summarised", () => {
  const s = summarize(parseLog(simLog(0, 24, 0.1)));
  assert.ok(s.wot && s.wot.rpmTo > 6500);
  assert.ok(s.stats.boost.max > 1.1);
  assert.ok(s.findings.some(f => /knock retard at full throttle, up to 2\.3/.test(f.text)));
  assert.ok(s.findings.some(f => f.level === "ok" && /lambda/.test(f.text)));
});
test("a log without full throttle says so", () => {
  const s = summarize(parseLog(simLog(0, 4, 0.2)));
  assert.equal(s.wot, null);
  assert.ok(s.findings.some(f => /No full-throttle stretch/.test(f.text)));
});

test("command line", () => {
  let r = run("maps", "Fuel", "--json");
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).some(m => m.name === "KRKTE"));
  r = run("map", stock, "KRKTE");
  assert.match(r.stdout, /KRKTE: Injector size constant/);
  r = run("set", stock, "KRKTE", "--scale", "0.9", "-o", join(dir, "k.bin"));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 cell changed/);
  r = run("set", stock, "LDRXN", "3,2=1", "-o", join(dir, "x.bin"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside it/);
  assert.equal(run("bogus").status, 2);
});

test("command line talks to the simulated ECU", { timeout: 20000 }, () => {
  const r = run("ecu", "dtc", "--port", "sim");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /P1555/);
  const n = run("ecu", "id");
  assert.equal(n.status, 1);
  assert.match(n.stderr, /port/);
});

test("MCP server: handshake, tools, calls and errors", { timeout: 20000 }, async () => {
  const p = spawn(process.execPath, [CLI, "mcp"], { stdio: ["pipe", "pipe", "pipe"] });
  const got = new Map();
  let buf = "";
  p.stdout.on("data", d => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id != null) got.set(m.id, m); } });
  const ask = (id, method, params) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  const wait = id => new Promise((res, rej) => { const t0 = Date.now(); const f = () => got.has(id) ? res(got.get(id)) : Date.now() - t0 > 15000 ? rej(new Error("no reply " + id)) : setTimeout(f, 20); f(); });
  ask(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal((await wait(1)).result.protocolVersion, "2025-03-26");
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  ask(2, "tools/list", {});
  const tools = (await wait(2)).result.tools;
  assert.ok(tools.some(t => t.name === "map_sensor"));
  assert.ok(tools.length >= 12 && tools.every(t => t.inputSchema?.type === "object" && t.description));
  assert.ok(!tools.some(t => /write_flash|flash_write/.test(t.name)), "no tool writes the ECU");
  ask(3, "tools/call", { name: "read_map", arguments: { file: stock, map: "LDRXN" } });
  assert.match((await wait(3)).result.content[0].text, /^LDRXN: Max load/);
  ask(4, "tools/call", { name: "edit_map", arguments: { input: stock, output: stock, map: "LDRXN", set: 1 } });
  const e = (await wait(4)).result;
  assert.equal(e.isError, true);
  ask(5, "tools/call", { name: "ecu_read_faults", arguments: { port: "sim" } });
  assert.match((await wait(5)).result.content[0].text, /P1555/);
  ask(6, "no/such", {});
  assert.equal((await wait(6)).error.code, -32601);
  p.stdin.end();
  await new Promise(r => p.on("close", r));
});
