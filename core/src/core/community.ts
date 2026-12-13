// Community definitions: the "motorlogik-definition/1" file (*.mldef.json) people share through
// github.com/pedrogbranco/motorlogik-definitions, so maps for more software versions can be added
// by users and their AI assistants. One JSON file holds:
//   - a card: which read it was made on (part, hardware and software numbers, size, SHA-256 of the
//     read, so the read itself is never shared), who made it, how, and for each map where it came
//     from and how sure the maker is;
//   - the definition itself, as an xdfkit model (xdfkit-model/1), which xdfkit checks and turns
//     into XDF or KP for TunerPro and WinOLS.
// Nothing here is ever trusted as checked: these maps show as "community, not checked".
// The format is described in SPEC.md of the definitions repository.

import { createHash } from "node:crypto";

export const STANDARD = "motorlogik-definition/1";
export const FAMILY = "@@NAME@@".replace(/^Motorlogik /, "");
export const REPO = "pedrogbranco/motorlogik-definitions";
export const EXT = ".mldef.json";
export const SOURCES = ["found-in-file", "stock-vs-tuned", "code-analysis", "own-logging", "own-definition", "other"] as const;
export const CONFIDENCE = ["high", "medium", "low"] as const;
export type Source = typeof SOURCES[number];
export type Confidence = typeof CONFIDENCE[number];

export interface ReadId { partNumber: string; hardware: string; software: string; size: number; sha256: string }
export interface MapNote { name: string; source: Source; confidence: Confidence; note?: string }
export interface Card { standard: string; family: string; read: ReadId; author: string; made: string; maps: MapNote[] }
export interface Submission extends Card { definition: Record<string, unknown> }

export const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
export const isSubmissionName = (name: string) => /\.mldef\.json$/i.test(name);
export const fileName = (c: Pick<Card, "family" | "read">) =>
  `${c.family.replace(/\./g, "")}-${c.read.software || c.read.partNumber || c.read.sha256.slice(0, 12)}${EXT}`;

const text = (v: unknown, what: string, max = 2000): string => {
  if (typeof v !== "string") throw new Error(`${what} must be text.`);
  if (v.length > max) throw new Error(`${what} is longer than ${max} characters.`);
  return v.trim();
};

/** Reads and checks a submission file's card. The definition is checked later by xdfkit. */
export function parseSubmission(raw: string | Uint8Array, name = "the definition"): Submission {
  let j: Record<string, unknown>;
  try { j = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8")); }
  catch { throw new Error(`${name} isn't valid JSON.`); }
  if (!j || typeof j !== "object") throw new Error(`${name} isn't a Motorlogik definition.`);
  if (j.standard !== STANDARD) throw new Error(`${name} isn't a ${STANDARD} file (its "standard" is ${JSON.stringify(j.standard)}).`);
  const fam = text(j.family, "family", 20);
  if (fam.toUpperCase() !== FAMILY.toUpperCase()) throw new Error(`${name} is for ${fam}, not ${FAMILY}. Open it in Motorlogik ${fam}.`);
  const r = (j.read || {}) as Record<string, unknown>;
  const read: ReadId = {
    partNumber: text(r.partNumber ?? "", "read.partNumber", 20), hardware: text(r.hardware ?? "", "read.hardware", 20),
    software: text(r.software ?? "", "read.software", 20), size: Number(r.size), sha256: text(r.sha256 ?? "", "read.sha256", 64).toLowerCase(),
  };
  if (!Number.isInteger(read.size) || read.size <= 0) throw new Error(`${name}: read.size must be the read's size in bytes.`);
  if (!/^[0-9a-f]{64}$/.test(read.sha256)) throw new Error(`${name}: read.sha256 must be the SHA-256 of the read it was made on (64 hex digits).`);
  if (!read.software && !read.partNumber) throw new Error(`${name}: give read.software or read.partNumber, so others can tell which software it's for.`);
  const def = j.definition as Record<string, unknown> | undefined;
  if (!def || typeof def !== "object" || !Array.isArray(def.objects) || !def.objects.length) throw new Error(`${name} has no definition with maps (definition.objects).`);
  const maps = (Array.isArray(j.maps) ? j.maps : []).map((m: Record<string, unknown>, i: number): MapNote => {
    const n = text(m?.name, `maps[${i}].name`, 80);
    if (!SOURCES.includes(m.source as Source)) throw new Error(`${name}: maps[${i}] (${n}) source must be one of ${SOURCES.join(", ")}.`);
    if (!CONFIDENCE.includes(m.confidence as Confidence)) throw new Error(`${name}: maps[${i}] (${n}) confidence must be high, medium or low.`);
    return { name: n, source: m.source as Source, confidence: m.confidence as Confidence, ...(m.note ? { note: text(m.note, `maps[${i}].note`, 500) } : {}) };
  });
  return { standard: STANDARD, family: FAMILY, read, author: text(j.author ?? "", "author", 100), made: text(j.made ?? "", "made"), maps, definition: def };
}

/* ---------- a definition written by a person or an AI, as plain map descriptions ---------- */
export interface PlainAxis { address: string | number; bits: 8 | 16; endian?: "little" | "big"; signed?: boolean; factor?: number; offset?: number; unit?: string }
export interface PlainMap {
  name: string; title?: string; category?: string; address: string | number; rows?: number; cols?: number;
  bits: 8 | 16; endian?: "little" | "big"; signed?: boolean; factor?: number; offset?: number; unit?: string;
  x?: PlainAxis; y?: PlainAxis; source: Source; confidence: Confidence; note?: string;
}
const addr = (v: unknown, what: string): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^(0x)?[0-9a-f]+$/i.test(v.trim()) ? parseInt(v.trim().replace(/^0x/i, ""), 16) : NaN;
  if (!Number.isInteger(n) || n < 0) throw new Error(`${what}: address must be a number or hex like "0x1D0010".`);
  return n;
};
const hex = (n: number) => "0x" + n.toString(16).toUpperCase();
function data(o: { bits: unknown; endian?: unknown; signed?: unknown }, what: string) {
  if (o.bits !== 8 && o.bits !== 16) throw new Error(`${what}: bits must be 8 or 16.`);
  // Never a default byte order: a wrong one reads every 16-bit value wrong.
  if (o.bits === 16 && o.endian !== "little" && o.endian !== "big") throw new Error(`${what}: 16-bit values need endian "little" or "big". Don't guess it: check it against the read.`);
  return { bits: o.bits, ...(o.bits === 16 ? { endian: o.endian } : {}), ...(o.signed ? { signed: true } : {}) };
}
function conv(o: { factor?: unknown; offset?: unknown; unit?: unknown }, what: string) {
  const f = o.factor == null ? 1 : Number(o.factor), off = o.offset == null ? 0 : Number(o.offset);
  if (!Number.isFinite(f) || f === 0) throw new Error(`${what}: factor must be a number other than 0.`);
  if (!Number.isFinite(off)) throw new Error(`${what}: offset must be a number.`);
  return { conversion: { factor: f, offset: off }, units: o.unit == null ? "" : String(o.unit) };
}

