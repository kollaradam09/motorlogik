// Identification, definitions, the shared map engine, the motorlogik-med9 command line and the MCP server.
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

const dir = mkdtempSync(join(tmpdir(), "med9ai-"));
const CLI = join(import.meta.dirname, "../build/cli/motorlogik-med9.js");
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
const MB = 1024 * 1024;

/** A 0xFF image of `size` bytes with ASCII strings planted at the given offsets. */
function image(size, strings = {}) {
  const u = new Uint8Array(size).fill(0xff);
  for (const [at, s] of Object.entries(strings)) u.set(Buffer.from(s, "latin1"), +at);
  return u;
}
// Where the test definition puts its map (see XDF below), 16-bit big-endian as MED9 stores it:
// axes at 0x1D0000 and 0x1D0008, values at 0x1D0010.
function withTestMap(u) {
  const dv = new DataView(u.buffer);
  [1000, 2000, 3000, 4000].forEach((v, i) => dv.setUint16(0x1d0000 + i * 2, v));
  [1000, 2000, 3000].forEach((v, i) => dv.setUint16(0x1d0008 + i * 2, v));
  for (let i = 0; i < 12; i++) dv.setUint16(0x1d0010 + i * 2, 1000 + i * 100);
  return u;
}
// The identification block as MED9.1 reads have it: part number, engine, index, hardware and
// software, separated by NULs; and the ECU's name in the calibration.
const ID_AT = 0x1d2286;
const VAG = { [ID_AT]: "8P0907115H  \0" + "2.0l R4/4V TFSI     \0" + "0040\0" + "0261S02342\0" + "1037387473\0", 0x1c21f5: "MED91" };
const read = join(dir, "read.bin");
writeFileSync(read, withTestMap(image(2 * MB, VAG)));

