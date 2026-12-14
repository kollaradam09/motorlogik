// @@if me7@@
// The map engine shared by the command line and the MCP server: the same definitions and
// decoding the editor page uses (ui/editor_defs.json, copied to build/core/defs.json).
// @@else@@
// The map engine shared by the command line and the MCP server (@@ABOUT@@): the
// same decoding the editor page uses. @@NAME@@ has no built-in maps. It finds the maps a file carries
// itself (ui/parts/mapfind.js, one per ECU family: raw values, neutral names), and a definition file the
// user gives (XDF, WinOLS KP or CSV, A2L, DAMOS, converted by xdfkit, read by ui/parts/defmodel.js)
// names and scales them.
// @@end@@

import { readFileSync } from "node:fs";
import * as path from "node:path";
import { COMMUNITY_ADVICE } from "./community.js";

// @@if me7@@
export const SIZE = 0x100000;
/** Full flash reads: 512 KB (29F400: early 1.8T, S4 B5 2.7T, 1.4 16V) and 1 MB (29F800). */
export const ME7_SIZES = [0x80000, 0x100000];
export const sizeName = (n: number) => n === 0x80000 ? "512 KB" : n === 0x100000 ? "1 MB" : `${n.toLocaleString("en")} bytes`;
const SW_AT = 0x183c8, PN_AT = 0x111e7;
/** Software the built-in map addresses were checked against. */
export const KNOWN_SW = ["1037362999", "1037360314"];

export interface AxisDef { u: string; a?: number | null; w: number; f: number; o: number; l?: string[] }
// @@else@@
export interface AxisDef {
  u: string; a?: number | null; w: number; f: number; o: number; l?: string[];
  /** Stored as steps (M3.8): each byte is the gap to the point before, so the points are running sums. */
  steps?: boolean;
  /** 16-bit values stored most significant byte first (EDC16, MED9: PowerPC). */
  be?: boolean;
  /** Signed values. */
  s?: boolean;
}
// @@end@@
export interface MapDef {
  n: string; p: string; t: string; c: string; u: string; a: number; nx: number; ny: number; w: 1 | 2; f: number; o: number; s: boolean;
  d: string; h: string; v: string | null; x?: AxisDef; y?: AxisDef;
  // @@if me7@@
  /** Set when the map was found automatically: which checks agreed. */
  auto?: string;
  // @@end@@
  /** Set when the map came from a definition file the user gave. */
  imported?: boolean;
  /** Set when that definition is a community one (motorlogik-definition/1): nobody has checked it. */
  community?: { source: string; confidence: string; note?: string };
  /** 16-bit values stored most significant byte first (EDC16, MED9: PowerPC). */
  be?: boolean;
// @@if me7@@
}
export interface SensorCode { gain: number; offset: number; max_hPa: number; code: [number, string][] }
export interface SensorDef { pn: string; p1: number; p2: number; u1: number; u2: number; temp: boolean; src: string }
interface Defs { cats: string[]; maps: MapDef[]; stock: [number, string][]; sensor: SensorCode; sensors: SensorDef[] }

let defs: Defs | null = null;
function load(): Defs {
  if (!defs) defs = JSON.parse(readFileSync(path.join(__dirname, "defs.json"), "utf8")) as Defs;
  return defs;
}
export const categories = () => load().cats;
export const allMaps = () => load().maps;
export const sensorCode = () => load().sensor;
export const sensorDefs = () => load().sensors;
export function findMap(name: string): MapDef {
  const m = allMaps().find(x => x.n.toLowerCase() === name.toLowerCase());
  if (!m) {
    const near = allMaps().filter(x => x.n.toLowerCase().includes(name.toLowerCase()) || x.p.toLowerCase().includes(name.toLowerCase())).map(x => x.n)
      .sort((x, y) => Number(!x.toLowerCase().startsWith(name.toLowerCase())) - Number(!y.toLowerCase().startsWith(name.toLowerCase())));
    throw new Error(`No map called ${name}.` + (near.length ? ` Did you mean ${near.slice(0, 6).join(", ")}?` : " List them with: @@CLI@@ maps"));
  }
  return m;
// @@else@@
  /** Set when the map was found from its own description in the file: raw values, neutral name. */
  found?: boolean;
// @@end@@
}

