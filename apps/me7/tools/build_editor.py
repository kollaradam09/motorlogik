"""Builds editor_defs.json: curated map list (category, plain-language help, log channels) + stock calibration bytes.

Usage: python -I build_editor.py defs.json stock.ori editor_defs.json
"""
import base64, json, sys

defs = {d["name"]: d for d in json.load(open(sys.argv[1])) if d.get("found") and d.get("name")}
stock = open(sys.argv[2], "rb").read()

RPM = ["nmot_w", "nmot", "nmotr"]
LOAD = ["rl_w", "rl"]
PED = ["wped_w", "wped"]
IAT = ["tans", "tans_w"]
ECT = ["tmot", "tmot_w"]

# name: (category, what it does, how it is tuned / what to watch, x log channels, y log channels, default log value)
C = {
 # Boost
 "LDRXN": ("Boost", "The ceiling on requested engine load (rl, % of a full cylinder) at each rpm. Everything else asks for load; this caps it. On a 1.8T it is the main 'how much power' knob.",
           "Raise in steps of about 10 % and log each step: ignition retard, wastegate duty headroom and lambda. LDRXNZK should stay 10 to 20 % below it.", RPM, None, "rl_w"),
 "LDRXNZK": ("Boost", "The load ceiling used while the knock control sees continuous knock. It is the fallback when fuel quality is poor.",
             "Keep it 10 to 20 % under LDRXN, so bad fuel pulls power back instead of only retarding timing.", RPM, None, "rl_w"),
 "KFLDHBN": ("Boost", "The highest pressure ratio (absolute boost over ambient pressure) the boost control may request, against intake air temperature and rpm. It protects the turbo from overspeeding at altitude.",
             "Tuners raise it so it never limits at sea level. A hybrid K04 can overspeed above roughly 2.4 bar absolute at high rpm, so keep it realistic.", IAT, RPM, "pvdks_w"),
 "KFLDIMX": ("Boost", "The integral (I-term) limit of the boost PID, against boost error and rpm. It should follow the wastegate duty you expect in steady state.",
             "If boost falls short of requested, raise the cells where it falls short. If it overshoots, lower them.", None, RPM, "ldtvm"),
 "KFLDRL": ("Boost", "Linearisation from PID output duty to the duty actually sent to the N75 valve, per rpm. Used to shape the turbo's response or to run boost almost open-loop.",
            "Change it carefully: it applies after the PID, so mistakes give oscillation or overboost.", ["ldtvr_w", "ldtvm"], RPM, "ldtvm"),
 "KFLDRXO": ("Boost", "Extra load allowed during overboost, against intake air temperature and rpm.", "Zero disables overboost. Pair it with TLDOBAN for the duration.", IAT, RPM, "rl_w"),
 "TLDOBAN": ("Boost", "How long overboost may stay active.", "Only matters if KFLDRXO is above zero.", None, None, None),
 "KFDLULS": ("Boost", "How far actual boost may exceed requested boost before the overboost fault (limp mode) sets.",
             "Raise it with big boost increases or PID changes if you get overboost codes. It is a safety net, so don't set it to maximum.", ["pvdks_w", "pvds_w"], RPM, "pvdks_w"),
 "KFVPDKLD": ("Boost", "Maximum pressure ratio across the throttle used by the boost diagnosis.", "Raise only if boost diagnosis faults appear after a boost increase.", ["wdkba", "wdkba_w"], RPM, None),
 "DSLGRAD": ("Boost", "Gain of the boost pressure sensor: hPa per volt of sensor signal. The ECU reads boost as DSLGRAD × voltage + DSLOFS.",
             "Change it only for a different MAP sensor, with DSLOFS, from that sensor's data: use Mods → MAP sensor. A wrong value misreads boost, and on a MAF-less tune it changes fuelling too.", None, None, None),
 "DSLOFS": ("Boost", "Offset of the boost pressure sensor: the pressure the ECU would read at 0 V. With DSLGRAD it turns the sensor voltage into boost pressure.",
            "Change it only with DSLGRAD, for a different MAP sensor (Mods → MAP sensor). Some guides call it a boost-control offset and set it to 0; in this software it is the sensor offset, so that makes every pressure reading higher by the stock offset.", None, None, None),
 "PSSOLPGRD": ("Boost", "Threshold on how fast requested pressure may rise.", "Leave stock unless you are reworking boost transients.", None, None, None),
 "PSSOLNGRD": ("Boost", "Threshold on how fast requested pressure may fall.", "Leave stock.", None, None, None),
 "PSSOLPF": ("Boost", "Threshold on the filtered rising rate of requested pressure.", "Leave stock.", None, None, None),
 # Fuel
 "KRKTE": ("Fuel", "Injector constant: converts the fuel mass the ECU wants into injector open time. It scales all fuelling at once.",
           "New value = stock × (stock injector flow ÷ new flow), corrected for fuel pressure. If the air model is wrong (see KFURL), tuners bend this to hide it, which only works at some loads.", None, None, None),
 "LAMFA": ("Fuel", "Driver-requested lambda against pedal and rpm: the full-throttle enrichment target.",
           "Around 0.78 to 0.82 at full boost on 98 octane for a K04. Leaner saves fuel but raises exhaust temperature and knock.", PED, RPM, "lamsoni_w"),
 "FKKVS": ("Fuel", "Fuel correction factor against injection time and rpm. It corrects injector non-linearity and fuel-system effects.",
           "Keep it near 1.0. Big corrections here usually mean KRKTE or TVUB is wrong.", ["te_w", "ti_w", "ti_b1"], RPM, "fr_w"),
 "TVUB": ("Fuel", "Injector dead time (opening delay) against battery voltage.", "Must match the injectors. Wrong dead time shows as lean or rich idle and cruise with correct full throttle.", None, None, None),
 "MLHFM": ("Air model", "MAF linearisation: sensor voltage to air mass. 512 points, one per voltage step.", "Not used for load on a MAF-less tune. Rescale it only for a different MAF housing.", None, None, None),
 "MLOFS": ("Air model", "MAF air-mass offset.", "Leave stock.", None, None, None),
 "KFKHFM": ("Air model", "MAF correction against load and rpm.", "Used to fine-tune MAF readings. Not used for load on a MAF-less tune.", LOAD, RPM, None),
 "KFURL": ("Air model", "Slope of the speed-density model: converts manifold pressure into load (rl) per rpm and cam position. It is effectively the engine's volumetric efficiency.",
           "Your stroker displaces about 17 % more than the 1.8 this was calibrated for. If this stays stock, the ECU underestimates air, and everything else gets bent to compensate.", RPM, None, "rl_w"),
 "KFPRG": ("Air model", "Residual-gas pressure of the speed-density model: the manifold pressure that counts as zero fresh air, per rpm and cam position.",
           "Tune it together with KFURL from logs: KFURL sets the slope, KFPRG the offset.", RPM, None, "rl_w"),
 "KFMLDMX": ("Air model", "Ceiling on measured air mass against rpm and throttle angle: a plausibility limit.", "Raise it if it clips air mass on a bigger turbo.", RPM, ["wdkba", "wdkba_w"], None),
 "KISRM": ("Air model", "Integrator factor of the intake manifold model (transient response).", "Leave stock.", None, None, None),
 "DPUPS": ("Air model", "Pressure difference for switching the reference pressure before the throttle.", "Leave stock.", None, None, None),
 # Ignition
 "KFZW": ("Ignition", "Base ignition advance against load and rpm, in degrees before TDC. The ECU then subtracts knock retard per cylinder.",
          "Add timing only while logging knock retard per cylinder. Changes near full load are the risky ones; work in 0.75° steps.", LOAD, RPM, "zwout"),
 "KFZW2": ("Ignition", "Second base timing map, used for the other intake cam position (VVT). The ECU switches or blends between KFZW and KFZW2.",
           "Keep it consistent with KFZW. With VVT wired in, both are live.", LOAD, RPM, "zwout"),
 "KFZWOP": ("Ignition", "Optimum (best-torque) ignition angle. The torque model uses it to work out how much torque the actual timing gives. It does not fire the plugs.",
            "Keep it at or above KFZW. If it is too low, the torque model thinks the engine makes more torque than it does.", LOAD, RPM, None),
 "KFZWOP2": ("Ignition", "Optimum ignition angle for the second cam position.", "Mirror the KFZWOP changes.", LOAD, RPM, None),
 # Torque & pedal
 "KFMIRL": ("Torque", "Converts requested torque (mi) into requested load (rl). Its top values must exceed LDRXN, or requested load can never reach the ceiling.",
            "Raise the right-hand columns so they reach LDRXN. Change KFMIOP to match (it is the inverse).", ["misol_w", "mifa_w"], RPM, "rl_w"),
 "KFMIOP": ("Torque", "The inverse of KFMIRL: optimum torque for a given load. Used by the torque model and its limits.", "Keep it the mathematical inverse of KFMIRL, or torque interventions behave oddly.", LOAD, RPM, None),
 "KFPED": ("Torque", "Driver torque request against pedal position and rpm: how the throttle feels.", "Steeper early cells give a sharper pedal. It doesn't add power.", RPM, PED, "rl_w"),
 "MDIMX": ("Torque", "Maximum indicated engine torque.", "Raise it only if logs show torque limiting.", None, None, None),
 "KFMIZUFIL": ("Torque", "Allowed torque near the torque limit, before filtering.", "Opened by tuners so external torque limits (gearbox) don't cut power.", RPM, PED, None),
 "KFMIZUOF": ("Torque", "Allowed torque near the torque limit.", "Same as KFMIZUFIL.", RPM, None, None),
 # Protection
 "TABGBTS": ("Protection", "Modelled exhaust temperature above which component-protection enrichment starts.", "Lowering it makes the ECU enrich earlier (KFLBTS takes over). Raising it removes the safety net.", None, None, None),
 "TABGSS": ("Protection", "Exhaust temperature setpoint for the EGT control.", "Very high values switch EGT control off in practice.", None, None, None),
 "KFLBTS": ("Protection", "Lambda target used while component protection is active, against rpm and load.", "This becomes your real full-load lambda whenever protection is active.", RPM, LOAD, "lamsoni_w"),
 "KFDLBTS": ("Protection", "How much richer than the base target protection may go (delta lambda).", "Leave stock unless you are reworking protection.", RPM, None, None),
 "KFFDLBTS": ("Protection", "Factor for the delta lambda used by component protection.", "Leave stock unless you are reworking protection.", RPM, LOAD, None),
 "FBSTABGM": ("Protection", "Switch for modelled-EGT component protection, per temperature (0 = off, 1 = on).", "Turning it off removes the enrichment safety net.", None, None, None),
 # Limits
 "NMAX": ("Limits", "Rev limiter.", "With a stroker crank, piston speed rises with rpm. Keep it conservative.", None, None, None),
 "NMAXOG": ("Limits", "Raised rev limit, used after the conditions below are met.", "Normally set equal to or just above NMAX.", None, None, None),
 "DNMAXH": ("Limits", "How far past the rev limit the hard fuel cut acts.", "Leave stock.", None, None, None),
 "ITNMXH": ("Limits", "Time below the lower limit before the upper limit activates.", "Leave stock.", None, None, None),
 "TMOTNMX": ("Limits", "Coolant temperature needed before the raised rev limit is allowed.", "Leave stock.", None, None, None),
 "TNMXH": ("Limits", "How long the raised rev limit stays active.", "Leave stock.", None, None, None),
 "VNMX": ("Limits", "Vehicle speed threshold for the raised rev limit.", "Leave stock.", None, None, None),
}
for k in ("NLLM_0_A", "NLLM_1_A", "NLLM_2_A", "NLLM_3_A"):
    C[k] = ("Idle", "Target idle speed against coolant temperature (one curve per operating variant).", "Raise slightly if a big cam or the stroker idles rough.", ECT, None, "nmot_w")
