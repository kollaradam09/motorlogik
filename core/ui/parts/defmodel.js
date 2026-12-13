/* A definition converted by xdfkit (xdfkit-model/1 JSON) as @@NAME@@ maps.
   Shared by the page (included into its script) and the command line (build/core/defmodel.js).
   @@NAME@@ has no maps of its own: the definition decides every name, address, size and scaling.
   Objects @@NAME@@ can't show (32-bit, floating point, formulas, axes computed from other data) are
   listed in skipped, with the reason. 16-bit values may be either byte order (be: big-endian). */
function fromModel(model) {
 const cats = {}, maps = [], skipped = [];
 for (const c of model.categories || []) cats[c.id] = c.name;
 const num = v => (typeof v === "string" ? parseInt(v, 16) : v);
 const lin = v => { const c = v && v.conversion; return c && Number.isFinite(c.factor) && c.factor !== 0 && Number.isFinite(c.offset || 0) ? {f: c.factor, o: c.offset || 0} : null; };
 const width = d => (d && (d.bits === 8 || d.bits === 16) && !d.float ? d.bits / 8 : 0);
 const big = d => !!(d && d.bits === 16 && d.endian === "big");
 for (const o of model.objects || []) {
  const id = o.id || o.key, shape = o.shape;
  if (!id || !["value", "1d", "2d"].includes(shape)) { skipped.push({n: id || "?", why: `shape ${shape || "unknown"}`}); continue; }
  const w = width(o.data), c = lin(o.value), a = num(o.address);
  if (!w) { skipped.push({n: id, why: "not 8 or 16-bit whole numbers"}); continue; }
  if (!c) { skipped.push({n: id, why: "scaling is not a plain factor and offset"}); continue; }
  if (!Number.isFinite(a)) { skipped.push({n: id, why: "no address"}); continue; }
  const nx = shape === "value" ? 1 : o.cols || 1, ny = shape === "2d" ? o.rows || 1 : 1;
  const ax = k => {
   const x = o[k], u = (x && x.value && x.value.units) || "";
   if (!x || x.source !== "image" || x.stored && x.stored !== "absolute") return {u: u || "index", l: []};
   const xw = width(x.data), xc = lin(x.value), xa = num(x.address);
   if (!xw || !xc || !Number.isFinite(xa)) return {u: u || "index", l: []};
   return {u, a: xa, w: xw, f: xc.f, o: xc.o, l: [], be: big(x.data), s: !!(x.data && x.data.signed)};
  };
  const u = (o.value && o.value.units) || "", desc = o.description && o.description !== id ? o.description : "";
  const m = {n: id, p: desc || id, t: desc || id, c: cats[(o.categories || [])[0]] || "Other maps", u, a, nx, ny, w, f: c.f, o: c.o,
   s: !!(o.data && o.data.signed), d: o.comment && !/^map_interp/.test(o.comment) ? o.comment : "",
   h: "@@NAME@@ has no notes on this map. Check it against your definition, a stock file and a log before changing it.",
   v: null, imported: true, be: big(o.data)};
  if (shape !== "value") m.x = ax("x");
  if (shape === "2d") m.y = ax("y");
  maps.push(m);
 }
 return {maps, skipped};
}
if (typeof module === "object" && module.exports) module.exports = {fromModel};
