/* ---------- Log: live from the ECU through ME7 AI's own logger ---------- */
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
 $("#lgProc").hidden = !(paths.exe && paths.cfg);
}
async function lgToggle() {
 const box = $("#lgSetup");
 if (!(DSK && DSK.ecu)) { if (paths.exe && paths.cfg) { st.pos = -1; startProc(); } else snack("Live logging needs the ME7 AI desktop app."); return; }
 box.hidden = !box.hidden;
 if (!box.hidden) { await ecuSetup(); lgMsg(); }
}
$("#lgEcuBtn").addEventListener("click", () => $("#fEcu").click());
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
  const r = await DSK.ecu.startLog({ecuText: sim && !lgDef ? "" : lgDef.text, sps: Number($("#lgSps").value), dir: paths.logs || "~/Documents/ME7 AI/Logs"});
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
