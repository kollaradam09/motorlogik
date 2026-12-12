// The operations the command line and the MCP server offer, as plain functions that
// return data. Neither front end touches files or the ECU any other way.
// Motronic AI has no built-in maps. Without a definition it uses the maps an M3.8 file carries with
// their own header (raw values, names from the header's address); a definition for the file's
// software (XDF, WinOLS KP or CSV, A2L, converted by xdfkit) names and scales them, and adds the rest.

import { readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { binInfo, identWarnings, byteDiff, compare, foundCatalog, importedCatalog, mapCells, mapIn, readBin, readMap, withFound, writeCells, BinInfo, Catalog, CellEdit, MapDef } from "./maps.js";
import { convertDefinition } from "./tools.js";
import { EcuSession } from "../kline/session.js";
import { listPorts } from "../kline/serial.js";
import { explain, Op } from "../kline/errors.js";

export const NO_DEF = "Motronic AI has no built-in maps, so it needs the definition for this file's exact software (XDF, WinOLS KP or CSV, A2L) for anything it can't find in the file. It never guesses where a map is.";
export const FOUND_NOTE = "Without a definition, the maps are the ones the file carries with their own header: their size and axes are real, but Motronic AI doesn't know what they control or their scaling, so values and axis points are raw numbers and names come from the address of the header (Map_ followed by it). Maps without their own header (in M3.8 these include the boost control maps) are only there with a definition. Import the definition for this software to name and scale them.";
export const CHECKSUMS = "Checksums are NOT fixed. Correct them with a checksum tool made for M3.8 / M5 before flashing: an ECU with wrong checksums may not start. Keep the original read.";

/** The maps of one image: from the definition `def` (checked against that image by xdfkit) plus the
 *  maps found in the file that it doesn't cover; without `def`, only the maps found in the file. */
export async function catalogFor(b: Uint8Array, def?: string): Promise<Catalog> {
  if (!def) return foundCatalog(b);
  const name = path.basename(def);
  return withFound(importedCatalog(await convertDefinition(readFileSync(def), name, b), name, b.length), b);
}
async function open(file: string, def: string | undefined) {
  const b = readBin(file), i = binInfo(b);
  // Files without a VAG part number still open; info and bin_info carry the warning.
  return { b, i, cat: await catalogFor(b, def) };
}
const idNote = (i: BinInfo) => `Software ${i.software || "not found"}${i.softwareFrom === "next to the hardware number" ? " (a ten-digit number next to the hardware number, not a 1037 number: check it)" : ""}`;

/** Identification of a flash image, and with `def` the maps that definition gives it. */
export async function info(file: string, def?: string) {
  const b = readBin(file), i = binInfo(b);
  const w = identWarnings(i), base = { file: path.resolve(file), ...i, sizeKB: b.length / 1024, ...(w.length ? { warning: w.join(" ") } : {}) };
  const cat = await catalogFor(b, def);
  const named = cat.maps.length - cat.found, two = cat.maps.filter(m => m.found && m.ny > 1).length;
  if (!def) {
    return { ...base, needsDefinition: true,
      maps: { source: "found", definition: null, named: 0, found: cat.found, foundMaps: two, foundCurves: cat.found - two, skipped: 0 },
      note: `${idNote(i)}${i.ecu ? `, ECU ${i.ecu}` : ""}. Found ${cat.found} maps in the file (${two} maps, ${cat.found - two} curves). ${cat.found ? FOUND_NOTE : NO_DEF} Give the definition with --def (command line) or definition (MCP).` };
  }
  return { ...base, needsDefinition: false,
    maps: { source: "definition", definition: cat.from, named, found: cat.found, foundMaps: two, foundCurves: cat.found - two, skipped: cat.skipped.length },
    note: `${idNote(i)}. Maps from the definition ${cat.from}: ${named}${cat.skipped.length ? `; ${cat.skipped.length} entries skipped (formulas, 32-bit or floating-point values, or outside the file)` : ""}. Plus ${cat.found} maps found in the file that the definition doesn't list (raw values). Check the definition is for this exact software before editing.` };
}

/** The maps a definition gives, checked against `file` when one is given. */
export async function listMaps(def: string | undefined, category?: string, file?: string) {
  if (!def && !file) throw new Error("Give a .bin file (the maps with their own header are found in it), a definition, or both.");
  const cat = file ? (await open(file, def)).cat : importedCatalog(await convertDefinition(readFileSync(def!), path.basename(def!)), path.basename(def!));
  const cats = [...new Set(cat.maps.map(m => m.c))];
  if (category && !cats.some(c => c.toLowerCase() === category.toLowerCase())) throw new Error(`No category ${category} in ${cat.from}. Categories: ${cats.join(", ")}.`);
  return cat.maps.filter(m => !category || m.c.toLowerCase() === category.toLowerCase())
    .map(m => ({ name: m.n, title: m.p, category: m.c, unit: m.u, size: m.ny > 1 ? `${m.ny}x${m.nx}` : String(m.nx), address: "0x" + m.a.toString(16).toUpperCase(), ...(m.found ? { found: true } : {}) }));
}

/** A map's definition in a file (size, scaling), for checking edits before making them. */
export async function mapFor(file: string, name: string, def: string | undefined): Promise<MapDef> { return mapIn((await open(file, def)).cat, name); }

export async function getMap(file: string, name: string, def: string | undefined) {
  const { b, i, cat } = await open(file, def), m = mapIn(cat, name);
  const w = identWarnings(i);
  return { software: i.software, definition: cat.from, ...(m.found ? { found: true, foundNote: FOUND_NOTE } : {}), ...(w.length ? { warning: w.join(" ") } : {}), ...readMap(b, m) };
}

export async function compareFiles(a: string, b: string, def: string | undefined) {
  const A = await open(a, def), B = await open(b, def);
  const other = A.i.software && B.i.software && A.i.software !== B.i.software;
  return {
    a: { file: path.resolve(a), ...A.i }, b: { file: path.resolve(b), ...B.i }, definition: A.cat.from,
    maps: compare(A.b, B.b, A.cat, B.cat), bytes: byteDiff(A.b, B.b, A.cat.maps),
    ...(other ? { note: def
      ? `The files have different software (${A.i.software}, ${B.i.software}) but were read with one definition: maps may sit elsewhere in one of them, so these differences may be meaningless.`
      : `The files have different software (${A.i.software}, ${B.i.software}): the same address rarely holds the same thing in both.` } : {}),
  };
}

export type Change = { map: string; cells?: CellEdit[]; scale?: number; add?: number; set?: number };
/** Applies changes to a copy of `input` and writes it to `output`. The input is never changed. */
export async function editFile(input: string, output: string, changes: Change[], def: string | undefined) {
  if (path.resolve(input).toLowerCase() === path.resolve(output).toLowerCase()) throw new Error("Write the edited image to a new file; the input stays as it is.");
  const { b, i, cat } = await open(input, def);
  const results = changes.map(ch => {
    const m = mapIn(cat, ch.map);
    const edits = ch.cells?.length ? ch.cells
      : ch.scale != null ? mapCells(b, m, v => v * ch.scale!)
      : ch.add != null ? mapCells(b, m, v => v + ch.add!)
      : ch.set != null ? mapCells(b, m, () => ch.set!)
      : null;
    if (!edits) throw new Error(`Say what to change in ${m.n}: cells, scale, add or set.`);
    return writeCells(b, m, edits);
  });
  writeFileSync(output, b);
  const clamped = results.flatMap(r => r.changed.filter(c => c.clamped).map(c => `${r.map} row ${c.row} column ${c.col}`));
  const raw = changes.some(ch => mapIn(cat, ch.map).found);
  return { output: path.resolve(output), software: i.software, definition: cat.from, results, clamped,
    warning: [CHECKSUMS, cat.kind === "imported" ? `Addresses from ${cat.from}.` : "", raw ? "Raw values changed in a map found in the file: Motronic AI doesn't know what it controls." : "", ...identWarnings(i)].filter(Boolean).join(" ") };
}

/* ---------- ECU ---------- */
export const ports = () => listPorts();

/** Runs fn on a fresh connection, then disconnects. port is a COM port or "sim". */
export async function withEcu<T>(port: string, op: Op, fn: (s: EcuSession) => Promise<T>, trace?: (line: string) => void): Promise<T> {
  const s = new EcuSession(e => trace?.(`${e.kind.padEnd(5)} ${e.text}`), () => {});
  try {
    if (!port) throw new Error("Give the cable's port (for example COM3), or sim for the simulated ECU.");
    await s.connect(port.toLowerCase() === "sim" ? { kind: "sim" } : { kind: "serial", path: port });
    return await fn(s);
  } catch (e) {
    const x = explain(e, op);
    throw new Error(`${x.title}. ${x.detail}`);
  } finally {
    await s.disconnect().catch(() => {});
  }
}
