/* ---------- Diagnose: ECU connection, identification, fault codes, measuring values ---------- */
// @@if !me7@@
// KWP2000 only, and not yet tested on @@ECUS@@ (the page says so). No group labels: fields are numbered.
// @@end@@
const ecuSt = {ready: false, connected: false, busy: false, live: null, trace: []};
// @@if me7@@
const GROUP_LIST = [[1, "Idle and warm-up"], [2, "Load and injection"], [3, "Air and timing"], [20, "Knock retard"], [31, "Lambda"], [32, "Fuel trims"], [60, "Throttle adaptation"], [91, "Camshaft adjustment"], [115, "Boost"]];
$("#mvGroup").innerHTML = GROUP_LIST.map(([n, t]) => `<option value="${n}">${String(n).padStart(3, "0")} · ${t}</option>`).join("");
// @@end@@

// @@if me7@@
/** Sets up the shared ECU connection once; Diagnose and Flash both call it. False without the desktop app. */
// @@else@@
/** Sets up the ECU connection once. False without the desktop app. */
// @@end@@
async function ecuSetup() {
 const E = DSK && DSK.ecu;
 if (!E) {
  // @@if me7@@
  for (const id of ["#ecuPort", "#flPort", "#lgPort"]) $(id).innerHTML = `<option>Needs the @@NAME@@ desktop app</option>`;
  $("#ecuGo").disabled = true; $("#flRead").disabled = true;
  // @@else@@
  $("#ecuPort").innerHTML = `<option>Needs the @@NAME@@ desktop app</option>`;
  $("#ecuGo").disabled = true;
  // @@end@@
  return false;
 }
 if (!ecuSt.ready) {
  ecuSt.ready = true;
  E.onTrace(e => {
   const tm = new Date(e.t).toLocaleTimeString([], {hour12: false}) + "." + String(e.t % 1000).padStart(3, "0");
   ecuSt.trace.push(`${tm}  ${{tx: "→", rx: "←", info: "·", error: "!"}[e.kind]} ${e.text}`);
   if (ecuSt.trace.length > 300) ecuSt.trace.splice(0, ecuSt.trace.length - 300);
   const pre = $("#ecuTrace");
   if (pre.closest("details").open) { pre.textContent = ecuSt.trace.join("\n"); pre.scrollTop = pre.scrollHeight; }
  });
  E.onState(s => { if (!s.connected) { ecuSt.connected = false; stopMvLive(); ecuUi(s.error ? "Connection lost: " + s.error : "Not connected"); } });
  // @@if me7@@
  E.onProgress(p => flashProgress(p));
  E.onLog(t => lgFeed(t));
  E.onLogEnd(x => lgEnded(x));
  // @@end@@
  $("#ecuTrace").closest("details").addEventListener("toggle", e => { if (e.target.open) $("#ecuTrace").textContent = ecuSt.trace.join("\n"); });
 }
 await refreshPorts();
 return true;
}
async function diagInit() { await ecuSetup(); }
async function refreshPorts() {
 let ports = [];
 try { ports = await DSK.ecu.ports(); } catch (e) { /* no serial driver: the simulator still works */ }
 const ftdi = ports.find(p => p.ftdi);
 // @@if me7@@
 for (const id of ["#ecuPort", "#flPort", "#lgPort"]) {
  const sel = $(id), keep = sel.value;
  sel.innerHTML = ports.map(p => `<option value="serial:${esc(p.path)}">${esc(p.label)}</option>`).join("")
   + `<option value="sim">Simulated ECU (no car needed)</option>`;
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : ftdi ? "serial:" + ftdi.path : "sim";
 }
 // @@else@@
 const sel = $("#ecuPort"), keep = sel.value;
 sel.innerHTML = ports.map(p => `<option value="serial:${esc(p.path)}">${esc(p.label)}</option>`).join("")
  + `<option value="sim">Simulated ECU (no car needed)</option>`;
 sel.value = [...sel.options].some(o => o.value === keep) ? keep : ftdi ? "serial:" + ftdi.path : "sim";
 // @@end@@
 $("#ecuHint").textContent = ports.length ? "Switch the ignition on (engine off is fine), then connect." : "No cable found. Plug the KKL cable in and come back to this tab; the simulated ECU works without one.";
}
function ecuUi(state) {
 const c = ecuSt.connected, b = ecuSt.busy;
 $("#ecuState").textContent = state;
 $("#ecuState").classList.toggle("on", c);
 $("#ecuGo").hidden = c; $("#ecuStop").hidden = !c;
 // @@if me7@@
 $("#ecuGo").disabled = b; for (const id of ["#ecuPort", "#flPort", "#lgPort"]) $(id).disabled = c || b;
 // @@else@@
 $("#ecuGo").disabled = b; $("#ecuPort").disabled = c || b;
 // @@end@@
 for (const id of ["#dtcRead", "#dtcClear", "#mvRead", "#mvLive"]) $(id).disabled = !c || (b && id !== "#mvLive");
}
async function ecuDo(label, fn) {
 ecuSt.busy = true; ecuUi(label);
 try { return await fn(); }
 catch (e) { snack(ipcMsg(e), "bad"); return null; }
 finally { ecuSt.busy = false; if (ecuSt.connected) ecuUi("Connected to " + ecuSt.to); }
}
/** The explained error from the app ({code, title, detail}), or a plain one. */
function ecuErr(e) {
 const m = String((e && e.message) || e), i = m.indexOf("@@ENV@@|");
 // @@if me7@@
 if (i >= 0) try { return JSON.parse(m.slice(i + 6)); } catch (err) { /* fall through */ }
 // @@else@@
 if (i >= 0) try { return JSON.parse(m.slice(i + "@@ENV@@|".length)); } catch (err) { /* fall through */ }
 // @@end@@
 return {code: "other", title: "Something went wrong", detail: m.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")};
}
const ipcMsg = e => { const x = ecuErr(e); return `${x.title}. ${x.detail}`; };

// @@if me7@@
/** Connects through `v` (a port value from the pickers). The simulated ECU holds the tune open in Tune when it's a full image. */
// @@else@@
/** Connects through `v` (a port value from the picker). */
// @@end@@
async function ecuConnect(v) {
 // @@if me7@@
 const o = v === "sim" ? {kind: "sim", flash: st.A.full ? st.A.bytes : undefined} : {kind: "serial", path: v.slice(7)};
 // @@else@@
 const o = v === "sim" ? {kind: "sim"} : {kind: "serial", path: v.slice(7)};
 // @@end@@
 ecuSt.busy = true; ecuUi("Waking the ECU…");
 try {
  const r = await DSK.ecu.connect(o);
  ecuSt.connected = true; ecuSt.to = v === "sim" ? "the simulated ECU" : r.to;
  ecuSt.busy = false; ecuUi("Connected to " + ecuSt.to);
  return true;
 } catch (e) { ecuSt.busy = false; const x = ecuErr(e); ecuUi(x.title); snack(`${x.title}. ${x.detail}`, "bad"); return false; }
}
$("#ecuGo").addEventListener("click", async () => {
 // @@if me7@@
 $("#flPort").value = $("#ecuPort").value;
 // @@end@@
 if (await ecuConnect($("#ecuPort").value)) { await readId(); await readDtcs(); }
});
$("#ecuStop").addEventListener("click", async () => {
 stopMvLive();
 await DSK.ecu.disconnect().catch(() => {});
 ecuSt.connected = false; ecuUi("Not connected");
});
$("#ecuPort").addEventListener("focus", () => { if (!ecuSt.connected && DSK && DSK.ecu) refreshPorts(); });

async function readId() {
 const id = await ecuDo("Reading identification…", () => DSK.ecu.identify());
 if (!id) return;
 // @@if me7@@
 const sw = id.software, known = SWS.includes(sw);
 // @@else@@
 const sw = id.software, def = sw ? savedDefs(sw) : null;
 // @@end@@
 $("#ecuId").innerHTML = `<div class="hwrow"><span>Part number</span><b>${esc(id.partNumber || "not reported")}</b></div>
  <div class="hwrow"><span>Software</span><b>${esc(sw || "not reported")}</b></div>
  <div class="hwrow"><span>Engine</span><b>${esc(id.component || "not reported")}</b></div>
  // @@if me7@@
  ${sw ? `<p class="muted">${known ? "@@NAME@@ has map definitions for this software." : "@@NAME@@ has no map definitions for this software yet: reading and logging work, editing its maps doesn't."}</p>` : ""}`;
  // @@else@@
  ${sw ? `<p class="muted">${def ? `You imported a definition for this software (${esc(def.from || "")}).` : "No definition imported for this software yet. Tune shows the maps found in the file, with raw values; a definition imported there names and scales them."}</p>` : ""}`;
  // @@end@@
}
async function readDtcs(list) {
 const d = list || await ecuDo("Reading fault codes…", () => DSK.ecu.readDtcs());
 if (!d) return;
 $("#dtcList").innerHTML = !d.length ? `<p class="okmsg"><span class="ms" aria-hidden="true">check_circle</span>No fault codes stored.</p>`
  : `<ul class="dtcs">${d.map(x => `<li><b>${esc(x.code)}</b><span class="vag">${x.vag || ""}</span><span>${esc(x.text)}</span><small>status ${x.status.toString(16).toUpperCase().padStart(2, "0")}</small></li>`).join("")}</ul>`;
}
$("#dtcRead").addEventListener("click", () => readDtcs());
$("#dtcClear").addEventListener("click", async () => {
 if (!confirm("Clear all stored fault codes? The ECU also forgets its readiness results, so emissions self-tests have to run again.")) return;
 const d = await ecuDo("Clearing fault codes…", () => DSK.ecu.clearDtcs());
 if (d) { readDtcs(d); snack(d.length ? `${d.length} code${d.length > 1 ? "s" : ""} came straight back: the fault is still there.` : "Fault codes cleared."); }
});

// @@if me7@@
function mvGroupNo() { const n = parseInt($("#mvNum").value, 10); return n >= 1 && n <= 255 ? n : Number($("#mvGroup").value); }
// @@else@@
function mvGroupNo() { const n = parseInt($("#mvNum").value, 10); return n >= 1 && n <= 255 ? n : 1; }
// @@end@@
function mvRender(r) {
 // @@if me7@@
 const f = r.info ? r.info.fields : [];
 $("#mvOut").innerHTML = `<p class="muted">Group ${String(r.group).padStart(3, "0")}${r.info ? " · " + esc(r.info.name) : ""}</p><div class="mvgrid">${r.values.map((v, i) => `<div class="mv${v.known ? "" : " unk"}"><span>${esc(f[i] || "Field " + (i + 1))}</span><b>${typeof v.value === "number" ? (Number.isInteger(v.value) ? v.value : fx(v.value, Math.abs(v.value) >= 100 ? 0 : 2)) : esc(v.value)} <small>${esc(v.unit)}</small></b>${v.known ? "" : `<small>formula ${v.type.toString(16)} not decoded</small>`}</div>`).join("")}</div>`;
 // @@else@@
 $("#mvOut").innerHTML = `<p class="muted">Group ${String(r.group).padStart(3, "0")}</p><div class="mvgrid">${r.values.map((v, i) => `<div class="mv${v.known ? "" : " unk"}"><span>Field ${i + 1}</span><b>${typeof v.value === "number" ? (Number.isInteger(v.value) ? v.value : fx(v.value, Math.abs(v.value) >= 100 ? 0 : 2)) : esc(v.value)} <small>${esc(v.unit)}</small></b>${v.known ? "" : `<small>formula ${v.type.toString(16)} not decoded</small>`}</div>`).join("")}</div>`;
 // @@end@@
}
async function mvOnce() {
 const r = await ecuDo("Reading values…", () => DSK.ecu.readGroup(mvGroupNo()));
 if (r) mvRender(r);
 return !!r;
}
function stopMvLive() {
 if (!ecuSt.live) return;
 ecuSt.live = null;
 $("#mvLive").innerHTML = `<span class="ms" aria-hidden="true">play_arrow</span>Live`;
}
$("#mvRead").addEventListener("click", mvOnce);
$("#mvLive").addEventListener("click", async () => {
 if (ecuSt.live) { stopMvLive(); return; }
 const token = ecuSt.live = {};
 $("#mvLive").innerHTML = `<span class="ms" aria-hidden="true">stop</span>Stop`;
 while (ecuSt.live === token && ecuSt.connected) {
  try { mvRender(await DSK.ecu.readGroup(mvGroupNo())); }
  catch (e) { snack(ipcMsg(e)); stopMvLive(); break; }
 }
});
// @@if me7@@
$("#mvGroup").addEventListener("change", () => { $("#mvNum").value = ""; if (ecuSt.connected && !ecuSt.live) mvOnce(); });
// @@else@@
$("#mvNum").addEventListener("keydown", e => { if (e.key === "Enter" && ecuSt.connected && !ecuSt.live) mvOnce(); });
// @@end@@
