/* Finds the maps in a Bosch MED9.1 image by following the ECU's own program.
   Shared by the page (included into its script) and the command line (build/core/mapfind.js).

   Most MED9 tuning maps have no description of their own in the calibration: they share axes
   stored elsewhere. So the maps are found where the program uses them. MED9 runs on a PowerPC; the
   flash sits 0x400000 higher in its memory (file offset 0x1C0000 is address 0x5C0000) and register
   r2 points into the calibration. The finder walks the program once and notes, for every call, what
   the calling code put in the argument registers, then reads what the routines are:
   - an axis lookup gets an axis ([count][points], rising) in r3 and returns where the input falls;
     the result is kept in RAM for maps and curves that share the axis;
   - a map on shared axes gets its data in r3 and two axis results in r5 (rows) and r6 (columns);
   - a map or curve with axes of its own gets its start in r3 ([count]([count])[axis]([axis])[data]);
     the layout is the one every call of that routine fits; or the call passes the count, axis and
     data addresses one by one;
   - curves on a shared axis are often read in line: an axis result picks two neighbouring values.
   Which routine is which is worked out from each file, not from fixed addresses. 8 or 16-bit and
   signed come from the loads the routine itself uses (lbz, lhz, lha, extsb, extsh).

   Checked on MED9.1 2.0 TFSI files. Against two definitions (A2L) with their images: 96-98% of the
   maps listed are right (start, size and width), and they are 86-92% of the definition's maps with
   axes of their own and 65-73% of those on shared axes. On three real reads (A3, A6, S3) it lists 55
   of the 62 tables a commercial tool's driver names (the other 7 are single values), and 96-97% of the
   calibration bytes a Stage 1 tune changed lie inside a found map. Calibration-only files (as
   definitions come) have no program, so nothing is found in them. What it doesn't know: what each map
   is, and its scaling. So every map gets a neutral name from its address and shows raw numbers, until
   a definition names it. */
