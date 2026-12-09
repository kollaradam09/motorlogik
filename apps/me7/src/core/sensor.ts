// MAP (boost pressure) sensor scaling. This software turns the sensor voltage U into pressure as
// DSLGRAD × U + DSLOFS, held in 1/25.6 hPa and clamped to 0…65535, so it can't read above 2559.96 hPa
// whatever sensor is fitted. Where that comes from: tools/build_editor.py, by EXTRA.

import { sensorCode, sensorDefs, SensorDef } from "./maps.js";

const PER_HPA = 25.6;  // DSLOFS and the pressure words: 1/25.6 hPa
const GAIN_STEP = 64;  // DSLGRAD: 1/64 hPa/V
const NEAR_HPA = 10;   // a file "matches" a sensor when it reads both of its end points this close

/** A sensor's characteristic: p1 and p2 in kPa absolute, u1 and u2 the output in volts at a 5.0 V supply. */
export interface Curve { p1: number; p2: number; u1: number; u2: number }
export interface Scaling { gain: number; offset: number; rawGain: number; rawOffset: number }

export const sensors = () => sensorDefs();
export const maxReadable = () => sensorCode().max_hPa;
const digits = (s: string) => s.replace(/\D/g, "");

/** A catalogue part ("0 281 002 437", "0281002437", "437") or end points "20:0.4,300:4.65" (kPa:V). */
export function curveFrom(q: string): { curve: Curve; sensor: SensorDef | null } {
  const pts = q.match(/^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/);
  if (pts) {
    const [p1, u1, p2, u2] = pts.slice(1).map(Number);
    return { curve: check({ p1, u1, p2, u2 }), sensor: null };
  }
  const d = digits(q), hits = d ? sensors().filter(s => digits(s.pn) === d || (d.length >= 3 && digits(s.pn).endsWith(d))) : [];
  if (hits.length !== 1) {
    throw new Error((hits.length ? `"${q}" matches ${hits.map(s => s.pn).join(", ")}.` : `No sensor "${q}" in the list.`) +
      ` Known: ${sensors().map(s => s.pn).join(", ")}. For another sensor give the two end points of its data sheet as kPa:V,kPa:V, for example 20:0.4,300:4.65.`);
  }
  return { curve: hits[0], sensor: hits[0] };
}
function check(c: Curve): Curve {
  if (!(c.p2 > c.p1 && c.p1 >= 0)) throw new Error("The second pressure must be higher than the first.");
  if (!(c.u2 > c.u1 && c.u1 >= 0 && c.u2 <= 5)) throw new Error("The voltages must rise with pressure and stay within 0 to 5 V.");
  return c;
}

/** True when the file has this software's sensor conversion routine at the expected place. */
export function routineFound(b: Uint8Array): boolean {
  return sensorCode().code.every(([a, hex]) => Buffer.from(b.subarray(a, a + hex.length / 2)).toString("hex").toUpperCase() === hex);
}

export function scalingNow(b: Uint8Array): Scaling {
  const c = sensorCode(), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const rawGain = dv.getUint16(c.gain, true), rawOffset = dv.getInt16(c.offset, true);
  return { gain: rawGain / GAIN_STEP, offset: rawOffset / PER_HPA, rawGain, rawOffset };
}

export function scalingFor(c: Curve): Scaling {
  const gain = ((c.p2 - c.p1) * 10) / (c.u2 - c.u1), offset = c.p1 * 10 - gain * c.u1;
  const rawGain = Math.round(gain * GAIN_STEP), rawOffset = Math.round(offset * PER_HPA);
  if (rawGain < 1 || rawGain > 0xffff) throw new Error(`That sensor needs a gain of ${gain.toFixed(1)} hPa/V; DSLGRAD holds up to 1023.98 hPa/V.`);
  if (rawOffset < -0x8000 || rawOffset > 0x7fff) throw new Error(`That sensor needs an offset of ${offset.toFixed(1)} hPa; DSLOFS holds -1280 to +1280 hPa.`);
  return { gain: rawGain / GAIN_STEP, offset: rawOffset / PER_HPA, rawGain, rawOffset };
}

/** What the ECU stores for a sensor voltage, in hPa, after its clamp. */
export const readsAt = (s: Scaling, u: number) => Math.min(maxReadable(), Math.max(0, s.gain * u + s.offset));
/** Catalogue sensors whose end points this scaling reads correctly. */
export const matching = (s: Scaling) => sensors().filter(x => Math.abs(linear(s, x.u1) - x.p1 * 10) <= NEAR_HPA && Math.abs(linear(s, x.u2) - x.p2 * 10) <= NEAR_HPA);
const linear = (s: Scaling, u: number) => s.gain * u + s.offset;

/** The pressure a sensor's range can show on this ECU, and whether the ECU's ceiling cuts it short. */
export function range(c: Curve) {
  const top = Math.min(c.p2 * 10, maxReadable());
  return { fromHpa: c.p1 * 10, toHpa: top, sensorTopHpa: c.p2 * 10, capped: c.p2 * 10 > maxReadable() };
}

/** Writes DSLGRAD and DSLOFS into the image; returns what changed. */
export function writeScaling(b: Uint8Array, s: Scaling) {
  const c = sensorCode(), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), before = scalingNow(b);
  dv.setUint16(c.gain, s.rawGain, true);
  dv.setInt16(c.offset, s.rawOffset, true);
  return { DSLGRAD: { from: before.gain, to: s.gain }, DSLOFS: { from: before.offset, to: s.offset } };
}
