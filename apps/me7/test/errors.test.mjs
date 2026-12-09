// Every way a connection or read can fail ends in a plain-language title and what to do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
const { readFlash } = require("../build/kline/flashread.js");
const { explain, explainedError } = require("../build/kline/errors.js");

async function connected(opts = {}) {
  const ecu = new SimEcu(opts);
  const k = new Kwp(new SimTransport(ecu, { p2: 1 }));
  await k.connect();
  return { k, ecu };
}
const failure = async (p, op = "read") => { try { await p; } catch (e) { return explain(e, op); } assert.fail("expected a failure"); };

test("no answer to the wake-up", async () => {
  const x = await failure(new Kwp(new SimTransport()).connect(0x17), "connect");
  assert.equal(x.code, "no-wake");
  assert.match(x.detail, /ignition/);
});

test("logins locked out", async () => {
  const { k } = await connected();
  for (let i = 0; i < 2; i++) { await k.request([0x27, 0x01]); await k.request([0x27, 0x02, 0, 0, 0, 0]).catch(() => {}); }
  await k.request([0x27, 0x01]);
  const x = await failure(k.request([0x27, 0x02, 0, 0, 0, 0]));
  assert.equal(x.code, "locked");
  assert.match(x.detail, /10 minutes/);
  assert.match(x.detail, /Nothing was saved/);
});

test("engine running: programming mode refused", async () => {
  const { k } = await connected({ engineRunning: true });
  const x = await failure(readFlash(k, { size: 0x400 }));
  assert.equal(x.code, "no-programming");
  assert.match(x.detail, /engine must be off/);
});

test("the ECU goes quiet mid-read", { timeout: 20000 }, async () => {
  const { k } = await connected({ silentAfter: 3000 });
  const x = await failure(readFlash(k, { size: 0x10000 }));
  assert.equal(x.code, "timeout");
  assert.match(x.title, /mid-read/);
  assert.match(x.detail, /slower line speed/);
});

test("cancelled", async () => {
  const { k } = await connected();
  const x = await failure(readFlash(k, { size: 0x10000, aborted: () => true }));
  assert.equal(x.code, "cancelled");
});

test("cable problems", () => {
  assert.equal(explain(new Error("Couldn't open COM4: Access denied"), "connect").code, "port-busy");
  assert.equal(explain(new Error("Port is not open"), "read").code, "port-gone");
  assert.equal(explain(new Error("Didn't hear our own bytes back on the K-line."), "connect").code, "echo");
  assert.equal(explain(new Error("Bad checksum on received frame 01 02"), "read").code, "noise");
  assert.equal(explain(Object.assign(new Error("EACCES: permission denied, open 'x.bin'"), {}), "read").code, "disk");
});

test("errors cross to the page as JSON", () => {
  const e = explainedError(new Error("Timed out after 1000 ms"), "read");
  const x = JSON.parse(e.message.slice(e.message.indexOf("ME7AI|") + 6));
  assert.equal(x.code, "timeout");
});