DIAG = {
 "CDHSH": "Codeword for the rear O2 sensor heater diagnosis (0 = off). Decat tunes switch it off.",
 "CDHSVSA": "Codeword for the front O2 heater diagnosis on overrun (0 = off).",
 "CDLSA": "Codeword for the O2 sensor ageing diagnosis.",
 "CIDSHKM2": "Component ID for the one-off rear O2 lean-voltage check (bank 2).",
 "CLALSH": "Fault class of the rear O2 sensor (0 = no fault code or warning light).",
 "CLAHRE": "Fault class of an O2 heater output stage.",
 "CLAHSHE2": "Fault class of the rear O2 heater output stage.",
 "CLAHSH2": "Fault class of the rear O2 heater.",
 "FHOKH": "Minimum altitude factor for catalyst heating.",
 "MSNPCV": "Mass flow through the PCV valve against rpm.",
 "KFDPVL": "Pressure drop across the air filter, used for the evaporative purge model behind the turbo.",
 "KMLTESG": "Constant for the purge mass in the EVAP line at standard conditions.",
 "DLDUVES": "Switch-on threshold for the diverter (recirculation) valve diagnosis.",
}
for k, v in DIAG.items():
    C[k] = ("Diagnostics", v, "Change only to clear a specific fault after a hardware change (decat, rear O2 removed).", None, None, None)

