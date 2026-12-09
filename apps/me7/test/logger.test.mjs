// Live logging: .ecu parsing, conversions, block planning, and polling the simulated ECU.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
const { parseEcu, convert, toRaw, planBlocks } = require("../build/kline/ecufile.js");
const { runLogger, pickVars, csvHead, csvRow } = require("../build/kline/logger.js");
const { SIM_ECU, engineAt } = require("../build/kline/simengine.js");

// Lines in the format ME7Info writes (8N0906018CB, as published in nyetlabs/me7-logger test data).
const REAL = `[Communication]
Connect      = SLOW-0x11    ; Possible values: SLOW-0x11, FAST-0x10
LogSpeed     = 56000
[Identification]
SWNumber          = {1037366473}
PartNumber        = {8N0906018CB }
[Measurements]
;Name           , {Alias}                           , Address, Size, Bitmask, {Unit},    S, I,            A,      B, Comment
nmot_w          , {EngineSpeed}                     , 0x00F89C,  2,  0x0000, {rpm}     , 0, 0,         0.25,      0, {Motordrehzahl}
lamsoni_w       , {AirFuelRatioCurrent}             , 0x381B2C,  2,  0x0000, {-}       , 0, 0,  0.000244141,      0, {Lambda-Istwert}
dfrmoff_w       , {}                                , 0x3849A8,  2,  0x0000, {-}       , 1, 0, 3.05176e-005,      0, {frm-Offset: a, b}
katbf           , {}                                , 0x380983,  1,  0x0000, {V}       , 0, 0,   0.00521569,    0.2, {Signal nach Speicher}
`;

test("parses ME7Info .ecu files", () => {
  const d = parseEcu(REAL);
  assert.equal(d.comm.Connect, "SLOW-0x11");
  assert.equal(d.id.SWNumber, "1037366473");
  assert.equal(d.measurements.length, 4);
  const [n, l, f, k] = d.measurements;
  assert.deepEqual([n.name, n.addr, n.size, n.a, n.unit], ["nmot_w", 0xf89c, 2, 0.25, "rpm"]);
  assert.equal(l.alias, "AirFuelRatioCurrent");
  assert.equal(f.signed, true);
  assert.equal(f.comment, "frm-Offset: a, b");
  assert.equal(k.b, 0.2);
});

test("conversions: little-endian, signed, offset", () => {
  const [n, , f, k] = parseEcu(REAL).measurements;
  assert.equal(convert(n, Uint8Array.of(0x40, 0x1f), 0), 2000); // 0x1F40 × 0.25
  assert.ok(convert(f, Uint8Array.of(0x00, 0x80), 0) < 0);
  assert.ok(Math.abs(convert(k, Uint8Array.of(100), 0) - (0.00521569 * 100 - 0.2)) < 1e-9);
  for (const v of [880, 6800]) assert.equal(convert(n, (r => Uint8Array.of(r & 255, r >> 8))(toRaw(n, v)), 0), v);
});

test("variables are read in as few requests as possible", () => {
  const all = parseEcu(SIM_ECU).measurements;
  assert.equal(planBlocks(all).length, 1);
  assert.equal(planBlocks(parseEcu(REAL).measurements).length, 4);
});

test("dashboard variables are picked, missing ones listed", () => {
  const { use, missing } = pickVars(parseEcu(REAL).measurements);
  assert.deepEqual(use.map(m => m.name), ["nmot_w", "lamsoni_w"]);
  assert.ok(missing.includes("rl_w"));
});

test("logs the simulated engine", { timeout: 15000 }, async () => {
  const k = new Kwp(new SimTransport(new SimEcu(), { p2: 5 }));
  await k.connect();
  await k.startSession(0x89);
  const { use } = pickVars(parseEcu(SIM_ECU).measurements);
  let csv = csvHead(use), rows = 0, stop = false;
  const rpmCol = use.findIndex(m => m.name === "nmot_w"), lamCol = use.findIndex(m => m.name === "lamsoni_w");
  const seen = [];
  await runLogger(k, use, {
    sps: 20, stopped: () => stop,
    onRow: (t, v) => { csv += csvRow(t, v); rows++; seen.push(v); if (rows >= 8) stop = true; },
  });
  assert.equal(rows, 8);
  for (const v of seen) {
    assert.ok(v[rpmCol] > 2000 && v[rpmCol] < 7000, `rpm ${v[rpmCol]}`);
    assert.ok(v[lamCol] > 0.7 && v[lamCol] < 1.2, `lambda ${v[lamCol]}`);
  }
  assert.match(csv.split("\n")[0], /^TimeStamp, nmot_w, rl_w/);
});

test("the simulated engine does a full-throttle pull", () => {
  const pull = engineAt(10);
  assert.equal(pull.wped_w, 100);
  assert.ok(pull.nmot_w > 5000 && pull.pvdks_w > 1800 && pull.lamsbg_w < 0.9);
  assert.equal(engineAt(2).wped_w, 18);
});
