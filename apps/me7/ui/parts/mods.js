/* ---------- Tune → Mods ---------- */
// "maps" mods are adjusted through their values and maps; "switch" mods set codewords;
// "patch" mods need code ported to the software version, so they stay off until then.
const MODS = [
 {id: "inj", name: "Injectors and engine size", type: "wizard", icon: "water_drop",
  what: "Works out the injector constant KRKTE from engine size, injector flow and the fuel you run, the way ME7 defines it, then writes it. Do this whenever injectors, displacement or fuel change.",
  maps: ["TVUB"], note: "Dead times (TVUB) come from the injector's data sheet: open the map and enter them by battery voltage."},
 {id: "mapsensor", name: "MAP sensor", type: "wizard", icon: "speed",
  what: "Pick the boost sensor you fitted by its Bosch part number, or enter its data sheet's end points, and @@NAME@@ sets how the ECU converts its voltage into pressure (DSLGRAD and DSLOFS)."},
 {id: "revlim", name: "Rev limiter", type: "maps", icon: "speed",
  what: "Where the engine cuts out, and the raised limit for warm engines and low speeds.",
  values: ["NMAX", "NMAXOG", "DNMAXH", "TNMXH", "ITNMXH", "VNMX", "TMOTNMX"]},
 {id: "boost", name: "Boost limits", type: "maps", icon: "air",
  what: "The ceilings on load and boost, and the overboost fault threshold. Raise them together, in small steps, while logging.",
  values: ["PSSOLPGRD", "PSSOLNGRD"], maps: ["LDRXN", "KFLDHBN", "KFDLULS", "KFLDIMX", "KFLDRL"],
  note: "This software can't read boost above 2560 hPa absolute (about 1.55 bar over sea-level air), whatever sensor is fitted. Keep requested boost below that."},
 {id: "mafless", name: "MAF-less (speed-density)", type: "maps", icon: "compress",
  what: "Runs fuelling from manifold pressure instead of the MAF.",
  values: ["KISRM"], maps: ["KFURL", "KFPRG", "MLHFM", "KFKHFM"]},
 {id: "egt", name: "Component protection", type: "maps", icon: "local_fire_department",
  what: "When the ECU adds fuel to cool the exhaust, based on its modelled exhaust temperature.",
  values: ["TABGBTS", "TABGSS"], maps: ["FBSTABGM", "KFLBTS", "KFDLBTS"]},

 {id: "rearo2", name: "Rear O2 checks off", type: "switch", icon: "sensors_off",
  what: "Stops the ECU checking the rear O2 sensor and its heater, for cars without one.",
  cw: ["CDHSH", "CLAHSH2", "CLAHSHE2", "CLALSH"], legal: true},
 {id: "multimap", name: "Multimap", type: "patch", icon: "layers",
  what: "Two to four sets of boost, timing and fuel maps, switched with the cruise-control stalk."},
 {id: "nls", name: "No-lift shift and launch control", type: "patch", icon: "flag",
  what: "Holds rpm at a launch limit with the clutch down, and cuts ignition for flat-foot shifts."},
 {id: "load16", name: "Load above 191 %", type: "patch", icon: "trending_up",
  what: "Lifts the 8-bit load request ceiling, for turbos that can fill the engine past it."},
 {id: "wbo2", name: "Wideband λ input", type: "patch", icon: "monitor_heart",
  what: "Reads a wideband controller's 0–5 V output on a spare input, so the real AFR is logged."},
 {id: "immo", name: "Immobiliser off", type: "patch", icon: "key_off",
  what: "Lets the ECU start without the immobiliser. For engine swaps and bench ECUs."},
];
const scalar = n => { const m = BY[n]; return m && N(m) === 1 ? m : null; };
function modState(md) {
 if (md.type !== "switch") return null;
 const ms = md.cw.map(scalar).filter(Boolean);
 return ms.length && ms.every(m => rawAt(st.A.bytes, m, 0) === 0);
}
function renderMods() {
 if (st.sub !== "mods") return;
 const A = st.A.bytes;
 $("#modlist").innerHTML = MODS.map(md => {
  const badge = md.type === "patch" ? `<span class="mbadge off">Code patch · not ported yet</span>` : md.type === "soon" ? `<span class="mbadge off">Coming</span>` : md.type === "wizard" ? `<span class="mbadge">Wizard</span>` : md.type === "switch" ? `<span class="mbadge">Setting</span>` : `<span class="mbadge">Maps and values</span>`;
  let body = "";
  const need = md.type === "patch" ? [] : md.id === "inj" ? ["KRKTE"] : md.id === "mapsensor" ? ["DSLGRAD", "DSLOFS"] : [...(md.values || []), ...(md.cw || [])];
  const lost = need.filter(n => !BY[n]);
  if (lost.length) return `<article class="card mod patch"><div class="mhead"><span class="ms mic" aria-hidden="true">${md.icon}</span><h3>${esc(md.name)}</h3><span class="mbadge off">Not available</span></div><p class="muted">${esc(md.what)}</p><p class="muted">@@NAME@@ couldn't confirm where ${lost.join(", ")} ${lost.length > 1 ? "are" : "is"} in this software, so this is off. Import a definition for software ${esc(st.A.sw)} to use it.</p></article>`;
  if (md.type === "wizard") body += md.id === "inj" ? injWizard() : sensorWizard();
  if (md.values) body += `<div class="mvals">${md.values.map(scalar).filter(Boolean).map(m => {
   const v = phys(m, rawAt(A, m, 0)), sv = phys(m, rawAt(STOCK, m, 0)), d = Math.max(decs(m.f, Math.max(Math.abs(v), 1)), 0), ed = rawAt(A, m, 0) !== rawAt(st.A.orig, m, 0);
   return `<label class="mval${ed ? " edt" : ""}"><span><b>${esc(m.p)}</b><small>${esc(m.n)} · stock ${fx(sv, d)}${m.u ? " " + esc(m.u) : ""}</small></span><span class="mvin"><input data-scalar="${m.n}" value="${fx(v, d)}" inputmode="decimal" aria-label="${esc(m.p)}"><i>${esc(m.u || "")}</i></span></label>`;
  }).join("")}</div>`;
  if (md.maps) body += `<div class="row mmaps">${md.maps.filter(n => BY[n]).map(n => `<button class="chip" data-open="${n}" title="${esc(BY[n].t)}"><span class="ms" aria-hidden="true">grid_on</span>${esc(BY[n].p)}</button>`).join("")}</div>`;
  if (md.type === "switch") {
   const on = modState(md);
   body += `<div class="mcw">${md.cw.map(scalar).filter(Boolean).map(m => `<span class="tag">${esc(m.n)} = ${rawAt(A, m, 0)} <small>(stock ${rawAt(STOCK, m, 0)})</small></span>`).join("")}</div>
    <label class="switch"><input type="checkbox" data-switch="${md.id}"${on ? " checked" : ""}><span></span>${on ? "On: these checks are off" : "Off: the ECU checks as stock"}</label>`;
  }
  if (md.type === "patch") body += `<label class="switch dis"><input type="checkbox" disabled><span></span>Not available for software ${esc(st.A.sw || "")} yet</label>`;
  if (md.note) body += `<p class="muted">${esc(md.note)}</p>`;
  if (md.legal) body += `<p class="mlegal"><span class="ms" aria-hidden="true">gavel</span>Turning off emissions checks isn't road-legal in many countries. Check local rules first.</p>`;
  return `<article class="card mod${md.type === "patch" || md.type === "soon" ? " patch" : ""}${md.type === "wizard" ? " wide" : ""}"><div class="mhead"><span class="ms mic" aria-hidden="true">${md.icon}</span><h3>${esc(md.name)}</h3>${badge}</div><p class="muted">${esc(md.what)}</p>${body}</article>`;
 }).join("");
}
function showSub(s) {
 st.sub = s === "mods" ? "mods" : "maps";
 document.querySelectorAll("[data-sub]").forEach(b => b.setAttribute("aria-pressed", b.dataset.sub === st.sub));
 $("#sec-tune .app").hidden = st.sub !== "maps";
 $("#mods").hidden = st.sub !== "mods";
 if (st.sub === "mods") renderMods(); else refresh();
}
$("#sec-tune .subtabs").addEventListener("click", e => { const b = e.target.closest("[data-sub]"); if (b) showSub(b.dataset.sub); });
$("#modlist").addEventListener("change", e => {
 const inp = e.target.closest("[data-scalar]");
 if (inp) {
  const m = BY[inp.dataset.scalar], x = parseFloat(String(inp.value).replace(",", "."));
  if (!Number.isFinite(x)) { snack("Type a number."); renderMods(); return; }
  commit(m, [0], [rawAt(st.A.bytes, m, 0)], [toRaw(m, x)]);
  renderMods();
  return;
 }
 const sw = e.target.closest("[data-switch]");
 if (sw) {
  const md = MODS.find(x => x.id === sw.dataset.switch);
  for (const m of md.cw.map(scalar).filter(Boolean)) commit(m, [0], [rawAt(st.A.bytes, m, 0)], [sw.checked ? 0 : rawAt(STOCK, m, 0)]);
  renderMods();
 }
});
$("#modlist").addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) { showSub("maps"); go(b.dataset.open); scrollTo(0, 0); } });