/** Plain map descriptions as an xdfkit model, checked against the read: every map and axis must lie inside it. */
export function modelFromPlain(maps: PlainMap[], size: number): { model: Record<string, unknown>; notes: MapNote[] } {
  if (!Array.isArray(maps) || !maps.length) throw new Error("Give at least one map.");
  const cats: string[] = [], objects: Record<string, unknown>[] = [], notes: MapNote[] = [], seen = new Set<string>();
  for (const [i, m] of maps.entries()) {
    const what = `map ${i + 1}${m?.name ? ` (${m.name})` : ""}`;
    const name = text(m?.name, `${what} name`, 80);
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name)) throw new Error(`${what}: name must be letters, digits, _ . or -, starting with a letter.`);
    if (seen.has(name.toLowerCase())) throw new Error(`${what}: two maps are called ${name}.`);
    seen.add(name.toLowerCase());
    if (!SOURCES.includes(m.source)) throw new Error(`${what}: source must be one of ${SOURCES.join(", ")}.`);
    if (!CONFIDENCE.includes(m.confidence)) throw new Error(`${what}: confidence must be high, medium or low.`);
    const rows = m.rows ?? 1, cols = m.cols ?? 1;
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows > 256 || cols > 256) throw new Error(`${what}: rows and cols must be whole numbers from 1 to 256.`);
    const a = addr(m.address, what), d = data(m, what);
    if (a + rows * cols * (d.bits / 8) > size) throw new Error(`${what}: ${rows} × ${cols} values at ${hex(a)} run past the end of the ${size}-byte read.`);
    const cat = m.category ? text(m.category, `${what} category`, 60) : "Community";
    if (!cats.includes(cat)) cats.push(cat);
    const shape = rows > 1 ? "2d" : cols > 1 ? "1d" : "value";
    const o: Record<string, unknown> = { id: name, key: name, address: hex(a), categories: [cats.indexOf(cat)], shape, data: d, value: conv(m, what), ...(m.title ? { description: text(m.title, `${what} title`, 200) } : {}) };
    if (shape !== "value") o.cols = cols;
    if (shape === "2d") o.rows = rows;
    for (const k of ["x", "y"] as const) {
      const ax = m[k];
      if (!ax || (k === "x" && shape === "value") || (k === "y" && shape !== "2d")) continue;
      const n = k === "x" ? cols : rows, aa = addr(ax.address, `${what} ${k} axis`), ad = data(ax, `${what} ${k} axis`);
      if (aa + n * (ad.bits / 8) > size) throw new Error(`${what}: its ${k} axis at ${hex(aa)} runs past the end of the read.`);
      o[k] = { address: hex(aa), data: ad, source: "image", stored: "absolute", value: conv(ax, `${what} ${k} axis`) };
    }
    objects.push(o);
    notes.push({ name, source: m.source, confidence: m.confidence, ...(m.note ? { note: text(m.note, `${what} note`, 500) } : {}) });
  }
  return { model: { schema: "xdfkit-model/1", categories: cats.map((name, id) => ({ id, name })), objects }, notes };
}

/** The GitHub form for sharing a definition, with what it can fill in from the card. */
export function shareUrl(c: Pick<Card, "family" | "read">): string {
  const q = new URLSearchParams({
    template: "definition.yml",
    title: `[${c.family}] ${c.read.software || "software ?"} ${c.read.partNumber}`.trim(),
    family: c.family, software: c.read.software, part_number: c.read.partNumber, hardware: c.read.hardware, read_sha256: c.read.sha256,
  });
  return `https://github.com/${REPO}/issues/new?${q.toString()}`;
}

export const COMMUNITY_ADVICE = "From a community definition that nobody has checked against Bosch data. Compare it with a stock file and a log before changing it, and never trust it more than its confidence says.";
