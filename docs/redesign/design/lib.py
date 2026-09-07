#!/usr/bin/env python3
"""Shared pieces for the Tend redesign audit canvas.

Current-state artboards are screenshots (pw/shots → img/*.jpg). Proposal
artboards are drawn here. Tokens for 'S1' (clean-up) start from
tend/ui/src/design-system.css and soften the lines; 'S2' (reimagine) is a
neutral system in the spirit of Linear / Cursor / Excalidraw.
"""

from fonts.faces import FACES

SANS = "'Geist', -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
HAND = "'Caveat', 'Bradley Hand', 'Chalkboard SE', cursive"

# ——— palettes ———
S1_LIGHT = dict(
    paper="#faf7f0", paper_deep="#f3efe6", surface="#fffdf8", card="#ffffff",
    ink="#212123", muted="#6f6b66", faint="#9d9891",
    line="rgb(33 33 35 / 9%)", line_strong="rgb(33 33 35 / 16%)",
    accent="#3f5fbf", accent_wash="rgb(63 95 191 / 8%)", accent_text="#2f4aa0",
    green="#3f7a3a", amber="#9a6b12", red="#b5493d", red_wash="rgb(181 73 61 / 8%)",
    hover="rgb(33 33 35 / 4%)", selected="rgb(33 33 35 / 6%)",
    shadow="0 1px 2px rgb(33 33 35 / 6%)", pop="0 8px 24px rgb(33 33 35 / 12%), 0 0 0 1px rgb(33 33 35 / 6%)",
)
S1_DARK = dict(
    paper="#1a1917", paper_deep="#151412", surface="#211f1c", card="#262420",
    ink="#ece7de", muted="#a19b91", faint="#6f6a62",
    line="rgb(236 231 222 / 8%)", line_strong="rgb(236 231 222 / 14%)",
    accent="#c9a45f", accent_wash="rgb(201 164 95 / 12%)", accent_text="#d8b672",
    green="#9ccb8a", amber="#e2bd6d", red="#ef8f80", red_wash="rgb(239 143 128 / 10%)",
    hover="rgb(236 231 222 / 5%)", selected="rgb(236 231 222 / 8%)",
    shadow="none", pop="0 8px 24px rgb(0 0 0 / 40%), 0 0 0 1px rgb(236 231 222 / 8%)",
)
S2_LIGHT = dict(
    paper="#f7f7f5", paper_deep="#f0f0ee", surface="#ffffff", card="#ffffff",
    ink="#1a1a1c", muted="#6a6a72", faint="#6a6a72", turn="#f0f0ee",
    line="rgb(26 26 28 / 8%)", line_strong="rgb(26 26 28 / 14%)",
    accent="#5b63c9", accent_wash="rgb(91 99 201 / 9%)", accent_text="#4a52b8",
    green="#387f4b", amber="#a06b0d", red="#b94237", red_wash="rgb(185 66 55 / 8%)",
    hover="rgb(26 26 28 / 4%)", selected="rgb(26 26 28 / 6%)",
    shadow="0 1px 2px rgb(26 26 28 / 5%)", pop="0 12px 32px rgb(26 26 28 / 14%), 0 0 0 1px rgb(26 26 28 / 6%)",
)
S2_DARK = dict(
    paper="#151517", paper_deep="#111113", surface="#1c1c1f", card="#25252a",
    ink="#ebebee", muted="#a3a3ab", faint="#9a9aa2", turn="#2b2b31",
    line="rgb(255 255 255 / 10%)", line_strong="rgb(255 255 255 / 16%)",
    accent="#d9b477", accent_wash="rgb(217 180 119 / 14%)", accent_text="#e3c58a",
    green="#7fca8f", amber="#e0bb66", red="#f08a7e", red_wash="rgb(240 138 126 / 12%)",
    hover="rgb(255 255 255 / 5%)", selected="rgb(255 255 255 / 8%)",
    shadow="none", pop="0 12px 32px rgb(0 0 0 / 50%), 0 0 0 1px rgb(255 255 255 / 8%)",
)


def head(t, extra_css=""):
    return f'''<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
  <style>{FACES["Caveat"]}
{FACES["Geist"]}</style>
  <style>
    body {{ margin: 0; background: {t['paper']}; color: {t['ink']}; font-family: {SANS}; font-size: 13px; line-height: 1.4; -webkit-font-smoothing: antialiased; }}
    a {{ color: {t['accent_text']}; text-decoration: none; }} a:hover {{ text-decoration: underline; }}
    button {{ font: inherit; }}
    * {{ box-sizing: border-box; }}
    {extra_css}
  </style>
</helmet>
'''


FOOT = '''</x-dc>
</body>
</html>
'''

