// @@if me7@@
// A simulated ME7.5 on a simulated K-line, for building and testing without a car or a cable.
// It answers at byte level, like the real ECU: 5-baud wake-up, key bytes, echo of the tester's
// own bytes, KWP2000 frames with checksums, P2 reply delay, and a session that drops after 5 s
// without requests. Flash reads come from a real 1 MB image when one is given, otherwise
// from a made-up image. Reading behaves like an ME7.5: the development session opens only
// after a login, refuses uploads, and the programming session serves them after a second
// login. Three wrong keys lock logins out for a while, as on the real ECU.
// @@else@@
// A simulated ECU on a simulated K-line, for building and testing without a car or a cable.
// It answers at byte level: 5-baud wake-up, key bytes, echo of the tester's own bytes, KWP2000
// frames with checksums, P2 reply delay, and a session that drops after 5 s without requests.
// It only does diagnosis (identification, fault codes, measuring groups). Its identity and values
// are made up and say so: they are not taken from any real ECU.
// @@end@@

import { Transport, hex, sleep } from "./transport.js";
// @@if me7@@
import { frame, me7Key, baudFromByte, ECU_ADDR, TESTER_ADDR } from "./kwp.js";
import { simRam } from "./simengine.js";
// @@else@@
import { frame, ECU_ADDR, TESTER_ADDR } from "./kwp.js";
// @@end@@

export interface SimOptions {
  // @@if me7@@
  /** A 1 MB flash image; the ECU's identity and its readMemory answers come from it. */
  flash?: Uint8Array;
  // @@end@@
  /** Faults stored at start, as SAE codes. */
  dtcs?: string[];
  /** Extra delay before each reply, ms (real ECUs: 25 to 50). */
  p2?: number;
// @@if me7@@
  /** For testing failures: the engine is running (programming mode is refused). */
  engineRunning?: boolean;
  /** For testing failures: the ECU stops answering after uploading this many bytes. */
  silentAfter?: number;
}

const FLASH_BASE = 0x800000;
const SPEEDS = [0x87, 0x61, 0x50, 0x14]; // 124800, 52800, 38400, 10400 baud

/** A made-up 1 MB image with an identity in it, for when no real one is given. */
export function syntheticImage(pn = "8N0906018J", sw = "1037360314"): Uint8Array {
  const img = new Uint8Array(0x100000);
  for (let i = 0; i < img.length; i++) img[i] = (i * 31 + (i >> 8) + (i >> 16) * 7) & 0xff;
  img.set(Buffer.from(`${pn}  ${sw}`, "latin1"), 0x1a000);
  return img;
}

/** Finds the VAG part number (e.g. 8N0906018J) and Bosch software number (103736xxxx) in an image. */
export function findIdentity(img: Uint8Array): { pn: string; sw: string } {
  const text = Array.from(img.subarray(0, 0x20000), x => (x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : "\0")).join("");
  const pn = (text.match(/[0-9][A-Z0-9]{2}906\d{3}[A-Z]{0,2}/) ?? [""])[0];
  const sw = (text.match(/10373\d{5}/) ?? [""])[0];
  return { pn, sw };
// @@end@@
}

function codeBytes(code: string): [number, number] {
  const sys = "PCBU".indexOf(code[0]);
  const n = parseInt(code.slice(1), 16);
  return [(sys << 6) | ((n >> 8) & 0x3f), n & 0xff];
}

export class SimEcu {
  // @@if me7@@
  pn = "8N0906018J";
  sw = "1037360314";
  component = "1.8L R4/5VT";
  // @@else@@
  pn = "000906000";
  sw = "0000000000";
  component = "SIMULATED ECU";
  // @@end@@
  dtcs: { code: string; status: number }[];
  // @@if me7@@
  readonly flash: Uint8Array;
  engineRunning: boolean;
  silentAfter: number;
  private uploaded = 0;
  // @@end@@
  private t0 = Date.now();
  // @@if me7@@
  session: "default" | "development" | "programming" = "default";
  loggedIn = false;
  lockoutMs = 10000; // real ECUs: about 10 minutes
  private seed = 0;
  private badKeys = 0;
  private lockedUntil = 0;
  private upload: { pos: number; end: number } | null = null;
  /** Set when a reply asks the line to change speed; the transport applies it after sending. */
  pendingBaud: number | null = null;
  // @@end@@

