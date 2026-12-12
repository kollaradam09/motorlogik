// The map engine shared by the command line and the MCP server (@@ABOUT@@): the
// same decoding the editor page uses. @@NAME@@ has no built-in maps. It finds the maps a file carries
// itself (ui/parts/mapfind.js, one per ECU family: raw values, neutral names), and a definition file the
// user gives (XDF, WinOLS KP or CSV, A2L, DAMOS, converted by xdfkit, read by ui/parts/defmodel.js)
// names and scales them.

import { readFileSync } from "node:fs";
import * as path from "node:path";

export interface AxisDef {
  u: string; a?: number | null; w: number; f: number; o: number; l?: string[];
  /** Stored as steps (M3.8): each byte is the gap to the point before, so the points are running sums. */
  steps?: boolean;
}
export interface MapDef {
  n: string; p: string; t: string; c: string; u: string; a: number; nx: number; ny: number; w: 1 | 2; f: number; o: number; s: boolean;
  d: string; h: string; v: string | null; x?: AxisDef; y?: AxisDef;
  /** Set when the map came from a definition file the user gave. */
  imported?: boolean;
  /** Set when the map was found from its own description in the file: raw values, neutral name. */
  found?: boolean;
}

/* ---------- identification (ui/parts/ident.js, shared with the page) ---------- */
interface Ident {
  /** The image sizes this ECU family comes in. */
  SIZES: number[];
  sizeProblem(n: number, name: string): string;
  ecuIdent(u: Uint8Array): Omit<BinInfo, "size">;
  identWarnings(id: Omit<BinInfo, "size">): string[];
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ident = () => require(path.join(__dirname, "ident.js")) as Ident;
export const SIZES = (): number[] => ident().SIZES;
/** Warnings for an image that doesn't look like a read this app is made for (ui/parts/ident.js says which).
 *  Such files still open, with the warnings shown. */
export const identWarnings = (i: BinInfo): string[] => ident().identWarnings(i);

export interface BinInfo {
  size: number; partNumber: string; hardware: string; software: string; softwareFrom: string;
  /** ECU version and data set, where the file's identification block gives them (M3.8: e.g. "M3.8.3", "DAMOS30P"). */
  ecu?: string; dataset?: string;
  /** What ui/parts/ident.js recognised: a VAG part number, and reads of another ECU family. */
  vag: boolean; porsche?: boolean; diesel?: boolean; petrol?: boolean; me7?: boolean;
}
export function binInfo(b: Uint8Array): BinInfo {
  return { size: b.length, ...ident().ecuIdent(b) };
}

export function readBin(file: string): Uint8Array {
  const b = new Uint8Array(readFileSync(file));
  const why = ident().sizeProblem(b.length, path.basename(file));
  if (why) throw new Error(why);
  return b;
}

/* ---------- which maps a file has: only from a definition ---------- */
export interface Missing { n: string; why: string }
export interface Catalog { kind: "imported" | "found"; maps: MapDef[]; missing: Missing[]; from: string; skipped: Missing[]; found: number }
interface DefModel { fromModel(model: unknown): { maps: MapDef[]; skipped: Missing[] } }
// eslint-disable-next-line @typescript-eslint/no-require-imports
const defModel = () => require(path.join(__dirname, "defmodel.js")) as DefModel;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const finder = () => require(path.join(__dirname, "mapfind.js")) as { findMaps(b: Uint8Array): MapDef[] };

export const FOUND_FROM = "the file itself";
/** The maps an image describes itself: real sizes and axes, raw values, names from their address. */
export function foundCatalog(b: Uint8Array): Catalog {
  const maps = finder().findMaps(b);
  return { kind: "found", maps, missing: [], from: FOUND_FROM, skipped: [], found: maps.length };
}
/** A definition's maps, plus the maps found in the file that the definition doesn't cover. */
export function withFound(cat: Catalog, b: Uint8Array): Catalog {
  const used = new Uint8Array(b.length);
  for (const m of cat.maps) used.fill(1, m.a, Math.min(b.length, m.a + m.nx * m.ny * m.w));
  const extra = finder().findMaps(b).filter(m => { for (let i = m.a; i < m.a + m.nx * m.ny * m.w; i++) if (used[i]) return false; return true; });
  return { ...cat, maps: [...cat.maps, ...extra], found: extra.length };
}

const fits = (m: MapDef, size: number) => m.a >= 0 && m.a + m.nx * m.ny * m.w <= size
  && (["x", "y"] as const).every(k => { const ax = m[k]; return !ax || ax.a == null || ax.a + (k === "x" ? m.nx : m.ny) * ax.w <= size; });
/** The maps of an xdfkit model. With `size`, only maps that lie inside an image of that size. */
export function importedCatalog(model: unknown, from: string, size?: number): Catalog {
  const r = defModel().fromModel(model);
  const ok = size ? r.maps.filter(m => fits(m, size)) : r.maps;
  if (!ok.length) throw new Error(`${from} has no maps @@NAME@@ can show${size ? ` inside a ${Math.round(size / 1024)} KB file` : ""}.`);
  return { kind: "imported", maps: ok, missing: [], from, found: 0, skipped: [...r.skipped, ...r.maps.filter(m => !ok.includes(m)).map(m => ({ n: m.n, why: "outside the file" }))] };
}
/** A map of this file by name, or why it isn't there. */
export function mapIn(cat: Catalog, name: string): MapDef {
  const m = cat.maps.find(x => x.n.toLowerCase() === name.toLowerCase());
  if (m) return m;
  const sk = cat.skipped.find(x => x.n.toLowerCase() === name.toLowerCase());
  if (sk) throw new Error(`${sk.n} is in ${cat.from}, but @@NAME@@ can't use it (${sk.why}).`);
  const near = cat.maps.filter(x => x.n.toLowerCase().includes(name.toLowerCase())).map(x => x.n);
  throw new Error(`No map called ${name} in ${cat.from}.` + (near.length ? ` Did you mean ${near.slice(0, 6).join(", ")}?` : ""));
}

/* ---------- decoding ---------- */
export function rawAt(buf: Uint8Array, m: MapDef, i: number): number {
  const p = m.a + i * m.w;
  let v = m.w === 1 ? buf[p] : buf[p] | (buf[p + 1] << 8);
  if (m.s) { if (m.w === 1 && v > 127) v -= 256; else if (m.w === 2 && v > 32767) v -= 65536; }
  return v;
}
function putRaw(buf: Uint8Array, m: MapDef, i: number, v: number) { const p = m.a + i * m.w; buf[p] = v & 255; if (m.w === 2) buf[p + 1] = (v >> 8) & 255; }
export const phys = (m: MapDef, r: number) => r * m.f + m.o;
export function toRaw(m: MapDef, v: number): { raw: number; clamped: boolean } {
  const r = Math.round((v - m.o) / m.f);
  const lo = m.s ? (m.w === 1 ? -128 : -32768) : 0, hi = m.s ? (m.w === 1 ? 127 : 32767) : (m.w === 1 ? 255 : 65535);
  return { raw: Math.min(hi, Math.max(lo, r)), clamped: r < lo || r > hi };
}
function axis(buf: Uint8Array, m: MapDef, k: "x" | "y"): { unit: string; values: number[]; index: boolean } | null {
  const ax = m[k], n = k === "x" ? m.nx : m.ny;
  if (!ax || n < 2 && k === "y") return null;
  if (ax.a == null) return { unit: ax.u, values: Array.from({ length: n }, (_, i) => i + 1), index: true };
  const v: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = ax.a + i * ax.w, r = ax.w === 1 ? buf[p] : buf[p] | (buf[p + 1] << 8);
    sum += r;
    v.push((ax.steps ? sum : r) * ax.f + ax.o);
  }
  return { unit: ax.u, values: v.map(x => +x.toFixed(4)), index: false };
}
/** Decimals worth showing for a factor and magnitude. */
export function decimals(f: number, maxabs: number): number {
  let d = 0;
  while (d < 6 && Math.abs(f * 10 ** d - Math.round(f * 10 ** d)) > 1e-6) d++;
  const cap = Math.max(0, Math.min(5, 3 - Math.floor(Math.log10(Math.max(Math.abs(maxabs), 1e-9)))));
  return Math.min(d, cap);
}

