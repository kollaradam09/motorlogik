// The operations the command line and the MCP server offer, as plain functions that
// return data. Neither front end touches files or the ECU any other way.

import { existsSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import * as path from "node:path";
import { allMaps, binInfo, byteDiff, categories, compare, findMap, mapCells, readBin, readMap, writeCells, CellEdit, KNOWN_SW } from "./maps.js";
import { readLog, summarize } from "./logs.js";
import { curveFrom, matching, maxReadable, range, readsAt, routineFound, scalingFor, scalingNow, sensors, writeScaling } from "./sensor.js";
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

/** MAP sensor scaling: what the file reads now and, for `sensor`, what it would be. Changes nothing. */
export function sensorInfo(file: string, sensor?: string) {
  const b = readBin(file), i = binInfo(b);
  if (!routineFound(b)) throw new Error(`This file doesn't have the sensor routine ME7 AI checked (software ${KNOWN_SW.join(" and ")}), so DSLGRAD may sit elsewhere in ${i.software || "it"}.`);
  const now = scalingNow(b), m = matching(now);
  const r = {
    file: path.resolve(file), software: i.software,
    now: { ...now, readsAt040V: readsAt(now, 0.4), readsAt465V: readsAt(now, 4.65), matches: m.map(x => x.pn) },
    ecuCeilingHpa: maxReadable(),
    plan: null as null | ReturnType<typeof sensorPlan>,
    sensors: sensors(),
    notes: sensorNotes(null),
  };
  if (sensor) { r.plan = sensorPlan(sensor); r.notes = sensorNotes(r.plan); }
  return r;
}
function sensorPlan(q: string) {
  const { curve, sensor } = curveFrom(q);
  return { sensor: sensor?.pn ?? "from data sheet", curve, scaling: scalingFor(curve), range: range(curve), temperature: sensor ? sensor.temp : null, source: sensor ? `Bosch catalogue "Pressure sensors", ${sensor.src}` : "your data sheet" };
}
function sensorNotes(plan: ReturnType<typeof sensorPlan> | null) {
  const n = [`This software can't hold a boost pressure above ${maxReadable().toFixed(0)} hPa absolute, whatever sensor is fitted: higher boost reads as ${maxReadable().toFixed(0)} hPa. A 2.5 bar sensor already reads up to about there, so a bigger sensor only helps once that limit is lifted, which takes a code change ME7 AI doesn't have.`];
  if (plan?.range.capped) n.push(`This sensor reads to ${plan.range.sensorTopHpa} hPa, but the ECU stops at ${maxReadable().toFixed(0)} hPa. Keep requested boost below that (LDRXN, KFLDHBN).`);
  if (plan && plan.curve.p1 > 20) n.push(`It reads nothing below ${plan.curve.p1 * 10} hPa absolute: check the place it's fitted never goes lower (an intake manifold at idle does).`);
  if (plan?.temperature === false) n.push("This sensor has no air temperature element: the ECU's intake air temperature input needs its own sensor.");
  if (plan?.temperature) n.push("The air temperature element isn't rescaled by this. After fitting it, compare intake air temperature with the outside temperature on a cold engine.");
  n.push("On a MAF-less tune the ECU works out airflow from this pressure, so fuelling follows it: log lambda after changing the sensor or its scaling.");
  return n;
}
/** Writes the scaling for `sensor` into a copy of `input` at `output`. */
export function setSensor(input: string, output: string, sensor: string) {
  if (path.resolve(input).toLowerCase() === path.resolve(output).toLowerCase()) throw new Error("Write the edited image to a new file; the input stays as it is.");
  const r = sensorInfo(input, sensor), b = readBin(input), changed = writeScaling(b, r.plan!.scaling);
  writeFileSync(output, b);
  return { output: path.resolve(output), software: r.software, sensor: r.plan!.sensor, changed, range: r.plan!.range, notes: r.notes,
    warning: "Checksums are NOT fixed. Run ME7Sum on this file (or let ME7 AI's Flash screen check it) before flashing." };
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
