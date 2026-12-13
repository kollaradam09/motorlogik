// Identification, definitions, the shared map engine, the motorlogik-edc16 command line and the MCP server.
// Every image here is synthetic: 0xFF filled, with made-up identification strings and maps planted in it.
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

const dir = mkdtempSync(join(tmpdir(), "edc16ai-"));
const CLI = join(import.meta.dirname, "../build/cli/motorlogik-edc16.js");
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
const MB = 1024 * 1024;
const CAL = 0x1c0000;   // where the calibration block starts in a 2 MB read

/** A 0xFF image of `size` bytes with ASCII strings planted at the given offsets. */
function image(size, strings = {}) {
  const u = new Uint8Array(size).fill(0xff);
  for (const [at, s] of Object.entries(strings)) u.set(Buffer.from(s, "latin1"), +at);
  return u;
}
// Where the test definition puts its map (see XDF below), 16-bit big-endian as EDC16 stores it:
// axes at 0x1D0000 and 0x1D0008, values at 0x1D0010.
function withTestMap(u) {
  const dv = new DataView(u.buffer);
  [1000, 2000, 3000, 4000].forEach((v, i) => dv.setUint16(0x1d0000 + i * 2, v));
  [1000, 2000, 3000].forEach((v, i) => dv.setUint16(0x1d0008 + i * 2, v));
  for (let i = 0; i < 12; i++) dv.setUint16(0x1d0010 + i * 2, 1000 + i * 100);   // 10.00 … 21.00 mg/stroke
  return u;
}
// The software number 16 bytes into the calibration block (and in the copy 256 KB before it, as real
// reads have), the part number in the calibration.
const VAG = { [CAL - 0x40000 + 0x10]: "1037382430", [CAL + 0x10]: "1037382430", [CAL + 0xcbe]: "03G906016KN " };
const read = join(dir, "read.bin");
writeFileSync(read, withTestMap(image(2 * MB, VAG)));

