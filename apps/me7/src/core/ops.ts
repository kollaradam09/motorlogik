// The operations the command line and the MCP server offer, as plain functions that
// return data. Neither front end touches files or the ECU any other way.

import { existsSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import * as path from "node:path";
import { allMaps, binInfo, byteDiff, categories, compare, findMap, mapCells, readBin, readMap, writeCells, CellEdit, KNOWN_SW } from "./maps.js";
import { readLog, summarize } from "./logs.js";
import { EcuSession } from "../kline/session.js";
import { listPorts } from "../kline/serial.js";
import { explain, Op } from "../kline/errors.js";

export function info(file: string) {
  const b = readBin(file), i = binInfo(b);
  return {
    file: path.resolve(file), ...i,
    note: i.known ? "The built-in maps were checked against this software." : `The built-in map addresses were checked against software ${KNOWN_SW.join(" and ")}. On ${i.software || "this file"} they may point at the wrong bytes: compare against a known file before trusting them.`,
  };
}

export function listMaps(category?: string) {
  const cats = categories();
  if (category && !cats.some(c => c.toLowerCase() === category.toLowerCase())) throw new Error(`No category ${category}. Categories: ${cats.join(", ")}.`);
  return allMaps().filter(m => !category || m.c.toLowerCase() === category.toLowerCase())
    .map(m => ({ name: m.n, title: m.p, category: m.c, unit: m.u, size: m.ny > 1 ? `${m.ny}x${m.nx}` : String(m.nx), loggedAs: m.v }));
}

export function getMap(file: string, name: string) {
  const b = readBin(file);
  return { software: binInfo(b).software, ...readMap(b, findMap(name)) };
}

export function compareFiles(a: string, b: string) {
  const A = readBin(a), B = readBin(b);
  return { a: { file: path.resolve(a), ...binInfo(A) }, b: { file: path.resolve(b), ...binInfo(B) }, maps: compare(A, B), bytes: byteDiff(A, B) };
}

export type Change = { map: string; cells?: CellEdit[]; scale?: number; add?: number; set?: number };
/** Applies changes to a copy of `input` and writes it to `output`. The input is never changed. */
export function editFile(input: string, output: string, changes: Change[]) {
  if (path.resolve(input).toLowerCase() === path.resolve(output).toLowerCase()) throw new Error("Write the edited image to a new file; the input stays as it is.");
  const b = readBin(input), i = binInfo(b);
  const results = changes.map(ch => {
    const m = findMap(ch.map);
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
  return {
    output: path.resolve(output), software: i.software, results, clamped,
    warning: "Checksums are NOT fixed. Run ME7Sum on this file (or let ME7 AI's Flash screen check it) before flashing." + (i.known ? "" : ` Software ${i.software} isn't one the map addresses were checked against.`),
  };
}

export function logSummary(file: string) { return { file: path.resolve(file), ...summarize(readLog(file)) }; }

/** Makes an ME7Logger .ecu file for a bin with the user's own me7info (from nyetlabs/me7-logger). */
export function makeEcuDef(bin: string, out: string, me7info?: string): Promise<{ output: string; log: string }> {
  readBin(bin);
  const exe = me7info || process.env.ME7INFO || "me7info";
  return new Promise((resolve, reject) => {
    const args = ["ecu", "-o", path.resolve(out), path.resolve(bin)];
    // Windows only starts .cmd/.bat wrappers through cmd.exe.
    const batch = process.platform === "win32" && /\.(cmd|bat)$/i.test(exe);
    const [file, argv, extra] = batch
      ? ["cmd.exe", ["/d", "/s", "/c", `"${[exe, ...args].map(a => `"${a}"`).join(" ")}"`], { windowsVerbatimArguments: true }]
      : [exe, args, {}];
    execFile(file, argv, { timeout: 120000, windowsHide: true, ...extra }, (err, stdout, stderr) => {
      const log = (stdout + "\n" + stderr).trim();
      if (err) {
        const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
        reject(new Error(missing
          ? `Couldn't run ${exe}. Install me7info (part of the open-source me7-logger tools by nyetlabs) and give its path${me7info ? "" : " with --me7info or the ME7INFO variable"}.`
          : `me7info couldn't make the file (exit ${(err as { code?: number }).code ?? "?"}).${log ? " It said: " + log.slice(0, 600) : ""}`));
        return;
      }
      if (!existsSync(out)) { reject(new Error("me7info finished but wrote no file." + (log ? " It said: " + log.slice(0, 600) : ""))); return; }
      resolve({ output: path.resolve(out), log });
    });
  });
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