  /** Back to how the ECU is right after a wake-up. */
  // @@if me7@@
  reset() { this.session = "default"; this.loggedIn = false; this.upload = null; this.pendingBaud = null; }
  // @@else@@
  reset() { /* nothing kept between sessions */ }
  // @@end@@

  constructor(opts: SimOptions = {}) {
    // @@if me7@@
    this.flash = opts.flash ?? syntheticImage(this.pn, this.sw);
    this.engineRunning = !!opts.engineRunning;
    this.silentAfter = opts.silentAfter ?? Infinity;
    if (opts.flash) { const id = findIdentity(opts.flash); if (id.pn) this.pn = id.pn; if (id.sw) this.sw = id.sw; }
    this.dtcs = (opts.dtcs ?? ["P1555", "P0301"]).map(code => ({ code, status: 0x60 }));
    // @@else@@
    this.dtcs = (opts.dtcs ?? ["P0101", "P0560"]).map(code => ({ code, status: 0x60 }));
    // @@end@@
  }

  // @@if me7@@
  /** A slowly varying engine at idle, so live values move. */
  private engine() {
    const t = (Date.now() - this.t0) / 1000;
    const rpm = 880 + 25 * Math.sin(t * 1.3) + 8 * Math.sin(t * 7.1);
    return { rpm, clt: 90, load: 17 + 1.5 * Math.sin(t), ti: 2.6 + 0.1 * Math.sin(t), maf: 3.4 + 0.2 * Math.sin(t * 1.3), thr: 2.4, ign: 6 + 1.5 * Math.sin(t * 0.7), lam: 1 + 0.03 * Math.sin(t * 3) };
  }

  // @@else@@
  /** Slowly varying made-up values, so live readings move. */
  // @@end@@
  private group(n: number): number[] | null {
    // @@if me7@@
    const e = this.engine();
    const rpm = [0x01, 200, Math.round(e.rpm / 40)]; // 0.2·a·b
    // @@else@@
    const t = (Date.now() - this.t0) / 1000;
    const rpm = 860 + 25 * Math.sin(t * 1.3) + 8 * Math.sin(t * 7.1);
    // @@end@@
    const cell = (type: number, a: number, b: number) => [type, a & 0xff, Math.max(0, Math.min(255, Math.round(b)))];
    // @@if !me7@@
    const speed = [0x01, 200, Math.round(rpm / 40)]; // 0.2·a·b rpm
    // @@end@@
    switch (n) {
      // @@if me7@@
      case 1: return [...rpm, ...cell(0x05, 10, e.clt + 100), ...cell(0x14, 25, 128 + (e.lam - 1) * 128 / 25 * 100), ...cell(0x10, 0, 0b11110101)];
      case 2: return [...rpm, ...cell(0x02, 100, e.load / 0.2), ...cell(0x16, 50, e.ti / 0.05), ...cell(0x19, 0, e.maf / 1.421)];
      case 3: return [...rpm, ...cell(0x19, 0, e.maf / 1.421), ...cell(0x02, 100, e.thr / 0.2), ...cell(0x03, 100, e.ign / 0.2)];
      case 20: return [...cell(0x03, 100, 0), ...cell(0x03, 100, 0), ...cell(0x03, 100, 0), ...cell(0x03, 100, 0)];
      case 31: return [...cell(0x0b, 100, 128 + (e.lam - 1) * 100), ...cell(0x0b, 100, 128), ...cell(0x0b, 100, 128), ...cell(0x0b, 100, 128)];
      case 32: return [...cell(0x14, 25, 128 + 2.1 * 128 / 25), ...cell(0x14, 25, 128 - 1.5 * 128 / 25)];
      case 60: return [...cell(0x02, 100, 3.1 / 0.2), ...cell(0x02, 100, 96.5 / 0.2), ...cell(0x08, 1, 8), ...cell(0x11, 0x4f, 0x4b)];
      case 91: return [...rpm, ...cell(0x02, 100, 0), ...cell(0x03, 100, 0), ...cell(0x03, 100, 0.5 / 0.2)];
      case 115: return [...rpm, ...cell(0x02, 100, e.load / 0.2), ...cell(0x12, 250, 1000 / 10), ...cell(0x12, 250, 990 / 10)];
      // @@else@@
      case 1: return [...speed, ...cell(0x05, 10, 90 + 100), ...cell(0x06, 50, 280 + 4 * Math.sin(t)), ...cell(0x07, 1, 0)];
      case 2: return [...speed, ...cell(0x12, 250, 1000 / 10), ...cell(0x12, 250, (1010 + 10 * Math.sin(t)) / 10), ...cell(0x02, 100, 0)];
      // @@end@@
      default: return null;
    }
  }

