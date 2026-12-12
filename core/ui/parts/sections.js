// @@if me7@@
/* ---------- sections: Tune / Log / Flash / Diagnose ---------- */
/*#include channels.js*/
const SECS = ["tune", "log", "flash", "diag"];
// @@else@@
/* ---------- sections: Tune / Flash / Diagnose ---------- */
const SECS = ["tune", "flash", "diag"];
// @@end@@
function showSec(s, init) {
 if (!SECS.includes(s)) s = "tune";
 st.sec = s;
 for (const x of SECS) $("#sec-" + x).hidden = x !== s;
 document.querySelectorAll("#tabs [data-sec]").forEach(b => b.setAttribute("aria-current", b.dataset.sec === s ? "page" : "false"));
 // @@if me7@@
 document.querySelectorAll("[data-in]").forEach(e => (e.hidden = !e.dataset.in.split(" ").includes(s)));
 const want = s === "tune" ? st.cur.replace(/_/g, "-") : s;
 // @@else@@
 const want = s === "tune" ? (st.cur ? st.cur.replace(/_/g, "-") : "tune") : s;
 // @@end@@
 if (location.hash.slice(1) !== want) { try { history.replaceState(null, "", "#" + want); } catch (e) {} }
 // @@if me7@@
 if (s === "log") dashRender();
 else if (s === "flash") { renderFlash(); flashEcuInit(); }
 else if (s === "diag") diagInit();
 // @@else@@
 if (s === "diag") diagInit();
 // @@end@@
 else if (s === "tune" && !init) refresh();
}
$("#tabs").addEventListener("click", e => { const b = e.target.closest("[data-sec]"); if (b) showSec(b.dataset.sec); });
// @@if me7@@

