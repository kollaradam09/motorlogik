// Reading the whole flash of an ME7, following NefMoto's ME7 ECU Flasher (GPLv3):
// log in, open the development session at a higher line speed, negotiate timing, log in
// again, then read each 64 KB sector with RequestUpload / TransferData / TransferExit.
// When the ECU refuses uploads in the development session (the ME7.5 does), open the
// programming session once and log in again. Reading changes nothing in the ECU.

import { Kwp, NegativeResponse } from "./kwp.js";

export interface ReadProgress { phase: string; done: number; total: number; bytesPerSec: number }
export interface ReadOptions {
  start?: number;
  size?: number;
  sector?: number;
  /** Fastest line speed to try; slower ones follow if the ECU refuses it. */
  baud?: number;
  onProgress?: (p: ReadProgress) => void;
  /** Checked between blocks; when it returns true the read stops. */
  aborted?: () => boolean;
}

export const FLASH_START = 0x800000, FLASH_SIZE = 0x100000;
const SPEEDS = [124800, 52800, 38400, 10400];
const isNrc = (e: unknown, ...codes: number[]) => e instanceof NegativeResponse && codes.includes(e.code);

export class ReadAborted extends Error { constructor() { super("Read cancelled."); this.name = "ReadAborted"; } }

export async function readFlash(k: Kwp, o: ReadOptions = {}): Promise<Uint8Array> {
  const start = o.start ?? FLASH_START, size = o.size ?? FLASH_SIZE, sector = o.sector ?? 0x10000;
  const progress = (phase: string, done = 0, bps = 0) => o.onProgress?.({ phase, done, total: size, bytesPerSec: bps });
  const check = () => { if (o.aborted?.()) throw new ReadAborted(); };

  progress("Logging in");
  try { await k.securityAccess(); } catch (e) { if (!(e instanceof NegativeResponse)) throw e; k.trace("info", "First login refused; carrying on."); }

  progress("Raising line speed");
  const speeds = SPEEDS.filter(s => s <= (o.baud ?? 124800));
  let opened = false;
  for (const s of [...speeds, null]) {
    try { await k.startSessionAt(0x86, s); opened = true; break; }
    catch (e) { if (!isNrc(e, 0x12, 0x22, 0x31)) throw e; k.trace("info", `ECU refused ${s ?? "the default"} baud; trying slower.`); }
  }
  if (!opened) throw new Error("The ECU wouldn't open a development session.");
  try { await k.negotiateTiming(); } catch (e) { if (!(e instanceof NegativeResponse)) throw e; k.trace("info", "Timing negotiation refused; keeping defaults."); }
  try { await k.securityAccess(); } catch (e) { if (!(e instanceof NegativeResponse)) throw e; k.trace("info", "Login in the development session refused; trying anyway."); }

  const out = new Uint8Array(size);
  let programming = false, done = 0;
  const t0 = Date.now();
  for (let off = 0; off < size; off += sector) {
    const len = Math.min(sector, size - off);
    for (let attempt = 1; ; attempt++) {
      check();
      try {
        try { await k.requestUpload(start + off, len); }
        catch (e) {
          if (programming || !isNrc(e, 0x11, 0x90, 0x33)) throw e;
          k.trace("info", "Uploads refused in the development session; opening the programming session.");
          progress("Opening the programming session", done);
          await k.startSessionAt(0x85, k.baud === 10400 ? null : k.baud);
          programming = true;
          try { await k.negotiateTiming(); } catch (e2) { if (!(e2 instanceof NegativeResponse)) throw e2; }
          await k.securityAccess();
          await k.requestUpload(start + off, len);
        }
        let got = 0;
        while (got < len) {
          check();
          const block = await k.transferData();
          if (got + block.length > len) throw new Error(`The ECU sent ${got + block.length - len} bytes more than asked for.`);
          out.set(block, off + got);
          got += block.length;
          progress(`Reading ${(start + off + got).toString(16).toUpperCase()}`, done + got, ((done + got) * 1000) / Math.max(1, Date.now() - t0));
        }
        await k.transferExit();
        done += len;
        break;
      } catch (e) {
        if (e instanceof ReadAborted || attempt >= 3) throw e;
        k.trace("error", `Sector at ${(start + off).toString(16).toUpperCase()} failed (${(e as Error).message}); retrying.`);
        await k.transferExit().catch(() => {});
      }
    }
  }
  progress("Done", size, (size * 1000) / Math.max(1, Date.now() - t0));
  return out;
}
