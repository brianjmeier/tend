#!/usr/bin/env python3
"""Two comparison sheets for Brian's open rulings: every ACCENT option and every
FONT option, each on one screen, the same UI fragment repeated per option."""
from lib import *

BRASS_DARK = "#d8ab66"       # Tend's dark accent today (ui/src/styles.css)
BLUE_LIGHT = "#2653c5"       # Tend's light accent today


def hex_rgb(h):
    h = h.lstrip('#'); return f"{int(h[0:2], 16)} {int(h[2:4], 16)} {int(h[4:6], 16)}"


def with_accent(t, accent, text=None):
    u = dict(t)
    u['accent'] = accent
    u['accent_wash'] = f"rgb({hex_rgb(accent)} / {'9%' if t is S2_LIGHT else '14%'})"
    u['accent_text'] = text or accent
    return u


def fragment(t, font=None):
    """Where the accent shows: inbox count · link · keyboard focus ring · lean chip · selected shape · linked card ring."""
    ff = f"font-family:{font};" if font else ""
    focus = f"box-shadow:0 0 0 2px {t['paper']}, 0 0 0 4px {t['accent']};"
    row = lambda ic, label, tail="": (f'<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 8px; border-radius:6px; font-size:12.5px; color:{t["ink"]};">'
                                      f'<span style="color:{t["muted"]};">{icon(ic, 14)}</span><span style="flex:1;">{label}</span>{tail}</div>')
    side = (f'<div style="width:118px; flex:none; padding:6px 6px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">'
            + row("inbox", "Inbox", chip(t, "5", "accent")) + row("map", "Home")
            + f'<div style="display:flex; align-items:center; gap:6px; height:26px; margin-top:4px; padding:0 8px; border-radius:6px; background:{t["selected"]}; font-size:12px; color:{t["ink"]};">{dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint</span></div>'
            + f'<div style="display:flex; align-items:center; gap:6px; height:26px; padding:0 8px; font-size:12px; color:{t["ink"]};">{dot(t["amber"], 6)}<span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Assess Deadline</span></div></div>')
    head_row = (f'<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 10px; border-bottom:1px solid {t["line"]};">'
                f'<span style="font-size:13px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming</span><span style="flex:1;"></span>'
                f'<span style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:{t["muted"]};">{dot(t["green"], 6)} settled</span>'
                f'<span style="border-radius:6px; {focus}">{press(t, "Watch", "quiet", None, "sm")}</span></div>')
    prose = (f'<p style="margin:8px 10px 6px; font-size:12.5px; line-height:1.5; color:{t["ink"]};">Changes requested on <a href="#" style="color:{t["accent_text"]}; text-decoration:none;">#3075</a> — the registry migration conflicts with main.</p>')
    card = (f'<div style="margin:0 10px; padding:6px 8px; border:1px solid {t["accent"]}; border-radius:8px; background:{t["card"]}; box-shadow:0 0 0 3px {t["accent_wash"]};">'
            f'<div style="display:flex; align-items:center; gap:6px;"><span style="display:inline-grid; place-items:center; width:14px; height:14px; border-radius:50%; border:1.5px solid {t["accent"]}; background:{t["accent"]}; color:{t["paper"]};">{icon("check", 9, 2.5)}</span>'
            f'<span style="font-size:12.5px; font-weight:600; color:{t["ink"]};">Emit only</span><span style="flex:1;"></span>{chip(t, "lean", "accent", False)}</div></div>')
    shape = (f'<div style="position:relative; margin:10px 10px 0 10px; height:44px;">'
             f'<div style="position:absolute; left:0; top:4px; width:120px; height:34px; border:1.5px solid {t["accent"]}; border-radius:6px; background:{t["surface"]}; display:grid; place-items:center; font-size:11px; color:{t["ink"]};">supervisor</div>'
             + ''.join(f'<span style="position:absolute; left:{x}px; top:{y}px; width:6px; height:6px; border:1.5px solid {t["accent"]}; background:{t["surface"]}; border-radius:1px;"></span>' for x, y in [(-3, 1), (117, 1), (-3, 35), (117, 35)])
             + f'<div style="position:absolute; left:136px; top:2px; width:130px; padding:5px 8px; border:1.5px solid {t["ink"]}; border-radius:7px; background:{t["surface"]}; box-shadow:0 0 0 3px {t["accent_wash"]}; border-color:{t["accent"]};">'
             f'<div style="font-size:11.5px; font-weight:600; color:{t["ink"]};">rank worker</div><div style="display:flex; align-items:center; gap:5px; font-size:10.5px; color:{t["muted"]};">{dot(t["green"], 5)} working · 14m</div></div></div>')
    main = f'<div style="flex:1; min-width:0; background:{t["surface"]};">{head_row}{prose}{card}{shape}</div>'
    return f'<div style="display:flex; width:400px; height:230px; overflow:hidden; border:1px solid {t["line_strong"]}; border-radius:10px; background:{t["paper"]}; {ff}">{side}{main}</div>'


