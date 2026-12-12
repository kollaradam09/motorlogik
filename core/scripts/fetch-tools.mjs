// Puts the free command-line tools an app uses into its resources/tools (run it in the app's folder),
// so the installer ships them and they work with no setup. The app's family.json lists which ("tools").
// Pinned releases, checked against their SHA-256 before use. Zips are cached in .cache/tools at the top
// of the repo; the unpacked tools are not committed (see .gitignore).
//   xdfkit 0.1.7 (nyetlabs, LGPL-3.0): reads XDF, WinOLS KP and other map definitions.
//   ME7Sum 1.3.2 (nyetlabs, BSD): me7sum.exe fixes ME7 checksums, ME7Check.exe checks them.
//   me7-logger 0.1.3 (nyetlabs, GPL-3.0-or-later): me7info.exe makes .ecu files, me7logger.exe logs.
//   xdfkit 0.1.7 (nyetlabs, LGPL-3.0): xdfkit.exe reads XDF, WinOLS KP and CSV, A2L and DAMOS definitions.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, cpSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const cache = join(repo, ".cache", "tools");
const out = join(process.cwd(), "resources", "tools");
const fam = JSON.parse(readFileSync(join(process.cwd(), "family.json"), "utf8"));
const ALL = [
  {
    dir: "me7sum", version: "1.3.2", licence: "BSD (stated in README.md)",
    source: "https://github.com/nyetlabs/ME7Sum/tree/v1.3.2",
    url: "https://github.com/nyetlabs/ME7Sum/releases/download/v1.3.2/me7sum-v1.3.2-win.zip",
    sha256: "2681b71b26c9986a7edab93652741cd835638d1cc9ea36f8f492ec1642e24ff8",
    keep: ["me7sum.exe", "ME7Check.exe", "README.md", "INSTALL.md"],
  },
  {
    dir: "me7-logger", version: "0.1.3", licence: "GPL-3.0-or-later (LICENSE)",
    source: "https://github.com/nyetlabs/me7-logger/tree/v0.1.3",
    url: "https://github.com/nyetlabs/me7-logger/releases/download/v0.1.3/me7-logger-0.1.3-windows-amd64.zip",
    sha256: "df32a76f20b3ed9dfb04f9af79869925f4d5629c5e29fe6c45928be3bd91a5ff",
    strip: "me7-logger-0.1.3-windows-amd64",
  },
  {
    dir: "xdfkit", version: "0.1.7", licence: "LGPL-3.0 (COPYING, COPYING.LESSER)",
    source: "https://github.com/nyetlabs/xdfkit/tree/v0.1.7",
    url: "https://github.com/nyetlabs/xdfkit/releases/download/v0.1.7/xdfkit-0.1.7-windows-amd64.zip",
    sha256: "1f69feb98efbe35d6cfa296763230c47c272f140e2cff2ac72d90326b2decafe",
    strip: "xdfkit-0.1.7-windows-amd64",
  },
];
const TOOLS = (fam.tools ?? []).map(d => ALL.find(t => t.dir === d) ?? (() => { throw new Error(`family.json: no pinned tool ${d}`); })());
// Windows' own tar reads zip files; Git Bash's GNU tar doesn't.
const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "bsdtar";

mkdirSync(cache, { recursive: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
let notice = `# Tools shipped with ${fam.NAME}\n\nThese free programs are separate works, bundled unchanged from their official releases.\n\n`;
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