// @@if me7@@
/* ---------- which maps a file has ---------- */
// Checked software uses the built-in addresses; with a definition file (XDF, KP, A2L, DAMOS) its
// addresses; otherwise ui/parts/me7detect.js searches the file and keeps only maps two independent
// checks agree on. The page uses the same detector.
export interface Missing { n: string; why: string }
export interface Catalog { kind: "verified" | "imported" | "auto"; maps: MapDef[]; missing: Missing[]; from?: string; skipped?: Missing[]; me7info?: boolean; community?: CommunityInfo }
type Hits = Record<string, { d: number; x: number | null; y: number | null }>;
interface Detector {
  me7Detect(T: Uint8Array, maps: MapDef[], sigs: unknown, opts: { me7info?: Hits | null }): { maps: MapDef[]; missing: Missing[] };
  me7FromModel(model: unknown, builtins: MapDef[]): { maps: MapDef[]; skipped: Missing[] };
// @@else@@
/* ---------- identification (ui/parts/ident.js, shared with the page) ---------- */
interface Ident {
  /** The image sizes this ECU family comes in. */
  SIZES: number[];
  sizeProblem(n: number, name: string): string;
  ecuIdent(u: Uint8Array): Omit<BinInfo, "size">;
  identWarnings(id: Omit<BinInfo, "size">): string[];
// @@end@@
}
// @@if me7@@
let detector: Detector | null = null, sigs: unknown = null;
// @@end@@
// eslint-disable-next-line @typescript-eslint/no-require-imports
// @@if me7@@
const det = () => (detector ??= require(path.join(__dirname, "me7detect.js")) as Detector);
// @@else@@
const ident = () => require(path.join(__dirname, "ident.js")) as Ident;
export const SIZES = (): number[] => ident().SIZES;
/** Warnings for an image that doesn't look like a read this app is made for (ui/parts/ident.js says which).
 *  Such files still open, with the warnings shown. */
export const identWarnings = (i: BinInfo): string[] => ident().identWarnings(i);
// @@end@@

// @@if me7@@
export const builtinCatalog = (): Catalog => ({ kind: "verified", maps: allMaps(), missing: [] });
export function detectCatalog(b: Uint8Array, me7info?: Hits | null): Catalog {
  sigs ??= JSON.parse(readFileSync(path.join(__dirname, "me7sigs.json"), "utf8"));
  const r = det().me7Detect(b, allMaps(), sigs, { me7info: me7info || null });
  return { kind: "auto", maps: r.maps, missing: r.missing, me7info: !!me7info };
// @@else@@
export interface BinInfo {
  size: number; partNumber: string; hardware: string; software: string; softwareFrom: string;
  /** ECU version and data set, where the file's identification block gives them (M3.8: e.g. "M3.8.3", "DAMOS30P"). */
  ecu?: string; dataset?: string;
  /** What ui/parts/ident.js recognised: a VAG part number, and reads of another ECU family. */
  vag: boolean; porsche?: boolean; diesel?: boolean; petrol?: boolean; me7?: boolean; edc17?: boolean; med9?: boolean;
// @@end@@
}
// @@if me7@@
const fits = (m: MapDef, size: number) => m.a >= 0 && m.a + m.nx * m.ny * m.w <= size
  && (["x", "y"] as const).every(k => { const ax = m[k]; return !ax || ax.a == null || ax.a + (k === "x" ? m.nx : m.ny) * ax.w <= size; });
/** A definition's maps that lie inside an image of `size` bytes. */
export function importedCatalog(model: unknown, from: string, size: number = SIZE): Catalog {
  const r = det().me7FromModel(model, allMaps());
  const ok = r.maps.filter(m => fits(m, size));
  if (!ok.length) throw new Error(`${from} has no maps @@NAME@@ can show inside a ${sizeName(size)} file.${size === 0x80000 ? " Its addresses may be for a 1 MB read." : ""}`);
  return asCommunity(model, { kind: "imported", maps: ok, missing: [], from, skipped: [...r.skipped, ...r.maps.filter(m => !fits(m, size)).map(m => ({ n: m.n, why: "outside the file" }))] });
// @@else@@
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
export interface Catalog { kind: "imported" | "found"; maps: MapDef[]; missing: Missing[]; from: string; skipped: Missing[]; found: number; community?: CommunityInfo }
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
  return asCommunity(model, { kind: "imported", maps: ok, missing: [], from, found: 0, skipped: [...r.skipped, ...r.maps.filter(m => !ok.includes(m)).map(m => ({ n: m.n, why: "outside the file" }))] });
// @@end@@
}
/* ---------- community definitions (community.ts): shown, never trusted as checked ---------- */
export interface CommunityInfo { software: string; partNumber: string; author: string; made: string; sameRead: boolean | null }
function asCommunity(model: unknown, cat: Catalog): Catalog {
  const ml = (model as { motorlogik?: { read: { software: string; partNumber: string }; author: string; made: string; sameRead: boolean | null; maps: { name: string; source: string; confidence: string; note?: string }[] } }).motorlogik;
  if (!ml) return cat;
  const notes = new Map(ml.maps.map(n => [n.name.toLowerCase(), n]));
  for (const m of cat.maps) {
    const n = notes.get(m.n.toLowerCase());
    m.community = { source: n?.source || "not given", confidence: n?.confidence || "not given", ...(n?.note ? { note: n.note } : {}) };
    m.h = COMMUNITY_ADVICE;
  }
  return { ...cat, from: `${cat.from} (community, not checked)`, community: { software: ml.read.software, partNumber: ml.read.partNumber, author: ml.author, made: ml.made, sameRead: ml.sameRead } };
}
/** What to tell the user about a community definition opened on a read. */
export function communityWarning(cat: Catalog, software: string): string {
  const c = cat.community;
  if (!c) return "";
  const base = `${cat.from} is a community definition${c.author ? ` by ${c.author}` : ""}: nobody has checked it.`;
  if (c.sameRead) return `${base} It was made on this exact read.`;
  if (c.software && software && c.software !== software) return `${base} It was made for software ${c.software}, but this read is ${software}: the maps are probably in other places. Don't use it on this read.`;
  return `${base} It was made on another read${c.software ? ` of software ${c.software}` : ""}: compare its maps with this read before trusting them.`;
}

/** A map of this file by name, or why it isn't there. */
export function mapIn(cat: Catalog, name: string): MapDef {
  const m = cat.maps.find(x => x.n.toLowerCase() === name.toLowerCase());
  if (m) return m;
  // @@if me7@@
  const lost = cat.missing.find(x => x.n.toLowerCase() === name.toLowerCase());
  if (lost) throw new Error(`@@NAME@@ couldn't confirm where ${lost.n} is in this software (${lost.why}), so it won't read or change it. Give a definition for this software (--def file.xdf / .kp / .a2l) to use it.`);
  if (cat.kind === "imported" && allMaps().some(x => x.n.toLowerCase() === name.toLowerCase())) throw new Error(`${name.toUpperCase()} isn't in ${cat.from}.`);
  if (cat.kind === "verified") return findMap(name);
  // @@else@@
  const sk = cat.skipped.find(x => x.n.toLowerCase() === name.toLowerCase());
  if (sk) throw new Error(`${sk.n} is in ${cat.from}, but @@NAME@@ can't use it (${sk.why}).`);
  // @@end@@
  const near = cat.maps.filter(x => x.n.toLowerCase().includes(name.toLowerCase())).map(x => x.n);
// @@if me7@@
  throw new Error(`No map called ${name} in this file.` + (near.length ? ` Did you mean ${near.slice(0, 6).join(", ")}?` : ""));
}

/** The built-in stock image (8N0906018BH), holding only the bytes of the known maps. */
export function stockImage(): Uint8Array {
  const img = new Uint8Array(SIZE).fill(255);
  for (const [a, s] of load().stock) img.set(Buffer.from(s, "base64"), a);
  return img;
}

export interface BinInfo { size: number; full: boolean; partNumber: string; software: string; known: boolean }
const ascii = (b: Uint8Array, at: number, n: number) => Buffer.from(b.subarray(at, at + n)).toString("latin1");
export function binInfo(b: Uint8Array): BinInfo {
  let sw = ascii(b, SW_AT, 10), pn = ascii(b, PN_AT, 12).trim();
  if (!/^10373\d{5}$/.test(sw)) sw = (ascii(b, 0, b.length).match(/10373\d{5}/) || [""])[0];
  if (!/^[0-9][A-Z0-9]{2}906\d{3}[A-Z]{0,2}$/.test(pn)) pn = (ascii(b, 0, b.length).match(/[0-9][A-Z0-9]{2}906\d{3}[A-Z]{0,2}/) || [""])[0];
  return { size: b.length, full: ME7_SIZES.includes(b.length), partNumber: pn, software: sw, known: KNOWN_SW.includes(sw) };
}

export function readBin(file: string): Uint8Array {
  const b = new Uint8Array(readFileSync(file));
  if (!ME7_SIZES.includes(b.length)) throw new Error(`${path.basename(file)} is ${b.length.toLocaleString("en")} bytes. ME7 flash reads are 512 KB (524,288 bytes) or 1 MB (1,048,576 bytes): use a full read of the flash, not an EEPROM read or part of one.`);
  return b;
// @@else@@
  throw new Error(`No map called ${name} in ${cat.from}.` + (near.length ? ` Did you mean ${near.slice(0, 6).join(", ")}?` : ""));
// @@end@@
}

/* ---------- decoding ---------- */
export function rawAt(buf: Uint8Array, m: MapDef, i: number): number {
  const p = m.a + i * m.w;
  let v = m.w === 1 ? buf[p] : m.be ? (buf[p] << 8) | buf[p + 1] : buf[p] | (buf[p + 1] << 8);
  if (m.s) { if (m.w === 1 && v > 127) v -= 256; else if (m.w === 2 && v > 32767) v -= 65536; }
  return v;
}
function putRaw(buf: Uint8Array, m: MapDef, i: number, v: number) {
  const p = m.a + i * m.w;
  if (m.w === 1) buf[p] = v & 255;
  else if (m.be) { buf[p] = (v >> 8) & 255; buf[p + 1] = v & 255; }
  else { buf[p] = v & 255; buf[p + 1] = (v >> 8) & 255; }
}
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
  // @@if me7@@
  for (let i = 0; i < n; i++) { const p = ax.a + i * ax.w; v.push((ax.w === 1 ? buf[p] : buf[p] | (buf[p + 1] << 8)) * ax.f + ax.o); }
  // @@else@@
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = ax.a + i * ax.w;
    let r = ax.w === 1 ? buf[p] : ax.be ? (buf[p] << 8) | buf[p + 1] : buf[p] | (buf[p + 1] << 8);
    if (ax.s) r = ax.w === 1 ? (r << 24) >> 24 : (r << 16) >> 16;
    sum += r;
    v.push((ax.steps ? sum : r) * ax.f + ax.o);
  }
  // @@end@@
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
  /** How the map and its axes are stored: what a definition for it has to say (community.ts). */
  storage: Storage;
}
interface Stored { address: string; bits: number; endian?: "little" | "big"; signed: boolean; factor: number; offset: number }
interface Storage extends Stored { x?: Stored; y?: Stored }
const stored = (a: number, w: number, be: boolean | undefined, s: boolean | undefined, f: number, o: number): Stored =>
  ({ address: "0x" + a.toString(16).toUpperCase(), bits: w * 8, ...(w === 2 ? { endian: be ? "big" as const : "little" as const } : {}), signed: !!s, factor: f, offset: o });
