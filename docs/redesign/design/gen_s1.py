#!/usr/bin/env python3
"""Stage 1 — clean-up. Same layout as today (Home tiles, rail + stage), with
the lines, type, colour and verb placement fixed."""
from lib import *

W, H = 1440, 900


def appbar(t, staged=None):
    left = (f'<div style="display:flex; align-items:center; gap:10px;">'
            f'<span style="font-family:{HAND}; font-size:22px; font-weight:600; color:{t["ink"]}; letter-spacing:.01em;">Tend</span>')
    if staged:
        left += (f'{press(t, "Home", "ghost", "chevron_l", "sm")}'
                 f'{ibtn(t, "panel_left", 16, "Hide the rail")}')
    left += '</div>'
    search = (f'<div style="display:flex; align-items:center; gap:8px; width:340px; height:30px; padding:0 10px; border-radius:7px; '
              f'border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:12.5px;">'
              f'{icon("search", 14)}<span style="flex:1;">Search or jump to…</span>{kbd(t, "⌘K")}</div>')
    right = (f'<div style="display:flex; align-items:center; gap:2px;">'
             f'<span style="position:relative; display:inline-flex;">{ibtn(t, "inbox", 16, "Inbox")}'
             f'<span style="position:absolute; top:5px; right:5px; width:6px; height:6px; border-radius:50%; background:{t["accent"]};"></span></span>'
             f'{ibtn(t, "archive", 16, "Archive")}{ibtn(t, "settings", 16, "Settings")}</div>')
    return (f'<header style="display:grid; grid-template-columns:1fr auto 1fr; align-items:center; height:48px; padding:0 14px; '
            f'border-bottom:1px solid {t["line"]}; background:{t["paper"]};">'
            f'{left}{search}<div style="display:flex; justify-content:flex-end;">{right}</div></header>')


def tab(t, label, count, active=False):
    color = t['ink'] if active else t['muted']
    under = f'box-shadow: inset 0 -2px 0 {t["ink"]};' if active else ''
    return (f'<div style="display:flex; align-items:center; gap:6px; height:40px; padding:0 4px; font-size:13px; font-weight:500; color:{color}; {under}">'
            f'{label}<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{count}</span></div>')


