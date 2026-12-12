// Every way a connection or a diagnosis request can fail ends in a plain-language title and what to do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
const { explain, explainedError } = require("../build/kline/errors.js");

async function connected(opts = {}) {
  const ecu = new SimEcu(opts);
  const k = new Kwp(new SimTransport(ecu, { p2: 1 }));
  await k.connect();
  return { k, ecu };
}
const failure = async (p, op = "diag") => { try { await p; } catch (e) { return explain(e, op); } assert.fail("expected a failure"); };

test("no answer to the wake-up", async () => {
  const x = await failure(new Kwp(new SimTransport()).connect(0x17), "connect");
  assert.equal(x.code, "no-wake");
  assert.match(x.detail, /ignition/);
});

test("no answer to the wake-up mentions KW1281", async () => {
  const x = await failure(new Kwp(new SimTransport()).connect(0x17), "connect");
  assert.match(x.detail, /Only KWP2000 is supported on the K-line so far/);
});

test("a request the ECU doesn't support", async () => {
  const { k } = await connected();
  const x = await failure(k.readGroup(250));
  assert.equal(x.code, "unsupported");
  assert.match(x.detail, /isn't tested on M3.8 or M5 yet/);
});

test("cable problems", () => {
  assert.equal(explain(new Error("Couldn't open COM4: Access denied"), "connect").code, "port-busy");
  assert.equal(explain(new Error("Port is not open"), "diag").code, "port-gone");
  assert.equal(explain(new Error("Didn't hear our own bytes back on the K-line."), "connect").code, "echo");
  assert.equal(explain(new Error("Bad checksum on received frame 01 02"), "diag").code, "noise");
  assert.equal(explain(new Error("Timed out after 1000 ms"), "diag").code, "timeout");
});

test("errors cross to the page as JSON", () => {
  const e = explainedError(new Error("Timed out after 1000 ms"), "diag");
  assert.ok(e.message.startsWith("MOTRONICAI|"));
  const x = JSON.parse(e.message.slice(e.message.indexOf("MOTRONICAI|") + "MOTRONICAI|".length));
  assert.equal(x.code, "timeout");
});