  /** Answers one request (service data, no frame). Returns null when the ECU stays silent. */
  handle(req: Uint8Array): number[] | null {
    const sid = req[0];
    const neg = (code: number) => [0x7f, sid, code];
    switch (sid) {
      // @@if me7@@
      case 0x10: {
        const mode = req[1];
        if (mode === 0x86 && this.session === "default" && !this.loggedIn) return neg(0x33);
        if (mode === 0x85 && (this.session === "default" || this.engineRunning)) return neg(0x22);
        if (req.length >= 3 && !SPEEDS.includes(req[2])) return neg(0x12);
        this.session = mode === 0x86 ? "development" : mode === 0x85 ? "programming" : "default";
        this.loggedIn = false; // a new session needs a new login
        this.upload = null;
        this.pendingBaud = req.length >= 3 ? baudFromByte(req[2]) : 10400;
        return req.length >= 3 ? [0x50, mode, req[2]] : [0x50, mode];
      }
      case 0x27: {
        if (Date.now() < this.lockedUntil) return neg(0x37);
        if (req[1] === 0x01) {
          this.seed = (0x10000000 + Math.floor(Math.random() * 0xe0000000)) >>> 0;
          return [0x67, 0x01, this.seed >>> 24, (this.seed >>> 16) & 0xff, (this.seed >>> 8) & 0xff, this.seed & 0xff];
        }
        if (req[1] === 0x02 && req.length >= 6) {
          const key = ((req[2] << 24) | (req[3] << 16) | (req[4] << 8) | req[5]) >>> 0;
          if (this.seed && key === me7Key(this.seed)) { this.loggedIn = true; this.badKeys = 0; this.seed = 0; return [0x67, 0x02, 0x34]; }
          this.seed = 0;
          if (++this.badKeys >= 3) { this.badKeys = 0; this.lockedUntil = Date.now() + this.lockoutMs; return neg(0x36); }
          return neg(0x35);
        }
        return neg(0x12);
      }
      case 0x83: {
        if (req[1] === 0x00) return [0xc3, 0x00, 0x00, 0x14, 0x02, 0x14, 0x00]; // P2 0–500 ms, P3 1–5000 ms, P4 0
        if (req[1] === 0x03) return [0xc3, 0x03];
        return neg(0x12);
      }
      case 0x35: {
        if (this.session !== "programming") return neg(0x11);
        if (!this.loggedIn) return neg(0x33);
        const addr = (req[1] << 16) | (req[2] << 8) | req[3], size = (req[5] << 16) | (req[6] << 8) | req[7];
        if (addr < FLASH_BASE || addr + size > FLASH_BASE + this.flash.length || size === 0) return neg(0x31);
        this.upload = { pos: addr - FLASH_BASE, end: addr - FLASH_BASE + size };
        return [0x75, 0xfe];
      }
      case 0x36: {
        const u = this.upload;
        if (this.uploaded >= this.silentAfter) return null;
        if (!u || u.pos >= u.end) return neg(0x24);
        const n = Math.min(254, u.end - u.pos);
        const out = [0x76, ...this.flash.subarray(u.pos, u.pos + n)];
        u.pos += n;
        this.uploaded += n;
        return out;
      }
      case 0x37: this.upload = null; return [0x77];
      // @@else@@
      case 0x10: return [0x50, req[1]];
      // @@end@@
      case 0x3e: return [0x7e];
      case 0x82: return [0xc2];
      case 0x1a: {
        const pad = (s: string, n: number) => s.padEnd(n, " ");
        if (req[1] === 0x9b) return [0x5a, 0x9b, ...Buffer.from(pad(this.pn, 12) + pad(this.component, 20) + "0001", "latin1"), 0x00, 0x00];
        if (req[1] === 0x94) return [0x5a, 0x94, ...Buffer.from(this.sw, "latin1")];
        return neg(0x12);
      }
      case 0x18: {
        const body: number[] = [];
        for (const d of this.dtcs) body.push(...codeBytes(d.code), d.status);
        return [0x58, this.dtcs.length, ...body];
      }
      case 0x14: this.dtcs = []; return [0x54, 0xff, 0x00];
      case 0x21: { const g = this.group(req[1]); return g ? [0x61, req[1], ...g] : neg(0x31); }
      // @@if me7@@
      case 0x23: {
        const addr = (req[1] << 16) | (req[2] << 8) | req[3], len = req[4];
        if (addr >= FLASH_BASE && addr + len <= FLASH_BASE + 0x100000) {
          return [0x63, ...this.flash.subarray(addr - FLASH_BASE, addr - FLASH_BASE + len)];
        }
        if (addr >= 0x380000 && addr + len <= 0x390000) return [0x63, ...simRam(addr, len, (Date.now() - this.t0) / 1000)];
        return neg(0x31);
      }
      // @@end@@
      default: return neg(0x11);
    }
  }
}

