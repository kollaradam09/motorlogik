// @@if me7@@
// KWP2000 (ISO 14230) over the K-line, the way the ME7.5 speaks it after a 5-baud wake-up
// of address 01. Frames: format byte 0x80|len, target 0x10, source 0xF1, data, checksum.
// @@else@@
// KWP2000 (ISO 14230) over the K-line after a 5-baud wake-up of address 01 (the engine ECU).
// Frames: format byte 0x80|len, target 0x10, source 0xF1, data, checksum.
// KWP2000 only: KW1281, which many older VAG ECUs talk, isn't supported. Not yet tested on
// @@ECUS@@.
// @@end@@

import { ByteQueue, KlineTimeout, Transport, hex, sleep } from "./transport.js";

export const ECU_ADDR = 0x10;
export const TESTER_ADDR = 0xf1;

export type TraceKind = "tx" | "rx" | "info" | "error";
export type Trace = (kind: TraceKind, text: string) => void;

const NRC: Record<number, string> = {
  0x10: "general reject",
  0x11: "service not supported",
  0x12: "sub-function not supported or invalid format",
  0x21: "busy, repeat the request",
  0x22: "conditions not correct",
  0x31: "request out of range",
  0x33: "security access denied",
  0x35: "invalid key",
  0x36: "too many attempts",
  0x37: "required time delay not expired",
  0x78: "response pending",
  0x80: "not supported in this diagnostic session",
};
export const nrcText = (c: number) => NRC[c] ?? "unknown reason";

export class NegativeResponse extends Error {
  constructor(public service: number, public code: number) {
    super(`The ECU refused service ${hex([service])}: ${nrcText(code)} (${hex([code])}).`);
    this.name = "NegativeResponse";
  }
}
// @@if me7@@

/**
 * ME7 security access key, ported from NefMoto's ME7 ECU Flasher (GPLv3,
 * Communication/KWP2000Actions.cs, GenerateVAGExternalRAMSendKey): five rounds of
 * shift left, and when the top bit was set, set bit 0 and XOR with key table entry 0x3F.
 */
export function me7Key(seed: number): number {
  let key = seed >>> 0;
  for (let i = 0; i < 5; i++) {
    if (key >= 0x80000000) key = (((key << 1) | 1) ^ 0x5fbd5dbd) >>> 0;
    else key = (key << 1) >>> 0;
  }
  return key;
}

/** KWP2000 baud byte XXXYYYYY: baud = 2^X × (Y + 32) × 6400 / 32. */
export function baudByte(baud: number): number {
  for (let x = 0; x < 8; x++) {
    const y = Math.round(baud / 200 / 2 ** x) - 32;
    if (y >= 0 && y < 32) return (x << 5) | y;
  }
  throw new RangeError(`${baud} baud can't be expressed as a KWP2000 baud byte.`);
}
export const baudFromByte = (b: number) => 2 ** (b >> 5) * ((b & 31) + 32) * 200;
// @@end@@

/** Wraps service data in a KWP2000 frame with physical addressing and checksum. */
export function frame(data: Uint8Array, target = ECU_ADDR, source = TESTER_ADDR): Uint8Array {
  const head = data.length <= 63 ? [0x80 | data.length, target, source] : [0x80, target, source, data.length];
  const out = new Uint8Array(head.length + data.length + 1);
  out.set(head, 0);
  out.set(data, head.length);
  let sum = 0;
  for (let i = 0; i < out.length - 1; i++) sum += out[i];
  out[out.length - 1] = sum & 0xff;
  return out;
}

/** Reads one KWP2000 frame from a byte queue. Returns the service data only. */
export async function readFrame(q: ByteQueue, timeoutMs: number): Promise<{ data: Uint8Array; raw: Uint8Array }> {
  const first = await q.read(1, timeoutMs);
  const fmt = first[0];
  const head = [fmt];
  if (fmt & 0xc0) head.push(...(await q.read(2, 100)));
  let len = fmt & 0x3f;
  if (len === 0) { const l = await q.read(1, 100); head.push(l[0]); len = l[0]; }
  const rest = await q.read(len + 1, 200 + len * 3);
  const raw = Uint8Array.from([...head, ...rest]);
  let sum = 0;
  for (let i = 0; i < raw.length - 1; i++) sum += raw[i];
  if ((sum & 0xff) !== raw[raw.length - 1]) throw new Error(`Bad checksum on received frame ${hex(raw)}.`);
  return { data: rest.slice(0, len), raw };
}

