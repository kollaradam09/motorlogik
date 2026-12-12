// Identification, definitions, the shared map engine, the motorlogik-edc15 command line and the MCP server.
// Every image here is synthetic: 0xFF filled, with made-up identification strings planted in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const maps = require("../build/core/maps.js");
const ops = require("../build/core/ops.js");
const { toolPath } = require("../build/core/tools.js");
const { fromModel } = require("../build/core/defmodel.js");
const ident = require("../build/core/ident.js");

const dir = mkdtempSync(join(tmpdir(), "edc15ai-"));
const CLI = join(import.meta.dirname, "../build/cli/motorlogik-edc15.js");
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
const KB = 1024;

/** A 0xFF image of `size` bytes with ASCII strings planted at the given offsets. */
function image(size, strings = {}) {
  const u = new Uint8Array(size).fill(0xff);
  for (const [at, s] of Object.entries(strings)) u.set(Buffer.from(s, "latin1"), +at);
  return u;
}
// Where the test definition puts its map (see XDF below): axes at 0x40000 and 0x40008, values at 0x40010.
function withTestMap(u) {
  const dv = new DataView(u.buffer);
  [1000, 2000, 3000, 4000].forEach((v, i) => dv.setUint16(0x40000 + i * 2, v, true));
  [1000, 2000, 3000].forEach((v, i) => dv.setUint16(0x40008 + i * 2, v, true));
  for (let i = 0; i < 12; i++) dv.setUint16(0x40010 + i * 2, 1000 + i * 100, true);   // 10.00 … 21.00 mg/stroke
  return u;
}
const VAG = { 0x10000: "038906019KG  ", 0x10020: "0281001234", 0x10040: "1037351234" };
const read = join(dir, "read.bin");
writeFileSync(read, withTestMap(image(512 * KB, VAG)));

// A tiny TunerPro XDF: one 4 x 3 map, 16-bit little endian, x 1 and y/z 0.01.
const XDF = `<?xml version="1.0" encoding="UTF-8"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle>Motorlogik EDC15 test definition</deftitle>
    <BASEOFFSET offset="0" subtract="0" />
    <DEFAULTS datasizeinbits="16" sigdigits="2" outputtype="1" signed="0" lsbfirst="1" float="0" />
    <REGION type="0xFFFFFFFF" startaddress="0x0" size="0x80000" regionflags="0x0" name="Binary File" desc="" />
    <CATEGORY index="0x0" name="Test" />
  </XDFHEADER>
  <XDFTABLE uniqueid="0x100" flags="0x0">
    <title>TESTMAP</title>
    <description>Synthetic 4 x 3 test map</description>
    <CATEGORYMEM index="0" category="1" />
    <XDFAXIS id="x" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x40000" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
      <units>rpm</units><indexcount>4</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="y" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x40008" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
      <units>mg/stroke</units><indexcount>3</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X*0.01"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="z">
      <EMBEDDEDDATA mmedaddress="0x40010" mmedelementsizebits="16" mmedrowcount="3" mmedcolcount="4" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
      <units>mg/stroke</units><decimalpl>2</decimalpl><min>0.000000</min><max>655.350000</max><outputtype>1</outputtype>
      <MATH equation="X*0.01"><VAR id="X" /></MATH>
    </XDFAXIS>
  </XDFTABLE>
</XDFFORMAT>
`;
const def = join(dir, "test.xdf");
writeFileSync(def, XDF);
const haveXdfkit = (() => { try { return existsSync(toolPath()); } catch { return false; } })();
const needsXdfkit = haveXdfkit ? {} : { skip: "xdfkit isn't in resources/tools (run pnpm tools)" };

/* ---------- identification ---------- */

test("a VAG EDC15 read is identified by searching, wherever the numbers sit", () => {
  for (const at of [0x100, 0x5432, 0x7ff00]) {
    const u = image(512 * KB, { [at]: "045906019G", [at + 0x20]: "0281010092", [at + 0x40]: "1037360001" });
    const i = maps.binInfo(u);
    assert.deepEqual([i.partNumber, i.hardware, i.software, i.vag, i.petrol], ["045906019G", "0281010092", "1037360001", true, false]);
    assert.deepEqual(maps.identWarnings(i), []);
  }
  const v6 = maps.binInfo(image(512 * KB, { 0x2000: "8E0907401D", 0x2100: "0281001234" }));
  assert.equal(v6.partNumber, "8E0907401D");
  assert.equal(v6.vag, true);
});

test("numbers that aren't there are reported as not found, never guessed", () => {
  const i = maps.binInfo(image(512 * KB));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.vag, i.petrol], ["", "", "", false, false]);
  assert.deepEqual(maps.identWarnings(i), [ident.NOT_VAG]);
  assert.match(ident.NOT_VAG, /doesn't look like a VAG EDC15 read/);
});