function findMaps(T) {
 const n = T.length, u32 = p => ((T[p] << 24) | (T[p + 1] << 16) | (T[p + 2] << 8) | T[p + 3]) >>> 0;
 const s16 = v => ((v & 0xffff) ^ 0x8000) - 0x8000;
 if (n < 0x100000) return [];
 // r2 and r13 from the start-up code: lis rN,hi then addi/ori rN,rN,lo.
 const base = rn => {
  const count = new Map();
  for (let p = 0; p + 24 <= Math.min(n, 0x200000); p += 4) {
   const w = u32(p);
   if (w >>> 26 !== 15 || ((w >>> 21) & 31) !== rn || ((w >>> 16) & 31) !== 0) continue;
   const hi = (w & 0xffff) * 0x10000;
   for (let q = p + 4; q < p + 24; q += 4) {
    const v = u32(q), op = v >>> 26;
    if (((v >>> 21) & 31) !== rn || ((v >>> 16) & 31) !== rn) continue;
    const r = op === 14 ? hi + s16(v) : op === 24 ? hi + (v & 0xffff) : null;
    if (r !== null) { count.set(r, (count.get(r) || 0) + 1); break; }
   }
  }
  let best = null, c = 0;
  for (const [v, k] of count) if (k > c) { best = v; c = k; }
  return best;
 };
 const r2 = base(2), r13 = base(13);
 if (r2 === null) return [];
 const FLASH = 0x400000, cal0 = ((r2 - FLASH) & ~0x3ffff) >>> 0, cal1 = Math.min(n, cal0 + 0x40000);
 if (r2 - FLASH < 0x40000 || r2 - FLASH >= n) return [];
 const inCal = a => a >= cal0 && a < cal1;
 const calOf = v => (v && (v.k === "addr") && inCal(v.v - FLASH)) ? v.v - FLASH : -1;

 /* ---------- one pass over the program ---------- */
 const LD = {34: [1, false], 35: [1, false], 40: [2, false], 41: [2, false], 42: [2, true], 43: [2, true], 32: [4, false], 33: [4, false]};
 const ST = {38: 1, 39: 1, 44: 2, 45: 2, 36: 4, 37: 4};
 const calls = [], storeRet = new Map(), reads = [];
 let regs = new Map(), pend = new Map(), dead = false;
 const at = (rA, d) => {
  if (rA === 0) return d;
  if (rA === 2) return r2 + d;
  if (rA === 13 && r13 !== null) return r13 + d;
  const v = regs.get(rA);
  return v && (v.k === "imm" || v.k === "addr") ? v.v + d : null;
 };
 const signedAfter = (p, r) => {   // an extsb/extsh of r within the next few instructions
  for (let q = p + 4; q < p + 24 && q < cal0; q += 4) {
   const w = u32(q);
   if (w >>> 26 === 31 && ((w >>> 21) & 31) === r && [954, 922].includes((w >>> 1) & 0x3ff)) return true;
  }
  return false;
 };
 for (let p = 0; p < cal0; p += 4) {
  // Where a forward jump lands: if the code just above only runs from elsewhere (it follows a jump),
  // keep what the jump knew, minus registers that other path set.
  if (pend.has(p)) {
   if (dead) { const m = new Map(pend.get(p)); for (const r of regs.keys()) m.set(r, null); regs = m; dead = false; }
   pend.delete(p);
  }
  const w = u32(p), op = w >>> 26, rD = (w >>> 21) & 31, rA = (w >>> 16) & 31;
  if (w === 0x4e800020) { regs = new Map(); dead = true; continue; }   // blr
  if (op === 18) {                                                    // b, bl
   let li = w & 0x03fffffc; if (li & 0x02000000) li -= 0x04000000;
   const t = w & 2 ? li : p + li;
   if (w & 1) {
    calls.push({site: p, t, r: [3, 4, 5, 6, 7, 8].map(r => regs.get(r) || null)});
    for (const r of [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) regs.delete(r);
    regs.set(3, {k: "ret", site: p});
   } else {
    if (t > p && t < p + 0x400 && !pend.has(t)) pend.set(t, new Map(regs));
    regs = new Map(); dead = true;
   }
   continue;
  }
  if (op === 15) {                                                    // lis / addis
   const v = regs.get(rA);
   regs.set(rD, rA === 0 ? {k: "imm", v: (w & 0xffff) * 0x10000} : v && v.k === "imm" ? {k: "imm", v: v.v + (w & 0xffff) * 0x10000} : null);
   continue;
  }
  if (op === 14) {                                                    // addi / li
   const t = regs.get(rA);
   if (rA && t && t.k === "entry") { regs.set(rD, {k: "eoff", v: t.v, d: s16(w)}); continue; }
   const a = at(rA, s16(w));
   regs.set(rD, a === null ? null : rA === 0 ? {k: "imm", v: a} : {k: "addr", v: a});
   continue;
  }
  if (op === 24) {                                                    // ori rA,rS,u
   const v = regs.get(rD);
   regs.set(rA, v && (v.k === "imm" || v.k === "addr") ? {k: "addr", v: v.v + (w & 0xffff)} : null);
   continue;
  }
  if (LD[op]) {
   const b = regs.get(rA), [wd, sg] = LD[op];
   if (rA && b && b.k === "entry") { regs.set(rD, wd < 4 ? {k: "eload", v: b.v, d: s16(w), w: wd} : null); continue; }
   if (b && b.k === "addrx" && s16(w) === 0) reads.push({a: b.v, src: b.src, w: wd, s: sg || signedAfter(p, rD)});
   const a = at(rA, s16(w));
   regs.set(rD, a === null ? null : {k: "load", v: a, w: wd, s: sg});
   continue;
  }
  if (ST[op]) {
   const a = at(rA, s16(w)), v = regs.get(rD);
   if (a !== null && v && v.k === "ret") { if (!storeRet.has(a)) storeRet.set(a, []); storeRet.get(a).push(v.site); }
   continue;
  }
  if (op === 21) {                                                    // rlwinm rA,rS,SH,MB,ME
   const v = regs.get(rD), sh = (w >>> 11) & 31, mb = (w >>> 6) & 31, me = (w >>> 1) & 31;
   if (v && sh === 16 && mb === 16 && me === 31 && (v.k === "ret" || (v.k === "load" && v.w === 4))) regs.set(rA, {k: "idx", src: v.k === "ret" ? {site: v.site} : {v: v.v}});
   else if (v && v.k === "idx" && sh === 1) regs.set(rA, v);
   else regs.set(rA, null);
   continue;
  }
  if (op === 31) {
   const xo = (w >>> 1) & 0x3ff, rB = (w >>> 11) & 31;
   if ([151, 407, 215, 183, 247, 439, 695, 663].includes(xo)) continue;   // indexed stores
   const A = regs.get(rA), B = regs.get(rB);
   const ad = [A, B].find(v => v && (v.k === "addr" || v.k === "addrx")), ix = [A, B].find(v => v && v.k === "idx");
   if (xo === 444 && rB === rD) { regs.set(rA, regs.get(rD) || null); continue; }   // mr
   if (xo === 266) {                                                  // add
    if (rA === rB && A && A.k === "idx") regs.set(rD, A);
    else if (ad) regs.set(rD, {k: "addrx", v: ad.v, src: ix ? ix.src : ad.src || null});
    else regs.set(rD, null);
    continue;
   }
   if (xo === 23 && ad) { regs.set(rD, {k: rD === 3 ? "ptrtab" : "entry", v: ad.v}); continue; }   // lwzx: an entry of a table of pointers
   if ([87, 279, 343].includes(xo) && ad) {                          // lbzx lhzx lhax
    const src = ix ? ix.src : ad.src || null;
    if (src) reads.push({a: ad.v, src, w: xo === 87 ? 1 : 2, s: xo === 343 || signedAfter(p, rD)});
    regs.set(rD, null); continue;
   }
   if ([444, 28, 60, 124, 316, 412, 476, 954, 922, 24, 536, 792, 824].includes(xo)) { regs.set(rA, null); continue; }
   regs.set(rD, null); continue;
  }
  if ([16, 17, 19, 10, 11].includes(op)) continue;
  if ([28, 29, 20, 23].includes(op)) { regs.set(rA, null); continue; }
  regs.set(rD, null);
 }

 /* ---------- what each routine is ---------- */
 const body = new Map();     // routine -> {b: byte loads, h: halfword loads, s: signed}
 const loadsOf = (t, deep = true) => {
  if (deep && body.has(t)) return body.get(t);
  const r = {b: 0, h: 0, s: false};
  for (let q = t, i = 0; i < 120 && q >= 0 && q + 4 <= cal0; i++, q += 4) {
   const w = u32(q), op = w >>> 26, xo = (w >>> 1) & 0x3ff;
   if (w === 0x4e800020) break;
   if (deep && op === 18 && (w & 3) === 1) {                          // what a routine it calls loads counts too
    let li = w & 0x03fffffc; if (li & 0x02000000) li -= 0x04000000;
    const c = loadsOf(q + li, false); r.b += c.b; r.h += c.h;
   }
   if (op === 34 || (op === 31 && xo === 87)) r.b++;
   if (op === 40 || op === 42 || (op === 31 && (xo === 279 || xo === 343))) r.h++;
   if (op === 42 || (op === 31 && [343, 954, 922].includes(xo))) r.s = true;
  }
  if (deep) body.set(t, r);
  return r;
 };
 const rd = (p, w, s) => w === 1 ? (s ? (T[p] << 24) >> 24 : T[p]) : (s ? (((T[p] << 8) | T[p + 1]) << 16) >> 16 : (T[p] << 8) | T[p + 1]);
 const rising = (p, k, w, s) => { for (let i = 1; i < k; i++) if (rd(p + i * w, w, s) <= rd(p + (i - 1) * w, w, s)) return false; return true; };
 const MAXN = 64;
 /** An axis [count][points] of width w at a, or null. */
 const axisAt = (a, w) => {
  if (!inCal(a)) return null;
  const k = rd(a, w, false);
  if (k < 2 || k > MAXN || a + w * (k + 1) > cal1) return null;
  for (const s of [false, true]) if (rising(a + w, k, w, s)) return {a: a + w, n: k, w, s};
  return null;
 };
 const site = new Map(calls.map(c => [c.site, c]));
 // Results kept in RAM: from a call's return (stored) or a slot handed to the routine in r5.
 // A RAM word stored from lookups of different axes links to none of them. Some lookups are
 // instead handed the word in r5 to fill; there the first such call in the program is taken.
 const fromVar = new Map();
 for (const [v, sites] of storeRet) {
  const cs = sites.map(x => site.get(x)), a0 = cs[0] && calOf(cs[0].r[0]);
  if (cs.every(c => c && calOf(c.r[0]) === a0 && c.t === cs[0].t)) fromVar.set(v, sites[0]);
 }
 for (const c of calls) { const v = c.r[2]; if (v && v.k === "load" && v.w === 4 && calOf(c.r[0]) >= 0 && !storeRet.has(v.v) && !fromVar.has(v.v)) fromVar.set(v.v, c.site); }
 const feeder = v => v && v.k === "load" && v.w === 4 && fromVar.has(v.v) ? site.get(fromVar.get(v.v)) : null;
 const srcSite = src => !src ? null : src.site !== undefined ? site.get(src.site) : fromVar.has(src.v) ? site.get(fromVar.get(src.v)) : null;
 // A map on shared axes: r3 data, r5 and r6 both results of calls that got an axis in r3.
 const axisArg = v => calOf(v) >= 0 || (v && (v.k === "ptrtab" || (v.k === "eoff" && v.d === 0)));
 const isShared = c => (calOf(c.r[0]) >= 0 || (c.r[0] && c.r[0].k === "ptrtab")) && [c.r[2], c.r[3]].every(v => { const f = feeder(v); return f && axisArg(f.r[0]); });
 const axisRoutines = new Set();
 for (const c of calls) if (isShared(c)) for (const v of [c.r[2], c.r[3]]) axisRoutines.add(feeder(v).t);
 for (const r of reads) { const f = srcSite(r.src); if (f && calOf(f.r[0]) >= 0) axisRoutines.add(f.t); }
 const tableOf = t => { const out = []; for (let p = t; inCal(p) && p + 4 <= cal1; p += 4) { const v = u32(p) - FLASH; if (!inCal(v)) break; out.push(v); } return out; };
 // The axis (or, from a table of pointers, the list of axes) a lookup call was given.
 const axesOf = c => {
  if (!c || !axisRoutines.has(c.t)) return null;
  const L = loadsOf(c.t), w = L.h && !L.b ? 2 : L.b && !L.h ? 1 : 0, v = c.r[0];
  const list = calOf(v) >= 0 ? [calOf(v)] : v && (v.k === "ptrtab" || (v.k === "eoff" && v.d === 0)) && inCal(v.v - FLASH) ? tableOf(v.v - FLASH) : [];
  const axes = list.map(a => axisAt(a, w));
  return axes.length && axes.every(Boolean) ? axes : null;
 };
 const axisOf = c => { const l = axesOf(c); return l && l.length === 1 ? l[0] : null; };
 const targets = v => {
  if (!v) return [];
  const a = calOf(v); if (a >= 0) return [a];
  if (v.k === "ptrtab" && inCal(v.v - FLASH)) return tableOf(v.v - FLASH);
  if (v.k === "load" && v.w === 4 && inCal(v.v - FLASH)) { const t = u32(v.v - FLASH) - FLASH; return inCal(t) ? [t] : []; }
  return [];
 };

 const found = new Map();    // data address -> map
 const add = m => {
  if (m.d < cal0 || m.d + m.nx * m.ny * m.w > cal1 || m.nx < 1 || m.ny < 1) return;
  const old = found.get(m.d);
  if (!old || (old.how === "inline" && m.how !== "inline")) found.set(m.d, m);
 };
 // 1. Maps on shared axes.
 for (const c of calls) {
  if (!isShared(c)) continue;
  const Y = axesOf(feeder(c.r[2])), X = axesOf(feeder(c.r[3])), ds = targets(c.r[0]);
  if (!Y || !X) continue;
  const L = loadsOf(c.t), w = L.h && !L.b ? 2 : L.b && !L.h ? 1 : 0;
  if (!w) continue;
  // Variants from tables go together entry by entry; a single axis serves every variant.
  const pick = (l, i) => l.length === 1 ? l[0] : l.length === ds.length ? l[i] : null;
  ds.forEach((d, i) => { const xa = pick(X, i), ya = pick(Y, i); if (xa && ya) add({how: "shared", d, w, s: L.s, nx: xa.n, ny: ya.n, x: xa, y: ya}); });
 }
 // 2. Curves on a shared axis read in line.
 for (const r of reads) {
  const xa = axisOf(srcSite(r.src)), d = r.a - FLASH;
  if (xa && inCal(d)) add({how: "inline", d, w: r.w, s: r.s, nx: xa.n, ny: 1, x: xa});
 }
 // Mean step between neighbouring values as a share of their range: real data changes smoothly.
 const rough = (d, k, w, s) => {
  let lo = Infinity, hi = -Infinity, sum = 0;
  for (let i = 0; i < k; i++) { const v = rd(d + i * w, w, s); lo = Math.min(lo, v); hi = Math.max(hi, v); if (i) sum += Math.abs(v - rd(d + (i - 1) * w, w, s)); }
  return hi > lo ? sum / (k - 1) / (hi - lo) : 0;
 };
 // 3. Count, axis and data passed one by one: r3 = first count, r4 = its axis, then for a curve
 //    r5 = data; for a map r5 = second count, r6 = its axis, r7 = data. The record can be given by
 //    its address or be an entry of a table of pointers (then every entry is one).
 const part = v => !v ? null : v.k === "load" && v.w <= 2 ? {tab: -1, d: v.v - FLASH, w: v.w} : v.k === "addr" ? {tab: -1, d: v.v - FLASH}
  : v.k === "eload" ? {tab: v.v - FLASH, d: v.d, w: v.w} : v.k === "eoff" ? {tab: v.v - FLASH, d: v.d} : null;
 // Read at the width that makes the values smoothest; when that can't tell (flat data), as wide as the axes.
 const smoothest = (d, k, ws, tie) => {
  if (ws.length === 1) return ws[0];
  const r = ws.map(w => [w, rough(d, Math.min(k, 64), w, false)]);
  return Math.abs(r[0][1] - r[1][1]) < 1e-9 ? tie : r.sort((a, b) => a[1] - b[1])[0][0];
 };
 for (const c of calls) {
  const P = c.r.slice(0, 5).map(part), [k1, x1] = P;
  if (!k1 || k1.w === undefined || !x1 || x1.w !== undefined || x1.tab !== k1.tab) continue;
  const isMap = P[2] && P[2].w !== undefined && P[3] && P[3].w === undefined && P[4] && P[4].w === undefined && [P[2], P[3], P[4]].every(q => q.tab === k1.tab);
  const dP = isMap ? P[4] : P[2];
  if (!dP || dP.w !== undefined || dP.tab !== k1.tab) continue;
  const heads = k1.tab < 0 ? [0] : tableOf(k1.tab), L = loadsOf(c.t);
  for (const h of heads) {
   const at0 = k1.tab < 0 ? 0 : h, n1 = inCal(at0 + k1.d) ? rd(at0 + k1.d, k1.w, false) : 0;
   const xa = at0 + x1.d, ya = isMap ? at0 + P[3].d : 0, d = at0 + dP.d;
   if (n1 < 2 || n1 > MAXN || !inCal(xa) || d <= xa) continue;
   const n2 = isMap ? rd(at0 + P[2].d, P[2].w, false) : 1;
   if (isMap && (n2 < 2 || n2 > MAXN || ya <= xa || d <= ya)) continue;
   const aw = Math.floor(((isMap ? ya : d) - xa) / n1), bw = isMap ? Math.floor((d - ya) / n2) : 0;
   if (aw < 1 || aw > 2 || (isMap && (bw < 1 || bw > 2))) continue;
   const xs = rising(xa, n1, aw, false) ? false : rising(xa, n1, aw, true) ? true : null;
   const ys = !isMap ? false : rising(ya, n2, bw, false) ? false : rising(ya, n2, bw, true) ? true : null;
   if (xs === null || ys === null) continue;
   let ws = L.h && !L.b ? [2] : L.b && !L.h ? [1] : [1, 2];
   if (ws.length > 1 && k1.tab >= 0) {         // records of one table lie back to back: the gap to the next tells the width
    const next = heads.filter(q => q > h).sort((a, b) => a - b)[0];
    if (next !== undefined && next - d >= n1 * n2 && next - d < 2 * n1 * n2) ws = [1];
   }
   const w = smoothest(d, n1 * n2, ws, Math.max(aw, bw));
   const head = k1.tab < 0 ? undefined : h;
   // A map's second axis changes fastest in its data, so it becomes the columns.
   if (isMap) add({how: "args", head, d, w, s: L.s, nx: n2, ny: n1, x: {a: ya, n: n2, w: bw, s: ys}, y: {a: xa, n: n1, w: aw, s: xs}});
   else add({how: "args", head, d, w, s: L.s, nx: n1, ny: 1, x: {a: xa, n: n1, w: aw, s: xs}});
  }
 }
 // 4. Maps and curves with axes of their own, started at r3: the layout every call of the routine fits.
 const LAY = [];
 for (const c of [1, 2]) for (const ax of [1, 2]) for (const fv of [1, 2]) LAY.push({map: false, c, ax, ay: 0, fv});
 for (const c of [1, 2]) for (const ax of [1, 2]) for (const ay of [1, 2]) for (const fv of [1, 2]) LAY.push({map: true, c, ax, ay, fv});
 const al = (p, w) => w === 2 ? p + (p & 1) : p;     // 16-bit elements start on even addresses
 const parse = (a, L) => {
  let p = al(a, L.c); const nx = rd(p, L.c, false); p += L.c;
  let ny = 1;
  if (L.map) { p = al(p, L.c); ny = rd(p, L.c, false); p += L.c; }
  if (nx < 2 || nx > MAXN || (L.map && (ny < 2 || ny > MAXN))) return null;
  p = al(p, L.ax); const xa = p; p += nx * L.ax;
  let ya = 0; if (L.map) { p = al(p, L.ay); ya = p; p += ny * L.ay; }
  p = al(p, L.fv); const d = p; p += nx * ny * L.fv;
  if (p > cal1) return null;
  const xs = rising(xa, nx, L.ax, false) ? false : rising(xa, nx, L.ax, true) ? true : null;
  if (xs === null) return null;
  let ys = false;
  if (L.map) { ys = rising(ya, ny, L.ay, false) ? false : rising(ya, ny, L.ay, true) ? true : null; if (ys === null) return null; }
  // Map data: the second axis changes fastest (ASAP2 COLUMN_DIR), so it becomes the columns.
  return L.map ? {head: a, d, nx: ny, ny: nx, x: {a: ya, n: ny, w: L.ay, s: ys}, y: {a: xa, n: nx, w: L.ax, s: xs}, end: p}
   : {head: a, d, nx, ny: 1, x: {a: xa, n: nx, w: L.ax, s: xs}, end: p};
 };
 const byRoutine = new Map();
 for (const c of calls) {
  if (isShared(c) || axisRoutines.has(c.t)) continue;
  const ts = targets(c.r[0]);
  if (!ts.length) continue;
  if (!byRoutine.has(c.t)) byRoutine.set(c.t, new Set());
  for (const a of ts) byRoutine.get(c.t).add(a);
 }
 for (const [t, set] of byRoutine) {
  const starts = [...set], B = loadsOf(t);
  const tried = [];
  for (const L of LAY) {
   const widths = [L.c, L.ax, L.ay, L.fv].filter(Boolean);
   if ((!B.h && widths.includes(2)) || (!B.b && widths.includes(1))) continue;
   const parsed = starts.map(a => parse(a, L)).filter(Boolean);
   tried.push({L, parsed, ok: parsed.length});
  }
  const top = Math.max(0, ...tried.map(x => x.ok));
  // Most calls of the routine must fit; a map layout wins over a curve one that fits about as often
  // (a map's start also reads as a curve), and values are read at the width that makes them smoothest.
  if (!top || top < Math.max(1, Math.ceil(0.6 * starts.length))) continue;
  const near = tried.filter(x => x.ok >= top * 0.95);
  const pick = near.filter(x => x.L.map).length ? near.filter(x => x.L.map) : near;
  const smooth = x => x.parsed.reduce((s, r) => s + rough(r.d, Math.min(r.nx * r.ny, 64), x.L.fv, false), 0) / x.ok;
  const best = pick.sort((a, b) => b.ok - a.ok || smooth(a) - smooth(b))[0];
  for (const r of best.parsed) add({how: "own", ...r, w: best.L.fv, s: B.s});
 }

 /* ---------- as maps ---------- */
 const hex = v => v.toString(16).toUpperCase();
 const out = [...found.values()].sort((a, b) => (b.ny > 1) - (a.ny > 1) || a.d - b.d);
 // Keep each byte in one map: maps first, then the larger ones.
 const used = new Uint8Array(n), keep = [];
 const rank = {own: 0, args: 0, shared: 2, inline: 3};   // checked against a header first
 for (const m of [...out].sort((a, b) => rank[a.how] - rank[b.how] || (b.ny > 1) - (a.ny > 1) || b.nx * b.ny - a.nx * a.ny || a.d - b.d)) {
  const s0 = m.head !== undefined ? m.head : m.d, e = m.d + m.nx * m.ny * m.w;
  let free = true;
  for (let i = s0; i < e; i++) if (used[i]) { free = false; break; }
  if (!free) continue;
  used.fill(1, s0, e);
  keep.push(m);
 }
 keep.sort((a, b) => (b.ny > 1) - (a.ny > 1) || a.d - b.d);
 return keep.map(c => {
  const ax = x => ({u: "axis", a: x.a, w: x.w, f: 1, o: 0, l: [], raw: true, be: true, s: x.s});
  const m = {n: "Map_" + hex(c.d), p: (c.ny > 1 ? "Map at " : "Curve at ") + hex(c.d),
   t: "Found in the program", c: c.ny > 1 ? "Found maps" : "Found curves", u: "raw", a: c.d, w: c.w, f: 1, o: 0, s: !!c.s, be: true, d: "",
   h: "Found where the ECU's program uses it. @@NAME@@ doesn't know what it controls or its scaling, so values are raw numbers. Check it against a definition and a stock file before changing it.",
   v: null, found: true, how: c.how, nx: c.nx, ny: c.ny, x: ax(c.x)};
  if (c.ny > 1) m.y = ax(c.y);
  if (c.head !== undefined) m.head = c.head;
  return m;
 });
}
if (typeof module === "object" && module.exports) module.exports = {findMaps};