/** The simulated K-line: carries the tester's bytes to SimEcu and its replies back. */
export class SimTransport implements Transport {
  readonly name = "the simulated ECU";
  readonly echo = true;
  private cb: (c: Uint8Array) => void = () => {};
  private state: "closed" | "idle" | "keybytes" | "session" = "closed";
  private rx: number[] = [];
  private lastReq = 0;
  private p2: number;
  private testerBaud = 10400;
  private ecuBaud = 10400;
  log: string[] = [];

  constructor(readonly ecu = new SimEcu(), opts: { p2?: number } = {}) { this.p2 = opts.p2 ?? 30; }

  onData(cb: (c: Uint8Array) => void) { this.cb = cb; }
  async open(baud: number) { this.state = "idle"; this.testerBaud = baud; }
  async close() { this.state = "closed"; }
  async setBaud(baud: number) { this.testerBaud = baud; }

  async slowInit(address: number) {
    if (this.state === "closed") throw new Error("Line not open.");
    await sleep(40); // a real init takes 2 s; the simulator skips the wait
    if (address !== 0x01) return; // nobody answers at other addresses
    this.ecu.reset();
    this.ecuBaud = 10400;
    this.state = "keybytes";
    setTimeout(() => this.send([0x55, 0xef, 0x8f]), 60);
  }

  async write(bytes: Uint8Array) {
    if (this.state === "closed") throw new Error("Line not open.");
    setImmediate(() => this.cb(Uint8Array.from(bytes))); // a K-line echoes everything sent
    if (this.testerBaud !== this.ecuBaud) { this.log.push("bytes at the wrong speed"); return; } // the ECU hears noise
    for (const b of bytes) this.ecuReceive(b);
  }

  private send(bytes: number[]) {
    if (this.state === "closed") return;
    // At mismatched speeds the tester receives garbage, which fails the checksum.
    this.cb(Uint8Array.from(this.testerBaud === this.ecuBaud ? bytes : bytes.map(b => b ^ 0x5a)));
  }

  private ecuReceive(b: number) {
    if (this.state === "keybytes") {
      if (b === (~0x8f & 0xff)) { this.state = "session"; this.lastReq = Date.now(); setTimeout(() => this.send([~0x01 & 0xff]), 30); }
      return;
    }
    if (this.state !== "session") return;
    if (Date.now() - this.lastReq > 5000) { this.state = "idle"; this.rx = []; this.ecu.reset(); this.ecuBaud = 10400; this.log.push("session timed out"); return; } // P3 max
    this.rx.push(b);
    const fmt = this.rx[0];
    let len = fmt & 0x3f, head = 3;
    if (len === 0) { if (this.rx.length < 4) return; len = this.rx[3]; head = 4; }
    if (this.rx.length < head + len + 1) return;
    const f = this.rx.splice(0, head + len + 1);
    let sum = 0;
    for (let i = 0; i < f.length - 1; i++) sum += f[i];
    if ((sum & 0xff) !== f[f.length - 1] || f[1] !== ECU_ADDR) { this.log.push("ignored frame " + hex(f)); return; }
    this.lastReq = Date.now();
    const reply = this.ecu.handle(Uint8Array.from(f.slice(head, head + len)));
    if (!reply) return;
    if (f[head] === 0x82) setTimeout(() => { this.state = "idle"; }, this.p2 + 5);
    // @@if me7@@
    const nb = this.ecu.pendingBaud;
    this.ecu.pendingBaud = null;
    setTimeout(() => {
      this.send(Array.from(frame(Uint8Array.from(reply), TESTER_ADDR, ECU_ADDR)));
      if (nb) this.ecuBaud = nb; // the ECU switches speed once its reply is out
    }, this.p2);
    // @@else@@
    setTimeout(() => this.send(Array.from(frame(Uint8Array.from(reply), TESTER_ADDR, ECU_ADDR))), this.p2);
    // @@end@@
  }
}