// A tiny TunerPro XDF: one 4 x 3 map, 16-bit big-endian (lsbfirst 0), x 1 and y/z 0.01.
const XDF = `<?xml version="1.0" encoding="UTF-8"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle>Motorlogik MED9 test definition</deftitle>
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

test("a VAG MED9 read is identified from its identification block", () => {
  const i = maps.binInfo(image(2 * MB, VAG));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.softwareFrom, i.vag, i.med9, i.diesel],
    ["8P0907115H", "0261S02342", "1037387473", "identification block", true, true, false]);
  assert.deepEqual(maps.identWarnings(i), []);
  // Part numbers with 910 (A6 4F2910115B), and another part number elsewhere in the file.
  const a6 = maps.binInfo(image(2 * MB, { 0x1dcf6e: "4F2907115  ", 0x1d24c0: "4F2910115B  \0" + "2.0l R4/4V TFSI     \0" + "0040\0" + "0261S02291\0" + "1037386852\0" }));
  assert.deepEqual([a6.partNumber, a6.hardware, a6.software], ["4F2910115B", "0261S02291", "1037386852"]);
});

test("numbers that aren't there are reported as not found, never guessed", () => {
  const i = maps.binInfo(image(2 * MB));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.vag, i.med9, i.diesel], ["", "", "", false, false, false]);
  assert.deepEqual(maps.identWarnings(i), [ident.OTHER, ident.NOT_VAG]);
  assert.match(ident.NOT_VAG, /doesn't look like a VAG MED9 read/);
  // Numbers outside a block are still reported, as found by searching.
  const j = maps.binInfo(image(2 * MB, { 0x5000: "1037387473", 0x65d2: "0261S02342", 0x1d0b5e: "8P0907115" }));
  assert.deepEqual([j.partNumber, j.hardware, j.software, j.softwareFrom, j.med9], ["8P0907115", "0261S02342", "1037387473", "1037 number", true]);
  assert.deepEqual(maps.identWarnings(j), []);
});

test("diesel reads are flagged", () => {
  const e = maps.binInfo(image(2 * MB, { 0x1c0010: "1037382430", 0x1c0cbe: "03G906016KN ", 0x60000: "0281012113" }));
  assert.equal(e.diesel, true);
  assert.deepEqual(maps.identWarnings(e), [ident.DIESEL]);
});

test("2 MB is accepted, other sizes are refused clearly", async () => {
  const f = join(dir, "size2.bin");
  writeFileSync(f, image(2 * MB));
  assert.equal((await ops.info(f)).sizeKB, 2048);
  const odd = join(dir, "odd.bin");
  writeFileSync(odd, image(1 * MB));
  await assert.rejects(ops.info(odd), /2,097,152 bytes/);
  const r = run("info", odd);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /VAG MED9 flash images are 2 MB/);
});

test("info without a definition lists the maps found in the file; files without a VAG number still open, with a warning", async () => {
  const i = await ops.info(read);
  assert.equal(i.needsDefinition, true);
  assert.deepEqual([i.maps.source, i.maps.found, i.maps.definition], ["found", 0, null]);
  assert.equal(i.warning, undefined);
  assert.match(i.note, /needs the definition for this file.s software/);   // nothing found: say what to do
  const other = join(dir, "other.bin");
  writeFileSync(other, image(2 * MB, { 0x1c21f5: "MED91", 0x5000: "1037387473" }));
  const o = await ops.info(other);
  assert.equal(o.software, "1037387473");
  assert.match(o.warning, /doesn't look like a VAG MED9 read/);
  const r = run("info", other);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Warning: This doesn't look like a VAG MED9 read/);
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

// A tiny MED9-like program, PowerPC big-endian. Start-up sets r2 = 0x5C9FF0 and r13 = 0x7FFFF0 (the
// flash sits 0x400000 higher in the CPU's memory, so r2 points at file offset 0x1C9FF0). Then:
// - a map with axes of its own at 0x1C8000 ([4][3][4 points][3 points][12 values], 16-bit), passed in r3
//   to a routine that reads 16-bit values;
// - two axes ([count][points], 16-bit) looked up by a routine whose results are stored in RAM, and an
//   8-bit map on those axes, passed with the two results in r5 (rows) and r6 (columns).
const enc = {
  lis: (d, v) => (15 << 26 | d << 21 | v) >>> 0, addi: (d, a, v) => (14 << 26 | d << 21 | a << 16 | (v & 0xffff)) >>> 0,
  ori: (a, s, v) => (24 << 26 | s << 21 | a << 16 | v) >>> 0, lhz: (d, v, a) => (40 << 26 | d << 21 | a << 16 | (v & 0xffff)) >>> 0,
  lbz: (d, v, a) => (34 << 26 | d << 21 | a << 16 | (v & 0xffff)) >>> 0, lwz: (d, v, a) => (32 << 26 | d << 21 | a << 16 | (v & 0xffff)) >>> 0,
  stw: (s, v, a) => (36 << 26 | s << 21 | a << 16 | (v & 0xffff)) >>> 0, lhzx: (d, a, b) => (31 << 26 | d << 21 | a << 16 | b << 11 | 279 << 1) >>> 0,
  blr: 0x4e800020,
};
function program(u) {
  const dv = new DataView(u.buffer);
  const put = (p, ws) => ws.forEach((w, i) => dv.setUint32(p + i * 4, typeof w === "function" ? w(p + i * 4) : w));
  const bl = to => from => (18 << 26 | ((to - from) & 0x3fffffc) | 1) >>> 0;
  const MAP16 = 0x10000, AXIS = 0x10100, MAP8 = 0x10200;
  put(0, [enc.lis(2, 0x5d), enc.addi(2, 2, -0x6010), enc.lis(13, 0x80), enc.addi(13, 13, -16), enc.blr]);
  put(MAP16, [enc.lhz(7, 0, 3), enc.lhz(8, 2, 3), enc.lhzx(9, 3, 4), enc.blr]);
  put(AXIS, [enc.lhz(7, 0, 3), enc.lhzx(8, 3, 4), enc.blr]);
  put(MAP8, [enc.lbz(7, 0, 3), enc.lbz(8, 1, 3), enc.blr]);
  put(0x20000, [enc.lis(3, 0x5c), enc.ori(3, 3, 0x8000), enc.lhz(4, 100, 13), enc.lhz(5, 102, 13), bl(MAP16),
    enc.addi(3, 2, 0x10), enc.lhz(4, 104, 13), bl(AXIS), enc.stw(3, 200, 13),
    enc.addi(3, 2, 0x20), enc.lhz(4, 106, 13), bl(AXIS), enc.stw(3, 204, 13),
    enc.addi(3, 2, 0x30), enc.addi(4, 0, 4), enc.lwz(5, 200, 13), enc.lwz(6, 204, 13), bl(MAP8), enc.blr]);
  // The map with its own axes: 4 points (800…4000), 3 points (10…30), values with the second axis fastest.
  let p = 0x1c8000; const w16 = v => { dv.setUint16(p, v); p += 2; };
  [4, 3, 800, 1500, 2500, 4000, 10, 20, 30].forEach(w16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) w16(1000 + r * 10 + c);
  // The shared axes and the 8-bit map on them: rows 1000…3000 (3), columns 10…40 (4).
  p = 0x1ca000; [3, 1000, 2000, 3000].forEach(w16);
  p = 0x1ca010; [4, 10, 20, 30, 40].forEach(w16);
  for (let i = 0; i < 12; i++) u[0x1ca020 + i] = 50 + i;
  return u;
}

test("maps are found where the program uses them, with their real axes and raw values", async () => {
  const { findMaps } = require("../build/core/mapfind.js");
  const u = program(image(2 * MB, VAG));
  const found = findMaps(u);
  const hex = v => v.toString(16).toUpperCase();
  assert.deepEqual(found.map(m => [m.n, m.ny, m.nx, m.a, m.w, m.c]),
    [["Map_" + hex(0x1c8012), 4, 3, 0x1c8012, 2, "Found maps"], ["Map_1CA020", 3, 4, 0x1ca020, 1, "Found maps"]]);
  assert.ok(found.every(m => m.found && !m.imported && m.be && m.f === 1 && m.o === 0));
  assert.deepEqual(found.map(m => [m.x.a, m.y.a]), [[0x1c800c, 0x1c8004], [0x1ca012, 0x1ca002]]);

  // Without the program (a calibration-only image, as definition files come) nothing is found.
  const cal = image(2 * MB, VAG); cal.set(u.subarray(0x1c0000), 0x1c0000);
  assert.deepEqual(findMaps(cal), []);
  // A map nothing in the program uses is not found.
  const unused = program(image(2 * MB, VAG));
  new DataView(unused.buffer).setUint32(0x20000 + 4 * 4, enc.blr);   // drop the call to the 16-bit map routine
  assert.deepEqual(findMaps(unused).map(m => m.a), [0x1ca020]);

  const f = join(dir, "found.bin");
  writeFileSync(f, u);
  const i = await ops.info(f);
  assert.deepEqual([i.maps.found, i.maps.foundMaps, i.maps.definition], [2, 2, null]);
  const m = await ops.getMap(f, found[0].n, undefined);
  assert.equal(m.found, true);
  assert.deepEqual(m.y.values, [800, 1500, 2500, 4000]);
  assert.deepEqual(m.x.values, [10, 20, 30]);
  assert.deepEqual(m.values, [[1000, 1001, 1002], [1010, 1011, 1012], [1020, 1021, 1022], [1030, 1031, 1032]]);
  assert.match(m.foundNote, /where the ECU.s program uses them/);
  const s = await ops.getMap(f, "Map_1CA020", undefined);
  assert.deepEqual([s.y.values, s.x.values, s.values[2]], [[1000, 2000, 3000], [10, 20, 30, 40], [58, 59, 60, 61]]);

  // Edits are written big-endian.
  const out = join(dir, "found-edit.bin");
  const ed = await ops.editFile(f, out, [{ map: found[0].n, cells: [{ row: 2, col: 3, value: 1200 }] }], undefined);
  assert.match(ed.warning, /Checksums are NOT fixed/);
  assert.match(ed.warning, /Raw values changed in a map found in the file/);
  const at = 0x1c8012 + (1 * 3 + 2) * 2, back = readFileSync(out);
  assert.equal(back.readUInt16BE(at), 1200);
  assert.equal((await ops.getMap(out, found[0].n, undefined)).values[1][2], 1200);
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
  assert.match(r.warning, /MED9 checksum tool/);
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
  assert.match(r.stdout, /Part number {2}8P0907115H/);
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
  const rd = run("ecu", "read", "--port", "sim");   // no flash reading in Motorlogik MED9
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
  assert.equal(init.serverInfo.name, "motorlogik-med9");
  assert.match(init.instructions, /MED9/);
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  ask(2, "tools/list", {});
  const tools = (await wait(2)).result.tools, names = tools.map(t => t.name);
  assert.ok(tools.every(t => t.inputSchema?.type === "object" && t.description));
  for (const n of ["read_map", "compare_bins", "edit_map", "list_maps"]) assert.ok(!(tools.find(t => t.name === n).inputSchema.required || []).includes("definition"), n);
  assert.ok(!names.some(n => /sensor|flash|log|ecu_def/.test(n)), names.join(", "));
  ask(3, "tools/call", { name: "bin_info", arguments: { file: read } });
  assert.match((await wait(3)).result.content[0].text, /8P0907115H/);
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
