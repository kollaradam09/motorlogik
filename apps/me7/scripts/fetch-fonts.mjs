// Downloads the page's Google Fonts (OFL / Apache 2.0) into ui/fonts so the
// desktop app works in a garage with no internet. Run once; the result is committed.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "../ui/fonts");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const SHEETS = [
  "https://fonts.googleapis.com/css2?family=Titillium+Web:ital,wght@0,400;0,600;0,700;0,900;1,700;1,900&family=Roboto+Flex:opsz,wght@8..144,400..800&display=swap",
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,500,0..1,0&display=block",
];
const KEEP = new Set(["latin", "latin-ext", "fallback", ""]);

mkdirSync(out, { recursive: true });
let css = "/* Bundled from Google Fonts: Titillium Web (OFL), Roboto Flex (OFL), Material Symbols Rounded (Apache 2.0). */\n";
let n = 0;
for (const url of SHEETS) {
  const src = await (await fetch(url, { headers: { "User-Agent": UA } })).text();
  // Each @font-face is preceded by a /* subset */ comment; keep Latin only.
  for (const m of src.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?(@font-face\s*{[^}]*})/g)) {
    if (!KEEP.has(m[1] || "")) continue;
    let face = m[2];
    const file = face.match(/url\((https:[^)]+)\)/)[1];
    const fam = face.match(/font-family:\s*'([^']+)'/)[1].replace(/\W+/g, "");
    const style = face.match(/font-style:\s*(\w+)/)[1];
    const name = `${fam}-${style}-${m[1] || "all"}-${n++}.woff2`;
    const buf = Buffer.from(await (await fetch(file)).arrayBuffer());
    writeFileSync(join(out, name), buf);
    face = face.replace(file, name);
    css += `/* ${m[1] || "all"} */\n${face}\n`;
    console.log(name, buf.length);
  }
}
writeFileSync(join(out, "fonts.css"), css);
console.log("fonts.css written,", n, "faces");