PLAIN = {
 "LDRXN": "Max load (power limit)", "LDRXNZK": "Max load when knocking", "KFLDHBN": "Max boost pressure ratio",
 "KFLDIMX": "Boost PID integral limit", "KFLDRL": "Wastegate duty linearisation", "KFLDRXO": "Overboost extra load",
 "TLDOBAN": "Overboost time", "KFDLULS": "Overboost fault threshold", "KFVPDKLD": "Boost diagnosis pressure ratio",
 "DSLOFS": "MAP sensor offset", "DSLGRAD": "MAP sensor gain", "PSSOLPGRD": "Boost request rise limit", "PSSOLNGRD": "Boost request fall limit",
 "PSSOLPF": "Boost request rise limit (filtered)", "KRKTE": "Injector size constant", "LAMFA": "Full-throttle lambda target",
 "FKKVS": "Fuel system correction", "TVUB": "Injector dead time", "MLHFM": "MAF sensor curve", "MLOFS": "MAF offset",
 "KFKHFM": "MAF correction", "KFURL": "Speed-density slope (VE)", "KFPRG": "Speed-density offset (residual gas)",
 "KFMLDMX": "Max air mass", "KISRM": "Manifold model response", "DPUPS": "Reference pressure switch",
 "KFZW": "Ignition timing", "KFZW2": "Ignition timing, cam variant", "KFZWOP": "Best-torque timing",
 "KFZWOP2": "Best-torque timing, cam variant", "KFMIRL": "Torque to load request", "KFMIOP": "Load to torque (inverse)",
 "KFPED": "Pedal map", "MDIMX": "Max engine torque", "KFMIZUFIL": "Torque limiter, before filter", "KFMIZUOF": "Torque limiter",
 "TABGBTS": "EGT protection start temperature", "TABGSS": "EGT control set point", "KFLBTS": "Protection lambda target",
 "KFDLBTS": "Protection delta lambda", "KFFDLBTS": "Protection delta lambda factor", "FBSTABGM": "EGT protection switch",
 "NMAX": "Rev limiter", "NMAXOG": "Raised rev limiter", "DNMAXH": "Hard fuel cut margin", "ITNMXH": "Raised limiter delay",
 "TMOTNMX": "Raised limiter coolant temperature", "TNMXH": "Raised limiter duration", "VNMX": "Raised limiter speed",
 "NLLM_0_A": "Idle speed 1", "NLLM_1_A": "Idle speed 2", "NLLM_2_A": "Idle speed 3", "NLLM_3_A": "Idle speed 4",
 "CDHSH": "Rear O2 heater check", "CDHSVSA": "Front O2 heater check", "CDLSA": "O2 ageing check", "CIDSHKM2": "Rear O2 lean check",
 "CLALSH": "Rear O2 fault class", "CLAHRE": "O2 heater stage fault class", "CLAHSHE2": "Rear O2 heater stage fault class",
 "CLAHSH2": "Rear O2 heater fault class", "FHOKH": "Catalyst heating altitude factor", "MSNPCV": "PCV valve flow",
 "KFDPVL": "Air filter pressure drop", "KMLTESG": "EVAP purge constant", "DLDUVES": "Diverter valve check threshold",
}

