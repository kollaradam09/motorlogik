// Protocol tests against the simulated ECU (KWP2000 diagnosis only). Run: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Kwp, frame, readFrame, NegativeResponse } = require("../build/kline/kwp.js");
const { SimTransport, SimEcu } = require("../build/kline/sim.js");
const { ByteQueue } = require("../build/kline/transport.js");
const { decodeGroup, decodeDtcs, identify, dtcCode, vagNumber } = require("../build/kline/diag.js");

async function connected(opts = {}) {
  const trace = [];
  const t = new SimTransport(new SimEcu(opts));
  const k = new Kwp(t, (kind, text) => trace.push(`${kind} ${text}`));
  await k.connect();
  await k.startSession();
  return { k, t, trace };
}

test("frames carry the format byte, addresses and checksum", () => {
  assert.deepEqual([...frame(Uint8Array.of(0x10, 0x89))], [0x82, 0x10, 0xf1, 0x10, 0x89, 0x1c]);
  const long = frame(new Uint8Array(70));
  assert.equal(long[0], 0x80);
  assert.equal(long[3], 70);
});

test("frames split across many chunks are reassembled", async () => {
  const q = new ByteQueue();
  const f = frame(Uint8Array.of(0x61, 1, 2, 3), 0xf1, 0x10);
  const p = readFrame(q, 500);
  for (const b of f) { q.push(Uint8Array.of(b)); await new Promise(r => setImmediate(r)); }
  assert.deepEqual([...(await p).data], [0x61, 1, 2, 3]);
});

test("a corrupted frame is rejected", async () => {
  const q = new ByteQueue();
  const f = frame(Uint8Array.of(0x50, 0x89), 0xf1, 0x10);
  f[4] ^= 1;
  q.push(f);
  await assert.rejects(readFrame(q, 200), /Bad checksum/);
});

test("wake-up, key bytes and session", async () => {
  const { k, trace } = await connected();
  assert.deepEqual(k.keyBytes, [0xef, 0x8f]);
  assert.ok(trace.some(l => l.includes("connected")));
  await k.testerPresent();
});

test("nobody answers at the wrong address", async () => {
  const k = new Kwp(new SimTransport());
  await assert.rejects(k.connect(0x17), /didn't answer the wake-up/);
});

test("identification (the simulator's made-up identity)", async () => {
  const { k } = await connected();
  const id = await identify(k);
  assert.equal(id.partNumber, "000906000");
  assert.equal(id.software, "0000000000");
  assert.match(id.component, /SIMULATED ECU/);
});

test("fault codes read, decode and clear", async () => {
  const { k } = await connected();
  const d = decodeDtcs(await k.readDtcs());
  assert.deepEqual(d.map(x => x.code), ["P0101", "P0560"]);
  assert.equal(d[0].vag, 16485);
  assert.match(d[0].text, /Air mass meter/);
  const m = decodeDtcs(await (await connected({ dtcs: ["P1555", "P0420"] })).k.readDtcs());
  assert.deepEqual(m.map(x => [x.code, x.vag]), [["P1555", 17963], ["P0420", 16804]]);
  assert.equal(m[0].text, "No description in Motronic AI");   // no manufacturer (P1) texts: they differ per ECU
  await k.clearDtcs();
  assert.equal(decodeDtcs(await k.readDtcs()).length, 0);
});

test("code numbering", () => {
  assert.equal(dtcCode(0x03, 0x00), "P0300");
  assert.equal(dtcCode(0x12, 0x97), "P1297");
  assert.equal(vagNumber("P0300"), 16684);
  assert.equal(vagNumber("P1297"), 17705);
});

test("measuring groups decode by formula type", async () => {
  const { k } = await connected();
  const g1 = decodeGroup(await k.readGroup(1));
  assert.equal(g1.length, 4);
  assert.equal(g1[0].unit, "rpm");
  assert.ok(g1[0].value > 800 && g1[0].value < 960, `idle ${g1[0].value}`);
  assert.equal(g1[1].value, 90);
  const g2 = decodeGroup(await k.readGroup(2));
  assert.equal(g2[1].unit, "mbar");
  assert.equal(g2[1].value, 1000);
  assert.ok(g2.every(x => x.known));
});

test("an unsupported group is a negative response, and the session survives it", async () => {
  const { k } = await connected();
  await assert.rejects(k.readGroup(250), e => e instanceof NegativeResponse && e.code === 0x31);
  await k.testerPresent();
});

test("the session drops after 5 s of silence, like the real ECU", { timeout: 9000 }, async () => {
  const { k } = await connected();
  await new Promise(r => setTimeout(r, 5200));
  await assert.rejects(k.testerPresent(), /Timed out/);
});
