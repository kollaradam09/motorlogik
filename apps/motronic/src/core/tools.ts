// The free tool the installer bundles (scripts/fetch-tools.mjs), run on a copy of the user's
// file in a temporary folder:
//   xdfkit (nyetlabs/xdfkit, LGPL-3.0): turns XDF, WinOLS KP/CSV, A2L and DAMOS into one JSON model.

import { execFile } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Where xdfkit is: next to the app when installed, in resources/tools when run from the repo. */
export function toolPath(): string | null {
  const env = process.env.XDFKIT;
  if (env === "none") return null;
  if (env && existsSync(env)) return env;
  const rel = ["xdfkit", "xdfkit.exe"];
  const bases = [
    (process as { resourcesPath?: string }).resourcesPath && path.join((process as { resourcesPath?: string }).resourcesPath!, "tools"),
    path.join(__dirname, "..", "..", "..", "tools"),          // installed: resources/app.asar/build/core
    path.join(__dirname, "..", "..", "resources", "tools"),    // repo: build/core
  ].filter(Boolean) as string[];
  for (const b of bases) { const p = path.join(b, ...rel); if (existsSync(p)) return p; }
  return null;
}

function run(exe: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { cwd, timeout: 120000, windowsHide: true, maxBuffer: 32 << 20 }, (err, stdout, stderr) => {
      const log = (String(stdout) + "\n" + String(stderr)).trim();
      if (err) reject(new Error(`${path.basename(exe)} failed${log ? ": " + log.slice(0, 500) : "."}`));
      else resolve(log);
    });
  });
}

async function inTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "motronicai-"));
  try { return await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

const DEF_EXT = /\.(xdf|kp|a2l|dam|csv|json|ya?ml)$/i;

/** A definition file (XDF, KP, A2L, DAMOS, WinOLS CSV) as xdfkit's JSON model. With the image,
 *  xdfkit reads axis sizes stored in the file and checks the definition against it. */
export async function convertDefinition(def: Uint8Array, name: string, image?: Uint8Array): Promise<unknown> {
  const exe = toolPath();
  if (!exe) throw new Error("xdfkit isn't installed with Motronic AI.");
  const ext = (name.match(DEF_EXT) || [""])[0].toLowerCase();
  if (!ext) throw new Error(`${name} isn't a definition Motronic AI can read: use an XDF, WinOLS KP or CSV, A2L or DAMOS file.`);
  return inTemp(async dir => {
    const inp = path.join(dir, "definition" + ext), out = path.join(dir, "model.json");
    await fs.writeFile(inp, def);
    const args = ["convert", "-f", "json", "--quiet", "--force"];
    if (image) { const bin = path.join(dir, "image.bin"); await fs.writeFile(bin, image); args.push("-i", bin); }
    try { await run(exe, [...args, inp, out], dir); }
    catch (e) { throw new Error(`Couldn't read ${name} as a definition. ${(e as Error).message}`); }
    const model = JSON.parse(await fs.readFile(out, "utf8")) as { objects?: unknown[] };
    if (!model.objects?.length) throw new Error(`${name} has no maps xdfkit could read.`);
    return model;
  });
}
