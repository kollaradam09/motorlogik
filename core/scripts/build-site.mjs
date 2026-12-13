// Builds the web site into .site/ for Firebase Hosting (firebase.json at the top of the repo):
//   site/   the pages written by hand: the Motorlogik page, /me7/ and the pictures.
// The tools are Windows apps only; the download buttons point at their GitHub releases.
// Deploy with: firebase deploy --only hosting:me7-ai
import { cpSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, ".site");
rmSync(out, { recursive: true, force: true });
cpSync(join(root, "site"), out, { recursive: true });
console.log(`Site ready in ${out}`);
