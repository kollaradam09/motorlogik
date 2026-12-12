// Draws an app's icon (a rounded square in the family's COLOR, two white slashes) as a 512 px PNG.
// Run it in the app's folder: it reads family.json and writes resources/icon.png.
// with no image libraries: 4x4 supersampled shapes, encoded with zlib.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const S = 512, k = S / 256, SS = 4;
const hex = JSON.parse(readFileSync("family.json", "utf8")).COLOR;
const colour = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const inRound = (x, y) => {
  const r = 64 * k, cx = Math.min(Math.max(x, r), S - r), cy = Math.min(Math.max(y, r), S - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const quad = pts => pts.map(([x, y]) => [x * k, y * k]);
const slashes = [quad([[44, 188], [104, 68], [144, 68], [84, 188]]), quad([[114, 188], [174, 68], [214, 68], [154, 188]])];
const inPoly = (x, y, p) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S; x++) {
    let a = 0, w = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
      if (!inRound(px, py)) continue;
      a++;
      if (slashes.some(p => inPoly(px, py, p))) w++;
    }
    const o = y * (S * 4 + 1) + 1 + x * 4, f = a ? w / a : 0;
    for (let c = 0; c < 3; c++) raw[o + c] = Math.round(colour[c] * (1 - f) + 255 * f);
    raw[o + 3] = Math.round((a / (SS * SS)) * 255);
  }
}

const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), cr = Buffer.alloc(4);
  len.writeUInt32BE(data.length); cr.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, cr]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
writeFileSync(join(process.cwd(), "resources/icon.png"), png);
console.log("resources/icon.png", png.length, "bytes");
