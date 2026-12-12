// motronicai: Motronic AI from the command line, and (with `motronicai mcp`) as an MCP server for Claude.

import { readFileSync } from "node:fs";
import * as path from "node:path";
import * as ops from "../core/ops.js";
import { mapText, CellEdit, MapDef } from "../core/maps.js";

const VERSION = (() => { try { return JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")).version as string; } catch { return "?"; } })();

const HELP = `motronicai ${VERSION}: maps and the ECU for Bosch Motronic M3.8.x and M5.x for VW, Audi, Seat, Skoda and Porsche, from the command line.

Motronic AI has no built-in maps. In M3.8 files it finds the maps that carry their own header (real
sizes and axes, raw values, names made of Map_ and the header's address); maps without one, such as
the boost control maps, need a definition. A definition for the file's exact software, given with
--def (XDF, WinOLS KP or CSV, A2L, read with xdfkit), names and scales them. It never guesses what a
map is.

Files (M3.8 / M5 flash images: 128 KB for M3.8.2, 256 KB for M3.8.3; 32 KB to 512 KB accepted)
  motronicai info <file.bin> [--def d]               part, hardware and software numbers, ECU version
  motronicai maps --file f.bin [--def d] [category]  the maps of a file (found in it, and from the definition)
  motronicai maps --def <definition> [category]      the maps a definition gives
  motronicai map <file.bin> <MAP> [--def d]          one map as a table, with its axes
  motronicai diff <a.bin> <b.bin> [--def d]          which maps differ, and bytes changed outside them
  motronicai set <file.bin> <MAP> <changes> [--def d] -o <out.bin>
        changes: row,col=value ...  (1-based; one index for one-row maps; a bare value for a single value)
                 or --scale 1.05, --add 2, --set 0
        The input file is never changed. Checksums are NOT fixed: correct them with a
        checksum tool made for M3.8 / M5 before flashing.

ECU (--port COM3, or --port sim for the simulated ECU). Only KWP2000 is supported on the
K-line so far, and it isn't tested on M3.8 or M5 ECUs yet: many older VAG ECUs talk KW1281 instead.
  motronicai ports                              serial ports; FTDI cables are marked
  motronicai ecu id --port P                    identification
  motronicai ecu dtc --port P [--clear]         fault codes (and clear them)
  motronicai ecu group <n> --port P             a measuring-value group

  motronicai mcp                                run as an MCP server (stdio) for Claude Desktop
  Add --json to any command for machine-readable output.`;

interface Args { pos: string[]; flags: Record<string, string | true> }
function parse(argv: string[]): Args {
  const pos: string[] = [], flags: Record<string, string | true> = {};
  const takesValue = new Set(["o", "out", "port", "scale", "add", "set", "def", "file"]);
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
const need = (v: string | undefined, what: string) => { if (!v) throw new Error(`Missing ${what}. See: motronicai help`); return v; };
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
      out(r, [`${path.basename(r.file)} (${r.sizeKB} KB)`, `  Part number  ${r.partNumber || "not found"}`, `  Hardware     ${r.hardware || "not found"}`,
        `  Software     ${r.software || "not found"}`, `  ECU          ${r.ecu ? r.ecu + (r.dataset ? "  (" + r.dataset + ")" : "") : "not found"}`,
        `  Maps         ${r.maps.definition ? `${r.maps.named} from ${r.maps.definition}, plus ${r.maps.found} found in the file` : r.maps.found ? `${r.maps.found} found in the file (${r.maps.foundMaps} maps, ${r.maps.foundCurves} curves), raw values` : "none found: give the definition for this software with --def"}`, `  ${r.note}`,
        ...(r.warning ? [`  Warning: ${r.warning}`] : [])].join("\n"));
      return 0;
    }
    case "maps": {
      const r = await ops.listMaps(str(flags.def), rest[0], str(flags.file));
      out(r, r.map(m => `${m.name.padEnd(16)} ${m.category.padEnd(14)} ${m.size.padStart(5)}  ${m.address.padStart(8)}  ${m.title}${m.unit ? ` (${m.unit})` : ""}`).join("\n"));
      return 0;
    }
    case "map": {
      const file = need(rest[0], "the .bin file"), name = need(rest[1], "the map name");
      const r = await ops.getMap(file, name, str(flags.def));
      out(r, `${mapText(r)}\n\nAddress ${r.address}, from ${r.definition}.${r.description ? "\n" + r.description : ""}${r.foundNote ? "\n" + r.foundNote : ""}${r.warning ? "\nWarning: " + r.warning : ""}`);
      return 0;
    }
    case "diff": {
      const a = need(rest[0], "the first .bin"), b = need(rest[1], "the second .bin");
      const r = await ops.compareFiles(a, b, str(flags.def));
      const lines = [`${path.basename(r.a.file)} (${r.a.software || "software not found"}) → ${path.basename(r.b.file)} (${r.b.software || "software not found"}), maps from ${r.definition}`];
      if (!r.maps.length) lines.push("  No map differs.");
      for (const m of r.maps) lines.push(`  ${m.name.padEnd(16)} ${String(m.cells).padStart(4)}/${String(m.total).padEnd(4)} cells, largest change ${fmt(m.maxChange, 3)} ${m.unit}  ${m.title}`);
      lines.push(`  ${r.bytes.bytes} bytes differ in ${r.bytes.ranges} place${r.bytes.ranges === 1 ? "" : "s"}; ${r.bytes.outsideMaps} of them outside the maps${r.bytes.outsideMaps ? " (checksums, code, maps without their own header, or maps the definition doesn't list)" : ""}.`);
      if (r.bytes.sizesDiffer) lines.push("  The files have different sizes: only the length they share was compared.");
      if (r.note) lines.push("  " + r.note);
      out(r, lines.join("\n"));
      return 0;
    }
    case "set": {
      const input = need(rest[0], "the .bin file"), name = need(rest[1], "the map name"), def = str(flags.def);
      const output = need(str(flags.o) ?? str(flags.out), "-o <out.bin>"), m = await ops.mapFor(input, name, def);
      const change: ops.Change = { map: m.n };
      if (flags.scale != null) change.scale = +str(flags.scale)!;
      else if (flags.add != null) change.add = +str(flags.add)!;
      else if (flags.set != null) change.set = +str(flags.set)!;
      else change.cells = cellEdits(m, rest.slice(2));
      if (!change.cells?.length && change.scale == null && change.add == null && change.set == null) throw new Error("Say what to change: row,col=value, or --scale, --add or --set.");
      const r = await ops.editFile(input, output, [change], def);
      const ch = r.results[0].changed;
      out(r, [`${m.n}: ${ch.length} cell${ch.length === 1 ? "" : "s"} changed → ${r.output}`,
        ...ch.slice(0, 20).map(c => `  row ${c.row}, col ${c.col}: ${fmt(c.from, 4)} → ${fmt(c.to, 4)}${c.clamped ? "  (clamped to the map's range)" : ""}`),
        ...(ch.length > 20 ? [`  … and ${ch.length - 20} more`] : []), r.warning].join("\n"));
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
        out(r, `Part number  ${r.partNumber || "not reported"}\nComponent    ${r.component || "not reported"}\nSoftware     ${r.software || "not reported"}`);
      } else if (sub === "dtc") {
        const r = await ops.withEcu(port, "diag", s => (flags.clear ? s.clearDtcs() : s.readDtcs()), trace);
        out(r, (flags.clear ? "Cleared. Codes still stored:\n" : "") + (r.length ? r.map(d => `${d.code}  ${String(d.vag).padStart(5)}  ${d.text}`).join("\n") : "No fault codes."));
      } else if (sub === "group") {
        const n = +need(rest[1], "the group number");
        const r = await ops.withEcu(port, "diag", s => s.readGroup(n), trace);
        out(r, `Group ${n}\n` + r.values.map((v, i) => `  ${`Field ${i + 1}`.padEnd(10)} ${v.value} ${v.unit}`).join("\n"));
      } else throw new Error("ecu needs id, dtc or group. See: motronicai help");
      return 0;
    }
    default:
      console.error(`motronicai: no command "${cmd}". See: motronicai help`);
      return 2;
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(`motronicai: ${(e as Error).message}`); process.exitCode = 1; });
}
export { main };
