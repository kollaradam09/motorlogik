/* Finding the built-in maps in ME7.5 software @@NAME@@ has no definition for.
   Shared by the page (included into its script) and the command line (build/core/me7detect.js).
   A map counts as found only when two independent checks agree on where it is:
     code    the ECU code that loads the map, matched against stock code (ui/me7sigs.json)
     bytes   the stock bytes of the map or its axis, unchanged in this file
     me7info nyetlabs' me7info signature search (desktop app only)
     layout  an axis found by two checks, with the map at the same distance from it as in stock
     block   neighbours found by two checks on both sides, all moved by the same amount
   Then its axes must keep their length count and rise. Anything else is left out, with the reason. */
function me7Detect(T, maps, sigs, opts) {
 opts = opts || {};
 const n = T.length;
 let S = "";
 for (let i = 0; i < n; i += 0x8000) S += String.fromCharCode.apply(null, T.subarray(i, Math.min(n, i + 0x8000)));
 const u16 = p => T[p] | (T[p + 1] << 8);
 const objects = m => [["d", m.a, m.nx * m.ny, m.w]].concat(["x", "y"].filter(k => m[k] && m[k].a != null).map(k => [k, m[k].a, k === "x" ? m.nx : m.ny, m[k].w]));

 // A signature: the longest run of known bytes is searched with indexOf, the rest checked in place.
 function finder(pat) {
  const len = pat.length / 2, known = [];
  for (let i = 0; i < len; i++) known.push(pat.substr(i * 2, 2) === ".." ? -1 : parseInt(pat.substr(i * 2, 2), 16));
  let best = [0, 0], cur = 0;
  for (let i = 0; i <= len; i++) { if (i < len && known[i] >= 0) cur++; else { if (cur > best[1]) best = [i - cur, cur]; cur = 0; } }
  const anchor = String.fromCharCode.apply(null, known.slice(best[0], best[0] + best[1]));
  return () => {
   const hits = [];
   for (let p = S.indexOf(anchor); p >= 0 && hits.length < 2; p = S.indexOf(anchor, p + 1)) {
    const s = p - best[0];
    if (s < 0 || s + len > n) continue;
    let ok = true;
    for (let i = 0; i < len && ok; i++) if (known[i] >= 0 && T[s + i] !== known[i]) ok = false;
    if (ok) hits.push(s);
   }
   return hits;
  };
 }

 const ref = {}, ans = {}; // ans[key] = {code, bytes, me7info} candidate addresses
 const K = (name, k) => name + "." + k;
 for (const m of maps) {
  const sg = sigs.maps[m.n];
  if (!sg) continue;
  for (const [k, a] of objects(m)) {
   const key = K(m.n, k), o = sg[k];
   ref[key] = a;
   const A = ans[key] = {};
   if (!o) continue;
   const votes = new Map();
   for (const [pat, off, enc, d] of o.s) {
    const h = finder(pat)();
    if (h.length !== 1) continue;
    const w = u16(h[0] + off), E = 0x800000 + a - d;
    const NA = (enc === "seg" ? ((E & 0xff0000) | w) : ((E & ~0x3fff) | (w & 0x3fff))) - 0x800000 + d;
    votes.set(NA, (votes.get(NA) || 0) + 1);
   }
   A.votes = votes;
   const top = [...votes].sort((p, q) => q[1] - p[1]);
   if (top.length && top[0][1] >= 2 && (top.length === 1 || top[0][1] >= 3 * top[1][1])) A.code = top[0][0];
   const bh = finder(o.b[0])();
   if (bh.length === 1) A.bytes = bh[0] + o.b[1];
  }
  const mi = opts.me7info && opts.me7info[m.n];
  if (mi) for (const k of ["d", "x", "y"]) if (mi[k] != null && ans[K(m.n, k)]) ans[K(m.n, k)].me7info = mi[k];
 }

 // Agreement of two checks.
 const sure = {}, how = {};
 const agree = key => {
  const A = ans[key], c = [A.code, A.bytes, A.me7info].filter(v => v != null);
  for (const v of c) if (c.filter(x => x === v).length >= 2) return v;
  return null;
 };
 for (const key in ans) { const v = agree(key); if (v != null) { sure[key] = v; how[key] = ["code", "bytes", "me7info"].filter(k => ans[key][k] === v).join(" + "); } }

 // Code votes confirmed by the map's own axes (layout) or by neighbours that moved together (block).
 const single = key => { const A = ans[key]; return A.code != null ? A.code : A.me7info != null ? A.me7info : A.bytes != null ? A.bytes : null; };
 const candidates = key => { const A = ans[key], c = new Set(); if (A.votes) for (const [v] of A.votes) c.add(v); for (const k of ["bytes", "me7info"]) if (A[k] != null) c.add(A[k]); return c; };
 for (let pass = 0; pass < 2; pass++) {
  const known = Object.keys(sure).map(k => [ref[k], sure[k] - ref[k]]).sort((p, q) => p[0] - q[0]);
  for (const m of maps) for (const [k, a] of objects(m)) {
   const key = K(m.n, k);
   if (sure[key] != null || !ans[key]) continue;
   const c = candidates(key);
   if (!c.size) continue;
   // layout: a sibling found by two checks within 0x100 bytes moved by the same amount
   for (const [k2, a2] of objects(m)) {
    const s2 = K(m.n, k2);
    if (s2 === key || sure[s2] == null || Math.abs(a2 - a) > 0x100) continue;
    const v = a + (sure[s2] - a2);
    if (c.has(v)) { sure[key] = v; how[key] = "layout"; break; }
   }
   if (sure[key] != null) continue;
   // block: the nearest sure neighbour on each side (within 0x20) moved by the same amount
   const lo = known.filter(([r]) => r < a && r >= a - 0x20).pop(), hi = known.find(([r]) => r > a && r <= a + 0x20);
   if (lo && hi && lo[1] === hi[1] && c.has(a + lo[1])) { sure[key] = a + lo[1]; how[key] = "block"; }
  }
 }

 // Each map: every part found, axes keep their count and rise, parts that sat together stay together.
 const out = [], missing = [];
 for (const m of maps) {
  const parts = objects(m), keys = parts.map(([k]) => K(m.n, k));
  if (!sigs.maps[m.n]) { missing.push({n: m.n, why: "no signatures for it"}); continue; }
  const lost = parts.filter(([k]) => sure[K(m.n, k)] == null);
  if (lost.length) {
   const [k] = lost[0], s = single(K(m.n, k));
   missing.push({n: m.n, why: s == null ? `${k === "d" ? "" : k + " axis "}not found` : `${k === "d" ? "" : k + " axis "}found by only one check`});
   continue;
  }
  let why = "";
  for (const [k, a, len, w] of parts) {
   const na = sure[K(m.n, k)];
   if (na < 0 || na + len * w > n) { why = "points outside the file"; break; }
   if (k === "d") continue;
   const cnt = sigs.maps[m.n][k] && sigs.maps[m.n][k].cnt;
   if (cnt === 2 && u16(na - 2) !== len || cnt === 1 && T[na - 1] !== len) { why = `${k} axis has a different length in this software`; break; }
   const v = [];
   for (let i = 0; i < len; i++) v.push(w === 1 ? T[na + i] : u16(na + i * 2));
   if (v.some((x, i) => i && x < v[i - 1]) || new Set(v).size < 2) { why = `${k} axis values don't rise`; break; }
  }
  if (!why) {
   const dA = sure[K(m.n, "d")] - m.a;
   for (const [k, a] of parts) if (k !== "d" && Math.abs(a - m.a) <= 0x100 && sure[K(m.n, k)] - a !== dA) { why = `${k} axis and map moved apart`; break; }
  }
  if (why) { missing.push({n: m.n, why}); continue; }
  const c = JSON.parse(JSON.stringify(m));
  c.a = sure[K(m.n, "d")];
  for (const k of ["x", "y"]) if (c[k] && c[k].a != null) c[k].a = sure[K(m.n, k)];
  c.auto = [...new Set(keys.map(k => how[k]))].join("; ");
  out.push(c);
 }
 return {maps: out, missing};
}
/* A definition converted by xdfkit (xdfkit-model/1 JSON) as @@NAME@@ maps. Maps @@NAME@@ knows by name
   keep its explanations; the definition decides addresses, sizes and scaling. Objects @@NAME@@ can't
   show (32-bit, floating point, big-endian, formulas, axes computed from other data) are listed in skipped. */
