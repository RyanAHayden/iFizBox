#!/usr/bin/env python3
"""The contact sheet of tools/sim-sweep.sh: sweep_sheet.py REPORT.tsv OUT.html (stdlib only).
REPORT rows: preset, page, image file (or -), faults ("a;b;") or "skipped: why"."""
import html
import sys


def main(argv):
    rows = [l.rstrip("\n").split("\t") for l in open(argv[1]) if l.strip()]
    presets = list(dict.fromkeys(r[0] for r in rows))
    flagged = sum(1 for r in rows if r[2] != "-" and r[3])
    out = ["<!doctype html><meta charset=utf-8><title>Simulator device sweep</title>",
           "<style>body{font:14px sans-serif;margin:16px}.row{display:flex;gap:10px;align-items:flex-start;overflow-x:auto}"
           ".c{flex:0 0 220px}.c img{width:220px;border:3px solid #3a3}.c.bad img{border-color:#d22}"
           ".bad .f{color:#d22;font-weight:bold}.skip{color:#a60}</style>",
           f"<h1>Simulator device sweep</h1><p>{len(rows)} cells, <b>{flagged}</b> flagged.</p>"]
    for p in presets:
        out.append(f"<h2>{html.escape(p)}</h2><div class=row>")
        for r in (r for r in rows if r[0] == p):
            if r[2] == "-":
                out.append(f"<p class=skip>{html.escape(r[3])}</p>")
                continue
            bad = " bad" if r[3] else ""
            f = "".join(f"<div class=f>{html.escape(x)}</div>" for x in r[3].split(";") if x)
            out.append(f"<div class='c{bad}'><b>{html.escape(r[1])}</b><a href='{html.escape(r[2])}'>"
                       f"<img src='{html.escape(r[2])}' loading=lazy></a>{f}</div>")
        out.append("</div>")
    open(argv[2], "w").write("\n".join(out))


main(sys.argv)
