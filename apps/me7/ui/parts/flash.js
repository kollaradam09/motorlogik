/* ---------- Flash: file to write, checksum check, reads ---------- */
// st.F = {name, bytes, sw, pn, known, sum: "unknown" | "ok" | "fixed" | "failed", src}
st.F = null;
const READS_DEFAULT = "~/Documents/@@NAME@@/Reads";
/** Part number and software of any 1 MB ME7.5 image; unlike readImage it accepts unknown software. */
function identify(u, name) {
 if (u.length !== SIZE) throw new Error(`${name} is ${u.length.toLocaleString()} bytes; an ME7.5 flash image is exactly 1,048,576.`);
 let sw = ""; for (let i = SW_AT; i < SW_AT + 10; i++) sw += u[i] > 32 && u[i] < 127 ? String.fromCharCode(u[i]) : "";
 let pn = ""; for (let i = PN_AT; i < PN_AT + 14 && u[i] > 32 && u[i] < 127; i++) pn += String.fromCharCode(u[i]);
 return {sw: sw || "unknown", pn: pn || "unknown", known: SWS.includes(sw)};
}
function setFlashFile(bytes, name, src) {
 const id = identify(bytes, name);
 st.F = {name, bytes: new Uint8Array(bytes), ...id, sum: "unknown", src};
 renderFlash();
}
function renderFlash() {
 const F = st.F, desk = !!(DSK && DSK.fs && DSK.childProcess);
 $("#flFile").innerHTML = !F ? `<p class="muted">No file yet. Open a .bin, or take the tune you're editing in Tune.</p>`
  : `<div class="hwrow"><span>File</span><b>${esc(F.name)}</b></div>
   <div class="hwrow"><span>Part number</span><b>${esc(F.pn)}</b></div>
   <div class="hwrow"><span>Software</span><b>${esc(F.sw)}${F.known ? "" : " · not one @@NAME@@ knows"}</b></div>
   <div class="hwrow ${F.sum === "ok" || F.sum === "fixed" ? "" : "big"}"><span>Checksums</span><b>${{unknown: "Not checked", ok: "Correct", fixed: "Fixed by ME7Sum", failed: "ME7Sum couldn't fix them"}[F.sum]}</b></div>`;
 $("#flActs").innerHTML = !F ? "" : (desk ? `<button class="btn fill" id="flCheck"><span class="ms" aria-hidden="true">fact_check</span>Check checksums</button><button class="btn tonal" id="flSave"><span class="ms" aria-hidden="true">save</span>Save file</button>` : "");
 if (!desk) $("#flMsg").textContent = "Checking checksums runs ME7Sum on this computer, so it needs the @@NAME@@ desktop app.";
 else if (F && !tool("sum")) $("#flMsg").textContent = "Set the path to me7sum.exe under Settings (⚙ at the top right) to check checksums here.";
 renderReads();
}
async function flashCheck() {
 const F = st.F;
 if (!F || !DSK) return;
 if (!tool("sum")) { snack("Set the path to me7sum.exe first (Settings, the ⚙ at the top right)."); return; }
 $("#flMsg").textContent = "Running ME7Sum…";
 try {
  const dir = (paths.out || "~/Documents/@@NAME@@").replace(/[\\/]+$/, "") + "/checks";
  await DSK.fs.mkdir(dir, {recursive: true});
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const inP = await (async () => { const p = `${dir}/${stamp}-in.bin`; await DSK.fs.writeFile(p, F.bytes); return DSK.fs.realpath(p); })();
  const outP = inP.replace(/-in\.bin$/, "-out.bin");
  const r = await DSK.childProcess.exec(`"${tool("sum")}" "${inP}" "${outP}"`, {timeout: 60000});
  const report = (r.stdout + "\n" + r.stderr).trim();
  if (sumClean(r)) { F.sum = "ok"; renderFlash(); $("#flMsg").textContent = "The checksums are already correct."; showText("Checksums are correct. ME7Sum's report:", report); return; }
  if (r.code !== 0 || !(await DSK.fs.exists(outP))) { F.sum = "failed"; renderFlash(); showText(`ME7Sum didn't finish (exit ${r.code}). Don't write this file.`, report); return; }
  const out = new Uint8Array(await DSK.fs.readFile(outP));
  let n = 0; for (let i = 0; i < out.length; i++) if (out[i] !== F.bytes[i]) n++;
  if (n) { F.bytes = out; F.sum = "fixed"; } else F.sum = "ok";
  renderFlash();
  $("#flMsg").textContent = n ? `ME7Sum corrected ${n} bytes of checksums. The fixed file is what will be written; save it to keep it.` : "The checksums are already correct.";
  showText(n ? "ME7Sum fixed the checksums. Read its report." : "Checksums are correct. ME7Sum's report:", report);
 } catch (e) { $("#flMsg").textContent = "Couldn't run ME7Sum: " + e.message; }
}
async function flashSave() {
 const F = st.F;
 if (!F || !DSK) return;
 try {
  const dir = (paths.out || "~/Documents/@@NAME@@").replace(/[\\/]+$/, "");
  await DSK.fs.mkdir(dir, {recursive: true});
  const p = `${dir}/${F.name.replace(/\.(bin|ori)$/i, "")}${F.sum === "fixed" ? "-fixed" : ""}.bin`;
  await DSK.fs.writeFile(p, F.bytes);
  snack(`Saved ${p}`);
  DSK.shell.showItemInFolder(p).catch(() => {});
 } catch (e) { snack("Couldn't save: " + e.message); }
}
async function renderReads() {
 const box = $("#flReads");
 if (!(DSK && DSK.fs && DSK.fs.list)) { box.innerHTML = `<p class="muted">Reads are kept by the @@NAME@@ desktop app.</p>`; return; }
 const dir = paths.reads || READS_DEFAULT;
 const items = (await DSK.fs.list(dir)).filter(f => !f.dir && /\.(bin|ori)$/i.test(f.name)).sort((a, b) => b.mtime - a.mtime);
 box.innerHTML = `<p class="muted">Folder: <code>${esc(dir)}</code></p>` + (items.length
  ? `<ul class="reads">${items.map(f => `<li><span><b>${esc(f.name)}</b><small>${new Date(f.mtime).toLocaleString()} · ${(f.size / 1024).toFixed(0)} KB</small></span><span class="row"><button class="chip" data-rd="tune" data-p="${esc(f.path)}">Open in Tune</button><button class="chip" data-rd="cmp" data-p="${esc(f.path)}">Compare in Tune</button><button class="chip" data-rd="write" data-p="${esc(f.path)}">Use to write</button></span></li>`).join("")}</ul>`
  : `<p class="muted">No reads yet. They appear here after the first read from the ECU; you can also copy earlier reads into this folder.</p>`);
}
$("#flOpen").addEventListener("click", () => $("#fF").click());
$("#fF").addEventListener("change", async e => {
 const f = e.target.files[0]; e.target.value = "";
 if (!f) return;
 try { setFlashFile(new Uint8Array(await f.arrayBuffer()), f.name, "file"); } catch (err) { snack(err.message); }
});
$("#flFromTune").addEventListener("click", () => {
 if (!st.A.full) { snack("Open your tune in Tune first: the built-in stock maps aren't a full flash image."); return; }
 try { setFlashFile(st.A.bytes, st.A.name.replace(/\.(bin|ori)$/i, "") + "-edited.bin", "tune"); } catch (err) { snack(err.message); }
});
$("#sec-flash").addEventListener("click", async e => {
 if (e.target.closest("#flCheck")) flashCheck();
 else if (e.target.closest("#flSave")) flashSave();
 const b = e.target.closest("[data-rd]");
 if (!b) return;
 try {
  const bytes = new Uint8Array(await DSK.fs.readFile(b.dataset.p)), name = b.dataset.p.split(/[\\/]/).pop();
  if (b.dataset.rd === "write") { setFlashFile(bytes, name, "read"); return; }
  const {u, sw, pn} = readImage(bytes.buffer, name);
  if (b.dataset.rd === "tune") { st.A = {name, bytes: u, orig: u.slice(), full: true, sw, pn}; st.undo = []; st.redo = []; $("#fa").textContent = `${name} · ${pn} · ${sw}`; }
  else { st.B = {name, bytes: u, full: true}; $("#fb").textContent = `${name} · ${pn} · ${sw}`; }
  showSec("tune");
 } catch (err) { snack(err.message); }
});

