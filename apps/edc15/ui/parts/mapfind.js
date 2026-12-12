/* Finds the maps in a Bosch EDC15 image from the file itself.
   Shared by the page (included into its script) and the command line (build/core/mapfind.js).

   EDC15 stores each map with its own description in front of it, all 16-bit little-endian:
     [input id][count][axis values, rising] ([input id][count][axis values, rising]) [data]
   The input id names the ECU value the axis is read from (engine speed, pedal, ...). The data
   follows the axes, with the second axis changing fastest. Checked on VAG EDC15P, EDC15V and
   EDC15VM reads (1.4 and 1.9 TDI, 2.5 V6 TDI): 70-99 % of the bytes tuners changed fall inside maps
   found this way; the rest are tables stored without a description of their own, and checksums.

   What it doesn't know: what each map is, and its scaling. So every map gets a neutral name from
   its address and shows raw numbers, until a definition names it. */
function findMaps(T, opts) {
 opts = opts || {};
 const n = T.length, u = i => T[i] | T[i + 1] << 8, MAXN = 40;
 // Input ids are ECU RAM addresses: on the VAG reads checked, every tuned map's ids are 0xC000 and
 // up. Lower numbers here are almost always program code that happens to look like a header.
 const idOk = id => id >= 0xc000 && id !== 0xffff;
 const rising = (p, k) => { for (let i = 1; i < k; i++) if (u(p + 2 * i) <= u(p + 2 * i - 2)) return false; return true; };
 const cand = [];
 for (let p = 0; p + 8 <= n; p += 2) {
  const id1 = u(p), n1 = u(p + 2);
  if (!idOk(id1) || n1 < 2 || n1 > MAXN || p + 4 + 2 * n1 > n || !rising(p + 4, n1)) continue;
  const q = p + 4 + 2 * n1, id2 = q + 4 <= n ? u(q) : 0, n2 = q + 4 <= n ? u(q + 2) : 0;
  if (idOk(id2) && n2 >= 2 && n2 <= MAXN && q + 4 + 2 * n2 <= n && rising(q + 4, n2)) {
   const d = q + 4 + 2 * n2, end = d + 2 * n1 * n2;
   if (end <= n) cand.push({p, id1, n1, a1: p + 4, id2, n2, a2: q + 4, d, end});
  } else if (n1 >= 3) cand.push({p, id1, n1, a1: p + 4, d: q, end: q + 2 * n1}); // 2-point curves are mostly code
 }
 // A curve whose input id is used by no other candidate in the whole file is most likely chance.
 // The second header of a 2-axis map also reads as a curve on its own: that one isn't counted again.
 const inner = new Set(cand.filter(c => c.id2).map(c => c.a2 - 4)), seen = {};
 for (const c of cand) {
  if (inner.has(c.p)) continue;
  seen[c.id1] = (seen[c.id1] || 0) + 1;
  if (c.id2) seen[c.id2] = (seen[c.id2] || 0) + 1;
 }
 // Two rising axes with valid ids rarely happen by chance, so 2-axis maps are kept as found;
 // a curve needs its input id to be used somewhere else in the file too.
 const ok = cand.filter(c => c.id2 || seen[c.id1] > 1);
 // Keep maps that don't overlap: 2-axis maps first, then the larger ones.
 ok.sort((a, b) => (b.id2 ? 1 : 0) - (a.id2 ? 1 : 0) || (b.end - b.p) - (a.end - a.p) || a.p - b.p);
 const used = new Uint8Array(n), out = [];
 for (const c of ok) {
  let free = true;
  for (let i = c.p; i < c.end; i++) if (used[i]) { free = false; break; }
  if (!free) continue;
  used.fill(1, c.p, c.end);
  out.push(c);
 }
 // Two-axis maps first (a curve is more often a chance match), each group by address.
 out.sort((a, b) => (b.id2 ? 1 : 0) - (a.id2 ? 1 : 0) || a.p - b.p);
 const hex = v => v.toString(16).toUpperCase();
 return out.map(c => {
  const name = "Map_" + hex(c.d);
  const ax = (a, id) => ({u: "input " + hex(id), a, w: 2, f: 1, o: 0, l: [], raw: true, id});
  // Page layout: rows x columns with the column changing fastest. The data's fastest axis is the
  // second one, so it becomes the columns.
  const m = {n: name, p: (c.id2 ? "Map at " : "Curve at ") + hex(c.d),
   t: "Found in the file", c: c.id2 ? "Found maps" : "Found curves", u: "raw", a: c.d, w: 2, f: 1, o: 0, s: false, d: "",
   h: "Found from the map's own description in the file. @@NAME@@ doesn't know what it controls or its scaling, so values are raw numbers. Check it against a definition and a stock file before changing it.",
   v: null, found: true, head: c.p, end: c.end};
  if (c.id2) { m.nx = c.n2; m.ny = c.n1; m.x = ax(c.a2, c.id2); m.y = ax(c.a1, c.id1); }
  else { m.nx = c.n1; m.ny = 1; m.x = ax(c.a1, c.id1); }
  return m;
 });
}
if (typeof module === "object" && module.exports) module.exports = {findMaps};
