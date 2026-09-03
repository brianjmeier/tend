#!/usr/bin/env python3
"""Stage 2 on a phone (390×844) and a tablet (1180×820 landscape, 820×1180
portrait). Same tokens, same pieces; the shell folds by width:
  ≥1100  sidebar + N panes, sheet beside the chat (vertical divider)
  700–1100 sidebar as a rail or a slide-over, 1–2 panes; portrait → the
         sheet stacks ABOVE the chat (horizontal divider)
  <700   one pane, stack navigation; the sheet fills the screen and the
         chat becomes a bottom drawer. No splits, no detach."""
from lib import *
from gen_s2 import sidebar, pane, trace, composer, user, para
from gen_board import sheet, divider

PW, PH = 390, 844


def phone_frame(t, body):
    return (head(t, "body { overflow:hidden; }")
            + f'<div style="display:flex; flex-direction:column; width:{PW}px; height:{PH}px; background:{t["paper"]}; overflow:hidden;">{body}</div>' + FOOT)


def phone_bar(t, title=None, back=None, right="", sub=None, state=None):
    """44px bar under the (real) status bar; 54px top inset left for it."""
    if back:
        left = (f'<button type="button" style="display:inline-flex; align-items:center; gap:2px; height:44px; padding:0 8px 0 4px; border:0; background:transparent; color:{t["ink"]}; font-size:15px;">{icon("chevron_l", 20)}</button>')
    else:
        left = f'<span style="font-family:{HAND}; font-size:22px; font-weight:600; color:{t["ink"]}; padding-left:16px;">Tend</span>'
    st = f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(state[1], 7, hollow=(state[0] == "resting"))} {state[0]}</span>' if state else ''
    mid = ''
    if title:
        mid = (f'<div style="flex:1; min-width:0; padding:0 4px;"><div style="font-size:15px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</div>'
               + (f'<div style="font-size:11.5px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{sub}</div>' if sub else '') + '</div>')
    else:
        mid = '<span style="flex:1;"></span>'
    return (f'<div style="padding-top:54px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">'
            f'<div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;">{left}{mid}{st}{right}</div></div>')


def tbtn(t, name, active=False, badge=None):
    b = f'<span style="position:absolute; right:4px; bottom:4px; display:inline-grid; place-items:center; width:12px; height:12px; border-radius:3px; background:{t["surface"]}; color:{t["muted"]};">{icon(badge, 9, 2.2)}</span>' if badge else ''
    return (f'<span style="position:relative; display:inline-flex;"><button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; padding:0; border:0; border-radius:8px; '
            f'background:{t["selected"] if active else "transparent"}; color:{t["ink"] if active else t["muted"]};">{icon(name, 20)}</button>{b}</span>')


def phone_pair(t):
    body = (f'<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; flex:1; gap:28px; padding:0 28px;">'
            f'<div style="display:flex; align-items:center; gap:8px; color:{t["ink"]};">{icon("leaf", 26, 1.6)}<span style="font-family:{HAND}; font-size:34px; font-weight:600;">Tend</span></div>'
            f'<div style="display:flex; flex-direction:column; gap:10px; width:100%;">'
            f'<div style="display:flex; align-items:center; justify-content:center; height:56px; border-radius:12px; border:1px solid {t["line_strong"]}; background:{t["surface"]}; font-family:{MONO}; font-size:24px; letter-spacing:.18em; color:{t["faint"]};">XXXX-XXXX</div>'
            f'<button type="button" style="height:48px; border:0; border-radius:12px; background:{t["ink"]}; color:{t["paper"]}; font-size:15px; font-weight:600;">Pair</button>'
            f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; gap:8px; height:44px; border:0; border-radius:12px; background:transparent; color:{t["muted"]}; font-size:14px;">{icon("kbd", 16)} Scan the code instead</button></div>'
            f'<div style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">Settings › Phone on your Mac</div></div>')
    return phone_frame(t, body)


