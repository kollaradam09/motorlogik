// me7ai: ME7 AI from the command line, and (with `me7ai mcp`) as an MCP server for Claude.

import { readFileSync } from "node:fs";
import * as path from "node:path";
import * as ops from "../core/ops.js";
import { mapText, CellEdit, MapDef } from "../core/maps.js";
import { readFile } from "node:fs/promises";

const VERSION = (() => { try { return JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")).version as string; } catch { return "?"; } })();

const HELP = `me7ai ${VERSION}: maps, logs and the ECU for Bosch ME7.5, from the command line.

Files
  me7ai info <file.bin>                    part number, software, and which maps ME7 AI found in it
  me7ai maps [category] [--file f.bin]     the maps ME7 AI knows, or the ones found in a file
  me7ai map <file.bin> <MAP>               one map as a table, with its axes
  me7ai diff <a.bin> <b.bin>               which maps differ, and bytes changed outside them
  me7ai set <file.bin> <MAP> <changes> -o <out.bin>
        changes: row,col=value ...  (1-based; one index for one-row maps; a bare value for a single value)
                 or --scale 1.05, --add 2, --set 0
        The input file is never changed. Checksums are not fixed: run ME7Sum before flashing.
  me7ai sensor <file.bin> [<part> | kPa:V,kPa:V] [-o <out.bin>]
                                           MAP sensor scaling (DSLGRAD, DSLOFS): what the file reads now,
                                           what a Bosch part or data-sheet end points need, and with -o, write it
  me7ai log <log.csv>                      summary of a log and what to look at
  me7ai ecu-def <file.bin> [-o out.ecu] [--me7info path]
                                           .ecu logging definition, made by me7info (nyetlabs/me7-logger)

Software ME7 AI hasn't checked: maps are found automatically, and only where independent checks
agree; the rest are left out (info lists them). Add --def <definition> to info, maps, map, diff and
set to use your own definition instead: XDF, WinOLS KP or CSV, A2L or DAMOS (read with xdfkit).

ECU (--port COM3, or --port sim for the simulated ECU)
  me7ai ports                              serial ports; FTDI cables are marked
  me7ai ecu id --port P                    identification
  me7ai ecu dtc --port P [--clear]         fault codes (and clear them)
  me7ai ecu group <n> --port P             a measuring-value group
  me7ai ecu read --port P [-o folder] [--baud 124800]
                                           full flash read to a .bin
  me7ai ecu log --port P [--ecu file.ecu] [--seconds 30] [--sps 10] [-o folder]
                                           log variables to CSV

  me7ai mcp                                run as an MCP server (stdio) for Claude Desktop
  Add --json to any command for machine-readable output.`;

interface Args { pos: string[]; flags: Record<string, string | true> }
function parse(argv: string[]): Args {
  const pos: string[] = [], flags: Record<string, string | true> = {};
  const takesValue = new Set(["o", "out", "port", "baud", "seconds", "sps", "ecu", "me7info", "scale", "add", "set", "def", "file"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const m = a.match(/^--?([a-z0-9-]+)(?:=(.*))?$/i);
    if (m && !/^-?\d/.test(a.slice(1))) {
      const k = m[1];
      if (m[2] != null) flags[k] = m[2];
      else if (takesValue.has(k) && i + 1 < argv.length) flags[k] = argv[++i];
      else flags[k] = true;
    } else pos.push(a);
  }
  return { pos, flags };
}
const need = (v: string | undefined, what: string) => { if (!v) throw new Error(`Missing ${what}. See: me7ai help`); return v; };
const str = (v: string | true | undefined) => (typeof v === "string" ? v : undefined);

function cellEdits(m: MapDef, tokens: string[]): CellEdit[] {
  return tokens.map(t => {
    if (/^-?\d+(\.\d+)?$/.test(t)) {
      if (m.nx * m.ny !== 1) throw new Error(`${m.n} has ${m.nx * m.ny} values: say which, as row,col=value.`);
      return { row: 1, col: 1, value: +t };
    }
    const x = t.match(/^(\d+)(?:,(\d+))?=(-?\d+(?:\.\d+)?)$/);
    if (!x) throw new Error(`Can't read "${t}": write row,col=value (1-based), for example 3,5=180.`);
    if (x[2] != null) return { row: +x[1], col: +x[2], value: +x[3] };
    if (m.ny === 1) return { row: 1, col: +x[1], value: +x[3] };
    if (m.nx === 1) return { row: +x[1], col: 1, value: +x[3] };
    throw new Error(`${m.n} has ${m.ny} rows and ${m.nx} columns: write row,col=value.`);
  });
}

const fmt = (v: number, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toString() : "–");

async function main(argv: string[]): Promise<number> {
  const { pos, flags } = parse(argv), json = !!flags.json, out = (o: unknown, text: string) => console.log(json ? JSON.stringify(o, null, 2) : text);
  const [cmd, ...rest] = pos;
  if (!cmd || cmd === "help" || flags.help || flags.h) { console.log(HELP); return cmd || flags.help || flags.h ? 0 : 2; }
  if (cmd === "version" || flags.version || flags.v) { console.log(VERSION); return 0; }
  const port = str(flags.port) ?? "", trace = flags.trace ? (l: string) => console.error(l) : undefined;

  switch (cmd) {
    case "mcp": { const { serve } = await import("./mcp.js"); await serve(VERSION); return 0; }
    case "info": {
      const r = await ops.info(need(rest[0], "the .bin file"), str(flags.def));
      const miss = r.maps.missing.map(x => `    ${x.n.padEnd(10)} ${x.why}`);
      out(r, [`${path.basename(r.file)}`, `  Part number  ${r.partNumber || "not found"}`, `  Software     ${r.software || "not found"}`, `  Maps         ${r.maps.found}${r.maps.source === "auto" ? ` found automatically (${r.maps.auto.length})` : r.maps.source === "imported" ? " from " + r.maps.definition : " (checked)"}`,
        `  ${r.note}`, ...(miss.length ? ["  Left out:", ...miss] : [])].join("\n"));
      return 0;
    }
    case "maps": {
      const r = await ops.listMaps(rest[0], str(flags.file), str(flags.def));
      out(r, r.map(m => `${m.name.padEnd(10)} ${m.category.padEnd(11)} ${m.size.padStart(5)}  ${m.title}${m.unit ? ` (${m.unit})` : ""}${m.auto ? "  [auto]" : ""}`).join("\n"));
      return 0;
    }
    case "map": {
      const r = await ops.getMap(need(rest[0], "the .bin file"), need(rest[1], "the map name"), str(flags.def));
      out(r, `${mapText(r)}\n\n${r.description}\nTip: ${r.advice}${"caution" in r ? `\nCaution: ${r.caution} (${r.foundBy})` : ""}`);
      return 0;
    }
    case "diff": {
      const r = await ops.compareFiles(need(rest[0], "the first .bin"), need(rest[1], "the second .bin"), str(flags.def));
      const lines = [`${path.basename(r.a.file)} (${r.a.software}) → ${path.basename(r.b.file)} (${r.b.software})`];
      if (!r.maps.length) lines.push("  No known map differs.");
      for (const m of r.maps) lines.push(`  ${m.name.padEnd(10)} ${String(m.cells).padStart(4)}/${String(m.total).padEnd(4)} cells, largest change ${fmt(m.maxChange, 3)} ${m.unit}  ${m.title}`);
      lines.push(`  ${r.bytes.bytes} bytes differ in ${r.bytes.ranges} place${r.bytes.ranges === 1 ? "" : "s"}; ${r.bytes.outsideMaps} of them outside the known maps${r.bytes.outsideMaps ? " (checksums, code, or maps ME7 AI doesn't list)" : ""}.`);
      if (r.note) lines.push("  " + r.note);
      out(r, lines.join("\n"));
      return 0;
    }
    case "set": {
      const input = need(rest[0], "the .bin file"), m = await ops.mapFor(input, need(rest[1], "the map name"), str(flags.def)), output = need(str(flags.o) ?? str(flags.out), "-o <out.bin>");
      const change: ops.Change = { map: m.n };
      if (flags.scale != null) change.scale = +str(flags.scale)!;
      else if (flags.add != null) change.add = +str(flags.add)!;
      else if (flags.set != null) change.set = +str(flags.set)!;
      else change.cells = cellEdits(m, rest.slice(2));
      if (!change.cells?.length && change.scale == null && change.add == null && change.set == null) throw new Error("Say what to change: row,col=value, or --scale, --add or --set.");
      const r = await ops.editFile(input, output, [change], str(flags.def));
      const ch = r.results[0].changed;
      out(r, [`${m.n}: ${ch.length} cell${ch.length === 1 ? "" : "s"} changed → ${r.output}`,
        ...ch.slice(0, 20).map(c => `  row ${c.row}, col ${c.col}: ${fmt(c.from, 4)} → ${fmt(c.to, 4)}${c.clamped ? "  (clamped to the map's range)" : ""}`),
        ...(ch.length > 20 ? [`  … and ${ch.length - 20} more`] : []), r.warning].join("\n"));
      return 0;
    }
    case "sensor": {
      const file = need(rest[0], "the .bin file"), q = rest[1], output = str(flags.o) ?? str(flags.out);
      const hpa = (x: number) => `${fmt(x, 1)} hPa`;
      if (output) {
        const r = ops.setSensor(file, output, need(q, "the sensor: a Bosch part number, or kPa:V,kPa:V"));
        out(r, [`MAP sensor ${r.sensor} → ${r.output}`,
          `  DSLGRAD ${fmt(r.changed.DSLGRAD.from, 3)} → ${fmt(r.changed.DSLGRAD.to, 3)} hPa/V`,
          `  DSLOFS  ${fmt(r.changed.DSLOFS.from, 3)} → ${fmt(r.changed.DSLOFS.to, 3)} hPa`,
          `  Reads ${hpa(r.range.fromHpa)} to ${hpa(r.range.toHpa)}${r.range.capped ? ` (the sensor goes to ${hpa(r.range.sensorTopHpa)}; the ECU stops there)` : ""}`,
          ...r.notes.map(n => `  ${n}`), r.warning].join("\n"));
        return 0;
      }
      const r = ops.sensorInfo(file, q), n = r.now;
      const lines = [`${path.basename(r.file)} (${r.software})`,
        `  Now     DSLGRAD ${fmt(n.gain, 3)} hPa/V, DSLOFS ${fmt(n.offset, 3)} hPa: reads ${hpa(n.readsAt040V)} at 0.40 V and ${hpa(n.readsAt465V)} at 4.65 V${n.readsAt465V >= r.ecuCeilingHpa ? " (the ECU's limit)" : ""}`,
        `          ${n.matches.length ? `matches ${n.matches.join(", ")}` : "matches none of the listed sensors"}`];
      if (r.plan) {
        const p = r.plan;
        lines.push(`  ${p.sensor}: ${p.curve.p1} to ${p.curve.p2} kPa at ${p.curve.u1} to ${p.curve.u2} V (${p.source})`,
          `  Needs   DSLGRAD ${fmt(p.scaling.gain, 3)} hPa/V, DSLOFS ${fmt(p.scaling.offset, 3)} hPa`,
          `  Reads ${hpa(p.range.fromHpa)} to ${hpa(p.range.toHpa)}${p.range.capped ? ` (the sensor goes to ${hpa(p.range.sensorTopHpa)})` : ""}`,
          `  Write it with: me7ai sensor <file.bin> "${p.sensor === "from data sheet" ? q : p.sensor}" -o <out.bin>`);
      } else {
        lines.push("", "  Bosch sensors ME7 AI knows:");
        for (const x of r.sensors) lines.push(`    ${x.pn}  ${String(x.p1).padStart(3)} to ${x.p2} kPa, ${x.u1.toFixed(2)} to ${x.u2.toFixed(2)} V${x.temp ? ", with air temperature" : ""}`);
      }
      lines.push("", ...r.notes.map(t => `  ${t}`));
      out(r, lines.join("\n"));
      return 0;
    }
    case "log": {
      const r = ops.logSummary(need(rest[0], "the log file"));
      const s = r.stats, row = (k: string, label: string) => (s[k] ? `  ${label.padEnd(18)} ${fmt(s[k].min)} to ${fmt(s[k].max)} ${s[k].unit}` : null);
      const mark = { ok: "ok   ", watch: "watch", problem: "FIX  " };
      out(r, [`${path.basename(r.file)}: ${r.rows} samples over ${fmt(r.seconds, 1)} s (${fmt(r.rate, 1)} a second), ${r.channels.length} variables`,
        row("rpm", "Engine speed"), row("boost", "Boost"), row("load", "Load"), row("lambda", "Lambda"), row("timing", "Timing"),
        row("wastegate", "Wastegate duty"), row("intakeAir", "Intake air"),
        r.wot ? `  Full throttle      ${r.wot.seconds} s, ${r.wot.rpmFrom} to ${r.wot.rpmTo} rpm` : null,
        "", ...r.findings.map(f => `${mark[f.level]} ${f.text}`)].filter(x => x !== null).join("\n"));
      return 0;
    }
    case "ecu-def": {
      const bin = need(rest[0], "the .bin file"), o = str(flags.o) ?? str(flags.out) ?? path.basename(bin).replace(/\.bin$/i, "") + ".ecu";
      const r = await ops.makeEcuDef(bin, o, str(flags.me7info));
      out(r, `Wrote ${r.output}${r.log ? "\n" + r.log : ""}`);
      return 0;
    }
    case "ports": {
      const r = await ops.ports();
      out(r, r.length ? r.map(p => `${p.path.padEnd(8)} ${p.label}${p.ftdi ? "  (FTDI)" : ""}`).join("\n") : "No serial ports. Plug in the cable; FTDI-based KKL cables show up as a COM port.");
      return 0;
    }
    case "ecu": {
      const sub = rest[0];
      if (sub === "id") {
        const r = await ops.withEcu(port, "diag", s => s.identify(), trace);
        out(r, `Part number  ${r.partNumber}\nComponent    ${r.component}\nSoftware     ${r.software || "not reported"}`);
      } else if (sub === "dtc") {
        const r = await ops.withEcu(port, "diag", s => (flags.clear ? s.clearDtcs() : s.readDtcs()), trace);
        out(r, (flags.clear ? "Cleared. Codes still stored:\n" : "") + (r.length ? r.map(d => `${d.code}  ${String(d.vag).padStart(5)}  ${d.text}`).join("\n") : "No fault codes."));
      } else if (sub === "group") {
        const n = +need(rest[1], "the group number");
        const r = await ops.withEcu(port, "diag", s => s.readGroup(n), trace);
        out(r, `Group ${n}${r.info ? ": " + r.info.name : ""}\n` + r.values.map((v, i) => `  ${(r.info?.fields[i] ?? `Field ${i + 1}`).padEnd(28)} ${v.value} ${v.unit}`).join("\n"));
      } else if (sub === "read") {
        const dir = str(flags.o) ?? str(flags.out) ?? ".", baud = +(str(flags.baud) ?? 124800);
        let last = 0;
        const r = await ops.withEcu(port, "read", s => s.readFlash(path.resolve(dir), baud, p => {
          if (json || Date.now() - last < 1000) return;
          last = Date.now();
          process.stderr.write(`\r${Math.floor(p.done / 1024)} of ${Math.floor(p.total / 1024)} KB · ${(p.bytesPerSec / 1024).toFixed(1)} KB/s   `);
        }), trace);
        if (!json) process.stderr.write("\n");
        out(r, `Read complete: ${r.path}\n  ${r.partNumber} · software ${r.software} · ${Math.round(r.seconds)} s${r.matchesEcu ? "" : "\n  The image's identification doesn't match what the ECU reported: check the file before using it."}`);
      } else if (sub === "log") {
        const ecuText = flags.ecu ? await readFile(str(flags.ecu)!, "utf8") : undefined;
        const secs = +(str(flags.seconds) ?? 30), dir = str(flags.o) ?? str(flags.out) ?? ".";
        const r = await ops.withEcu(port, "diag", s => new Promise<{ file: string; names: string[]; missing: string[]; rows: number }>((resolve, reject) => {
          let rows = -3, info: Awaited<ReturnType<typeof s.startLog>> | null = null;
          s.startLog({ ecuText, sps: +(str(flags.sps) ?? 10), dir: path.resolve(dir) }, t => { rows += t.split("\n").length - 1; if (!json) process.stderr.write(`\r${Math.max(0, rows)} samples   `); },
            err => (err ? reject(new Error(err)) : resolve({ ...info!, rows: Math.max(0, rows) })))
            .then(x => { info = x; setTimeout(() => s.stopLog(), secs * 1000); }, reject);
        }), trace);
        if (!json) process.stderr.write("\n");
        out(r, `Logged ${r.rows} samples of ${r.names.length} variables to ${r.file}${r.missing.length ? `\n  Not in the .ecu file: ${r.missing.join(", ")}` : ""}`);
      } else throw new Error("ecu needs id, dtc, group, read or log. See: me7ai help");
      return 0;
    }
    default:
      console.error(`me7ai: no command "${cmd}". See: me7ai help`);
      return 2;
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(`me7ai: ${(e as Error).message}`); process.exitCode = 1; });
}
export { main };