export interface MapData {
  name: string; title: string; description: string; advice: string; category: string; unit: string; address: string;
  rows: number; cols: number; x: ReturnType<typeof axis>; y: ReturnType<typeof axis>; values: number[][]; decimals: number;
}
export function readMap(buf: Uint8Array, m: MapDef): MapData {
  const values: number[][] = [];
  let maxabs = 0;
  for (let r = 0; r < m.ny; r++) {
    const row: number[] = [];
    for (let c = 0; c < m.nx; c++) { const v = phys(m, rawAt(buf, m, r * m.nx + c)); row.push(v); maxabs = Math.max(maxabs, Math.abs(v)); }
    values.push(row);
  }
  const d = decimals(m.f, maxabs);
  return {
    name: m.n, title: m.p, description: m.d, advice: m.h, category: m.c, unit: m.u, address: "0x" + m.a.toString(16).toUpperCase(),
    rows: m.ny, cols: m.nx, x: axis(buf, m, "x"), y: axis(buf, m, "y"), values: values.map(r => r.map(v => +v.toFixed(d))), decimals: d,
  };
}

/** A map as aligned text, rows labelled with the y axis and columns with the x axis. */
export function mapText(md: MapData): string {
  const f = (v: number) => v.toFixed(md.decimals);
  const head = `${md.name}: ${md.title} (${md.unit || "no unit"}), ${md.rows > 1 ? `${md.rows} × ${md.cols}` : md.cols > 1 ? `${md.cols} values` : "one value"}`;
  if (md.rows === 1 && md.cols === 1) return `${head}\n${f(md.values[0][0])} ${md.unit}`;
  const xs = md.x ? md.x.values.map(v => String(+v.toFixed(2))) : md.values[0].map((_, i) => String(i + 1));
  const ys = md.y ? md.y.values.map(v => String(+v.toFixed(2))) : md.rows === 1 ? [""] : md.values.map((_, i) => String(i + 1));
  const cells = md.values.map(r => r.map(f));
  const w = Math.max(...xs.map(s => s.length), ...cells.flat().map(s => s.length));
  const yw = Math.max(...ys.map(s => s.length), (md.y?.unit || "").length);
  const lines = [head, `${(md.y?.unit || "").padStart(yw)} │ ${xs.map(s => s.padStart(w)).join(" ")}  ${md.x?.unit || ""}`, "─".repeat(yw + 1) + "┼" + "─".repeat((w + 1) * xs.length + 1)];
  cells.forEach((r, i) => lines.push(`${ys[i].padStart(yw)} │ ${r.map(s => s.padStart(w)).join(" ")}`));
  return lines.join("\n");
}

