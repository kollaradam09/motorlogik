/* Finds the maps in a Bosch M3.8 image that carry their own header. Shared by the page (included into
   its script) and the command line (build/core/mapfind.js).

   Layout, worked out on the M3.8.2 DAMOS for 4B0907557B (software 1037359157) against its own flash
   file, where it fits all 189 curves, 111 maps and 18 axis tables exactly:
     axis   [input id][n][n steps]            one byte each; point k is the sum of steps 0..k
     curve  [axis][n values]
     map    [axis 1][axis 2][n1 x n2 values]  values are bytes, the second axis changing fastest
   The steps of an axis add up to 256 at most, and only the first may be 0. The input id is the ECU
   register the axis reads (on that file always 0x40 or more; smaller ids there are program code or
   other data). Maps are packed one after another: 301 of the 317 sit right where the one before ends.

   So a structure only counts when at least MIN_CHAIN of them follow on from each other with no gap.
   Axis tables without values (shared by maps that have no header) help link the chain but aren't
   listed. Maps without their own header, such as the boost control maps, are NOT found: nothing in
   the file says their size or orientation.

   Then the ECU's own pointer table (little-endian words, one per calibration entry) checks each one.
   A structure is listed only when the table points to its header, and not to the start of its values
   or to its second axis: those pointers mean the axes are separate tables shared with a map that has
   no header of its own, which can use them in another order or not at all (on the DAMOS-checked file,
   a gear x temperature map read that way came out transposed). On the DAMOS-checked file and on the
   M3.8.2 and M3.8.3 files tested, the table points to every header found, and this drops 3 or 4 of
   them. With no such table, nothing is listed.

   What it doesn't know: what each map is, and its scaling. Every map gets a neutral name from the
   address of its header (where a DAMOS puts it) and shows raw numbers, until a definition names it. */
const MIN_CHAIN = 4, MIN_ID = 0x40, PTR_WINDOW = 16, PTR_HITS = 8;
function findMaps(B, opts) {
 const N = B.length, hex = v => v.toString(16).toUpperCase();
 const axisAt = p => {
  if (p + 2 > N) return null;
  const id = B[p], n = B[p + 1];
  if (id < MIN_ID || n < 2 || n > 32 || p + 2 + n > N) return null;
  let s = B[p + 2];
  for (let i = 1; i < n; i++) { const d = B[p + 2 + i]; if (!d) return null; s += d; }
  return s <= 256 ? {id, n, p, end: p + 2 + n} : null;
 };
 const options = p => {
  const x = axisAt(p); if (!x) return [];
  const o = [], y = axisAt(x.end);
  if (y && y.end + x.n * y.n <= N) o.push({k: 3, p, end: y.end + x.n * y.n, x, y});
  if (x.end + x.n <= N) o.push({k: 2, p, end: x.end + x.n, x});
  o.push({k: 6, p, end: x.end, x});
  return o;
 };
 // len[p]: the longest chain of structures starting at p; pick[p]: the structure that gives it
 // (on a tie the bigger one: a map before a curve before an axis table). Counting structures rather
 // than bytes matters: scoring by bytes read two neighbouring axis tables and the headerless map after
 // them as one map, with axes that, per the DAMOS, aren't that map's.
 // Two headers in a row can be a map, or an axis table and a curve. That pair counts once either way.
 // When neither reading is followed by more of the chain, nothing tells them apart, and either can be
 // wrong: on the DAMOS-checked file, the boost controller's P-term map sits right after two axis
 // tables (intake temperature, actual boost) that it doesn't use, and the bytes fit both a map on
 // those axes and a curve. So then the bytes are covered but nothing is listed.
 const len = new Int32Array(N + 1), pick = new Array(N + 1);
 const lenAt = e => (e < N ? len[e] : 0);
 for (let p = N - 2; p >= 0; p--) {
  let best = 0, bo = null;
  const opts = options(p), map = opts.find(o => o.k === 3);
  const ax6 = opts.find(o => o.k === 6), next = ax6 && ax6.end < N ? pick[ax6.end] : null;
  const split = map && next && next.k === 2;
  if (split && !lenAt(map.end) && !lenAt(next.end)) { len[p] = 1; pick[p] = {k: 6, p, end: Math.max(map.end, next.end), x: map.x, unsure: true}; continue; }
  for (const o of opts) {
   const l = split && o === ax6 ? 1 + lenAt(next.end) : 1 + lenAt(o.end);
   if (l > best || (l === best && bo && o.k === 3 && bo.k !== 3)) { best = l; bo = o; }
  }
  len[p] = best; pick[p] = bo;
 }
 const starts = [];
 for (let p = 0; p < N; p++) if (len[p] >= MIN_CHAIN) starts.push(p);
 starts.sort((a, b) => len[b] - len[a] || a - b);
 const used = new Uint8Array(N), got = [];
 for (const s of starts) {
  if (used[s]) continue;
  const chain = [];
  for (let p = s; p < N && pick[p] && !used[p]; p = pick[p].end) chain.push(pick[p]);
  if (chain.length < MIN_CHAIN || chain.some(o => used.subarray(o.p, o.end).some(Boolean))) continue;
  for (const o of chain) used.fill(1, o.p, o.end);
  got.push(...chain);
 }
 // The pointer table: words with at least PTR_HITS pointers to found headers among the words around
 // them (PTR_WINDOW each side, same alignment).
 const heads = new Set(got.filter(o => !o.unsure).map(o => o.p)), P = new Set();
 for (const par of [0, 1]) {
  const at = [], pre = [0];
  for (let i = par; i + 1 < N; i += 2) { at.push(i); pre.push(pre[pre.length - 1] + (heads.has(B[i] | B[i + 1] << 8) ? 1 : 0)); }
  for (let j = 0; j < at.length; j++)
   if (pre[Math.min(at.length, j + PTR_WINDOW + 1)] - pre[Math.max(0, j - PTR_WINDOW)] >= PTR_HITS) P.add(B[at[j]] | B[at[j] + 1] << 8);
 }
 const own = o => P.has(o.p) && !P.has(o.k === 3 ? o.y.end : o.x.end) && !(o.k === 3 && P.has(o.y.p));
 const ax = a => ({u: "input " + hex(a.id), a: a.p + 2, w: 1, f: 1, o: 0, l: [], raw: true, id: a.id, steps: true});
 return got.filter(o => o.k !== 6 && own(o))
  .sort((a, b) => (b.k === 3 ? 1 : 0) - (a.k === 3 ? 1 : 0) || a.p - b.p)
  .map(o => {
   const two = o.k === 3, data = two ? o.y.end : o.x.end;
   const m = {n: "Map_" + hex(o.p), p: (two ? "Map at " : "Curve at ") + hex(o.p), t: "Found in the file", c: two ? "Found maps" : "Found curves",
    u: "raw", a: data, w: 1, f: 1, o: 0, s: false, d: "",
    h: "Found from its own header in the file. Motronic AI doesn't know what it controls or its scaling, so values and axes are raw numbers.",
    v: null, found: true, head: o.p, end: o.end};
   if (two) { m.nx = o.y.n; m.ny = o.x.n; m.x = ax(o.y); m.y = ax(o.x); }
   else { m.nx = o.x.n; m.ny = 1; m.x = ax(o.x); }
   return m;
  });
}
if (typeof module === "object" && module.exports) module.exports = {findMaps};
