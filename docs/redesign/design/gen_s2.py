#!/usr/bin/env python3
"""Stage 2 — reimagine. One multiplexer for everything: a sidebar navigator,
and a stage of PANES. A pane holds tabs; a tab is a session (chat, board,
desk) or a context page (Workers, Pull requests). Panes split by drag,
by ⌘\\, or from the palette. Sessions side by side, at last."""
from lib import *

W, H = 1440, 900
SIDEBAR = 244


def sidebar(t, active="extract", inbox=5, glyphs=None):
    glyphs = {"extract": "shapes"} if glyphs is None else glyphs
    def row(name, state, age, key=None, indent=False, children=None, child=False):
        col = {"live": t['green'], "needs": t['amber'], "rest": t['faint'], "none": t['faint']}[state]
        on = (key == active)
        bg = t['selected'] if on else 'transparent'
        color = t['ink'] if state != "rest" else t['muted']
        pad = "0 8px 0 40px" if child else ("0 8px 0 26px" if indent else "0 8px 0 10px")
        fold = f'<span style="color:{t["faint"]}; margin-left:-4px;">{icon("chevron_d", 11)}</span>' if children else ''
        glyph = f'<span style="color:{t["faint"]};">{icon(glyphs[key], 11)}</span>' if key in glyphs else ''
        tree = (f'<span style="position:absolute; left:30px; top:-2px; width:8px; height:16px; border-left:1.5px solid {t["line_strong"]}; border-bottom:1.5px solid {t["line_strong"]}; border-radius:0 0 0 5px;"></span>' if child else '')
        out = (f'<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:{pad}; border-radius:6px; background:{bg}; font-size:{12 if child else 12.5}px; color:{color};">{tree}'
               f'{dot(col, 6, hollow=(state == "rest"))}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</span>{glyph}{fold}'
               f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{age}</span></div>')
        if children:
            out += ''.join(row(*c, child=True) for c in children)
        return out

    def section(label, count, icon_name, open_=True, machine=None, add=True):
        mach = f'<span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">{machine}</span>' if machine else ''
        plus = f'<span style="color:{t["faint"]};">{icon("plus", 12)}</span>' if add else ''
        return (f'<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px 0 8px; border-radius:6px; font-size:12.5px; font-weight:600; color:{t["ink"]};">'
                f'<span style="color:{t["faint"]};">{icon("chevron_d" if open_ else "chevron_r", 12)}</span><span style="color:{t["muted"]};">{icon(icon_name, 14)}</span>'
                f'<span style="flex:1;">{label}</span>{mach}<span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{count}</span>{plus}</div>')

    nav = (f'<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:12.5px;">'
           f'{icon("search", 14)}<span style="flex:1;">Jump to…</span>{kbd(t, "⌘K")}</div>'
           f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("inbox", 14)}</span><span style="flex:1;">Inbox</span>{chip(t, str(inbox), "accent")}</div>'
           f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("map", 14)}</span><span style="flex:1;">Home</span></div>')
    body = (nav
            + section("Workers", 6, "users", machine="dev-brian")
            + row("Demo Deep-Link Comment Selection", "live", "5h", "demo", True) + row("Simplify Deep-Linked Comment Sel…", "live", "3h", "simplify", True)
            + row("Extract Sprint Grooming Action Items", "live", "2h", "extract", True, children=[("rank worker", "live", "14m"), ("deadline worker", "needs", "41m")]) + row("Previews V2 Prototyping Reuse", "live", "14m", "previews", True)
            + row("Assess Deadline Notifications Scope", "needs", "41m", "assess", True) + row("Investigate Missing Tend Workers", "rest", "3d", "invest", True)
            + section("Pull requests", 12, "git", machine="dev-brian", add=False)
            + row("#3268 select deep-linked comment card", "live", "6h", "pr3268", True, children=[("fix lane · round 3", "live", "22m")]) + row("#3075 workspace document registry", "needs", "28h", "pr3075", True)
            + row("#3119 ADR-053 notification system", "rest", "8d", "pr3119", True) + row("#3080 canary OpenCode on sandbox Vertex", "rest", "7h", "pr3080", True)
            + row("#3307 harden mention composer selection", "rest", "6h", "pr3307", True) + row("#3141 pin bun 1.3 in CI", "rest", "2d", "pr3141", True)
            + f'<div style="padding:2px 0 0 26px; font-size:11.5px; color:{t["faint"]};">+ 6 more</div>'
            + section("Planner", 0, "list", open_=False, machine="dev-brian") + section("Shells", 0, "terminal", open_=False, machine="dev-brian")
            + section("Toolwrights", 0, "wrench", open_=False, machine="local"))
    foot = (f'<div style="margin-top:auto; display:flex; align-items:center; gap:4px; padding:6px 4px 0; border-top:1px solid {t["line"]};">'
            f'{ibtn(t, "archive", 15, "Archive")}{ibtn(t, "settings", 15, "Settings")}<span style="flex:1;"></span>'
            f'<span style="display:inline-flex; align-items:center; gap:6px; padding:0 6px; font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{dot(t["green"], 6)} 2 machines</span></div>')
    brand = (f'<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 4px 0 10px;">'
             f'<span style="font-family:{HAND}; font-size:22px; font-weight:600; color:{t["ink"]};">Tend</span><span style="flex:1;"></span>{ibtn(t, "panel_left", 15, "Collapse")}</div>')
    return (f'<aside style="display:flex; flex-direction:column; width:{SIDEBAR}px; flex:none; padding:0 8px 8px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]}; overflow:hidden;">'
            f'{brand}{body}{foot}</aside>')


