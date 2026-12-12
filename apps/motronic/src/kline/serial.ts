// The real K-line: a KKL cable with an FTDI FT232R, through the Windows serial (VCP) driver.
// The 5-baud wake-up is clocked out by holding the TX line low with a serial break (a 0 bit)
// and releasing it (a 1 bit), 200 ms per bit, then the port switches to 10400 baud for the
// ECU's sync byte. The KKL cable joins TX and RX on one wire, so every byte sent echoes back.

import type { SerialPort as SP } from "serialport";
import { Transport, sleep } from "./transport.js";

export interface PortInfo { path: string; label: string; ftdi: boolean }

async function lib(): Promise<typeof import("serialport")> {
  try { return await import("serialport"); }
  catch { throw new Error("The serial port driver isn't available in this build of Motronic AI."); }
}

export async function listPorts(): Promise<PortInfo[]> {
  const { SerialPort } = await lib();
  const ports = await SerialPort.list();
  return ports.map(p => {
    const ftdi = (p.vendorId ?? "").toLowerCase() === "0403" || /ftdi/i.test(p.manufacturer ?? "");
    return { path: p.path, ftdi, label: `${p.path}${p.manufacturer ? ` · ${p.manufacturer}` : ""}${ftdi ? " (FTDI)" : ""}` };
  });
}

export class SerialTransport implements Transport {
  readonly echo = true;
  private port: SP | null = null;
  private cb: (c: Uint8Array) => void = () => {};

  constructor(readonly path: string) {}
  get name() { return this.path; }

  onData(cb: (c: Uint8Array) => void) { this.cb = cb; }

  async open(baud: number): Promise<void> {
    const { SerialPort } = await lib();
    const port = new SerialPort({ path: this.path, baudRate: baud, dataBits: 8, parity: "none", stopBits: 1, autoOpen: false });
    await new Promise<void>((res, rej) => port.open(e => (e ? rej(new Error(`Couldn't open ${this.path}: ${e.message}`)) : res())));
    port.on("data", (d: Buffer) => this.cb(new Uint8Array(d)));
    this.port = port;
  }

  async close(): Promise<void> {
    const p = this.port;
    this.port = null;
    if (p?.isOpen) await new Promise<void>(res => p.close(() => res()));
  }

  async setBaud(baud: number): Promise<void> {
    const p = this.need();
    await new Promise<void>((res, rej) => p.update({ baudRate: baud }, e => (e ? rej(e) : res())));
  }

  private need(): SP {
    if (!this.port) throw new Error("The cable isn't open.");
    return this.port;
  }

  private brk(on: boolean): Promise<void> {
    const p = this.need();
    return new Promise((res, rej) => p.set({ brk: on }, e => (e ? rej(e) : res())));
  }

  async slowInit(address: number, baud: number): Promise<void> {
    // Idle high for W5 (at least 300 ms) so the ECU sees a clean start.
    await this.brk(false);
    await sleep(350);
    // Start bit, 8 data bits LSB first, stop bit: 10 bits at 5 baud. Timed against the clock,
    // not by chaining sleeps, so the delays don't add up.
    const bits = [0, ...Array.from({ length: 8 }, (_, i) => (address >> i) & 1), 1];
    const t0 = performance.now();
    for (let i = 0; i < bits.length; i++) {
      await this.brk(bits[i] === 0);
      const until = t0 + (i + 1) * 200;
      const left = until - performance.now();
      if (left > 0) await sleep(left);
    }
    // The stop bit has now ended; the ECU sends 55 within 20 to 300 ms (W1), so switch speed right away.
    await this.setBaud(baud);
  }

  async write(bytes: Uint8Array): Promise<void> {
    const p = this.need();
    await new Promise<void>((res, rej) => p.write(Buffer.from(bytes), e => (e ? rej(e) : p.drain(d => (d ? rej(d) : res())))));
  }
}
