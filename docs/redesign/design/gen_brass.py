#!/usr/bin/env python3
"""Dark-mode brass alternatives, the same dark fragment per candidate."""
from lib import *
from gen_options import fragment, with_accent, BRASS_DARK


def lum(h):
    h = h.lstrip('#'); r, g, b = (int(h[i:i+2], 16) / 255 for i in (0, 2, 4))
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def contrast(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


BRASS = [
    (BRASS_DARK, "current", "today's dark accent — warm, a little orange"),
    ("#e0b56b", "sunnier", "one step brighter; more presence on the ring"),
    ("#d9b477", "champagne — RULED", "paler and softer; less saturated; now S2_DARK.accent"),
    ("#cbb27e", "greyed brass", "desaturated, Linear-like; calmest"),
    ("#c8a25a", "antique", "deeper and more olive; oldest-looking"),
    ("#d4a74f", "gold", "more saturated, more yellow"),
    ("#e3c58a", "pale gold", "lightest; best contrast, least colour"),
]


def sheet():
    t = S2_LIGHT
    cols = ''
    for hex_, name, note in BRASS:
        D = with_accent(S2_DARK, hex_, hex_)
        cr = contrast(hex_, S2_DARK['paper'])
        cols += (f'<div><div style="display:flex; align-items:baseline; gap:8px;"><span style="font-size:13.5px; font-weight:600; color:{t["ink"]};">{name}</span>'
                 f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{hex_} · {cr:.1f}:1 on {S2_DARK["paper"]}</span></div>'
                 f'<div style="font-size:11.5px; color:{t["muted"]};">{note}</div>'
                 f'<div style="height:36px; margin:8px 0 10px; border-radius:8px; background:{hex_};"></div>{fragment(D)}</div>')
    body = (f'<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:{t["ink"]};">Brass — dark alternatives to {BRASS_DARK}</span>'
            f'<span style="font-size:12px; color:{t["muted"]};">the same dark fragment; contrast is the accent as text on the dark paper (4.5:1 is the floor for links)</span></div>'
            f'<div style="display:grid; grid-template-columns:repeat(4, 400px); gap:32px 32px;">{cols}</div></div>')
    return head(t) + f'<div style="width:1800px; height:820px; background:{t["paper"]};">{body}</div>' + FOOT


if __name__ == "__main__":
    from pathlib import Path
    Path("OptionsBrass.dc.html").write_text(sheet())