/* ---------- Log: channels ---------- */
// ME7Logger variable names first; findCol also tries VCDS names through SYN.
const AMB = ["pu_w", "pus_w"];
const CYL = [["dwkrz_0", "wkr_0"], ["dwkrz_1", "wkr_1"], ["dwkrz_2", "wkr_2"], ["dwkrz_3", "wkr_3"]];
const RPM = ["nmot_w", "nmot"];
function chan(cands, conv) {
 const k = findCol(cands);
 if (!k) return null;
 const a = st.log.cols[k];
 return {k, get: conv ? r => conv(a[r], r) : r => a[r]};
}
function boostConv() {
 const amb = chan(AMB);
 return (v, r) => (v - (amb && Number.isFinite(amb.get(r)) ? amb.get(r) : 1013)) / 1000;
}
function knockChans() { return CYL.map(c => chan(c)).filter(Boolean); }
const GDEF = [
 {k: "rpm", lab: "Engine speed", c: RPM, u: "rpm", d: 0, min: 0, max: 7500, warn: 6900, kind: "arc", big: true, core: true, why: "Crankshaft speed. The yellow band is near the rev limiter."},
 {k: "boost", lab: "Boost", c: ["pvdks_w", "pvds_w"], ref: ["pssol_w"], refLab: "requested", u: "bar", d: 2, min: -1, max: 2, kind: "arc", big: true, core: true, boost: true, why: "Boost above ambient pressure. The white mark is what the ECU requested."},
 {k: "lambda", lab: "Lambda", c: ["lamsoni_w", "lamsoni"], ref: ["lamsbg_w", "lamsbg"], refLab: "target", u: "λ", d: 3, min: 0.7, max: 1.3, kind: "bar", core: true, afr: true, why: "Measured by the front O2 sensor; the mark is the target. 1.00 is stoichiometric (AFR 14.7 on petrol), lower is richer."},
 {k: "timing", lab: "Ignition timing", c: ["zwout", "zwist"], u: "°", d: 1, min: -10, max: 45, kind: "bar", core: true},
 {k: "knock", lab: "Knock retard", u: "°", d: 1, min: 0, max: 12, warn: 3, kind: "cyl", core: true, why: "Timing the ECU pulled from each cylinder because it heard knock. A little now and then is normal; steady retard means too much timing or boost."},
 {k: "load", lab: "Engine load", c: ["rl_w", "rl"], ref: ["rlsol_w", "rlsol"], refLab: "requested", u: "%", d: 0, min: 0, max: 200, kind: "bar", core: true},
 {k: "thr", lab: "Throttle", c: ["wdkba"], u: "%", d: 0, min: 0, max: 100, kind: "bar"},
 {k: "ped", lab: "Pedal", c: ["wped_w", "wped"], u: "%", d: 0, min: 0, max: 100, kind: "bar"},
 {k: "wgdc", lab: "Wastegate duty", c: ["ldtvm"], u: "%", d: 0, min: 0, max: 100, kind: "bar"},
 {k: "idc", lab: "Injector duty", c: ["ti_b1", "ti_bl", "te_w"], u: "%", d: 0, min: 0, max: 100, warn: 85, kind: "bar", idc: true, why: "How much of each engine cycle the injectors are open. Above about 85 % the injectors are running out."},
 {k: "egt", lab: "Exhaust temp (ECU model)", c: ["tabgm_w", "tabgm", "tikatm_w"], u: "°C", d: 0, min: 0, max: 1100, warn: 950, kind: "bar"},
 {k: "iat", lab: "Intake air", c: ["tans"], u: "°C", d: 0, min: -20, max: 80, warn: 55, kind: "bar"},
 {k: "ect", lab: "Coolant", c: ["tmot"], u: "°C", d: 0, min: 0, max: 120, warn: 106, kind: "bar"},
 {k: "maf", lab: "Air mass", c: ["mshfm_w", "ml_w"], u: "kg/h", d: 0, min: 0, max: 900, kind: "bar"},
 {k: "spd", lab: "Speed", c: ["vfzg"], u: "km/h", d: 0, min: 0, max: 260, kind: "bar"},
 {k: "ub", lab: "Battery", c: ["ub"], u: "V", d: 1, min: 10, max: 16, low: 12, kind: "bar"},
 {k: "trim", lab: "Fuel trim", c: ["fr_w", "fr"], u: "×", d: 3, min: 0.75, max: 1.25, kind: "bar"},
];
/** The value getters for one gauge, or null when the log doesn't have the channel. */
function gaugeSrc(g) {
 if (!st.log) return null;
 if (g.kind === "cyl") { const cs = knockChans(); return cs.length ? {cyl: cs, get: r => Math.max(...cs.map(c => c.get(r)).filter(Number.isFinite))} : null; }
 if (g.x) { const c = chan([g.x]); return c && {get: c.get}; }
 let conv = null;
 if (g.boost) conv = boostConv();
 if (g.idc) { const rpm = chan(RPM); if (!rpm) return null; conv = (v, r) => (v * rpm.get(r)) / 1200; }
 const main = chan(g.c, conv);
 if (!main) return null;
 const ref = g.ref ? chan(g.ref, g.boost ? boostConv() : null) : null;
 return {get: main.get, ref: ref && ref.get, k: main.k};
}

/* ---------- Log: time and position ---------- */
let tc = {L: null, t: []};
/** Seconds from the start of the log at row r; VCDS time resets between sessions, so only small positive steps count. */
function tAt(r) {
 const L = st.log;
 if (tc.L !== L) tc = {L, t: [0]};
 const T = L.vcds ? L.cols.TIME : L.keys && L.cols[L.keys[0]], step = 1 / (L.rate || 10);
 while (tc.t.length <= r) {
  const i = tc.t.length, dt = T ? T[i] - T[i - 1] : NaN;
  tc.t.push(tc.t[i - 1] + (dt > 0 && dt < 10 ? dt : step));
 }
 return tc.t[r];
}
const isLive = () => st.live.mode === "proc" || st.live.mode === "file" || st.live.mode === "ecu";
const visRows = () => (st.log ? (st.live.mode ? st.log.rows : st.log.total) : 0);
function curRow() {
 const L = st.log;
 if (!L) return -1;
 if (st.live.mode) return L.rows - 1;
 return st.pos >= 0 && st.pos < L.total ? st.pos : L.total - 1;
}
const fmtT = s => (s >= 60 ? `${Math.floor(s / 60)}:${fx(s % 60, 1).padStart(4, "0")}` : `${fx(s, 1)} s`);

