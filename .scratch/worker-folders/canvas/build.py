"""Generates the .dc.html artboards. Values are lifted from
packages/kit/src/design-system.css, rows.tsx, primitives.tsx, panes.tsx."""
from pathlib import Path

HERE = Path(__file__).parent

LIGHT = dict(
    paper="#f7f7f5", paper_deep="#f0f0ee", surface="#ffffff", card="#ffffff",
    ink="#1a1a1c", muted="#6a6a72", faint="#6a6a72",
    line="rgba(26,26,28,0.08)", line_strong="rgba(26,26,28,0.14)",
    accent="#5b63c9", accent_wash="rgba(91,99,201,0.09)", accent_text="#4a52b8",
    green="#387f4b", amber="#a06b0d", red="#b94237", red_wash="rgba(185,66,55,0.08)",
    hover="rgba(26,26,28,0.04)", selected="rgba(26,26,28,0.06)",
    shadow_card="0 1px 2px rgba(26,26,28,0.05)",
    shadow_pop="0 12px 32px rgba(26,26,28,0.14), 0 0 0 1px rgba(26,26,28,0.06)",
)
DARK = dict(
    paper="#151517", paper_deep="#111113", surface="#1c1c1f", card="#25252a",
    ink="#ebebee", muted="#a3a3ab", faint="#9a9aa2",
    line="rgba(255,255,255,0.10)", line_strong="rgba(255,255,255,0.16)",
    accent="#d9b477", accent_wash="rgba(217,180,119,0.14)", accent_text="#e3c58a",
    green="#7fca8f", amber="#e0bb66", red="#f08a7e", red_wash="rgba(240,138,126,0.12)",
    hover="rgba(255,255,255,0.05)", selected="rgba(255,255,255,0.08)",
    shadow_card="none",
    shadow_pop="0 12px 32px rgba(0,0,0,0.50), 0 0 0 1px rgba(255,255,255,0.08)",
)

HEAD = """<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400..600&family=Caveat:wght@400..700&display=swap">
  <style>
    body { margin: 0; }
    * { box-sizing: border-box; }
    a { color: #4a52b8; text-decoration: none; }
    a:hover { color: #5b63c9; }
  </style>
</helmet>
"""
TAIL = """</x-dc>
</body>
</html>
"""

SANS = '"Geist", -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif'
MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
HAND = '"Caveat", "Bradley Hand", cursive'

# ——— the seven grid tracks of a Row (rows.tsx), with the grip gutter added ———
ROW_COLS = "12px 14px minmax(120px,1fr) 110px minmax(60px,1fr) minmax(150px,2fr) 40px minmax(74px,auto)"

DOT = {  # DOT_LOOK (primitives.tsx)
    "working": ("green", "green"), "settled": ("green", "green"),
    "needs": ("amber", "amber"), "returned": ("faint", None),
    "resting": ("faint", None), "queued": ("green", None),
}
QUIET = ("resting", "gone")


def dot(c, state, size=7):
    border, fill = DOT[state]
    anim = " animation: tend-working 1.6s ease-in-out infinite;" if state == "working" else ""
    return (f'<span style="width:{size}px;height:{size}px;border-radius:999px;border:1.5px solid {c[border]};'
            f'background:{c[fill] if fill else "transparent"};flex:none;{anim}"></span>')


def grip(c, shown):
    """The drag handle: a 2x3 dot grip in the reserved leading gutter."""
    op = "1" if shown else "0"
    d = f'<span style="width:2px;height:2px;border-radius:999px;background:{c["faint"]};display:block;"></span>'
    col = f'<span style="display:flex;flex-direction:column;gap:2px;">{d}{d}{d}</span>'
    return (f'<span style="display:flex;gap:2px;opacity:{op};justify-content:center;'
            f'cursor:grab;">{col}{col}</span>')


