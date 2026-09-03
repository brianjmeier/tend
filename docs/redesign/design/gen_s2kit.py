#!/usr/bin/env python3
"""Stage 2 — the design system sheet: tokens, type, lines & surfaces,
presses, chips, the state-dot language, icons, sidebar rows, pane tabs,
session header, list rows, traces, composer, palette rows, board chrome."""
from lib import *
from gen_s2 import pane_tab, session_head, trace, composer, worker_row, user, para
from gen_board import sheet_chrome

W = 1240


def sec(t, title, *items, gap=10):
    return (f'<div style="display:flex; flex-direction:column; gap:{gap}px;"><div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{title}</div>'
            + ''.join(items) + '</div>')


def row(*xs, gap=8):
    return f'<div style="display:flex; gap:{gap}px; align-items:center; flex-wrap:wrap;">' + ''.join(xs) + '</div>'


def swatch(t, name, value, text=None):
    fg = text or (t['ink'] if name not in ("ink",) else t['paper'])
    return (f'<div style="display:flex; flex-direction:column; gap:4px; width:118px;">'
            f'<div style="height:44px; border-radius:7px; background:{value}; border:1px solid {t["line"]};"></div>'
            f'<span style="font-size:11.5px; font-weight:500; color:{t["ink"]};">{name}</span>'
            f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{value}</span></div>')


def kit(t):
    type_row = lambda name, size, weight, fam, sample, extra="": (
        f'<div style="display:grid; grid-template-columns:150px 1fr; align-items:baseline; gap:12px;"><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{name} · {size}px/{weight}</span>'
        f'<span style="font-family:{fam}; font-size:{size}px; font-weight:{weight}; color:{t["ink"]}; {extra}">{sample}</span></div>')
    lab = lambda html, name: f'<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;">{html}<span style="font-family:{MONO}; font-size:9.5px; color:{t["faint"]};">{name}</span></span>'
    dots = row(*[f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(c, 7, hollow=h)} {w}</span>'
                 for c, h, w in [(t['green'], False, 'settled'), (t['green'], False, 'working (pulses)'), (t['amber'], False, 'needs you'), (t['red'], False, 'broken · lost'), (t['green'], True, 'queued'), (t['faint'], True, 'resting'), (t['faint'], True, 'gone (card greyed)'), (t['accent'], False, 'unread (inbox only)')]] + [f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["faint"], 7, hollow=True)} {icon("check", 12, 2.2, "display:inline; vertical-align:-2px; color:" + t["green"])} returned</span>'], gap=18)
    icons = row(*[f'<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px; width:52px; color:{t["muted"]};">{icon(n, 16)}<span style="font-family:{MONO}; font-size:9.5px; color:{t["faint"]};">{n}</span></span>'
                  for n in ["leaf", "users", "git", "list", "terminal", "wrench", "shapes", "inbox", "map", "search", "settings", "archive", "plus", "x", "dots", "split", "panel_left", "pencil", "play", "square", "send", "paperclip", "brain", "file", "external", "check", "refresh", "bolt", "clock", "command", "kbd"]], gap=4)
    tabs = (f'<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0; width:760px; background:{t["paper"]}; border-bottom:1px solid {t["line"]}; border-radius:8px 8px 0 0;">'
            + pane_tab(t, "Extract Sprint Grooming Action Items", "session", True, "live") + pane_tab(t, "#3075", "desk", False, "needs") + pane_tab(t, "Workers", "context", False)
            + pane_tab(t, "dev-brian · zsh", "term", False, "live") + f'{ibtn(t, "plus", 13, extra="height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span>'
            + f'<div style="display:flex; gap:1px; margin-bottom:3px;">{ibtn(t, "split", 14, extra="height:26px; width:26px;")}{ibtn(t, "dots", 14, extra="height:26px; width:26px;")}</div></div>')
    header = f'<div style="width:760px; background:{t["surface"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">{session_head(t, "Assess Deadline Notifications Ticket Scope", "Workers · dev-brian · monorepo/main · Kimi K3 · 41m", "needs you", "needs")}</div>'
    side_rows = (f'<div style="width:244px; padding:6px 8px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px;">'
                 f'<div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span><span style="color:{t["muted"]};">{icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">dev-brian</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">6</span><span style="color:{t["faint"]};">{icon("plus", 12)}</span></div>'
                 + ''.join(f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; background:{t["selected"] if on else "transparent"}; font-size:12.5px; color:{t["muted"] if st == "rest" else t["ink"]};">{dot(c, 6, hollow=(st == "rest"))}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{n}</span><span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{a}</span></div>'
                           for n, c, st, a, on in [("Extract Sprint Grooming Action Items", t['green'], "live", "2h", True), ("Assess Deadline Notifications", t['amber'], "needs", "41m", False), ("Investigate Missing Tend Workers", t['faint'], "rest", "3d", False)])
                 + '</div>')
    ok = (ci_mark(t, True), '')
    bad = (ci_mark(t, False), '')
    mu = lambda s: (s, f'color:{t["muted"]};')
    pr_row = lambda num, title, age, facts, working=False, hover=False: (
        f'<div style="display:flex; align-items:center; gap:10px; height:42px; padding:0 8px 0 10px; border-radius:6px; background:{t["hover"] if hover else "transparent"}; border-left:2px solid {t["green"] if working else "transparent"};">'
        f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]}; width:42px;">#{num}</span><div style="flex:1; min-width:0;">'
        f'<div style="font-size:13px; font-weight:500; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</div>'
        f'<div style="font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + f'<span style="color:{t["faint"]};"> · </span>'.join(f'<span style="{s}">{f}</span>' for f, s in facts) + '</div></div>'
        + (press(t, "Watch", "quiet", None, "sm") if hover else '') + f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span></div>')
    lists = (f'<div style="width:760px; padding:4px 8px; background:{t["surface"]}; border:1px solid {t["line"]}; border-radius:8px;">'
             + worker_row(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"], "reading the previews router", hover=True)
             + worker_row(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope THE-4335 — which one?")
             + worker_row(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"])
             + f'<div style="height:8px;"></div>'
             + pr_row(3268, "fix(dashboard): select deep-linked comment card", "6h", [ok, ('fixing', f'color:{t["green"]};'), mu('17 threads')], working=True)
             + pr_row(3075, "feat(db): establish workspace document registry foundation", "28h", [bad, ('changes requested', f'color:{t["amber"]};'), mu('conflict')], hover=True)
             + '</div>')
    chat = (f'<div style="width:760px; padding:12px 16px 0; background:{t["surface"]}; border:1px solid {t["line"]}; border-radius:8px;">'
            + user(t, "Scope THE-4335 — keep it small.") + trace(t, "think", "Thinking", "") + trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts")
            + trace(t, "bash", "bash", "rg -n 'deadline' apps/pred-eng/src | head -40") + trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows")
            + para(t, "Two honest scopes for THE-4335 — pick one. I lean A.")
            + option_card(t, "A", "Emit only", "pred-eng emits idempotent source events. ~1 day.", lean=True) + option_card(t, "B", "Emit + deliver", "also the subscription table. ~3 days, touches RLS.")
            + option_card(t, "A", "Emit only", "pred-eng emits idempotent source events. ~1 day.", chosen=True) + option_card(t, "B", "Emit + deliver", "also the subscription table. ~3 days, touches RLS.").replace("<div style=\"", "<div style=\"opacity:.6; ", 1)
            + composer(t, "Message…").replace("padding:8px 16px 6px", "padding:8px 0 10px") + '</div>')
    menu_rows = [("Rename", "R"), ("Split right", "⌘\\"), ("Archive", "⌘E"), ("Kill", "")]
    menu = (f'<div style="width:200px; padding:4px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]};">'
            + ''.join(f'<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:{t["red"] if l == "Kill" else t["ink"]}; {"background:" + t["hover"] + ";" if l == "Rename" else ""}"><span>{l}</span>{kbd(t, k) if k else ""}</div>' for l, k in menu_rows) + '</div>')
    pal = (f'<div style="width:520px; border-radius:12px; background:{t["surface"]}; box-shadow:{t["pop"]}; overflow:hidden;">'
           f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 14px; border-bottom:1px solid {t["line"]}; font-size:14px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("search", 15)}</span>split</div>'
           f'<div style="padding:6px;">'
           + ''.join(f'<div style="display:flex; align-items:center; gap:10px; height:34px; padding:0 12px; border-radius:7px; background:{t["selected"] if on else "transparent"};"><span style="color:{t["muted"]};">{icon(ic, 14)}</span><span style="font-size:13px; color:{t["ink"]};">{l}</span><span style="font-size:12px; color:{t["faint"]};">{s}</span><span style="flex:1;"></span>{kbd(t, k) if k else ""}</div>'
                     for l, s, k, ic, on in [("Split right", "current pane", "⌘\\", "split", True), ("Open beside", "Assess Deadline Notifications", "", "leaf", False)])
           + '</div></div>')
    sw = lambda c, on=False: f'<span style="width:14px; height:14px; border-radius:50%; background:{c}; box-shadow:{"0 0 0 2px " + t["surface"] + ", 0 0 0 3px " + t["ink"] if on else "none"};"></span>'
    island = (f'<div style="display:inline-flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; white-space:nowrap;">'
              f'<span style="font-size:12px; color:{t["muted"]};">2 selected</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:7px; align-items:center;">{sw(t["ink"], True)}{sw(t["accent"])}{sw(t["green"])}{sw(t["amber"])}{sw(t["red"])}{sw(t["faint"])}</span>'
              f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:2px; font-family:{MONO}; font-size:11px; color:{t["muted"]};"><span style="padding:2px 5px;">S</span><span style="padding:2px 5px; border-radius:4px; background:{t["selected"]}; color:{t["ink"]};">M</span><span style="padding:2px 5px;">L</span><span style="padding:2px 5px; font-weight:700;">B</span></span>'
              f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span>Link</span><span>Duplicate</span><span style="color:{t["red"]};">Delete</span></span></div>')
    board_bits = (f'<div style="position:relative; width:760px; height:150px; border-radius:8px; border:1px solid {t["line"]}; background:{t["surface"]}; background-image: radial-gradient(circle, {t["line_strong"]} 0.8px, transparent 0.9px); background-size:22px 22px; overflow:hidden;">'
                  + sheet_chrome(t).replace("bottom:12px", "bottom:10px")
                  + f'<div style="position:absolute; left:16px; top:60px;">{island}</div>'
                  + f'<span style="position:absolute; left:600px; top:108px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:{t["surface"]}; box-shadow:{t["shadow"]}; font-family:{HAND}; font-size:15px; color:{t["amber"]};">{dot(t["amber"], 6)} pi · rewording the question</span>'
                  + '</div>')
    tokens = row(swatch(t, "paper", t['paper']), swatch(t, "paper deep", t['paper_deep']), swatch(t, "surface", t['surface']), swatch(t, "card", t['card']),
                 swatch(t, "ink", t['ink']), swatch(t, "muted", t['muted']), swatch(t, "faint", t['faint']), swatch(t, "accent", t['accent']),
                 swatch(t, "green", t['green']), swatch(t, "amber", t['amber']), swatch(t, "red", t['red']), gap=12)
    lines = row(f'<div style="width:150px; height:52px; border-radius:8px; background:{t["card"]}; border:1px solid {t["line"]}; box-shadow:{t["shadow"]};"></div>',
                f'<div style="width:150px; height:52px; border-radius:8px; background:{t["surface"]}; border:1px solid {t["line_strong"]};"></div>',
                f'<div style="width:150px; height:52px; border-radius:8px; background:{t["paper_deep"]};"></div>',
                f'<div style="width:150px; height:52px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]};"></div>',
                f'<div style="width:150px; height:52px; border-radius:8px; background:{t["selected"]};"></div>',
                note_text(t, "line 8% · line-strong 14% · resting = deeper paper · popover = shadow + 6% ring · selected = 6% ink wash"))
    radii = row(*[f'<span style="display:inline-flex; align-items:center; justify-content:center; width:64px; height:36px; border-radius:{r}px; border:1px solid {t["line_strong"]}; font-family:{MONO}; font-size:10.5px; color:{t["muted"]};">{n} {r}</span>'
                  for n, r in [("chip", 4), ("row", 5), ("press", 6), ("tab", 7), ("card", 8), ("menu", 8), ("pane", 10), ("palette", 12)]])
    spacing = row(*[f'<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;"><span style="width:{s}px; height:{s}px; background:{t["accent_wash"]}; border:1px solid {t["accent"]};"></span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">{s}</span></span>' for s in [4, 6, 8, 10, 12, 14, 16, 20, 24, 32]], gap=14)
    body = (f'<div style="display:flex; flex-direction:column; gap:30px; padding:28px; width:{W}px;">'
            + sec(t, "Tokens — colour by role (light / dark pairs in lib.py S2_LIGHT · S2_DARK)", tokens)
            + sec(t, "Type — system sans; mono for ids, branches, machines, ages; the hand only for the agent's own words",
                  type_row("pane title", 14.5, 600, SANS, "Extract Sprint Grooming Action Items"), type_row("prose", 13.5, 400, SANS, "Assistant text in a pane, 1.55 line-height"),
                  type_row("row title", 13, 500, SANS, "Session or PR name in a list"), type_row("ui", 12.5, 500, SANS, "Presses, tabs, menu rows, sidebar rows"),
                  type_row("meta", 11.5, 400, SANS, "Workers · dev-brian · monorepo/main · 2h"), type_row("eyebrow", 11, 600, SANS, "LIVE · RESTING · ACTIONS", "letter-spacing:.05em; text-transform:uppercase;"),
                  type_row("mono", 11, 400, MONO, "#3075 · monorepo/main · a1b2c3d · 14m"), type_row("hand", 15, 400, HAND, "pi · rewording the question"))
            + sec(t, "Lines, surfaces, elevation", lines)
            + sec(t, "Radii · spacing (4px step)", radii, spacing)
            + sec(t, "State dots — one language everywhere (sidebar, tabs, rows, headers, board cards)", dots)
            + sec(t, "Presses & chips", row(lab(press(t, "New worker", "primary", "plus"), "primary"), lab(press(t, "Start worker", "primary", "bolt"), "primary · icon"), lab(press(t, "GitHub", "quiet", "external"), "quiet · icon"), lab(press(t, "Watch", "quiet"), "quiet"), lab(press(t, "Stop fixing", "danger"), "danger"), lab(press(t, "Kimi K3", "ghost"), "ghost"), lab(press(t, "xhigh", "ghost", None, "sm"), "ghost · sm"), lab(ibtn(t, "dots", 16), "icon"), lab(ibtn(t, "split", 16), "icon"), lab(ibtn(t, "shapes", 16), "icon"), lab(ibtn(t, "plus", 16, active=True), "icon · active")),
                  row(chip(t, "monorepo"), chip(t, "main"), chip(t, "brian/the-4725"), chip(t, "yours", "neutral", False), chip(t, "needs you", "amber", False), chip(t, "conflict", "red", False), chip(t, "queued", "accent", False), chip(t, "2", "accent"), kbd(t, "⌘K"), kbd(t, "⌘\\\\"), kbd(t, "⌘↵"), kbd(t, "R")))
            + sec(t, "Icons — lucide, 16px, 1.75 stroke, one weight; never emoji", icons)
            + sec(t, "Sidebar — section header (chevron · icon · name · machine · count · +) and rows (dot · name · age)", side_rows)
            + sec(t, "Pane tab strip — icon · name · state dot · × ; + adds a tab; split and ⋯ at the end", tabs)
            + sec(t, "Session header — name (inline rename) · crumb line · state · board · ⋯ (every verb)", header)
            + sec(t, "List rows — worker row (dot · name · word · hand line · chips · age · hover verbs) and PR row (id · title · ≤3 facts · verb on hover · age)", lists)
            + sec(t, "Conversation — user block, traces (chevron · icon · verb · mono arg), prose, answer presses, composer (attach · model · thinking · send)", chat)
            + sec(t, "Menus & palette", row(menu, pal, gap=24))
            + sec(t, "Board chrome — floating islands on the sheet: boards, zoom, selection island, presence, tool strip with key hints", board_bits)
            + '</div>')
    return head(t) + body + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("S2Kit.dc.html", kit(S2_LIGHT))
    write("S2KitDark.dc.html", kit(S2_DARK))