// A tiny TunerPro XDF: one 4 x 3 map, 16-bit big-endian (lsbfirst 0), x 1 and y/z 0.01.
const XDF = `<?xml version="1.0" encoding="UTF-8"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle>Motorlogik EDC16 test definition</deftitle>
    <BASEOFFSET offset="0" subtract="0" />
    <DEFAULTS datasizeinbits="16" sigdigits="2" outputtype="1" signed="0" lsbfirst="0" float="0" />
    <REGION type="0xFFFFFFFF" startaddress="0x0" size="0x200000" regionflags="0x0" name="Binary File" desc="" />
    <CATEGORY index="0x0" name="Test" />
  </XDFHEADER>
  <XDFTABLE uniqueid="0x100" flags="0x0">
    <title>TESTMAP</title>
    <description>Synthetic 4 x 3 test map</description>
    <CATEGORYMEM index="0" category="1" />
    <XDFAXIS id="x" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x1D0000" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x00" />
      <units>rpm</units><indexcount>4</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="y" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x1D0008" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x00" />
      <units>mg/stroke</units><indexcount>3</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X*0.01"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="z">
      <EMBEDDEDDATA mmedaddress="0x1D0010" mmedelementsizebits="16" mmedrowcount="3" mmedcolcount="4" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x00" />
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

test("a VAG EDC16 read is identified from its calibration block", () => {
  const i = maps.binInfo(image(2 * MB, VAG));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.softwareFrom, i.vag, i.petrol, i.edc17],
    ["03G906016KN", "", "1037382430", "calibration block", true, false, false]);
  assert.deepEqual(maps.identWarnings(i), []);
  // V6 and V8 TDI files: other characters follow the software number directly.
  const v6 = maps.binInfo(image(2 * MB, { [CAL + 0x10]: "1037371077177CP7AE", [CAL + 0xd4e]: "4F0907401A " }));
  assert.deepEqual([v6.partNumber, v6.software], ["4F0907401A", "1037371077"]);
  // 1 MB reads: the calibration block lower down; exchange-unit part numbers (…997…).
  const t = maps.binInfo(image(1 * MB, { 0x10: "1037387080", 0xd0010: "1037387080", 0xd0064: "070997016E" }));
  assert.deepEqual([t.partNumber, t.software, ident.calBlock(image(1 * MB, { 0x10: "1037387080", 0xd0010: "1037387080" }))], ["070997016E", "1037387080", 0xd0000]);
});

test("numbers that aren't there are reported as not found, never guessed", () => {
  const i = maps.binInfo(image(2 * MB));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.vag, i.petrol, i.edc17], ["", "", "", false, false, false]);
  assert.deepEqual(maps.identWarnings(i), [ident.NOT_VAG]);
  assert.match(ident.NOT_VAG, /doesn't look like a VAG EDC16 read/);
  // A software number anywhere else is still reported, as found by searching.
  const j = maps.binInfo(image(2 * MB, { 0x5000: "1037382430" }));
  assert.deepEqual([j.software, j.softwareFrom], ["1037382430", "1037 number"]);
});

test("EDC17 and petrol reads are flagged", () => {
  const e = maps.binInfo(image(2 * MB, { 0x1a: "1037527084", 0x53a50: "03L906018ES", 0x60000: "EDC17C46" }));
  assert.equal(e.edc17, true);
  assert.deepEqual(maps.identWarnings(e), [ident.EDC17]);
  const p = maps.binInfo(image(2 * MB, { 0x1d22b4: "1037386817", 0x1d2282: "8P0907115K", 0x1c21f5: "MED91" }));
  assert.equal(p.petrol, true);
  assert.deepEqual(maps.identWarnings(p), [ident.PETROL]);
});

test("2 MB and 1 MB are accepted, other sizes are refused clearly", async () => {
  for (const mb of [1, 2]) {
    const f = join(dir, `size${mb}.bin`);
    writeFileSync(f, image(mb * MB));
    assert.equal((await ops.info(f)).sizeKB, mb * 1024);
  }
  const odd = join(dir, "odd.bin");
  writeFileSync(odd, image(512 * 1024));
  await assert.rejects(ops.info(odd), /2,097,152 bytes/);
  const r = run("info", odd);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /1,048,576 bytes/);
});

test("info without a definition lists the maps found in the file; files without a VAG number still open, with a warning", async () => {
  const i = await ops.info(read);
  assert.equal(i.needsDefinition, true);
  assert.deepEqual([i.maps.source, i.maps.found, i.maps.definition], ["found", 0, null]);
  assert.equal(i.warning, undefined);
  assert.match(i.note, /needs the definition for this file.s software/);   // nothing found: say what to do
  const other = join(dir, "other.bin");
  writeFileSync(other, image(2 * MB, { [CAL + 0x10]: "1037382430" }));
  const o = await ops.info(other);
  assert.equal(o.software, "1037382430");
  assert.match(o.warning, /doesn't look like a VAG EDC16 read/);
  const r = run("info", other);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Warning: This doesn't look like a VAG EDC16 read/);
});

/* ---------- definitions ---------- */

test("a definition in xdfkit's model becomes maps, in either byte order; nothing built in is added", () => {
  const model = { categories: [{ id: 1, name: "Extra" }], objects: [
    { id: "QMAX", shape: "1d", cols: 4, address: "0x1d0010", data: { bits: 16, endian: "big" }, value: { conversion: { factor: 0.01, offset: 0 }, units: "mg/stroke" },
      x: { source: "image", stored: "absolute", address: "0x1d0000", data: { bits: 16, endian: "big", signed: true }, value: { conversion: { factor: 1, offset: 0 }, units: "rpm" } } },
    { id: "ONE", shape: "value", address: "0x1c0100", data: { bits: 8 }, value: { conversion: { factor: 1, offset: 0 } }, categories: [1] },
    { id: "LE", shape: "value", address: "0x1c0102", data: { bits: 16, endian: "little" }, value: { conversion: { factor: 1, offset: 0 } } },
    { id: "BIG", shape: "value", address: "0x1c0104", data: { bits: 32 }, value: { conversion: { factor: 1, offset: 0 } } },
    { id: "ZERO", shape: "value", address: "0x1c0108", data: { bits: 8 }, value: { conversion: { factor: 0, offset: 0 } } },
  ] };
  const r = fromModel(model);
  assert.deepEqual(r.maps.map(m => [m.n, !!m.be]), [["QMAX", true], ["ONE", false], ["LE", false]]);
  assert.equal(r.maps[0].a, 0x1d0010);
  assert.deepEqual([r.maps[0].x.a, r.maps[0].x.be, r.maps[0].x.s], [0x1d0000, true, true]);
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

// Maps described the EDC16 way, 16-bit big-endian and signed: [count 1][count 2][axis 1][axis 2], then
// the data with axis 2 changing fastest. A curve is [count][axis][data].
function putMap(u, p, ax1, ax2, base) {
  const dv = new DataView(u.buffer); const w = v => { dv.setInt16(p, v); p += 2; };
  w(ax1.length); w(ax2.length); ax1.forEach(w); ax2.forEach(w);
  const at = p;
  ax1.forEach((_, r) => ax2.forEach((_, c) => w(base + r * 10 + c)));
  return [at, p];
}
function putCurve(u, p, ax, vals) {
  const dv = new DataView(u.buffer); const w = v => { dv.setInt16(p, v); p += 2; };
  w(ax.length); ax.forEach(w); const at = p; vals.forEach(w);
  return [at, p];
}

test("maps the file describes are found, with their real axes and raw values", async () => {
  const { findMaps } = require("../build/core/mapfind.js");
  const u = image(2 * MB, VAG);
  const [a, endA] = putMap(u, 0x1c8000, [-40, 0, 40, 90], [800, 1500, 2500], 1000);
  const [b] = putCurve(u, endA + 6, [1000, 2000, 3000], [-5, 5, 15]);
  const found = findMaps(u);
  const hex = v => v.toString(16).toUpperCase();
  assert.deepEqual(found.map(m => [m.n, m.ny, m.nx, m.a, m.c]), [["Map_" + hex(a), 4, 3, a, "Found maps"], ["Map_" + hex(b), 1, 3, b, "Found curves"]]);
  assert.ok(found.every(m => m.found && !m.imported && m.be && m.s && m.f === 1 && m.o === 0));

  // Nothing is searched before the calibration block.
  const early = image(2 * MB, VAG);
  putMap(early, 0x100000, [10, 20, 30], [1, 2, 3], 7);
  assert.deepEqual(findMaps(early), []);
  // Without a software number 16 bytes into a 64 KB block there is no calibration block: no maps.
  const none = image(2 * MB);
  putMap(none, 0x1c8000, [10, 20, 30], [1, 2, 3], 7);
  assert.deepEqual(findMaps(none), []);
  // A 2-point curve on its own is taken as chance; next to another find it's kept.
  const lone = image(2 * MB, VAG);
  putCurve(lone, 0x1d0000, [100, 200], [1, 2]);
  assert.deepEqual(findMaps(lone), []);
  const [, e] = putCurve(lone, 0x1d1000, [100, 200, 300], [1, 2, 3]);
  putCurve(lone, e, [100, 200], [1, 2]);
  assert.deepEqual(findMaps(lone).map(m => m.nx), [3, 2]);

  const f = join(dir, "found.bin");
  writeFileSync(f, u);
  const i = await ops.info(f);
  assert.deepEqual([i.maps.found, i.maps.foundMaps, i.maps.definition], [2, 1, null]);
  const m = await ops.getMap(f, found[0].n, undefined);
  assert.equal(m.found, true);
  assert.deepEqual(m.y.values, [-40, 0, 40, 90]);
  assert.deepEqual(m.x.values, [800, 1500, 2500]);
  assert.deepEqual(m.values, [[1000, 1001, 1002], [1010, 1011, 1012], [1020, 1021, 1022], [1030, 1031, 1032]]);
  assert.match(m.foundNote, /doesn't know what they control/);
  assert.deepEqual((await ops.getMap(f, found[1].n, undefined)).values, [[-5, 5, 15]]);

  // Edits are written big-endian, signed.
  const out = join(dir, "found-edit.bin");
  const ed = await ops.editFile(f, out, [{ map: found[0].n, cells: [{ row: 2, col: 3, value: -1200 }] }], undefined);
  assert.match(ed.warning, /Checksums are NOT fixed/);
  assert.match(ed.warning, /Raw values changed in a map found in the file/);
  const at = a + (1 * 3 + 2) * 2, back = readFileSync(out);
  assert.equal(back.readInt16BE(at), -1200);
  assert.equal((await ops.getMap(out, found[0].n, undefined)).values[1][2], -1200);
  const d = await ops.compareFiles(f, out, undefined);
  assert.deepEqual(d.maps.map(x => [x.name, x.cells]), [[found[0].n, 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  const r = run("map", f, found[0].n);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Map at /);
});

test("a map is read through the definition, at its address, byte order and scaling", needsXdfkit, async () => {
  const i = await ops.info(read, def);
  assert.deepEqual([i.needsDefinition, i.maps.named, i.maps.found, i.maps.definition], [false, 1, 0, "test.xdf"]);
  const list = await ops.listMaps(def, undefined, read);
  assert.deepEqual(list.map(m => [m.name, m.category, m.size, m.address]), [["TESTMAP", "Test", "3x4", "0x1D0010"]]);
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
  assert.match(r.warning, /EDC16 checksum tool/);
  assert.equal((await ops.getMap(out, "TESTMAP", def)).values[1][2], 30);
  assert.equal(readFileSync(out).readUInt16BE(0x1d0010 + (1 * 4 + 2) * 2), 3000);
  const d = await ops.compareFiles(read, out, def);
  assert.deepEqual(d.maps.map(m => [m.name, m.cells]), [["TESTMAP", 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  await assert.rejects(ops.editFile(read, out, [{ map: "TESTMAP", cells: [{ row: 4, col: 1, value: 1 }] }], def), /outside it/);
  const big = await ops.editFile(read, out, [{ map: "TESTMAP", set: 1e9 }], def);
  assert.equal(big.clamped.length, 12);
});

test("command line with --def", needsXdfkit, () => {
  let r = run("info", read, "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Part number {2}03G906016KN/);
  assert.match(r.stdout, /Maps {9}1 from test\.xdf/);
  r = run("maps", "--def", def, "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(m => m.name), ["TESTMAP"]);
  r = run("map", read, "TESTMAP", "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Address 0x1D0010, from test\.xdf/);
  const k = join(dir, "k.bin");
  r = run("set", read, "TESTMAP", "--scale", "0.9", "--def", def, "-o", k);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /12 cells changed/);
  assert.match(r.stdout, /Checksums are NOT fixed/);
  r = run("diff", read, k, "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /TESTMAP\s+12\/12/);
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
  const rd = run("ecu", "read", "--port", "sim");   // no flash reading in Motorlogik EDC16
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
  assert.equal(init.serverInfo.name, "motorlogik-edc16");
  assert.match(init.instructions, /EDC16/);
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  ask(2, "tools/list", {});
  const tools = (await wait(2)).result.tools, names = tools.map(t => t.name);
  assert.ok(tools.every(t => t.inputSchema?.type === "object" && t.description));
  for (const n of ["read_map", "compare_bins", "edit_map", "list_maps"]) assert.ok(!(tools.find(t => t.name === n).inputSchema.required || []).includes("definition"), n);
  assert.ok(!names.some(n => /sensor|flash|log|ecu_def/.test(n)), names.join(", "));
  ask(3, "tools/call", { name: "bin_info", arguments: { file: read } });
  assert.match((await wait(3)).result.content[0].text, /03G906016KN/);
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
