// What the ECU's diagnostic answers mean: identification, fault codes and measuring values.
// Measuring-value formulas follow the VAG measuring-block conventions. Each value arrives as
// three bytes: formula type, a, b. Types not listed here are shown raw and flagged.

import { Kwp, NegativeResponse } from "./kwp.js";

export interface Value { value: number | string; unit: string; type: number; raw: [number, number]; known: boolean }

type F = (a: number, b: number) => number;
const FORMULAS: Record<number, [F, string]> = {
  0x01: [(a, b) => 0.2 * a * b, "rpm"],
  0x02: [(a, b) => a * 0.002 * b, "%"],
  0x03: [(a, b) => 0.002 * a * b, "°"],
  0x05: [(a, b) => a * (b - 100) * 0.1, "°C"],
  0x06: [(a, b) => 0.001 * a * b, "V"],
  0x07: [(a, b) => 0.01 * a * b, "km/h"],
  0x08: [(a, b) => 0.1 * a * b, ""],
  0x09: [(a, b) => (b - 127) * 0.02 * a, "°"],
  0x0b: [(a, b) => 0.0001 * a * (b - 128) + 1, "λ"],
  0x0f: [(a, b) => 0.01 * a * b, "ms"],
  0x12: [(a, b) => 0.04 * a * b, "mbar"],
  0x14: [(a, b) => (a * (b - 128)) / 128, "%"],
  0x15: [(a, b) => 0.001 * a * b, "V"],
  0x16: [(a, b) => 0.001 * a * b, "ms"],
  0x17: [(a, b) => (b / 256) * a, "%"],
  0x19: [(a, b) => b * 1.421 + a / 182, "g/s"],
  0x1a: [(a, b) => b - a, "°C"],
  0x21: [(a, b) => (a ? (100 * b) / a : 0), "%"],
  0x22: [(a, b) => (b - 128) * 0.01 * a, "kW"],
  0x23: [(a, b) => 0.01 * a * b, "l/h"],
};

export function decodeValue(type: number, a: number, b: number): Value {
  if (type === 0x10) return { value: b.toString(2).padStart(8, "0"), unit: "bits", type, raw: [a, b], known: true };
  if (type === 0x11) return { value: String.fromCharCode(a, b).replace(/[^\x20-\x7e]/g, ""), unit: "", type, raw: [a, b], known: true };
  const f = FORMULAS[type];
  if (!f) return { value: a * 256 + b, unit: "raw", type, raw: [a, b], known: false };
  return { value: Math.round(f[0](a, b) * 1000) / 1000, unit: f[1], type, raw: [a, b], known: true };
}

/** Splits a measuring-block reply (after 61 nn) into its values. */
export function decodeGroup(bytes: Uint8Array): Value[] {
  const out: Value[] = [];
  for (let i = 0; i + 2 < bytes.length; i += 3) out.push(decodeValue(bytes[i], bytes[i + 1], bytes[i + 2]));
  return out;
}

// @@if me7@@
/** Labels for the groups that matter on a 1.8T ME7.5. Other groups are shown with numbered fields. */
export const GROUPS: Record<number, { name: string; fields: string[] }> = {
  1: { name: "Idle and warm-up", fields: ["Engine speed", "Coolant temperature", "Lambda control", "Basic setting conditions"] },
  2: { name: "Load and injection", fields: ["Engine speed", "Engine load", "Injection time", "Intake air mass"] },
  3: { name: "Air and timing", fields: ["Engine speed", "Intake air mass", "Throttle angle", "Ignition timing"] },
  20: { name: "Knock retard", fields: ["Cylinder 1", "Cylinder 2", "Cylinder 3", "Cylinder 4"] },
  31: { name: "Lambda", fields: ["Lambda actual", "Lambda requested", "", ""] },
  32: { name: "Fuel trims", fields: ["Trim at idle", "Trim at part load", "", ""] },
  60: { name: "Throttle adaptation", fields: ["Throttle sensor 1", "Throttle sensor 2", "Learning step", "Adaptation status"] },
  91: { name: "Camshaft adjustment", fields: ["Engine speed", "Cam control duty", "Cam angle requested", "Cam angle actual"] },
  115: { name: "Boost", fields: ["Engine speed", "Engine load", "Boost requested", "Boost actual"] },
};
// @@else@@
// Measuring groups are shown by number with numbered fields: @@NAME@@ has no labels for what
// each field means on a given @@ECUS@@, and doesn't guess them.
// @@end@@

// ---------- Fault codes ----------
export interface Dtc { code: string; vag: number; status: number; text: string }

