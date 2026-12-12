// K-line transports. The protocol code (kwp.ts) only talks to this interface, so the
// FTDI cable (serial.ts) and the simulated ECU (sim.ts) are interchangeable.

export interface Transport {
  /** Human-readable name, for the connection log. */
  readonly name: string;
  /** True when every byte the tester sends comes back on the receive line (a real K-line does this). */
  readonly echo: boolean;
  open(baud: number): Promise<void>;
  close(): Promise<void>;
  setBaud(baud: number): Promise<void>;
  /** ISO 9141 5-baud wake-up: clocks `address` out at 5 bit/s, then switches to `baud`. */
  slowInit(address: number, baud: number): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  /** Called with every received chunk. */
  onData(cb: (chunk: Uint8Array) => void): void;
}

/** Buffers received bytes and lets the protocol wait for exactly n of them. */
export class ByteQueue {
  private buf: number[] = [];
  private waiters: { n: number; resolve: (b: Uint8Array) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }[] = [];

  push(chunk: Uint8Array): void {
    for (const b of chunk) this.buf.push(b);
    this.drain();
  }

  clear(): void { this.buf = []; }

  get length(): number { return this.buf.length; }

  read(n: number, timeoutMs: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w.timer !== timer);
        reject(new KlineTimeout(`Timed out after ${timeoutMs} ms waiting for ${n} byte${n > 1 ? "s" : ""} (have ${this.buf.length}).`));
      }, timeoutMs);
      this.waiters.push({ n, resolve, reject, timer });
      this.drain();
    });
  }

  private drain(): void {
    while (this.waiters.length && this.buf.length >= this.waiters[0].n) {
      const w = this.waiters.shift()!;
      clearTimeout(w.timer);
      w.resolve(Uint8Array.from(this.buf.splice(0, w.n)));
    }
  }
}

export class KlineTimeout extends Error {
  constructor(msg: string) { super(msg); this.name = "KlineTimeout"; }
}

export const hex = (b: Iterable<number>) => Array.from(b, x => x.toString(16).padStart(2, "0").toUpperCase()).join(" ");
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
