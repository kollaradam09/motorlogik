// One connection to the ECU at a time: runs requests one after another, keeps the session
// alive with tester-present while idle, and reports traffic for the connection log.

// @@if me7@@
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { Kwp, TraceKind } from "./kwp.js";
import { SimEcu, SimTransport, findIdentity } from "./sim.js";
import { readFlash, ReadProgress } from "./flashread.js";
import { parseEcu } from "./ecufile.js";
import { runLogger, csvHead, csvRow, pickVars } from "./logger.js";
import { SIM_ECU } from "./simengine.js";
import { SerialTransport, listPorts } from "./serial.js";
import { decodeDtcs, decodeGroup, identify, GROUPS } from "./diag.js";
// @@else@@
// Diagnosis only: @@NAME@@ doesn't read or write the flash over the cable, and doesn't log.
// @@end@@

// @@if me7@@
export interface ConnectOptions { kind: "sim" | "serial"; path?: string; flashPath?: string; flash?: Uint8Array }
export interface ReadResult { path: string; partNumber: string; software: string; seconds: number; matchesEcu: boolean }
// @@else@@
import { Kwp, TraceKind } from "./kwp.js";
import { SimEcu, SimTransport } from "./sim.js";
import { SerialTransport, listPorts } from "./serial.js";
import { decodeDtcs, decodeGroup, identify } from "./diag.js";

export interface ConnectOptions { kind: "sim" | "serial"; path?: string }
// @@end@@
export type TraceEvent = { t: number; kind: TraceKind; text: string };

export class EcuSession {
  private k: Kwp | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private keepAlive: NodeJS.Timeout | null = null;
  private lastUse = 0;
  private busy = false;
  // @@if me7@@
  private abortRead = false;
  private stopLogFlag = true;
  private simulated = false;
  // @@end@@
  connectedTo = "";

  constructor(private onTrace: (e: TraceEvent) => void, private onState: (s: { connected: boolean; to: string; error?: string }) => void) {}

  private trace = (kind: TraceKind, text: string) => this.onTrace({ t: Date.now(), kind, text });

