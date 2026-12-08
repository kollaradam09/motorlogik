/* ---------- Tune → Mods ---------- */
// "maps" mods are adjusted through their values and maps; "switch" mods set codewords;
// "patch" mods need code ported to the software version, so they stay off until then.
const MODS = [
 {id: "inj", name: "Injectors and engine size", type: "wizard", icon: "water_drop",
  what: "Works out the injector constant KRKTE from engine size and injector flow, the way ME7 defines it, then writes it. Do this whenever injectors or displacement change.",
  maps: ["TVUB"], note: "Dead times (TVUB) come from the injector's data sheet: open the map and enter them by battery voltage."},
 {id: "mapsensor", name: "MAP sensor upgrade", type: "soon", icon: "speed",
  what: "Pick the sensor you fitted by its Bosch part number, and ME7 AI sets the sensor scaling (DSLGRAD and DSLOFS) and lifts the limits that would cap boost.",
  note: "Coming: the gain DSLGRAD still has to be located in this software, and each sensor's figures checked against its Bosch data sheet before they go in."},
 {id: "revlim", name: "Rev limiter", type: "maps", icon: "speed",
  what: "Where the engine cuts out, and the raised limit for warm engines and low speeds.",
  values: ["NMAX", "NMAXOG", "DNMAXH", "TNMXH", "ITNMXH", "VNMX", "TMOTNMX"]},
 {id: "boost", name: "Boost limits", type: "maps", icon: "air",
  what: "The ceilings on load and boost, and the overboost fault threshold. Raise them together, in small steps, while logging.",
  values: ["DSLOFS", "PSSOLPGRD", "PSSOLNGRD"], maps: ["LDRXN", "KFLDHBN", "KFDLULS", "KFLDIMX", "KFLDRL"],
  note: "Over about 2.5 bar absolute you need a 3- or 4-bar MAP sensor and its scaling. ME7 AI knows the offset (DSLOFS) but not yet the gain (DSLGRAD)."},
 {id: "mafless", name: "MAF-less (speed-density)", type: "maps", icon: "compress",
  what: "Runs fuelling from manifold pressure instead of the MAF. Your test-2 tune already does this.",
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
  if (md.type === "wizard") body += injWizard();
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

/* Injectors and engine size: KRKTE = air in a full cylinder at λ 1, per % of load, over injector flow. */
const HW_KEY = "me7ai-hw";
let hw = {disp: 1.781, cyl: 4, cc: 630, rated: 3, fp: 3, dens: 0.71};
try { Object.assign(hw, JSON.parse(localStorage.getItem(HW_KEY) || "{}")); } catch (e) {}
const AIR = 1.2929; // g/l, air at 0 °C and 1013 hPa, as ME7 relative load is defined
function krkteFor(h) {
 const flow = h.cc * Math.sqrt(h.fp / h.rated);       // cc/min at the system's fuel pressure
 const fuelPerPct = (AIR * (h.disp / h.cyl)) / 14.7 / 100; // g of fuel per 1 % load at λ 1
 return {flow, k: fuelPerPct / ((flow * h.dens) / 60000)};
}
function injWizard() {
 const m = BY.KRKTE;
 if (!m) return "";
 const f = (k, lab, unit, step) => `<label class="sl">${lab}<span class="mvin"><input data-hw="${k}" value="${hw[k]}" inputmode="decimal" step="${step}"><i>${unit}</i></span></label>`;
 return `<div class="hwgrid">
  ${f("disp", "Engine size", "litres", 0.001)}${f("cyl", "Cylinders", "", 1)}
  ${f("cc", "Injector flow", "cc/min", 1)}${f("rated", "Flow rated at", "bar", 0.1)}
  ${f("fp", "Fuel pressure over manifold", "bar", 0.1)}${f("dens", "Fuel density", "g/cc", 0.01)}
 </div><div class="hwout" id="hwout">${hwOut()}</div>
 <div class="row"><button class="btn fill" id="hwapply"><span class="ms" aria-hidden="true">done</span>Write KRKTE</button></div>`;
}
function hwOut() {
 const m = BY.KRKTE, cur = phys(m, rawAt(st.A.bytes, m, 0)), stock = phys(m, rawAt(STOCK, m, 0));
 const {flow, k} = krkteFor(hw);
 if (!Number.isFinite(k) || k <= 0) return `<p class="muted">Fill in every field with a positive number.</p>`;
 const newv = phys(m, toRaw(m, k)), d = ((newv - cur) / cur) * 100;
 // What flow the file's current KRKTE implies for this engine size: a sanity check against the tuner's choice.
 const implied = (hw.cc * k) / cur;
 return `<div class="hwrow"><span>Injector flow at your fuel pressure</span><b>${fx(flow, 0)} cc/min</b></div>
  <div class="hwrow"><span>KRKTE for this setup</span><b>${fx(newv, 5)} ms/%</b></div>
  <div class="hwrow"><span>KRKTE in this file now</span><b>${fx(cur, 5)} ms/% <small>(stock ${fx(stock, 5)})</small></b></div>
  <div class="hwrow ${Math.abs(d) > 5 ? "big" : ""}"><span>Change</span><b>${d > 0 ? "+" : ""}${fx(d, 1)} %</b></div>
  <p class="muted">The current value matches about ${fx(implied, 0)} cc/min injectors on a ${fx(hw.disp, 3)} litre engine. Fuelling changes by the same percentage as KRKTE, so check λ in a log after writing it.</p>`;
}
$("#modlist").addEventListener("input", e => {
 const i = e.target.closest("[data-hw]");
 if (!i) return;
 const x = parseFloat(String(i.value).replace(",", "."));
 if (Number.isFinite(x)) { hw[i.dataset.hw] = x; try { localStorage.setItem(HW_KEY, JSON.stringify(hw)); } catch (err) {} }
 $("#hwout").innerHTML = hwOut();
});
$("#modlist").addEventListener("click", e => {
 if (!e.target.closest("#hwapply")) return;
 const m = BY.KRKTE, {k} = krkteFor(hw);
 if (!Number.isFinite(k) || k <= 0) { snack("Fill in every field first."); return; }
 commit(m, [0], [rawAt(st.A.bytes, m, 0)], [toRaw(m, k)]);
 renderMods();
});
