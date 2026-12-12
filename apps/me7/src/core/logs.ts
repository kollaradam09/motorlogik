// Reads ME7Logger-style CSV logs (ME7Logger, me7logger, @@NAME@@'s own) and summarises them:
// the figures a tuner checks after a pull.

import { readFileSync } from "node:fs";

export interface Log { names: string[]; units: Record<string, string>; aliases: Record<string, string>; cols: Record<string, number[]>; time: number[]; rows: number; seconds: number; rate: number }

export function parseLog(text: string): Log {
  const split = (l: string) => l.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, "").trim());
  let keys: string[] | null = null, extra = 0;
  const cols: Record<string, number[]> = {}, units: Record<string, string> = {}, aliases: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l[0] === "#" || l[0] === ";") continue;
    const c = split(l);
    if (!keys) {
      if (/^(time ?stamp|time)$/i.test(c[0]) || (c.length > 2 && c.every(x => x && isNaN(+x)))) { keys = c.map((n, j) => n || "col" + j); keys.forEach(k => (cols[k] = [])); }
      continue;
    }
    if (isNaN(parseFloat(c[0]))) {
      if (extra === 0) keys.forEach((k, j) => (units[k] = c[j] || ""));
      else if (extra === 1) keys.forEach((k, j) => (aliases[k] = c[j] || ""));
      extra++;
      continue;
    }
    keys.forEach((k, j) => cols[k].push(c[j] === undefined || c[j] === "" ? NaN : +c[j]));
  }
  if (!keys) throw new Error("No header row: this isn't an ME7Logger-style CSV log.");
  const time = cols[keys[0]], rows = time.length;
  if (!rows) throw new Error("The log has a header but no data rows.");
  let seconds = 0;
  for (let i = 1; i < rows; i++) { const d = time[i] - time[i - 1]; if (d > 0 && d < 10) seconds += d; }
  return { names: keys.slice(1), units, aliases, cols, time, rows, seconds, rate: seconds > 0 ? (rows - 1) / seconds : 0 };
}
export const readLog = (file: string) => parseLog(readFileSync(file, "utf8"));

/** The first column present among alternatives, matched by name or alias. */
export function col(L: Log, ...names: string[]): number[] | null {
  for (const n of names) {
    const k = L.names.find(x => x.toLowerCase() === n.toLowerCase() || L.aliases[x]?.toLowerCase() === n.toLowerCase());
    if (k) return L.cols[k];
  }
  return null;
}

export interface Stat { min: number; max: number; mean: number; unit: string }
export interface Summary {
  rows: number; seconds: number; rate: number; channels: string[];
  stats: Record<string, Stat>;
  wot: { rows: number; seconds: number; rpmFrom: number; rpmTo: number } | null;
  findings: { level: "ok" | "watch" | "problem"; text: string }[];
}

const finite = (a: number[]) => a.filter(Number.isFinite);
function stat(a: number[] | null, unit = ""): Stat | null {
  const v = a ? finite(a) : [];
  if (!v.length) return null;
  return { min: Math.min(...v), max: Math.max(...v), mean: +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(4), unit };
}