/** SAE code from the two bytes the ECU sends: top two bits pick P/C/B/U, the rest are hex digits. */
export function dtcCode(hi: number, lo: number): string {
  const sys = "PCBU"[hi >> 6];
  return sys + ((hi >> 4) & 3) + (hi & 0xf).toString(16).toUpperCase() + lo.toString(16).padStart(2, "0").toUpperCase();
}

/** VCDS-style five-digit number for a P code: 16384 + 1024 × first digit + the last three as decimal. */
export function vagNumber(code: string): number {
  if (code[0] !== "P" || !/^P\d{4}$/.test(code)) return 0;
  return 16384 + 1024 * Number(code[1]) + Number(code.slice(2));
}

// @@if !me7@@
// Generic SAE (P0) meanings only. Manufacturer codes (P1…) mean different things on different ECUs,
// so they're shown without a description rather than with a guessed one.
// @@end@@
const DTC_TEXT: Record<string, string> = {
  P0030: "Front O2 sensor heater circuit", P0036: "Rear O2 sensor heater circuit",
  P0101: "Air mass meter: range or performance", P0102: "Air mass meter: signal too low", P0103: "Air mass meter: signal too high",
  P0105: "Manifold pressure sensor circuit", P0106: "Manifold pressure sensor: range or performance",
  P0112: "Intake air temperature: signal too low", P0113: "Intake air temperature: signal too high",
  P0117: "Coolant temperature: signal too low", P0118: "Coolant temperature: signal too high",
  P0121: "Throttle sensor A: range or performance", P0130: "Front O2 sensor circuit", P0136: "Rear O2 sensor circuit",
  P0171: "Running too lean (bank 1)", P0172: "Running too rich (bank 1)",
  P0234: "Overboost", P0300: "Random or multiple misfires",
  P0301: "Cylinder 1 misfire", P0302: "Cylinder 2 misfire", P0303: "Cylinder 3 misfire", P0304: "Cylinder 4 misfire",
  P0325: "Knock sensor 1 circuit", P0330: "Knock sensor 2 circuit", P0335: "Crank position sensor circuit", P0340: "Camshaft position sensor circuit",
  P0351: "Ignition coil A circuit", P0352: "Ignition coil B circuit", P0353: "Ignition coil C circuit", P0354: "Ignition coil D circuit",
  P0410: "Secondary air system", P0420: "Catalyst efficiency below threshold", P0441: "EVAP purge flow incorrect",
  P0507: "Idle speed higher than expected", P0560: "System voltage", P0601: "ECU memory checksum error",
  // @@if me7@@
  P1297: "Pressure hose between turbo and throttle body", P1545: "Throttle valve control malfunction",
  P1555: "Boost control: upper limit exceeded", P1556: "Boost control: negative deviation", P1557: "Boost control: positive deviation",
  // @@end@@
};

export function decodeDtcs(resp: Uint8Array): Dtc[] {
  // 58 nn [hi lo status]×nn
  const n = resp[1];
  const out: Dtc[] = [];
  for (let i = 0; i < n && 2 + i * 3 + 2 < resp.length; i++) {
    const hi = resp[2 + i * 3], lo = resp[3 + i * 3], status = resp[4 + i * 3];
    const code = dtcCode(hi, lo);
    // @@if me7@@
    out.push({ code, vag: vagNumber(code), status, text: DTC_TEXT[code] ?? "No description in @@NAME@@ yet" });
    // @@else@@
    out.push({ code, vag: vagNumber(code), status, text: DTC_TEXT[code] ?? "No description in @@NAME@@" });
    // @@end@@
  }
  return out;
}

// ---------- Identification ----------
export interface EcuId { partNumber: string; component: string; software: string; raw: Record<string, string> }

const ascii = (b: Uint8Array) => Array.from(b, x => (x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : " ")).join("");

/** Reads what the ECU says about itself. Options it refuses are skipped. */
export async function identify(k: Kwp): Promise<EcuId> {
  const raw: Record<string, string> = {};
  for (const opt of [0x9b, 0x94]) {
    try { raw[opt.toString(16)] = ascii(await k.readEcuId(opt)); }
    catch (e) { if (!(e instanceof NegativeResponse)) throw e; }
  }
  const v = raw["9b"] ?? "";
  // @@if me7@@
  const pn = (v.match(/\b[0-9][A-Z0-9]{2}9\d{5}[A-Z]{0,2}\b/) ?? [""])[0];
  // @@else@@
  const pn = (v.match(/\b[0-9][A-Z0-9]{2}9\d{5}[A-Z]{0,3}\b/) ?? [""])[0];
  // @@end@@
  const component = v.replace(pn, "").replace(/\s{2,}/g, " ").trim();
  return { partNumber: pn, component, software: (raw["94"] ?? "").trim(), raw };
}