def panel(t, title, sub, body, w=400):
    return (f'<div style="width:{w}px;"><div style="display:flex; align-items:baseline; gap:8px; margin:0 0 8px 2px;"><span style="font-size:13px; font-weight:600; color:{t["ink"]};">{title}</span>'
            f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{sub}</span></div>{body}</div>')


ACCENTS = [
    ("A · indigo, both", (S2_LIGHT['accent'], S2_LIGHT['accent_text']), ("#8087e6", "#9aa0f0"), "as first drawn"),
    ("B · indigo light, brass dark — RULED, with champagne #d9b477", (S2_LIGHT['accent'], S2_LIGHT['accent_text']), (S2_DARK['accent'], S2_DARK['accent_text']), "the ruling: indigo light · champagne dark (see the brass sheet)"),
    ("C · Tend blue light, brass dark", (BLUE_LIGHT, "#2046a8"), (BRASS_DARK, "#e6c079"), "today's two accents on the neutral skin"),
    ("D · ink, no hue", (S2_LIGHT['ink'], S2_LIGHT['ink']), (S2_DARK['ink'], S2_DARK['ink']), "focus, links and counts in ink; only the dots carry colour"),
]


def accent_sheet():
    t = S2_LIGHT
    cols = ''
    for name, (la, lt), (da, dt), note in ACCENTS:
        L = with_accent(S2_LIGHT, la, lt); D = with_accent(S2_DARK, da, dt)
        cols += (f'<div style="display:flex; flex-direction:column; gap:10px;">'
                 f'<div style="margin-left:2px;"><div style="font-size:13.5px; font-weight:600; color:{t["ink"]};">{name}</div><div style="font-size:11.5px; color:{t["muted"]};">{note}</div>'
                 f'<div style="display:flex; gap:8px; margin-top:8px;"><div style="flex:1; height:44px; border-radius:8px; background:{la}; display:flex; align-items:flex-end; padding:5px 8px; font-family:{MONO}; font-size:11px; color:#fff;">light {la}</div><div style="flex:1; height:44px; border-radius:8px; background:{da}; display:flex; align-items:flex-end; padding:5px 8px; font-family:{MONO}; font-size:11px; color:#111;">dark {da}</div></div></div>'
                 f'{fragment(L)}{fragment(D)}</div>')
    body = (f'<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:{t["ink"]};">Accent — four options, light and dark</span>'
            f'<span style="font-size:12px; color:{t["muted"]};">the accent appears only here: inbox count · link · keyboard focus ring · lean chip · answered card · selected shape · linked-card ring</span></div>'
            f'<div style="display:grid; grid-template-columns:repeat(4, 400px); gap:32px;">{cols}</div></div>')
    return head(t) + f'<div style="width:1800px; height:700px; background:{t["paper"]};">{body}</div>' + FOOT


import base64
from pathlib import Path as _P
_soehne = next(iter(sorted(_P("fonts").glob("soehne*")) + sorted(_P("fonts").glob("Soehne*")) + sorted(_P("fonts").glob("Sohne*"))), None)
SOEHNE_CSS = ""
if _soehne:
    _fmt = "woff2" if _soehne.suffix == ".woff2" else ("woff" if _soehne.suffix == ".woff" else "opentype")
    SOEHNE_CSS = "@font-face { font-family: 'Söhne'; font-weight: 400 700; src: url(data:font/" + _fmt + ";base64," + base64.b64encode(_soehne.read_bytes()).decode() + ") format('" + _fmt + "'); }"

FONTS = [
    ("A · System sans", "-apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif", "SF Pro on the Mac, Segoe on Windows; ships nothing", ""),
    ("B · Geist — RULED", "'Geist', " + SANS, "Vercel's face; the Linear/Cursor feel", "Geist"),
    ("C · Inter", "'Inter', " + SANS, "the default of most product UIs", "Inter"),
    ("D · IBM Plex Sans", "'IBM Plex Sans', " + SANS, "warmer, more character at 13px", "IBM Plex Sans"),
    ("E · Söhne", "'Söhne', 'Soehne', " + SANS, "Klim, licensed — " + ("embedded from fonts/" if _soehne else "NOT INSTALLED: shows system sans until a licensed woff2 is dropped in design/fonts/soehne.woff2"), "Söhne"),
]


def font_sheet():
    t = S2_LIGHT
    links = '<style>' + ''.join(FACES.get(q, '') for _, _, _, q in FONTS) + SOEHNE_CSS + '</style>'
    cols = ''
    for name, fam, note, _ in FONTS:
        sample = (f'<div style="margin-top:10px; padding:10px 12px; border:1px solid {t["line"]}; border-radius:8px; background:{t["surface"]}; font-family:{fam};">'
                  f'<div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Extract Sprint Grooming Action Items</div>'
                  f'<div style="font-size:11.5px; color:{t["muted"]};">Workers · dev-brian · monorepo/main · Kimi K3 · 2h</div>'
                  f'<p style="margin:8px 0 0; font-size:13.5px; line-height:1.55; color:{t["ink"]};">Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately.</p>'
                  f'<div style="display:flex; gap:6px; margin-top:8px;">{press(t, "Start worker", "primary", "bolt", "sm")}{press(t, "Watch", "quiet", None, "sm")}{chip(t, "monorepo")}{chip(t, "needs you", "amber", False)}</div>'
                  f'<div style="margin-top:8px; font-size:12.5px; color:{t["ink"]};">0123456789 · Illegal — l1I O0 · fixing · settled · needs you</div></div>')
        cols += (f'<div><div style="font-size:13.5px; font-weight:600; color:{t["ink"]};">{name}</div><div style="font-size:11.5px; color:{t["muted"]};">{note}</div>'
                 f'{fragment(t, font=fam)}{sample}</div>')
    body = (f'<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:{t["ink"]};">Font — five options, the same fragment and sample</span>'
            f'<span style="font-size:12px; color:{t["muted"]};">mono stays ui-monospace, the hand line stays Caveat in every option</span></div>'
            f'<div style="display:grid; grid-template-columns:repeat(5, 400px); gap:32px;">{cols}</div></div>')
    return head(t).replace('<helmet>', '<helmet>' + links, 1) + f'<div style="width:2230px; height:560px; background:{t["paper"]};">{body}</div>' + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("OptionsAccent.dc.html", accent_sheet())
    write("OptionsFont.dc.html", font_sheet())