  /** Runs one job at a time on the line. */
  private run<T>(job: (k: Kwp) => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => {
      if (!this.k) throw new Error("Not connected to an ECU.");
      this.busy = true;
      try { return await job(this.k); }
      finally { this.busy = false; this.lastUse = Date.now(); }
    });
    this.chain = next.catch(() => {});
    return next;
  }

  ports() { return listPorts(); }

  async connect(o: ConnectOptions): Promise<{ to: string }> {
    await this.disconnect();
    let t;
    // @@if me7@@
    if (o.kind === "sim") {
      const flash = o.flash?.length ? new Uint8Array(o.flash) : o.flashPath ? new Uint8Array(await readFile(o.flashPath)) : undefined;
      t = new SimTransport(new SimEcu({ flash }), { p2: 10 });
      this.simulated = true;
    } else {
    // @@else@@
    if (o.kind === "sim") t = new SimTransport(new SimEcu(), { p2: 10 });
    else {
    // @@end@@
      if (!o.path) throw new Error("Pick the cable's port first.");
      // @@if me7@@
      this.simulated = false;
      // @@end@@
      t = new SerialTransport(o.path);
    }
    const k = new Kwp(t, this.trace);
    try {
      await k.connect();
      await k.startSession(0x89);
    } catch (e) {
      await k.close().catch(() => {});
      this.trace("error", (e as Error).message);
      throw e;
    }
    this.k = k;
    this.connectedTo = t.name;
    this.lastUse = Date.now();
    // P3 max is 5 s: ping after 2 s idle so the ECU keeps the session.
    this.keepAlive = setInterval(() => {
      if (this.busy || Date.now() - this.lastUse < 2000) return;
      this.run(k => k.testerPresent()).catch(e => this.lost(e as Error));
    }, 500);
    this.onState({ connected: true, to: this.connectedTo });
    return { to: this.connectedTo };
  }

  private async lost(e: Error) {
    this.trace("error", `Connection lost: ${e.message}`);
    await this.disconnect(e.message);
  }

  async disconnect(error?: string): Promise<void> {
    // @@if me7@@
    this.stopLogFlag = true;
    // @@end@@
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    const k = this.k;
    this.k = null;
    if (!k) return;
    if (!error) await k.stopCommunication().catch(() => {});
    await k.close().catch(() => {});
    this.trace("info", "Disconnected.");
    this.onState({ connected: false, to: "", error });
  }

  // @@if me7@@
  /**
   * Reads the whole flash and saves it in `dir`. The ECU is left in the programming session
   * at a high line speed, so the connection is closed afterwards either way.
   */
  async readFlash(dir: string, baud: number, onProgress: (p: ReadProgress) => void): Promise<ReadResult> {
    this.abortRead = false;
    const t0 = Date.now();
    try {
      const { id, data } = await this.run(async k => {
        const id = await identify(k).catch(() => null);
        const data = await readFlash(k, { baud, onProgress, aborted: () => this.abortRead });
        return { id, data };
      });
      const inImage = findIdentity(data);
      const pn = inImage.pn || id?.partNumber || "unknown", sw = inImage.sw || id?.software || "unknown";
      const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${pn}-${sw}-${stamp}.bin`);
      await writeFile(file, data);
      this.trace("info", `Saved ${file}`);
      return { path: file, partNumber: pn, software: sw, seconds: (Date.now() - t0) / 1000, matchesEcu: !!id && (!id.partNumber || id.partNumber === inImage.pn) && (!id.software || id.software === inImage.sw) };
    } catch (e) {
      this.trace("error", `Read failed: ${(e as Error).message}`);
      throw e;
    } finally {
      await this.disconnect();
    }
  }
  abort() { this.abortRead = true; }

  /**
   * Logs until stopLog(). `ecuText` is an ME7Logger .ecu file for the ECU's software; the
   * simulated ECU uses its own when none is given. CSV goes to `onChunk` and to a file in `dir`.
   */
  async startLog(o: { ecuText?: string; names?: string[]; sps?: number; dir: string }, onChunk: (text: string) => void, onEnd: (error?: string) => void) {
    if (!this.k) throw new Error("Not connected to an ECU.");
    if (!this.stopLogFlag) throw new Error("Already logging.");
    const text = o.ecuText || (this.simulated ? SIM_ECU : "");
    if (!text) throw new Error("Choose the .ecu file for this ECU's software first.");
    const def = parseEcu(text);
    const { use, missing } = pickVars(def.measurements, o.names);
    if (!use.length) throw new Error("None of the logged variables are in this .ecu file.");
    const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
    await mkdir(o.dir, { recursive: true });
    const file = path.join(o.dir, `@@CLI@@-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.csv`);
    const head = csvHead(use);
    await writeFile(file, head);
    onChunk(head);
    this.stopLogFlag = false;
    let pending = "", flushing = false;
    const flush = async () => {
      if (flushing || !pending) return;
      flushing = true;
      const chunk = pending; pending = "";
      await appendFile(file, chunk).catch(e => this.trace("error", `Couldn't write the log file: ${(e as Error).message}`));
      flushing = false;
    };
    const timer = setInterval(flush, 1000);
    this.trace("info", `Logging ${use.length} variables to ${file}`);
    this.run(k => runLogger(k, use, {
      sps: o.sps ?? 10,
      stopped: () => this.stopLogFlag,
      onRow: (t, vals) => { const row = csvRow(t, vals); pending += row; onChunk(row); },
    })).then(() => onEnd(), e => onEnd((e as Error).message)).finally(async () => {
      this.stopLogFlag = true;
      clearInterval(timer);
      await flush();
      this.trace("info", "Logging stopped.");
    });
    return { file, names: use.map(m => m.name), missing, software: def.id.SWNumber ?? "", partNumber: (def.id.PartNumber ?? "").trim() };
  }
  stopLog() { this.stopLogFlag = true; }

  // @@end@@
  identify() { return this.run(k => identify(k)); }
  readDtcs() { return this.run(async k => decodeDtcs(await k.readDtcs())); }
  clearDtcs() { return this.run(async k => { await k.clearDtcs(); return decodeDtcs(await k.readDtcs()); }); }
  readGroup(n: number) {
    // @@if me7@@
    return this.run(async k => ({ group: n, info: GROUPS[n] ?? null, values: decodeGroup(await k.readGroup(n)) }));
    // @@else@@
    return this.run(async k => ({ group: n, values: decodeGroup(await k.readGroup(n)) }));
    // @@end@@
  }
}
