// A simulated ECU on a simulated K-line, for building and testing without a car or a cable.
// It answers at byte level: 5-baud wake-up, key bytes, echo of the tester's own bytes, KWP2000
// frames with checksums, P2 reply delay, and a session that drops after 5 s without requests.
// It only does diagnosis (identification, fault codes, measuring groups). Its identity and values
// are made up and say so: they are not taken from any real EDC15 ECU.

import { Transport, hex, sleep } from "./transport.js";
import { frame, ECU_ADDR, TESTER_ADDR } from "./kwp.js";

export interface SimOptions {
  /** Faults stored at start, as SAE codes. */
  dtcs?: string[];
  /** Extra delay before each reply, ms (real ECUs: 25 to 50). */
  p2?: number;
}

function codeBytes(code: string): [number, number] {
  const sys = "PCBU".indexOf(code[0]);
  const n = parseInt(code.slice(1), 16);
  return [(sys << 6) | ((n >> 8) & 0x3f), n & 0xff];
}

export class SimEcu {
  pn = "000906000";
  sw = "0000000000";
  component = "SIMULATED ECU";
  dtcs: { code: string; status: number }[];
  private t0 = Date.now();

  /** Back to how the ECU is right after a wake-up. */
  reset() { /* nothing kept between sessions */ }

  constructor(opts: SimOptions = {}) {
    this.dtcs = (opts.dtcs ?? ["P0101", "P0560"]).map(code => ({ code, status: 0x60 }));
  }

  /** Slowly varying made-up values, so live readings move. */
  private group(n: number): number[] | null {
    const t = (Date.now() - this.t0) / 1000;
    const rpm = 860 + 25 * Math.sin(t * 1.3) + 8 * Math.sin(t * 7.1);
    const cell = (type: number, a: number, b: number) => [type, a & 0xff, Math.max(0, Math.min(255, Math.round(b)))];
    const speed = [0x01, 200, Math.round(rpm / 40)]; // 0.2·a·b rpm
    switch (n) {
      case 1: return [...speed, ...cell(0x05, 10, 90 + 100), ...cell(0x06, 50, 280 + 4 * Math.sin(t)), ...cell(0x07, 1, 0)];
      case 2: return [...speed, ...cell(0x12, 250, 1000 / 10), ...cell(0x12, 250, (1010 + 10 * Math.sin(t)) / 10), ...cell(0x02, 100, 0)];
      default: return null;
    }
  }

  /** Answers one request (service data, no frame). Returns null when the ECU stays silent. */
  handle(req: Uint8Array): number[] | null {
    const sid = req[0];
    const neg = (code: number) => [0x7f, sid, code];
    switch (sid) {
      case 0x10: return [0x50, req[1]];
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
    setTimeout(() => this.send(Array.from(frame(Uint8Array.from(reply), TESTER_ADDR, ECU_ADDR))), this.p2);
  }
}
