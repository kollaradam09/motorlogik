/* ---------- Flash: file to write, checksum check, reads ---------- */
// st.F = {name, bytes, sw, pn, known, sum: "unknown" | "ok" | "fixed" | "failed", src}
st.F = null;
const READS_DEFAULT = "~/Documents/ME7 AI/Reads";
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
   <div class="hwrow"><span>Software</span><b>${esc(F.sw)}${F.known ? "" : " · not one ME7 AI knows"}</b></div>
   <div class="hwrow ${F.sum === "ok" || F.sum === "fixed" ? "" : "big"}"><span>Checksums</span><b>${{unknown: "Not checked", ok: "Correct", fixed: "Fixed by ME7Sum", failed: "ME7Sum couldn't fix them"}[F.sum]}</b></div>`;
 $("#flActs").innerHTML = !F ? "" : (desk ? `<button class="btn fill" id="flCheck"><span class="ms" aria-hidden="true">fact_check</span>Check checksums</button><button class="btn tonal" id="flSave"><span class="ms" aria-hidden="true">save</span>Save file</button>` : "");
 if (!desk) $("#flMsg").textContent = "Checking checksums runs ME7Sum on this computer, so it needs the ME7 AI desktop app.";
 else if (F && !paths.sum) $("#flMsg").textContent = "Set the path to me7sum.exe under Tune → Logs on the maps to check checksums here.";
 renderReads();
}
async function flashCheck() {
 const F = st.F;
 if (!F || !DSK) return;
 if (!paths.sum) { snack("Set the path to me7sum.exe first (Tune → Logs on the maps)."); return; }
 $("#flMsg").textContent = "Running ME7Sum…";
 try {
  const dir = (paths.out || "~/Documents/ME7 AI").replace(/[\\/]+$/, "") + "/checks";
  await DSK.fs.mkdir(dir, {recursive: true});
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const inP = await (async () => { const p = `${dir}/${stamp}-in.bin`; await DSK.fs.writeFile(p, F.bytes); return DSK.fs.realpath(p); })();
  const outP = inP.replace(/-in\.bin$/, "-out.bin");
  const r = await DSK.childProcess.exec(`"${paths.sum}" "${inP}" "${outP}"`, {timeout: 60000});
  const report = (r.stdout + "\n" + r.stderr).trim();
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
  const dir = (paths.out || "~/Documents/ME7 AI").replace(/[\\/]+$/, "");
  await DSK.fs.mkdir(dir, {recursive: true});
  const p = `${dir}/${F.name.replace(/\.(bin|ori)$/i, "")}${F.sum === "fixed" ? "-fixed" : ""}.bin`;
  await DSK.fs.writeFile(p, F.bytes);
  snack(`Saved ${p}`);
  DSK.shell.showItemInFolder(p).catch(() => {});
 } catch (e) { snack("Couldn't save: " + e.message); }
}
async function renderReads() {
 const box = $("#flReads");
 if (!(DSK && DSK.fs && DSK.fs.list)) { box.innerHTML = `<p class="muted">Reads are kept by the ME7 AI desktop app.</p>`; return; }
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