export function summarize(L: Log): Summary {
  const rpm = col(L, "nmot_w", "nmot"), ped = col(L, "wped_w", "wped"), lam = col(L, "lamsoni_w", "lamsoni"), lamT = col(L, "lamsbg_w", "lamsbg");
  const pv = col(L, "pvdks_w", "pvds_w"), ps = col(L, "pssol_w"), pu = col(L, "pus_w"), rl = col(L, "rl_w", "rl"), rls = col(L, "rlsol_w", "rlsol");
  const zw = col(L, "zwout", "zwist"), wg = col(L, "ldtvm"), tans = col(L, "tans"), tmot = col(L, "tmot");
  const knock = [0, 1, 2, 3].map(i => col(L, `dwkrz_${i}`));
  const stats: Record<string, Stat> = {};
  const add = (k: string, a: number[] | null, u: string) => { const s = stat(a, u); if (s) stats[k] = s; };
  add("rpm", rpm, "rpm"); add("load", rl, "%"); add("boostAbs", pv, "hPa"); add("lambda", lam, ""); add("timing", zw, "°");
  add("wastegate", wg, "%"); add("intakeAir", tans, "°C"); add("coolant", tmot, "°C");
  if (pv) add("boost", pv.map((v, i) => (v - (pu?.[i] ?? 1013)) / 1000), "bar");
  knock.forEach((k, i) => add(`knockCyl${i + 1}`, k, "°"));

  const findings: Summary["findings"] = [];
  const wotIdx = ped ? ped.map((v, i) => (v > 90 ? i : -1)).filter(i => i >= 0) : [];
  let wot: Summary["wot"] = null;
  if (!ped) findings.push({ level: "watch", text: "No pedal position (wped_w) in the log, so full-throttle checks were skipped." });
  else if (!wotIdx.length) findings.push({ level: "watch", text: "No full-throttle stretch in this log (pedal never above 90 %). Log a 3rd-gear pull from about 2500 rpm to the limiter." });
  else {
    const r = rpm ? finite(wotIdx.map(i => rpm[i])) : [];
    wot = { rows: wotIdx.length, seconds: +(wotIdx.length / Math.max(L.rate, 0.01)).toFixed(1), rpmFrom: r.length ? Math.round(Math.min(...r)) : NaN, rpmTo: r.length ? Math.round(Math.max(...r)) : NaN };
    // Knock
    const kmax = knock.map(k => (k ? Math.max(0, ...finite(wotIdx.map(i => k[i]))) : NaN));
    const worst = Math.max(...kmax.filter(Number.isFinite));
    if (knock.every(k => !k)) findings.push({ level: "watch", text: "No knock retard (dwkrz_0..3) in the log: add it before raising timing or boost." });
    else if (worst >= 3) findings.push({ level: "problem", text: `Knock retard reached ${worst.toFixed(1)}° at full throttle (cylinder ${kmax.indexOf(worst) + 1}). Back off timing or boost there, or check fuel quality and plugs.` });
    else if (worst > 0) findings.push({ level: "watch", text: `Some knock retard at full throttle, up to ${worst.toFixed(1)}° (cylinder ${kmax.indexOf(worst) + 1}). A little is normal; watch it doesn't grow.` });
    else findings.push({ level: "ok", text: "No knock retard at full throttle." });
    // Lambda
    if (lam && lamT) {
      const lean = wotIdx.filter(i => (rpm?.[i] ?? 0) > 3000 && lam[i] - lamT[i] > 0.05);
      const leanMax = Math.max(0, ...finite(wotIdx.filter(i => (rpm?.[i] ?? 0) > 3000).map(i => lam[i])));
      if (lean.length > 2) findings.push({ level: "problem", text: `Leaner than asked at full throttle in ${lean.length} samples (lambda up to ${leanMax.toFixed(2)} vs target ${Math.min(...finite(lean.map(i => lamT[i]))).toFixed(2)}). Check fuel pressure, injector size (KRKTE) and the fuel pump.` });
      else if (leanMax > 0.9) findings.push({ level: "problem", text: `Lambda reached ${leanMax.toFixed(2)} at full throttle above 3000 rpm: too lean for boost. Aim for about 0.80–0.85.` });
      else findings.push({ level: "ok", text: `Full-throttle lambda stayed at or below ${leanMax.toFixed(2)}, close to its target.` });
    }
    // Boost
    if (pv && ps) {
      const dev = wotIdx.filter(i => (rpm?.[i] ?? 0) > 3500).map(i => pv[i] - ps[i]).sort((x, y) => x - y).slice(2, -2); // ignore single-sample spikes
      const over = Math.max(0, ...finite(dev)), under = Math.min(0, ...finite(dev));
      if (over > 150) findings.push({ level: "problem", text: `Boost overshot its target by up to ${(over / 1000).toFixed(2)} bar. Check the wastegate duty maps (KFLDRL, KFLDIMX) and the PID.` });
      if (under < -150) findings.push({ level: "watch", text: `Boost fell short of target by up to ${(-under / 1000).toFixed(2)} bar. Look for boost leaks or a turbo at its limit (wastegate duty near 95 %).` });
      if (over <= 150 && under >= -150) findings.push({ level: "ok", text: "Boost followed its target within 0.15 bar above 3500 rpm." });
    }
    if (wg && Math.max(...finite(wotIdx.map(i => wg[i]))) >= 95) findings.push({ level: "watch", text: "Wastegate duty hit 95 % or more: the turbo is at its limit there, and asking for more boost won't get it." });
    if (rl && rls) {
      const short = wotIdx.filter(i => (rpm?.[i] ?? 0) > 3500 && rls[i] - rl[i] > 15);
      if (short.length > 2) findings.push({ level: "watch", text: `Load stayed more than 15 % below the request in ${short.length} samples above 3500 rpm; normal if the turbo is at its limit, otherwise check the boost maps.` });
    }
    if (tans) { const t = Math.max(...finite(wotIdx.map(i => tans[i]))); if (t > 55) findings.push({ level: "watch", text: `Intake air reached ${t.toFixed(0)} °C at full throttle: the ECU pulls timing when it is hot. Check the intercooler.` }); }
  }
  if (tmot) { const t = Math.max(...finite(tmot)); if (t > 110) findings.push({ level: "problem", text: `Coolant reached ${t.toFixed(0)} °C.` }); }
  if (L.rate && L.rate < 5) findings.push({ level: "watch", text: `Only ${L.rate.toFixed(1)} samples a second: short events like single knock counts can fall between samples.` });
  return { rows: L.rows, seconds: +L.seconds.toFixed(2), rate: +L.rate.toFixed(2), channels: L.names, stats, wot, findings };
}