def pane_tab(t, label, kind, active=False, state=None):
    ic = {"session": "leaf", "desk": "git", "context": "users", "prs": "git", "term": "terminal", "inbox": "inbox", "archive": "archive", "settings": "settings"}[kind]
    color = t['ink'] if active else t['muted']
    bg = t['surface'] if active else 'transparent'
    border = f'border:1px solid {t["line"]}; border-bottom-color:{t["surface"]};' if active else 'border:1px solid transparent;'
    st = dot({"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state], 6, hollow=(state == "rest")) if state else ''
    x = f'<span style="color:{t["faint"]}; margin-left:2px;">{icon("x", 11)}</span>' if active else ''
    return (f'<div style="display:flex; align-items:center; gap:7px; height:32px; margin-bottom:-1px; padding:0 10px; border-radius:7px 7px 0 0; background:{bg}; {border} font-size:12.5px; font-weight:500; color:{color}; white-space:nowrap; max-width:260px;">'
            f'<span style="color:{t["muted"]};">{icon(ic, 13)}</span><span style="overflow:hidden; text-overflow:ellipsis;">{label}</span>{st}{x}</div>')


def pane(t, tabs, body, focused=False, w="1fr"):
    tabs_html = ''.join(pane_tab(t, *tb) for tb in tabs)
    strip = (f'<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">'
             f'{tabs_html}{ibtn(t, "plus", 13, "New tab", extra="height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span>'
             f'<div style="display:flex; gap:1px; margin-bottom:3px;">{ibtn(t, "split", 14, "Split right", extra="height:26px; width:26px;")}{ibtn(t, "dots", 14, "More", extra="height:26px; width:26px;")}</div></div>')
    ring = f'box-shadow: inset 0 0 0 1px {t["line_strong"]};' if focused else ''
    return f'<section style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]}; {ring}">{strip}{body}</section>'


def session_head(t, name, meta, state_word, state, menu=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    menu_html = ''
    if menu:
        rows = [("Rename", "R"), ("Split right", "⌘\\"), ("Split down", "⌘⇧\\"), ("Open board", "B"), ("Move to…", ""), ("Copy session id", ""), ("Archive", "⌘E"), ("Kill", "")]
        items = ''.join(
            f'<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; '
            f'color:{t["red"] if label == "Kill" else t["ink"]}; {"background:" + t["hover"] + ";" if label == "Rename" else ""}"><span>{label}</span>{kbd(t, k) if k else ""}</div>' for label, k in rows)
        menu_html = f'<div style="position:absolute; top:44px; right:8px; width:200px; padding:4px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:3;">{items}</div>'
    return (f'<div style="position:relative; display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
            f'<div style="min-width:0;"><div style="display:flex; align-items:center; gap:8px; font-size:14.5px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</div>'
            f'<div style="font-size:11.5px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{meta}</div></div><span style="flex:1;"></span>'
            f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]}; white-space:nowrap;">{dot(col, 7, hollow=(state == "rest"))} {state_word}</span>'
            f'{ibtn(t, "shapes", 15, "Board · B")}{ibtn(t, "dots", 15, "More", active=menu)}{menu_html}</div>')


def trace(t, kind, label, arg):
    ic = {"think": "brain", "bash": "terminal", "read": "file", "mcp": "wrench"}[kind]
    return (f'<div style="display:flex; align-items:center; gap:8px; height:24px; font-size:12px; color:{t["muted"]};">'
            f'<span style="color:{t["faint"]};">{icon("chevron_r", 11)}</span>{icon(ic, 12)}<span style="font-weight:500;">{label}</span>'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{arg}</span></div>')


def composer(t, placeholder, model="Kimi K3", level="xhigh", primary=None, running=False, state=("settled", "live")):
    send = (f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border:0; border-radius:50%; '
            f'background:{t["red"] if running else t["ink"]}; color:{t["paper"]}; cursor:pointer;">{icon("square" if running else "send", 13)}</button>')
    if primary:
        send = press(t, primary, "primary", "bolt", "sm")
    return (f'<div style="margin-top:auto; padding:8px 16px 6px;">'
            f'<div style="border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["card"]}; box-shadow:{t["shadow"]};">'
            f'<div style="padding:10px 12px 2px; font-size:13.5px; color:{t["faint"]};">{placeholder}</div>'
            f'<div style="display:flex; align-items:center; gap:2px; padding:4px 6px 6px;">{ibtn(t, "paperclip", 14)}{press(t, model, "ghost", None, "sm")}{press(t, level, "ghost", None, "sm")}<span style="flex:1;"></span>{send}</div></div>'
            f'<div style="display:flex; align-items:center; gap:10px; padding:5px 6px 0; font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{dot({"live": t["green"], "needs": t["amber"], "rest": t["faint"]}[state[1]], 6, hollow=(state[1] == "rest"))} {state[0]}<span>MCP 3</span><span>LSP on</span><span>41k · $0.12</span></div></div>')


def chat_body(t, name, meta, state_word, state, lines, placeholder="Message…", menu=False, running=False):
    content = ''.join(lines)
    return (session_head(t, name, meta, state_word, state, menu)
            + f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 20px 0;">{content}</div>'
            + composer(t, placeholder, running=running, state=(state_word, state)))


def user(t, text):
    return (f'<div style="display:flex; justify-content:flex-end; margin:6px 0 10px;"><div style="max-width:88%; padding:8px 12px; border-radius:10px; '
            f'background:{t["paper_deep"]}; font-size:13.5px; line-height:1.5; color:{t["ink"]};">{text}</div></div>')


def para(t, text):
    return f'<p style="margin:8px 0; font-size:13.5px; line-height:1.55; color:{t["ink"]};">{text}</p>'


def shell(t, menu=True):
    left_lines = [
        user(t, "Check today's sprint grooming on Fireflies and pull the action points that were on my plate."),
        trace(t, "think", "Thinking", ""), para(t, "I'll load the Fireflies skill to get your meeting data."),
        trace(t, "read", "read", "~/.pi/agent/skills/fireflies/SKILL.md"), trace(t, "mcp", "mcp", "fireflies · get_transcripts"),
        para(t, "Connected — today's <strong>Sprint Grooming</strong> (71 min, Tiago)."),
        f'<h4 style="margin:12px 0 4px; font-size:13px; font-weight:600; color:{t["ink"]};">3 confirmed, 2 Fireflies missed</h4>',
        para(t, "<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff…”</em>"),
        para(t, "<strong>2. Missed — retention / cascading-deletion spike.</strong> A research spike starting at the Org entity."),
        para(t, "<strong>Net: Fireflies caught 3 of 5.</strong> Telemetry cleanup, the retention spike, Linear project cleanup, the lifecycle breakdown, Jackson's first-run list."),
    ]
    right_lines = [
        user(t, "Scope THE-4335 — accept net-new Deadline notifications. Keep it small."),
        trace(t, "think", "Thinking", ""), trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts"),
        trace(t, "bash", "bash", "rg -n 'deadline' apps/pred-eng/src | head -40"),
        para(t, "Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately."),
        option_card(t, "A", "Emit only", "pred-eng emits idempotent source events; the dashboard ignores them until THE-4398 lands. ~1 day.", lean=True),
        option_card(t, "B", "Emit + deliver", "also the per-case subscription table and the first delivery path. ~3 days, touches RLS."),
    ]
    left = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)],
                chat_body(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "settled", "live", left_lines, menu=menu), focused=True)
    right = pane(t, [("Assess Deadline Notifications Ticket Scope", "session", True, "needs"), ("#3268", "desk", False)],
                 chat_body(t, "Assess Deadline Notifications Ticket Scope", "Workers · dev-brian · monorepo/main · Kimi K3 · 41m", "needs you", "needs", right_lines, placeholder="Answer, or steer…"))
    stage = (f'<main style="display:grid; grid-template-columns:1fr 6px 1fr; flex:1; min-width:0; background:{t["paper"]};">{left}'
             f'<div style="background:{t["paper"]}; border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};"></div>{right}</main>')
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}{stage}</div>' + FOOT


