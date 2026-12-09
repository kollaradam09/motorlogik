// Live logging over the K-line by reading ECU RAM with readMemoryByAddress (23), the path
// nyetlabs/me7-logger (GPLv3) uses on a stock ECU at 10400 baud: a few samples per second.
// Output is ME7Logger-style CSV, which the Log screen and log files both read.

import { Kwp } from "./kwp.js";
import { Measurement, convert, planBlocks } from "./ecufile.js";

export interface LogRunOptions {
  /** Target samples per second; the line sets the real ceiling. */
  sps?: number;
  onRow: (t: number, values: number[]) => void;
  stopped: () => boolean;
}

/** Polls the variables until stopped. */
export async function runLogger(k: Kwp, ms: Measurement[], o: LogRunOptions): Promise<void> {
  const blocks = planBlocks(ms);
  const index = new Map(ms.map((m, i) => [m, i]));
  const period = 1000 / Math.max(0.5, Math.min(50, o.sps ?? 10));
  const t0 = Date.now();
  let tick = 0;
  while (!o.stopped()) {
    const start = Date.now();
    const vals = new Array<number>(ms.length).fill(NaN);
    for (const b of blocks) {
      const data = await k.readMemory(b.addr, b.len);
      for (const v of b.vars) vals[index.get(v.m)!] = convert(v.m, data, v.off);
    }
    o.onRow((start - t0) / 1000, vals);
    tick++;
    const next = t0 + tick * period, now = Date.now();
    if (next > now) await new Promise(r => setTimeout(r, next - now));
    else tick = Math.floor((now - t0) / period); // can't keep up: run as fast as the line allows
  }
}

const num = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : "");

/** The CSV head: names, units, then aliases, as ME7Logger writes them. */
export function csvHead(ms: Measurement[]): string {
  return [
    "TimeStamp, " + ms.map(m => m.name).join(", "),
    "s, " + ms.map(m => m.unit || "-").join(", "),
    "Time, " + ms.map(m => m.alias || m.name).join(", "),
  ].join("\n") + "\n";
}
export const csvRow = (t: number, vals: number[]) => `${t.toFixed(3)}, ${vals.map(num).join(", ")}\n`;

/** The variables the Log screen's gauges and charts use. Each entry lists alternatives; the first one present is logged. */
export const DASH_VARS: string[][] = [
  ["nmot_w", "nmot"], ["rl_w", "rl"], ["rlsol_w", "rlsol"], ["pvdks_w", "pvds_w"], ["pssol_w"], ["pus_w"], ["lamsoni_w", "lamsoni"],
  ["lamsbg_w", "lamsbg"], ["zwout", "zwist"], ["dwkrz_0"], ["dwkrz_1"], ["dwkrz_2"], ["dwkrz_3"], ["wped_w", "wped"], ["wdkba"],
  ["ldtvm"], ["ti_b1", "te_w"], ["tabgm_w", "tabgm"], ["tans"], ["tmot"], ["mshfm_w", "ml_w"], ["vfzg"], ["ub"], ["fr_w", "fr"], ["gangi"],
];

/** Picks the dashboard variables a definition has (or the named ones), and lists those it lacks. */
export function pickVars(all: Measurement[], names?: string[]): { use: Measurement[]; missing: string[] } {
  const by = new Map(all.map(m => [m.name.toLowerCase(), m]));
  const want = names?.length ? names.map(n => [n]) : DASH_VARS;
  const use: Measurement[] = [], missing: string[] = [];
  for (const alts of want) {
    const m = alts.map(n => by.get(n.toLowerCase())).find(Boolean);
    if (m) { if (!use.includes(m)) use.push(m); } else missing.push(alts[0]);
  }
  return { use, missing };
}
