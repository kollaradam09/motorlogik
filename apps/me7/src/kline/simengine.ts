// The simulated ECU's RAM variables: its own .ecu definition (addresses are made up for the
// simulator, not taken from any real software) and an engine that cruises, does a
// full-throttle pull in 3rd gear, lifts off, and repeats every 24 seconds.

import { parseEcu, toRaw, Measurement } from "./ecufile.js";

export const SIM_ECU = `; @@NAME@@ simulated ECU. Addresses are the simulator's own.
[Version]
Version = 1.20
[Communication]
Connect = SLOW-0x01
LogSpeed = 10400
[Identification]
PartNumber = {8N0906018J  }
SWNumber = {1037360314}
EngineId = {1.8L R4/5VT}
[Measurements]
;Name    , {Alias}               , Address , Size, Bitmask, {Unit}, S, I,           A,  B, {Comment}
nmot_w   , {EngineSpeed}         , 0x380100, 2, 0x0000, {rpm}  , 0, 0,        0.25,  0, {Engine speed}
rl_w     , {EngineLoad}          , 0x380102, 2, 0x0000, {%}    , 0, 0,   0.0234375,  0, {Relative load}
rlsol_w  , {EngineLoadRequested} , 0x380104, 2, 0x0000, {%}    , 0, 0,   0.0234375,  0, {Requested load}
wped_w   , {AcceleratorPedal}    , 0x380106, 2, 0x0000, {%}    , 0, 0,  0.00152590,  0, {Pedal position}
pvdks_w  , {BoostPressure}       , 0x380108, 2, 0x0000, {hPa}  , 0, 0,    0.078125,  0, {Pressure before throttle}
pssol_w  , {BoostRequested}      , 0x38010A, 2, 0x0000, {hPa}  , 0, 0,    0.078125,  0, {Requested boost pressure}
pus_w    , {AmbientPressure}     , 0x38010C, 2, 0x0000, {hPa}  , 0, 0,    0.078125,  0, {Ambient pressure}
lamsoni_w, {Lambda}              , 0x38010E, 2, 0x0000, {-}    , 0, 0, 0.000244141,  0, {Lambda actual}
lamsbg_w , {LambdaTarget}        , 0x380110, 2, 0x0000, {-}    , 0, 0, 0.000244141,  0, {Lambda target}
mshfm_w  , {AirMass}             , 0x380112, 2, 0x0000, {kg/h} , 0, 0,         0.1,  0, {Air mass}
fr_w     , {FuelTrim}            , 0x380114, 2, 0x0000, {-}    , 0, 0, 3.05176e-05,  0, {Lambda control factor}
zwout    , {IgnitionTiming}      , 0x380120, 1, 0x0000, {deg}  , 0, 0,        0.75, 48, {Ignition angle}
dwkrz_0  , {KnockRetard1}        , 0x380121, 1, 0x0000, {deg}  , 0, 0,        0.75,  0, {Knock retard cylinder 1}
dwkrz_1  , {KnockRetard2}        , 0x380122, 1, 0x0000, {deg}  , 0, 0,        0.75,  0, {Knock retard cylinder 2}
dwkrz_2  , {KnockRetard3}        , 0x380123, 1, 0x0000, {deg}  , 0, 0,        0.75,  0, {Knock retard cylinder 3}
dwkrz_3  , {KnockRetard4}        , 0x380124, 1, 0x0000, {deg}  , 0, 0,        0.75,  0, {Knock retard cylinder 4}
wdkba    , {ThrottlePlate}       , 0x380125, 1, 0x0000, {%}    , 0, 0,    0.392157,  0, {Throttle angle}
ldtvm    , {WastegateDuty}       , 0x380126, 1, 0x0000, {%}    , 0, 0,    0.390625,  0, {Wastegate duty}
tans     , {IntakeAirTemp}       , 0x380127, 1, 0x0000, {C}    , 0, 0,        0.75, 48, {Intake air temperature}
tmot     , {CoolantTemp}         , 0x380128, 1, 0x0000, {C}    , 0, 0,        0.75, 48, {Coolant temperature}
ub       , {BatteryVoltage}      , 0x380129, 1, 0x0000, {V}    , 0, 0,      0.0704,  0, {Battery voltage}
vfzg     , {VehicleSpeed}        , 0x38012A, 1, 0x0000, {km/h} , 0, 0,        1.25,  0, {Vehicle speed}
gangi    , {SelectedGear}        , 0x38012B, 1, 0x0000, {gear} , 0, 0,           1,  0, {Gear}
`;

