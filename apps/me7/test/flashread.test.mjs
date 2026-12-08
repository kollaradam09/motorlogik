// Flash reading against the simulated ME7.5. Run: pnpm test
// Set ME7_BIN to a 1 MB image to also read the whole flash and compare it byte for byte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp, NegativeResponse, me7Key, baudByte, baudFromByte } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
const { readFlash, ReadAborted, FLASH_START } = require("../build/kline/flashread.js");

const bin = process.env.ME7_BIN && existsSync(process.env.ME7_BIN) ? new Uint8Array(readFileSync(process.env.ME7_BIN)) : null;

async function connected(ecuOpts = {}) {
  const trace = [];
  const ecu = new SimEcu({ flash: bin ?? undefined, ...ecuOpts });
  const k = new Kwp(new SimTransport(ecu, { p2: 1 }), (kind, text) => trace.push(`${kind} ${text}`));
  await k.connect();
  return { k, ecu, trace };
}

test("ME7 key matches the published bench pair", () => {
  assert.equal(me7Key(0xd0cc3c1a), 0x614dc390);
});

test("baud bytes match NefMoto's table", () => {
  for (const [b, x] of [[124800, 0x87], [52800, 0x61], [38400, 0x50], [10400, 0x14], [9600, 0x10]]) {
    assert.equal(baudByte(b), x, `${b}`);
    assert.equal(baudFromByte(x), b);
  }
});

test("the development session needs a login first", async () => {
  const { k } = await connected();
  await assert.rejects(k.startSessionAt(0x86, 124800), e => e instanceof NegativeResponse && e.code === 0x33);
  await k.securityAccess();
  assert.equal(await k.startSessionAt(0x86, 124800), 124800);
  assert.equal(k.baud, 124800);
  await k.testerPresent(); // still talking after the speed change
});

test("three wrong keys lock logins out", async () => {
  const { k, ecu } = await connected();
  ecu.lockoutMs = 300;
  for (let i = 0; i < 3; i++) {
    await k.request([0x27, 0x01]);
    const code = await k.request([0x27, 0x02, 1, 2, 3, 4]).then(() => 0, e => e.code);
    assert.equal(code, i < 2 ? 0x35 : 0x36);
  }
  await assert.rejects(k.request([0x27, 0x01]), e => e.code === 0x37);
  await new Promise(r => setTimeout(r, 350));
  await k.securityAccess();
});

test("reading falls back to the programming session and matches the image", async () => {
  const { k, ecu, trace } = await connected();
  const progress = [];
  const got = await readFlash(k, { size: 0x30000, onProgress: p => progress.push(p) });
  assert.deepEqual(got, ecu.flash.subarray(0, 0x30000));
  assert.ok(trace.some(l => l.includes("opening the programming session")));
  assert.equal(k.baud, 124800);
  assert.equal(progress.at(-1).done, 0x30000);
});

test("a slower top speed is respected", async () => {
  const { k, ecu } = await connected();
  const got = await readFlash(k, { size: 0x800, sector: 0x400, baud: 38400 });
  assert.equal(k.baud, 38400);
  assert.deepEqual(got, ecu.flash.subarray(0, 0x800));
});

test("a read can be cancelled", async () => {
  const { k } = await connected();
  let n = 0;
  await assert.rejects(readFlash(k, { size: 0x20000, aborted: () => ++n > 20 }), e => e instanceof ReadAborted);
});

test("whole flash, byte for byte", { skip: !bin && "set ME7_BIN to a 1 MB image", timeout: 300000 }, async () => {
  const { k } = await connected();
  const got = await readFlash(k);
  assert.equal(got.length, bin.length);
  assert.ok(Buffer.from(got).equals(Buffer.from(bin)));
});