test("the software number falls back to the ten-digit number next to the hardware number", () => {
  const i = maps.binInfo(image(512 * KB, { 0x3000: "038906012FB", 0x3100: "0281001234 2345678901" }));
  assert.equal(i.software, "2345678901");
  assert.equal(i.softwareFrom, "next to the hardware number");
});

test("diesel hardware numbers: 02810[01]… preferred, digits before a hit rule it out", () => {
  const i = maps.binInfo(image(512 * KB, { 0x100: "038906019KG", 0x200: "0281123456", 0x300: "0281001234" }));
  assert.equal(i.hardware, "0281001234");
  const j = maps.binInfo(image(512 * KB, { 0x100: "038906019KG", 0x200: "10281037354" }));
  assert.equal(j.hardware, "");
});

test("a petrol (Motronic) read is flagged", () => {
  const p = maps.binInfo(image(1024 * KB, { 0x100: "06A906032HN", 0x200: "0261204123", 0x300: "50281037354" }));
  assert.equal(p.hardware, "");
  assert.equal(p.petrol, true);
  assert.deepEqual(maps.identWarnings(p), [ident.PETROL]);
  const me7 = maps.binInfo(image(512 * KB, { 0x100: "ME7.5" }));
  assert.equal(me7.petrol, true);
  assert.deepEqual(maps.identWarnings(me7), [ident.PETROL, ident.NOT_VAG]);
});

test("512 KB is typical, 256 KB and 1 MB are accepted, other sizes are refused clearly", async () => {
  for (const kb of [256, 512, 1024]) {
    const f = join(dir, `size${kb}.bin`);
    writeFileSync(f, image(kb * KB, VAG));
    assert.equal((await ops.info(f)).sizeKB, kb);
  }
  const odd = join(dir, "odd.bin");
  writeFileSync(odd, image(300 * KB, VAG));
  await assert.rejects(ops.info(odd), /524,288 bytes/);
  const r = run("info", odd);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /256 KB and 1 MB/);
});

test("info without a definition lists the maps found in the file; files without a VAG number still open, with a warning", async () => {
  const i = await ops.info(read);
  assert.equal(i.needsDefinition, true);
  assert.deepEqual([i.maps.source, i.maps.found, i.maps.definition], ["found", 0, null]);
  assert.equal(i.warning, undefined);
  assert.match(i.note, /needs the definition for this file.s software/);   // nothing found: say what to do
  const other = join(dir, "other.bin");
  writeFileSync(other, image(512 * KB, { 0x100: "0281001234", 0x120: "1037351234" }));
  const o = await ops.info(other);
  assert.equal(o.hardware, "0281001234");
  assert.match(o.warning, /doesn't look like a VAG EDC15 read/);
  const r = run("info", other);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Warning: This doesn't look like a VAG EDC15 read/);
});

/* ---------- definitions ---------- */

test("a definition in xdfkit's model becomes maps; nothing built in is added", () => {
  const model = { categories: [{ id: 1, name: "Extra" }], objects: [
    { id: "QMAX", shape: "1d", cols: 4, address: "0x40010", data: { bits: 16, endian: "little" }, value: { conversion: { factor: 0.01, offset: 0 }, units: "mg/stroke" },
      x: { source: "image", stored: "absolute", address: "0x40000", data: { bits: 16 }, value: { conversion: { factor: 1, offset: 0 }, units: "rpm" } } },
    { id: "ONE", shape: "value", address: "0x10000", data: { bits: 8 }, value: { conversion: { factor: 1, offset: 0 } }, categories: [1] },
    { id: "BIG", shape: "value", address: "0x10002", data: { bits: 32 }, value: { conversion: { factor: 1, offset: 0 } } },
    { id: "ZERO", shape: "value", address: "0x10004", data: { bits: 8 }, value: { conversion: { factor: 0, offset: 0 } } },
  ] };
  const r = fromModel(model);
  assert.deepEqual(r.maps.map(m => m.n), ["QMAX", "ONE"]);
  assert.equal(r.maps[0].a, 0x40010);
  assert.equal(r.maps[0].x.a, 0x40000);
  assert.equal(r.maps[1].c, "Extra");
  assert.ok(r.maps.every(m => m.imported));
  assert.deepEqual(r.skipped.map(s => s.n).sort(), ["BIG", "ZERO"]);
  assert.deepEqual(fromModel({ objects: [] }).maps, []);
});

test("without a definition, a map the file doesn't describe is not there", async () => {
  await assert.rejects(ops.getMap(read, "TESTMAP", undefined), /No map called TESTMAP in the file itself/);
  await assert.rejects(ops.listMaps(undefined), /Give a \.bin file/);
  const r = run("map", read, "TESTMAP");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /No map called TESTMAP/);
});

/* ---------- maps found in the file ---------- */

