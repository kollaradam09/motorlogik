// Identification, definitions, the shared map engine, the motorlogik-m38 command line and the MCP server.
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

const dir = mkdtempSync(join(tmpdir(), "motronicai-"));
const CLI = join(import.meta.dirname, "../build/cli/motorlogik-m38.js");
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
const KB = 1024;

/** A 0xFF image of `size` bytes with ASCII strings planted at the given offsets. */
function image(size, strings = {}) {
  const u = new Uint8Array(size).fill(0xff);
  for (const [at, s] of Object.entries(strings)) u.set(Buffer.from(s, "latin1"), +at);
  return u;
}
// Where the test definition puts its map (see XDF below): axes at 0x30000 and 0x30008, values at 0x30010.
function withTestMap(u) {
  const dv = new DataView(u.buffer);
  [1000, 2000, 3000, 4000].forEach((v, i) => dv.setUint16(0x30000 + i * 2, v, true));
  [1000, 2000, 3000].forEach((v, i) => dv.setUint16(0x30008 + i * 2, v, true));
  for (let i = 0; i < 12; i++) dv.setUint16(0x30010 + i * 2, 1000 + i * 100, true);   // 10.00 … 21.00
  return u;
}
// The identification block as M3.8.3 reads hold it (made-up position; real files have it near 0xBF00).
const BLOCK = "    06A906018AQ 1.8L R4/5VT MOTR HS D0302612046781037358108" + "58/1/M3.8.3/03/400303/DAMOS30P/30P0501-S/30P0501-S/050897/";
const M38 = { 0x3bf00: BLOCK };
const read = join(dir, "read.bin");
writeFileSync(read, withTestMap(image(256 * KB, M38)));

