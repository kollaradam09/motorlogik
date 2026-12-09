# C167 analysis scripts (ME7)

Small helpers used to find calibration values in ME7.5 code. They read a bin; they never change it.
They were used to find every pressure value for a 5120 hPa rescale of 8N0906018BH 1037362999.

Set these first (PowerShell: `$env:ME7_BIN = "..."`):

- `ME7_BIN`: the bin to analyse (needed by `partner.py` and `rev.py`).
- `ME7_CSV`: optional WinOLS/DAMOS CSV export; `ann.py` then shows map names.
- `ME7_PTYPE`: output of `ptype.py` read by `funcs.py` and `partner.py` (default `ptype.txt`).

The scripts read `ori.pkl` from the current folder; make it with `xref.py`. Run Python with `-I`.

## Disassembly and search

- `c167.py`: minimal C166/C167 disassembler (linear sweep, EXTP/EXTS aware). DPPs assumed 0x204/0x205/0xE0/0x3, as in 8N0906018BH 1037362999.
- `xref.py <bin> ori.pkl`: disassembles the code areas into the pickle the other scripts read.
- `q.py ori.pkl <regex>`: instructions whose text matches.
- `ctx.py ori.pkl ADDR[:before:after] ...`: instructions around an address.
- `ann.py FROM TO`: annotated listing, with map names when `ME7_CSV` is set.
- `around.py ADDR[:before:after] ...`: like `ctx.py`, annotated.
- `lk.py`: every table lookup with its table address and inputs (writes `lookups.pkl` / `lookups.txt`).

## Following pressures

1. `ptype.py <seeds> w > ptype.txt`: follows values from the comma-separated seed RAM addresses through copies, filters, sums, comparisons, byte copies and stack passes. The first line lists the RAM variables found; the rest lists the calibration values, map axes and code constants they meet. With `w` it also widens through ADD/SUB/CMP. It does not follow values through multiplications or divisions: check those by hand.
2. `funcs.py`: functions that touch a traced variable, with the calibration addresses they read that `ptype.py` did not classify.
3. `partner.py <file of hex offsets>`: for each calibration offset, its byte and word value and up to three uses (the next instruction using the loaded register, or the RAM variable it is compared with).
4. `rev.py FROM TO "<offsets>"`: code around each use of the given offsets inside an address range.