def subagent(t, name, state, word, age, hand, open_=False, body=None, returned=None):
    """A background worker delegated from this conversation, printed where the
    delegation happened — folded like a trace, with the child's own word."""
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    head_row = (f'<div style="display:flex; align-items:center; gap:8px; height:30px; padding:0 8px; border-radius:6px; background:{t["paper"] if open_ else "transparent"}; font-size:12.5px;">'
                f'<span style="color:{t["faint"]};">{icon("chevron_d" if open_ else "chevron_r", 12)}</span><span style="color:{t["muted"]};">{icon("users", 13)}</span>'
                f'<span style="font-weight:600; color:{t["ink"]};">{name}</span>{dot(col, 6, hollow=(state == "rest"))}<span style="color:{t["muted"]};">{icon("check", 12, 2.2, "display:inline; vertical-align:-2px; margin-right:4px; color:" + t["green"]) if word == "returned" else ""}{word} · {age}</span>'
                f'<span style="flex:1; min-width:0; font-family:{HAND}; font-size:15px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{hand}</span>'
                f'<span style="display:flex; gap:1px;">{ibtn(t, "split", 13, "Open beside", extra="width:24px; height:24px;")}{ibtn(t, "dots", 13, extra="width:24px; height:24px;")}</span></div>')
    inner = ''
    if open_ and body:
        inner = (f'<div style="margin:2px 0 6px 14px; padding:4px 0 6px 12px; border-left:2px solid {t["line_strong"]};">{body}'
                 f'<div style="display:flex; align-items:center; gap:4px; height:30px; margin-top:6px; padding:0 4px 0 10px; border-radius:15px; border:1px solid {t["line_strong"]}; background:{t["card"]}; max-width:420px;"><span style="flex:1; font-size:12.5px; color:{t["faint"]};">Steer {name}…</span>'
                 f'<span style="display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; background:{t["ink"]}; color:{t["paper"]};">{icon("send", 11)}</span></div></div>')
    if returned:
        inner += f'<div style="margin:0 0 6px 34px; font-size:12.5px; color:{t["muted"]};">{icon("check", 12, 2.2, "display:inline; vertical-align:-2px; margin-right:6px; color:" + t["green"])}returned · {returned}</div>'
    return f'<div style="margin:6px 0;">{head_row}{inner}</div>'