export interface KwpOptions {
  /** Minimum gap between the ECU's reply and the next request, ms (ISO 14230 P3 min 55). */
  p3?: number;
  /** Gap between bytes the tester sends, ms (P4, 0 to 20). */
  p4?: number;
  /** How long to wait for a reply to start, ms. */
  replyTimeout?: number;
}

export class Kwp {
  readonly q = new ByteQueue();
  keyBytes: [number, number] | null = null;
  private lastRx = 0;
  p3: number;
  baud = 10400;
  private p4: number;
  private replyTimeout: number;

  constructor(readonly t: Transport, readonly trace: Trace = () => {}, opts: KwpOptions = {}) {
    this.p3 = opts.p3 ?? 55;
    this.p4 = opts.p4 ?? 0;
    this.replyTimeout = opts.replyTimeout ?? 1000;
    t.onData(c => this.q.push(c));
  }

  /** Opens the line, wakes the ECU at `address` with a 5-baud init and completes the key-byte handshake. */
  async connect(address = 0x01, baud = 10400): Promise<void> {
    await this.t.open(baud);
    this.baud = baud;
    this.trace("info", `Waking address ${hex([address])} at 5 baud on ${this.t.name}…`);
    this.q.clear();
    await this.t.slowInit(address, baud);
    const sync = await this.q.read(1, 1500).catch(e => {
      throw e instanceof KlineTimeout ? new Error("The ECU didn't answer the wake-up. Check the ignition is on and the cable is plugged in.") : e;
    });
    if (sync[0] !== 0x55) throw new Error(`Expected sync byte 55 after the wake-up, got ${hex(sync)}. Wrong baud rate?`);
    const kb = await this.q.read(2, 200);
    this.keyBytes = [kb[0], kb[1]];
    this.trace("rx", `${hex(sync)} ${hex(kb)}   sync, key bytes`);
    await sleep(30); // W4: 25 to 50 ms before the tester echoes key byte 2 inverted
    await this.writeRaw([~kb[1] & 0xff]);
    const inv = await this.q.read(1, 200);
    if (inv[0] !== (~address & 0xff)) throw new Error(`Expected ${hex([~address & 0xff])} (address inverted) to finish the wake-up, got ${hex(inv)}.`);
    this.trace("rx", `${hex(inv)}   address inverted: connected`);
    this.lastRx = Date.now();
  }

  async close(): Promise<void> {
    await this.t.close();
  }

  private async writeRaw(bytes: number[] | Uint8Array): Promise<void> {
    const b = Uint8Array.from(bytes);
    if (this.p4 > 0) {
      for (const x of b) { await this.t.write(Uint8Array.of(x)); await sleep(this.p4); }
    } else await this.t.write(b);
    if (this.t.echo) {
      const e = await this.q.read(b.length, 500).catch(() => { throw new Error("Didn't hear our own bytes back on the K-line. Is the cable's K-line connected?"); });
      for (let i = 0; i < b.length; i++) if (e[i] !== b[i]) throw new Error(`The K-line echoed ${hex(e)} for ${hex(b)}: noise or a second tester on the line.`);
    }
  }

  /** Sends one request and returns the positive response's data (service id + 0x40 first). */
  async request(data: number[], timeoutMs = this.replyTimeout): Promise<Uint8Array> {
    const wait = this.lastRx + this.p3 - Date.now();
    if (wait > 0) await sleep(wait);
    const f = frame(Uint8Array.from(data));
    this.trace("tx", hex(f));
    this.q.clear();
    await this.writeRaw(f);
    let timeout = timeoutMs;
    for (;;) {
      const { data: resp, raw } = await readFrame(this.q, timeout);
      this.lastRx = Date.now();
      this.trace("rx", hex(raw));
      if (resp[0] === 0x7f && resp[1] === data[0]) {
        if (resp[2] === 0x78) { timeout = 5000; continue; }
        throw new NegativeResponse(data[0], resp[2]);
      }
      if (resp[0] !== ((data[0] | 0x40) & 0xff)) throw new Error(`Unexpected reply ${hex(resp)} to service ${hex([data[0]])}.`);
      return resp;
    }
  }