/* Injectors and engine size: KRKTE = fuel for a full cylinder at λ 1, per % of load, over injector flow. */
const HW_KEY = "me7ai-hw";
let hw = {disp: 1.781, cyl: 4, cc: 630, rated: 3, fp: 3, dens: 0.71, fuel: "petrol", eth: 0, ron: 98};
try { Object.assign(hw, JSON.parse(localStorage.getItem(HW_KEY) || "{}")); } catch (e) {}
const AIR = 1.2929; // g/l, air at 0 °C and 1013 hPa, as ME7 relative load is defined
// Stoichiometric air-fuel ratios and densities (g/cc) of petrol and ethanol.
const AFR_P = 14.7, AFR_E = 9.0, RHO_P = 0.745, RHO_E = 0.789;
/** Blend of petrol with `eth` % ethanol by volume: its stoichiometric AFR and how much denser it is than petrol. */
function blend(eth) {
 const x = Math.min(100, Math.max(0, eth)) / 100, mp = (1 - x) * RHO_P, me = x * RHO_E;
 return {afr: (mp * AFR_P + me * AFR_E) / (mp + me), dens: (mp + me) / RHO_P};
}
function krkteFor(h) {
 const flow = h.cc * Math.sqrt(h.fp / h.rated);  // cc/min at the system's fuel pressure
 const b = blend(h.fuel === "lpg" ? 0 : h.eth);  // on LPG the ECU still meters petrol
 const fuelPerPct = (AIR * (h.disp / h.cyl)) / b.afr / 100; // g of fuel per 1 % load at λ 1
 return {flow, b, k: fuelPerPct / ((flow * h.dens * b.dens) / 60000)};
}
/** The most load the injectors can feed at 85 % duty and full-load λ 0.82, at the rev limit and wherever the load limit asks for more. */
function injHeadroom(k) {
 const L = BY.LDRXN, NM = BY.NMAX;
 const nmax = NM ? phys(NM, rawAt(st.A.bytes, NM, 0)) : 6800;
 const cap = n => (0.85 * (120000 / n) * 0.82) / k;
 let over = null;
 if (L && L.x) {
  const rl = vals(st.A.bytes, L), rpm = axis(st.A.bytes, L, "x").v;
  rpm.forEach((n, i) => { if (n > 0 && n <= nmax && rl[i] > cap(n) && !over) over = {rpm: n, ask: rl[i], cap: cap(n)}; });
 }
 return {nmax, atMax: cap(nmax), over};
}
function injWizard() {
 const m = BY.KRKTE;
 if (!m) return "";
 const f = (k, lab, unit, step) => `<label class="sl">${lab}<span class="mvin"><input data-hw="${k}" value="${hw[k]}" inputmode="decimal" step="${step}"><i>${unit}</i></span></label>`;
 const sel = (k, lab, opts) => `<label class="sl">${lab}<select class="sel" data-hw="${k}">${opts.map(([v, t]) => `<option value="${v}"${String(hw[k]) === String(v) ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
 return `<div class="hwgrid">
  ${f("disp", "Engine size", "litres", 0.001)}${f("cyl", "Cylinders", "", 1)}
  ${f("cc", "Injector flow", "cc/min", 1)}${f("rated", "Flow rated at", "bar", 0.1)}
  ${f("fp", "Fuel pressure over manifold", "bar", 0.1)}${f("dens", "Petrol density (as rated)", "g/cc", 0.01)}
  ${sel("fuel", "Runs on", [["petrol", "Petrol"], ["lpg", "Petrol and LPG (gas conversion)"]])}
  ${f("eth", "Ethanol in the fuel", "% (E10 = 10)", 1)}
  ${sel("ron", "Octane you fill with", [[95, "RON 95"], [98, "RON 98"], [100, "RON 100 / 102"], [105, "E85 (about RON 105)"]])}
 </div><div class="hwout" id="hwout">${hwOut()}</div>
 <div class="row"><button class="btn fill" id="hwapply"><span class="ms" aria-hidden="true">done</span>Write KRKTE</button></div>`;
}
function hwOut() {
 const m = BY.KRKTE, cur = phys(m, rawAt(st.A.bytes, m, 0)), stock = phys(m, rawAt(STOCK, m, 0));
 const {flow, b, k} = krkteFor(hw);
 if (!Number.isFinite(k) || k <= 0) return `<p class="muted">Fill in every field with a positive number.</p>`;
 const newv = phys(m, toRaw(m, k)), d = ((newv - cur) / cur) * 100;
 const implied = (hw.cc * k) / cur; // what injector size the file's current KRKTE implies, for this setup
 const more = ((AFR_P / b.afr) / b.dens - 1) * 100; // fuel volume vs pure petrol
 const hr = injHeadroom(k);
 const eth = hw.fuel === "lpg" ? 0 : hw.eth;
 const notes = [];
 if (hw.fuel === "lpg") notes.push(`<b>LPG:</b> set KRKTE for petrol as usual. ME7 doesn't know when it's on gas: the LPG controller reads the petrol injection times and works out the gas from them, so the gas side is calibrated in the LPG controller's software until fuel trims stay near zero on both fuels. Ignition stays on the petrol maps, so any timing change for gas is done by the LPG system's timing advancer, if it has one.`);
 if (eth >= 20) notes.push(`<b>Ethanol ${fx(eth, 0)} %:</b> KRKTE covers fuelling once the engine is warm. Cold starts and warm-up need more enrichment as well, in maps @@NAME@@ hasn't decoded yet. ME7 has no ethanol sensor, so this works for one fixed blend: the fuel trims only stretch about 25 %, not between petrol and E85.`);
 else if (eth > 0) notes.push(`Pump fuel with up to 10 % ethanol is what ME7 is built for; the fuel trims absorb the difference, so writing it here is optional.`);
 notes.push(`<b>Octane</b> doesn't change fuelling. It sets how much ignition advance the engine tolerates: on lower octane ME7's knock control pulls timing and power drops. Write the timing maps (KFZW) for the lowest octane you'll fill with${hw.ron >= 105 ? ". E85's extra power comes from advancing timing, which it tolerates, and from its cooling" : ""}.`);
 return `<div class="hwrow"><span>Injector flow at your fuel pressure</span><b>${fx(flow, 0)} cc/min</b></div>
  ${eth > 0 ? `<div class="hwrow"><span>Stoichiometric AFR of the blend</span><b>${fx(b.afr, 2)} <small>(petrol 14.7)</small></b></div><div class="hwrow"><span>Fuel volume needed</span><b>${more >= 0 ? "+" : ""}${fx(more, 1)} % <small>vs petrol</small></b></div>` : ""}
  <div class="hwrow"><span>KRKTE for this setup</span><b>${fx(newv, 5)} ms/%</b></div>
  <div class="hwrow"><span>KRKTE in this file now</span><b>${fx(cur, 5)} ms/% <small>(stock ${fx(stock, 5)})</small></b></div>
  <div class="hwrow ${Math.abs(d) > 5 ? "big" : ""}"><span>Change</span><b>${d > 0 ? "+" : ""}${fx(d, 1)} %</b></div>
  <div class="hwrow"><span>Most load the injectors can feed at the rev limit</span><b>${Math.floor(hr.atMax)} % <small>at ${fx(hr.nmax, 0)} rpm</small></b></div>
  ${hr.over ? `<p class="muted">The load limit (LDRXN) allows more from ${fx(hr.over.rpm, 0)} rpm (${fx(hr.over.ask, 0)} % against ${Math.floor(hr.over.cap)} %). That only matters if the turbo actually gets there, so check the highest load (rl_w) in a full-throttle log; if it does, the injectors need more size or pressure, or the load limit comes down at those rpm.</p>` : ""}
  <p class="muted">The current value matches about ${fx(implied, 0)} cc/min injectors with this engine and fuel. Fuelling changes by the same percentage as KRKTE, so check λ in a log after writing it. Injector headroom assumes 85 % duty and λ 0.82 at full load, and leaves out the injectors' dead time, so the real figure is a little lower.</p>
  ${notes.map(n => `<p class="muted">${n}</p>`).join("")}`;
}
$("#modlist").addEventListener("input", e => {
 const i = e.target.closest("[data-hw]");
 if (!i) return;
 if (i.tagName === "SELECT") hw[i.dataset.hw] = isNaN(Number(i.value)) ? i.value : Number(i.value);
 else { const x = parseFloat(String(i.value).replace(",", ".")); if (Number.isFinite(x)) hw[i.dataset.hw] = x; }
 try { localStorage.setItem(HW_KEY, JSON.stringify(hw)); } catch (err) {}
 $("#hwout").innerHTML = hwOut();
});
$("#modlist").addEventListener("click", e => {
 if (!e.target.closest("#hwapply")) return;
 const m = BY.KRKTE, {k} = krkteFor(hw);
 if (!Number.isFinite(k) || k <= 0) { snack("Fill in every field first."); return; }
 commit(m, [0], [rawAt(st.A.bytes, m, 0)], [toRaw(m, k)]);
 renderMods();
});

/* MAP sensor: the ECU reads boost as DSLGRAD × U + DSLOFS, held in 1/25.6 hPa and clamped at 65535.
   The routine and the Bosch figures are documented in tools/build_editor.py. */
const SNS_KEY = "me7ai-sensor";
let sns = {pick: "", p1: 20, u1: 0.4, p2: 300, u2: 4.65};
try { Object.assign(sns, JSON.parse(localStorage.getItem(SNS_KEY) || "{}")); } catch (e) {}
const SNS = DEF.sensors || [], SC = DEF.sensor;
const snsLinear = (s, u) => s.gain * u + s.offset;
const snsReads = (s, u) => Math.min(SC.max_hPa, Math.max(0, snsLinear(s, u)));
function snsNow(b) {
 const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), rawGain = dv.getUint16(SC.gain, true), rawOffset = dv.getInt16(SC.offset, true);
 return {gain: rawGain / 64, offset: rawOffset / 25.6, rawGain, rawOffset};
}
function snsFor(c) {
 if (!(c.p2 > c.p1 && c.p1 >= 0)) return {err: "The second pressure must be higher than the first."};
 if (!(c.u2 > c.u1 && c.u1 >= 0 && c.u2 <= 5)) return {err: "The voltages must rise with pressure and stay within 0 to 5 V."};
 const gain = ((c.p2 - c.p1) * 10) / (c.u2 - c.u1), offset = c.p1 * 10 - gain * c.u1;
 const rawGain = Math.round(gain * 64), rawOffset = Math.round(offset * 25.6);
 if (rawGain < 1 || rawGain > 0xffff) return {err: `That needs a gain of ${fx(gain, 1)} hPa/V; DSLGRAD holds up to 1023.98 hPa/V.`};
 if (rawOffset < -0x8000 || rawOffset > 0x7fff) return {err: `That needs an offset of ${fx(offset, 1)} hPa; DSLOFS holds −1280 to +1280 hPa.`};
 return {gain: rawGain / 64, offset: rawOffset / 25.6, rawGain, rawOffset};
}
const snsMatch = s => SNS.filter(x => Math.abs(snsLinear(s, x.u1) - x.p1 * 10) <= 10 && Math.abs(snsLinear(s, x.u2) - x.p2 * 10) <= 10);
/** The built-in stock image is 1037362999; an opened file must have the same conversion routine at the same place. */
function snsRoutine() {
 if (!st.A.full) return true;
 return SC.code.every(([a, hex]) => Array.from(st.A.bytes.subarray(a, a + hex.length / 2), x => x.toString(16).padStart(2, "0")).join("").toUpperCase() === hex);
}
function snsCurve() {
 const x = SNS.find(s => s.pn === sns.pick);
 return x ? {curve: x, sensor: x} : sns.pick === "other" ? {curve: {p1: sns.p1, u1: sns.u1, p2: sns.p2, u2: sns.u2}, sensor: null} : null;
}
function sensorWizard() {
 if (!SC || !BY.DSLGRAD) return "";
 if (!snsRoutine()) return `<p class="muted">This file doesn't have the sensor conversion routine @@NAME@@ checked in software 1037362999 and 1037360314, so DSLGRAD may sit elsewhere in ${esc(st.A.sw || "it")}. Nothing here will change it.</p>`;
 const opt = (v, t) => `<option value="${esc(v)}"${sns.pick === v ? " selected" : ""}>${esc(t)}</option>`;
 const num = (k, lab, unit) => `<label class="sl">${lab}<span class="mvin"><input data-sns="${k}" value="${sns[k]}" inputmode="decimal"><i>${unit}</i></span></label>`;
 return `<div class="hwgrid">
  <label class="sl slw">Sensor fitted<select class="sel" data-sns="pick">${opt("", "Choose…")}${SNS.map(x => opt(x.pn, `${x.pn} · ${fx(x.p2 / 100, 1)} bar (${x.p1}–${x.p2} kPa)${x.temp ? " · air temp" : ""}`)).join("")}${opt("other", "Another sensor, from its data sheet")}</select></label>
  ${sns.pick === "other" ? num("p1", "Low pressure", "kPa abs") + num("u1", "Output there", "V") + num("p2", "High pressure", "kPa abs") + num("u2", "Output there", "V") : ""}
 </div><div class="hwout" id="snsout">${snsOut()}</div>
 <div class="row"><button class="btn fill" id="snsapply"${snsCurve() ? "" : " disabled"}><span class="ms" aria-hidden="true">done</span>Write DSLGRAD and DSLOFS</button></div>`;
}
function snsOut() {
 const now = snsNow(st.A.bytes), mt = snsMatch(now), pick = snsCurve(), top = SC.max_hPa;
 const rows = [`<div class="hwrow"><span>This file reads</span><b>${fx(snsReads(now, 0.4), 0)} hPa at 0.40 V, ${fx(snsReads(now, 4.65), 0)} hPa at 4.65 V</b></div>`,
  `<div class="hwrow"><span>Which is</span><b>${mt.length ? (mt[0].p2 === 250 ? "a 2.5 bar sensor, as stock" : `the ${esc(mt[0].pn)}`) + ` <small>(${mt[0].p1}–${mt[0].p2} kPa)</small>` : "none of the listed sensors"}</b></div>`];
 const notes = [`<b>Limit:</b> this software can't hold boost above ${fx(top, 0)} hPa absolute (about ${fx((top - 1013) / 1000, 2)} bar over sea-level air), whatever sensor is fitted; higher boost reads as ${fx(top, 0)} hPa. The stock 2.5 bar sensor already reads up to about there, so a bigger sensor only helps once that limit is lifted, which takes a code change @@NAME@@ doesn't have yet.`];
 if (pick) {
  const s = snsFor(pick.curve);
  if (s.err) rows.push(`<p class="muted">${esc(s.err)}</p>`);
  else {
   const capped = pick.curve.p2 * 10 > top;
   rows.push(`<div class="hwrow"><span>DSLGRAD</span><b>${fx(now.gain, 2)} → ${fx(s.gain, 2)} hPa/V</b></div>`,
    `<div class="hwrow"><span>DSLOFS</span><b>${fx(now.offset, 2)} → ${fx(s.offset, 2)} hPa</b></div>`,
    `<div class="hwrow${capped ? " big" : ""}"><span>The ECU will read</span><b>${pick.curve.p1 * 10} to ${fx(Math.min(pick.curve.p2 * 10, top), 0)} hPa${capped ? ` <small>(sensor to ${pick.curve.p2 * 10})</small>` : ""}</b></div>`,
    `<div class="hwrow"><span>Source</span><b><small>${pick.sensor ? `Bosch catalogue “Pressure sensors”, ${esc(pick.sensor.src)}` : "your data sheet"}</small></b></div>`);
   if (capped) notes.push(`This sensor reads to ${pick.curve.p2 * 10} hPa, but the ECU stops at ${fx(top, 0)} hPa: keep requested boost below that (LDRXN, KFLDHBN).`);
   if (pick.curve.p1 > 20) notes.push(`It reads nothing below ${fx(pick.curve.p1 * 10, 0)} hPa absolute: check the place it's fitted never goes lower (an intake manifold at idle does).`);
   if (pick.sensor && !pick.sensor.temp) notes.push("This sensor has no air temperature element, so intake air temperature needs its own sensor.");
   if (pick.sensor && pick.sensor.temp) notes.push("Its air temperature element isn't rescaled by this. After fitting it, compare intake air temperature with the outside temperature on a cold engine.");
   if (!pick.sensor) notes.push("Use the two end points printed on the sensor's data sheet, at a 5 V supply, in kPa absolute.");
  }
 }
 notes.push("On a MAF-less tune the ECU works out airflow from this pressure, so fuelling follows it: log λ after changing the sensor or its scaling.");
 return rows.join("") + notes.map(n => `<p class="muted">${n}</p>`).join("");
}
$("#modlist").addEventListener("input", e => {
 const i = e.target.closest("[data-sns]");
 if (!i) return;
 if (i.tagName === "SELECT") sns.pick = i.value;
 else { const x = parseFloat(String(i.value).replace(",", ".")); if (Number.isFinite(x)) sns[i.dataset.sns] = x; }
 try { localStorage.setItem(SNS_KEY, JSON.stringify(sns)); } catch (err) {}
 if (i.tagName === "SELECT") renderMods(); else $("#snsout").innerHTML = snsOut();
});
$("#modlist").addEventListener("click", e => {
 if (!e.target.closest("#snsapply")) return;
 const pick = snsCurve(), s = pick && snsFor(pick.curve);
 if (!s || s.err) { snack(s ? s.err : "Choose the sensor first."); return; }
 const now = snsNow(st.A.bytes);
 if (now.rawGain === s.rawGain && now.rawOffset === s.rawOffset) { snack("The file already has this sensor's scaling."); return; }
 commit(BY.DSLGRAD, [0], [now.rawGain], [s.rawGain]);
 commit(BY.DSLOFS, [0], [rawAt(st.A.bytes, BY.DSLOFS, 0)], [s.rawOffset]);
 renderMods();
 snack(`Sensor scaling written: DSLGRAD ${fx(s.gain, 2)} hPa/V, DSLOFS ${fx(s.offset, 2)} hPa.`);
});
