// Puts the free command-line tool the apps use into the app's resources/tools (run it in the app's
// folder), so the installer ships it and it works with no setup. A pinned release, checked against
// its SHA-256 before use. Zips are cached in .cache/tools at the top of the repo; the unpacked tool is
// not committed (see .gitignore).
//   xdfkit 0.1.7 (nyetlabs, LGPL-3.0): xdfkit.exe reads XDF, WinOLS KP and CSV, A2L and DAMOS definitions.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, cpSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const cache = join(repo, ".cache", "tools");
const out = join(process.cwd(), "resources", "tools");
const NAME = JSON.parse(readFileSync(join(process.cwd(), "family.json"), "utf8")).NAME;
const TOOLS = [
  {
    dir: "xdfkit", version: "0.1.7", licence: "LGPL-3.0 (COPYING, COPYING.LESSER)",
    source: "https://github.com/nyetlabs/xdfkit/tree/v0.1.7",
    url: "https://github.com/nyetlabs/xdfkit/releases/download/v0.1.7/xdfkit-0.1.7-windows-amd64.zip",
    sha256: "1f69feb98efbe35d6cfa296763230c47c272f140e2cff2ac72d90326b2decafe",
    strip: "xdfkit-0.1.7-windows-amd64",
  },
];
// Windows' own tar reads zip files; Git Bash's GNU tar doesn't.
const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "bsdtar";

mkdirSync(cache, { recursive: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
let notice = `# Tools shipped with ${NAME}\n\nThese free programs are separate works, bundled unchanged from their official releases.\n\n`;
for (const t of TOOLS) {
  const zip = join(cache, t.url.split("/").pop());
  if (!existsSync(zip)) {
    const r = await fetch(t.url);
    if (!r.ok) throw new Error(`${t.url}: HTTP ${r.status}`);
    writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  }
  const sum = createHash("sha256").update(readFileSync(zip)).digest("hex");
  if (sum !== t.sha256) { rmSync(zip); throw new Error(`${zip}: SHA-256 ${sum}, expected ${t.sha256}. Deleted it; not using it.`); }
  const tmp = join(cache, `x-${t.dir}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp);
  execFileSync(tar, ["-xf", zip, "-C", tmp]);
  const from = t.strip ? join(tmp, t.strip) : tmp;
  const dest = join(out, t.dir);
  mkdirSync(dest, { recursive: true });
  for (const name of t.keep ?? readdirSync(from)) cpSync(join(from, name), join(dest, name), { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  notice += `## ${t.dir} ${t.version}\n\n- Licence: ${t.licence}\n- Source code: ${t.source}\n- Release: ${t.url}\n- SHA-256: ${t.sha256}\n\n`;
  console.log(`${t.dir} ${t.version}: ok`);
}
writeFileSync(join(out, "NOTICE.md"), notice);