def tile_head(t, tabs, machine, actions=""):
    tabs_html = ''.join(tab(t, *tb) for tb in tabs)
    return (f'<div style="display:flex; align-items:center; gap:14px; height:40px; padding:0 8px 0 14px; border-bottom:1px solid {t["line"]};">'
            f'{tabs_html}{ibtn(t, "plus", 14, "Add a context tab")}<span style="flex:1;"></span>'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{machine}</span>{actions}</div>')


def worker_card(t, title, state, word, age, chips, hand=None, hover=False, resting=False, menu=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    bg = t['paper_deep'] if resting else t['card']
    border = t['line_strong'] if hover else t['line']
    acts = ''
    if hover:
        acts = (f'<div style="display:flex; gap:2px; margin:-4px -6px 0 0;">{ibtn(t, "pencil", 14, "Rename")}'
                f'{ibtn(t, "archive", 14, "Archive")}{ibtn(t, "dots", 14, "More", active=menu)}</div>')
    else:
        acts = f'<div style="width:28px; height:20px;"></div>'
    chips_html = ''.join(chip(t, c) for c in chips)
    hand_html = (f'<div style="margin-top:8px; font-family:{HAND}; font-size:15px; line-height:1.15; color:{t["muted"]};">{hand}</div>'
                 if hand else '')
    menu_html = ''
    if menu:
        rows = [("Open", "", False), ("Rename", "R", False), ("Split right", "⌘\\\\", False), ("Move to…", "", False),
                ("Archive", "⌘E", False), ("Kill", "", True)]
        items = ''.join(
            f'<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; '
            f'font-size:12.5px; color:{t["red"] if danger else t["ink"]}; {"background:" + t["hover"] + ";" if label == "Rename" else ""}">'
            f'<span>{label}</span>{kbd(t, k) if k else ""}</div>' for label, k, danger in rows)
        menu_html = (f'<div style="position:absolute; top:34px; right:8px; width:176px; padding:4px; border-radius:8px; background:{t["surface"]}; '
                     f'box-shadow:{t["pop"]}; z-index:2;">{items}</div>')
    dim = f'opacity:.72;' if resting else ''
    return (f'<article style="position:relative; display:flex; flex-direction:column; padding:12px 14px 12px; border-radius:8px; background:{bg}; '
            f'border:1px solid {border}; {"box-shadow:" + t["shadow"] + ";" if not resting else ""}">'
            f'<div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;">'
            f'<div style="font-size:13.5px; font-weight:500; line-height:1.3; color:{t["ink"]}; {dim}">{title}</div>{acts}</div>'
            f'<div style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:12px; color:{t["muted"]};">'
            f'{dot(col, 7, hollow=(state == "rest"))}<span>{word}</span><span style="color:{t["faint"]};">·</span><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span>'
            f'<span style="flex:1;"></span><span style="display:flex; gap:4px;">{chips_html}</span></div>'
            f'{hand_html}{menu_html}</article>')


def pr_line(t, num, title, age, facts, verb=None, hover=False, working=False):
    bg = t['hover'] if hover else 'transparent'
    facts_html = ''.join(f'<span style="{s}">{f}</span>' for f, s in facts)
    facts_html = f'<span style="color:{t["faint"]};"> · </span>'.join(f'<span style="{s}">{f}</span>' for f, s in facts)
    verb_html = press(t, verb, "quiet", None, "sm") if (verb and hover) else ''
    left_rail = f'border-left:2px solid {t["green"]};' if working else 'border-left:2px solid transparent;'
    return (f'<div style="display:flex; align-items:center; gap:12px; height:44px; padding:0 10px 0 12px; border-radius:6px; background:{bg}; {left_rail}">'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; width:44px;">#{num}</span>'
            f'<div style="flex:1; min-width:0;">'
            f'<div style="font-size:13px; font-weight:500; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</div>'
            f'<div style="font-size:11.5px; line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:1px;">{facts_html}</div></div>'
            f'{verb_html}<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; width:44px; text-align:right;">{age}</span></div>')


def plate(t, label, count):
    return (f'<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 12px; font-size:12px; font-weight:500; color:{t["muted"]};">'
            f'{label}<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{count}</span></div>')


def home(t):
    ci = lambda ok: (ci_mark(t, ok), '')
    workers = [
        worker_card(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"],
                    hand="pulled the transcript — 3 of 5 action items were Fireflies' own"),
        worker_card(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"],
                    hand="reading the previews router before I touch it", hover=True, menu=True),
        worker_card(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"],
                    hand="two ways to scope THE-4335 — which one?"),
        worker_card(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"], resting=True),
    ]
    workers_html = ''.join(workers)
    yours = [
        pr_line(t, 3268, "fix(dashboard): select deep-linked comment card before the in-content reveal", "6h",
                [ci(True), (f'fixing', f'color:{t["green"]};'), ('review · @alanpog · 17 threads', f'color:{t["muted"]};')], working=True),
        pr_line(t, 3119, "docs(arch): ADR-053 — notification system user-owned deliveries", "8d",
                [ci(False), ('ADR approval gate', f'color:{t["red"]};'), ('auto merge on', f'color:{t["muted"]};')]),
        pr_line(t, 3075, "feat(db): establish workspace document registry foundation", "28h",
                [ci(False), ('changes requested · @alanpog', f'color:{t["muted"]};'), ('conflict', f'color:{t["amber"]};'), ('1 stacked', f'color:{t["muted"]};')],
                verb="Watch", hover=True),
        pr_line(t, 3080, "ci: canary OpenCode on sandbox Vertex identity", "7h",
                [ci(True), ('watched', f'color:{t["muted"]};'), ('blocked', f'color:{t["amber"]};')]),
        pr_line(t, 3307, "fix(dashboard): harden mention composer selection contrast", "6h",
                [ci(True), ('changes requested · @alanpog', f'color:{t["muted"]};')]),
    ]
    market = [
        pr_line(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [('with their author', f'color:{t["muted"]};')]),
        pr_line(t, 3303, "feat(devservers): least-privilege sandbox-secret access", "21h", [('CI + CodeRabbit at head', f'color:{t["muted"]};')]),
        pr_line(t, 3317, "feat(preview-router): add hostname→service proxy service", "17h", [ci(True)]),
    ]
    prs_html = (plate(t, "Needs you", 0) + plate(t, "Working", 1) + yours[0] + plate(t, "Yours", 11) + ''.join(yours[1:])
                + plate(t, "Market", 10) + ''.join(market))
    tile = lambda head, body, extra="": (f'<section style="display:flex; flex-direction:column; min-width:0; border-radius:10px; background:{t["surface"]}; '
                                          f'border:1px solid {t["line"]}; overflow:hidden; {extra}">{head}{body}</section>')
    workers_tile = tile(
        tile_head(t, [("Workers", 6, True), ("Shells", 0), ("Toolwrights", 0)], "dev-brian",
                  f'{ibtn(t, "dots", 14, "Context menu")}{press(t, "New worker", "primary", "plus", "sm")}'),
        f'<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; padding:12px;">{workers_html}</div>')
    prs_tile = tile(
        tile_head(t, [("Pull requests", 9, True), ("Planner", 0)], "dev-brian",
                  f'{ibtn(t, "refresh", 14, "Refresh")}{ibtn(t, "dots", 14, "Reviewing · Fixing · Refresh")}'),
        f'<div style="display:flex; flex-direction:column; padding:4px 6px 8px;">{prs_html}</div>'
        f'<div style="margin-top:auto; display:flex; gap:8px; align-items:center; height:30px; padding:0 14px; border-top:1px solid {t["line"]}; '
        f'font-family:{MONO}; font-size:11px; color:{t["faint"]};">{dot(t["green"], 6)} fixing on · reviewing off · 1/30 workers · updated just now</div>')
    return (head(t) + appbar(t)
            + f'<main style="display:grid; grid-template-columns:1fr 1fr; gap:12px; padding:12px; height:{H - 48}px;">{workers_tile}{prs_tile}</main>'
            + FOOT)


def rail_row(t, name, state, age, active=False):
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    bg = t['selected'] if active else 'transparent'
    return (f'<div style="display:flex; align-items:center; gap:8px; height:30px; padding:0 8px 0 10px; border-radius:6px; background:{bg}; font-size:12.5px; color:{t["ink"] if state != "rest" else t["muted"]};">'
            f'{dot(col, 6, hollow=(state == "rest"))}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</span>'
            f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{age}</span></div>')


def rail_head(t, label, count, open_=True):
    return (f'<div style="display:flex; align-items:center; gap:6px; height:28px; padding:0 6px 0 10px; margin-top:8px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["muted"]};">'
            f'{icon("chevron_d" if open_ else "chevron_r", 12)}<span style="flex:1;">{label}</span>'
            f'<span style="font-family:{MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:{t["faint"]};">{count}</span></div>')


def rail(t):
    return (f'<aside style="width:260px; flex:none; border-right:1px solid {t["line"]}; background:{t["paper"]}; padding:6px 8px; overflow:hidden;">'
            f'{rail_head(t, "Workers", 6)}'
            f'{rail_row(t, "Demo Deep-Link Comment Selection", "live", "5h")}{rail_row(t, "Simplify Deep-Linked Comment Selection", "live", "3h")}'
            f'{rail_row(t, "Extract Sprint Grooming Action Items", "live", "2h", active=True)}{rail_row(t, "Previews V2 Prototyping Reuse", "live", "14m")}'
            f'{rail_row(t, "Assess Deadline Notifications Scope", "needs", "41m")}{rail_row(t, "Investigate Missing Tend Workers", "rest", "3d")}'
            f'{rail_head(t, "Pull requests", 9)}'
            f'{rail_row(t, "#3268 fix(dashboard): select deep-linked…", "live", "6h")}{rail_row(t, "#3075 feat(db): workspace document registry", "needs", "28h")}'
            f'{rail_row(t, "#3119 docs(arch): ADR-053 — notification…", "rest", "8d")}'
            f'{rail_head(t, "Planner", 0, open_=False)}{rail_head(t, "Shells", 0, open_=False)}{rail_head(t, "Toolwrights", 0, open_=False)}'
            f'</aside>')


def trace(t, kind, label, arg, open_=False, body=None):
    ic = {"think": "brain", "bash": "terminal", "read": "file", "mcp": "wrench"}[kind]
    row = (f'<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 6px; border-radius:5px; font-size:12px; color:{t["muted"]};">'
           f'{icon("chevron_d" if open_ else "chevron_r", 12)}{icon(ic, 13)}<span style="font-weight:500; color:{t["muted"]};">{label}</span>'
           f'<span style="font-family:{MONO}; font-size:11.5px; color:{t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{arg}</span></div>')
    if open_ and body:
        row += (f'<div style="margin:2px 0 6px 14px; padding:6px 0 6px 12px; border-left:2px solid {t["line_strong"]}; font-size:12.5px; line-height:1.5; color:{t["muted"]};">{body}</div>')
    return row


def session(t):
    menu_rows = [("Rename", "R"), ("Split right", "⌘\\\\"), ("Open board", "B"), ("Move to…", ""), ("Copy session id", ""), ("Archive", "⌘E"), ("Kill", "")]
    menu = ''.join(
        f'<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; '
        f'color:{t["red"] if label == "Kill" else t["ink"]}; {"background:" + t["hover"] + ";" if label == "Rename" else ""}"><span>{label}</span>{kbd(t, k) if k else ""}</div>'
        for label, k in menu_rows)
    menu = f'<div style="position:absolute; top:40px; right:10px; width:196px; padding:4px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:3;">{menu}</div>'
    header = (f'<div style="position:relative; display:flex; align-items:center; gap:10px; height:52px; padding:0 18px 0 22px; border-bottom:1px solid {t["line"]};">'
              f'<div style="min-width:0;"><div style="display:flex; align-items:center; gap:8px; font-size:15px; font-weight:600; color:{t["ink"]};">'
              f'<span>Extract Sprint Grooming Action Items</span><span style="color:{t["faint"]};">{icon("pencil", 13)}</span></div>'
              f'<div style="display:flex; align-items:center; gap:6px; margin-top:1px; font-size:11.5px; color:{t["muted"]};">'
              f'<span>Workers</span><span style="color:{t["faint"]};">·</span><span style="font-family:{MONO};">dev-brian</span><span style="color:{t["faint"]};">·</span>'
              f'<span style="font-family:{MONO};">monorepo/main</span><span style="color:{t["faint"]};">·</span><span>Kimi K3</span><span style="color:{t["faint"]};">·</span><span>2h</span></div></div>'
              f'<span style="flex:1;"></span>'
              f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["green"], 7)} settled</span>'
              f'{ibtn(t, "board", 16, "Board")}{ibtn(t, "split", 16, "Split right")}{ibtn(t, "dots", 16, "More", active=True)}{menu}</div>')
    user = lambda text: (f'<div style="display:flex; justify-content:flex-end; margin:18px 0 6px;"><div style="max-width:640px; padding:10px 14px; border-radius:12px; '
                         f'background:{t["paper_deep"]}; font-size:14.5px; line-height:1.5; color:{t["ink"]};">{text}</div></div>')
    para = lambda text: f'<p style="margin:10px 0; font-size:14.5px; line-height:1.55; color:{t["ink"]};">{text}</p>'
    transcript = (
        user("Can you see my latest Fireflies meetings? I had one minutes ago and it was a sprint grooming meeting. Check that one from today and pull the action points that were on my plate.")
        + trace(t, "think", "Thinking", "", open_=True, body="The user wants the action items assigned to Brian from today's sprint grooming. I should load the Fireflies skill first.")
        + para("I'll load the Fireflies skill to get your meeting data.")
        + trace(t, "read", "read", "~/.pi/agent/skills/fireflies/SKILL.md")
        + trace(t, "bash", "bash", "ls ~/.pi/tools/ff; find ~/brian-setup -name ff -path '*tools*' | head -5")
        + trace(t, "mcp", "mcp", "fireflies · get_transcripts")
        + para("Connected — 20 Fireflies tools live. Today's <strong>Sprint Grooming</strong> (19:15 UTC, 71 min, organised by Tiago).")
        + f'<h4 style="margin:14px 0 6px; font-size:13px; font-weight:600; color:{t["ink"]};">What the transcript actually says — 3 confirmed, 2 Fireflies missed</h4>'
        + para("<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff so that notifications we can do telemetry next Sprint.”</em>")
        + para("<strong>2. Missed by Fireflies — retention / cascading-deletion spike.</strong> Same breath (10:20): a research spike on cascading deletion, starting at the Org entity.")
        + para("<strong>Net: Fireflies caught 3 of 5.</strong> Your plate = telemetry cleanup, the retention spike, Linear project cleanup (Tuesday), the lifecycle-notification breakdown, and the first-run list for Jackson.")
    )
    composer = (f'<div style="margin-top:auto; padding:10px 0 0;">'
                f'<div style="border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["surface"]}; box-shadow:{t["shadow"]};">'
                f'<div style="padding:12px 14px 4px; font-size:14.5px; color:{t["faint"]};">Message the agent — / for commands</div>'
                f'<div style="display:flex; align-items:center; gap:4px; padding:4px 8px 8px;">{ibtn(t, "paperclip", 15, "Attach")}'
                f'{press(t, "Kimi K3", "ghost", None, "sm")}{press(t, "xhigh", "ghost", None, "sm")}<span style="flex:1;"></span>'
                f'<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; border:0; border-radius:50%; background:{t["ink"]}; color:{t["paper"]}; cursor:pointer;">{icon("send", 14)}</button></div></div>'
                f'<div style="display:flex; gap:10px; align-items:center; height:24px; padding:0 4px; font-family:{MONO}; font-size:11px; color:{t["faint"]};">{dot(t["green"], 6)} settled<span>·</span>MCP 4<span>·</span>LSP off</div></div>')
    stage = (f'<section style="display:flex; flex-direction:column; flex:1; min-width:0; background:{t["paper"]};">{header}'
             f'<div style="display:flex; flex-direction:column; flex:1; min-height:0; width:800px; max-width:100%; margin:0 auto; padding:0 20px 10px; overflow:hidden;">'
             f'<div style="flex:1; overflow:hidden;">{transcript}</div>{composer}</div></section>')
    return (head(t) + appbar(t, staged=True)
            + f'<main style="display:flex; height:{H - 48}px;">{rail(t)}{stage}</main>' + FOOT)


def desk(t):
    step = lambda label, facts, mark="hollow": (
        f'<div style="display:flex; align-items:baseline; gap:12px; padding:7px 0; border-bottom:1px solid {t["line"]};">'
        f'{dot(t["green"] if mark == "done" else (t["amber"] if mark == "half" else t["faint"]), 9, hollow=(mark == "hollow"), style="position:relative; top:1px;")}'
        f'<span style="width:64px; font-size:13px; font-weight:600; color:{t["ink"]};">{label}</span>'
        f'<span style="flex:1; font-size:12.5px; color:{t["muted"]}; line-height:1.4;">{facts}</span></div>')
    header = (f'<div style="display:flex; align-items:center; gap:10px; height:52px; padding:0 18px 0 22px; border-bottom:1px solid {t["line"]};">'
              f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]};"><span style="font-weight:600; color:{t["ink"]};">Pull requests</span>'
              f'<span style="color:{t["faint"]};">›</span><span style="font-family:{MONO};">#3075</span></div><span style="flex:1;"></span>'
              f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["amber"], 7)} needs you</span>'
              f'{press(t, "GitHub", "quiet", "external", "sm")}{press(t, "Watch", "quiet", None, "sm")}{ibtn(t, "split", 16, "Split right")}{ibtn(t, "dots", 16, "More")}</div>')
    body = (f'<div style="width:800px; max-width:100%; margin:0 auto; padding:26px 20px;">'
            f'<div style="display:flex; align-items:center; gap:8px;">{chip(t, "yours", "neutral", False)}{chip(t, "changes requested", "amber", False)}{chip(t, "conflict", "amber", False)}{chip(t, "1 stacked on it", "neutral", False)}</div>'
            f'<h1 style="margin:10px 0 4px; font-size:21px; font-weight:600; line-height:1.3; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:15px; font-weight:400; color:{t["faint"]}; margin-right:8px;">#3075</span>feat(db): establish workspace document registry foundation (THE-4289)</h1>'
            f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]};"><span style="display:inline-grid; place-items:center; width:20px; height:20px; border-radius:50%; background:{t["paper_deep"]}; font-family:{MONO}; font-size:9px; color:{t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation-workspace-document-registry → main</div>'
            f'<div style="margin-top:22px;">'
            + step("CI", ci_mark(t, False) + ' <span style="color:' + t['red'] + ';">ADR Approval Gate</span> · 11 other checks green', "hollow")
            + step("Review", 'changes requested · @alanpog · 22 threads · <span style="color:' + t['red'] + ';">fix lane returned without reporting</span>', "half")
            + step("Rebase", '<span style="color:' + t['amber'] + ';">conflict with main</span> · 3 files', "hollow")
            + step("Land", 'dropped from the queue · dirty <span style="margin-left:10px;">' + chip(t, 'auto merge off', 'neutral', False) + '</span>', "hollow")
            + f'</div>'
            f'<div style="margin-top:22px; border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["surface"]}; box-shadow:{t["shadow"]};">'
            f'<div style="padding:12px 14px 4px; font-size:14.5px; color:{t["faint"]};">Say what you want done on #3075</div>'
            f'<div style="display:flex; align-items:center; gap:4px; padding:4px 8px 8px;">{ibtn(t, "paperclip", 15)}{press(t, "Kimi K3", "ghost", None, "sm")}{press(t, "xhigh", "ghost", None, "sm")}<span style="flex:1;"></span>'
            f'{press(t, "Fix", "primary", "bolt", "sm")}</div></div>'
            f'</div>')
    return (head(t) + appbar(t, staged=True) + f'<main style="display:flex; height:{H - 48}px;">{rail(t)}<section style="flex:1; min-width:0;">{header}{body}</section></main>' + FOOT)


