#!/usr/bin/env python3
"""Stage 2 — the board. The sheet is a VIEW of its session (Chat · Board),
opened beside the chat as a linked pane. Chrome floats and stays small;
the sheet is the page. Selection gets a word island; the agent's hand shows
as presence; a linked session is a card on the sheet."""
from lib import *
from gen_s2 import sidebar, pane, session_head, trace, composer, user, para, W, H


def sheet_chrome(t, touch=False):
    tabs = (f'<div style="position:absolute; top:10px; left:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5;">'
            f'<span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; background:{t["selected"]}; font-size:12px; font-weight:500; color:{t["ink"]};">diagram-proof</span>'
            f'<span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; font-size:12px; color:{t["muted"]};">scratch</span>'
            f'{ibtn(t, "plus", 13, "New board", extra="width:24px; height:24px;")}</div>')
    zoom = (f'<div style="position:absolute; top:10px; right:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5;">'
            f'<span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-size:12px; color:{t["muted"]};">fit</span>'
            f'<span style="width:1px; height:14px; background:{t["line_strong"]};"></span>'
            f'<span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-family:{MONO}; font-size:11px; color:{t["ink"]};">91%</span>'
            f'{ibtn(t, "chevron_d", 12, "Zoom menu", extra="width:22px; height:24px;")}</div>')
    tools = [("select", "V", True), ("hand", "H", False), ("smart", "S", False), ("rect", "R", False), ("diamond", "D", False), ("ellipse", "O", False),
             ("arrow", "A", False), ("line", "L", False), ("pencil", "P", False), ("text", "T", False), ("eraser", "E", False)]
    glyph = {
        "select": '<path d="M4 3 20 12l-7 2-3 7z"/>', "hand": '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
        "smart": '<path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/><path d="M4 20 14 10"/><path d="m18 14 1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>', "rect": '<rect width="16" height="16" x="4" y="4" rx="2"/>',
        "diamond": '<path d="M12 3 21 12l-9 9-9-9z"/>', "ellipse": '<ellipse cx="12" cy="12" rx="9" ry="7"/>', "arrow": '<path d="M5 19 19 5"/><path d="M9 5h10v10"/>',
        "line": '<path d="M4 12h16"/>', "pencil": '<path d="M21.2 6.8a1 1 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z"/>',
        "text": '<path d="M5 5h14"/><path d="M12 5v14"/>', "eraser": '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
    }
    tool = lambda name, key, on: (f'<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; width:{40 if touch else 34}px; height:{40 if touch else 36}px; padding-top:{0 if touch else 4}px; border-radius:7px; background:{t["selected"] if on else "transparent"}; color:{t["ink"] if on else t["muted"]};">'
                                  f'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{glyph[name]}</svg>' +
                                  (f'<span style="font-family:{MONO}; font-size:9px; line-height:1; color:{t["faint"]};">{key}</span>' if not touch else '') + '</div>')
    strip = (f'<div style="position:absolute; bottom:12px; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:1px; padding:3px; border-radius:10px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5;">'
             + ''.join(tool(*tl) for tl in tools)
             + f'<span style="width:1px; height:22px; margin:0 4px; background:{t["line_strong"]};"></span>'
             + f'<div style="display:flex; flex-direction:column; align-items:center; gap:1px; width:34px; height:36px; padding-top:5px;"><span style="width:14px; height:14px; border-radius:50%; background:{t["ink"]}; box-shadow:0 0 0 2px {t["surface"]}, 0 0 0 3px {t["line_strong"]};"></span><span style="font-family:{MONO}; font-size:9px; line-height:1; color:{t["faint"]};">C</span></div>'
             + f'<span style="width:1px; height:22px; margin:0 4px; background:{t["line_strong"]};"></span>'
             + f'{ibtn(t, "chevron_l", 14, "Undo", extra="width:28px; height:30px;")}{ibtn(t, "chevron_r", 14, "Redo", extra="width:28px; height:30px; opacity:.4;")}</div>')
    return tabs + zoom + strip


