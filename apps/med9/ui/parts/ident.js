/* Identifying a VAG MED9 flash image (Audi, VW, Seat and Skoda TFSI). Shared by the page (included
   into its script) and the command line (build/core/ident.js). Anything not found is reported as not
   found, never guessed.

   Checked on VAG MED9.1 reads (2 MB): the calibration holds an identification block of NUL-separated
   texts: the VAG part number (padded with spaces), the engine ("2.0l R4/4V TFSI"), a four-digit
   index, the Bosch hardware number (0261S…) and the software number (1037…). The calibration also
   names the ECU ("MED91"). Definition images (A2L hex files) have neither numbers nor program. */
const MED9_SIZES = [0x200000];
const NOT_VAG = "This doesn't look like a VAG MED9 read (no VAG part number found). @@NAME@@ is made for Audi, VW, Seat and Skoda TFSI.";
const DIESEL = "This looks like a diesel (EDC) read, not MED9.";
const OTHER = "This doesn't look like a MED9 read (no MED9 name and no Bosch 0261S hardware number found).";
/** Why an image of n bytes isn't accepted, or "" when its size is the MED9 flash's. */
function sizeProblem(n, name) {
 if (MED9_SIZES.includes(n)) return "";
 return `${name} is ${n.toLocaleString("en")} bytes. VAG MED9 flash images are 2 MB (2,097,152 bytes). Use a full read of the flash.`;
}
/** VAG part number (e.g. 8P0907115H, 4F2910115B), Bosch hardware number (0261S02342) and software
 *  number (1037387473); "" when absent. vag is false when no VAG part number was found; med9 is true
 *  for a MED9 name or a 0261S hardware number; diesel is true for a Bosch diesel hardware number
 *  (0281…). The file still opens either way, with identWarnings shown. */
function ecuIdent(u) {
 let s = "";
 for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(u.length, i + 0x8000)));
 const first = re => { const m = re.exec(s); return m ? {v: m[0], at: m.index} : null; };
 const pnRe = /(?<![0-9A-Z])[0-9][0-9A-Z]{2}9(?:06|07|10|97)\d{3}[A-Z]{0,3}(?![0-9A-Z])/g;
 // The identification block: part number, engine, index, hardware and software, NUL-separated.
 const blk = /([0-9][0-9A-Z]{2}9(?:06|07|10|97)\d{3}[A-Z]{0,3}) *\0[ -~]{0,40}\0[ -~]{0,8}\0(0261S?\d{5,6})\0(1037\d{6})(?!\d)/.exec(s);
 let partNumber = "", hardware = "", software = "", softwareFrom = "";
 if (blk) { [, partNumber, hardware, software] = blk; softwareFrom = "identification block"; }
 else {
  const pn = first(pnRe), hw = first(/(?<![0-9A-Z])0261S\d{5}(?!\d)/), sw = first(/(?<!\d)1037\d{6}(?!\d)/);
  partNumber = pn ? pn.v : ""; hardware = hw ? hw.v : "";
  if (sw) { software = sw.v; softwareFrom = "1037 number"; }
 }
 const med9 = !!(hardware || first(/MED9/));
 const diesel = !med9 && !!first(/(?<!\d)0281\d{6}(?!\d)/);
 return {partNumber, hardware, software, softwareFrom, vag: !!partNumber, med9, diesel};
}
/** What to warn about for an identification from ecuIdent: [] for a plausible VAG MED9 read. */
function identWarnings(id) {
 return [id.diesel ? DIESEL : id.med9 ? "" : OTHER, id.vag ? "" : NOT_VAG].filter(Boolean);
}
if (typeof module === "object" && module.exports) module.exports = {SIZES: MED9_SIZES, MED9_SIZES, NOT_VAG, DIESEL, OTHER, sizeProblem, ecuIdent, identWarnings};