  // Services used for diagnosis.
  startSession(mode = 0x89) { return this.request([0x10, mode]); }
  testerPresent() { return this.request([0x3e, 0x01]); }
  readEcuId(option: number) { return this.request([0x1a, option]).then(r => r.slice(2)); }
  readDtcs() { return this.request([0x18, 0x02, 0xff, 0x00]); }
  clearDtcs() { return this.request([0x14, 0xff, 0x00]); }
  readGroup(n: number) { return this.request([0x21, n]).then(r => r.slice(2)); }
  // @@if me7@@
  readMemory(addr: number, len: number) {
    if (len < 1 || len > 254) throw new RangeError("readMemory length must be 1 to 254 bytes.");
    return this.request([0x23, (addr >> 16) & 0xff, (addr >> 8) & 0xff, addr & 0xff, len]).then(r => r.slice(1));
  }
  // @@end@@
  stopCommunication() { return this.request([0x82]); }
  // @@if me7@@

  // Services used for reading the flash.
  /**
   * Starts a session at a new line speed. The request goes out at the current speed; the
   * reply says the speed the ECU switched to (no baud byte means the default, 10400), and
   * the tester follows straight away, as NefMoto does.
   */
  async startSessionAt(mode: number, baud: number | null): Promise<number> {
    const r = await this.request(baud ? [0x10, mode, baudByte(baud)] : [0x10, mode]);
    const now = r.length >= 3 ? baudFromByte(r[2]) : 10400;
    if (now !== this.baud) {
      await this.t.setBaud(now);
      this.baud = now;
      this.trace("info", `Line speed now ${now} baud.`);
    }
    this.p3 = 55; // a new session starts with default timing
    return now;
  }

  /** Seed and key login (27 01 / 27 02). Throws NegativeResponse if the ECU refuses. */
  async securityAccess(): Promise<void> {
    const r = await this.request([0x27, 0x01]);
    if (r.length < 6) throw new Error("The ECU sent a seed shorter than 4 bytes.");
    const seed = ((r[2] << 24) | (r[3] << 16) | (r[4] << 8) | r[5]) >>> 0;
    if (seed === 0) { this.trace("info", "Seed 0: already logged in."); return; }
    const key = me7Key(seed);
    const ok = await this.request([0x27, 0x02, key >>> 24, (key >>> 16) & 0xff, (key >>> 8) & 0xff, key & 0xff]);
    if (ok[2] !== 0x34) throw new Error(`The ECU answered the key with ${hex(ok)} instead of access granted.`);
    this.trace("info", "Security access granted.");
  }

  /** Reads the timing limits (83 00) and sets them (83 03), so the gaps between messages can shrink. */
  async negotiateTiming(): Promise<void> {
    const lim = await this.request([0x83, 0x00]);
    if (lim.length < 7) return;
    const [p2min, p2max, p3min, p3max, p4min] = Array.from(lim.slice(2, 7));
    // P2 max at least P2 min + 13 ms, P3 max at least P3 min + 13 ms (NefMoto's interval rules).
    const p2maxSet = Math.max(p2max, Math.ceil((p2min * 0.5 + 13) / 25));
    const p3maxSet = Math.max(p3max, Math.ceil((p3min * 0.5 + 13) / 250));
    await this.request([0x83, 0x03, p2min, p2maxSet, p3min, p3maxSet, p4min]);
    this.p3 = Math.max(p3min * 0.5, 5);
    this.trace("info", `Timing set: P2 ${p2min * 0.5}–${p2maxSet * 25} ms, P3 from ${this.p3} ms.`);
  }

  /** RequestUpload (35): asks to read `size` bytes from `addr`, uncompressed. */
  requestUpload(addr: number, size: number) {
    return this.request([0x35, (addr >> 16) & 0xff, (addr >> 8) & 0xff, addr & 0xff, 0x00, (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff]);
  }
  /** TransferData (36) during an upload: returns the next block the ECU sends. */
  async transferData(): Promise<Uint8Array> {
    const r = await this.request([0x36]);
    if (r.length < 2) throw new Error("The ECU's transfer reply carried no data.");
    return r.slice(1);
  }
  transferExit() { return this.request([0x37]); }
  // @@end@@
}
