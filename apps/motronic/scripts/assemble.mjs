// Builds the Motronic AI page from ui/editor.tpl.html and ui/editor_defs.json (empty: no built-in maps).
//   build/renderer/index.html  the desktop app's page, with fonts bundled for offline use
//   dist-web/index.html        the web page, with fonts from Google Fonts
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// <!--#include x.html--> and /*#include x.js*/ pull in ui/parts/x; parts can include parts.
const include = s => s.replace(/<!--#include ([\w.-]+)-->|\/\*#include ([\w.-]+)\*\//g, (_, a, b) =>
  include(readFileSync(join(root, "ui/parts", a || b), "utf8").replace(/\s+$/, "")));
const tpl = include(readFileSync(join(root, "ui/editor.tpl.html"), "utf8"));
const defs = readFileSync(join(root, "ui/editor_defs.json"), "utf8").trim().replaceAll("<", "\\u003c");
if (!tpl.includes("/*DEFS*/null")) throw new Error("ui/editor.tpl.html has no /*DEFS*/null marker");
if (JSON.parse(defs).maps.length) throw new Error("ui/editor_defs.json has maps: Motronic AI ships no built-in maps");
const web = tpl.replace("/*DEFS*/null", () => defs);

// Syntax-check every inline script, so a broken page never ships.
for (const [, js] of web.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(js, { filename: "index.html" });

const fontLinks = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/g;
if ((web.match(fontLinks) || []).length !== 2) throw new Error("Expected two Google Fonts links in the template");
const app = web.replace(fontLinks, "").replace("</title>", '</title>\n<link rel="stylesheet" href="fonts/fonts.css">');

mkdirSync(join(root, "dist-web"), { recursive: true });
writeFileSync(join(root, "dist-web/index.html"), web);

mkdirSync(join(root, "build/renderer"), { recursive: true });
writeFileSync(join(root, "build/renderer/index.html"), app);
if (!existsSync(join(root, "ui/fonts/fonts.css"))) throw new Error("Run `pnpm fonts` first: ui/fonts/fonts.css is missing");
cpSync(join(root, "ui/fonts"), join(root, "build/renderer/fonts"), { recursive: true });
cpSync(join(root, "resources/icon.png"), join(root, "build/renderer/icon.png"));

// The command line and MCP server identify files and read definitions with the page's own code.
mkdirSync(join(root, "build/core"), { recursive: true });
cpSync(join(root, "ui/parts/ident.js"), join(root, "build/core/ident.js"));
cpSync(join(root, "ui/parts/defmodel.js"), join(root, "build/core/defmodel.js"));
cpSync(join(root, "ui/parts/mapfind.js"), join(root, "build/core/mapfind.js"));

console.log(`page ok: app ${app.length} bytes, web ${web.length} bytes`);
