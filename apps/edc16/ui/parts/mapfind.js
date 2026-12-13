/* Finds the maps in a Bosch EDC16 image from the file itself.
   Shared by the page (included into its script) and the command line (build/core/mapfind.js).

   EDC16 stores most maps and curves with their own description in front, all 16-bit big-endian
   (most significant byte first: EDC16 runs on a PowerPC):
     map:   [count 1][count 2][axis 1: count 1 values, rising][axis 2: count 2 values, rising][data]
     curve: [count][axis: count values, rising][data]
   Axis values and data are signed. The data follows the axes, with the second axis changing fastest.
   Only the calibration is searched: from the last copy of the software number (1037…, 16 bytes into
   a 64 KB block; 0x1C0000 in 2 MB reads) to the end of the file. Without that block nothing is found.

   Checked against three EDC16 definitions (A2L) with their images (EDC16U31 1.9 TDI x2, EDC16CP34
   3.0 TDI): 85-89 % of the maps and curves that carry their own axes are found, and 92-93 % of what
   is found is one of them. On VAG stock and tuned reads, 77-91 % of the bytes tuners changed fall
   inside found maps. Not found: maps that share axes stored elsewhere (no description of their own;
   EDC16CP34 tunes change many of them), and checksums.

   What it doesn't know: what each map is, and its scaling. So every map gets a neutral name from
   its address and shows raw numbers, until a definition names it. */
function findMaps(T) {
 const n = T.length, MAXN = 64;
 const u = i => T[i] << 8 | T[i + 1], s = i => (u(i) << 16) >> 16;
 // The calibration block: the last 64 KB block with the software number 16 bytes in.
 let lo = -1;
 for (let b = 0; b + 0x1a <= n; b += 0x10000) {
  let ok = T[b + 0x10] === 0x31 && T[b + 0x11] === 0x30 && T[b + 0x12] === 0x33 && T[b + 0x13] === 0x37;
  for (let i = 0x14; ok && i < 0x1a; i++) ok = T[b + i] >= 0x30 && T[b + i] <= 0x39;
  if (ok) lo = b;
 }
 if (lo < 0) return [];
 const rising = (p, k) => { for (let i = 1; i < k; i++) if (s(p + 2 * i) <= s(p + 2 * i - 2)) return false; return true; };
 const cand = [];
 for (let p = lo; p + 8 <= n; p += 2) {
  const n1 = u(p);
  if (n1 < 2 || n1 > MAXN) continue;
  const n2 = u(p + 2), a2 = p + 4 + 2 * n1;
  if (n2 >= 2 && n2 <= MAXN && a2 + 2 * n2 <= n && rising(p + 4, n1) && rising(a2, n2)) {
   const d = a2 + 2 * n2, end = d + 2 * n1 * n2;
   if (end <= n) { cand.push({p, n1, a1: p + 4, n2, a2, d, end}); continue; }
  }
  const d = p + 2 + 2 * n1, end = d + 2 * n1;
  if (end <= n && rising(p + 2, n1)) cand.push({p, n1, a1: p + 2, d, end});
 }
 // Keep what doesn't overlap: 2-axis maps first, then the larger ones.
 cand.sort((a, b) => (b.n2 ? 1 : 0) - (a.n2 ? 1 : 0) || (b.end - b.p) - (a.end - a.p) || a.p - b.p);
 const used = new Uint8Array(n), kept = [];
 for (const c of cand) {
  let free = true;
  for (let i = c.p; i < c.end; i++) if (used[i]) { free = false; break; }
  if (!free) continue;
  used.fill(1, c.p, c.end);
  kept.push(c);
 }
 // 2-point curves and 2 x 2 maps happen by chance far more often than larger ones. Real ones sit
 // packed with other maps, so they are kept only right next to another find.
 const starts = new Set(kept.map(c => c.p)), ends = new Set(kept.map(c => c.end));
 const tiny = c => c.n1 === 2 && (!c.n2 || c.n2 === 2);
 const beside = c => starts.has(c.end) || starts.has(c.end + 2) || ends.has(c.p) || ends.has(c.p - 2);
 const out = kept.filter(c => !tiny(c) || beside(c));
 out.sort((a, b) => (b.n2 ? 1 : 0) - (a.n2 ? 1 : 0) || a.p - b.p);
 const hex = v => v.toString(16).toUpperCase();
 return out.map(c => {
  const ax = a => ({u: "axis", a, w: 2, f: 1, o: 0, l: [], raw: true, be: true, s: true});
  // Page layout: rows x columns with the column changing fastest. The data's fastest axis is the
  // second one, so it becomes the columns.
  const m = {n: "Map_" + hex(c.d), p: (c.n2 ? "Map at " : "Curve at ") + hex(c.d),
   t: "Found in the file", c: c.n2 ? "Found maps" : "Found curves", u: "raw", a: c.d, w: 2, f: 1, o: 0, s: true, be: true, d: "",
   h: "Found from the map's own description in the file. @@NAME@@ doesn't know what it controls or its scaling, so values are raw numbers. Check it against a definition and a stock file before changing it.",
   v: null, found: true, head: c.p, end: c.end};
  if (c.n2) { m.nx = c.n2; m.ny = c.n1; m.x = ax(c.a2); m.y = ax(c.a1); }
  else { m.nx = c.n1; m.ny = 1; m.x = ax(c.a1); }
  return m;
 });
}
if (typeof module === "object" && module.exports) module.exports = {findMaps};
