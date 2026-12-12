/* Identifying a VAG EDC15 flash image (VW, Audi, Seat and Skoda TDI). Shared by the page (included
   into its script) and the command line (build/core/ident.js). Only by searching the whole image
   for ASCII patterns, never at fixed offsets: where these strings sit differs between ECUs and
   software versions. Anything not found is reported as not found, never guessed. */
const EDC15_SIZES = [0x40000, 0x80000, 0x100000];
const NOT_VAG = "This doesn't look like a VAG EDC15 read (no VAG part number found). EDC15 AI is made for VW, Audi, Seat and Skoda TDI.";
const PETROL = "This looks like a petrol (Motronic) read, not EDC15.";
/** Why an image of n bytes isn't accepted, or "" when its size is one EDC15 flash chips have. */
function sizeProblem(n, name) {
 if (EDC15_SIZES.includes(n)) return "";
 return `${name} is ${n.toLocaleString("en")} bytes. VAG EDC15 flash images are 512 KB (524,288 bytes); 256 KB and 1 MB images are accepted too. Use a full read of the flash.`;
}
/** VAG part number (e.g. 038906019KG, 045906019G, 038906012FB; V6 TDI 8E0907401D, 059907401B),
 *  Bosch hardware number (0281xxxxxx) and software number (1037xxxxxx, or else a ten-digit number
 *  right next to the hardware number); "" when absent. vag is false when no VAG part number was
 *  found; petrol is true when there's a Bosch petrol hardware number (0261…) or an ME7 marker and no
 *  diesel one. Either way the file still opens, with identWarnings shown. */
function ecuIdent(u) {
 let s = "";
 for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(u.length, i + 0x8000)));
 const first = re => { const m = re.exec(s); return m ? {v: m[0], at: m.index} : null; };
 const pn = first(/(?<![0-9])[0-9][0-9A-Z]{2}9(?:06|07)\d{3}[A-Z]{0,3}(?![0-9A-Z])/);
 // The usual diesel form 02810[01]xxxx first, even glued to other digits (V6 TDI files hold
 // "...S002800281010823"); other 0281 numbers only standing alone, since "...1037354..." in
 // petrol files holds "0281037354".
 const hw = first(/02810[01]\d{4}/) || first(/(?<!\d)0281\d{6}(?!\d)/);
 const petrol = !hw && !!(first(/(?<!\d)0261\d{6}(?!\d)/) || first(/ME7\.[0-9]/));
 const sw = first(/(?<!\d)1037\d{6}(?!\d)/);
 let software = sw ? sw.v : "", softwareFrom = sw ? "1037 number" : "";
 if (!sw && hw) {
  // Only a ten-digit number separated from the hardware number by spaces or other non-alphanumeric bytes.
  const after = s.slice(hw.at + 10, hw.at + 10 + 26).match(/^[^0-9A-Za-z]{0,16}(\d{10})(?!\d)/);
  const before = s.slice(Math.max(0, hw.at - 26), hw.at).match(/(?<!\d)(\d{10})[^0-9A-Za-z]{0,16}$/);
  const n = after ? after[1] : before ? before[1] : "";
  if (n && !/^0281/.test(n)) { software = n; softwareFrom = "next to the hardware number"; }
 }
 return {partNumber: pn ? pn.v : "", hardware: hw ? hw.v : "", software, softwareFrom, vag: !!pn, petrol};
}
/** What to warn about for an identification from ecuIdent: [] for a plausible VAG EDC15 read. */
function identWarnings(id) {
 return [id.petrol ? PETROL : "", id.vag ? "" : NOT_VAG].filter(Boolean);
}
if (typeof module === "object" && module.exports) module.exports = {SIZES: EDC15_SIZES, EDC15_SIZES, NOT_VAG, PETROL, sizeProblem, ecuIdent, identWarnings};
