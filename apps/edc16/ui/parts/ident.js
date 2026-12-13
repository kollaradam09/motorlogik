/* Identifying a VAG EDC16 flash image (VW, Audi, Seat and Skoda TDI). Shared by the page (included
   into its script) and the command line (build/core/ident.js). Anything not found is reported as not
   found, never guessed.

   Checked on VAG EDC16 reads (EDC16U1, U31, U34, CP34; 1 and 2 MB): the software number (1037…) sits
   16 bytes into the calibration block, which starts on a 64 KB boundary (0x1C0000 in 2 MB reads,
   0xD0000 or 0xE0000 in 1 MB ones); in V6 and V8 TDI files other characters follow it directly. The
   VAG part number is in the calibration as text. Most EDC16 reads hold no Bosch hardware number. */
const EDC16_SIZES = [0x100000, 0x200000];
const NOT_VAG = "This doesn't look like a VAG EDC16 read (no VAG part number found). @@NAME@@ is made for VW, Audi, Seat and Skoda TDI.";
const PETROL = "This looks like a petrol (Motronic) read, not EDC16.";
const EDC17 = "This looks like an EDC17 read, not EDC16. @@NAME@@ finds no maps in EDC17 files.";
/** Why an image of n bytes isn't accepted, or "" when its size is one EDC16 flash chips have. */
function sizeProblem(n, name) {
 if (EDC16_SIZES.includes(n)) return "";
 return `${name} is ${n.toLocaleString("en")} bytes. VAG EDC16 flash images are 2 MB (2,097,152 bytes) or 1 MB (1,048,576 bytes). Use a full read of the flash.`;
}
/** The calibration block: the last 64 KB block with a software number (1037 and six digits) 16 bytes
 *  in, or -1. findMaps (mapfind.js) searches from there. */
function calBlock(u) {
 let at = -1;
 for (let b = 0; b + 0x1a <= u.length; b += 0x10000) {
  let ok = u[b + 0x10] === 0x31 && u[b + 0x11] === 0x30 && u[b + 0x12] === 0x33 && u[b + 0x13] === 0x37;
  for (let i = 0x14; ok && i < 0x1a; i++) ok = u[b + i] >= 0x30 && u[b + i] <= 0x39;
  if (ok) at = b;
 }
 return at;
}
/** VAG part number (e.g. 03G906016KN, 03G906021MB, 4F0907401A, 070997016E), Bosch hardware number
 *  (0281xxxxxx) and software number (1037xxxxxx); "" when absent. vag is false when no VAG part number
 *  was found; petrol is true for a Bosch petrol hardware number (0261…) or a MED9/ME7 marker and no
 *  diesel one; edc17 is true when the file names itself EDC17. Either way the file still opens, with
 *  identWarnings shown. */
function ecuIdent(u) {
 let s = "";
 for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(u.length, i + 0x8000)));
 const first = re => { const m = re.exec(s); return m ? {v: m[0], at: m.index} : null; };
 const cal = calBlock(u);
 // The part number in the calibration first (the image may hold older ones from the boot software).
 const pnRe = /(?<![0-9A-Z])[0-9][0-9A-Z]{2}9(?:06|07|10|97)\d{3}[A-Z]{0,3}(?![0-9A-Z])/g;
 let pn = null;
 if (cal >= 0) { pnRe.lastIndex = cal; const m = pnRe.exec(s); if (m) pn = {v: m[0], at: m.index}; }
 if (!pn) { pnRe.lastIndex = 0; pn = first(pnRe); }
 const hw = first(/(?<!\d)0281\d{6}(?!\d)/);
 const petrol = !hw && !!(first(/(?<!\d)0261\d{6}(?!\d)/) || first(/MED9|ME7\.[0-9]/));
 const edc17 = !!first(/EDC17/);
 let software = "", softwareFrom = "";
 if (cal >= 0) { software = s.slice(cal + 0x10, cal + 0x1a); softwareFrom = "calibration block"; }
 else { const sw = first(/(?<!\d)1037\d{6}(?!\d)/); if (sw) { software = sw.v; softwareFrom = "1037 number"; } }
 return {partNumber: pn ? pn.v : "", hardware: hw ? hw.v : "", software, softwareFrom, vag: !!pn, petrol, edc17};
}
/** What to warn about for an identification from ecuIdent: [] for a plausible VAG EDC16 read. */
function identWarnings(id) {
 return [id.edc17 ? EDC17 : "", id.petrol ? PETROL : "", id.vag ? "" : NOT_VAG].filter(Boolean);
}
if (typeof module === "object" && module.exports) module.exports = {SIZES: EDC16_SIZES, EDC16_SIZES, NOT_VAG, PETROL, EDC17, sizeProblem, calBlock, ecuIdent, identWarnings};