/* ---------- Log: gauges ---------- */
let tiles = [], peaks = {}, peakRow = -1, builtFor = null;
function arcD(f0, f1) {
 const p = f => { const a = ((150 + 240 * f) * Math.PI) / 180; return [100 + 80 * Math.cos(a), 96 + 80 * Math.sin(a)].map(v => v.toFixed(1)).join(" "); };
 return f1 - f0 < 0.002 ? "" : `M${p(f0)}A80 80 0 ${(f1 - f0) * 240 > 180 ? 1 : 0} 1 ${p(f1)}`;
}
const frac = (g, v) => Math.max(0, Math.min(1, (v - g.min) / (g.max - g.min)));
function tileHtml(t) {
 const g = t.g, unit = g.u === "λ" ? "" : `<small>${esc(g.u)}</small>`;
 const code = t.src ? t.src.k || g.x || "" : (g.c ? g.c[0] : ""), why = g.why || (code ? chInfo(code)[1] : "");
 const head = `<div class="gl"><span>${esc(g.lab)}</span><i>${esc(t.src && t.src.k ? t.src.k : g.x || "")}</i></div><p class="gd">${esc(why)}</p>`;
 const x = g.x ? `<button class="ibtn gx" data-rm="${esc(g.x)}" title="Remove" aria-label="Remove ${esc(g.lab)}"><span class="ms" aria-hidden="true">close</span></button>` : "";
 if (g.kind === "arc") {
  const warn = g.warn ? `<path d="${arcD(frac(g, g.warn), 1)}" stroke="var(--ter)" stroke-width="16" fill="none" opacity=".45"/>` : "";
  return `<div class="gauge${g.big ? " big" : ""}${t.src ? "" : " off"}" data-k="${g.k}">${head}
   <div style="position:relative"><svg viewBox="0 0 200 150" aria-hidden="true"><path d="${arcD(0, 1)}" stroke="var(--s3)" stroke-width="16" fill="none" stroke-linecap="round"/>${warn}<path class="av" stroke="var(--pri)" stroke-width="16" fill="none" stroke-linecap="round"/><path class="ar" stroke="var(--ink)" stroke-width="22" fill="none"/></svg>
   <div class="gv" style="position:absolute;left:0;right:0;bottom:14%;text-align:center"><span class="vv">–</span>${unit}</div></div>
   <div class="g2" style="text-align:center"></div>${x}</div>`;
 }
 if (g.kind === "cyl") {
  return `<div class="gauge${t.src ? "" : " off"}" data-k="${g.k}">${head}<div class="gv"><span class="vv">–</span>${unit}</div>
   <div class="cyls">${[0, 1, 2, 3].map(i => `<div class="cyl"><div><span style="height:0"></span></div><span>cyl ${i + 1} <b class="cv">–</b></span></div>`).join("")}</div><div class="g2"></div>${x}</div>`;
 }
 if (g.kind === "num") return `<div class="gauge" data-k="${esc(g.k)}">${head}<div class="gv"><span class="vv">–</span>${unit}</div><div class="g2"></div>${x}</div>`;
 return `<div class="gauge${t.src ? "" : " off"}" data-k="${g.k}">${head}<div class="gv"><span class="vv">–</span>${unit}</div>
  <div class="gbar">${g.warn ? `<u style="left:${frac(g, g.warn) * 100}%"></u>` : ""}<span style="width:0"></span>${g.ref ? '<em hidden></em>' : ""}</div><div class="g2"></div>${x}</div>`;
}
function dashRender() {
 const L = st.log;
 const live = st.live.mode, lv = isLive();
 // Source bar
 const flag = $("#dflag");
 flag.textContent = !L ? "NO LOG" : lv ? "LIVE" : live === "replay" ? "REPLAY" : "LOG";
 flag.className = "flag" + (lv ? " on" : live === "replay" ? " rep" : "");
 $("#dname").textContent = !L ? "Open a log, replay one, or start logging from the car." : `${L.name} · ${L.total} samples · ${fmtT(L.dur)} · about ${fx(L.rate, 0)} per second`;
 const desk = !!(DSK && DSK.childProcess);
 let b = `<button class="btn tonal" data-do="open"><span class="ms" aria-hidden="true">folder_open</span>Open log</button>`;
 if (L && !lv) b += live === "replay"
  ? `<button class="btn fill" data-do="replay"><span class="ms" aria-hidden="true">stop</span>Stop replay</button>`
  : `<button class="btn fill" data-do="replay"><span class="ms" aria-hidden="true">play_arrow</span>Replay</button>`;
 if (L && !lv) b += `<label class="sl">Speed<select id="dspeed">${[1, 2, 5, 10].map(x => `<option value="${x}"${x === st.live.speed ? " selected" : ""}>${x}×</option>`).join("")}</select></label>`;
 if (desk && !lv) b += `<button class="btn fill" data-do="live"><span class="ms" aria-hidden="true">sensors</span>Live from car</button>`;
 if (desk && !lv && paths.file) b += `<button class="btn tonal" data-do="follow"><span class="ms" aria-hidden="true">sync</span>Follow file</button>`;
 if (lv) b += `<button class="btn fill" data-do="stop"><span class="ms" aria-hidden="true">stop</span>Stop logging</button>`;
 b += `<button class="btn tonal" data-do="explain" aria-pressed="${st.explain}"><span class="ms" aria-hidden="true">${st.explain ? "visibility_off" : "info"}</span>${st.explain ? "Hide explanations" : "Explain channels"}</button>`;
 $("#dbtns").innerHTML = b;
 $("#gauges").classList.toggle("explain", st.explain);
 $("#scrubw").hidden = !L || lv;
 $("#dstat2").hidden = !lv;
 // Gauges: core ones always, the rest only when the log has them, plus any added by hand.
 if (dashRender.L !== L) { dashRender.L = L; dashRender.id = (dashRender.id || 0) + 1; st.pos = -1; }
 const sig = [dashRender.id, L && L.names.length, st.extra.join("|")].join("/");
 if (builtFor !== sig || !tiles.length) {
  builtFor = sig;
  const extra = st.extra.map(x => ({k: "x:" + x, x, lab: chInfo(x)[0], u: (L && L.units[x]) || "", d: 2, min: 0, max: 1, kind: "num"}));
  tiles = [...GDEF, ...extra].map(g => ({g, src: gaugeSrc(g)})).filter(t => t.src || (t.g.core && !L));
  if (L) tiles.sort((a, b) => (b.g.big ? 1 : 0) - (a.g.big ? 1 : 0));
  $("#gauges").innerHTML = tiles.map(tileHtml).join("");
  tiles.forEach(t => (t.el = $(`#gauges [data-k="${CSS.escape(t.g.k)}"]`)));
  peaks = {}; peakRow = -1;
  const used = new Set(tiles.map(t => t.src && t.src.k).concat(tiles.flatMap(t => (t.src && t.src.cyl ? t.src.cyl.map(c => c.k) : []))));
  $("#addw").hidden = !L;
  if (L) {
   const rest = L.names.filter(n => !used.has(n) && !st.extra.includes(n));
   $("#addch").innerHTML = `<option value="">${rest.length ? "Pick a channel…" : "Every channel is shown"}</option>` + rest.map(n => { const [nm, why] = chInfo(n); return `<option value="${esc(n)}" title="${esc(why)}">${esc(nm === n ? n : `${nm} (${n})`)}${L.units[n] ? ` · ${esc(L.units[n])}` : ""}</option>`; }).join("");
   const miss = GDEF.filter(g => !gaugeSrc(g)).map(g => g.lab);
   $("#missing").textContent = miss.length ? `Not in this log: ${miss.join(", ")}. Add them to the logger's channel list to see them here.` : "";
  }
 }
 dashDraw();
}
function setTile(t, r) {
 const g = t.g, el = t.el, s = t.src;
 if (!el || !s || r < 0) return;
 const v = s.get(r);
 const ok = Number.isFinite(v);
 // Session peak (or trough, for battery), up to the current row.
 const pk = peaks[g.k];
 const nv = ok ? (g.low ? Math.min(pk ?? v, v) : Math.max(pk ?? v, v)) : pk;
 peaks[g.k] = nv;
 el.querySelector(".vv").textContent = ok ? fx(v, g.d) : "–";
 const warn = ok && ((g.warn !== undefined && v >= g.warn) || (g.low !== undefined && v < g.low));
 el.classList.toggle("warn", !!warn);
 const ref = s.ref ? s.ref(r) : NaN;
 const parts = [];
 if (Number.isFinite(ref)) parts.push(`${esc(g.refLab)} <b>${fx(ref, g.d)}</b>`);
 if (g.afr && ok) parts.push(`AFR <b>${fx(v * 14.7, 1)}</b>`);
 if (Number.isFinite(nv) && g.kind !== "num") parts.push(`${g.low ? "low" : "max"} <b>${fx(nv, g.d)}</b>`);
 el.querySelector(".g2").innerHTML = parts.join(" · ");
 if (g.kind === "arc") {
  el.querySelector(".av").setAttribute("d", ok ? arcD(0, frac(g, v)) : "");
  const rf = frac(g, ref);
  el.querySelector(".ar").setAttribute("d", Number.isFinite(ref) ? arcD(Math.max(0, rf - 0.006), Math.min(1, rf + 0.006)) : "");
 } else if (g.kind === "cyl") {
  el.querySelectorAll(".cyl").forEach((c, i) => {
   const ch = s.cyl[i], x = ch ? ch.get(r) : NaN;
   c.querySelector("span").style.height = `${Number.isFinite(x) ? frac(g, x) * 100 : 0}%`;
   c.querySelector(".cv").textContent = Number.isFinite(x) ? fx(x, 1) : "–";
  });
 } else if (g.kind === "bar") {
  el.querySelector(".gbar>span").style.width = `${ok ? frac(g, v) * 100 : 0}%`;
  const em = el.querySelector(".gbar>em");
  if (em) { em.hidden = !Number.isFinite(ref); em.style.left = `${frac(g, ref) * 100}%`; }
 }
}
function dashDraw() {
 if (st.sec !== "log") return;
 const L = st.log, r = curRow();
 if (L) {
  if (r < peakRow) { peaks = {}; peakRow = -1; }
  // Catch peaks up over rows skipped between draws, then show the current row.
  for (let i = Math.max(0, peakRow + 1); i < r; i++) for (const t of tiles) if (t.src) {
   const v = t.src.get(i);
   if (Number.isFinite(v)) peaks[t.g.k] = t.g.low ? Math.min(peaks[t.g.k] ?? v, v) : Math.max(peaks[t.g.k] ?? v, v);
  }
  peakRow = r;
  for (const t of tiles) setTile(t, r);
  const sc = $("#scrub");
  sc.max = String(Math.max(0, L.total - 1));
  sc.value = String(Math.max(0, r));
  $("#scrubt").textContent = `${fmtT(tAt(Math.max(0, r)))} / ${fmtT(tAt(Math.max(0, L.total - 1)))}`;
  if (isLive()) {
   $("#dstat2").textContent = ($("#dstat") && $("#dstat").textContent) || "";
   const L = st.log;
   if (L) $("#dname").textContent = `${L.name} · ${L.total} samples · ${fmtT(L.dur)} · about ${fx(L.rate, 1)} per second`;
  }
 }
 drawChart();
}