// A tiny TunerPro XDF: one 4 x 3 map, 16-bit little endian, x 1 and y/z 0.01.
const XDF = `<?xml version="1.0" encoding="UTF-8"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle>Motorlogik M3.8 test definition</deftitle>
    <BASEOFFSET offset="0" subtract="0" />
    <DEFAULTS datasizeinbits="16" sigdigits="2" outputtype="1" signed="0" lsbfirst="1" float="0" />
    <REGION type="0xFFFFFFFF" startaddress="0x0" size="0x40000" regionflags="0x0" name="Binary File" desc="" />
    <CATEGORY index="0x0" name="Test" />
  </XDFHEADER>
  <XDFTABLE uniqueid="0x100" flags="0x0">
    <title>TESTMAP</title>
    <description>Synthetic 4 x 3 test map</description>
    <CATEGORYMEM index="0" category="1" />
    <XDFAXIS id="x" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x30000" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
      <units>rpm</units><indexcount>4</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="y" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x30008" mmedelementsizebits="16" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
      <units>mg/stroke</units><indexcount>3</indexcount><embedinfo type="1" /><datatype>0</datatype><unittype>0</unittype><DALINK index="0" />
      <MATH equation="X*0.01"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="z">
      <EMBEDDEDDATA mmedaddress="0x30010" mmedelementsizebits="16" mmedrowcount="3" mmedcolcount="4" mmedmajorstridebits="0" mmedminorstridebits="0" mmedtypeflags="0x02" />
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

test("an M3.8 read is identified from its identification block, wherever it sits", () => {
  for (const at of [0x100, 0xbf00, 0x3ff00]) {
    const i = maps.binInfo(image(256 * KB, { [at]: BLOCK }));
    assert.deepEqual([i.partNumber, i.hardware, i.software, i.ecu, i.dataset, i.vag, i.porsche, i.diesel, i.me7],
      ["06A906018AQ", "0261204678", "1037358108", "M3.8.3", "DAMOS30P", true, false, false, false]);
    assert.deepEqual(maps.identWarnings(i), []);
  }
  // M3.8.2 writes its version "M3.82", and 4B0907557B's block glues the part number to "D03".
  const m382 = maps.binInfo(image(128 * KB, { 0xbf06: "m D034B0907557B  1.8L R4/5VT MOTR HS D0302612048061037359155/1/M3.82/05/400700/DAMOS3N1/3" }));
  assert.deepEqual([m382.partNumber, m382.hardware, m382.software, m382.ecu, m382.dataset], ["4B0907557B", "0261204806", "1037359155", "M3.82", "DAMOS3N1"]);
});

test("numbers that aren't there are reported as not found, never guessed", () => {
  const i = maps.binInfo(image(256 * KB));
  assert.deepEqual([i.partNumber, i.hardware, i.software, i.ecu, i.vag, i.porsche], ["", "", "", "", false, false]);
  assert.deepEqual(maps.identWarnings(i), [ident.NOT_VAG]);
  assert.match(ident.NOT_VAG, /No VAG or Porsche part number/);
});

test("a Porsche part number (9xx 618 xxx xx) counts as a known make", () => {
  const p = maps.binInfo(image(128 * KB, { 0x200: "993 618 124 00", 0x300: "0261203933" }));
  assert.deepEqual([p.partNumber, p.porsche, p.vag, p.hardware], ["993 618 124 00", true, false, "0261203933"]);
  assert.deepEqual(maps.identWarnings(p), []);
});

test("diesel and ME7 reads are flagged", () => {
  const d = maps.binInfo(image(256 * KB, { 0x100: "038906019KG", 0x200: "0281010092" }));
  assert.equal(d.diesel, true);
  assert.deepEqual(maps.identWarnings(d), [ident.DIESEL]);
  const me7 = maps.binInfo(image(512 * KB, { 0x100: "8N0906018BH", 0x200: "0261207751", 0x300: "ME7.5" }));
  assert.equal(me7.me7, true);
  assert.deepEqual(maps.identWarnings(me7), [ident.ME7]);
});

test("128 KB and 256 KB are typical, 32 KB to 512 KB are accepted, other sizes are refused clearly", async () => {
  for (const kb of [32, 64, 128, 256, 512]) {
    const f = join(dir, `size${kb}.bin`);
    writeFileSync(f, image(kb * KB, kb >= 32 ? { 0x10: BLOCK } : {}));
    assert.equal((await ops.info(f)).sizeKB, kb);
  }
  const odd = join(dir, "odd.bin");
  writeFileSync(odd, image(300 * KB, M38));
  await assert.rejects(ops.info(odd), /128 KB \(M3\.8\.2\) or 256 KB \(M3\.8\.3\)/);
  const r = run("info", odd);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /32 KB to 512 KB/);
});

test("info without a definition lists the maps found in the file; files without a VAG number still open, with a warning", async () => {
  const i = await ops.info(read);
  assert.equal(i.needsDefinition, true);
  assert.deepEqual([i.maps.source, i.maps.found, i.maps.definition], ["found", 0, null]);
  assert.equal(i.warning, undefined);
  assert.match(i.note, /ECU M3\.8\.3/);
  assert.match(i.note, /needs the definition for this file's software/);
  const r0 = run("info", read);
  assert.equal(r0.status, 0, r0.stderr);
  assert.match(r0.stdout, /ECU {10}M3\.8\.3 {2}\(DAMOS30P\)/);
  assert.match(r0.stdout, /Maps {9}none found: give the definition/);
  const other = join(dir, "other.bin");
  writeFileSync(other, image(256 * KB, { 0x100: "0261204678", 0x120: "1037358108" }));
  const o = await ops.info(other);
  assert.equal(o.hardware, "0261204678");
  assert.match(o.warning, /No VAG or Porsche part number/);
  const r = run("info", other);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Warning: No VAG or Porsche part number/);
});

/* ---------- definitions ---------- */

test("a definition in xdfkit's model becomes maps; nothing built in is added", () => {
  const model = { categories: [{ id: 1, name: "Extra" }], objects: [
    { id: "QMAX", shape: "1d", cols: 4, address: "0x30010", data: { bits: 16, endian: "little" }, value: { conversion: { factor: 0.01, offset: 0 }, units: "ms" },
      x: { source: "image", stored: "absolute", address: "0x30000", data: { bits: 16 }, value: { conversion: { factor: 1, offset: 0 }, units: "rpm" } } },
    { id: "ONE", shape: "value", address: "0x10000", data: { bits: 8 }, value: { conversion: { factor: 1, offset: 0 } }, categories: [1] },
    { id: "BIG", shape: "value", address: "0x10002", data: { bits: 32 }, value: { conversion: { factor: 1, offset: 0 } } },
    { id: "ZERO", shape: "value", address: "0x10004", data: { bits: 8 }, value: { conversion: { factor: 0, offset: 0 } } },
  ] };
  const r = fromModel(model);
  assert.deepEqual(r.maps.map(m => m.n), ["QMAX", "ONE"]);
  assert.equal(r.maps[0].a, 0x30010);
  assert.equal(r.maps[0].x.a, 0x30000);
  assert.equal(r.maps[1].c, "Extra");
  assert.ok(r.maps.every(m => m.imported));
  assert.deepEqual(r.skipped.map(s => s.n).sort(), ["BIG", "ZERO"]);
  assert.deepEqual(fromModel({ objects: [] }).maps, []);
});

test("without a definition, a map the file doesn't carry is not there", async () => {
  await assert.rejects(ops.getMap(read, "TESTMAP", undefined), /No map called TESTMAP in the file itself/);
  await assert.rejects(ops.listMaps(undefined), /Give a \.bin file/);
  const r = run("map", read, "TESTMAP");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /No map called TESTMAP/);
});

/* ---------- maps found in the file ---------- */

// M3.8 headers, one byte each: [input id][n][n steps], the points being running sums of the steps.
const axisBytes = (id, pts) => [id, pts.length, ...pts.map((v, k) => v - (k ? pts[k - 1] : 0))];
// A chain of twelve structures packed back to back, as M3.8 stores them: a 4 x 3 map, a curve, a 2 x 2
// map and nine curves, and the ECU's pointer table (little-endian words) pointing at each header.
// Returns the image and the header addresses.
const TABLE = 0x8000;
function withFoundMaps(u, at = 0x9000, table = true) {
  const parts = [
    [...axisBytes(0xa4, [10, 40, 90, 200]), ...axisBytes(0xa6, [12, 24, 60]), ...Array.from({ length: 12 }, (_, k) => 100 + k)],
    [...axisBytes(0x9b, [20, 80, 160]), 7, 8, 9],
    [...axisBytes(0xf0, [128, 255]), ...axisBytes(0xa4, [1, 2]), 50, 51, 52, 53],
    [...axisBytes(0xa4, [5, 250, 256]), 1, 2, 3],
    ...[0xb9, 0x9a, 0xa5, 0xf1, 0x9c, 0x4d, 0xc0, 0xb8].map((id, k) => [...axisBytes(id, [16, 32, 64 + k]), 20 + k, 30, 40]),
  ];
  const heads = [];
  for (const b of parts) { heads.push(at); u.set(b, at); at += b.length; }
  if (table) heads.forEach((a, k) => { u[TABLE + 2 * k] = a & 0xff; u[TABLE + 2 * k + 1] = a >> 8; });
  return [u, heads];
}
const hx = v => v.toString(16).toUpperCase();
const names = l => l.map(m => m.n);

test("maps an M3.8 file carries with their own header are found, with their axes and raw values", async () => {
  const { findMaps } = require("../build/core/mapfind.js");
  const [u, h] = withFoundMaps(image(256 * KB, M38));
  const found = findMaps(u);
  // Two-axis maps first, then curves; named by the header's address.
  assert.deepEqual(found.map(m => [m.n, m.ny, m.nx]), [["Map_" + hx(h[0]), 4, 3], ["Map_" + hx(h[2]), 2, 2],
    ...[1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(k => ["Map_" + hx(h[k]), 1, 3])]);
  assert.ok(found.every(m => m.found && !m.imported && m.w === 1 && m.f === 1 && m.o === 0));
  assert.deepEqual(found.map(m => m.c).slice(0, 4), ["Found maps", "Found maps", "Found curves", "Found curves"]);

  const f = join(dir, "found.bin");
  writeFileSync(f, u);
  const i = await ops.info(f);
  assert.deepEqual([i.maps.found, i.maps.foundMaps, i.maps.definition], [12, 2, null]);
  const m = await ops.getMap(f, found[0].n, undefined);
  assert.equal(m.found, true);
  assert.deepEqual(m.y.values, [10, 40, 90, 200]);     // the first axis: rows, points from the steps
  assert.deepEqual(m.x.values, [12, 24, 60]);          // the second axis changes fastest: columns
  assert.deepEqual(m.values, [[100, 101, 102], [103, 104, 105], [106, 107, 108], [109, 110, 111]]);
  assert.deepEqual((await ops.getMap(f, found[3].n, undefined)).x.values, [5, 250, 256]);
  assert.deepEqual((await ops.getMap(f, found[1].n, undefined)).y.values, [128, 255]);
  assert.match(m.foundNote, /boost control maps/);

  // Fewer than four in a row, an input id under 0x40, or steps adding up past 256: not maps.
  const short = image(256 * KB, M38);
  const [, hs] = withFoundMaps(short);
  short.fill(0xff, hs[2], hs[2] + 12);   // the 2 x 2 map
  for (const k of [5, 8]) short.fill(0xff, hs[k], hs[k] + 8);   // two curves: no four in a row are left
  assert.deepEqual(findMaps(short), []);
  const low = image(256 * KB, M38); withFoundMaps(low); low[h[0]] = 0x3f;
  assert.deepEqual(names(findMaps(low)), names(found).filter(n => n !== "Map_" + hx(h[0])));
  const over = image(256 * KB, M38); withFoundMaps(over); over[h[3] + 4] = 7;   // 5 + 245 + 7 = 257
  assert.deepEqual(names(findMaps(over)), [4, 5, 6, 7, 8, 9, 10, 11].map(k => "Map_" + hx(h[k])));

  // Only what the ECU's pointer table points to is listed: with no table, nothing. A pointer to the
  // values or the second axis means separate axis tables, which a map may use in another order.
  assert.deepEqual(findMaps(withFoundMaps(image(256 * KB, M38), 0x9000, false)[0]), []);
  const shared = image(256 * KB, M38); withFoundMaps(shared);
  shared[TABLE + 24] = (h[2] + 8) & 0xff; shared[TABLE + 25] = (h[2] + 8) >> 8;   // the 2 x 2 map's values
  shared[TABLE + 26] = (h[0] + 6) & 0xff; shared[TABLE + 27] = (h[0] + 6) >> 8;   // the 4 x 3 map's second axis
  assert.deepEqual(names(findMaps(shared)), names(found).filter(n => n !== "Map_" + hx(h[0]) && n !== "Map_" + hx(h[2])));

  const out = join(dir, "found-edit.bin");
  const e = await ops.editFile(f, out, [{ map: found[0].n, cells: [{ row: 2, col: 3, value: 200 }] }], undefined);
  assert.match(e.warning, /Checksums are NOT fixed/);
  assert.match(e.warning, /Raw values changed in a map found in the file/);
  const d = await ops.compareFiles(f, out, undefined);
  assert.deepEqual(d.maps.map(x => [x.name, x.cells]), [[found[0].n, 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  const r = run("map", f, found[2].n);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Curve at /);
  const c = run("diff", f, out);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, new RegExp(found[0].n + "\\s+1/12"));
});

test("a map is read through the definition, at its address and scaling", needsXdfkit, async () => {
  const i = await ops.info(read, def);
  assert.deepEqual([i.needsDefinition, i.maps.named, i.maps.found, i.maps.definition], [false, 1, 0, "test.xdf"]);
  const list = await ops.listMaps(def, undefined, read);
  assert.deepEqual(list.map(m => [m.name, m.category, m.size, m.address]), [["TESTMAP", "Test", "3x4", "0x30010"]]);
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
  assert.match(r.warning, /checksum tool made for M3\.8 \/ M5/);
  assert.equal((await ops.getMap(out, "TESTMAP", def)).values[1][2], 30);
  const d = await ops.compareFiles(read, out, def);
  assert.deepEqual(d.maps.map(m => [m.name, m.cells]), [["TESTMAP", 1]]);
  assert.equal(d.bytes.outsideMaps, 0);
  assert.deepEqual([...readFileSync(read)].slice(0x30010, 0x30028), [...withTestMap(image(256 * KB, M38))].slice(0x30010, 0x30028));
  await assert.rejects(ops.editFile(read, out, [{ map: "TESTMAP", cells: [{ row: 4, col: 1, value: 1 }] }], def), /outside it/);
  const big = await ops.editFile(read, out, [{ map: "TESTMAP", set: 1e9 }], def);
  assert.equal(big.clamped.length, 12);
});

test("command line with --def", needsXdfkit, () => {
  let r = run("info", read, "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Part number {2}06A906018AQ/);
  assert.match(r.stdout, /Maps {9}1 from test\.xdf/);
  r = run("maps", "--def", def, "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(m => m.name), ["TESTMAP"]);
  r = run("map", read, "TESTMAP", "--def", def);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Address 0x30010, from test\.xdf/);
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
  const rd = run("ecu", "read", "--port", "sim");   // no flash reading in Motorlogik M3.8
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
  assert.equal(init.serverInfo.name, "motorlogik-m38");
  assert.match(init.instructions, /M3\.8\.x and M5\.x/);
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  ask(2, "tools/list", {});
  const tools = (await wait(2)).result.tools, names = tools.map(t => t.name);
  assert.ok(tools.every(t => t.inputSchema?.type === "object" && t.description));
  // Maps come only from a definition: reading, listing and editing need one; comparing doesn't.
  // A definition is optional: without one, the maps found in the file are used.
  for (const n of ["read_map", "compare_bins", "edit_map", "list_maps"]) assert.ok(!(tools.find(t => t.name === n).inputSchema.required || []).includes("definition"), n);
  assert.ok(!names.some(n => /sensor|flash|log|ecu_def/.test(n)), names.join(", "));
  ask(3, "tools/call", { name: "bin_info", arguments: { file: read } });
  assert.match((await wait(3)).result.content[0].text, /06A906018AQ/);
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