export interface CellEdit { row: number; col: number; value: number }
export interface EditResult { map: string; changed: { row: number; col: number; from: number; to: number; clamped: boolean }[] }
/** Writes cells (1-based rows and columns) into buf; returns what changed. */
export function writeCells(buf: Uint8Array, m: MapDef, edits: CellEdit[]): EditResult {
  const changed: EditResult["changed"] = [];
  for (const e of edits) {
    if (!(e.row >= 1 && e.row <= m.ny && e.col >= 1 && e.col <= m.nx)) throw new Error(`${m.n} has ${m.ny} row${m.ny > 1 ? "s" : ""} and ${m.nx} column${m.nx > 1 ? "s" : ""}; row ${e.row}, column ${e.col} is outside it.`);
    if (!Number.isFinite(e.value)) throw new Error(`Not a number for ${m.n} row ${e.row}, column ${e.col}.`);
    const i = (e.row - 1) * m.nx + (e.col - 1), from = phys(m, rawAt(buf, m, i)), { raw, clamped } = toRaw(m, e.value);
    putRaw(buf, m, i, raw);
    const to = phys(m, raw);
    if (to !== from || clamped) changed.push({ row: e.row, col: e.col, from: +from.toFixed(6), to: +to.toFixed(6), clamped });
  }
  return { map: m.n, changed };
}
/** Every cell of a map through fn(value, row, col). */
export function mapCells(buf: Uint8Array, m: MapDef, fn: (v: number, row: number, col: number) => number): CellEdit[] {
  const out: CellEdit[] = [];
  for (let r = 1; r <= m.ny; r++) for (let c = 1; c <= m.nx; c++) out.push({ row: r, col: c, value: fn(phys(m, rawAt(buf, m, (r - 1) * m.nx + c - 1)), r, c) });
  return out;
}

export interface MapDiff { name: string; title: string; category: string; cells: number; total: number; maxChange: number; unit: string }
/** The defined maps that differ between two images. */
export function compare(a: Uint8Array, b: Uint8Array, ca: Catalog, cb: Catalog = ca): MapDiff[] {
  const out: MapDiff[] = [];
  for (const m of ca.maps) {
    // The same map in the other file: by name, and only if it has the same size and scaling there.
    const n = cb.maps.find(x => x.n === m.n);
    if (!n || n.nx !== m.nx || n.ny !== m.ny || n.w !== m.w || n.f !== m.f || n.o !== m.o || n.s !== m.s) continue;
    let k = 0, mx = 0;
    for (let i = 0; i < m.nx * m.ny; i++) {
      const x = rawAt(a, m, i), y = rawAt(b, n, i);
      if (x !== y) { k++; mx = Math.max(mx, Math.abs(phys(m, y) - phys(m, x))); }
    }
    if (k) out.push({ name: m.n, title: m.p, category: m.c, cells: k, total: m.nx * m.ny, maxChange: +mx.toFixed(4), unit: m.u });
  }
  return out;
}
/** Byte ranges that differ anywhere in the images, and how many fall outside the defined maps. */
export function byteDiff(a: Uint8Array, b: Uint8Array, maps: MapDef[]): { bytes: number; ranges: number; outsideMaps: number; sizesDiffer: boolean } {
  const n = Math.min(a.length, b.length), inMap = new Uint8Array(n);
  for (const m of maps) {
    inMap.fill(1, m.a, m.a + m.nx * m.ny * m.w);
    for (const ax of [m.x, m.y]) if (ax?.a != null) inMap.fill(1, ax.a, ax.a + (ax === m.x ? m.nx : m.ny) * ax.w);
  }
  let bytes = 0, ranges = 0, outside = 0, prev = false;
  for (let i = 0; i < n; i++) {
    const d = a[i] !== b[i];
    if (d) { bytes++; if (!inMap[i]) outside++; if (!prev) ranges++; }
    prev = d;
  }
  return { bytes, ranges, outsideMaps: outside, sizesDiffer: a.length !== b.length };
}