def sheet(t, touch=False):
    ink = t['ink']
    box = lambda x, y, w, h, label, extra="", radius=6: (
        f'<div style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px; display:grid; place-items:center; padding:6px 10px; text-align:center; '
        f'border:1.5px solid {ink}; border-radius:{radius}px; background:{t["surface"]}; font-size:12.5px; line-height:1.3; color:{ink}; {extra}">{label}</div>')
    # arrows drawn as one SVG layer under the boxes
    svg = (f'<svg style="position:absolute; left:0; top:0;" width="880" height="780" viewBox="0 0 880 780" fill="none" stroke="{ink}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'
           f'<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="{ink}" stroke="none"/></marker></defs>'
           f'<path d="M232 236 H262 V292 H520 V270" marker-end="url(#ah)" stroke="{t["accent"]}"/>'
           f'<path d="M160 292 L360 470" marker-end="url(#ah)"/><path d="M596 292 L400 470" marker-end="url(#ah)"/>'
           f'<path d="M380 545 V640" marker-end="url(#ah)"/>'
           f'<path d="M478 700 Q540 700 560 612" marker-end="url(#ah)" stroke-dasharray="4 4" stroke="{t["muted"]}"/>'
           f'</svg>')
    labels = (f'<span style="position:absolute; left:352px; top:282px; padding:0 4px; background:{t["surface"]}; font-size:11px; color:{t["accent_text"]};">contradicts</span>'
              f'<span style="position:absolute; left:388px; top:584px; padding:0 4px; background:{t["surface"]}; font-size:11px; color:{t["muted"]};">because</span>')
    # selection on the accent-arrow's source box, with handles + island above
    sel = (f'<div style="position:absolute; left:68px; top:182px; width:168px; height:114px; border:1.5px solid {t["accent"]}; border-radius:6px; pointer-events:none;"></div>'
           + ''.join(f'<span style="position:absolute; left:{x}px; top:{y}px; width:7px; height:7px; border-radius:2px; background:{t["surface"]}; border:1.5px solid {t["accent"]};"></span>'
                     for x, y in [(64, 178), (232, 178), (64, 292), (232, 292)]))
    sw = lambda c, on=False: f'<span style="width:14px; height:14px; border-radius:50%; background:{c}; box-shadow:{"0 0 0 2px " + t["surface"] + ", 0 0 0 3px " + t["ink"] if on else "none"};"></span>'
    island = (f'<div style="position:absolute; left:64px; top:134px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:4; white-space:nowrap;">'
              f'<span style="font-size:12px; color:{t["muted"]};">1 selected</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:7px; align-items:center;">{sw(ink, True)}{sw(t["accent"])}{sw(t["green"])}{sw(t["amber"])}{sw(t["red"])}{sw(t["faint"])}</span>'
              f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:2px; font-family:{MONO}; font-size:11px; color:{t["muted"]};"><span style="padding:2px 5px; border-radius:4px;">S</span><span style="padding:2px 5px; border-radius:4px; background:{t["selected"]}; color:{t["ink"]};">M</span><span style="padding:2px 5px; border-radius:4px;">L</span><span style="padding:2px 5px; border-radius:4px; font-weight:700;">B</span></span>'
              f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span>Delegate…</span><span>Link…</span><span>Duplicate</span><span style="color:{t["red"]};">Delete</span></span></div>')
    # agent presence: dashed outline + hand label on the diamond
    presence = (f'<div style="position:absolute; left:282px; top:452px; width:196px; height:96px; border:1.5px dashed {t["amber"]}; border-radius:8px; pointer-events:none;"></div>'
                f'<span style="position:absolute; left:486px; top:448px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:{t["surface"]}; box-shadow:{t["shadow"]}; font-family:{HAND}; font-size:15px; color:{t["amber"]};">{dot(t["amber"], 6)} pi · rewording the question</span>')
    # linked session card (a box drawn like a session row)
    card = (f'<div style="position:absolute; left:500px; top:520px; width:200px; padding:8px 10px; border:1.5px solid {ink}; border-radius:8px; background:{t["surface"]};">'
            f'<div style="font-size:12.5px; font-weight:600; color:{ink};">rank by project</div>'
            f'<div style="margin-top:2px; font-size:12px; font-weight:500; color:{ink};">rank worker</div>'
            f'<div style="display:flex; align-items:center; gap:6px; margin-top:3px; font-size:11.5px; color:{t["muted"]};">{dot(t["green"], 6)} working · 14m</div>'
            f'<div style="margin-top:4px; font-family:{HAND}; font-size:14px; color:{t["muted"]};">ranking by project now</div></div>')
    note = f'<span style="position:absolute; left:70px; top:520px; font-family:{HAND}; font-size:15px; color:{t["muted"]};">model: sol, thinking high</span>'
    grid = f'background-image: radial-gradient(circle, {t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;'
    diamond = (f'<div style="position:absolute; left:292px; top:462px; width:176px; height:76px; display:grid; place-items:center; color:{ink}; font-size:12.5px;">'
               f'<svg style="position:absolute; inset:0;" width="176" height="76" viewBox="0 0 176 76" fill="{t["surface"]}" stroke="{ink}" stroke-width="1.5"><path d="M88 2 174 38 88 74 2 38z"/></svg><span style="position:relative;">who handles the signal?</span></div>')
    content = (svg
               + box(68, 182, 168, 114, "tests: the daemon restarts on SIGTERM and the supervisor re-arms the watchdog every time")
               + box(300, 182, 160, 96, "supervisor")
               + box(520, 190, 152, 80, "logs: stays up")
               + diamond
               + box(296, 640, 176, 62, "supervisor swallows it", f"border-color:{t['accent']}; color:{t['accent_text']};")
               + labels + sel + island + presence + card + note)
    return (f'<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:{t["surface"]}; {grid}">'
            f'<div style="position:absolute; inset:0;">{content}</div>{sheet_chrome(t, touch)}</div>')


def view_switch(t, which):
    """One sheet toggle. which: 'chat' = sheet closed · 'board'/'both' = open · 'window' = out on another display."""
    on = which in ("board", "both")
    out = which == "window"
    bg = t['selected'] if on else 'transparent'
    badge = (f'<span style="position:absolute; right:3px; bottom:3px; display:inline-grid; place-items:center; width:12px; height:12px; border-radius:3px; background:{t["surface"]}; color:{t["muted"]};">{icon("external", 9, 2.2)}</span>' if out else '')
    return (f'<span style="position:relative; display:inline-flex;"><button type="button" title="Board · B" style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:0; border-radius:6px; '
            f'background:{bg}; color:{t["ink"] if on else t["muted"]}; cursor:pointer;">{icon("shapes", 16)}</button>{badge}</span>')


def board_head(t, which):
    col = t['green']
    return (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
            f'<div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming Action Items</div>'
            f'<div style="font-size:11.5px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Workers · dev-brian · monorepo/main · Kimi K3 · 2h</div></div><span style="flex:1;"></span>'
            f'{view_switch(t, which)}'
            f'<span style="display:inline-flex; align-items:center; gap:6px; margin-left:6px; font-size:12px; color:{t["muted"]}; white-space:nowrap;">{dot(col, 7)} settled</span>'
            f'{ibtn(t, "dots", 15, "More")}</div>')


def divider(t):
    return (f'<div style="position:relative; background:{t["paper"]}; border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};">'
            f'<span style="position:absolute; top:50%; left:2px; width:2px; height:28px; margin-top:-14px; border-radius:2px; background:{t["line_strong"]};"></span></div>')


def board(t):
    lines = [
        user(t, "Draw the supervisor contradiction as a diagram on the board, then rank the boxes by risk."),
        trace(t, "think", "Thinking", ""), trace(t, "read", "read", "src/daemon-supervisor.ts"),
        trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"),
        para(t, "Drawn. The contradiction is the blue arrow: the test says the supervisor re-arms every time, the logs say it stays up — so the signal is being swallowed somewhere."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("shapes", 14)}<span style="color:{t["ink"]}; font-weight:500;">diagram-proof</span><span>· 1 selected</span></div>',
        trace(t, "mcp", "tend", "board.patch · reword 'who handles the signal?'"),
        para(t, "Ranking by risk now — I'm rewording the decision diamond so it names the handler, and I've linked <strong>rank worker</strong> on the sheet so you can watch it from here."),
    ]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>'
                + composer(t, "Message…") + '</div>')
    both = (board_head(t, "both")
            + f'<div style="display:grid; grid-template-columns:1.55fr 8px 1fr; flex:1; min-height:0;">{sheet(t)}{divider(t)}{chat_col}</div>')
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], both, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}{stage}</div>' + FOOT