def prow(t, name, state, age, indent=True, glyph=None, children=None, child=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    g = f'<span style="color:{t["faint"]};">{icon(glyph, 12)}</span>' if glyph else ''
    fold = f'<span style="color:{t["faint"]};">{icon("chevron_d", 13)}</span>' if children else ''
    tree = (f'<span style="position:absolute; left:34px; top:-2px; width:10px; height:24px; border-left:1.5px solid {t["line_strong"]}; border-bottom:1.5px solid {t["line_strong"]}; border-radius:0 0 0 6px;"></span>' if child else '')
    pad = 48 if child else (28 if indent else 16)
    out = (f'<div style="position:relative; display:flex; align-items:center; gap:10px; height:44px; padding:0 16px 0 {pad}px; font-size:{14 if child else 15}px; color:{t["muted"] if state == "rest" else t["ink"]};">{tree}'
           f'{dot(col, 8, hollow=(state == "rest"))}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</span>{g}{fold}'
           f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{age}</span><span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>')
    if children:
        out += ''.join(prow(t, *c, child=True) for c in children)
    return out


def psection(t, label, count, machine, icon_name, open_=True, add=True):
    return (f'<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 16px; margin-top:6px; font-size:15px; font-weight:600; color:{t["ink"]};">'
            f'<span style="color:{t["faint"]};">{icon("chevron_d" if open_ else "chevron_r", 14)}</span><span style="color:{t["muted"]};">{icon(icon_name, 16)}</span><span style="flex:1;">{label}</span>'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{machine}</span><span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{count}</span>' +
            (f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; border:0; border-radius:8px; background:transparent; color:{t["muted"]};">{icon("plus", 16)}</button>' if add else '') + '</div>')


def phone_home(t):
    bar = phone_bar(t, right=f'{tbtn(t, "archive")}{tbtn(t, "settings")}')
    search = (f'<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:15px;">{icon("search", 16)}<span style="flex:1;">Jump to…</span></div>')
    inbox = (f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>{chip(t, "5", "accent")}<span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>')
    body = (bar + f'<div style="flex:1; overflow:hidden;">{search}{inbox}'
            + psection(t, "Workers", 6, "dev-brian", "users")
            + prow(t, "Extract Sprint Grooming Action Items", "live", "2h", glyph="shapes", children=[("rank worker", "live", "14m"), ("deadline worker", "needs", "41m")]) + prow(t, "Previews V2 Prototyping Reuse", "live", "14m")
            + prow(t, "Assess Deadline Notifications Scope", "needs", "41m") + prow(t, "Demo Deep-Link Comment Selection", "live", "5h")
            + f'<div style="padding:0 0 4px 44px; font-size:13px; color:{t["faint"]};">+ 2 more</div>'
            + psection(t, "Pull requests", 12, "dev-brian", "git", add=False)
            + prow(t, "#3268 select deep-linked comment card", "live", "6h", children=[("fix lane · round 3", "live", "22m")]) + prow(t, "#3075 workspace document registry", "needs", "28h")
            + prow(t, "#3119 ADR-053 notification system", "rest", "8d") + prow(t, "#3080 canary OpenCode on sandbox Vertex", "rest", "7h")
            + f'<div style="padding:0 0 4px 44px; font-size:13px; color:{t["faint"]};">+ 8 more</div>'
            + psection(t, "Planner", 0, "dev-brian", "list", open_=False) + psection(t, "Shells", 0, "dev-brian", "terminal", open_=False)
            + psection(t, "Toolwrights", 0, "local", "wrench", open_=False)
            + '</div>')
    return phone_frame(t, body)


def phone_prs(t):
    bar = phone_bar(t, title="Pull requests", sub="get-theo-ai/monorepo · 25 open · fixing on · reviewing off", back="Home", right=f'{tbtn(t, "refresh")}{tbtn(t, "dots")}')
    plate = lambda l, n: f'<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 16px; margin-top:6px; font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["muted"]};">{l}<span style="font-family:{MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:{t["faint"]};">{n}</span></div>'
    ok = (ci_mark(t, True), ''); bad = (ci_mark(t, False), '')
    mu = lambda s: (s, f'color:{t["muted"]};')
    line = lambda num, title, age, facts, working=False: (
        f'<div style="display:flex; align-items:center; gap:10px; min-height:56px; padding:6px 16px 6px 14px; border-left:2px solid {t["green"] if working else "transparent"};">'
        f'<div style="flex:1; min-width:0;"><div style="display:flex; gap:8px; align-items:baseline;"><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">#{num}</span><span style="font-size:14.5px; font-weight:500; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</span></div>'
        f'<div style="font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px;">' + f'<span style="color:{t["faint"]};"> · </span>'.join(f'<span style="{s}">{f}</span>' for f, s in facts) + '</div></div>'
        f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span><span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>')
    body = (bar + f'<div style="flex:1; overflow:hidden;">'
            + f'<div style="margin:10px 16px 0; display:flex; align-items:center; gap:8px; height:36px; padding:0 10px; border-radius:8px; border:1px solid {t["line"]}; color:{t["faint"]}; font-size:14px;">{icon("search", 14)} Filter</div>'
            + plate("Needs you", 1) + line(3075, "feat(db): establish workspace document registry", "28h", [bad, ('changes requested', f'color:{t["amber"]};'), mu('conflict')])
            + plate("Working", 1) + line(3268, "fix(dashboard): select deep-linked comment card", "6h", [ok, ('fixing', f'color:{t["green"]};'), mu('17 threads')], working=True)
            + plate("Yours", 10) + line(3119, "docs(arch): ADR-053 — notification system", "8d", [bad, mu('ADR approval gate')]) + line(3080, "ci: canary OpenCode on sandbox Vertex", "7h", [ok, mu('queued behind #3129')])
            + line(3307, "fix(dashboard): harden mention composer", "6h", [ok, mu('waiting on @alanpog')]) + plate("Market", 10) + line(3220, "feat(auth): reset-email deliverability", "47h", [mu('with their author')])
            + plate("Drafts", 3).replace('>Drafts', f'><span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span>Drafts', 1)
            + '</div>')
    return phone_frame(t, body)


def pcomposer(t, placeholder="Message…"):
    return (f'<div style="padding:8px 12px 0; background:{t["paper"]}; border-top:1px solid {t["line"]};">'
            f'<div style="display:flex; align-items:center; gap:4px; min-height:48px; padding:4px 6px 4px 14px; border-radius:24px; border:1px solid {t["line_strong"]}; background:{t["card"]};">'
            f'<span style="flex:1; font-size:15px; color:{t["faint"]};">{placeholder}</span>{ibtn(t, "paperclip", 18, extra="width:40px; height:40px;")}'
            f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; border:0; border-radius:50%; background:{t["ink"]}; color:{t["paper"]};">{icon("send", 16)}</button></div>'
            f'<div style="display:flex; gap:6px; align-items:center; height:34px; padding:0 4px; font-size:12px; color:{t["faint"]};">{press(t, "Kimi K3", "ghost", None, "sm")}{press(t, "xhigh", "ghost", None, "sm")}</div></div>')


def phone_session(t):
    bar = phone_bar(t, title="Extract Sprint Grooming Action Items", sub="Workers · dev-brian · 2h", back="Home", state=("settled", t['green']), right=f'{tbtn(t, "shapes")}{tbtn(t, "dots")}')
    lines = [
        user(t, "Check today's sprint grooming on Fireflies and pull the action points that were on my plate."),
        trace(t, "think", "Thinking", ""), trace(t, "mcp", "mcp", "fireflies · get_transcripts"),
        para(t, "Connected — today's <strong>Sprint Grooming</strong> (71 min, Tiago)."),
        f'<h4 style="margin:12px 0 4px; font-size:14px; font-weight:600; color:{t["ink"]};">3 confirmed, 2 Fireflies missed</h4>',
        para(t, "<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff…”</em>"),
        para(t, "<strong>2. Missed — retention / cascading-deletion spike.</strong> A research spike starting at the Org entity."),
        para(t, "<strong>Net: Fireflies caught 3 of 5.</strong> Telemetry cleanup, the retention spike, Linear project cleanup, the lifecycle breakdown, Jackson's first-run list."),
    ]
    body = (bar + f'<div style="flex:1; min-height:0; overflow:hidden; padding:12px 16px 0; font-size:15px;">{"".join(lines)}</div>' + pcomposer(t, "Message…"))
    return phone_frame(t, body)


def phone_sheet(t):
    bar = phone_bar(t, title="Extract Sprint Grooming Action Items", sub="Workers · dev-brian · 2h", back="Home", state=("settled", t['green']), right=f'{tbtn(t, "shapes", active=True)}{tbtn(t, "dots")}')
    s = sheet(t)
    # phone chrome: hide the desktop tool strip and draw a touch one
    s = s.replace('bottom:12px; left:50%; transform:translateX(-50%); display:flex;', 'display:none; bottom:12px; left:50%; transform:translateX(-50%);')
    tools = ''.join(f'<span style="display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; border-radius:8px; background:{t["selected"] if n == "select" else "transparent"}; color:{t["ink"] if n == "select" else t["muted"]};">{icon(g, 20)}</span>'
                    for n, g in [("select", "pointer"), ("hand", "hand"), ("smart", "sparkles"), ("rect", "square"), ("arrow", "arrow_ur"), ("pencil", "pencil"), ("text", "type"), ("more", "dots")])
    strip = (f'<div style="position:absolute; left:50%; transform:translateX(-50%); bottom:150px; display:flex; gap:2px; padding:4px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:6;">{tools}</div>')
    drawer = (f'<div style="position:absolute; left:0; right:0; bottom:0; padding:6px 12px 10px; border-radius:16px 16px 0 0; background:{t["paper"]}; box-shadow:{t["pop"]}; z-index:7;">'
              f'<div style="width:36px; height:4px; margin:0 auto 8px; border-radius:2px; background:{t["line_strong"]};"></div>'
              f'<div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:13px; color:{t["muted"]};">{icon("shapes", 14)}<span style="color:{t["ink"]}; font-weight:500; white-space:nowrap;">1 selected</span><span style="white-space:nowrap;">· rides along</span><span style="flex:1;"></span>{chip(t, "2 new", "accent")}</div>'
              f'<div style="display:flex; align-items:center; gap:4px; height:44px; padding:0 6px 0 14px; border-radius:22px; border:1px solid {t["line_strong"]}; background:{t["card"]};"><span style="flex:1; font-size:15px; color:{t["faint"]};">Message…</span>'
              f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; border:0; border-radius:50%; background:{t["ink"]}; color:{t["paper"]};">{icon("send", 15)}</button></div></div>')
    s = s.replace('<div style="position:absolute; inset:0;">', '<div style="position:absolute; left:0; top:0; width:880px; height:780px; transform:scale(.5); transform-origin:0 0;">', 1)
    s = s[:-6] + strip + drawer + '</div>'
    body = bar + s
    return phone_frame(t, body)


def phone_palette(t):
    bar = (f'<div style="padding-top:54px; background:{t["paper"]};"><div style="display:flex; align-items:center; gap:8px; height:56px; padding:0 12px 0 16px;">'
           f'<div style="flex:1; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["surface"]}; font-size:15px; color:{t["ink"]};">{icon("search", 16)}<span>dead</span><span style="width:1px; height:18px; background:{t["ink"]};"></span></div>'
           f'<button type="button" style="height:40px; padding:0 6px; border:0; background:transparent; color:{t["muted"]}; font-size:15px;">Cancel</button></div></div>')
    res = lambda ic, l, s, badge=None: (f'<div style="display:flex; align-items:center; gap:12px; height:52px; padding:0 16px;"><span style="color:{t["muted"]};">{icon(ic, 18)}</span>'
                                       f'<div style="flex:1; min-width:0;"><div style="font-size:15px; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{l}</div><div style="font-size:12px; color:{t["faint"]};">{s}</div></div>{badge or ""}</div>')
    body = (bar + f'<div style="flex:1; overflow:hidden;">'
            + f'<div style="padding:8px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["faint"]};">Actions</div>'
            + res("plus", "New worker…", "Workers") + res("archive", "Restore from archive…", "12 archived")
            + f'<div style="padding:12px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["faint"]};">Sessions</div>'
            + res("leaf", "Assess Deadline Notifications Ticket Scope", "Workers · needs you · 41m", dot(t['amber'], 8))
            + f'<div style="padding:12px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["faint"]};">Pull requests</div>'
            + res("git", "#3305 emit idempotent net-new Deadline events", "market · 2h")
            + '</div>')
    return phone_frame(t, body)


# ——— tablet ———
TL_W, TL_H = 1180, 820
TP_W, TP_H = 820, 1180


def rail(t):
    """The sidebar folded to a 56px icon rail (tablet landscape)."""
    items = [("inbox", False, True), ("map", False, False), ("users", True, False), ("git", False, False), ("list", False, False), ("terminal", False, False), ("wrench", False, False)]
    rows = ''.join(f'<span style="position:relative; display:inline-flex;">{ibtn(t, n, 18, active=a, extra="width:40px; height:40px;")}' + (f'<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:{t["accent"]};"></span>' if b else '') + '</span>' for n, a, b in items)
    return (f'<aside style="display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding:8px 0; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">'
            f'<span style="font-family:{HAND}; font-size:19px; font-weight:600; color:{t["ink"]}; margin-bottom:6px;">T</span>{ibtn(t, "search", 18, extra="width:40px; height:40px;")}<span style="width:24px; height:1px; margin:4px 0; background:{t["line"]};"></span>{rows}'
            f'<span style="flex:1;"></span>{ibtn(t, "settings", 16, extra="width:40px; height:40px;")}{ibtn(t, "panel_left", 16, extra="width:40px; height:40px;")}</aside>')


def tablet_landscape(t):
    from gen_board import board_head
    lines = [user(t, "Draw the supervisor contradiction, then rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"),
             para(t, "Drawn. The contradiction is the blue arrow."), f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("shapes", 14)}<span style="color:{t["ink"]}; font-weight:500;">diagram-proof</span><span>· 2 selected</span></div>',
             para(t, "Ranking by risk now — rewording the decision diamond so it names the handler.")]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:12px 14px 0;">{"".join(lines)}</div>' + composer(t, "Message…").replace("padding:8px 16px 6px", "padding:8px 10px 6px") + '</div>')
    body = board_head(t, "both") + f'<div style="display:grid; grid-template-columns:1fr 8px 340px; flex:1; min-height:0;">{sheet(t, touch=True)}{divider(t)}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    return (head(t, "body { overflow:hidden; }") + f'<div style="display:flex; width:{TL_W}px; height:{TL_H}px;">{rail(t)}<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT)


def tablet_landscape_home(t):
    from gen_s2 import contexts
    base = contexts(t)
    # the same two context panes, just narrower: 1180 wide
    return base.replace('<div style="display:flex; height:900px;">', f'<div style="display:flex; width:{TL_W}px; height:{TL_H}px; overflow:hidden;">').replace('height: 900px', f'height: {TL_H}px')


def tablet_portrait(t):
    from gen_board import board_head
    lines = [user(t, "Draw the supervisor contradiction, then rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"),
             para(t, "Drawn. The contradiction is the blue arrow — the test says the supervisor re-arms every time, the logs say it stays up.")]
    hdiv = (f'<div style="position:relative; height:8px; background:{t["paper"]}; border-top:1px solid {t["line"]}; border-bottom:1px solid {t["line"]};">'
            f'<span style="position:absolute; left:50%; top:2px; width:28px; height:2px; margin-left:-14px; border-radius:2px; background:{t["line_strong"]};"></span></div>')
    chat = (f'<div style="display:flex; flex-direction:column; min-height:0; background:{t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:12px 18px 0;">{"".join(lines)}</div>'
            + composer(t, "Message…") + '</div>')
    s = sheet(t, touch=True).replace('bottom:12px; left:50%;', 'bottom:10px; left:50%;')
    body = (board_head(t, "both").replace('padding:0 12px 0 20px', 'padding:0 12px 0 52px')
            + f'<div style="display:grid; grid-template-rows:1fr 8px 300px; flex:1; min-height:0;">{s}{hdiv}{chat}</div>')
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    # a slide-over handle for the sidebar at the pane's left edge
    handle = f'<div style="position:absolute; top:54px; left:8px; z-index:9;">{ibtn(t, "panel_left", 18, "Sidebar", extra="width:36px; height:36px; background:" + t["surface"] + "; box-shadow:" + t["pop"] + ";")}</div>'
    return (head(t, "body { overflow:hidden; }") + f'<div style="position:relative; display:flex; width:{TP_W}px; height:{TP_H}px;"><main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>{handle}</div>' + FOOT)


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("M1Pair.dc.html", phone_pair(S2_LIGHT))
    write("M2Home.dc.html", phone_home(S2_LIGHT))
    write("M3Prs.dc.html", phone_prs(S2_LIGHT))
    write("M4Session.dc.html", phone_session(S2_LIGHT))
    write("M5Sheet.dc.html", phone_sheet(S2_LIGHT))
    write("M6Palette.dc.html", phone_palette(S2_LIGHT))
    write("M2HomeDark.dc.html", phone_home(S2_DARK))
    write("M4SessionDark.dc.html", phone_session(S2_DARK))
    write("M5SheetDark.dc.html", phone_sheet(S2_DARK))
    write("T1Landscape.dc.html", tablet_landscape(S2_LIGHT))
    write("T2LandscapeHome.dc.html", tablet_landscape_home(S2_LIGHT))
    write("T3Portrait.dc.html", tablet_portrait(S2_LIGHT))
    write("T1LandscapeDark.dc.html", tablet_landscape(S2_DARK))