ORDER = ["Boost", "Fuel", "Air model", "Ignition", "Torque", "Protection", "Limits", "Idle", "Diagnostics"]
TITLES = {"DSLOFS": "Boost pressure sensor offset (pressure at 0 V)", "DSLGRAD": "Boost pressure sensor gain",
          "KFPRG": "Residual gas partial pressure (speed density)", "KFURL": "Pressure to load conversion factor (speed density)",
          "KFDPVL": "Air filter pressure drop for purge", "KMLTESG": "Purge line regeneration constant",
          "DLDUVES": "Diverter valve diagnosis threshold", "DPUPS": "Reference pressure switch difference",
          "MSNPCV": "PCV valve mass flow", "FHOKH": "Minimum altitude factor for catalyst heating",
          "PSSOLPGRD": "Positive requested-pressure gradient threshold", "PSSOLNGRD": "Negative requested-pressure gradient threshold",
          "PSSOLPF": "Filtered positive requested-pressure gradient threshold", "KISRM": "Intake manifold model integrator factor",
          "CIDSHKM2": "Rear O2 lean check component ID", "CLALSH": "Rear O2 sensor fault class", "CDHSVSA": "Front O2 heater overrun diagnosis",
          "CDLSA": "O2 sensor ageing diagnosis codeword", "CLAHRE": "O2 heater output stage fault class", "CLAHSHE2": "Rear O2 heater stage fault class",
          "CLAHSH2": "Rear O2 heater fault class", "KFMLDMX": "Maximum air mass", "KFPRG ": ""}