def chip(c, text, tone="neutral"):
    look = {"neutral": (c["muted"], c["hover"]), "accent": (c["accent_text"], c["accent_wash"])}[tone]
    return (f'<span style="display:inline-flex;height:18px;align-items:center;border-radius:4px;padding:0 6px;'
            f'font-family:{MONO};font-size:11px;color:{look[0]};background:{look[1]};white-space:nowrap;">{text}</span>')


def kbd(c, text):
    return (f'<kbd style="display:inline-flex;height:18px;align-items:center;border-radius:4px;'
            f'border:1px solid {c["line_strong"]};background:{c["surface"]};padding:0 5px;font-family:{MONO};'
            f'font-size:10.5px;color:{c["muted"]};">{text}</kbd>')


def verbs(c, shown):
    op = "1" if shown else "0"
    def icon(path):
        return (f'<span style="display:inline-flex;width:24px;height:24px;align-items:center;justify-content:center;'
                f'color:{c["muted"]};"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
                f'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{path}</svg></span>')
    pencil = icon('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>')
    split = icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>')
    dots = icon('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>')
    return f'<span style="display:flex;justify-content:flex-end;gap:1px;opacity:{op};">{pencil}{split}{dots}</span>'


def row(c, *, name, state, word, age, hand="", chips=(), hovered=False, child=False,
        inside=None, dim=False, lifted=False, gap=False, grip_shown=None, focus=False):
    """One session row — rows.tsx geometry: 38px, gap 12, pl-3, pr-2, border-b."""
    if gap:
        return (f'<div style="height:38px;border-radius:6px;border:1px dashed {c["line_strong"]};'
                f'background:{c["hover"]};"></div>')
    bg = c["hover"] if hovered else "transparent"
    if focus:
        outline = f"outline:2px solid {c['accent']};outline-offset:-2px;"
    else:
        outline = ""
    shadow = f"box-shadow:{c['shadow_pop']};" if lifted else ""
    if lifted:
        bg = c["surface"]
    name_color = c["muted"] if state in QUIET else c["ink"]
    weight = "400" if child else "500"
    inside_chip = ""
    if inside:
        inside_chip = (f'<span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;flex:none;'
                       f'font-family:{MONO};font-size:11px;color:{c["muted"]};">'
                       f'<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
                       f'stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>{inside} inside</span>')
    tick = ""
    if state == "returned":
        tick = (f'<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="{c["green"]}" stroke-width="2.2" '
                f'stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>')
    chips_html = "".join(chip(c, t) for t in chips)
    pad_left = "34px" if child else "12px"
    opacity = "opacity:0.4;" if dim else ""
    return f'''<div style="display:grid;grid-template-columns:{ROW_COLS};align-items:center;gap:12px;height:38px;
      padding-left:{pad_left};padding-right:8px;border-bottom:1px solid {c["line"]};border-radius:6px;background:{bg};
      {shadow}{outline}{opacity}position:relative;">
      {grip(c, grip_shown if grip_shown is not None else (hovered or lifted))}
      {dot(c, state)}
      <span style="display:flex;min-width:0;align-items:center;font-size:13px;font-weight:{weight};color:{name_color};">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">{name}</span>{inside_chip}</span>
      <span style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:{c["muted"]};">{tick}{word}</span>
      <span style="font-family:{HAND};font-size:15px;line-height:1.25;color:{c["muted"]};overflow:hidden;
        text-overflow:ellipsis;white-space:nowrap;">{hand}</span>
      <span style="display:flex;gap:4px;min-width:0;">{chips_html}</span>
      <span style="text-align:right;font-family:{MONO};font-size:11px;color:{c["faint"]};">{age}</span>
      {verbs(c, hovered)}
    </div>'''


