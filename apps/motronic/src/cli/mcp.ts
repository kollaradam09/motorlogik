// `motronicai mcp`: Motronic AI (Bosch Motronic M3.8.x and M5.x for VW, Audi, Seat, Skoda and Porsche) as an MCP server over stdio (newline-delimited JSON-RPC 2.0), so Claude
// Desktop and other MCP clients can identify files, read maps from a definition, compare files,
// edit copies and talk to the ECU. stdout carries only protocol messages; anything else goes to stderr.

import * as path from "node:path";
import * as readline from "node:readline";
import * as ops from "../core/ops.js";
import { mapText } from "../core/maps.js";

type Json = Record<string, unknown>;
interface Tool { name: string; title: string; description: string; inputSchema: Json; annotations?: Json; run: (a: Json, progress: (done: number, total: number, msg: string) => void) => Promise<unknown> }

const S = (description: string) => ({ type: "string", description });
const FILE = (what: string) => S(`Absolute path of ${what}`);
const PORT = S('The cable\'s serial port, for example "COM3", or "sim" for the simulated ECU (safe to try).');
const obj = (props: Json, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (a: Json, k: string) => { const v = a[k]; if (typeof v !== "string" || !v) throw new Error(k === "definition" ? `definition is required. ${ops.NO_DEF}` : `${k} is required.`); return v; };
const abs = (a: Json, k: string) => { const v = str(a, k); if (!path.isAbsolute(v)) throw new Error(`${k} must be an absolute path.`); return v; };
const RO = { readOnlyHint: true, openWorldHint: false };
const DEF = FILE("Optional: the definition for this file's exact software (XDF, WinOLS KP or CSV, A2L). Without it, maps are the ones the file carries with their own header: raw values, names from the header's address.");
const DEF_OPT = FILE("Optional: the definition for this file's software (XDF, WinOLS KP or CSV, A2L)");
const opt = (a: Json, k: string) => (typeof a[k] === "string" && a[k] ? abs(a, k) : undefined);

const TOOLS: Tool[] = [
  { name: "bin_info", title: "Identify a flash image", description: "VAG or Porsche part number, Bosch hardware number (0261…), software number (1037…), ECU version (e.g. M3.8.3) and data set of an M3.8 / M5 flash image (128 KB or 256 KB; 32 KB to 512 KB accepted), found by searching the image; \"\" when not found. warning is set when there is no VAG or Porsche part number, or the file looks like a diesel (EDC) or ME7 read: tell the user. Also how many maps were found in the file itself (M3.8 maps carrying their own header) and, with definition, how many the definition names. Call this first for any file.",
    inputSchema: obj({ file: FILE("the .bin file"), definition: DEF_OPT }, ["file"]), annotations: RO,
    run: async a => ops.info(abs(a, "file"), opt(a, "definition")) },
  { name: "list_maps", title: "List a file's maps", description: "The calibration maps of a file (name, title, category, unit, size, address): the maps found in the file itself (found: true; raw values, names made of Map_ and the header address) and, with definition, the maps the definition names. Give file, definition, or both.",
    inputSchema: obj({ file: FILE("the .bin file"), definition: DEF, category: S("Optional category to filter by") }, []), annotations: RO,
    run: async a => ops.listMaps(opt(a, "definition"), a.category as string | undefined, opt(a, "file")) },
  { name: "read_map", title: "Read a map", description: "One map from a flash image: values with axes. Found maps (found: true) have raw values and axis points, and Motronic AI doesn't know what they control: say so, and never guess. Rows follow the y axis and columns the x axis, both 1-based in edit_map.",
    inputSchema: obj({ file: FILE("the .bin file"), map: S("Map name, as list_maps gives it"), definition: DEF }, ["file", "map"]), annotations: RO,
    run: async a => { const r = await ops.getMap(abs(a, "file"), str(a, "map"), opt(a, "definition")); return { table: mapText(r), ...r }; } },
  { name: "compare_bins", title: "Compare two flash images", description: "How many bytes differ between two images, and where; with definition (both files are read with it), which maps differ (cells changed, largest change).",
    inputSchema: obj({ a: FILE("the first (usually original) .bin"), b: FILE("the second (usually modified) .bin"), definition: DEF_OPT }, ["a", "b"]), annotations: RO,
    run: async a => ops.compareFiles(abs(a, "a"), abs(a, "b"), opt(a, "definition")) },
  { name: "edit_map", title: "Edit a map into a new file", description: "Changes one map and writes the result to a NEW file; the input is never modified. Give either cells (1-based row/col with new values), or scale (multiply every cell), add (add to every cell) or set (every cell to one value). Values are clamped to what the map can hold. Checksums are NOT fixed: the user must correct them with a checksum tool made for M3.8 / M5 before flashing. Show the user what changed.",
    inputSchema: obj({
      input: FILE("the .bin to start from"), output: FILE("the new .bin to write (must differ from input)"), map: S("Map name, as list_maps gives it"),
      cells: { type: "array", items: obj({ row: { type: "integer", minimum: 1 }, col: { type: "integer", minimum: 1 }, value: { type: "number" } }, ["row", "col", "value"]) },
      scale: { type: "number" }, add: { type: "number" }, set: { type: "number" }, definition: DEF,
    }, ["input", "output", "map"]), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async a => ops.editFile(abs(a, "input"), abs(a, "output"), [{ map: str(a, "map"), cells: a.cells as ops.Change["cells"], scale: a.scale as number, add: a.add as number, set: a.set as number }], opt(a, "definition")) },
  { name: "list_ports", title: "List serial ports", description: "Serial ports on this computer; FTDI-based KKL cables are marked.", inputSchema: obj({}), annotations: RO, run: async () => ops.ports() },
  { name: "ecu_identify", title: "Identify the ECU", description: "Connects over the K-line with KWP2000 and reads the ECU's part number, component and software version. The ignition must be on. Only KWP2000 is supported on the K-line so far, and it isn't tested on M3.8 or M5 ECUs yet: many older VAG ECUs talk KW1281 instead, which isn't supported.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.identify()) },
  { name: "ecu_read_faults", title: "Read fault codes", description: "Reads the stored fault codes over KWP2000. Not yet tested on M3.8 or M5.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.readDtcs()) },
  { name: "ecu_clear_faults", title: "Clear fault codes", description: "Clears the stored fault codes, then reads what is still stored. Ask the user first. Not yet tested on M3.8 or M5.",
    inputSchema: obj({ port: PORT }, ["port"]), annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, run: async a => ops.withEcu(str(a, "port"), "diag", s => s.clearDtcs()) },
  { name: "ecu_read_group", title: "Read a measuring group", description: "Reads one measuring-value group by number over KWP2000. Motronic AI has no labels for the fields; don't guess what they mean. Not yet tested on M3.8 or M5.",
    inputSchema: obj({ port: PORT, group: { type: "integer", minimum: 1, maximum: 255 } }, ["port", "group"]), annotations: { readOnlyHint: true, openWorldHint: true },
    run: async a => ops.withEcu(str(a, "port"), "diag", s => s.readGroup(a.group as number)) },
];

const INSTRUCTIONS = `Motronic AI tools for Bosch Motronic M3.8.x and M5.x for VW, Audi, Seat, Skoda and Porsche petrol engines (such as the 1.8T with M3.8.2 / M3.8.3). Files are M3.8 / M5 flash images (.bin, 128 KB for M3.8.2, 256 KB for M3.8.3; 32 KB to 512 KB accepted); give absolute paths. If bin_info returns a warning (no VAG or Porsche part number, or a diesel or ME7 read), tell the user.
Motronic AI has no built-in maps. In M3.8 files it finds the maps that carry their own header (found: true): their size and axes are real, but values and axis points are raw numbers and names come from the header's address (Map_ followed by it). It doesn't know what a found map controls: never guess or claim it (no \"this is the ignition map\"), and never invent scaling. Maps without their own header, such as M3.8's boost control maps, are only there with a definition. A definition for the file's exact software (XDF, WinOLS KP or CSV, A2L), passed as definition, names and scales maps. Start with bin_info for each file.
Edits always go to a new file and never fix checksums: tell the user to correct them with a checksum tool made for M3.8 / M5 before flashing, and to keep the original read. Motronic AI doesn't read or write the ECU's flash.
ECU tools use a KKL cable on a COM port, or "sim" for the simulated ECU. Only KWP2000 is supported on the K-line so far, and it isn't tested on M3.8 or M5 ECUs yet: many older VAG ECUs talk KW1281 instead, which isn't supported. Ask before clearing fault codes. Explain changes in terms of what the engine will do (knock and ignition timing, mixture, boost, exhaust temperature, torque on the clutch and gearbox), and recommend logging after each change.`;

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

export async function serve(version: string): Promise<void> {
  const send = (m: Json): void => { process.stdout.write(JSON.stringify(m) + "\n"); };
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  console.error(`motronicai ${version} MCP server ready on stdio`);

  const handle = async (msg: Json): Promise<void> => {
    const id = msg.id as string | number | undefined, method = msg.method as string, params = (msg.params ?? {}) as Json;
    if (id === undefined) return; // notifications: initialized, cancelled
    const reply = (result: unknown) => send({ jsonrpc: "2.0", id, result });
    const fail = (code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });
    switch (method) {
      case "initialize": {
        const want = params.protocolVersion as string;
        return reply({ protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "motronic-ai", title: "Motronic AI", version }, instructions: INSTRUCTIONS });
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
