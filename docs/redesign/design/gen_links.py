#!/usr/bin/env python3
"""Board links — the one place the sheet carries meaning: a shape linked to a
session. Anatomy (from the code) and three versions of what a click does."""
from lib import *
from gen_s2 import sidebar, pane, trace, composer, user, para, W, H
from gen_board import sheet_chrome, board_head, divider, sheet


def linked_card(t, x, y, w, title, name, state, word, age, hand=None, ring=False, gone=False, presence=False, hollow=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint'], "gone": t['faint']}[state]
    op = 'opacity:.55;' if gone else ''
    ringcss = f'box-shadow: 0 0 0 3px {t["accent_wash"]}; border-color:{t["accent"]};' if ring else ''
    hand_html = f'<div style="margin-top:4px; font-family:{HAND}; font-size:14px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{hand}</div>' if hand else ''
    pres = (f'<span style="position:absolute; right:-6px; top:-14px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:{t["surface"]}; box-shadow:{t["shadow"]}; font-family:{HAND}; font-size:14px; color:{t["amber"]};">{dot(t["amber"], 6)} pi · here</span>'
            if presence else '')
    return (f'<div style="position:absolute; left:{x}px; top:{y}px; width:{w}px; padding:8px 10px; border:1.5px solid {t["ink"]}; border-radius:8px; background:{t["surface"]}; {ringcss} {op}">'
            f'{pres}<div style="font-size:12.5px; font-weight:600; color:{t["ink"]};">{title}</div>'
            + (f'<div style="font-size:11.5px; color:{t["muted"]};">{name}</div>' if name else '')
            + f'<div style="display:flex; align-items:center; gap:6px; margin-top:3px; font-size:11.5px; color:{t["muted"]};">{dot(col, 6, hollow=hollow or state in ("rest", "gone"))} {word} · {age}<span style="flex:1;"></span><span style="color:{t["faint"]};">{icon("external", 11)}</span></div>'
            f'{hand_html}</div>')


def anatomy(t):
    """A sheet of the link's states and verbs, drawn as a spec board."""
    grid = f'background-image: radial-gradient(circle, {t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;'
    label = lambda x, y, text: f'<div style="position:absolute; left:{x}px; top:{y}px; font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{text}</div>'
    cards = (label(40, 30, "A linked box — one shape, one session")
             + linked_card(t, 40, 56, 220, "rank by project", "rank worker", "live", "working", "14m", "ranking by project now", presence=True)
             + linked_card(t, 290, 56, 220, "route the deadline events", "deadline worker", "needs", "needs you", "41m", "two scopes — which one?")
             + linked_card(t, 540, 56, 220, "supervisor spike", "spike worker", "rest", "resting", "3d")
             + linked_card(t, 790, 56, 220, "first reviewer", "first reviewer", "gone", "gone", "", gone=True)
             + label(40, 190, "Hover · selected · its pane is open")
             + linked_card(t, 40, 216, 220, "rank by project", "rank worker", "live", "working", "14m", "ranking by project now")
             + f'<div style="position:absolute; left:40px; top:216px; width:220px; height:96px; border-radius:8px; background:{t["hover"]}; pointer-events:none;"></div>'
             + f'<div style="position:absolute; left:36px; top:212px; width:228px; height:104px; border:1.5px solid {t["accent"]}; border-radius:9px; pointer-events:none;"></div>'
             + ''.join(f'<span style="position:absolute; left:{x}px; top:{y}px; width:7px; height:7px; border-radius:2px; background:{t["surface"]}; border:1.5px solid {t["accent"]};"></span>' for x, y in [(32, 208), (260, 208), (32, 312), (260, 312)])
             + linked_card(t, 290, 216, 220, "rank by project", "rank worker", "live", "working", "14m", "ranking by project now", ring=True)
             + f'<div style="position:absolute; left:290px; top:322px; font-size:11px; color:{t["muted"]};">accent ring while its pane is open beside</div>')
    sw = lambda c, on=False: f'<span style="width:14px; height:14px; border-radius:50%; background:{c}; box-shadow:{"0 0 0 2px " + t["surface"] + ", 0 0 0 3px " + t["ink"] if on else "none"};"></span>'
    island = (f'<div style="position:absolute; left:40px; top:380px; display:inline-flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; white-space:nowrap;">'
              f'<span style="font-size:12px; color:{t["muted"]};">rank by project · linked</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:7px; align-items:center;">{sw(t["ink"], True)}{sw(t["accent"])}{sw(t["green"])}{sw(t["amber"])}{sw(t["red"])}{sw(t["faint"])}</span>'
              f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span style="font-weight:600;">Open beside</span><span>Relink</span><span>Unlink</span><span>Duplicate</span><span style="color:{t["red"]};">Delete</span></span></div>')
    island2 = (f'<div style="position:absolute; left:40px; top:430px; display:inline-flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; white-space:nowrap;">'
               f'<span style="font-size:12px; color:{t["muted"]};">who handles the signal? · not linked</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
               f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span style="font-weight:600;">Delegate…</span><span>Link…</span><span>Duplicate</span><span style="color:{t["red"]};">Delete</span></span></div>')
    field = lambda l, body: f'<div style="display:flex; flex-direction:column; gap:5px;"><span style="font-size:11.5px; font-weight:500; color:{t["muted"]};">{l}</span>{body}</div>'
    delegate = (f'<div style="position:absolute; left:600px; top:190px; width:400px; padding:14px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]};">'
                f'<div style="display:flex; align-items:center; gap:8px; font-size:14px; font-weight:600; color:{t["ink"]};">Delegate this box <span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">→ links at spawn</span></div>'
                f'<div style="margin-top:10px; display:flex; flex-direction:column; gap:12px;">'
                + field("Goal", f'<div style="min-height:56px; padding:8px 10px; border-radius:8px; border:1px solid {t["line_strong"]}; background:{t["card"]}; font-size:13.5px; line-height:1.5; color:{t["ink"]};">who handles the signal? — find the handler in daemon-supervisor.ts and prove it with a test<span style="display:inline-block; width:1px; height:15px; background:{t["ink"]}; vertical-align:-2px;"></span></div>')
                + f'<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' + field("Repository", press(t, "monorepo · main", "quiet", "git", "sm")) + field("Model", press(t, "Kimi K3 · xhigh", "quiet", None, "sm")) + '</div>'
                + f'<div style="display:flex; align-items:center; gap:8px;"><span style="flex:1; font-size:11.5px; color:{t["faint"]};">{kbd(t, "⌘↵")}</span>{press(t, "Cancel", "ghost", None, "sm")}{press(t, "Start worker", "primary", "bolt", "sm")}</div></div></div>')
    header_chip = (label(40, 500, "The other direction — the session knows its shapes")
                   + f'<div style="position:absolute; left:40px; top:526px; width:920px; display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-radius:8px; border:1px solid {t["line"]}; background:{t["surface"]};">'
                   f'<div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">rank worker</div>'
                   f'<div style="display:flex; align-items:center; gap:6px; font-size:11.5px; color:{t["muted"]};">Workers · dev-brian · monorepo/main · 14m<span style="color:{t["faint"]};">·</span>'
                   f'<span style="display:inline-flex; align-items:center; gap:5px; padding:1px 7px 1px 5px; border-radius:5px; background:{t["accent_wash"]}; color:{t["accent_text"]};">{icon("shapes", 11)} diagram-proof › rank by project</span></div></div>'
                   f'<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["green"], 7)} working</span>{ibtn(t, "shapes", 15)}{ibtn(t, "dots", 15)}</div>'
                   + '')
    glance = (label(40, 630, "Shapes without an interior — a glance mark")
              + f'<div style="position:absolute; left:40px; top:660px; font-size:13px; color:{t["ink"]};">the clerk\'s note says the 14th</div>'
              + f'<div style="position:absolute; left:40px; top:680px; display:inline-flex; align-items:center; gap:6px; font-family:{MONO}; font-size:10.5px; color:{t["muted"]};">{dot(t["green"], 6)} deadline worker · working</div>'
              + f'<svg style="position:absolute; left:300px; top:640px;" width="200" height="60" viewBox="0 0 200 60" fill="none" stroke="{t["ink"]}" stroke-width="1.5"><path d="M4 30 H180" marker-end="url(#a)"/><defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 10 5 0 10z" fill="{t["ink"]}" stroke="none"/></marker></defs></svg>'
              + f'<div style="position:absolute; left:320px; top:676px; display:inline-flex; align-items:center; gap:6px; font-family:{MONO}; font-size:10.5px; color:{t["muted"]};">{dot(t["amber"], 6)} spike worker · needs you</div>')
    return (head(t) + f'<div style="position:relative; width:1080px; height:740px; background:{t["surface"]}; {grid} overflow:hidden;">{cards}{island}{island2}{delegate}{header_chip}</div>' + FOOT)


def version_a(t):
    """A · Open beside: click = the session's pane opens to the right of the
    sheet; the card wears the ring; the board stays put."""
    lines = [
        user(t, "Rank the boxes by project, biggest risk first."), trace(t, "read", "read", "src/daemon-supervisor.ts"), trace(t, "think", "Thinking", ""),
        para(t, "Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal."),
    ]
    s = sheet(t)
    s = s.replace('<div style="position:absolute; left:500px; top:520px; width:200px; padding:8px 10px; border:1.5px solid ' + t["ink"] + '; border-radius:8px; background:' + t["surface"] + ';">',
                  '<div style="position:absolute; left:430px; top:536px; width:200px; padding:8px 10px; border:1.5px solid ' + t["accent"] + '; border-radius:8px; background:' + t["surface"] + '; box-shadow:0 0 0 3px ' + t["accent_wash"] + ';">')
    right = pane(t, [("rank worker", "session", True, "live")],
                 board_head(t, "chat", ).replace("Extract Sprint Grooming Action Items", "rank worker").replace("Workers · dev-brian · monorepo/main · Kimi K3 · 2h", f'Workers · 14m · <span style="display:inline-flex; align-items:center; gap:4px; padding:0 6px; border-radius:4px; background:{t["accent_wash"]}; color:{t["accent_text"]}; font-size:11px;">{icon("shapes", 11)} diagram-proof › rank by project</span>').replace("settled", "working")
                 + f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Message…", state=("working", "live")))
    left = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], board_head(t, "both") + s, focused=False)
    stage = f'<main style="display:grid; grid-template-columns:1.3fr 6px 1fr; flex:1; min-width:0; background:{t["paper"]};">{left}<div style="border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};"></div>{right}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}{stage}</div>' + FOOT


def version_b(t):
    """B · Peek in place: click = a popover on the sheet with the worker's last
    turns and a composer; 'Open beside' inside it."""
    s = sheet(t)
    pop = (f'<div style="position:absolute; left:120px; top:420px; width:340px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:9; overflow:hidden;">'
           f'<div style="display:flex; align-items:center; gap:8px; height:40px; padding:0 8px 0 12px; border-bottom:1px solid {t["line"]};"><span style="font-size:13px; font-weight:600; color:{t["ink"]};">rank worker</span>'
           f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:11.5px; color:{t["muted"]};">{dot(t["green"], 6)} working · 14m</span><span style="flex:1;"></span>{press(t, "Open beside", "quiet", "split", "sm")}{ibtn(t, "x", 13, extra="width:24px; height:24px;")}</div>'
           f'<div style="padding:10px 12px 4px; font-size:12.5px; line-height:1.5; color:{t["ink"]};">'
           f'<div style="display:flex; justify-content:flex-end;"><div style="max-width:88%; padding:6px 10px; border-radius:8px; background:{t["paper_deep"]};">Rank the boxes by project, biggest risk first.</div></div>'
           f'{trace(t, "read", "read", "src/daemon-supervisor.ts")}'
           f'<p style="margin:6px 0;">Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.</p></div>'
           f'<div style="padding:4px 8px 8px;"><div style="display:flex; align-items:center; gap:4px; height:34px; padding:0 4px 0 10px; border-radius:17px; border:1px solid {t["line_strong"]}; background:{t["card"]};"><span style="flex:1; font-size:12.5px; color:{t["faint"]};">Steer rank worker…</span>'
           f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border:0; border-radius:50%; background:{t["ink"]}; color:{t["paper"]};">{icon("send", 12)}</button></div></div></div>')
    s = s[:-6] + pop + '</div>'
    lines = [user(t, "Draw the supervisor contradiction, then rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"),
             para(t, "Drawn. I've delegated the ranking to <strong>rank worker</strong> and linked it to its box.")]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Message the agent…") + '</div>')
    body = board_head(t, "both") + f'<div style="display:grid; grid-template-columns:1.55fr 8px 1fr; flex:1; min-height:0;">{s}{divider(t)}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def version_c(t):
    """C · Live tiles: a linked box IS a window on the worker — its transcript
    runs inside the shape; the board becomes a spatial multiplexer."""
    grid = f'background-image: radial-gradient(circle, {t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;'
    tile = lambda x, y, w, h, name, state, word, age, body, hot=False: (
        f'<div style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px; display:flex; flex-direction:column; border:1.5px solid {t["accent"] if hot else t["ink"]}; border-radius:8px; background:{t["surface"]}; overflow:hidden; {"box-shadow:0 0 0 3px " + t["accent_wash"] + ";" if hot else ""}">'
        f'<div style="display:flex; align-items:center; gap:6px; height:28px; padding:0 8px; border-bottom:1px solid {t["line"]}; font-size:12px; font-weight:600; color:{t["ink"]};">{name}<span style="display:inline-flex; align-items:center; gap:5px; font-size:11px; font-weight:400; color:{t["muted"]};">{dot({"live": t["green"], "needs": t["amber"], "rest": t["faint"]}[state], 6)} {word} · {age}</span><span style="flex:1;"></span><span style="color:{t["faint"]};">{icon("split", 12)}</span></div>'
        f'<div style="flex:1; padding:8px 10px; font-size:11.5px; line-height:1.45; color:{t["ink"]}; overflow:hidden;">{body}</div>'
        f'<div style="display:flex; align-items:center; gap:4px; height:30px; padding:0 6px 0 10px; border-top:1px solid {t["line"]}; font-size:11.5px; color:{t["faint"]};"><span style="flex:1;">Steer…</span><span style="display:inline-grid; place-items:center; width:20px; height:20px; border-radius:50%; background:{t["ink"]}; color:{t["paper"]};">{icon("send", 10)}</span></div></div>')
    box = lambda x, y, w, h, label: f'<div style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px; display:grid; place-items:center; padding:6px 10px; text-align:center; border:1.5px solid {t["ink"]}; border-radius:6px; background:{t["surface"]}; font-size:12.5px; color:{t["ink"]};">{label}</div>'
    svg = (f'<svg style="position:absolute; left:0; top:0;" width="880" height="780" viewBox="0 0 880 780" fill="none" stroke="{t["ink"]}" stroke-width="1.5"><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 10 5 0 10z" fill="{t["ink"]}" stroke="none"/></marker></defs>'
           f'<path d="M236 160 L330 240" marker-end="url(#ah)"/><path d="M236 160 L330 480" marker-end="url(#ah)"/><path d="M480 400 L480 430" marker-end="url(#ah)" stroke-dasharray="4 4" stroke="{t["muted"]}"/><path d="M480 600 L520 640" marker-end="url(#ah)" stroke-dasharray="4 4" stroke="{t["muted"]}"/></svg>')
    content = (svg + box(60, 110, 176, 100, "notifications: who handles the signal?")
               + tile(330, 190, 300, 200, "rank worker", "live", "working", "14m", f'{trace(t, "read", "read", "daemon-supervisor.ts")}<p style="margin:6px 0;">Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.</p>', hot=True)
               + tile(330, 430, 300, 170, "deadline worker", "needs", "needs you", "41m", f'<p style="margin:0 0 4px;">Two honest scopes — pick one:</p>{option_card(t, "A", "Emit only", "~1 day", lean=True)}{option_card(t, "B", "Emit + deliver", "~3 days, touches RLS")}')
               + tile(500, 640, 200, 120, "spike worker", "rest", "resting", "3d", f'<p style="margin:0; color:{t["muted"]};">supervisor spike — parked after the SIGTERM test went green.</p>')
               + f'<span style="position:absolute; left:640px; top:200px; font-family:{HAND}; font-size:15px; color:{t["muted"]};">the board as a desk: every worker in its place</span>')
    s = (f'<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:{t["surface"]}; {grid}"><div style="position:absolute; inset:0;">{content}</div>{sheet_chrome(t)}</div>')
    lines = [user(t, "Split the supervisor question into three workers and keep them on the board."), trace(t, "mcp", "tend", "sessions.spawn ×3 · link at spawn"),
             para(t, "Three workers, each linked to its box. Their tiles are live — steer any of them from the sheet.")]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Message the agent…") + '</div>')
    body = board_head(t, "both") + f'<div style="display:grid; grid-template-columns:1.55fr 8px 1fr; flex:1; min-height:0;">{s}{divider(t)}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("L1Anatomy.dc.html", anatomy(S2_LIGHT))
    write("L2OpenBeside.dc.html", version_a(S2_LIGHT))
    write("L3Peek.dc.html", version_b(S2_LIGHT))
    write("L4LiveTiles.dc.html", version_c(S2_LIGHT))
    write("L2OpenBesideDark.dc.html", version_a(S2_DARK))