def plate(c, label, count, *, dropping=False, hovered=False, sort=None, menu=False, agent=False):
    """A group header — Plate (rows.tsx): 28px, mt-2, px-10, meta 11.5/500 muted."""
    bg = c["accent_wash"] if dropping else (c["hover"] if hovered else "transparent")
    color = c["accent_text"] if dropping else c["muted"]
    ring = f"box-shadow:inset 0 0 0 1px {c['accent']};" if dropping else ""
    right = ""
    if sort is not None:
        caret = ('<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
                 'stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>')
        press = (f'<span style="display:inline-flex;height:24px;align-items:center;gap:6px;border-radius:6px;padding:0 8px;'
                 f'font-size:12.5px;font-weight:500;color:{c["ink"]};background:{c["selected"] if menu else "transparent"};">'
                 f'{sort}{caret}</span>')
        dots = (f'<span style="display:inline-flex;width:24px;height:24px;align-items:center;justify-content:center;color:{c["muted"]};">'
                f'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
                f'stroke-linecap="round"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/>'
                f'<circle cx="19" cy="12" r="1.4"/></svg></span>')
        right = f'<span style="display:flex;align-items:center;gap:2px;margin-left:auto;">{press}{dots}</span>'
    by = ""
    if agent:
        by = (f'<span style="font-family:{HAND};font-size:15px;color:{c["muted"]};margin-left:6px;">filed by {agent}</span>')
    return f'''<div style="display:flex;align-items:center;gap:8px;height:28px;margin-top:8px;border-radius:6px;
      padding:0 10px;background:{bg};{ring}">
      <span style="color:{c["faint"]};display:inline-flex;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
      <span style="font-size:11.5px;font-weight:500;color:{color};">{label}</span>
      <span style="font-family:{MONO};font-size:11px;color:{c["faint"]};">{count}</span>{by}{right}
    </div>'''


def line(c):
    """The insertion line a drop lands on."""
    return f'<div style="height:2px;border-radius:1px;background:{c["accent"]};margin:0 8px;"></div>'


def header(c, *, sub, actions=True, phone=False):
    plus = (f'<span style="display:inline-flex;height:24px;align-items:center;gap:6px;border-radius:6px;padding:0 8px;'
            f'border:1px solid transparent;background:{c["ink"]};color:{c["paper"]};font-size:12.5px;font-weight:500;">'
            f'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
            f'stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>New worker</span>')
    folder = (f'<span style="display:inline-flex;height:24px;align-items:center;gap:6px;border-radius:6px;padding:0 8px;'
              f'border:1px solid {c["line_strong"]};background:{c["surface"]};box-shadow:{c["shadow_card"]};'
              f'color:{c["ink"]};font-size:12.5px;font-weight:500;">'
              f'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
              f'stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7.5'
              f'A1.5 1.5 0 0 1 17.5 19h-13A1.5 1.5 0 0 1 3 17.5Z"/></svg>New folder</span>')
    dots = (f'<span style="display:inline-flex;width:28px;height:28px;align-items:center;justify-content:center;color:{c["muted"]};">'
            f'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
            f'stroke-linecap="round"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/>'
            f'<circle cx="19" cy="12" r="1.5"/></svg></span>')
    right = f'<span style="display:inline-flex;align-items:center;gap:10px;">{plus}{folder}{dots}</span>' if actions else ""
    return f'''<div style="display:flex;flex:none;align-items:center;gap:10px;height:50px;padding-left:20px;
      padding-right:12px;border-bottom:1px solid {c["line"]};background:{c["paper"]};">
      <div style="min-width:0;">
        <div style="font-size:14.5px;font-weight:600;color:{c["ink"]};">Workers</div>
        <div style="font-size:11.5px;color:{c["muted"]};">{sub}</div>
      </div>
      <span style="flex:1;"></span>
      {right}
    </div>'''


def page(c, *, body, width, height):
    return f'''<div style="width:{width}px;height:{height}px;display:flex;flex-direction:column;overflow:hidden;
      background:{c["paper"]};font-family:{SANS};font-size:15px;color:{c["ink"]};-webkit-font-smoothing:antialiased;">
      {body}
    </div>'''