function storage(m: MapDef): Storage {
  const st: Storage = stored(m.a, m.w, m.be, m.s, m.f, m.o);
  for (const k of ["x", "y"] as const) {
    const ax = m[k] as (AxisDef & { be?: boolean; s?: boolean; steps?: boolean }) | undefined;
    if (ax && ax.a != null && !ax.steps) st[k] = stored(ax.a, ax.w, ax.be, ax.s, ax.f, ax.o);
  }
  return st;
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
    storage: storage(m),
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
// @@if me7@@
/** The known maps that differ between two images. */
export function compare(a: Uint8Array, b: Uint8Array, ca: Catalog = builtinCatalog(), cb: Catalog = ca): MapDiff[] {
// @@else@@
/** The defined maps that differ between two images. */
export function compare(a: Uint8Array, b: Uint8Array, ca: Catalog, cb: Catalog = ca): MapDiff[] {
// @@end@@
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
// @@if me7@@
/** Byte ranges that differ anywhere in the images, and how many fall outside the known maps. */
export function byteDiff(a: Uint8Array, b: Uint8Array, maps: MapDef[] = allMaps()): { bytes: number; ranges: number; outsideMaps: number } {
  const inMap = new Uint8Array(Math.max(a.length, b.length));
// @@else@@
/** Byte ranges that differ anywhere in the images, and how many fall outside the defined maps. */
export function byteDiff(a: Uint8Array, b: Uint8Array, maps: MapDef[]): { bytes: number; ranges: number; outsideMaps: number; sizesDiffer: boolean } {
  const n = Math.min(a.length, b.length), inMap = new Uint8Array(n);
// @@end@@
  for (const m of maps) {
    inMap.fill(1, m.a, m.a + m.nx * m.ny * m.w);
    for (const ax of [m.x, m.y]) if (ax?.a != null) inMap.fill(1, ax.a, ax.a + (ax === m.x ? m.nx : m.ny) * ax.w);
  }
  let bytes = 0, ranges = 0, outside = 0, prev = false;
  // @@if me7@@
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
  // @@else@@
  for (let i = 0; i < n; i++) {
  // @@end@@
    const d = a[i] !== b[i];
    if (d) { bytes++; if (!inMap[i]) outside++; if (!prev) ranges++; }
    prev = d;
  }
  // @@if me7@@
  return { bytes, ranges, outsideMaps: outside };
  // @@else@@
  return { bytes, ranges, outsideMaps: outside, sizesDiffer: a.length !== b.length };
  // @@end@@
}