def board_wide(t):
    """The divider dragged right: the sheet takes the pane, the chat stays as a narrow column."""
    lines = [user(t, "Rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · reword"),
             para(t, "Rewording the decision diamond so it names the handler.")]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 14px 0;">{"".join(lines)}</div>'
                + composer(t, "Message…").replace("padding:8px 16px 6px", "padding:8px 10px 6px") + '</div>')
    body = board_head(t, "both") + f'<div style="display:grid; grid-template-columns:1fr 8px 300px; flex:1; min-height:0;">{sheet(t)}{divider(t)}{chat_col}</div>'
    left = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{left}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}{stage}</div>' + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("S2Board.dc.html", board(S2_LIGHT))
    write("S2BoardDark.dc.html", board(S2_DARK))
    write("S2BoardWide.dc.html", board_wide(S2_LIGHT))


# ——— detached: the board in its own window (another monitor), still tethered ———
def board_detached_main(t):
    """The main window while the sheet is out: chat fills the pane; a dock at
    the edge holds the sheet's icon wearing a window glyph — click brings it back."""
    lines = [
        user(t, "Draw the supervisor contradiction as a diagram on the board, then rank the boxes by risk."),
        trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"),
        para(t, "Drawn. The contradiction is the blue arrow — the test says the supervisor re-arms every time, the logs say it stays up."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("shapes", 14)}<span style="color:{t["ink"]}; font-weight:500;">diagram-proof</span><span>· 1 selected</span></div>',
        para(t, "Ranking by risk now — I'm rewording the decision diamond so it names the handler."),
    ]
    tip = (f'<div style="position:absolute; top:44px; right:44px; padding:5px 8px; border-radius:6px; background:{t["ink"]}; color:{t["paper"]}; font-size:11.5px; white-space:nowrap; z-index:8;">diagram-proof · Display 2 · click to bring back</div>')
    dock = (f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:6px; width:40px; padding-top:10px; border-left:1px solid {t["line"]}; background:{t["paper"]};">'
            f'<span style="position:relative; display:inline-flex;">{ibtn(t, "shapes", 16, "diagram-proof · Display 2", active=True)}'
            f'<span style="position:absolute; right:2px; bottom:2px; display:inline-grid; place-items:center; width:12px; height:12px; border-radius:3px; background:{t["surface"]}; color:{t["muted"]};">{icon("external", 9, 2.2)}</span></span>{tip}</div>')
    chat = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0;">'
            f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 20px 0; width:800px; max-width:100%; margin:0 auto;">{"".join(lines)}</div>'
            + composer(t, "Message…") + '</div>')
    body = board_head(t, "window") + f'<div style="display:grid; grid-template-columns:1fr 40px; flex:1; min-height:0;">{chat}{dock}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    side = sidebar(t, glyphs={"extract": "external"})
    return head(t) + f'<div style="display:flex; height:{H}px;">{side}{stage}</div>' + FOOT