/* ---------- Log: charts ---------- */
// One panel per measure, each with its own axis (never two scales on one panel).
const CP = [
 {lab: "Engine speed", u: "rpm", d: 0, span: 1000, s: () => [["actual", chan(RPM)]]},
 {lab: "Boost", u: "bar", d: 2, span: 0.5, s: () => [["actual", chan(["pvdks_w", "pvds_w"], boostConv())], ["requested", chan(["pssol_w"], boostConv())]]},
 {lab: "Lambda", u: "λ", d: 3, span: 0.1, s: () => [["actual", chan(["lamsoni_w", "lamsoni"])], ["target", chan(["lamsbg_w", "lamsbg"])]]},
 {lab: "Ignition timing", u: "°", d: 1, span: 5, s: () => [["timing", chan(["zwout", "zwist"])]]},
 {lab: "Knock retard, worst cylinder", u: "°", d: 1, span: 3, floor: 0, s: () => { const cs = knockChans(); return [["retard", cs.length ? {get: r => Math.max(...cs.map(c => c.get(r)).filter(Number.isFinite))} : null]]; }},
 {lab: "Engine load", u: "%", d: 0, span: 20, s: () => [["actual", chan(["rl_w", "rl"])], ["requested", chan(["rlsol_w", "rlsol"])]]},
 {lab: "Pedal and throttle", u: "%", d: 0, span: 20, floor: 0, s: () => [["pedal", chan(["wped_w", "wped"])], ["throttle", chan(["wdkba"])]]},
];
let hov = -1, chartGeo = null;
const rgb = v => `rgb(${col(v).join(",")})`;
function drawChart() {
 const cv = $("#chart"), box = $("#chartbox"), L = st.log;
 const panels = L ? CP.map(p => ({...p, ser: p.s().filter(x => x[1])})).filter(p => p.ser.length) : [];
 $("#chempty").hidden = !!panels.length;
 box.hidden = !panels.length;
 if (!panels.length) { chartGeo = null; return; }
 const n = visRows(), r1 = Math.max(0, st.live.mode ? n - 1 : L.total - 1);
 // Live and replay scroll a 30 s window; an opened log shows all of it.
 let r0 = 0;
 if (st.live.mode) { const tEnd = tAt(r1); r0 = r1; while (r0 > 0 && tAt(r0 - 1) >= tEnd - 30) r0--; }
 const t0 = tAt(r0), t1 = Math.max(tAt(r1), t0 + 1e-6);
 $("#chwin").textContent = st.live.mode ? "Last 30 seconds" : `Whole log, ${fmtT(t1 - t0)}. Hover to read values, click to move the gauges there.`;
 const dpr = devicePixelRatio || 1, W = box.clientWidth, PH = 92, HD = 26, GAP = 10, LM = 52, RM = 12, AX = 22;
 const H = panels.length * (PH + HD + GAP) + AX;
 cv.style.height = H + "px";
 if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
 const g = cv.getContext("2d");
 g.setTransform(dpr, 0, 0, dpr, 0, 0);
 g.clearRect(0, 0, W, H);
 const ink = rgb("--ink"), ink2 = rgb("--ink2"), line = rgb("--line"), pri = rgb("--pri");
 const PW = W - LM - RM, X = t => LM + ((t - t0) / (t1 - t0)) * PW;
 // Bucket rows into pixel columns so long logs stay fast and peaks survive.
 const cols = Math.max(1, Math.floor(PW));
 const bucket = r => Math.min(cols - 1, Math.floor(((tAt(r) - t0) / (t1 - t0)) * cols));
 chartGeo = {r0, r1, t0, t1, LM, PW, panels, PH, HD, GAP};
 g.font = '600 13px "Titillium Web", system-ui, sans-serif';
 panels.forEach((p, pi) => {
  const top = pi * (PH + HD + GAP), py = top + HD;
  let lo = Infinity, hi = -Infinity;
  for (const [, c] of p.ser) for (let r = r0; r <= r1; r++) { const v = c.get(r); if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
  if (p.floor !== undefined) lo = Math.min(lo, p.floor);
  if (hi - lo < p.span) { const m = (hi + lo) / 2; lo = p.floor !== undefined && m - p.span / 2 < p.floor ? p.floor : m - p.span / 2; hi = lo + p.span; }
  const pad = (hi - lo) * 0.08; lo -= p.floor !== undefined && lo === p.floor ? 0 : pad; hi += pad;
  const Y = v => py + PH - ((v - lo) / (hi - lo)) * PH;
  p.Y = Y;
  // Title and legend
  g.fillStyle = ink; g.textBaseline = "middle"; g.textAlign = "left";
  g.font = '800 italic 14px "Titillium Web", system-ui, sans-serif';
  g.fillText(`${p.lab} (${p.u})`, LM, top + HD / 2);
  let lx = LM + g.measureText(`${p.lab} (${p.u})`).width + 18;
  g.font = '500 12px "Roboto Flex", system-ui, sans-serif';
  if (p.ser.length > 1) p.ser.forEach(([nm], si) => {
   g.strokeStyle = si ? ink2 : pri; g.lineWidth = 2; g.setLineDash(si ? [5, 4] : []);
   g.beginPath(); g.moveTo(lx, top + HD / 2); g.lineTo(lx + 18, top + HD / 2); g.stroke(); g.setLineDash([]);
   g.fillStyle = ink2; g.fillText(nm, lx + 24, top + HD / 2);
   lx += 24 + g.measureText(nm).width + 16;
  });
  // Grid: a few recessive lines at round values
  g.strokeStyle = line; g.lineWidth = 1; g.fillStyle = ink2; g.textAlign = "right";
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw)), stp = [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= raw);
  const dec = Math.max(0, -Math.floor(Math.log10(stp) + 1e-9) + (stp / mag === 2.5 ? 1 : 0));
  for (let v = Math.ceil(lo / stp) * stp; v <= hi + 1e-9; v += stp) {
   const y = Math.round(Y(v)) + 0.5;
   g.beginPath(); g.moveTo(LM, y); g.lineTo(LM + PW, y); g.stroke();
   g.fillText(fx(v, dec), LM - 6, y);
  }
  // Series: min/max per pixel column
  p.ser.forEach(([, c], si) => {
   const mn = new Float64Array(cols).fill(NaN), mx = new Float64Array(cols).fill(NaN);
   for (let r = r0; r <= r1; r++) {
    const v = c.get(r); if (!Number.isFinite(v)) continue;
    const b = bucket(r);
    if (!(mn[b] <= v)) mn[b] = v; if (!(mx[b] >= v)) mx[b] = v;
   }
   g.save(); g.beginPath(); g.rect(LM, py - 2, PW, PH + 4); g.clip();
   g.strokeStyle = si ? ink2 : pri; g.lineWidth = 2; g.lineJoin = "round"; g.setLineDash(si ? [5, 4] : []);
   g.beginPath();
   let pen = false;
   for (let b = 0; b < cols; b++) {
    if (!Number.isFinite(mn[b])) continue;
    const x = LM + b + 0.5;
    if (!pen) { g.moveTo(x, Y(mn[b])); pen = true; } else g.lineTo(x, Y(mn[b]));
    if (mx[b] !== mn[b]) g.lineTo(x, Y(mx[b]));
   }
   g.stroke(); g.restore(); g.setLineDash([]);
  });
 });
 // Time axis
 const ay = panels.length * (PH + HD + GAP) + 4;
 g.fillStyle = ink2; g.textAlign = "center"; g.textBaseline = "top"; g.font = '500 12px "Roboto Flex", system-ui, sans-serif';
 const ticks = 6;
 for (let i = 0; i <= ticks; i++) { const t = t0 + ((t1 - t0) * i) / ticks; g.fillText(fmtT(t - (st.live.mode ? t1 : 0)).replace("-0.0 s", "now"), LM + (PW * i) / ticks, ay); }
 // Cursor: the gauges' row; crosshair: the hovered row.
 const mark = (r, color, w) => {
  if (r < r0 || r > r1) return;
  const x = Math.round(X(tAt(r))) + 0.5;
  g.strokeStyle = color; g.lineWidth = w;
  g.beginPath(); g.moveTo(x, HD); g.lineTo(x, ay - 4); g.stroke();
 };
 if (!st.live.mode) mark(curRow(), ink, 2);
 if (hov >= 0) mark(hov, ink2, 1);
 drawTip();
}
function rowAtX(x) {
 const G = chartGeo;
 if (!G) return -1;
 const t = G.t0 + ((x - G.LM) / G.PW) * (G.t1 - G.t0);
 let a = G.r0, b = G.r1;
 while (b - a > 1) { const m = (a + b) >> 1; if (tAt(m) < t) a = m; else b = m; }
 return Math.abs(tAt(a) - t) <= Math.abs(tAt(b) - t) ? a : b;
}
function drawTip() {
 const tip = $("#ctip"), G = chartGeo;
 if (!G || hov < 0) { tip.hidden = true; return; }
 const rows = G.panels.map(p => `${esc(p.lab)}: ` + p.ser.map(([nm, c]) => { const v = c.get(hov); return `${p.ser.length > 1 ? esc(nm) + " " : ""}<b>${Number.isFinite(v) ? fx(v, p.d) : "–"}</b>`; }).join(" · ") + ` ${esc(p.u === "λ" ? "" : p.u)}`);
 tip.innerHTML = `<b>${fmtT(tAt(hov))}</b><br>` + rows.join("<br>");
 tip.hidden = false;
 const x = G.LM + ((tAt(hov) - G.t0) / (G.t1 - G.t0)) * G.PW, w = tip.offsetWidth, W = $("#chartbox").clientWidth;
 tip.style.left = `${x + 14 + w > W ? x - 14 - w : x + 14}px`;
 tip.style.top = `${G.HD}px`;
}
let hovQ = false;
$("#chart").addEventListener("pointermove", e => {
 const r = rowAtX(e.offsetX);
 if (r === hov) return;
 hov = r;
 if (!hovQ) { hovQ = true; requestAnimationFrame(() => { hovQ = false; drawChart(); }); }
});
$("#chart").addEventListener("pointerleave", () => { hov = -1; drawChart(); });
$("#chart").addEventListener("click", e => {
 const r = rowAtX(e.offsetX);
 if (r < 0 || isLive()) return;
 if (st.live.mode === "replay") st.log.rows = r + 1; else st.pos = r;
 dashDraw();
});
$("#scrub").addEventListener("input", e => {
 const r = +e.target.value;
 if (st.live.mode === "replay") st.log.rows = r + 1; else st.pos = r;
 dashDraw();
});
$("#srcbar").addEventListener("click", e => {
 const b = e.target.closest("[data-do]");
 if (!b) return;
 const d = b.dataset.do;
 if (d === "open") $("#fL").click();
 else if (d === "replay") { if (st.live.mode === "replay") stopLive(); else { st.pos = -1; startReplay(); } }
 else if (d === "live") lgToggle();
 else if (d === "follow") { st.pos = -1; startFollow(); }
 else if (d === "stop") stopLive();
 else if (d === "explain") { st.explain = !st.explain; try { localStorage.setItem("@@CLI@@-explain", st.explain ? "1" : "0"); } catch (e) {} dashRender(); }
});
st.explain = (() => { try { return localStorage.getItem("@@CLI@@-explain") !== "0"; } catch (e) { return true; } })();
$("#srcbar").addEventListener("change", e => { if (e.target.id === "dspeed") st.live.speed = +e.target.value; });
$("#addch").addEventListener("change", e => { const v = e.target.value; if (v && !st.extra.includes(v)) { st.extra.push(v); dashRender(); } });
$("#gauges").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (b) { st.extra = st.extra.filter(x => x !== b.dataset.rm); dashRender(); } });
addEventListener("resize", () => { if (st.sec === "log") drawChart(); });
/*#include mods.js*/
/*#include flash.js*/
// @@end@@
/*#include diag.js*/
// @@if me7@@
/*#include livelog.js*/
// @@end@@