# Maps the WinOLS map pack doesn't list, located in the code of this software.
# DSLGRAD: the routine at 0x617FC reads the sensor's ADC word (10-bit, 0..5 V), shifts it left by 5, multiplies it
# by the word at 0x14ED8 and keeps bits 14..29 of the product, then adds DSLOFS (0x14EDA) and clamps the sum to
# 0..65535 (pressure in 1/25.6 hPa). So pressure = word/64 hPa/V × U + DSLOFS. The stock words (34624, -420) give
# 541.0 hPa/V and -16.4 hPa: 200 hPa at 0.40 V and 2500 hPa at 4.65 V, which is Bosch characteristic curve 1 for a
# 20...250 kPa sensor. 1037360314 has the same routine and words at the same addresses.
EXTRA = {"DSLGRAD": {"title": "Boost pressure sensor gain", "unit": "hPa/V", "addr": 0x14ED8, "nx": 1, "ny": 1, "width": 2,
                     "factor": 0.015625, "offset": 0, "signed": False}}
# The sensor conversion routine, so a file can be checked for it before the sensor scaling is changed.
SENSOR_CODE = {"gain": 0x14ED8, "offset": 0x14EDA, "max_hPa": 65535 / 25.6,
               "code": [[0x617FC, "F2F5D84EF2F2D88D5C521B25"], [0x61820, "F2F4DA4E"]]}
