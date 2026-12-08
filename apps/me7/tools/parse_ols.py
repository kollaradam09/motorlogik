"""Extracts map definitions (scaling, axes) from a WinOLS 5 project (.ols) for the ME7 editor.

Each map record in the .ols holds a unit string followed by a 1-byte flag, the factor and
offset as doubles and the data address. Each axis has the same shape followed by a 32-bit
data type (1 = 8-bit, 2 = 16-bit). The map list (.csv) gives the names, sizes and addresses.

Usage: python -I parse_ols.py <project.ols> <maplist.csv> <stock.bin> <out.json>
"""
import csv, json, struct, sys

ols = open(sys.argv[1], "rb").read()
rows = list(csv.reader(open(sys.argv[2], encoding="latin1"), delimiter=";"))[1:]
binf = open(sys.argv[3], "rb").read()


def unit_before(p):
    """Return (unit, factor, offset) for the record whose doubles end at p, or None."""
    fac, off = struct.unpack_from("<dd", ols, p - 16)
    # unit string: [u32 len][chars][0x00 flag] directly before the doubles
    for ln in range(0, 24):
        s = p - 16 - 1 - ln
        if s < 4:
            break
        if struct.unpack_from("<I", ols, s - 4)[0] == ln and all(32 <= c < 127 for c in ols[s:s + ln]):
            return ols[s:s + ln].decode("latin1"), fac, off
    return None


def find_axes(start, limit=700):
    axes = []
    p = start
    end = min(len(ols) - 32, start + limit)
    while p < end and len(axes) < 2:
        ln = struct.unpack_from("<I", ols, p)[0]
        if 0 < ln < 20 and all(32 <= c < 127 for c in ols[p + 4:p + 4 + ln]) and ols[p + 4 + ln] == 0:
            q = p + 4 + ln + 1
            fac, off = struct.unpack_from("<dd", ols, q)
            kind, addr, dtype = struct.unpack_from("<III", ols, q + 16)
            if 0x10000 <= addr < 0x100000 and dtype in (1, 2, 3) and 1e-9 < abs(fac) < 1e6:
                width = 1 if dtype == 1 else 2
                if width == 2 and addr % 2:
                    addr += 1  # 16-bit axes sit on even addresses; WinOLS lists some one byte early
                axes.append({"unit": ols[p + 4:p + 4 + ln].decode("latin1"), "factor": fac, "offset": off,
                             "addr": addr, "width": width, "kind": kind})
                p = q + 28
                continue
        p += 1
    return axes


def hit_pos(addr):
    pat = struct.pack("<I", addr)
    i = ols.find(pat)
    while i != -1:
        u = unit_before(i) if i > 40 else None
        if u and 1e-9 < abs(u[1]) < 1e6:
            return i
        i = ols.find(pat, i + 1)
    return None

ALL_HITS = sorted(p for p in (hit_pos(int(r[0][1:], 16)) for r in rows if r[0].startswith("$") or r[0].startswith("0")) if p)

defs = []
seen = set()
for r in rows:
    name = r[2] or ""
    if r[1] == "Hexdump" or "x" not in r[3]:
        continue
    addr = int(r[0][1:], 16)
    nx, ny = map(int, r[3].split("x"))
    key = (addr, name)
    if key in seen:
        continue
    seen.add(key)
    pat = struct.pack("<I", addr)
    hit = None
    i = ols.find(pat)
    while i != -1:
        u = unit_before(i) if i > 40 else None
        if u and 1e-9 < abs(u[1]) < 1e6:
            end = struct.unpack_from("<I", ols, i + 4)[0]  # end address follows the start address
            hit = (i, u, end)
            break
        i = ols.find(pat, i + 1)
    if not hit:
        defs.append({"name": name, "title": r[1], "addr": addr, "nx": nx, "ny": ny, "found": False})
        continue
    i, (unit, fac, off), end = hit
    cells = nx * ny
    span = end - addr
    width = 2 if span >= 2 * cells else 1
    nxt = next((p for p in ALL_HITS if p > i + 8), len(ols))
    axes = find_axes(i + 9, limit=max(0, nxt - (i + 9)))
    signed = "grad kw" in unit.lower()
    d = {"signed": signed, "name": name, "title": r[1], "comment": r[4] if len(r) > 4 else "", "addr": addr, "nx": nx, "ny": ny,
         "width": width, "unit": unit, "factor": fac, "offset": off, "found": True, "span": span}
    # axis order in the record: x (columns) first, then y (rows); 1-D maps have one axis
    for ax, n in zip(axes, (nx, ny) if ny > 1 else (max(nx, ny),)):
        a, w = ax["addr"], ax["width"]
        raw = [binf[a + k] if w == 1 else struct.unpack_from("<H", binf, a + 2 * k)[0] for k in range(n)]
        ax["values"] = [round(v * ax["factor"] + ax["offset"], 4) for v in raw]
        ax["mono"] = all(b > a for a, b in zip(ax["values"], ax["values"][1:]))
    if nx > 1 or ny > 1:
        if ny > 1:
            d["x_axis"] = axes[0] if len(axes) > 0 else None
            d["y_axis"] = axes[1] if len(axes) > 1 else None
        else:
            d["x_axis"] = axes[0] if axes else None
    defs.append(d)

json.dump(defs, open(sys.argv[4], "w"), indent=1)
ok = sum(1 for d in defs if d.get("found"))
print(len(defs), "maps,", ok, "with scaling")
for d in defs:
    if d.get("name") in ("LAMFA", "KRKTE", "LDRXN", "KFZW", "KFZWOP", "KFLDRL", "KFLDIMX", "KFPED", "NMAX", "TABGBTS", "TABGSS", "KFURL", "KFPRG", "TVUB", "FKKVS", "KFMIRL"):
        xa, ya = d.get("x_axis"), d.get("y_axis")
        print(f"{d['name']:8s} w{d.get('width')} {d.get('unit')!r} f={d.get('factor'):.6g} o={d.get('offset'):.6g}",
              "| X", (xa["unit"], xa["values"][:4], "...", xa["values"][-1]) if xa else None,
              "| Y", (ya["unit"], ya["values"][:4], "...", ya["values"][-1]) if ya else None)
