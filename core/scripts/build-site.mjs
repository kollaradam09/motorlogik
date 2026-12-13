// Builds the web site into .site/ for Firebase Hosting (firebase.json at the top of the repo):
//   site/            the pages written by hand: the Motorlogik page, /me7/ and the pictures
//   app/<tool>/      each app's web page, from apps/<app>/dist-web (run each app's build first)
// Deploy with: firebase deploy --only hosting:me7-ai
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, ".site");
const tools = { me7: "me7", edc15: "edc15", motronic: "m38", edc16: "edc16", med9: "med9" };

rmSync(out, { recursive: true, force: true });
cpSync(join(root, "site"), out, { recursive: true });
for (const [app, slug] of Object.entries(tools)) {
  const page = join(root, "apps", app, "dist-web/index.html");
  if (!existsSync(page)) throw new Error(`${page} is missing: build apps/${app} first`);
  mkdirSync(join(out, "app", slug), { recursive: true });
  cpSync(page, join(out, "app", slug, "index.html"));
  console.log(`app/${slug}/  ${statSync(page).size} bytes`);
}
console.log(`Site ready in ${out}`);
