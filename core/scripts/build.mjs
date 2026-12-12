// Builds one ECU family's app from the shared core. Run it in the app's folder (apps/edc15,
// apps/motronic): its family.json gives the names and texts for every @@KEY@@ in the core, its
// ui/parts hold what the family does differently (ident.js, mapfind.js).
//   .gen/src, .gen/tsconfig.json   the core's TypeScript with the family's texts (tsc compiles it to build/)
//   .gen/test                      the core's tests, for this family
//   build/renderer/index.html      the desktop app's page, with fonts bundled for offline use
//   dist-web/index.html            the web page, with fonts from Google Fonts
//   build/core                     ident.js, defmodel.js and mapfind.js for the command line and MCP server
//   resources/bin, resources/installer, LICENSE   what the installer needs, with the family's names
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const core = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = process.cwd();
const famFile = join(app, "family.json");
if (!existsSync(famFile)) throw new Error(`Run this in an app folder with a family.json (not ${app})`);
const F = JSON.parse(readFileSync(famFile, "utf8"));

// @@KEY@@ becomes the family's text, which may hold keys of its own. A key the family lacks stops the build.
const fill = (s, where) => s.replace(/@@([A-Z0-9_]+)@@/g, (_, k) => {
  if (!(k in F)) throw new Error(`${where}: family.json has no ${k}`);
  return fill(F[k], `${where} (${k})`);
});
const files = dir => readdirSync(dir).flatMap(n => statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]);
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

// TypeScript: the command line keeps the family's name (build/cli/<cli>.js).
const gen = join(app, ".gen");
rmSync(gen, { recursive: true, force: true });
for (const f of files(join(core, "src"))) {
  const rel = relative(join(core, "src"), f).replace(/\\/g, "/").replace(/^cli\/app\.ts$/, `cli/${F.CLI}.ts`);
  put(join(gen, "src", rel), fill(readFileSync(f, "utf8"), `core/src/${rel}`));
}
const ts = JSON.parse(readFileSync(join(core, "tsconfig.json"), "utf8"));
put(join(gen, "tsconfig.json"), JSON.stringify({ ...ts, compilerOptions: { ...ts.compilerOptions, rootDir: "src", outDir: "../build" } }, null, 2));

// The core's tests, run from .gen/test: they reach the build one folder further up.
for (const f of files(join(core, "test")))
  put(join(gen, "test", relative(join(core, "test"), f)), fill(readFileSync(f, "utf8"), `core/test/${relative(join(core, "test"), f)}`).replaceAll('"../build/', '"../../build/'));

// The page. <!--#include x.html--> and /*#include x.js*/ pull in ui/parts/x: the app's own first, then the core's.
const part = n => [join(app, "ui/parts", n), join(core, "ui/parts", n)].find(existsSync)
  ?? (() => { throw new Error(`No ui/parts/${n} in the app or the core`); })();
const include = s => s.replace(/<!--#include ([\w.-]+)-->|\/\*#include ([\w.-]+)\*\//g, (_, a, b) =>
  include(readFileSync(part(a || b), "utf8").replace(/\s+$/, "")));
const tpl = fill(include(readFileSync(join(core, "ui/editor.tpl.html"), "utf8")), "ui/editor.tpl.html");
const defs = readFileSync(join(core, "ui/editor_defs.json"), "utf8").trim().replaceAll("<", "\\u003c");
if (!tpl.includes("/*DEFS*/null")) throw new Error("ui/editor.tpl.html has no /*DEFS*/null marker");
if (JSON.parse(defs).maps.length) throw new Error(`ui/editor_defs.json has maps: ${F.NAME} ships no built-in maps`);
const web = tpl.replace("/*DEFS*/null", () => defs);

// Syntax-check every inline script, so a broken page never ships.
for (const [, js] of web.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(js, { filename: "index.html" });

const fontLinks = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/g;
if ((web.match(fontLinks) || []).length !== 2) throw new Error("Expected two Google Fonts links in the template");
const page = web.replace(fontLinks, "").replace("</title>", '</title>\n<link rel="stylesheet" href="fonts/fonts.css">');
put(join(app, "dist-web/index.html"), web);
put(join(app, "build/renderer/index.html"), page);
if (!existsSync(join(core, "ui/fonts/fonts.css"))) throw new Error("Run `pnpm fonts` first: core/ui/fonts/fonts.css is missing");
cpSync(join(core, "ui/fonts"), join(app, "build/renderer/fonts"), { recursive: true });
cpSync(join(app, "resources/icon.png"), join(app, "build/renderer/icon.png"));

// The command line and MCP server identify files, read definitions and find maps with the page's own code.
put(join(app, "build/core/ident.js"), readFileSync(part("ident.js"), "utf8"));
put(join(app, "build/core/mapfind.js"), readFileSync(part("mapfind.js"), "utf8"));
put(join(app, "build/core/defmodel.js"), fill(readFileSync(part("defmodel.js"), "utf8"), "ui/parts/defmodel.js"));

// Installer pieces with the family's names, and the licence the installer shows.
put(join(app, "resources/bin", `${F.CLI}.cmd`), fill(readFileSync(join(core, "resources/bin/app.cmd"), "utf8"), "resources/bin/app.cmd"));
for (const f of files(join(core, "resources/installer")))
  put(join(app, "resources/installer", relative(join(core, "resources/installer"), f)), fill(readFileSync(f, "utf8"), relative(core, f)));
cpSync(join(core, "..", "LICENSE"), join(app, "LICENSE"));

console.log(`${F.NAME}: page ok (app ${page.length} bytes, web ${web.length} bytes), sources in .gen`);