def board_window(t):
    """The detached window: one session, its name and state on the title strip,
    the sheet, a floating composer, Bring back. Nothing else can live here."""
    WW, WH = 1000, 680
    strip = (f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 12px 0 14px; border-bottom:1px solid {t["line"]}; background:{t["paper"]};">'
             f'<span style="font-family:{HAND}; font-size:19px; font-weight:600; color:{t["ink"]};">Tend</span><span style="width:1px; height:18px; background:{t["line_strong"]};"></span>'
             f'<span style="color:{t["muted"]};">{icon("leaf", 14)}</span><span style="font-size:13.5px; font-weight:600; color:{t["ink"]};">Extract Sprint Grooming Action Items</span>'
             f'<span style="font-size:11.5px; color:{t["muted"]};">Workers · dev-brian</span><span style="color:{t["faint"]};">›</span>'
             f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:{t["ink"]};">{icon("shapes", 13)} diagram-proof</span>'
             f'<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["green"], 7)} settled</span>'
             f'{press(t, "Bring back", "quiet", "panel_left", "sm")}{ibtn(t, "x", 14, "Close — returns to the pane")}</div>')
    lines = [user(t, "Rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · reword"), para(t, "Rewording the decision diamond so it names the handler.")]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:12px 12px 0;">{"".join(lines)}</div>'
                + composer(t, "Message…").replace("padding:8px 16px 6px", "padding:8px 8px 6px") + '</div>')
    body = f'<div style="display:grid; grid-template-columns:1fr 8px 280px; flex:1; min-height:0;">{sheet(t)}{divider(t)}{chat_col}</div>'
    return (head(t) + f'<div style="display:flex; flex-direction:column; width:{WW}px; height:{WH}px; background:{t["surface"]}; border-radius:10px; overflow:hidden; box-shadow:{t["pop"]};">{strip}{body}</div>' + FOOT)


if __name__ == "__main__":
    write("S2BoardDetached.dc.html", board_detached_main(S2_LIGHT))
    write("S2BoardWindow.dc.html", board_window(S2_LIGHT))
