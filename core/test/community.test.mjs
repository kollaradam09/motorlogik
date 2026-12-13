// Community definitions (motorlogik-definition/1): the card is checked, plain map descriptions become
// an xdfkit model only when every detail is given and fits the read, and nothing is ever guessed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const c = require("../build/core/community.js");

const SHA = "a".repeat(64);
const card = (over = {}) => ({
  standard: c.STANDARD, family: c.FAMILY,
  read: { partNumber: "8P0907115K", hardware: "0261S02341", software: "1037386817", size: 2097152, sha256: SHA },
  author: "someone", made: "Found in the file, named by comparing stock with a Stage 1 file.",
  maps: [{ name: "TEST", source: "stock-vs-tuned", confidence: "medium" }],
  definition: { schema: "xdfkit-model/1", categories: [], objects: [{ id: "TEST", shape: "value" }] },
  ...over,
});
const plain = (over = {}) => ({ name: "TEST", address: "0x100", rows: 2, cols: 3, bits: 16, endian: "little", factor: 0.5, offset: -10, unit: "°", source: "found-in-file", confidence: "low", ...over });

test("a card is read and checked", () => {
  const s = c.parseSubmission(JSON.stringify(card()), "x.mldef.json");
  assert.equal(s.family, c.FAMILY);
  assert.equal(s.read.software, "1037386817");
  assert.deepEqual(s.maps, [{ name: "TEST", source: "stock-vs-tuned", confidence: "medium" }]);
});

test("cards that aren't complete or honest are refused", () => {
  const bad = (o, re) => assert.throws(() => c.parseSubmission(JSON.stringify(card(o)), "x"), re);
  bad({ standard: "other/1" }, /isn't a motorlogik-definition\/1 file/);
  bad({ family: "NOT_THIS_ONE" }, /is for NOT_THIS_ONE/);
  bad({ read: { software: "1", size: 1, sha256: "xyz" } }, /SHA-256/);
  bad({ read: { size: 1, sha256: SHA } }, /read.software or read.partNumber/);
  bad({ definition: { objects: [] } }, /no definition with maps/);
  bad({ maps: [{ name: "TEST", source: "damos", confidence: "high" }] }, /source must be one of/);
  bad({ maps: [{ name: "TEST", source: "own-logging", confidence: "sure" }] }, /confidence/);
  assert.throws(() => c.parseSubmission("{not json", "x"), /isn't valid JSON/);
});

test("plain maps become an xdfkit model", () => {
  const { model, notes } = c.modelFromPlain([plain({ x: { address: 0x10, bits: 8, factor: 100, unit: "rpm" }, y: { address: "0x20", bits: 16, endian: "big", signed: true } })], 0x1000);
  const o = model.objects[0];
  assert.deepEqual([o.id, o.address, o.shape, o.rows, o.cols], ["TEST", "0x100", "2d", 2, 3]);
  assert.deepEqual(o.data, { bits: 16, endian: "little" });
  assert.deepEqual(o.value.conversion, { factor: 0.5, offset: -10 });
  assert.equal(o.x.address, "0x10");
  assert.deepEqual(o.y.data, { bits: 16, endian: "big", signed: true });
  assert.deepEqual(notes, [{ name: "TEST", source: "found-in-file", confidence: "low" }]);
  const one = c.modelFromPlain([plain({ rows: 1, cols: 1, bits: 8, endian: undefined })], 0x1000).model.objects[0];
  assert.equal(one.shape, "value");
});

test("nothing is guessed: byte order, size and place must be given and fit", () => {
  const bad = (m, re, size = 0x1000) => assert.throws(() => c.modelFromPlain([plain(m)], size), re);
  bad({ endian: undefined }, /need endian "little" or "big"/);
  bad({ bits: 32 }, /bits must be 8 or 16/);
  bad({ address: "0xFFF" }, /run past the end/);
  bad({ address: "here" }, /address must be/);
  bad({ factor: 0 }, /factor/);
  bad({ x: { address: 0xFFF, bits: 16, endian: "little" } }, /x axis .* runs past the end/);
  bad({ source: undefined }, /source/);
  bad({ confidence: "certain" }, /confidence/);
  bad({ name: "1abc" }, /name must be/);
  assert.throws(() => c.modelFromPlain([plain(), plain()], 0x1000), /two maps are called TEST/);
  assert.throws(() => c.modelFromPlain([], 0x1000), /at least one map/);
});

test("the share link fills in the form and never carries the read", () => {
  const u = new URL(c.shareUrl(card()));
  assert.equal(u.origin + u.pathname, `https://github.com/${c.REPO}/issues/new`);
  assert.equal(u.searchParams.get("template"), "definition.yml");
  assert.equal(u.searchParams.get("software"), "1037386817");
  assert.equal(u.searchParams.get("read_sha256"), SHA);
  assert.ok(u.toString().length < 1000);
  assert.equal(c.fileName(card()), `${c.FAMILY.replace(".", "")}-1037386817.mldef.json`);
});