ICONS = {
    "search": '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    "settings": '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    "archive": '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    "inbox": '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
    "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
    "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    "dots": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    "chevron_r": '<path d="m9 18 6-6-6-6"/>',
    "chevron_d": '<path d="m6 9 6 6 6-6"/>',
    "chevron_l": '<path d="m15 18-6-6 6-6"/>',
    "split": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
    "panel_left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    "board": '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
    "pencil": '<path d="M21.2 6.8a1 1 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z"/><path d="m15 5 4 4"/>',
    "play": '<path d="m6 3 14 9-14 9V3z"/>',
    "square": '<rect width="12" height="12" x="6" y="6" rx="2"/>',
    "send": '<path d="M14.5 2.5 3 10.5l7 2 2 7 2.5-11.5"/>',
    "paperclip": '<path d="m21.4 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    "brain": '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/>',
    "terminal": '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
    "file": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    "wrench": '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    "github": '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
    "pointer": '<path d="M12.586 12.586 19 19"/><path d="M3.688 3.037a.497.497 0 0 0-.651.651l6.5 15.999a.501.501 0 0 0 .947-.062l1.569-6.083a2 2 0 0 1 1.448-1.479l6.124-1.579a.5.5 0 0 0 .063-.947z"/>',
    "hand": '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    "sparkles": '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    "arrow_ur": '<path d="M13 5h6v6"/><path d="M19 5 5 19"/>',
    "type": '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
    "external": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    "check": '<path d="M20 6 9 17l-5-5"/>',
    "command": '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
    "home": '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    "refresh": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    "users": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    "git": '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
    "list": '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
    "map": '<path d="M14.1 6 8 3 2 6v15l6-3 6 3 6-3V3l-2.1 1"/><path d="M8 3v15"/><path d="M14 6v15"/>',
    "leaf": '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    "bolt": '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    "clock": '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    "shapes": '<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>',
    "kbd": '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>',
}


def icon(name, size=16, sw=1.75, style=""):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" '
            f'style="display:block; flex:none; {style}">{ICONS[name]}</svg>')


def ibtn(t, name, size=16, title="", active=False, extra=""):
    bg = t['selected'] if active else 'transparent'
    return (f'<button type="button" title="{title}" style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; '
            f'border:0; border-radius:6px; background:{bg}; color:{t["muted"]}; cursor:pointer; {extra}">{icon(name, size)}</button>')


def dot(color, size=7, hollow=False, style=""):
    fill = 'transparent' if hollow else color
    return f'<span style="display:inline-block; flex:none; width:{size}px; height:{size}px; border-radius:50%; background:{fill}; border:1.5px solid {color}; {style}"></span>'


def chip(t, text, tone="neutral", mono=True):
    fam = MONO if mono else SANS
    colors = {
        "neutral": (t['muted'], t['hover']),
        "accent": (t['accent_text'], t['accent_wash']),
        "green": (t['green'], 'transparent'),
        "amber": (t['amber'], 'transparent'),
        "red": (t['red'], t['red_wash']),
    }[tone]
    return (f'<span style="display:inline-flex; align-items:center; height:18px; padding:0 6px; border-radius:4px; '
            f'font-family:{fam}; font-size:11px; color:{colors[0]}; background:{colors[1]}; white-space:nowrap;">{text}</span>')


def kbd(t, keys):
    return (f'<span style="display:inline-flex; align-items:center; height:18px; padding:0 5px; border-radius:4px; border:1px solid {t["line_strong"]}; '
            f'font-family:{MONO}; font-size:10.5px; color:{t["muted"]}; background:{t["surface"]};">{keys}</span>')


def press(t, label, kind="quiet", icon_name=None, size="md"):
    """kind: primary | quiet | ghost | danger"""
    h = 28 if size == "md" else 24
    pad = "0 10px" if size == "md" else "0 8px"
    styles = {
        "primary": f'background:{t["ink"]}; color:{t["paper"]}; border:1px solid transparent;',
        "quiet": f'background:{t["surface"]}; color:{t["ink"]}; border:1px solid {t["line_strong"]}; box-shadow:{t["shadow"]};',
        "ghost": f'background:transparent; color:{t["muted"]}; border:1px solid transparent;',
        "danger": f'background:transparent; color:{t["red"]}; border:1px solid {t["line_strong"]};',
        "accent": f'background:{t["accent"]}; color:#fff; border:1px solid transparent;',
    }[kind]
    ic = f'{icon(icon_name, 14)}' if icon_name else ''
    return (f'<button type="button" style="display:inline-flex; align-items:center; gap:6px; height:{h}px; padding:{pad}; border-radius:6px; '
            f'font-size:12.5px; font-weight:500; cursor:pointer; white-space:nowrap; {styles}">{ic}{label}</button>')


def ci_mark(t, ok):
    """CI pass/fail as a drawn 11px icon (never a font glyph)."""
    color = t['green'] if ok else t['red']
    return f'<span style="display:inline-flex; vertical-align:-1px; color:{color};">{icon("check" if ok else "x", 11, 2.25)}</span>'


def note_text(t, text, color=None):
    return f'<span style="font-size:12px; color:{color or t["muted"]};">{text}</span>'


def option_card(t, key, title, body, lean=False, chosen=False):
    """An answer the agent offers: press it to answer. No second button row."""
    ring = f'border-color:{t["accent"]}; box-shadow:0 0 0 3px {t["accent_wash"]};' if chosen else ''
    mark = (f'<span style="display:inline-grid; place-items:center; width:16px; height:16px; border-radius:50%; border:1.5px solid {t["accent"] if chosen else t["line_strong"]}; background:{t["accent"] if chosen else "transparent"}; color:#fff;">{icon("check", 10, 3) if chosen else ""}</span>')
    lean_chip = f'<span style="margin-left:auto;">{chip(t, "lean", "accent", False)}</span>' if lean else ''
    return (f'<button type="button" style="display:flex; align-items:flex-start; gap:10px; width:100%; margin:6px 0; padding:9px 12px; text-align:left; border-radius:8px; border:1px solid {t["line_strong"]}; background:{t["card"]}; box-shadow:{t["shadow"]}; cursor:pointer; {ring}">'
            f'<span style="padding-top:2px;">{mark}</span><span style="flex:1; min-width:0;"><span style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{key}</span>{title}{lean_chip}</span>'
            f'<span style="display:block; margin-top:2px; font-size:12.5px; line-height:1.45; color:{t["muted"]};">{body}</span></span></button>')
