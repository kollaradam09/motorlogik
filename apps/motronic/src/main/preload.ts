// Motronic AI desktop app: preload.
// Gives the page a small `claude.use("desktop")` API (the same shape ME7 AI's page uses), so one
// page runs in the app and in a browser. Everything goes through IPC to main.ts; the page itself
// has no Node access and can't start programs.
import { contextBridge, ipcRenderer } from "electron";

type Fn = (data: unknown) => void;

const desktop = {
  host: "motronicai-app",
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
  // Desktop app only: the ECU connection (diagnosis over KWP2000). Absent in a browser.
  ecu: {
    ports: () => ipcRenderer.invoke("ecu:ports"),
    connect: (o: { kind: "sim" | "serial"; path?: string }) => ipcRenderer.invoke("ecu:connect", o),
    disconnect: () => ipcRenderer.invoke("ecu:disconnect"),
    identify: () => ipcRenderer.invoke("ecu:identify"),
    readDtcs: () => ipcRenderer.invoke("ecu:readDtcs"),
    clearDtcs: () => ipcRenderer.invoke("ecu:clearDtcs"),
    readGroup: (n: number) => ipcRenderer.invoke("ecu:readGroup", n),
    onTrace: (f: Fn) => { ipcRenderer.on("ecu:trace", (_e, m) => f(m)); },
    onState: (f: Fn) => { ipcRenderer.on("ecu:state", (_e, m) => f(m)); },
  },
  // Desktop app only: Kado sign-in, so the user's own AI account answers questions about a map.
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
  // Desktop app only: the bundled xdfkit, which reads the definitions maps come from.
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
