// @@NAME@@ desktop app: preload.
// @@if me7@@
// Gives the page the same `claude.use("desktop")` API it gets when installed through
// the Claude desktop app, so one page runs in both places. Everything goes through IPC
// to main.ts; the page itself has no Node access.
// @@else@@
// Gives the page a small `claude.use("desktop")` API (the same shape Motorlogik ME7's page uses), so one
// page runs in the app and in a browser. Everything goes through IPC to main.ts; the page itself
// has no Node access and can't start programs.
// @@end@@
import { contextBridge, ipcRenderer } from "electron";

type Fn = (data: unknown) => void;
// @@if me7@@
const listeners = new Map<string, Record<string, Fn[]>>();
let seq = 0;

ipcRenderer.on("cp:event", (_e, m: { id: string; type: string; data: unknown }) => {
  const h = listeners.get(m.id);
  if (!h) return;
  for (const f of h[m.type] || []) f(m.data);
  if (m.type === "exit" || m.type === "error") listeners.delete(m.id);
});
// @@end@@

const desktop = {
  host: "@@ID@@-app",
  fs: {
    readFile: (p: string, enc?: string) => ipcRenderer.invoke("fs:readFile", p, enc),
    writeFile: (p: string, data: string | Uint8Array, enc?: string) => ipcRenderer.invoke("fs:writeFile", p, data, enc),
    mkdir: (p: string, opts?: { recursive?: boolean }) => ipcRenderer.invoke("fs:mkdir", p, opts),
    exists: (p: string) => ipcRenderer.invoke("fs:exists", p),
    realpath: (p: string) => ipcRenderer.invoke("fs:realpath", p),
    list: (p: string) => ipcRenderer.invoke("fs:list", p),
  },
  shell: {
    showItemInFolder: (p: string) => ipcRenderer.invoke("shell:showItemInFolder", p),
  },
  // @@if me7@@
  childProcess: {
    exec: (cmd: string, opts?: { timeout?: number; cwd?: string }) => ipcRenderer.invoke("cp:exec", cmd, opts),
    spawn: (cmd: string, args?: string[], opts?: { cwd?: string }) => {
      const id = `p${++seq}`;
      const h: Record<string, Fn[]> = { stdout: [], stderr: [], exit: [], error: [] };
      listeners.set(id, h);
      ipcRenderer.invoke("cp:spawn", id, cmd, args || [], opts || {}).catch((err: Error) => {
        for (const f of h.error) f({ message: err.message });
        listeners.delete(id);
      });
      const on = (key: string) => (ev: string, f: Fn) => { if (ev === "data") (h[key] ||= []).push(f); };
      return {
        stdout: { on: on("stdout") },
        stderr: { on: on("stderr") },
        on: (ev: string, f: Fn) => { (h[ev] ||= []).push(f); },
        kill: () => ipcRenderer.invoke("cp:kill", id),
      };
    },
  },
  // @@NAME@@ only: the ECU connection. Absent when the page runs inside Claude.
  // @@else@@
  // Desktop app only: the ECU connection (diagnosis over KWP2000). Absent in a browser.
  // @@end@@
  ecu: {
    ports: () => ipcRenderer.invoke("ecu:ports"),
    // @@if me7@@
    connect: (o: { kind: "sim" | "serial"; path?: string; flashPath?: string; flash?: Uint8Array }) => ipcRenderer.invoke("ecu:connect", o),
    readFlash: (o: { dir: string; baud?: number }) => ipcRenderer.invoke("ecu:readFlash", o),
    abort: () => ipcRenderer.invoke("ecu:abort"),
    startLog: (o: { ecuText?: string; names?: string[]; sps?: number; dir: string }) => ipcRenderer.invoke("ecu:startLog", o),
    stopLog: () => ipcRenderer.invoke("ecu:stopLog"),
    onLog: (f: Fn) => { ipcRenderer.on("ecu:log", (_e, m) => f(m)); },
    onLogEnd: (f: Fn) => { ipcRenderer.on("ecu:logEnd", (_e, m) => f(m)); },
    onProgress: (f: Fn) => { ipcRenderer.on("ecu:progress", (_e, m) => f(m)); },
    // @@else@@
    connect: (o: { kind: "sim" | "serial"; path?: string }) => ipcRenderer.invoke("ecu:connect", o),
    // @@end@@
    disconnect: () => ipcRenderer.invoke("ecu:disconnect"),
    identify: () => ipcRenderer.invoke("ecu:identify"),
    readDtcs: () => ipcRenderer.invoke("ecu:readDtcs"),
    clearDtcs: () => ipcRenderer.invoke("ecu:clearDtcs"),
    readGroup: (n: number) => ipcRenderer.invoke("ecu:readGroup", n),
    onTrace: (f: Fn) => { ipcRenderer.on("ecu:trace", (_e, m) => f(m)); },
    onState: (f: Fn) => { ipcRenderer.on("ecu:state", (_e, m) => f(m)); },
  },
  // @@if me7@@
  // @@NAME@@ only: Kado sign-in, so the user's own AI account answers questions about a map.
  // @@else@@
  // Desktop app only: Kado sign-in, so the user's own AI account answers questions about a map.
  // @@end@@
  // Tokens stay in the main process; the page only sees whether it's signed in.
  kado: {
    status: () => ipcRenderer.invoke("kado:status"),
    signIn: () => ipcRenderer.invoke("kado:signIn"),
    signOut: () => ipcRenderer.invoke("kado:signOut"),
    ask: (text: string) => ipcRenderer.invoke("kado:ask", text),
    manage: () => ipcRenderer.invoke("kado:manage"),
    onChange: (f: Fn) => { ipcRenderer.on("kado:changed", (_e, s) => f(s)); },
    onNotice: (f: Fn) => { ipcRenderer.on("kado:notice", (_e, n) => f(n)); },
  },
  // @@if me7@@
  // @@NAME@@ only: the bundled me7info and xdfkit, for software without built-in maps.
  me7: { info: (image: Uint8Array) => ipcRenderer.invoke("me7:info", image) },
  // @@else@@
  // Desktop app only: the bundled xdfkit, which reads the definitions maps come from.
  // @@end@@
  defs: { convert: (def: Uint8Array, name: string, image?: Uint8Array) => ipcRenderer.invoke("defs:convert", def, name, image) },
  app: {
    dock: { setIcon: (dataUrl: string) => ipcRenderer.invoke("app:setIcon", dataUrl) },
    info: () => ipcRenderer.invoke("app:info"),
    onLink: (f: (url: string) => void) => { ipcRenderer.on("app:link", (_e, url: string) => f(url)); },
  },
};

contextBridge.exposeInMainWorld("claude", {
  use: async (name: string) => (name === "desktop" ? desktop : null),
});
