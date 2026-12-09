// ME7Logger / ME7Info .ecu files: where each ECU variable lives in RAM and how to convert it.
// Format as written by ME7Info and read by nyetlabs/me7-logger (GPLv3):
//   [Communication]  Connect = SLOW-0x11, LogSpeed = 56000, optional Session = 0x86
//   [Identification] SWNumber = {1037360314}, PartNumber = {8N0906018J  } ...
//   [Measurements]   Name, {Alias}, Address, Size, Bitmask, {Unit}, S, I, A, B, {Comment}
// Conversion: phys = A × raw − B, or with I = 1, phys = A / (raw − B). Words are little-endian.

export interface Measurement {
  name: string; alias: string; addr: number; size: 1 | 2; mask: number; unit: string;
  signed: boolean; inverse: boolean; a: number; b: number; comment: string;
}
export interface EcuDef {
  comm: Record<string, string>;
  id: Record<string, string>;
  measurements: Measurement[];
}

const unbrace = (s: string) => s.trim().replace(/^\{/, "").replace(/\}$/, "").trim();

/** Splits a measurement line on commas outside braces. */
function fields(line: string): string[] {
  const out: string[] = [];
  let cur = "", depth = 0;
  for (const ch of line) {
    if (ch === "{") depth++;
    if (ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

export function parseEcu(text: string): EcuDef {
  const def: EcuDef = { comm: {}, id: {}, measurements: [] };
  let sec = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^﻿/, "").trim();
    if (!line || line[0] === ";" || line[0] === "#") continue;
    const h = line.match(/^\[(.+)\]$/);
    if (h) { sec = h[1].toLowerCase(); continue; }
    if (sec === "measurements") {
      const f = fields(line.replace(/\s;.*$/, ""));
      if (f.length < 10) continue;
      const addr = parseInt(f[2], 16), size = Number(f[3]);
      if (!Number.isFinite(addr) || (size !== 1 && size !== 2)) continue;
      def.measurements.push({
        name: f[0], alias: unbrace(f[1]), addr, size, mask: parseInt(f[4], 16) || 0, unit: unbrace(f[5]),
        signed: f[6] === "1", inverse: f[7] === "1", a: Number(f[8]), b: Number(f[9]), comment: unbrace(f.slice(10).join(",")),
      });
      continue;
    }
    const kv = line.match(/^([^=]+)=(.*)$/);
    if (!kv) continue;
    const key = kv[1].trim(), val = unbrace(kv[2].replace(/;.*$/, ""));
    if (sec === "communication") def.comm[key] = val;
    else if (sec === "identification") def.id[key] = val;
  }
  if (!def.measurements.length) throw new Error("No measurements found: this doesn't look like an ME7Logger .ecu file.");
  return def;
}

/** Raw bytes (little-endian) to a physical value. Bit flags read as 0 or 1. */
export function convert(m: Measurement, bytes: Uint8Array, off: number): number {
  let raw = m.size === 2 ? bytes[off] | (bytes[off + 1] << 8) : bytes[off];
  if (m.mask) return (raw & m.mask) ? 1 : 0;
  if (m.signed) raw = m.size === 2 ? (raw << 16) >> 16 : (raw << 24) >> 24;
  if (m.inverse) return raw - m.b === 0 ? NaN : m.a / (raw - m.b);
  return m.a * raw - m.b;
}

/** The raw value for a physical one: the simulator uses it to fill its RAM. */
export function toRaw(m: Measurement, phys: number): number {
  const raw = m.inverse ? m.a / phys + m.b : (phys + m.b) / m.a;
  const max = m.size === 2 ? 0xffff : 0xff;
  let r = Math.round(raw);
  if (m.signed) { const half = (max + 1) / 2; r = Math.max(-half, Math.min(half - 1, r)); return r & max; }
  return Math.max(0, Math.min(max, r));
}

export interface Block { addr: number; len: number; vars: { m: Measurement; off: number }[] }

/** Groups variables into as few memory reads as possible, each at most 254 bytes. */
export function planBlocks(ms: Measurement[], maxLen = 254): Block[] {
  const sorted = [...ms].sort((x, y) => x.addr - y.addr);
  const blocks: Block[] = [];
  for (const m of sorted) {
    const end = m.addr + m.size, last = blocks[blocks.length - 1];
    if (last && m.addr >= last.addr && end - last.addr <= maxLen && m.addr <= last.addr + last.len + 64) {
      last.len = Math.max(last.len, end - last.addr);
      last.vars.push({ m, off: m.addr - last.addr });
    } else blocks.push({ addr: m.addr, len: m.size, vars: [{ m, off: 0 }] });
  }
  return blocks;
}
