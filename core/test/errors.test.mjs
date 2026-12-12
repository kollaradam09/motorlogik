// @@if me7@@
// Every way a connection or read can fail ends in a plain-language title and what to do.
// @@else@@
// Every way a connection or a diagnosis request can fail ends in a plain-language title and what to do.
// @@end@@
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
// @@if me7@@
const { readFlash } = require("../build/kline/flashread.js");
// @@end@@
const { explain, explainedError } = require("../build/kline/errors.js");

async function connected(opts = {}) {
  const ecu = new SimEcu(opts);
  const k = new Kwp(new SimTransport(ecu, { p2: 1 }));
  await k.connect();
  return { k, ecu };
}
// @@if me7@@
const failure = async (p, op = "read") => { try { await p; } catch (e) { return explain(e, op); } assert.fail("expected a failure"); };
// @@else@@
const failure = async (p, op = "diag") => { try { await p; } catch (e) { return explain(e, op); } assert.fail("expected a failure"); };
// @@end@@

test("no answer to the wake-up", async () => {
  const x = await failure(new Kwp(new SimTransport()).connect(0x17), "connect");
  assert.equal(x.code, "no-wake");
  assert.match(x.detail, /ignition/);
});

// @@if me7@@
test("logins locked out", async () => {
  const { k } = await connected();
  for (let i = 0; i < 2; i++) { await k.request([0x27, 0x01]); await k.request([0x27, 0x02, 0, 0, 0, 0]).catch(() => {}); }
  await k.request([0x27, 0x01]);
  const x = await failure(k.request([0x27, 0x02, 0, 0, 0, 0]));
  assert.equal(x.code, "locked");
  assert.match(x.detail, /10 minutes/);
  assert.match(x.detail, /Nothing was saved/);
// @@else@@
test("no answer to the wake-up mentions KW1281", async () => {
  const x = await failure(new Kwp(new SimTransport()).connect(0x17), "connect");
  assert.ok(x.detail.includes("@@KW1281@@"), x.detail);
// @@end@@
});

// @@if me7@@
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
// @@else@@
test("a request the ECU doesn't support", async () => {
// @@end@@
  const { k } = await connected();
  // @@if me7@@
  const x = await failure(readFlash(k, { size: 0x10000, aborted: () => true }));
  assert.equal(x.code, "cancelled");
  // @@else@@
  const x = await failure(k.readGroup(250));
  assert.equal(x.code, "unsupported");
  assert.match(x.detail, /isn't tested on @@ECUS@@ yet/);
  // @@end@@
});

test("cable problems", () => {
  assert.equal(explain(new Error("Couldn't open COM4: Access denied"), "connect").code, "port-busy");
  // @@if me7@@
  assert.equal(explain(new Error("Port is not open"), "read").code, "port-gone");
  // @@else@@
  assert.equal(explain(new Error("Port is not open"), "diag").code, "port-gone");
  // @@end@@
  assert.equal(explain(new Error("Didn't hear our own bytes back on the K-line."), "connect").code, "echo");
  // @@if me7@@
  assert.equal(explain(new Error("Bad checksum on received frame 01 02"), "read").code, "noise");
  assert.equal(explain(Object.assign(new Error("EACCES: permission denied, open 'x.bin'"), {}), "read").code, "disk");
  // @@else@@
  assert.equal(explain(new Error("Bad checksum on received frame 01 02"), "diag").code, "noise");
  assert.equal(explain(new Error("Timed out after 1000 ms"), "diag").code, "timeout");
  // @@end@@
});

test("errors cross to the page as JSON", () => {
  // @@if me7@@
  const e = explainedError(new Error("Timed out after 1000 ms"), "read");
  const x = JSON.parse(e.message.slice(e.message.indexOf("@@ENV@@|") + 6));
  // @@else@@
  const e = explainedError(new Error("Timed out after 1000 ms"), "diag");
  assert.ok(e.message.startsWith("@@ENV@@|"));
  const x = JSON.parse(e.message.slice(e.message.indexOf("@@ENV@@|") + "@@ENV@@|".length));
  // @@end@@
  assert.equal(x.code, "timeout");
});
