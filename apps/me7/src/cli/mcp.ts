// `me7ai mcp`: ME7 AI as an MCP server over stdio (newline-delimited JSON-RPC 2.0), so Claude
// Desktop and other MCP clients can read maps, compare files, edit copies, read logs and talk
// to the ECU. stdout carries only protocol messages; anything else goes to stderr.

import * as path from "node:path";
import * as readline from "node:readline";
import * as ops from "../core/ops.js";
import { mapText } from "../core/maps.js";
import { readFile } from "node:fs/promises";

type Json = Record<string, unknown>;
interface Tool { name: string; title: string; description: string; inputSchema: Json; annotations?: Json; run: (a: Json, progress: (done: number, total: number, msg: string) => void) => Promise<unknown> }

const S = (description: string) => ({ type: "string", description });
const FILE = (what: string) => S(`Absolute path of ${what}`);
const PORT = S('The cable\'s serial port, for example "COM3", or "sim" for the simulated ECU (safe to try).');
const obj = (props: Json, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (a: Json, k: string) => { const v = a[k]; if (typeof v !== "string" || !v) throw new Error(`${k} is required.`); return v; };
const abs = (a: Json, k: string) => { const v = str(a, k); if (!path.isAbsolute(v)) throw new Error(`${k} must be an absolute path.`); return v; };
const RO = { readOnlyHint: true, openWorldHint: false };
const DEF = FILE("Optional: a definition for this software (XDF, WinOLS KP or CSV, A2L or DAMOS). Without it, software ME7 AI hasn't checked gets only the maps it could find automatically.");
const opt = (a: Json, k: string) => (typeof a[k] === "string" && a[k] ? abs(a, k) : undefined);

const TOOLS: Tool[] = [
  { name: "bin_info", title: "Identify a flash image", description: "Part number and software version of a 1 MB ME7.5 flash image, and which maps ME7 AI found in it: checked built-in maps, maps from a definition, or maps found automatically (with the ones left out and why). Call this first for any file, and tell the user when maps were found automatically.",
    inputSchema: obj({ file: FILE("the .bin file"), definition: DEF }, ["file"]), annotations: RO, run: async a => ops.info(abs(a, "file"), opt(a, "definition")) },
  { name: "list_maps", title: "List known maps", description: "The calibration maps ME7 AI knows (name, title, category, unit, size, and the log variable that shows it working). Categories: Boost, Fuel, Air model, Ignition, Torque, Protection, Limits, Idle, Diagnostics.",
    inputSchema: obj({ category: S("Optional category to filter by"), file: FILE("Optional: a .bin, to list only the maps found in it"), definition: DEF }), annotations: RO,
    run: async a => ops.listMaps(a.category as string | undefined, opt(a, "file"), opt(a, "definition")) },
  { name: "read_map", title: "Read a map", description: "One map from a flash image: values with axes, what it does, and tuning advice. Rows follow the y axis and columns the x axis, both 1-based in edit_map.",
    inputSchema: obj({ file: FILE("the .bin file"), map: S("Map name, for example LDRXN, KFZW, KRKTE"), definition: DEF }, ["file", "map"]), annotations: RO,
    run: async a => { const r = await ops.getMap(abs(a, "file"), str(a, "map"), opt(a, "definition")); return { table: mapText(r), ...r }; } },
  { name: "compare_bins", title: "Compare two flash images", description: "Which known maps differ between two images (cells changed, largest change), and how many bytes differ outside the known maps.",
    inputSchema: obj({ a: FILE("the first (usually original) .bin"), b: FILE("the second (usually modified) .bin"), definition: DEF }, ["a", "b"]), annotations: RO,
    run: async a => ops.compareFiles(abs(a, "a"), abs(a, "b"), opt(a, "definition")) },
  { name: "edit_map", title: "Edit a map into a new file", description: "Changes one map and writes the result to a NEW file; the input is never modified. Give either cells (1-based row/col with new values), or scale (multiply every cell), add (add to every cell) or set (every cell to one value). Values are clamped to what the map can hold. Checksums are NOT fixed: the user must run ME7Sum (or ME7 AI's Flash screen) before flashing. Show the user what changed.",
    inputSchema: obj({
      input: FILE("the .bin to start from"), output: FILE("the new .bin to write (must differ from input)"), map: S("Map name"),
      cells: { type: "array", items: obj({ row: { type: "integer", minimum: 1 }, col: { type: "integer", minimum: 1 }, value: { type: "number" } }, ["row", "col", "value"]) },
      scale: { type: "number" }, add: { type: "number" }, set: { type: "number" }, definition: DEF,
    }, ["input", "output", "map"]), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async a => ops.editFile(abs(a, "input"), abs(a, "output"), [{ map: str(a, "map"), cells: a.cells as ops.Change["cells"], scale: a.scale as number, add: a.add as number, set: a.set as number }], opt(a, "definition")) },
  { name: "map_sensor", title: "MAP sensor scaling", description: "The boost (MAP) sensor scaling, DSLGRAD and DSLOFS: what the file reads now and which known sensor that matches, and for a sensor (a Bosch part number from the returned list, or data-sheet end points as \"kPa:V,kPa:V\", e.g. \"20:0.4,300:4.65\") the values it needs. With output, writes them to a NEW file. Never invent sensor figures: use a listed part or the user's data sheet. Tell the user the notes, above all that this software can't read boost above about 2560 hPa absolute with any sensor. Checksums are NOT fixed.",
    inputSchema: obj({ file: FILE("the .bin"), sensor: S("Bosch part number from the list, or kPa:V,kPa:V from the sensor's data sheet"), output: FILE("Optional: the new .bin to write the scaling to (must differ from file)") }, ["file"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async a => a.output ? ops.setSensor(abs(a, "file"), abs(a, "output"), str(a, "sensor")) : ops.sensorInfo(abs(a, "file"), a.sensor as string | undefined) },
  { name: "summarize_log", title: "Summarise a log", description: "Reads an ME7Logger-style CSV log and reports ranges (rpm, boost, load, lambda, timing, knock, temperatures), the full-throttle stretch, and findings: knock, lean mixture, boost over/undershoot, turbo at its limit, hot intake air.",
    inputSchema: obj({ file: FILE("the .csv log") }, ["file"]), annotations: RO, run: async a => ops.logSummary(abs(a, "file")) },
  { name: "make_ecu_definition", title: "Make an .ecu logging definition", description: "Runs the user's me7info (from the open-source nyetlabs/me7-logger tools) to make the ME7Logger .ecu file for a flash image: where each loggable variable lives in that software. Needed to log a real ECU.",
    inputSchema: obj({ bin: FILE("the .bin"), output: FILE("the .ecu to write"), me7info: S("Optional path of me7info.exe, if it isn't on PATH or in ME7INFO") }, ["bin", "output"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async a => ops.makeEcuDef(abs(a, "bin"), abs(a, "output"), a.me7info as string | undefined) },
  { name: "list_ports", title: "List serial ports", description: "Serial ports on this computer; FTDI-based KKL cables are marked.", inputSchema: obj({}), annotations: RO, run: async () => ops.ports() },
  { name: "ecu_identify", title: "Identify the ECU", description: "Connects over the K-line and reads the ECU's part number, component and software version. The ignition must be on.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.identify()) },
  { name: "ecu_read_faults", title: "Read fault codes", description: "Reads the stored fault codes with their descriptions.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.readDtcs()) },
  { name: "ecu_clear_faults", title: "Clear fault codes", description: "Clears the stored fault codes (and the readiness monitors with them), then reads what is still stored. Ask the user first.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.clearDtcs()) },
  { name: "ecu_read_group", title: "Read a measuring group", description: "Reads one measuring-value group (VAG numbering, for example 1 basic values, 3 air mass, 20 knock retard, 31/32 lambda, 115 boost).",
    inputSchema: obj({ port: PORT, group: { type: "integer", minimum: 1, maximum: 255 } }, ["port", "group"]), annotations: { readOnlyHint: true, openWorldHint: true },
    run: async a => ops.withEcu(str(a, "port"), "diag", s => s.readGroup(a.group as number)) },
  { name: "ecu_log", title: "Log the engine", description: "Logs variables from the ECU's memory for some seconds into a CSV (about 2–5 samples a second on a real ECU), then summarises it. A real ECU needs the .ecu definition for its exact software; the simulated ECU has its own. Driving while logging needs a second person or a dyno.",
    inputSchema: obj({ port: PORT, seconds: { type: "number", minimum: 2, maximum: 120 }, ecu_file: FILE("the .ecu definition (not needed for sim)"), folder: FILE("the folder to save the log in") }, ["port", "seconds", "folder"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, progress) => {
      const ecuText = a.ecu_file ? await readFile(abs(a, "ecu_file"), "utf8") : undefined, secs = Math.min(120, Math.max(2, a.seconds as number));
      const r = await ops.withEcu(str(a, "port"), "diag", s => new Promise<{ file: string; missing: string[] }>((resolve, reject) => {
        let info: { file: string; missing: string[] } | null = null;
        const t0 = Date.now(), tick = setInterval(() => progress((Date.now() - t0) / 1000, secs, "logging"), 2000);
        s.startLog({ ecuText, dir: abs(a, "folder") }, () => {}, err => { clearInterval(tick); err ? reject(new Error(err)) : resolve(info!); })
          .then(x => { info = x; setTimeout(() => s.stopLog(), secs * 1000); }, e => { clearInterval(tick); reject(e); });
      }));
      return { ...r, summary: ops.logSummary(r.file) };
    } },
  { name: "ecu_read_flash", title: "Read the whole flash", description: "Reads the ECU's full 1 MB flash to a .bin in the folder (named part number, software, date). Takes about 2 minutes at 124800 baud, over 10 minutes at 10400. Engine off, ignition on, battery charger recommended. Nothing is written to the ECU.",
    inputSchema: obj({ port: PORT, folder: FILE("the folder to save the read in"), baud: { type: "integer", enum: [124800, 52800, 38400, 10400] } }, ["port", "folder"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, progress) => ops.withEcu(str(a, "port"), "read", s => s.readFlash(abs(a, "folder"), (a.baud as number) || 124800, p => progress(p.done, p.total, `${Math.floor(p.done / 1024)} KB`))) },
];

const INSTRUCTIONS = `ME7 AI tools for Bosch ME7.5 engine computers (VW/Audi 1.8T and similar). Files are 1 MB flash images (.bin) and ME7Logger-style CSV logs; give absolute paths.
Start with bin_info for each file: it says which maps ME7 AI found. Software it hasn't checked gets only maps found automatically (two independent checks agree); say so to the user and suggest comparing with stock. If the user has a definition for the software (XDF, WinOLS KP or CSV, A2L, DAMOS), pass it as definition. Never guess a map's address or scaling.
Edits always go to a new file and never fix checksums: tell the user to fix them (ME7Sum, or ME7 AI's Flash screen) before flashing, and to keep the original read. Flashing is done in the ME7 AI app, not here.
ECU tools use a KKL cable on a COM port, or "sim" for the simulated ECU. Ask before clearing fault codes. Explain changes in terms of what the engine will do, and recommend logging after each change.`;

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

export async function serve(version: string): Promise<void> {
  const send = (m: Json): void => { process.stdout.write(JSON.stringify(m) + "\n"); };
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  console.error(`me7ai ${version} MCP server ready on stdio`);

  const handle = async (msg: Json): Promise<void> => {
    const id = msg.id as string | number | undefined, method = msg.method as string, params = (msg.params ?? {}) as Json;
    if (id === undefined) return; // notifications: initialized, cancelled
    const reply = (result: unknown) => send({ jsonrpc: "2.0", id, result });
    const fail = (code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });
    switch (method) {
      case "initialize": {
        const want = params.protocolVersion as string;
        return reply({ protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "me7-ai", title: "ME7 AI", version }, instructions: INSTRUCTIONS });
      }
      case "ping": return reply({});
      case "tools/list": return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
      case "tools/call": {
        const tool = TOOLS.find(t => t.name === params.name);
        if (!tool) return fail(-32602, `Unknown tool ${String(params.name)}`);
        const token = (params._meta as Json | undefined)?.progressToken;
        const progress = (done: number, total: number, message: string) => { if (token !== undefined) send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: done, total, message } }); };
        try {
          const r = await tool.run((params.arguments ?? {}) as Json, progress);
          const { table, ...rest } = (r && typeof r === "object" && !Array.isArray(r) ? r : { value: r }) as { table?: string };
          return reply({ content: [{ type: "text", text: (table ? table + "\n\n" : "") + JSON.stringify(Array.isArray(r) ? r : rest, null, 1) }] });
        } catch (e) {
          return reply({ content: [{ type: "text", text: (e as Error).message }], isError: true });
        }
      }
      case "resources/list": return reply({ resources: [] });
      case "prompts/list": return reply({ prompts: [] });
      default: return fail(-32601, `Method not found: ${method}`);
    }
  };

  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg: Json;
    // Some shells put a byte-order mark before the first line.
    try { msg = JSON.parse(line.charCodeAt(0) === 0xfeff ? line.slice(1) : line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); continue; }
    const p = handle(msg).catch(e => console.error(e)).finally(() => pending.delete(p));
    pending.add(p);
  }
  await Promise.all(pending);
}