def worker_row(t, name, state, word, age, chips, hand=None, hover=False, inside=None, child=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    bg = t['hover'] if hover else 'transparent'
    acts = (f'<div style="display:flex; gap:1px;">{ibtn(t, "pencil", 13, "Rename", extra="width:24px; height:24px;")}{ibtn(t, "split", 13, "Open beside", extra="width:24px; height:24px;")}{ibtn(t, "dots", 13, "More", extra="width:24px; height:24px;")}</div>'
            if hover else f'<div style="width:74px;"></div>')
    chips_html = ''.join(chip(t, c) for c in chips)
    hand_html = f'<span style="font-family:{HAND}; font-size:15px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{hand}</span>' if hand else ''
    dim = t['muted'] if state == "rest" else t['ink']
    fold = (f'<span style="display:inline-flex; align-items:center; gap:4px; margin-left:8px; flex:none; white-space:nowrap; font-family:{MONO}; font-size:11px; font-weight:400; color:{t["muted"]};">{icon("chevron_d", 11)}{len(inside)} inside</span>' if inside else '')
    tree = (f'<span style="position:absolute; left:16px; top:-6px; width:10px; height:24px; border-left:1.5px solid {t["line_strong"]}; border-bottom:1.5px solid {t["line_strong"]}; border-radius:0 0 0 6px;"></span>' if child else '')
    pad = "0 8px 0 34px" if child else "0 8px 0 12px"
    out = (f'<div style="position:relative; display:grid; grid-template-columns:14px minmax(200px, 1.1fr) 110px minmax(0, 1fr) auto 40px auto; align-items:center; gap:12px; height:38px; padding:{pad}; border-radius:6px; background:{bg}; border-bottom:1px solid {t["line"]};">{tree}'
           f'{dot(col, 7, hollow=(state == "rest"))}<span style="display:flex; align-items:center; min-width:0; font-size:13px; font-weight:{400 if child else 500}; color:{dim};"><span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</span>{fold}</span>'
           f'<span style="font-size:12px; color:{t["muted"]};">{word}</span>{hand_html}<span style="display:flex; gap:4px;">{chips_html}</span>'
           f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; text-align:right;">{age}</span>{acts}</div>')
    if inside:
        out += ''.join(worker_row(t, *c, child=True) for c in inside)
    return out


def subagents(t):
    """The frontline chat with two background workers printed as subagents."""
    lines = [
        user(t, "Split the supervisor work: one worker ranks the boxes, one scopes THE-4335. Keep going yourself on the summary."),
        trace(t, "think", "Thinking", ""), trace(t, "mcp", "tend", "actions.workers.delegate ×2 · background"),
        para(t, "Delegated both. I'll keep the summary here and fold their results in when they return."),
        subagent(t, "rank worker", "live", "working", "14m", "ranking by project now", open_=True,
                 body=trace(t, "read", "read", "src/daemon-supervisor.ts") + para(t, "Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.")),
        subagent(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", open_=True,
                 body=para(t, "Two honest scopes — pick one. I lean A.") + option_card(t, "A", "Emit only", "~1 day", lean=True) + option_card(t, "B", "Emit + deliver", "~3 days, touches RLS")),
        subagent(t, "spike worker", "rest", "returned", "3h", "", returned="the SIGTERM test went green · 2 files · report folded above"),
        para(t, "Meanwhile the summary: Fireflies caught 3 of 5 action items; the two it missed are the retention spike and Jackson's first-run list."),
    ]
    header = session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live")
    header = header.replace('<span style="flex:1;"></span>', f'<span style="display:inline-flex; align-items:center; gap:6px; margin-left:8px; font-family:{MONO}; font-size:11px; color:{t["muted"]};">{icon("users", 12)} 3 inside</span><span style="flex:1;"></span>', 1)
    body = header + f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 20px 0;">{"".join(lines)}</div>' + composer(t, "Message…", state=("working", "live"))
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}{stage}</div>' + FOOT


def contexts(t, menu=False):
    head_row = (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
                f'<div><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Workers</div><div style="font-size:11.5px; color:{t["muted"]};">dev-brian · 6 sessions · 2 inside · 5 live</div></div><span style="flex:1;"></span>'
                f'{press(t, "By state", "ghost", "chevron_d", "sm")}{press(t, "New worker", "primary", "plus", "sm")}{ibtn(t, "dots", 15, "Context menu", active=menu)}</div>')
    if menu:
        rows = [("Default model", "Kimi K3 · xhigh", False), ("Machine", "dev-brian", False), ("Reload context", "outdated", False), ("Archive all resting", "1", False), ("Copy path", "", False), ("Close tab", "⌘W", False)]
        items = ''.join(f'<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:{t["ink"]}; {"background:" + t["hover"] + ";" if l == "Default model" else ""}"><span>{l}</span><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{v}</span></div>' for l, v, _ in rows)
        head_row += f'<div style="position:absolute; top:88px; right:8px; width:236px; padding:4px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:9;">{items}</div>'
    plate = lambda label, n: (f'<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:{t["muted"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span>{label}'
                              f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{n}</span></div>')
    rows = (plate("Live", 5)
            + worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"], "3 of 5 action items were Fireflies' own",
                         inside=[("rank worker", "live", "working", "14m", ["monorepo", "main"], "ranking by project now"), ("deadline worker", "needs", "needs you", "41m", ["monorepo", "main"], "two scopes — which one?")])
            + worker_row(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"], "reading the previews router", hover=True)
            + worker_row(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope THE-4335 — which one?")
            + worker_row(t, "Demo Deep-Link Comment Selection Improvement", "live", "working", "5h", ["monorepo", "brian/the-4725"], "running the e2e suite again")
            + worker_row(t, "Simplify Deep-Linked Comment Selection", "live", "settled", "3h", ["monorepo", "main"], "pushed the simplification, 12 files")
            + plate("Resting", 1)
            + worker_row(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"]))
    workers_pane = pane(t, [("Workers", "context", True), ("Extract Sprint Grooming…", "session", False, "live")],
                        f'<div style="position:relative; display:flex; flex-direction:column; flex:1; min-height:0;">{head_row}<div style="padding:4px 8px;">{rows}</div></div>', focused=True)

    def pr_row(t, num, title, age, facts, working=False, hover=False, stacked=None, child=False):
        facts_html = f'<span style="color:{t["faint"]};"> · </span>'.join(f'<span style="{s}">{f}</span>' for f, s in facts)
        bg = t['hover'] if hover else 'transparent'
        rail = f'border-left:2px solid {t["green"]};' if working else 'border-left:2px solid transparent;'
        verb = press(t, "Watch", "quiet", None, "sm") if hover else ''
        fold = (f'<span style="display:inline-flex; align-items:center; gap:4px; color:{t["muted"]};">{icon("chevron_d", 12)}<span style="font-family:{MONO}; font-size:11px;">{len(stacked)} {"inside" if any(not isinstance(c[0], int) for c in stacked) else "stacked"}</span></span>' if stacked else '')
        tree = (f'<span style="position:absolute; left:26px; top:-4px; width:12px; height:26px; border-left:1.5px solid {t["line_strong"]}; border-bottom:1.5px solid {t["line_strong"]}; border-radius:0 0 0 6px;"></span>' if child else '')
        pad = "0 8px 0 46px" if child else "0 8px 0 10px"
        numtxt = f'#{num}' if isinstance(num, int) else ''
        row = (f'<div style="position:relative; display:flex; align-items:center; gap:10px; height:42px; padding:{pad}; border-radius:6px; background:{bg}; {rail}">{tree}'
               f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; width:42px;">{numtxt}</span><div style="flex:1; min-width:0;">'
               f'<div style="font-size:13px; font-weight:500; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</div>'
               f'<div style="display:flex; gap:8px; font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span>{facts_html}</span>{fold}</div></div>{verb}'
               f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span></div>')
        if stacked:
            row += ''.join(pr_row(t, *c, child=True) for c in stacked)
        return row
    ok = (ci_mark(t, True), '')
    bad = (ci_mark(t, False), '')
    mu = lambda s: (s, f'color:{t["muted"]};')
    plate = lambda label, n: (f'<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:{t["muted"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span>{label}'
                              f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{n}</span></div>')
    prs_head = (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
                f'<div><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Pull requests</div><div style="font-size:11.5px; color:{t["muted"]};">get-theo-ai/monorepo · 25 open · fixing on · reviewing off</div></div><span style="flex:1;"></span>'
                f'<div style="display:flex; align-items:center; gap:6px; width:180px; height:28px; padding:0 8px; border-radius:6px; border:1px solid {t["line"]}; color:{t["faint"]}; font-size:12px;">{icon("search", 13)} Filter</div>'
                f'{ibtn(t, "refresh", 14)}{ibtn(t, "dots", 15)}</div>')
    prs_body = (plate("Needs you", 1)
                + pr_row(t, 3075, "feat(db): establish workspace document registry foundation", "28h", [bad, ('changes requested', f'color:{t["amber"]};'), mu('conflict')], hover=True,
                         stacked=[(3131, "feat(db): registry migrations + RLS on top of #3075", "26h", [ok, mu('waits on #3075')])])
                + plate("Working", 1) + pr_row(t, 3268, "fix(dashboard): select deep-linked comment card", "6h", [ok, ('fixing', f'color:{t["green"]};'), mu('17 threads')], working=True,
                                             stacked=[("lane", "fix lane · round 3 · replying to 4 threads", "22m", [('working', f'color:{t["green"]};'), mu('Kimi K3')])])
                + plate("Yours", 10) + pr_row(t, 3119, "docs(arch): ADR-053 — notification system", "8d", [bad, mu('ADR approval gate · auto merge on')])
                + pr_row(t, 3080, "ci: canary OpenCode on sandbox Vertex identity", "7h", [ok, mu('watched'), mu('queued behind #3129')])
                + pr_row(t, 3307, "fix(dashboard): harden mention composer selection", "6h", [ok, mu('waiting on @alanpog')])
                + plate("Market", 10) + pr_row(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [mu('with their author')])
                + pr_row(t, 3303, "feat(devservers): least-privilege sandbox-secret access", "21h", [mu('CI + CodeRabbit at head')])
                + f'<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:{t["muted"]};"><span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span>Drafts<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">3</span></div>')
    prs_pane = pane(t, [("Pull requests", "prs", True), ("#3075", "desk", False, "needs")], prs_head + f'<div style="padding:2px 8px;">{prs_body}</div>')
    stage = (f'<main style="display:grid; grid-template-columns:1.15fr 6px 1fr; flex:1; min-width:0; background:{t["paper"]};">{workers_pane}'
             f'<div style="border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};"></div>{prs_pane}</main>')
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


def palette(t):
    base = shell(t, menu=False)
    res = [("Split right", "current pane", "⌘\\", "split", True), ("Split down", "current pane", "⌘⇧\\", "split", False),
           ("Move to pane 2 →", "Extract Sprint Grooming…", "", "split", False),
           ("Open beside", "Assess Deadline Notifications Ticket Scope", "", "leaf", False),
           ("Open beside", "#3075 workspace document registry", "", "git", False)]
    rows = ''.join(
        f'<div style="display:flex; align-items:center; gap:10px; height:36px; padding:0 12px; border-radius:7px; background:{t["selected"] if on else "transparent"};">'
        f'<span style="color:{t["muted"]};">{icon(ic, 15)}</span><span style="font-size:13.5px; color:{t["ink"]};">{label}</span>'
        f'<span style="font-size:12px; color:{t["faint"]};">{sub}</span><span style="flex:1;"></span>{kbd(t, k) if k else ""}</div>' for label, sub, k, ic, on in res)
    box = (f'<div style="position:absolute; top:120px; left:50%; width:620px; margin-left:-310px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]}; overflow:hidden; z-index:20;">'
           f'<div style="display:flex; align-items:center; gap:10px; height:48px; padding:0 16px; border-bottom:1px solid {t["line"]}; font-size:15px; color:{t["ink"]};">'
           f'<span style="color:{t["muted"]};">{icon("search", 16)}</span><span>split</span><span style="width:1px; height:18px; background:{t["ink"]};"></span></div>'
           f'<div style="padding:6px;">'
           f'<div style="padding:6px 12px 4px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["faint"]};">Actions</div>{rows}'
           f'</div><div style="display:flex; gap:14px; align-items:center; height:34px; padding:0 14px; border-top:1px solid {t["line"]}; font-size:11.5px; color:{t["faint"]};">'
           f'<span>{kbd(t, "↑↓")} move</span><span>{kbd(t, "↵")} run</span><span>{kbd(t, "⌘↵")} open beside</span><span style="flex:1;"></span><span>sessions · PRs · plans · verbs</span></div></div>')
    scrim = f'<div style="position:absolute; inset:0; background:rgb(0 0 0 / 22%); z-index:10;"></div>'
    return base.replace('</x-dc>', f'{scrim}{box}</x-dc>').replace('<div style="display:flex; height:900px;">', '<div style="position:relative; display:flex; height:900px;">')


def new_worker(t):
    base = contexts(t)
    field = lambda label, body: (f'<div style="display:flex; flex-direction:column; gap:5px;"><span style="font-size:11.5px; font-weight:500; color:{t["muted"]};">{label}</span>{body}</div>')
    pop = (f'<div style="position:absolute; top:96px; right:410px; width:420px; padding:14px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:20;">'
           f'<div style="font-size:14px; font-weight:600; color:{t["ink"]};">New worker</div>'
           f'<div style="margin-top:10px; display:flex; flex-direction:column; gap:12px;">'
           + field("Goal", f'<div style="min-height:72px; padding:8px 10px; border-radius:8px; border:1px solid {t["line_strong"]}; background:{t["card"]}; font-size:13.5px; line-height:1.5; color:{t["ink"]};">Scope THE-4335 — accept net-new Deadline notifications. Keep it small; ask before touching RLS.<span style="display:inline-block; width:1px; height:15px; background:{t["ink"]}; vertical-align:-2px;"></span></div>')
           + f'<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">'
           + field("Repository", press(t, "monorepo", "quiet", "git", "sm") ) + field("Branch", press(t, "main · fresh clone", "quiet", None, "sm"))
           + field("Model", press(t, "Kimi K3 · xhigh", "quiet", None, "sm")) + field("Where", press(t, "dev-brian", "quiet", None, "sm"))
           + '</div>'
           + f'<div style="display:flex; align-items:center; gap:8px;"><span style="flex:1; font-size:11.5px; color:{t["faint"]};">{kbd(t, "⌘↵")} start</span>{press(t, "Cancel", "ghost", None, "sm")}{press(t, "Start worker", "primary", "bolt", "sm")}</div>'
           + '</div></div>')
    return base.replace('</x-dc>', f'{pop}</x-dc>').replace('<div style="display:flex; height:900px;">', '<div style="position:relative; display:flex; height:900px;">')


def drag(t):
    base = shell(t, menu=False)
    ghost = (f'<div style="position:absolute; top:430px; left:1110px; display:flex; align-items:center; gap:8px; height:30px; padding:0 12px; border-radius:7px; background:{t["surface"]}; box-shadow:{t["pop"]}; '
             f'font-size:12.5px; color:{t["ink"]}; transform:rotate(-2deg); z-index:30;">{dot(t["amber"], 6)} Assess Deadline Notifications Scope</div>')
    wash = (f'<div style="position:absolute; top:40px; left:1140px; width:300px; height:860px; background:rgb(91 99 201 / 18%); box-shadow:inset 3px 0 0 {t["accent"]}; z-index:25;"></div>'
            f'<div style="position:absolute; top:470px; left:1150px; padding:4px 8px; border-radius:6px; background:{t["ink"]}; color:{t["paper"]}; font-size:11.5px; z-index:31;">Split right</div>')
    return base.replace('</x-dc>', f'{wash}{ghost}</x-dc>').replace('<div style="display:flex; height:900px;">', '<div style="position:relative; display:flex; height:900px;">')


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("Main.dc.html", shell(S2_LIGHT))
    write("S2ShellDark.dc.html", shell(S2_DARK))
    write("S2Contexts.dc.html", contexts(S2_LIGHT))
    write("S2ContextsMenu.dc.html", contexts(S2_LIGHT, menu=True))
    write("S2ContextsDark.dc.html", contexts(S2_DARK))
    write("S2Palette.dc.html", palette(S2_LIGHT))
    write("S2NewWorker.dc.html", new_worker(S2_LIGHT))
    write("S2Drag.dc.html", drag(S2_LIGHT))
    write("S2Subagents.dc.html", subagents(S2_LIGHT))
    write("S2SubagentsDark.dc.html", subagents(S2_DARK))