function me7FromModel(model, builtins) {
 const by = {}, cats = {}, maps = [], skipped = [];
 for (const m of builtins || []) by[m.n] = m;
 for (const c of model.categories || []) cats[c.id] = c.name;
 const num = v => (typeof v === "string" ? parseInt(v, 16) : v);
 const lin = v => { const c = v && v.conversion; return c && Number.isFinite(c.factor) && Number.isFinite(c.offset || 0) ? {f: c.factor, o: c.offset || 0} : null; };
 const width = d => (d && (d.bits === 8 || d.bits === 16) && (d.bits === 8 || d.endian !== "big") && !d.float ? d.bits / 8 : 0);
 for (const o of model.objects || []) {
  const id = o.id || o.key, shape = o.shape;
  if (!id || !["value", "1d", "2d"].includes(shape)) { skipped.push({n: id || "?", why: `shape ${shape || "unknown"}`}); continue; }
  const w = width(o.data), c = lin(o.value), a = num(o.address);
  if (!w) { skipped.push({n: id, why: "not 8 or 16-bit little-endian"}); continue; }
  if (!c) { skipped.push({n: id, why: "scaling is not a plain factor and offset"}); continue; }
  if (!Number.isFinite(a)) { skipped.push({n: id, why: "no address"}); continue; }
  const nx = shape === "value" ? 1 : o.cols || 1, ny = shape === "2d" ? o.rows || 1 : 1;
  const ax = (k, len) => {
   const x = o[k], u = (x && x.value && x.value.units) || "";
   if (!x || x.source !== "image" || x.stored && x.stored !== "absolute") return {u: u || "index", l: []};
   const xw = width(x.data), xc = lin(x.value), xa = num(x.address);
   if (!xw || !xc || !Number.isFinite(xa)) return {u: u || "index", l: []};
   return {u, a: xa, w: xw, f: xc.f, o: xc.o, l: []};
  };
  const b = by[id], u = (o.value && o.value.units) || "";
  const m = {n: id, p: b ? b.p : (o.description || id), t: b ? b.t : (o.description || id),
   c: b ? b.c : (cats[(o.categories || [])[0]] || "Other maps"), u: b ? b.u : u, a, nx, ny, w, f: c.f, o: c.o, s: !!(o.data && o.data.signed),
   d: b ? b.d : (o.comment && !/^map_interp/.test(o.comment) ? o.comment : ""),
   h: b ? b.h : "@@NAME@@ has no notes on this map. Check it against your definition and a log before changing it.",
   v: b ? b.v : null, imported: true};
  if (shape !== "value") m.x = ax("x", nx);
  if (shape === "2d") m.y = ax("y", ny);
  maps.push(m);
 }
 return {maps, skipped};
}
if (typeof module === "object" && module.exports) module.exports = {me7Detect, me7FromModel};
