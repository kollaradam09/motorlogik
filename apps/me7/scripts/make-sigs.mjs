// Builds ui/me7sigs.json: how to find each built-in map in ME7.5 software Motorlogik ME7 has no
// definition for. It also refreshes the stock bytes embedded in ui/editor_defs.json, so every
// built-in map, axis and axis count is there. Run it with the stock 8N0906018BH flash (software 1037362999), whose map
// addresses in ui/editor_defs.json are checked against its DAMOS:
//   node scripts/make-sigs.mjs path/to/stock.bin
// For every map, its x axis and its y axis it stores:
//   s    code signatures: the instructions around each place the ECU code loads the address,
//        with the address and other operands masked out, kept only when unique in the stock flash.
//        [pattern hex with ".." for masked bytes, offset of the address word, encoding, d]
//        encoding "seg" is the low 16 bits; 0-3 is a DPP page offset; d is how many bytes before
//        the object the code points (a count word or byte in front of an axis).
//   b    the object's own stock bytes (with neighbours when it is short), and where it starts in them.
//   cnt  1 or 2 when a count byte or word equal to the axis length sits in front of the axis.
// The file holds masked code fragments and stock calibration bytes, never the flash itself.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = process.argv[2];
if (!bin) throw new Error("Usage: node scripts/make-sigs.mjs stock.bin");
const REF = readFileSync(bin);
const defs = JSON.parse(readFileSync(join(root, "ui/editor_defs.json"), "utf8"));
const sw = REF.toString("latin1", 0x183c8, 0x183c8 + 10);
if (sw !== "1037362999") throw new Error(`${bin} is software ${sw}; the map addresses were checked against 1037362999.`);
const S = REF.toString("latin1");

// Opcodes whose instruction carries a 16-bit operand in its third and fourth byte.
const IMM = new Set([0xe6, 0xe7, 0xf2, 0xf3, 0xf6, 0xf7, 0xda, 0xca, 0xea, 0xd7, 0xc4, 0xd4, 0xe4, 0xf4, 0x84, 0x94, 0xa4, 0xb4]);
for (let h = 0; h < 0x80; h += 0x10) for (const l of [2, 3, 6, 7]) IMM.add(h | l);

const objects = m => [["d", m.a, m.nx * m.ny, m.w], ...["x", "y"].filter(k => m[k]?.a != null).map(k => [k, m[k].a, k === "x" ? m.nx : m.ny, m[k].w])];
const spans = defs.maps.flatMap(m => objects(m).map(([, a, n, w]) => [a, a + n * w]));
const inCal = p => (p >= 0x10000 && p < 0x20000) || spans.some(([s, e]) => p >= s && p < e);
const encs = A => { const E = 0x800000 + A; return [["seg", E & 0xffff], ...[0, 1, 2, 3].map(k => [k, (k << 14) | (E & 0x3fff)])]; };
const reEsc = c => "\\x" + c.toString(16).padStart(2, "0");
const count = (re, s) => { let n = 0; re.lastIndex = 0; while (re.exec(s)) if (++n > 1) break; return n; };

const out = {};
let nsig = 0;
for (const m of defs.maps) {
  const o = {};
  for (const [key, a, n, w] of objects(m)) {
    const sigs = [], seen = new Set();
    for (const d of [0, 1, 2]) for (const [enc, wv] of encs(a - d)) {
      const needle = String.fromCharCode(wv & 255, wv >> 8);
      for (let p = S.indexOf(needle); p >= 0; p = S.indexOf(needle, p + 1)) {
        if (p % 2 || inCal(p)) continue;
        let s = Math.max(0, p - 12); s -= s % 2;
        const win = REF.subarray(s, p + 10), mask = Array(win.length).fill(true);
        mask[p - s] = mask[p - s + 1] = false;
        for (let q = 0; q + 3 < win.length; q += 2) if (IMM.has(win[q])) mask[q + 2] = mask[q + 3] = false;
        const hex = [...win].map((c, i) => (mask[i] ? c.toString(16).padStart(2, "0") : "..")).join("");
        if (seen.has(hex)) continue;
        const re = new RegExp([...win].map((c, i) => (mask[i] ? reEsc(c) : "[\\s\\S]")).join(""), "g");
        if (count(re, S) !== 1) continue;
        seen.add(hex);
        sigs.push([hex, p - s, enc, d]);
      }
    }
    const L = n * w, s0 = L >= 8 ? a : a - 8, e0 = L >= 8 ? a + L : a + L + 8;
    let cnt = null;
    if (key !== "d" && n > 1) { if (w === 2 && REF.readUInt16LE(a - 2) === n) cnt = 2; else if (w === 1 && REF[a - 1] === n) cnt = 1; }
    o[key] = { s: sigs.slice(0, 16), b: [REF.subarray(s0, e0).toString("hex"), a - s0], cnt };
    nsig += o[key].s.length;
  }
  out[m.n] = o;
}
writeFileSync(join(root, "ui/me7sigs.json"), JSON.stringify({ ref: sw, maps: out }));

// Stock bytes: what was embedded before, plus every map, axis and axis count, merged.
const keep = new Uint8Array(REF.length);
for (const [a, b64] of defs.stock) keep.fill(1, a, a + Buffer.from(b64, "base64").length);
for (const m of defs.maps) for (const [k, a, n, w] of objects(m)) keep.fill(1, k === "d" ? a : a - 2, a + n * w);
keep.fill(1, 0x183c8, 0x183c8 + 10); keep.fill(1, 0x111e7, 0x111e7 + 12); // software and part number, so the built-in image identifies itself
const stock = [];
for (let i = 0; i < keep.length; i++) {
  if (!keep[i]) continue;
  let j = i;
  while (j < keep.length && (keep[j] || keep.subarray(j, j + 16).some(Boolean))) j++;
  stock.push([i, REF.subarray(i, j).toString("base64")]);
  i = j;
}
defs.stock = stock;
writeFileSync(join(root, "ui/editor_defs.json"), JSON.stringify(defs).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) + "\n");
console.log(`ui/me7sigs.json: ${defs.maps.length} maps, ${nsig} code signatures; ui/editor_defs.json: ${stock.length} stock regions`);