// Two maps described the EDC15 way, 16-bit little-endian: [input id][count][rising axis] twice, then
// the data with the second axis changing fastest. They share their input ids, as real maps do.
function withFoundMaps(u) {
  const dv = new DataView(u.buffer); let p = 0x60000;
  const w = v => { dv.setUint16(p, v, true); p += 2; };
  const put = (rows, cols, base) => {
    w(0xec2e); w(rows.length); rows.forEach(w);
    w(0xc042); w(cols.length); cols.forEach(w);
    const at = p;
    rows.forEach((_, r) => cols.forEach((_, c) => w(base + r * 10 + c)));
    return at;
  };
  const a = put([800, 1500, 2500, 4000], [0, 100, 200], 1000);
  p += 8;
  const b = put([1000, 2000, 3000], [50, 150], 5000);
  return [u, a, b];
}

test("maps the file describes are found, with their real axes and raw values", async () => {
  const { findMaps } = require("../build/core/mapfind.js");
  const [u, a, b] = withFoundMaps(image(512 * KB, VAG));
  const found = findMaps(u);
  assert.deepEqual(found.map(m => [m.n, m.ny, m.nx, m.a]), [["Map_" + a.toString(16).toUpperCase(), 4, 3, a], ["Map_" + b.toString(16).toUpperCase(), 3, 2, b]]);
  assert.ok(found.every(m => m.found && !m.imported && m.c === "Found maps" && m.f === 1 && m.o === 0));
  // A curve whose input id appears nowhere else is taken as chance, not as a map.
  const lone = image(512 * KB, VAG), dv = new DataView(lone.buffer);
  [0xd9bc, 3, 10, 20, 30, 7, 8, 9].forEach((v, k) => dv.setUint16(0x50000 + 2 * k, v, true));
  assert.deepEqual(findMaps(lone), []);
  [0xd9bc, 3, 5, 6, 7, 1, 2, 3].forEach((v, k) => dv.setUint16(0x50100 + 2 * k, v, true));
  assert.deepEqual(findMaps(lone).map(m => [m.c, m.nx]), [["Found curves", 3], ["Found curves", 3]]);
  // Input ids below 0xC000 are read as program code, not maps.
  for (const at of [0x50000, 0x50100]) dv.setUint16(at, 0x89bc, true);
  assert.deepEqual(findMaps(lone), []);

  const f = join(dir, "found.bin");
  writeFileSync(f, u);
  const i = await ops.info(f);
  assert.deepEqual([i.maps.found, i.maps.foundMaps, i.maps.definition], [2, 2, null]);
  const m = await ops.getMap(f, found[0].n, undefined);
  assert.equal(m.found, true);
  assert.deepEqual(m.y.values, [800, 1500, 2500, 4000]);
  assert.deepEqual(m.x.values, [0, 100, 200]);
  assert.deepEqual(m.values, [[1000, 1001, 1002], [1010, 1011, 1012], [1020, 1021, 1022], [1030, 1031, 1032]]);
  assert.match(m.foundNote, /doesn't know what they control/);

  const out = join(dir, "found-edit.bin");
  const e = await ops.editFile(f, out, [{ map: found[0].n, cells: [{ row: 2, col: 3, value: 1200 }] }], undefined);
  assert.match(e.warning, /Checksums are NOT fixed/);
  assert.match(e.warning, /Raw values changed in a map found in the file/);
  const d = await ops.compareFiles(f, out, undefined);
  assert.deepEqual(d.maps.map(x => [x.name, x.cells]), [[found[0].n, 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  const r = run("map", f, found[1].n);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Map at /);
});


test("a map is read through the definition, at its address and scaling", needsXdfkit, async () => {
  const i = await ops.info(read, def);
  assert.deepEqual([i.needsDefinition, i.maps.named, i.maps.found, i.maps.definition], [false, 1, 0, "test.xdf"]);
  const list = await ops.listMaps(def, undefined, read);
  assert.deepEqual(list.map(m => [m.name, m.category, m.size, m.address]), [["TESTMAP", "Test", "3x4", "0x40010"]]);
  const m = await ops.getMap(read, "testmap", def);
  assert.equal(m.name, "TESTMAP");
  assert.deepEqual(m.values, [[10, 11, 12, 13], [14, 15, 16, 17], [18, 19, 20, 21]]);
  assert.deepEqual(m.x.values, [1000, 2000, 3000, 4000]);
  assert.deepEqual(m.y.values, [10, 20, 30]);
  await assert.rejects(ops.getMap(read, "NOPE", def), /NOPE/);
});

test("edits go to a new file, change only what was asked, and say checksums aren't fixed", needsXdfkit, async () => {
  const out = join(dir, "edit.bin");
  await assert.rejects(ops.editFile(read, read, [{ map: "TESTMAP", set: 1 }], def), /new file/);
  const r = await ops.editFile(read, out, [{ map: "TESTMAP", cells: [{ row: 2, col: 3, value: 30 }] }], def);
  assert.equal(r.results[0].changed.length, 1);
  assert.match(r.warning, /Checksums are NOT fixed/);
  assert.match(r.warning, /EDC15 checksum tool/);
  assert.equal((await ops.getMap(out, "TESTMAP", def)).values[1][2], 30);
  const d = await ops.compareFiles(read, out, def);
  assert.deepEqual(d.maps.map(m => [m.name, m.cells]), [["TESTMAP", 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  assert.deepEqual([...readFileSync(read)].slice(0x40010, 0x40028), [...withTestMap(image(512 * KB, VAG))].slice(0x40010, 0x40028));
  await assert.rejects(ops.editFile(read, out, [{ map: "TESTMAP", cells: [{ row: 4, col: 1, value: 1 }] }], def), /outside it/);
  const big = await ops.editFile(read, out, [{ map: "TESTMAP", set: 1e9 }], def);
  assert.equal(big.clamped.length, 12);
});

test("command line with --def", needsXdfkit, () => {
  let r = run("info", read, "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Part number {2}038906019KG/);
  assert.match(r.stdout, /Maps {9}1 from test\.xdf/);
  r = run("maps", "--def", def, "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(m => m.name), ["TESTMAP"]);
  r = run("map", read, "TESTMAP", "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Address 0x40010, from test\.xdf/);
  const k = join(dir, "k.bin");
  r = run("set", read, "TESTMAP", "--scale", "0.9", "--def", def, "-o", k);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /12 cells changed/);
  assert.match(r.stdout, /Checksums are NOT fixed/);
  r = run("diff", read, k, "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /TESTMAP\s+12\/12/);
  r = run("set", read, "TESTMAP", "4,1=1", "--def", def, "-o", join(dir, "x.bin"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside it/);
  assert.equal(run("bogus").status, 2);
});

/* ---------- ECU ---------- */

test("command line talks to the simulated ECU", { timeout: 20000 }, () => {
  const r = run("ecu", "dtc", "--port", "sim");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /P0101/);
  const n = run("ecu", "id");
  assert.equal(n.status, 1);
  assert.match(n.stderr, /port/);
  const rd = run("ecu", "read", "--port", "sim");   // no flash reading in Motorlogik EDC15
  assert.equal(rd.status, 1);
  assert.match(rd.stderr, /id, dtc or group/);
});

test("MCP server: handshake, tools, calls and errors", { timeout: 30000 }, async () => {
  const p = spawn(process.execPath, [CLI, "mcp"], { stdio: ["pipe", "pipe", "pipe"] });
  const got = new Map();
  let buf = "";
  p.stdout.on("data", d => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id != null) got.set(m.id, m); } });
  const ask = (id, method, params) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  const wait = id => new Promise((res, rej) => { const t0 = Date.now(); const f = () => got.has(id) ? res(got.get(id)) : Date.now() - t0 > 20000 ? rej(new Error("no reply " + id)) : setTimeout(f, 20); f(); });
  ask(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  const init = (await wait(1)).result;
  assert.equal(init.protocolVersion, "2025-03-26");
  assert.equal(init.serverInfo.name, "motorlogik-edc15");
  assert.match(init.instructions, /EDC15/);
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  ask(2, "tools/list", {});
  const tools = (await wait(2)).result.tools, names = tools.map(t => t.name);
  assert.ok(tools.every(t => t.inputSchema?.type === "object" && t.description));
  // A definition is optional: without one, the maps found in the file are used.
  for (const n of ["read_map", "compare_bins", "edit_map", "list_maps"]) assert.ok(!(tools.find(t => t.name === n).inputSchema.required || []).includes("definition"), n);
  assert.ok(!names.some(n => /sensor|flash|log|ecu_def/.test(n)), names.join(", "));
  ask(3, "tools/call", { name: "bin_info", arguments: { file: read } });
  assert.match((await wait(3)).result.content[0].text, /038906019KG/);
  ask(4, "tools/call", { name: "read_map", arguments: { file: read, map: "TESTMAP" } });
  const e = (await wait(4)).result;
  assert.equal(e.isError, true);
  assert.match(e.content[0].text, /No map called TESTMAP in the file itself/);
  if (haveXdfkit) {
    ask(5, "tools/call", { name: "read_map", arguments: { file: read, map: "TESTMAP", definition: def } });
    assert.match((await wait(5)).result.content[0].text, /TESTMAP/);
  }
  ask(6, "tools/call", { name: "ecu_read_faults", arguments: { port: "sim" } });
  assert.match((await wait(6)).result.content[0].text, /P0101/);
  ask(7, "no/such", {});
  assert.equal((await wait(7)).error.code, -32601);
  p.stdin.end();
  await new Promise(r => p.on("close", r));
});
