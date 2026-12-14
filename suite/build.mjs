// Builds Motorlogik Setup, the one installer for the whole suite (see setup.nsi).
// Each tool's download URL and SHA-256 come from its published GitHub release (gh must be logged in),
// so Setup only installs exactly the files that are on GitHub. Run: node suite/build.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(here, "tools.json"), "utf8"));
const nsisRoot = join(process.env.LOCALAPPDATA, "electron-builder/Cache/nsis");
const makensis = join(nsisRoot, "nsis-3.0.4.1/makensis.exe");
const plugins = join(nsisRoot, "nsis-resources-3.4.1/plugins/x86-unicode");
for (const p of [makensis, join(plugins, "INetC.dll")])
  if (!existsSync(p)) throw new Error(`${p} is missing: build one of the apps with electron-builder first`);
const outDir = "D:/tk-build/motorlogik-suite";
const outFile = join(outDir, `Motorlogik-Setup-${cfg.version}.exe`);
mkdirSync(outDir, { recursive: true });

const q = (s) => s.replace(/\$/g, "$$$$").replace(/"/g, "$\\\"");
function dirKB(d) {
  if (!existsSync(d)) return 0;
  let n = 0;
  for (const e of readdirSync(d, { withFileTypes: true }))
    n += e.isDirectory() ? dirKB(join(d, e.name)) * 1024 : statSync(join(d, e.name)).size;
  return Math.round(n / 1024);
}

const sections = [], descs = [], ids = [];
for (const t of cfg.tools) {
  const rel = JSON.parse(execFileSync("gh", ["api", `repos/${cfg.repo}/releases/tags/${t.tag}`], { encoding: "utf8" }));
  const a = rel.assets.find((x) => x.name === t.file);
  if (!a) throw new Error(`${t.file} is not in release ${t.tag}`);
  const sha = (a.digest || "").replace(/^sha256:/, "");
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error(`no SHA-256 from GitHub for ${t.file}`);
  const kb = dirKB(join("D:/tk-build", t.build, "win-unpacked"));
  ids.push(`Sec${t.id}`);
  sections.push(`Section /o "${q(t.name)}" Sec${t.id}
  ${kb ? `AddSize ${kb}` : ""}
  !insertmacro GetTool "${q(t.name)}" "${a.browser_download_url}" "${t.file}" "${sha}"
SectionEnd`);
  descs.push(`!insertmacro MUI_DESCRIPTION_TEXT \${Sec${t.id}} "${q(t.about)}"`);
  console.log(`${t.name.padEnd(18)} ${t.tag.padEnd(13)} ${(a.size / 1e6).toFixed(0)} MB  ${sha}`);
}

const gen = join(here, ".gen");
mkdirSync(gen, { recursive: true });
writeFileSync(join(gen, "build.nsh"), `!define SUITE_VERSION "${cfg.version}"
!define OUT_FILE "${outFile.replace(/\//g, "\\")}"
!define SITE_URL "https://motorlogik.pedrobranco.pt"
!addplugindir /x86-unicode "${plugins.replace(/\//g, "\\")}"
`);
writeFileSync(join(gen, "tools.nsh"), sections.join("\n\n") + `

Function CheckPicked
${ids.map((id) => `  \${If} \${SectionIsSelected} \${${id}}\n    Return\n  \${EndIf}`).join("\n")}
  MessageBox MB_ICONEXCLAMATION|MB_OK "Tick at least one tool to install."
  Abort
FunctionEnd
`);
writeFileSync(join(gen, "descriptions.nsh"), descs.join("\n") + "\n");
execFileSync(makensis, ["-V2", "-INPUTCHARSET", "UTF8", join(here, "setup.nsi")], { stdio: "inherit", cwd: here });
console.log(`${outFile}  ${(statSync(outFile).size / 1024).toFixed(0)} KB`);