def menu(c, rows, width=200, checked=None):
    out = []
    for label in rows:
        danger = label.startswith("!")
        text = label[1:] if danger else label
        tick = ""
        if checked == text:
            tick = (f'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" '
                    f'stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>')
        color = c["red"] if danger else c["ink"]
        bg = c["hover"] if checked == text else "transparent"
        out.append(f'<div style="display:flex;height:28px;width:100%;align-items:center;justify-content:space-between;'
                   f'gap:16px;border-radius:5px;padding:0 10px;font-size:12.5px;color:{color};background:{bg};">'
                   f'<span>{text}</span>{tick}</div>')
    return (f'<div style="width:{width}px;border-radius:8px;background:{c["surface"]};padding:4px;'
            f'box-shadow:{c["shadow_pop"]};">{"".join(out)}</div>')


def note(c, text, *, tone="muted"):
    color = {"muted": c["muted"], "red": c["red"], "accent": c["accent_text"]}[tone]
    return f'<div style="font-size:11.5px;color:{color};padding:6px 10px 0;">{text}</div>'


def write(name, body_html):
    (HERE / name).write_text(HEAD + body_html + TAIL)

# ————————————————————————————————————————————————— artboards

W, H = 820, 700


def roster(c, **kw):
    """The page at rest: four folders, eight workers."""
    hovered = kw.get("hovered")
    # The sort and the ⋯ live on the plate under the pointer, like a row's verbs.
    out = [plate(c, "Canvas", 3, sort="Manual" if kw.get("sorts") else None, hovered=bool(kw.get("sorts")))]
    out.append(row(c, name="TEN-15 · Ship worker folders", state="working", word="working",
                   hand="wiring the drop target", chips=["tend", "folders"], age="12m",
                   hovered=hovered == "TEN-15"))
    out.append(row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
                   hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"))
    out.append(row(c, name="TEN-22 · Desk card press", state="returned", word="returned",
                   chips=["tend"], age="3h"))
    out.append(plate(c, "Chat surface", 2))
    out.append(row(c, name="TEN-9 · Stream backpressure", state="working", word="working",
                   hand="re-reading the 64-line hold", chips=["tend"], age="40m"))
    out.append(row(c, name="by hand · trace the reconnect", state="resting", word="resting", age="2d"))
    out.append(plate(c, "Kit", 1))
    out.append(row(c, name="TEN-31 · Row grip and drop line", state="working", word="working",
                   hand="drawing the 2px line", chips=["tend", "kit"], age="8m", inside=2))
    out.append(plate(c, "Unfiled", 2))
    out.append(row(c, name="by hand · check the alpha.22 install", state="settled", word="settled", age="20m"))
    out.append(row(c, name="TEN-27 · Linear sync drift", state="resting", word="resting", age="1d"))
    return "".join(out)


def listing(inner):
    return f'<div style="padding:4px 8px 8px;overflow:hidden;">{inner}</div>'


# ——— 1. Main: the page at rest ———
c = LIGHT
write("Main.dc.html", page(c, width=W, height=H, body=(
    header(c, sub="local · 8 workers · 4 folders")
    + listing(roster(c, hovered="TEN-15", sorts=True))
)))

# ——— 2. Dragging: a worker carried between folders ———
body = [
    plate(c, "Canvas", 3, sort="Manual"),
    row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
        hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"),
    row(c, name="TEN-22 · Desk card press", state="returned", word="returned", chips=["tend"], age="3h"),
    row(c, gap=True, name="", state="settled", word="", age=""),
    plate(c, "Chat surface", 2, sort="Manual", dropping=True),
    row(c, name="TEN-9 · Stream backpressure", state="working", word="working",
        hand="re-reading the 64-line hold", chips=["tend"], age="40m"),
    line(c),
    row(c, name="by hand · trace the reconnect", state="resting", word="resting", age="2d"),
    plate(c, "Kit", 1, sort="Manual"),
    row(c, name="TEN-31 · Row grip and drop line", state="working", word="working",
        hand="drawing the 2px line", chips=["tend", "kit"], age="8m", inside=2),
]
ghost = f'''<div style="position:absolute;left:214px;top:288px;width:520px;z-index:100;pointer-events:none;">
  {row(c, name="TEN-15 · Ship worker folders", state="working", word="working",
       hand="wiring the drop target", chips=["tend"], age="12m", lifted=True)}
</div>'''
live = (f'<div style="display:flex;align-items:center;gap:8px;padding:8px 10px 0;font-size:11.5px;color:{c["muted"]};">'
        f'<span style="width:7px;height:7px;border-radius:999px;background:{c["accent"]};flex:none;"></span>'
        f'Moving <span style="color:{c["ink"]};">TEN-15 · Ship worker folders</span> — above '
        f'<span style="color:{c["ink"]};">by hand · trace the reconnect</span> in Chat surface</div>')
write("Dragging.dc.html", page(c, width=W, height=620, body=(
    header(c, sub="local · 8 workers · 4 folders")
    + f'<div style="position:relative;">{live}{listing("".join(body))}{ghost}</div>'
)))

# ——— 3. Keyboard: the same move without a pointer ———
kbody = [
    plate(c, "Canvas", 2, sort="Manual"),
    row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
        hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"),
    row(c, name="TEN-22 · Desk card press", state="returned", word="returned", chips=["tend"], age="3h"),
    plate(c, "Chat surface", 3, sort="Manual", dropping=True),
    row(c, name="TEN-9 · Stream backpressure", state="working", word="working",
        hand="re-reading the 64-line hold", chips=["tend"], age="40m"),
    row(c, name="TEN-15 · Ship worker folders", state="working", word="working",
        hand="wiring the drop target", chips=["tend", "folders"], age="12m",
        lifted=True, focus=True, grip_shown=True),
    row(c, name="by hand · trace the reconnect", state="resting", word="resting", age="2d"),
]
keys = "".join(
    f'<span style="display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:{c["muted"]};">'
    f'{kbd(c, k)}{w}</span>' for k, w in
    [("Space", "pick up"), ("↑ ↓", "move"), ("⌥ ↑ ↓", "between folders"), ("⏎", "drop"), ("Esc", "put back")])
klive = (f'<div style="display:flex;align-items:center;gap:8px;padding:8px 10px 0;font-size:11.5px;color:{c["muted"]};" '
         f'role="status">'
         f'<span style="width:7px;height:7px;border-radius:999px;background:{c["accent"]};flex:none;"></span>'
         f'Carrying <span style="color:{c["ink"]};">TEN-15 · Ship worker folders</span> — 2nd of 3 in Chat surface</div>')
write("Keyboard.dc.html", page(c, width=W, height=470, body=(
    header(c, sub="local · 8 workers · 4 folders")
    + klive + listing("".join(kbody))
    + f'<div style="display:flex;gap:16px;padding:4px 18px 0;flex-wrap:wrap;">{keys}</div>'
)))

# ——— 4. Sorting: the folder's own order ———
sbody = [
    plate(c, "Canvas", 3, sort="Activity", menu=True, hovered=True),
    row(c, name="TEN-15 · Ship worker folders", state="working", word="working",
        hand="wiring the drop target", chips=["tend", "folders"], age="12m"),
    row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
        hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"),
    row(c, name="TEN-22 · Desk card press", state="returned", word="returned", chips=["tend"], age="3h"),
    plate(c, "Chat surface", 2, sort="Manual"),
    row(c, name="TEN-9 · Stream backpressure", state="working", word="working",
        hand="re-reading the 64-line hold", chips=["tend"], age="40m"),
    row(c, name="by hand · trace the reconnect", state="resting", word="resting", age="2d"),
]
sort_menu = f'''<div style="position:absolute;left:620px;top:92px;z-index:20;">
  {menu(c, ["Manual", "Name", "Newest", "Activity", "State"], width=176, checked="Activity")}</div>'''
write("Sorting.dc.html", page(c, width=W, height=470, body=(
    header(c, sub="local · 8 workers · 4 folders")
    + f'<div style="position:relative;">{listing("".join(sbody))}{sort_menu}'
    + note(c, "A folder keeps its own order. Dragging a worker into a place puts that folder back on Manual.")
    + '</div>'
)))

# ——— 5. AgentFiling: a worker keeps its own subworkers in order ———
abody = [
    plate(c, "Canvas", 2, sort="Manual"),
    row(c, name="TEN-15 · Ship worker folders", state="working", word="working",
        hand="wiring the drop target", chips=["tend", "folders"], age="12m"),
    row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
        hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"),
    plate(c, "TEN-31 · row grip", 3, sort="Manual", agent="TEN-31", hovered=True),
    row(c, name="TEN-31 · Row grip and drop line", state="working", word="working",
        hand="drawing the 2px line", chips=["tend", "kit"], age="8m", inside=2),
    row(c, name="grip glyph", state="working", word="working", hand="six dots, 1.5px",
        chips=["kit"], age="6m", child=True),
    row(c, name="drop line", state="settled", word="settled", hand="accent, 2px",
        chips=["kit"], age="4m", child=True),
    row(c, name="keyboard carry", state="returned", word="returned", chips=["kit"], age="2m"),
]
folder_menu = f'''<div style="position:absolute;left:636px;top:204px;z-index:20;">
  {menu(c, ["Rename folder", "New folder below", "!Remove folder"], width=176)}</div>'''
write("AgentFiling.dc.html", page(c, width=W, height=400, body=(
    header(c, sub="local · 8 workers · 5 folders")
    + f'<div style="position:relative;">{listing("".join(abody))}{folder_menu}</div>'
)))

# ——— 6. Phone: the same gesture at 44px ———
def phone_row(c, *, name, state, word, age, lifted=False, dim=False):
    bg = c["surface"] if lifted else "transparent"
    shadow = f"box-shadow:{c['shadow_pop']};border-radius:6px;" if lifted else ""
    chevron = (f'<span style="color:{c["faint"]};display:inline-flex;"><svg width="14" height="14" viewBox="0 0 24 24" '
               f'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
               f'<path d="m9 18 6-6-6-6"/></svg></span>')
    return f'''<div style="display:grid;grid-template-columns:14px minmax(0,1fr) auto 14px;align-items:center;gap:8px;
      height:44px;padding-left:16px;padding-right:12px;border-bottom:1px solid {c["line"]};background:{bg};{shadow}
      {"opacity:0.4;" if dim else ""}">
      {dot(c, state)}
      <span style="font-size:13px;font-weight:500;color:{c["muted"] if state in QUIET else c["ink"]};overflow:hidden;
        text-overflow:ellipsis;white-space:nowrap;">{name}</span>
      <span style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:{c["muted"]};">{word}
        <span style="color:{c["faint"]};">·</span>
        <span style="font-family:{MONO};font-size:11px;color:{c["faint"]};">{age}</span></span>
      {chevron}
    </div>'''


def phone_plate(c, label, count, *, dropping=False):
    bg = c["accent_wash"] if dropping else "transparent"
    color = c["accent_text"] if dropping else c["muted"]
    ring = f"box-shadow:inset 0 0 0 1px {c['accent']};" if dropping else ""
    return f'''<div style="display:flex;align-items:center;gap:8px;height:36px;margin-top:6px;padding:0 16px;
      background:{bg};{ring}">
      <span style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:{color};">{label}</span>
      <span style="font-family:{MONO};font-size:11px;color:{c["faint"]};">{count}</span>
    </div>'''


phone_actions = (f'<div style="display:flex;align-items:center;gap:8px;padding:10px 16px 0;">'
                 f'<span style="display:inline-flex;height:36px;align-items:center;gap:6px;border-radius:8px;padding:0 14px;'
                 f'background:{c["ink"]};color:{c["paper"]};font-size:14px;font-weight:500;">'
                 f'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
                 f'stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>New worker</span>'
                 f'<span style="display:inline-flex;height:36px;align-items:center;gap:6px;border-radius:8px;padding:0 14px;'
                 f'border:1px solid {c["line_strong"]};background:{c["surface"]};color:{c["ink"]};font-size:14px;'
                 f'font-weight:500;">New folder</span></div>')

phone_header = f'''<div style="display:flex;flex:none;align-items:center;gap:4px;height:48px;padding-left:4px;
  padding-right:8px;border-bottom:1px solid {c["line"]};background:{c["paper"]};">
  <span style="display:inline-flex;width:44px;height:44px;align-items:center;justify-content:center;color:{c["muted"]};">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
      stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></span>
  <div style="flex:1;min-width:0;padding:0 4px;">
    <div style="font-size:15px;font-weight:600;color:{c["ink"]};">Workers</div>
    <div style="font-size:11.5px;color:{c["muted"]};">local · 8 workers</div>
  </div>
  <span style="display:inline-flex;width:44px;height:44px;align-items:center;justify-content:center;color:{c["muted"]};">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
      stroke-linecap="round"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/>
      <circle cx="19" cy="12" r="1.5"/></svg></span>
</div>'''

pbody = (phone_plate(c, "Canvas", 2)
         + phone_row(c, name="TEN-4 · Board fullscreen", state="needs", word="needs you", age="1h")
         + phone_row(c, name="TEN-22 · Desk card press", state="returned", word="returned", age="3h")
         + phone_plate(c, "Chat surface", 2, dropping=True)
         + phone_row(c, name="TEN-9 · Stream backpressure", state="working", word="working", age="40m")
         + line(c)
         + phone_row(c, name="by hand · trace the reconnect", state="resting", word="resting", age="2d")
         + phone_plate(c, "Unfiled", 2)
         + phone_row(c, name="by hand · check the alpha.22 install", state="settled", word="settled", age="20m"))
pghost = f'''<div style="position:absolute;left:24px;top:198px;width:342px;z-index:100;pointer-events:none;">
  {phone_row(c, name="TEN-15 · Ship worker folders", state="working", word="working", age="12m", lifted=True)}</div>'''
plive = (f'<div style="display:flex;align-items:center;gap:8px;padding:10px 16px 2px;font-size:11.5px;color:{c["muted"]};">'
         f'<span style="width:7px;height:7px;border-radius:999px;background:{c["accent"]};flex:none;"></span>'
         f'Hold to carry — release inside a folder</div>')
write("Phone.dc.html", page(c, width=390, height=844, body=(
    phone_header + phone_actions + plive
    + f'<div style="position:relative;">{pbody}{pghost}</div>'
)))

# ——— 7. Dark: the same page, the same roles ———
d = DARK
dbody = [
    plate(d, "Canvas", 3, sort="Manual"),
    row(d, name="TEN-15 · Ship worker folders", state="working", word="working",
        hand="wiring the drop target", chips=["tend", "folders"], age="12m", hovered=True),
    row(d, name="TEN-4 · Board fullscreen", state="needs", word="needs you",
        hand="conflict in BoardCanvas.tsx", chips=["tend"], age="1h"),
    plate(d, "Chat surface", 2, sort="Manual", dropping=True),
    row(d, name="TEN-9 · Stream backpressure", state="working", word="working",
        hand="re-reading the 64-line hold", chips=["tend"], age="40m"),
    line(d),
    row(d, name="by hand · trace the reconnect", state="resting", word="resting", age="2d"),
    plate(d, "Unfiled", 1, sort="Newest"),
    row(d, name="TEN-27 · Linear sync drift", state="resting", word="resting", age="1d"),
]
write("Dark.dc.html", page(d, width=W, height=470, body=(
    header(d, sub="local · 8 workers · 4 folders") + listing("".join(dbody))
)))