/* ---------- Reading the ECU ---------- */
function flashSimMsg() {
 const sim = $("#flPort").value === "sim";
 $("#flSimMsg").hidden = !sim;
 if (sim) $("#flSimMsg").textContent = st.A.full ? `The simulated ECU holds ${st.A.name}, the tune open in Tune, so a read should give back exactly that file.` : "The simulated ECU holds a made-up image. Open a full tune in Tune first to have it hold that instead.";
}
async function flashEcuInit() { if (await ecuSetup()) flashSimMsg(); }
function flashProgress(p) {
 $("#flProgW").hidden = false;
 $("#flBar").style.width = (p.total ? (p.done / p.total) * 100 : 0) + "%";
 const left = p.bytesPerSec > 0 ? (p.total - p.done) / p.bytesPerSec : 0, live = p.bytesPerSec > 0 && p.done < p.total;
 // Each part sits in its own fixed-width slot, so the line doesn't shift as the figures change.
 const m = p.phase.match(/^Reading ([0-9A-F]+)$/);
 $("#flProg").innerHTML = `<span class="pp">${m ? `Reading <code>${m[1].padStart(6, "0")}</code>` : esc(p.phase)}</span>`
  + `<span class="pn">${Math.floor(p.done / 1024)}</span> of ${Math.floor(p.total / 1024)} KB`
  + (live ? `<span class="pn r">${(p.bytesPerSec / 1024).toFixed(1)} KB/s</span><span class="pl">about ${Math.ceil(left / 60)} min left</span>` : "");
}
$("#flPort").addEventListener("change", () => { $("#ecuPort").value = $("#flPort").value; flashSimMsg(); });
$("#flPort").addEventListener("focus", () => { if (!ecuSt.connected && DSK && DSK.ecu) refreshPorts(); });
$("#flRead").addEventListener("click", async () => {
 if (!ecuSt.connected && !(await ecuConnect($("#flPort").value))) return;
 const btn = $("#flRead");
 btn.disabled = true; $("#flCancel").hidden = false;
 ecuSt.busy = true; ecuUi("Reading the flash…");
 flashProgress({phase: "Starting", done: 0, total: 1, bytesPerSec: 0});
 $("#flResult").hidden = true;
 try {
  const r = await DSK.ecu.readFlash({dir: paths.reads || READS_DEFAULT, baud: Number($("#flBaud").value)});
  const mins = Math.floor(r.seconds / 60), secs = Math.round(r.seconds % 60);
  if (r.matchesEcu) {
   flashResult("ok", "Read complete", `${esc(r.partNumber)} · ${esc(r.software)}, 1 MB in ${mins ? mins + " min " : ""}${secs} s. Saved as <code>${esc(r.path)}</code>. Switch the ignition off for 10 seconds before starting the engine.`, r.path);
   snack(`Read complete: ${r.partNumber} · ${r.software} saved.`, "ok");
  } else {
   flashResult("warn", "Read finished, but check it", `The part number or software inside the image (${esc(r.partNumber)} · ${esc(r.software)}) doesn't match what the ECU reported, so the read may be damaged. It's saved as <code>${esc(r.path)}</code>, but read again and compare before relying on it.`, r.path);
   snack("Read finished, but it doesn't match the ECU's identification.", "bad");
  }
  renderReads();
 } catch (e) {
  const x = ecuErr(e);
  flashResult(x.code === "cancelled" ? "info" : "bad", x.title, esc(x.detail));
  snack(x.code === "cancelled" ? x.title + "." : `Read failed: ${x.title}.`, x.code === "cancelled" ? undefined : "bad");
 } finally {
  btn.disabled = false; $("#flCancel").hidden = true;
  ecuSt.busy = false; ecuSt.connected = false; ecuUi("Not connected");
 }
});
$("#flCancel").addEventListener("click", () => DSK.ecu.abort());
/** The outcome of a read (later also a write), shown above the progress bar. */
function flashResult(kind, title, html, file) {
 const icon = {ok: "check_circle", warn: "warning", bad: "error", info: "info"}[kind];
 const box = $("#flResult");
 box.className = "result " + kind;
 box.innerHTML = `<span class="ms" aria-hidden="true">${icon}</span><div><b>${esc(title)}</b><p>${html}</p>${file ? `<div class="row"><button class="chip" data-rd="tune" data-p="${esc(file)}">Open in Tune</button><button class="chip" data-rd="cmp" data-p="${esc(file)}">Compare in Tune</button><button class="chip" id="flShow" data-f="${esc(file)}">Show in folder</button></div>` : ""}</div>`;
 box.hidden = false;
 $("#flProgW").hidden = true;
}
$("#flResult").addEventListener("click", e => { const b = e.target.closest("#flShow"); if (b) DSK.shell.showItemInFolder(b.dataset.f).catch(() => {}); });