def kit(t):
    col = lambda title, *items: (f'<div style="display:flex; flex-direction:column; gap:10px;"><div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{title}</div>' + ''.join(items) + '</div>')
    row = lambda *xs: f'<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' + ''.join(xs) + '</div>'
    type_row = lambda name, size, weight, fam, sample: (
        f'<div style="display:grid; grid-template-columns:120px 1fr; align-items:baseline; gap:12px;"><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{name} · {size}px</span>'
        f'<span style="font-family:{fam}; font-size:{size}px; font-weight:{weight}; color:{t["ink"]};">{sample}</span></div>')
    cards = (f'<div style="display:grid; grid-template-columns:repeat(2, 300px); gap:10px;">'
             + worker_card(t, "Assess Deadline Notifications Scope", "needs", "needs you", "41m", ["monorepo", "main"], hand="two ways to scope it — which?")
             + worker_card(t, "Previews V2 Prototyping Reuse", "live", "working", "14m", ["monorepo", "main"], hand="reading the previews router", hover=True)
             + worker_card(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"])
             + worker_card(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"], resting=True) + '</div>')
    lines = (f'<div style="width:620px; border:1px solid {t["line"]}; border-radius:8px; padding:4px; background:{t["surface"]};">'
             + pr_line(t, 3268, "fix(dashboard): select deep-linked comment card", "6h", [(ci_mark(t, True), ''), ('fixing', f'color:{t["green"]};'), ('17 threads', f'color:{t["muted"]};')], working=True)
             + pr_line(t, 3075, "feat(db): establish workspace document registry", "28h", [(ci_mark(t, False), ''), ('changes requested', f'color:{t["muted"]};'), ('conflict', f'color:{t["amber"]};')], verb="Watch", hover=True)
             + pr_line(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [('with their author', f'color:{t["muted"]};')]) + '</div>')
    rails = f'<div style="width:260px; padding:6px; border:1px solid {t["line"]}; border-radius:8px; background:{t["paper"]};">{rail_head(t, "Workers", 3)}{rail_row(t, "Extract Sprint Grooming", "live", "2h", True)}{rail_row(t, "Assess Deadline Scope", "needs", "41m")}{rail_row(t, "Investigate Missing Workers", "rest", "3d")}</div>'
    body = (f'<div style="display:grid; grid-template-columns:1fr; gap:28px; padding:28px;">'
            + col("Type — one sans, mono only for ids", type_row("title", 15, 600, SANS, "Session on stage"), type_row("card", 13.5, 500, SANS, "Session card title"), type_row("body", 14.5, 400, SANS, "Assistant prose in the transcript"),
                  type_row("ui", 12.5, 500, SANS, "Buttons, menu rows, tabs"), type_row("meta", 12, 400, SANS, "state · age · machine"), type_row("mono", 11, 400, MONO, "#3075 · monorepo/main · a1b2c3d"),
                  type_row("eyebrow", 11, 600, SANS, "PLATES AND RAIL HEADERS"), type_row("hand", 15, 400, HAND, "the agent's latest word, in the hand"))
            + col("Lines & surfaces", row(f'<div style="width:160px; height:56px; border-radius:8px; background:{t["card"]}; border:1px solid {t["line"]}; box-shadow:{t["shadow"]};"></div>',
                                          f'<div style="width:160px; height:56px; border-radius:8px; background:{t["surface"]}; border:1px solid {t["line"]};"></div>',
                                          f'<div style="width:160px; height:56px; border-radius:8px; background:{t["paper_deep"]};"></div>',
                                          f'<div style="width:160px; height:56px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]};"></div>',
                                          note_text(t, "card 9% hairline · tile 9% · resting = deeper paper, no line · popover = shadow")))
            + col("Presses & chips", row(press(t, "New worker", "primary", "plus"), press(t, "GitHub", "quiet", "external"), press(t, "Watch", "quiet"), press(t, "Stop fixing", "danger"), press(t, "Kimi K3", "ghost"), ibtn(t, "dots", 16), ibtn(t, "split", 16), ibtn(t, "board", 16)),
                  row(chip(t, "monorepo"), chip(t, "main"), chip(t, "yours", "neutral", False), chip(t, "needs you", "amber", False), chip(t, "conflict", "red", False), chip(t, "queued", "accent", False), kbd(t, "⌘K"), kbd(t, "⌘\\\\")))
            + col("Cards — state dot + word + age, chips neutral, hand line = the agent's last word, actions on hover", cards)
            + col("PR lines — number, title, ≤3 facts, verb on hover, age", lines)
            + col("Rail rows", rails)
            + '</div>')
    return head(t) + body + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("S1Home.dc.html", home(S1_LIGHT))
    write("S1HomeDark.dc.html", home(S1_DARK))
    write("S1Session.dc.html", session(S1_LIGHT))
    write("S1SessionDark.dc.html", session(S1_DARK))
    write("S1Desk.dc.html", desk(S1_LIGHT))
    write("S1Kit.dc.html", kit(S1_LIGHT))
    write("S1KitDark.dc.html", kit(S1_DARK))
