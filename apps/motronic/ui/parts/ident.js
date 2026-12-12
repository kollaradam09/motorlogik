/* Identifying a Bosch Motronic M3.8.x / M5.x flash image (VW, Audi, Seat, Skoda and Porsche petrol
   engines). Shared by the page (included into its script) and the command line (build/core/ident.js).
   Only by searching the whole image for ASCII patterns, never at fixed offsets: where these strings
   sit differs between ECUs and software versions. Anything not found is reported as not found,
   never guessed.
   Checked on VAG M3.8.2 (06A906018D, 4B0907557B; 128 KB) and M3.8.3 (06A906018AQ; 256 KB) reads, whose
   identification block reads e.g. "06A906018AQ 1.8L R4/5VT MOTR HS D03 0261204678 1037358108 58/1/M3.8.3/03/
   400303/DAMOS30P/…". Porsche part numbers (9xx 618 xxx xx) are not yet checked on a real Porsche file. */
const M_SIZES = [0x8000, 0x10000, 0x20000, 0x40000, 0x80000];
const CHECKED_SIZES = [0x20000, 0x40000];
const NOT_VAG = "No VAG or Porsche part number found in this file. @@NAME@@ is made for Bosch M3.8.x and M5.x reads from VW, Audi, Seat, Skoda and Porsche.";
const DIESEL = "This looks like a diesel (EDC) read, not Motronic M3.8 or M5.";
const ME7 = "This looks like an ME7 read, not M3.8 or M5: Motorlogik ME7 is made for those.";
/** Why an image of n bytes isn't accepted, or "" when its size is one these flash chips have. */
function sizeProblem(n, name) {
 if (M_SIZES.includes(n)) return "";
 return `${name} is ${n.toLocaleString("en")} bytes. M3.8 flash images are 128 KB (M3.8.2) or 256 KB (M3.8.3); 32 KB to 512 KB images are accepted too. Use a full read of the flash.`;
}
/** VAG part number (e.g. 06A906018AQ, 4B0907557B), Porsche part number (e.g. 996 618 601 06), Bosch
 *  hardware number (0261xxxxxx), software number (1037xxxxxx) and the ECU version and data set from
 *  the identification block (e.g. "M3.8.3", "DAMOS30P"); "" when absent. vag/porsche say which part
 *  number was found; diesel is true for a Bosch diesel hardware number (0281…) and no 0261 one; me7
 *  for an ME7 marker. Either way the file still opens, with identWarnings shown. */
function ecuIdent(u) {
 let s = "";
 for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(u.length, i + 0x8000)));
 const first = re => { const m = re.exec(s); return m ? {v: m[0], at: m.index, m} : null; };
 // Usually standing alone; 4B0907557B's block glues it to a "D03" field ("…D034B0907557B  1.8L…").
 const pn = first(/(?:(?<![0-9])|(?<=D\d\d))[0-9][0-9A-Z]{2}9(?:06|07)\d{3}[A-Z]{0,3}(?![0-9A-Z])/);
 const ppn = first(/(?<![0-9])9\d{2}[ .]?618[ .]?\d{3}[ .]?\d{2}(?![0-9])/);
 // The identification block glues hardware and software together ("…D0302612046781037358108…").
 const hw = first(/0261\d{6}(?=1037\d{6})/) || first(/(?<!\d)0261\d{6}(?!\d)/);
 const sw = (hw && /^1037\d{6}/.test(s.slice(hw.at + 10, hw.at + 20))) ? {v: s.slice(hw.at + 10, hw.at + 20)} : first(/(?<!\d)1037\d{6}(?!\d)/);
 const blk = first(/\/1\/(M[1-9]\.[0-9][0-9.]{0,4})\/[^\/\x00\xff]{0,8}\/[^\/\x00\xff]{0,12}\/(DAMOS[0-9A-Z]{1,6})?/);
 const diesel = !hw && !!first(/(?<!\d)0281\d{6}(?!\d)/);
 const me7 = !!first(/ME7\.[0-9]/);
 const partNumber = pn ? pn.v : ppn ? ppn.v.replace(/[ .]/g, " ").replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1 $2 $3 $4") : "";
 return {partNumber, hardware: hw ? hw.v : "", software: sw ? sw.v : "", softwareFrom: sw ? "1037 number" : "",
  ecu: blk ? blk.m[1] : "", dataset: blk && blk.m[2] ? blk.m[2] : "", vag: !!pn, porsche: !pn && !!ppn, diesel, me7};
}
/** What to warn about for an identification from ecuIdent: [] for a plausible M3.8 / M5 read. */
function identWarnings(id) {
 return [id.diesel ? DIESEL : "", id.me7 && !/^M[35]\./.test(id.ecu) ? ME7 : "", id.vag || id.porsche ? "" : NOT_VAG].filter(Boolean);
}
if (typeof module === "object" && module.exports) module.exports = {SIZES: M_SIZES, M_SIZES, CHECKED_SIZES, NOT_VAG, DIESEL, ME7, sizeProblem, ecuIdent, identWarnings};