const DEF = parseEcu(SIM_ECU);
const lerp = (a: number, b: number, f: number) => a + (b - a) * Math.min(1, Math.max(0, f));

/** Physical values of every simulated variable at time t (seconds). */
export function engineAt(t: number): Record<string, number> {
  const c = t % 24, wob = Math.sin(t * 9) * 0.5 + Math.sin(t * 23) * 0.3;
  let rpm: number, ped: number, thr: number, rl: number, rls: number, pv: number, ps: number, lam: number, lamT: number, zw: number, wg: number;
  if (c < 5) { // cruise in 3rd
    rpm = 2500 + wob * 10; ped = 18; thr = 12; rl = 45 + wob; rls = 45; pv = 720; ps = 720; lam = 1 + Math.sin(t * 6) * 0.02; lamT = 1; zw = 28; wg = 0;
  } else if (c < 12) { // full throttle pull
    const f = (c - 5) / 7, r = 2500 + 4300 * f;
    rpm = r + wob * 15; ped = 100; thr = 100;
    rls = 185; rl = Math.min(lerp(60, 178, (c - 5) / 1.5), 178 - Math.max(0, r - 4000) / 2800 * 30) + wob;
    ps = r < 3200 ? lerp(1400, 2250, (r - 2500) / 700) : 2250 - Math.max(0, r - 5000) / 1800 * 250;
    pv = Math.min(ps + 40, lerp(800, ps, (c - 5) / 1.8)) + wob * 8;
    lamT = 0.82; lam = 0.83 + Math.sin(t * 5) * 0.008; zw = 4 + f * 10; wg = lerp(78, 55, f);
  } else if (c < 16) { // lift off and coast
    const f = (c - 12) / 4;
    rpm = lerp(6800, 3000, f) + wob * 10; ped = 0; thr = 1; rl = 12; rls = 10; pv = lerp(1600, 320, f * 3); ps = 330; lam = 1; lamT = 1; zw = 10; wg = 0;
  } else { // back to cruise
    const f = (c - 16) / 8;
    rpm = lerp(3000, 2500, f) + wob * 10; ped = 18; thr = 12; rl = 45 + wob; rls = 45; pv = 720; ps = 720; lam = 1 + Math.sin(t * 6) * 0.02; lamT = 1; zw = 28; wg = 0;
  }
  const knock3 = c > 8.5 && c < 9.6 ? 2.25 : 0; // a short burst of retard on cylinder 3 mid-pull
  return {
    nmot_w: rpm, rl_w: rl, rlsol_w: rls, wped_w: ped, pvdks_w: pv, pssol_w: ps, pus_w: 1013, lamsoni_w: lam, lamsbg_w: lamT,
    mshfm_w: (rl / 100) * 1.2929 * 1.05 * (rpm / 60) * 3.6, fr_w: 1.02, zwout: zw,
    dwkrz_0: 0, dwkrz_1: 0, dwkrz_2: knock3, dwkrz_3: 0, wdkba: thr, ldtvm: wg,
    tans: c > 5 && c < 16 ? 31 + Math.min(c - 5, 7) : 30, tmot: 90, ub: 14.1, vfzg: rpm / 40, gangi: 3,
  };
}

/** The simulated RAM: bytes for any range, built from the engine model. */
export function simRam(addr: number, len: number, t: number): Uint8Array {
  const out = new Uint8Array(len), phys = engineAt(t);
  for (const m of DEF.measurements as Measurement[]) {
    if (m.addr + m.size <= addr || m.addr >= addr + len) continue;
    const raw = toRaw(m, phys[m.name] ?? 0), off = m.addr - addr;
    if (off >= 0) out[off] = raw & 0xff;
    if (m.size === 2 && off + 1 >= 0 && off + 1 < len) out[off + 1] = raw >> 8;
  }
  return out;
}
