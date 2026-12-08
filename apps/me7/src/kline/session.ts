// One connection to the ECU at a time: runs requests one after another, keeps the session
// alive with tester-present while idle, and reports traffic for the connection log.

import { readFile } from "node:fs/promises";
import { Kwp, TraceKind } from "./kwp.js";
import { SimEcu, SimTransport } from "./sim.js";
import { SerialTransport, listPorts } from "./serial.js";
import { decodeDtcs, decodeGroup, identify, GROUPS } from "./diag.js";

export interface ConnectOptions { kind: "sim" | "serial"; path?: string; flashPath?: string }
export type TraceEvent = { t: number; kind: TraceKind; text: string };

export class EcuSession {
  private k: Kwp | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private keepAlive: NodeJS.Timeout | null = null;
  private lastUse = 0;
  connectedTo = "";

  constructor(private onTrace: (e: TraceEvent) => void, private onState: (s: { connected: boolean; to: string; error?: string }) => void) {}

  private trace = (kind: TraceKind, text: string) => this.onTrace({ t: Date.now(), kind, text });

  /** Runs one job at a time on the line. */
  private run<T>(job: (k: Kwp) => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => {
      if (!this.k) throw new Error("Not connected to an ECU.");
      try { return await job(this.k); }
      finally { this.lastUse = Date.now(); }
    });
    this.chain = next.catch(() => {});
    return next;
  }

  ports() { return listPorts(); }

  async connect(o: ConnectOptions): Promise<{ to: string }> {
    await this.disconnect();
    let t;
    if (o.kind === "sim") {
      const flash = o.flashPath ? new Uint8Array(await readFile(o.flashPath)) : undefined;
      t = new SimTransport(new SimEcu({ flash }));
    } else {
      if (!o.path) throw new Error("Pick the cable's port first.");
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
      if (Date.now() - this.lastUse < 2000) return;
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

  identify() { return this.run(k => identify(k)); }
  readDtcs() { return this.run(async k => decodeDtcs(await k.readDtcs())); }
  clearDtcs() { return this.run(async k => { await k.clearDtcs(); return decodeDtcs(await k.readDtcs()); }); }
  readGroup(n: number) {
    return this.run(async k => ({ group: n, info: GROUPS[n] ?? null, values: decodeGroup(await k.readGroup(n)) }));
  }
}
