/* ---------- Log: live from the ECU through @@NAME@@'s own logger ---------- */
const LG_KEY = "me7ai-ecu";
let lgDef = (() => { try { return JSON.parse(localStorage.getItem(LG_KEY) || "null"); } catch (e) { return null; } })(); // {name, text, sw, pn}
let lgL = null, lgFirst = true;

function lgDefInfo(text) {
 const g = k => ((text.match(new RegExp("^\\s*" + k + "\\s*=\\s*\\{?([^}\\r\\n;]*)", "mi")) || [])[1] || "").trim();
 const n = (text.match(/^\s*[A-Za-z_][\w]*\s*,\s*\{[^}]*\}\s*,\s*0x[0-9a-f]+/gim) || []).length;
 return {sw: g("SWNumber"), pn: g("PartNumber"), count: n};
}
function lgMsg() {
 const sim = $("#lgPort").value === "sim";
 $("#lgEcuMsg").innerHTML = lgDef
  ? `Variables from <b>${esc(lgDef.name)}</b>: ${esc(lgDef.pn || "?")} · software ${esc(lgDef.sw || "?")}, ${lgDef.count} variables.${sim ? " The simulated ECU only fills its own variables, so with this file most values read 0; clear it to use the simulator's." : ""}`
  : sim ? "The simulated ECU uses its own variables, so no .ecu file is needed to try it." : "Choose the .ecu file for this ECU's software.";
 $("#lgEcuBtn").innerHTML = `<span class="ms" aria-hidden="true">description</span>${lgDef ? "Change .ecu file" : "Choose .ecu file"}`;
 $("#lgProc").hidden = !(tool("exe") && paths.cfg);
}
async function lgToggle() {
 const box = $("#lgSetup");
 if (!(DSK && DSK.ecu)) { if (tool("exe") && paths.cfg) { st.pos = -1; startProc(); } else snack("Live logging needs the @@NAME@@ desktop app."); return; }
 box.hidden = !box.hidden;
 if (!box.hidden) { await ecuSetup(); lgMsg(); }
}
$("#lgEcuBtn").addEventListener("click", () => $("#fEcu").click());
/* Makes the .ecu for the open tune with me7info (nyetlabs/me7-logger, shipped with the app). */
$("#lgMake").addEventListener("click", async () => {
 if (!(DSK && DSK.fs && DSK.childProcess)) { snack("Making .ecu files needs the @@NAME@@ desktop app.", "bad"); return; }
 if (!st.A.full) { snack("Open a full 1 MB read of this ECU in Tune first: the .ecu is made from its software.", "bad"); return; }
 if (!tool("me7info")) { snack("Set the path of me7info.exe first (Settings, the ⚙ at the top right). It comes with the open-source me7-logger tools.", "bad"); return; }
 const btn = $("#lgMake"); btn.disabled = true;
 try {
  const dir = "~/Documents/@@NAME@@/ecu";
  await DSK.fs.mkdir(dir, {recursive: true});
  const base = `${(st.A.pn || "ecu").trim()}-${st.A.sw || "sw"}`.replace(/[^\w.-]+/g, "_");
  await DSK.fs.writeFile(`${dir}/${base}.bin`, st.A.bytes);
  const bin = await DSK.fs.realpath(`${dir}/${base}.bin`), out = bin.replace(/\.bin$/, ".ecu");
  const r = await DSK.childProcess.exec(`"${tool("me7info")}" ecu -o "${out}" "${bin}"`, {timeout: 120000});
  if (r.code !== 0 || !(await DSK.fs.exists(out))) throw new Error(`me7info stopped with exit ${r.code}. ${(r.stderr || r.stdout || "").trim().slice(0, 300)}`);
  const text = await DSK.fs.readFile(out, "utf8"), info = lgDefInfo(text);
  if (!info.count) throw new Error("me7info wrote a file with no measurements.");
  lgDef = {name: out.split(/[\\/]/).pop(), text, ...info};
  try { localStorage.setItem(LG_KEY, JSON.stringify(lgDef)); } catch (err) { /* too big to keep */ }
  lgMsg();
  snack(`Made ${lgDef.name}: ${info.count} variables for software ${info.sw || st.A.sw}.`, "ok");
 } catch (e) {
  snack("Couldn't make the .ecu file: " + (e.message || e), "bad");
 } finally { btn.disabled = false; }
});
$("#fEcu").addEventListener("change", async e => {
 const f = e.target.files[0]; e.target.value = "";
 if (!f) return;
 const text = await f.text(), info = lgDefInfo(text);
 if (!info.count) { snack("That file has no measurements: it isn't an ME7Logger .ecu file.", "bad"); return; }
 lgDef = {name: f.name, text, ...info};
 try { localStorage.setItem(LG_KEY, JSON.stringify(lgDef)); } catch (err) { /* too big to keep: fine for this session */ }
 lgMsg();
});
$("#lgPort").addEventListener("change", () => { $("#ecuPort").value = $("#flPort").value = $("#lgPort").value; lgMsg(); });
$("#lgPort").addEventListener("focus", () => { if (!ecuSt.connected && DSK && DSK.ecu) refreshPorts(); });
$("#lgProc").addEventListener("click", () => { $("#lgSetup").hidden = true; st.pos = -1; startProc(); });
$("#lgStart").addEventListener("click", async () => {
 const v = $("#lgPort").value, sim = v === "sim";
 if (!sim && !lgDef) { snack("Choose the .ecu file for this ECU's software first.", "bad"); return; }
 if (!ecuSt.connected && !(await ecuConnect(v))) return;
 if (lgDef && !sim) {
  const id = await DSK.ecu.identify().catch(() => null);
  if (id && id.software && lgDef.sw && id.software !== lgDef.sw) {
   snack(`This .ecu file is for software ${lgDef.sw}, but the ECU runs ${id.software}. The addresses would be wrong; choose the file for ${id.software}.`, "bad");
   return;
  }
 }
 const L = newStream("ECU live");
 useStream(L, L.name);
 st.live.mode = "ecu"; st.pos = -1;
 lgL = L; lgFirst = true;
 dstat("Connecting to the ECU's memory…");
 try {
  const r = await DSK.ecu.startLog({ecuText: sim && !lgDef ? "" : lgDef.text, sps: Number($("#lgSps").value), dir: paths.logs || "~/Documents/@@NAME@@/Logs"});
  L.name = r.file.split(/[\\/]/).pop();
  L.file = r.file;
  $("#lgSetup").hidden = true;
  dstat(`Logging ${r.names.length} variables to ${r.file}.` + (r.missing.length > 8 ? "" : r.missing.length ? ` Not in this .ecu file: ${r.missing.join(", ")}.` : ""));
  snack("Logging started.", "ok");
 } catch (e) {
  lgL = null; st.live.mode = null;
  snack(ipcMsg(e), "bad");
 }
 refresh();
});
function lgFeed(text) {
 if (st.live.mode !== "ecu" || !lgL) return;
 if (!feed(lgL, text)) return;
 if (lgFirst) { lgFirst = false; liveMode(); refresh(); }
 liveDraw();
}
function lgEnded(err) {
 const L = lgL;
 lgL = null;
 if (st.live.mode === "ecu") stopLive();
 if (!L) return;
 if (err) snack(`Logging stopped: ${err.title}. ${err.detail} ${L.total} samples were saved.`, "bad");
 else snack(`Logging stopped. ${L.total} samples saved to ${L.name}.`, "ok");
}