# Bosch absolute-pressure sensors: measuring range p1...p2 (kPa) and output at p1 and p2 with a 5.0 V supply,
# from Bosch's "Pressure sensors" catalogue pages (Automotive Electrics, 1021En, pp. 34-42). Only parts whose
# characteristic curve is legible there are listed.
SENSORS = [
 {"pn": "0 261 230 042", "p1": 20, "p2": 250, "u1": 0.40, "u2": 4.65, "temp": True, "src": "p. 34 and 36, curve 1"},
 {"pn": "0 281 002 205", "p1": 20, "p2": 250, "u1": 0.40, "u2": 4.65, "temp": True, "src": "p. 41 and 42, curve 1"},
 {"pn": "0 281 002 487", "p1": 20, "p2": 250, "u1": 0.40, "u2": 4.65, "temp": False, "src": "p. 34 and 36, curve 1"},
 {"pn": "0 281 002 137", "p1": 20, "p2": 250, "u1": 0.40, "u2": 4.65, "temp": False, "src": "p. 41 and 42, curve 1"},
 {"pn": "0 281 002 437", "p1": 20, "p2": 300, "u1": 0.40, "u2": 4.65, "temp": True, "src": "p. 34 and 36, curve 1"},
 {"pn": "0 281 002 456", "p1": 50, "p2": 350, "u1": 0.50, "u2": 4.50, "temp": True, "src": "p. 34 and 36, curve 2"},
 {"pn": "0 281 002 257", "p1": 50, "p2": 400, "u1": 0.50, "u2": 4.50, "temp": False, "src": "p. 38 and 39: UA = UV (p/437.5 kPa - 1/70)"},
]

chunks = []
def keep(a, n):
    chunks.append((a, a + n))

out = []
for name, (cat, what, how, lx, ly, val) in C.items():
    d = defs.get(name) or EXTRA[name]
    m = {"n": name, "p": PLAIN[name], "t": (TITLES.get(name) or d["title"]).strip().rstrip("."), "c": cat, "u": d["unit"].strip(),
         "a": d["addr"], "nx": d["nx"], "ny": d["ny"], "w": d["width"], "f": d["factor"], "o": d["offset"] or 0,
         "s": bool(d["signed"]) or name == "DSLOFS", "d": what, "h": how, "v": val}
    keep(d["addr"], d["nx"] * d["ny"] * d["width"])
    for key, short, cand in (("x_axis", "x", lx), ("y_axis", "y", ly)):
        ax = d.get(key)
        ok = ax and ax.get("mono") and name not in ("TVUB",)
        if ok:
            m[short] = {"u": ax["unit"].strip(), "a": ax["addr"], "w": ax["width"], "f": ax["factor"], "o": ax["offset"] or 0, "l": cand or []}
            keep(ax["addr"], (d["nx"] if short == "x" else d["ny"]) * ax["width"])
        elif (short == "x" and d["nx"] > 1) or (short == "y" and d["ny"] > 1):
            m[short] = {"u": "cam position (axis not decoded)" if name in ("KFPRG", "KFURL") else "index", "l": cand or []}
    out.append(m)

out.sort(key=lambda m: (ORDER.index(m["c"]), m["n"]))
# merge byte ranges and embed the stock bytes of every map and axis
chunks.sort()
merged = []
for a, b in chunks:
    if merged and a <= merged[-1][1] + 16:
        merged[-1][1] = max(merged[-1][1], b)
    else:
        merged.append([a, b])
stock_chunks = [[a, base64.b64encode(stock[a:b]).decode()] for a, b in merged]
json.dump({"cats": ORDER, "maps": out, "stock": stock_chunks, "sensor": SENSOR_CODE, "sensors": SENSORS}, open(sys.argv[3], "w"), separators=(",", ":"))
print(len(out), "maps;", sum(b - a for a, b in merged), "stock bytes in", len(merged), "chunks")
