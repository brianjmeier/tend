#!/usr/bin/env python3
"""The gap round (handoff page 5). Screens the handoff never drew, in the
Stage 2 language: the phone pages h7 left to the ledger (Inbox, Archive,
Settings, the desk, the context ⋯ as a sheet, the intake as a form), the
terminal pane (h8), Settings and its Keyboard section, the frame words
(ledger 32) as a decidable sheet, and the desktop Archive and desk as the
references the built screens are reviewed against. Same tokens, same
pieces; every value is lib.py's or a page-1/page-3 generator's."""
from lib import *
from gen_s2 import sidebar, pane, pane_tab, session_head, W, H
from gen_mobile import phone_frame, phone_bar, tbtn, prow, psection, phone_prs, PW, PH

PLATE_H_PHONE = 36  # a plate at touch height; the desktop plate is 28 (gen_s2)


# ——— phone pieces (390×844; rows 44px, presses 36px) ———
def pplate(t, label, n, open_=True):
    """h1's plate (chevron · 12px/500 sentence case · mono count) at touch height."""
    return (f'<div style="display:flex; align-items:center; gap:8px; height:{PLATE_H_PHONE}px; padding:0 16px; margin-top:6px; font-size:12px; font-weight:500; color:{t["muted"]};">'
            f'<span style="color:{t["faint"]};">{icon("chevron_d" if open_ else "chevron_r", 12)}</span>{label}<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{n}</span></div>')


def ppress(t, label, kind="quiet", icon_name=None):
    """The kit press at touch height (36px, 14px/500, radius 8)."""
    styles = {
        "primary": f'background:{t["ink"]}; color:{t["paper"]}; border:1px solid transparent;',
        "quiet": f'background:{t["surface"]}; color:{t["ink"]}; border:1px solid {t["line_strong"]}; box-shadow:{t["shadow"]};',
        "ghost": f'background:transparent; color:{t["muted"]}; border:1px solid transparent;',
        "danger": f'background:transparent; color:{t["red"]}; border:1px solid {t["line_strong"]};',
    }[kind]
    ic = icon(icon_name, 15) if icon_name else ''
    return (f'<button type="button" style="display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 14px; border-radius:8px; font-size:14px; font-weight:500; white-space:nowrap; {styles}">{ic}{label}</button>')


def pswitch(t, on):
    return (f'<span style="position:relative; display:inline-block; width:40px; height:24px; border-radius:12px; background:{t["accent"] if on else t["line_strong"]};">'
            f'<span style="position:absolute; top:2px; left:{18 if on else 2}px; width:20px; height:20px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>')


def prow_plain(t, left, right="", chevron=True, height=44, pad=16):
    """A 44px settings/fact row: label · value · chevron."""
    ch = f'<span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span>' if chevron else ''
    return (f'<div style="display:flex; align-items:center; gap:10px; height:{height}px; padding:0 {pad}px; font-size:15px; color:{t["ink"]};">{left}<span style="flex:1;"></span>{right}{ch}</div>')


def pinbox_row(t, kind, title, what, source, age, unread=True):
    ic = {"needs": ("users", t['amber']), "pr": ("git", t['amber']), "returned": ("check", t['green']), "mail": ("inbox", t['accent']), "failed": ("x", t['red'])}[kind]
    return (f'<div style="display:flex; align-items:center; gap:10px; min-height:56px; padding:6px 16px 6px 14px; border-bottom:1px solid {t["line"]};">'
            f'<span style="width:6px; height:6px; flex:none; border-radius:50%; background:{t["accent"] if unread else "transparent"};"></span>'
            f'<span style="color:{ic[1] if unread else t["faint"]}; flex:none;">{icon(ic[0], 18)}</span>'
            f'<div style="flex:1; min-width:0;"><div style="display:flex; align-items:baseline; gap:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:14.5px; color:{t["ink"] if unread else t["muted"]};"><span style="font-weight:{600 if unread else 500};">{title}</span><span style="color:{t["muted"]}; font-size:13px;">{what}</span></div>'
            f'<div style="font-size:12px; color:{t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{source}</div></div>'
            f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{age}</span><span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>')


def phone_inbox(t):
    bar = phone_bar(t, title="Inbox", sub="5 unread · 2 need you", back="Home", right=tbtn(t, "check"))
    filters = (f'<div style="display:flex; align-items:center; gap:6px; height:52px; padding:0 16px;">{ppress(t, "Needs you", "ghost")}{ppress(t, "All", "quiet")}</div>')
    rows = (pplate(t, "Today", 6)
            + pinbox_row(t, "needs", "deadline worker", "asks: two scopes for THE-4335 — which one?", "Workers · Extract Sprint Grooming › deadline worker", "41m")
            + pinbox_row(t, "pr", "#3075", "changes requested by @alanpog · conflict with main", "Pull requests · yours", "28h")
            + pinbox_row(t, "returned", "spike worker", "returned: the SIGTERM test went green · 2 files", "Workers · Extract Sprint Grooming › spike worker", "3h")
            + pinbox_row(t, "mail", "rank worker", "sent a note: the ranking needs the PR list", "Workers", "14m")
            + pinbox_row(t, "failed", "fix lane for #3202", "launch failed: the daemon is stopping", "Pull requests", "6h")
            + pinbox_row(t, "returned", "Simplify Deep-Linked Comment Selection", "returned: pushed 12 files, PR #3307 opened", "Workers", "3h", unread=False)
            + pplate(t, "Earlier", 1)
            + pinbox_row(t, "pr", "#3129", "ADR approval gate failing — you can approve", "Pull requests · yours", "2d", unread=False))
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden;">{filters}{rows}</div>')


def phone_archive(t):
    bar = phone_bar(t, title="Archive", sub="41 archived", back="Home")
    search = (f'<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:15px;">{icon("search", 16)}<span style="flex:1;">Search</span></div>')
    row = lambda title, kind="leaf": (f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:{t["ink"]};">'
                                      f'<span style="color:{t["faint"]};">{icon(kind, 14)}</span><span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{title}</span>{press(t, "Restore", "quiet", None, "sm")}</div>')
    body = (search
            + pplate(t, "Workers", 12) + row("Fix PR #3129: registry migrations") + row("Simplify Deep-Linked Comment Selection") + row("Investigate stale worker cards") + row("Draft the ADR-053 summary")
            + pplate(t, "Pull requests", 26) + row("fix lane · #3129") + row("review lane · #3202") + row("fix lane · #3075")
            + pplate(t, "Toolwrights", 3) + row("Add the shot script") + row("Board text-fit spike")
            + pplate(t, "Boards · Extract Sprint Grooming", 1) + row("diagram-proof", "shapes"))
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden;">{body}</div>')


def phone_settings(t):
    bar = phone_bar(t, title="Settings", back="Home")
    val = lambda s: f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{s}</span>'
    body = (pplate(t, "Appearance", "")
            + f'<div style="display:flex; align-items:center; gap:6px; height:52px; padding:0 16px;">{ppress(t, "Light", "quiet")}{ppress(t, "Dark", "ghost")}{ppress(t, "System", "ghost")}</div>'
            + pplate(t, "Contexts directory", "")
            + prow_plain(t, f'<span style="font-family:{MONO}; font-size:13px; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">~/.config/tend/contexts</span>')
            + pplate(t, "Phone", "")
            + prow_plain(t, "Gateway", pswitch(t, True), chevron=False)
            + prow_plain(t, f'<span style="display:inline-flex; align-items:center; gap:8px;">This phone {chip(t, "connected", "green", False)}</span>', val("paired 3d"), chevron=False)
            + prow_plain(t, f'<span style="color:{t["muted"]};">Brian’s iPad</span>', val("paired 12d"), chevron=False)
            + pplate(t, "Machines", 2)
            + prow_plain(t, "workers", val("dev-brian"), chevron=False) + prow_plain(t, "prs", val("dev-brian"), chevron=False)
            + prow_plain(t, "planner", val("dev-brian"), chevron=False) + prow_plain(t, "shells", val("dev-brian"), chevron=False)
            + prow_plain(t, "toolwrights", val("local"), chevron=False))
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden;">{body}</div>')


def pcomposer_verb(t, placeholder, verb):
    """The desk's composer on the phone: the pill, the primary press is the verb."""
    return (f'<div style="padding:8px 12px 10px; background:{t["paper"]}; border-top:1px solid {t["line"]};">'
            f'<div style="display:flex; align-items:center; gap:4px; min-height:48px; padding:4px 6px 4px 14px; border-radius:24px; border:1px solid {t["line_strong"]}; background:{t["card"]};">'
            f'<span style="flex:1; font-size:15px; color:{t["faint"]};">{placeholder}</span>{ibtn(t, "paperclip", 18, extra="width:40px; height:40px;")}'
            f'<button type="button" style="display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 14px 0 10px; border:0; border-radius:18px; background:{t["ink"]}; color:{t["paper"]}; font-size:14px; font-weight:500;">{icon("bolt", 14)}{verb}</button></div></div>')


def phone_desk(t):
    bar = phone_bar(t, title="#3075", sub="Pull requests · yours", back="Pull requests", state=("needs you", t['amber']), right=f'{tbtn(t, "external")}{tbtn(t, "dots")}')
    step = lambda label, facts, mark="hollow", extra="": (
        f'<div style="display:flex; align-items:flex-start; gap:12px; min-height:48px; padding:12px 0; border-bottom:1px solid {t["line"]};">'
        f'{dot(t["green"] if mark == "done" else (t["amber"] if mark == "half" else t["faint"]), 9, hollow=(mark == "hollow"), style="margin-top:4px;")}'
        f'<span style="width:60px; font-size:14px; font-weight:600; color:{t["ink"]};">{label}</span>'
        f'<span style="flex:1; font-size:13px; line-height:1.45; color:{t["muted"]};">{facts}</span>{extra}</div>')
    body = (f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 16px 0;">'
            f'<div style="display:flex; flex-wrap:wrap; gap:6px;">{chip(t, "yours", "neutral", False)}{chip(t, "changes requested", "amber", False)}{chip(t, "conflict", "red", False)}{chip(t, "1 stacked", "neutral", False)}</div>'
            f'<h1 style="margin:10px 0 4px; font-size:17px; font-weight:600; line-height:1.3; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:13px; font-weight:400; color:{t["faint"]}; margin-right:6px;">#3075</span>feat(db): establish workspace document registry foundation</h1>'
            f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="display:inline-grid; place-items:center; flex:none; width:20px; height:20px; border-radius:50%; background:{t["paper_deep"]}; font-family:{MONO}; font-size:9px; color:{t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation → main</div>'
            f'<div style="margin-top:14px;">'
            + step("CI", ci_mark(t, False) + ' <span style="color:' + t['amber'] + ';">ADR Approval Gate</span> · 11 checks green')
            + step("Review", '<span style="color:' + t['amber'] + ';">changes requested</span> · @alanpog · 22 threads', "half")
            + step("Rebase", '<span style="color:' + t['amber'] + ';">conflict with main</span> · 3 files')
            + step("Land", 'auto merge', extra=pswitch(t, False))
            + '</div></div>')
    return phone_frame(t, bar + body + pcomposer_verb(t, "Message…", "Fix"))


def phone_context_menu(t):
    base = phone_prs(t)
    outer = f'<div style="display:flex; flex-direction:column; width:{PW}px; height:{PH}px; background:{t["paper"]}; overflow:hidden;">'
    assert outer in base, "gen_mobile.phone_frame changed"
    base = base.replace(outer, outer.replace('display:flex;', 'position:relative; display:flex;', 1), 1)
    row = lambda label, value="", danger=False: (f'<div style="display:flex; align-items:center; gap:12px; height:48px; padding:0 20px; font-size:15px; color:{t["red"] if danger else t["ink"]};"><span style="flex:1;">{label}</span>{value}</div>')
    val = lambda s: f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{s}</span>'
    sheet = (f'<div style="position:absolute; inset:0; background:rgb(0 0 0 / 22%); z-index:10;"></div>'
             f'<div style="position:absolute; left:0; right:0; bottom:0; padding:6px 0 24px; border-radius:16px 16px 0 0; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:11;">'
             f'<div style="width:36px; height:4px; margin:0 auto 6px; border-radius:2px; background:{t["line_strong"]};"></div>'
             f'<div style="display:flex; align-items:center; gap:8px; height:40px; padding:0 20px; font-size:13px; color:{t["muted"]};"><span style="color:{t["muted"]};">{icon("git", 15)}</span><span style="font-weight:600; color:{t["ink"]};">Pull requests</span><span>· dev-brian</span></div>'
             + row("Default model", val("Kimi K3 · xhigh")) + row("Machine", val("dev-brian"))
             + row("Reviewing", pswitch(t, False)) + row("Fixing", pswitch(t, True)) + row("Post review", val("Agent decides"))
             + row("Refresh") + row("Reload context", chip(t, "outdated", "amber", False)) + row("Archive all resting", val("1"))
             + '</div>')
    assert base.endswith('</div>' + FOOT), "gen_mobile.phone_frame tail changed"
    return base[:-len('</div>' + FOOT)] + sheet + '</div>' + FOOT


def phone_intake(t):
    bar = (f'<div style="padding-top:54px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">'
           f'<div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;">'
           f'<button type="button" style="height:44px; padding:0 12px; border:0; background:transparent; color:{t["muted"]}; font-size:15px;">Cancel</button>'
           f'<div style="flex:1; text-align:center; font-size:15px; font-weight:600; color:{t["ink"]};">New worker</div><span style="width:70px;"></span></div></div>')
    label = lambda s: f'<div style="padding:14px 16px 5px; font-size:11.5px; font-weight:500; color:{t["muted"]};">{s}</div>'
    choice = lambda l, v, ic=None: (f'<div style="display:flex; align-items:center; gap:10px; height:44px; margin:0 16px; border-bottom:1px solid {t["line"]}; font-size:15px; color:{t["ink"]};">'
                                    f'<span style="width:96px; color:{t["muted"]};">{l}</span>' + (f'<span style="color:{t["muted"]};">{icon(ic, 14)}</span>' if ic else '') + f'<span style="flex:1;">{v}</span><span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>')
    body = (label("Goal")
            + f'<div style="margin:0 16px; min-height:120px; padding:10px 12px; border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["card"]}; font-size:15px; line-height:1.5; color:{t["ink"]};">Scope THE-4335 — accept net-new Deadline notifications. Keep it small; ask before touching RLS.<span style="display:inline-block; width:1px; height:17px; background:{t["ink"]}; vertical-align:-3px;"></span></div>'
            + f'<div style="height:10px;"></div>'
            + choice("Repository", "monorepo", "git") + choice("Branch", "main · fresh clone") + choice("Model", "Kimi K3 · xhigh") + choice("Where", "dev-brian")
            + f'<div style="padding:24px 16px 0;"><button type="button" style="display:inline-flex; align-items:center; justify-content:center; gap:8px; width:100%; height:48px; border:0; border-radius:12px; background:{t["ink"]}; color:{t["paper"]}; font-size:15px; font-weight:600;">{icon("bolt", 16)}Start worker</button></div>')
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden;">{body}</div>')


# ——— the terminal pane (h8: a tab of kind terminal, the same header) ———
def sidebar_shells(t):
    """The page-1 sidebar with the Shells section open on one live shell."""
    side = sidebar(t, active="")
    closed = (f'<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px 0 8px; border-radius:6px; font-size:12.5px; font-weight:600; color:{t["ink"]};">'
              f'<span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span><span style="color:{t["muted"]};">{icon("terminal", 14)}</span>'
              f'<span style="flex:1;">Shells</span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">dev-brian</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">0</span><span style="color:{t["faint"]};">{icon("plus", 12)}</span></div>')
    assert closed in side, "gen_s2.sidebar's Shells section changed"
    opened = closed.replace(icon("chevron_r", 12), icon("chevron_d", 12), 1).replace('>0</span>', '>1</span>', 1)
    row = (f'<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; background:{t["selected"]}; font-size:12.5px; color:{t["ink"]};">'
           f'{dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">zsh · ~/dev/michiadas</span>'
           f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">12m</span></div>')
    return side.replace(closed, opened + row, 1)


def term_head(t, state=("settled", "live")):
    """session_head without the sheet toggle: a shell has no board."""
    h = session_head(t, "zsh · ~/dev/michiadas", "Shells · dev-brian · 12m", state[0], state[1])
    toggle = ibtn(t, "shapes", 15, "Board · B")
    assert toggle in h, "gen_s2.session_head's sheet toggle changed"
    return h.replace(toggle, '', 1)


def term_body(t, dim=False):
    """dim: the last scrollback stays, in muted/faint ink (h8: the last board dimmed)."""
    p = lambda s: f'<span style="color:{t["faint"] if dim else t["muted"]};">{s}</span>'
    lines = [
        p("brian@dev-brian ~/dev/michiadas %") + " git status -sb",
        p("## claude/stage2-redesign...origin/claude/stage2-redesign [ahead 3]"),
        p(" M tend/ui/src/shell/Shell.tsx"), p(" M tend/ui/src/kit/rows.tsx"), p("?? tend/ui/src/sheet/"),
        p("brian@dev-brian ~/dev/michiadas %") + " bun test ui/",
        p("bun test v1.3.0 (a1b2c3d)"), p(""), p(" 412 pass"), p(" 0 fail"), p(" Ran 412 tests across 61 files. [4.21s]"),
        p("brian@dev-brian ~/dev/michiadas %") + (f' <span style="display:inline-block; width:8px; height:15px; background:{t["ink"]}; vertical-align:-3px;"></span>' if not dim else ''),
    ]
    return (f'<div style="flex:1; min-height:0; overflow:hidden; padding:12px 20px; background:{t["paper"]}; font-family:{MONO}; font-size:12.5px; line-height:1.5; color:{t["muted"] if dim else t["ink"]}; white-space:pre;">'
            + '\n'.join(lines) + '</div>')


def banner(t, text, tone="lost", retry=True, detail=None):
    """The kit Banner (overlays.tsx): paper-deep row, icon · sentence · Retry."""
    return (f'<div style="padding:6px 12px; background:{t["paper_deep"]}; border-bottom:1px solid {t["line"]}; font-size:12.5px; color:{t["ink"]};">'
            f'<div style="display:flex; align-items:center; gap:10px; min-height:24px;"><span style="color:{t["red"] if tone == "lost" else t["amber"]};">{icon("x" if tone == "lost" else "clock", 14)}</span><span style="flex:1;">{text}</span>' + (press(t, "Retry", "quiet", None, "sm") if retry else '') + '</div>'
            + (f'<div style="margin-top:4px; padding-left:24px; font-family:{MONO}; font-size:11px; color:{t["muted"]};">{detail}</div>' if detail else '') + '</div>')


def terminal(t, lost=False):
    tab = pane_tab(t, "zsh · ~/dev/michiadas", "term", True, "live")
    if lost:
        assert dot(t["green"], 6) in tab
        tab = tab.replace(dot(t["green"], 6), dot(t["red"], 6), 1)
    strip = (f'<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">'
             f'{tab}{pane_tab(t, "Shells", "context", False)}{ibtn(t, "plus", 13, "New tab", extra="height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span>'
             f'<div style="display:flex; gap:1px; margin-bottom:3px;">{ibtn(t, "split", 14, "Split right", extra="height:26px; width:26px;")}{ibtn(t, "dots", 14, "More", extra="height:26px; width:26px;")}</div></div>')
    head_row = term_head(t, ("lost", "rest") if lost else ("settled", "live"))
    if lost:
        assert dot(t["faint"], 7, hollow=True) in head_row
        head_row = head_row.replace(dot(t["faint"], 7, hollow=True), dot(t["red"], 7), 1)
    body = head_row + (banner(t, "attach failed · dev-brian") if lost else '') + term_body(t, dim=lost)
    one = f'<section style="display:flex; flex-direction:column; min-width:0; min-height:0; background:{t["surface"]}; box-shadow: inset 0 0 0 1px {t["line_strong"]};">{strip}{body}</section>'
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar_shells(t)}{stage}</div>' + FOOT


# ——— Settings and its Keyboard section (desktop) ———
def plate(t, label, n="", open_=True):
    return (f'<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:{t["muted"]};"><span style="color:{t["faint"]};">{icon("chevron_d" if open_ else "chevron_r", 12)}</span>{label}'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{n}</span></div>')


def page_head(t, title, sub=None, right=""):
    return (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
            f'<div><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">{title}</div>' + (f'<div style="font-size:11.5px; color:{t["muted"]};">{sub}</div>' if sub else '') + f'</div><span style="flex:1;"></span>{right}</div>')


def dswitch(t, on):
    return (f'<span style="position:relative; display:inline-block; width:30px; height:18px; border-radius:9px; background:{t["accent"] if on else t["line_strong"]};">'
            f'<span style="position:absolute; top:2px; left:{14 if on else 2}px; width:14px; height:14px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>')


def fact_row(t, label, value="", verb="", height=34):
    return (f'<div style="display:flex; align-items:center; gap:12px; height:{height}px; padding:0 10px; border-bottom:1px solid {t["line"]}; font-size:12.5px; color:{t["ink"]};"><span style="flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{label}</span>'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["muted"]};">{value}</span>{verb}</div>')


def qr(t, size=72):
    cells = ''.join(f'<rect x="{x * 6}" y="{y * 6}" width="6" height="6"/>' for y in range(12) for x in range(12) if ((x * 7 + y * 13 + x * y) % 5 < 2) or (x < 3 and y < 3) or (x > 8 and y < 3) or (x < 3 and y > 8))
    return f'<svg width="{size}" height="{size}" viewBox="0 0 72 72" fill="{t["ink"]}" style="display:block; flex:none; border-radius:4px; background:#fff; padding:2px; box-sizing:border-box;">{cells}</svg>'


def settings_body(t):
    return (plate(t, "Appearance")
            + f'<div style="display:flex; gap:4px; padding:4px 10px;">{press(t, "Light", "quiet")}{press(t, "Dark", "ghost")}{press(t, "System", "ghost")}</div>'
            + plate(t, "Contexts directory")
            + f'<div style="padding:4px 10px;"><div style="display:flex; align-items:center; width:520px; height:28px; padding:0 10px; border-radius:6px; border:1px solid {t["line_strong"]}; background:{t["card"]}; font-family:{MONO}; font-size:11.5px; color:{t["ink"]};">/Users/brian/.config/tend/contexts</div></div>'
            + plate(t, "Phone")
            + fact_row(t, "Gateway", "tend.local:7420", dswitch(t, True))
            + f'<div style="display:flex; align-items:center; gap:12px; padding:8px 10px; border-bottom:1px solid {t["line"]};"><span style="flex:1; font-size:12.5px; color:{t["ink"]};">Pairing code</span><span style="font-family:{MONO}; font-size:15px; letter-spacing:.12em; color:{t["ink"]};">4F2K-9QW1</span>{press(t, "New code", "quiet", None, "sm")}{qr(t)}</div>'
            + fact_row(t, f'<span style="display:inline-flex; align-items:center; gap:8px;">Brian’s iPhone {chip(t, "connected", "green", False)}</span>', "paired 3d", press(t, "Revoke", "ghost", None, "sm"))
            + fact_row(t, f'<span style="color:{t["muted"]};">Brian’s iPad</span>', "paired 12d", press(t, "Revoke", "ghost", None, "sm"))
            + plate(t, "Machines", 2)
            + fact_row(t, "workers", "dev-brian") + fact_row(t, "prs", "dev-brian") + fact_row(t, "planner", "dev-brian", press(t, "Release", "quiet", None, "sm"))
            + fact_row(t, "shells", "dev-brian") + fact_row(t, "toolwrights", "local"))


KEYS = {
    "Shell": [("⌘K", "Jump to…"), ("⌘B", "Sidebar"), ("⌘\\", "Split right"), ("⌘⇧\\", "Split down"), ("⌘W", "Close tab"), ("⌘1…9", "Focus pane"),
              ("⌘⇧]", "Next tab"), ("⌘⇧[", "Previous tab"), ("⌘↵", "Open beside"), ("⌘E", "Archive")],
    "Session": [("R", "Rename"), ("B", "Board"), ("⌘⇧B", "Board, from anywhere"), ("↑ ↓", "Move between option cards"), ("↵", "Answer the card"),
                ("A B C", "Jump to a card"), ("Esc", "Abort the run · close a menu")],
    "Sheet": [("V", "Select"), ("H", "Hand"), ("S", "Smart draw"), ("R", "Rectangle"), ("D", "Diamond"), ("O", "Ellipse"), ("A", "Arrow"), ("L", "Line"),
              ("P", "Pencil"), ("T", "Text"), ("E", "Eraser"), ("C", "Colour"), ("Esc", "Clear the selection"), ("⌘A", "Select all"), ("⌫", "Delete"),
              ("⌘D", "Duplicate"), ("⌘Z · ⌘⇧Z", "Undo · redo"), ("Space + drag", "Pan"), ("⌘ + wheel", "Zoom")],
    "Composer": [("↵", "Send"), ("⇧↵", "New line"), ("⌘↵", "Follow-up"), ("Tab", "Queue while a run is live"), ("⌥↑ ⌥↓", "Thinking level"),
                 ("⌘S", "Stash"), ("Esc", "Abort"), ("/", "Commands")],
}


def keyboard_body(t):
    row = lambda k, w: (f'<div style="display:flex; align-items:center; gap:12px; height:28px; padding:0 10px; font-size:12.5px; color:{t["ink"]};">'
                        f'<span style="display:inline-flex; gap:4px; width:150px; flex:none;">' + ''.join(kbd(t, part) for part in k.split(" · ")) + f'</span><span style="color:{t["muted"]};">{w}</span></div>')
    out = ''
    for group, keys in KEYS.items():
        out += plate(t, group, len(keys))
        out += f'<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); column-gap:24px; padding:0 0 4px;">' + ''.join(row(k, w) for k, w in keys) + '</div>'
    return out


def settings(t, keyboard=False):
    body = page_head(t, "Settings") + f'<div style="padding:4px 8px;">{keyboard_body(t) if keyboard else settings_body(t) + plate(t, "Keyboard shortcuts", 44, open_=False)}</div>'
    one = pane(t, [("Settings", "settings", True), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


# ——— the desktop Archive, with rows (the reference the built page is reviewed against) ———
def archive(t):
    row = lambda title, kind="leaf", hover=False: (f'<div style="display:flex; align-items:center; gap:12px; height:38px; padding:0 8px 0 12px; border-radius:6px; border-bottom:1px solid {t["line"]}; background:{t["hover"] if hover else "transparent"};">'
                                                  f'<span style="color:{t["muted"]};">{icon(kind, 13)}</span><span style="flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:13px; font-weight:500; color:{t["ink"]};">{title}</span>' + (press(t, "Restore", "quiet", None, "sm") if hover else '') + '</div>')
    search = f'<div style="display:flex; align-items:center; gap:6px; width:180px; height:28px; padding:0 8px; border-radius:6px; border:1px solid {t["line"]}; color:{t["faint"]}; font-size:12px;">{icon("search", 13)} Search</div>'
    body = (page_head(t, "Archive", "41 archived", search) + f'<div style="padding:4px 8px;">'
            + plate(t, "Workers", 12) + row("Fix PR #3129: registry migrations", hover=True) + row("Simplify Deep-Linked Comment Selection") + row("Investigate stale worker cards") + row("Draft the ADR-053 summary")
            + plate(t, "Pull requests", 26) + row("fix lane · #3129") + row("review lane · #3202") + row("fix lane · #3075")
            + plate(t, "Toolwrights", 3) + row("Add the shot script") + row("Board text-fit spike")
            + plate(t, "Boards · Extract Sprint Grooming", 1) + row("diagram-proof", "shapes") + '</div>')
    one = pane(t, [("Archive", "archive", True), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


# ——— the desk on Stage 2 (h5 DESK; structure = S1Desk on the audit canvas) ———
def desk(t):
    step = lambda label, facts, mark="hollow", extra="": (
        f'<div style="display:flex; align-items:baseline; gap:12px; padding:7px 0; border-bottom:1px solid {t["line"]};">'
        f'{dot(t["green"] if mark == "done" else (t["amber"] if mark == "half" else t["faint"]), 9, hollow=(mark == "hollow"), style="position:relative; top:1px;")}'
        f'<span style="width:64px; font-size:13px; font-weight:600; color:{t["ink"]};">{label}</span>'
        f'<span style="flex:1; font-size:12.5px; color:{t["muted"]}; line-height:1.4;">{facts}</span>{extra}</div>')
    crumb = (f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]};"><span style="font-weight:600; color:{t["ink"]};">Pull requests</span>'
             f'<span style="color:{t["faint"]};">›</span><span style="font-family:{MONO};">#3075</span></div>')
    right = (f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["amber"], 7)} needs you</span>'
             f'{press(t, "GitHub", "quiet", "external", "sm")}{press(t, "Watch", "quiet", None, "sm")}{ibtn(t, "split", 15, "Split right")}{ibtn(t, "dots", 15, "More")}')
    header = f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">{crumb}<span style="flex:1;"></span>{right}</div>'
    body = (f'<div style="flex:1; min-height:0; overflow:hidden; display:flex; flex-direction:column;"><div style="width:800px; max-width:100%; padding:26px 20px 0;">'
            f'<div style="display:flex; align-items:center; gap:8px;">{chip(t, "yours", "neutral", False)}{chip(t, "changes requested", "amber", False)}{chip(t, "conflict", "red", False)}{chip(t, "1 stacked", "neutral", False)}</div>'
            f'<h1 style="margin:10px 0 4px; font-size:21px; font-weight:600; line-height:1.3; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:15px; font-weight:400; color:{t["faint"]}; margin-right:8px;">#3075</span>feat(db): establish workspace document registry foundation</h1>'
            f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]};"><span style="display:inline-grid; place-items:center; width:20px; height:20px; border-radius:50%; background:{t["paper_deep"]}; font-family:{MONO}; font-size:9px; color:{t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation-workspace-document-registry → main</div>'
            f'<div style="margin-top:22px;">'
            + step("CI", ci_mark(t, False) + ' <span style="color:' + t['amber'] + ';">ADR Approval Gate</span> · 11 checks green')
            + step("Review", '<span style="color:' + t['amber'] + ';">changes requested</span> · @alanpog · 22 threads', "half")
            + step("Rebase", '<span style="color:' + t['amber'] + ';">conflict with main</span> · 3 files')
            + step("Land", 'auto merge', extra=dswitch(t, False))
            + '</div></div>'
            f'<div style="margin-top:auto; width:800px; max-width:100%; padding:8px 20px 6px;"><div style="border-radius:10px; border:1px solid {t["line_strong"]}; background:{t["card"]}; box-shadow:{t["shadow"]};">'
            f'<div style="padding:10px 12px 2px; font-size:13.5px; color:{t["faint"]};">Message…</div>'
            f'<div style="display:flex; align-items:center; gap:2px; padding:4px 6px 6px;">{ibtn(t, "paperclip", 14)}{press(t, "Kimi K3", "ghost", None, "sm")}{press(t, "xhigh", "ghost", None, "sm")}<span style="flex:1;"></span>{press(t, "Fix", "primary", "bolt", "sm")}</div></div>'
            f'<div style="display:flex; align-items:center; gap:10px; padding:5px 6px 0; font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">{dot(t["amber"], 6)} needs you<span>28h</span></div></div></div>')
    one = pane(t, [("#3075", "desk", True, "needs"), ("Pull requests", "prs", False)], header + body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="pr3075")}{stage}</div>' + FOOT


# ——— frame words (ledger 32): each machine state as the sidebar row and the banner, three wordings ———
FRAMES = [
    # (wire kind, busy?, A today, B, C, detail for the banner, retry rule)
    ("provisioning", True, "provisioning", "setting up", "first start", "cloning the contexts home", "none — it finishes on its own"),
    ("reconnecting", True, "reconnecting", "reconnecting", "reaching dev-brian", "ssh: retry 3 of 5", "none — it retries on its own"),
    ("context-unavailable", False, "unreachable", "offline", "can’t reach dev-brian", "ssh: connection timed out", "Retry (host.retry)"),
    ("duplicate-id", False, "duplicate", "declared twice", "two folders, one name", "workers · ~/contexts/workers, ~/old/workers", "Retry after you move one"),
    ("loop-failing", False, "failing", "poll failing", "stale · 4m", "gh: timeout after 20s", "Retry (host.retry)"),
    ("reload-failing", False, "build failed", "won’t build", "code error", "view.tsx:41 — no matching export", "Reload (host.reload) when a version is pending, else Retry"),
]


def frame_words(t):
    Wt = 1240
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    side_snip = lambda word, busy: (f'<div style="width:244px; padding:6px 8px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px;">'
                                    f'<div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span><span style="color:{t["muted"]};">{icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">dev-brian</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">6</span><span style="color:{t["faint"]};">{icon("plus", 12)}</span></div>'
                                    f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:{t["muted"]};">{dot(t["muted"], 6, hollow=True) if busy else dot(t["red"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{word}</span>' + ('' if busy else press(t, "Retry", "ghost", None, "sm")) + '</div>'
                                    f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:{t["ink"]}; opacity:{".5" if not busy else "1"};">{dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming Action Items</span><span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">2h</span></div></div>')
    ban = lambda word, busy, detail: f'<div style="width:560px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["surface"]};">{banner(t, f"{word} · {detail}", "warn" if busy else "lost", retry=not busy)}</div>'
    word_cell = lambda w, on=False: (f'<div style="display:flex; align-items:center; gap:6px; height:28px; padding:0 8px; border-radius:6px; font-size:12.5px; color:{t["ink"]}; {"background:" + t["selected"] + ";" if on else ""}">{w}</div>')
    rows = ''
    for kind, busy, a, b, c, detail, retry in FRAMES:
        rows += (f'<div style="display:grid; grid-template-columns:150px 244px 560px 1fr; gap:16px; align-items:start; padding:12px 0; border-top:1px solid {t["line"]};">'
                 f'<div><div style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{kind}</div><div style="margin-top:6px; font-size:11.5px; color:{t["muted"]};">Retry: {retry}</div></div>'
                 f'{side_snip(a, busy)}{ban(a, busy, detail)}'
                 f'<div style="display:flex; flex-direction:column; gap:2px;">' + word_cell(f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]}; width:14px;">A</span>{a}', True) + word_cell(f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]}; width:14px;">B</span>{b}') + word_cell(f'<span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]}; width:14px;">C</span>{c}') + '</div></div>')
    head_row = (f'<div style="display:grid; grid-template-columns:150px 244px 560px 1fr; gap:16px; padding-bottom:8px;">{eyebrow("wire kind · Retry rule")}{eyebrow("sidebar — the frame row under the section")}{eyebrow("page banner (kit Banner)")}{eyebrow("the word — A today · B · C")}</div>')
    legend = (f'<div style="display:flex; gap:18px; align-items:center; font-size:12px; color:{t["muted"]};"><span style="display:inline-flex; align-items:center; gap:6px;">{dot(t["muted"], 7, hollow=True)} busy (pulses) — no Retry</span><span style="display:inline-flex; align-items:center; gap:6px;">{dot(t["red"], 7)} lost — Retry</span>'
              f'<span style="display:inline-flex; align-items:center; gap:6px;">{chip(t, "outdated", "amber", False)} pending version on the section header — Retry reads Reload</span><span style="display:inline-flex; align-items:center; gap:6px;">rows under a lost frame: muted (h8)</span></div>')
    body = f'<div style="display:flex; flex-direction:column; gap:12px; padding:28px; width:{Wt}px;">{eyebrow("Frame words — the machine state of a context (ledger 32)")}{legend}{head_row}{rows}</div>'
    return head(t) + body + FOOT


# ——— the mark (ledger 173): the leaf (src-tauri/icons/icon-source.svg = lib's leaf path) with the wordmark ———
INSET = 38  # window-chrome.ts TRAFFIC_LIGHT_INSET; the lights are 14px at a 23px pitch from x 14


def lights(t):
    return ''.join(f'<span style="position:absolute; top:12px; left:{x}px; width:14px; height:14px; border-radius:50%; border:1px solid {t["line_strong"]};"></span>' for x in (14, 37, 60))


def wordmark(t, size=22):
    return f'<span style="font-family:{HAND}; font-size:{size}px; font-weight:600; line-height:1; color:{t["ink"]};">Tend</span>'


def leaf_as_t(t, size=22):
    """B: the leaf stands where the T stands — the stem is the T's stroke."""
    return (f'<span style="display:inline-flex; align-items:flex-end; gap:0; color:{t["ink"]};">{icon("leaf", round(size * 1.05), 1.9, "margin-bottom:-2px; margin-right:-3px;")}'
            f'<span style="font-family:{HAND}; font-size:{size}px; font-weight:600; line-height:1;">end</span></span>')


def mark_sidebar(t, option):
    marks = {"A": f'<span style="color:{t["ink"]};">{icon("leaf", 18, 1.75)}</span>{wordmark(t)}', "B": leaf_as_t(t), "C": wordmark(t), "D": wordmark(t)}
    return (f'<div style="width:244px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">'
            f'<div style="position:relative; height:{INSET}px;">{lights(t)}</div>'
            f'<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;">{marks[option]}<span style="flex:1;"></span>{ibtn(t, "panel_left", 15, "Collapse")}</div>'
            f'<div style="margin:0 8px 8px; display:flex; align-items:center; gap:8px; height:30px; padding:0 10px; border-radius:7px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:12.5px;">{icon("search", 14)}<span style="flex:1;">Jump to…</span>{kbd(t, "⌘K")}</div></div>')


def mark_rail(t, option):
    marks = {"A": f'<span style="display:inline-flex; align-items:center; gap:2px; color:{t["ink"]};">{icon("leaf", 16, 1.75)}<span style="font-family:{HAND}; font-size:19px; font-weight:600; line-height:1;">T</span></span>',
             "B": f'<span style="color:{t["ink"]};">{icon("leaf", 22, 1.9)}</span>', "C": f'<span style="color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span>',
             "D": f'<span style="font-family:{HAND}; font-size:19px; font-weight:600; line-height:1; color:{t["ink"]};">T</span>'}
    return (f'<div style="display:flex; width:132px; height:{INSET + 96}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};">'
            f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:{INSET + 4}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">'
            f'<span style="display:inline-grid; place-items:center; height:28px;">{marks[option]}</span>{ibtn(t, "search", 18, extra="width:40px; height:40px;")}</div>'
            f'<div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:{INSET}px;">{lights(t)}</div>'
            f'<div style="position:absolute; left:0; right:0; top:{INSET}px; height:40px; border-bottom:1px solid {t["line"]};"></div></div></div>')


def mark_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    rows = [("A", "leaf + wordmark", "the app icon's leaf (18px, ink, 1.75 stroke) before the Caveat wordmark; rail = leaf + T"),
            ("B", "the T is the leaf", "the leaf stands in the T's place, its stem the T's stroke; rail = the leaf alone (it is the T)"),
            ("C", "leaf in the rail, wordmark in the sidebar", "the sidebar keeps the drawn wordmark; the rail's T becomes the leaf"),
            ("D", "wordmark alone", "page 1 as drawn: Caveat 'Tend' 22px in the sidebar, T 19px in the rail; the leaf lives only in the app icon and the loader")]
    body = ''.join(f'<div style="display:grid; grid-template-columns:200px 244px 132px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid {t["line"]};">'
                   f'<div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{k}</span>{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>'
                   f'{mark_sidebar(t, k)}{mark_rail(t, k)}<div style="display:flex; align-items:center; gap:14px; height:44px;"><span style="display:inline-grid; place-items:center; width:44px; height:44px; border-radius:10px; background:{t["paper"]}; border:1px solid {t["line"]}; color:{t["ink"]};">{icon("leaf", 26, 1.7)}</span><span style="font-size:11.5px; color:{t["faint"]};">the app icon (icon-source.svg)</span></div></div>'
                   for k, title, note in rows)
    head_row = f'<div style="display:grid; grid-template-columns:200px 244px 132px 1fr; gap:24px; padding-bottom:8px;">{eyebrow("option")}{eyebrow("sidebar 244 — under the 38px traffic-light inset")}{eyebrow("rail 56 — the lights overflow it")}{eyebrow("")}</div>'
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("The mark — the leaf and the wordmark (ledger 173), ink only")}{head_row}{body}</div>' + FOOT


# ——— the mark as Home (ledger 176): what clicking the mark does — drawn with G14's lean (A: leaf + wordmark) ———
def mark_home_sidebar(t, variant):
    """The 244px sidebar top: inset · brand row · Jump to · the nav rows the variant keeps."""
    chip5 = chip(t, "5", "accent")
    active = variant == "A"  # A: the brand row IS the Inbox row — it wears the row's wash while the Inbox is open
    brand = (f'<div style="display:flex; align-items:center; gap:8px; height:44px; margin:0 8px; padding:0 4px 0 10px; border-radius:6px; background:{t["selected"] if active else "transparent"};">'
             f'<span style="color:{t["ink"]};">{icon("leaf", 18, 1.75)}</span>{wordmark(t)}<span style="flex:1;"></span>' + (chip5 if variant in ("A", "B") else '') + f'{ibtn(t, "panel_left", 15, "Collapse")}</div>')
    if variant == "C":  # the mark opens the Inbox but stays a wordmark: unread = a dot on the leaf
        brand = brand.replace(icon("leaf", 18, 1.75), f'<span style="position:relative; display:inline-flex;">{icon("leaf", 18, 1.75)}<span style="position:absolute; top:-2px; right:-3px; width:7px; height:7px; border-radius:50%; background:{t["accent"]}; box-shadow:0 0 0 2px {t["paper_deep"]};"></span></span>', 1)
    nav_row = lambda ic, label, extra="": f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon(ic, 14)}</span><span style="flex:1;">{label}</span>{extra}</div>'
    rows = {"A": nav_row("map", "Home"), "B": '', "C": nav_row("map", "Home"), "D": nav_row("inbox", "Inbox", chip5) + nav_row("map", "Home")}[variant]
    search = f'<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:12.5px;">{icon("search", 14)}<span style="flex:1;">Jump to…</span>{kbd(t, "⌘K")}</div>'
    section = f'<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span><span style="color:{t["muted"]};">{icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">dev-brian</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">6</span><span style="color:{t["faint"]};">{icon("plus", 12)}</span></div>'
    return (f'<div style="width:244px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">'
            f'<div style="position:relative; height:{INSET}px;">{lights(t)}</div>{brand}<div style="padding:0 8px 8px;">{search}{rows}{section}</div></div>')


def mark_home_rail(t, variant):
    mark = f'<span style="display:inline-flex; align-items:center; gap:2px; color:{t["ink"]};">{icon("leaf", 16, 1.75)}<span style="font-family:{HAND}; font-size:19px; font-weight:600; line-height:1;">T</span></span>'
    unread = f'<span style="position:absolute; top:4px; right:6px; width:7px; height:7px; border-radius:50%; background:{t["accent"]};"></span>' if variant != "D" else ''
    active = f'background:{t["selected"]};' if variant == "A" else ''
    cell = lambda ic, dot_=False, on=False: f'<span style="position:relative; display:inline-flex;">{ibtn(t, ic, 18, active=on, extra="width:40px; height:40px;")}' + (f'<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:{t["accent"]};"></span>' if dot_ else '') + '</span>'
    rows = {"A": cell("map"), "B": '', "C": cell("map"), "D": cell("inbox", dot_=True) + cell("map")}[variant]
    return (f'<div style="display:flex; width:132px; height:{INSET + 176}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};">'
            f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:{INSET + 4}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">'
            f'<span style="position:relative; display:inline-grid; place-items:center; width:40px; height:32px; border-radius:6px; {active}">{mark}{unread}</span>{ibtn(t, "search", 18, extra="width:40px; height:40px;")}<span style="width:24px; height:1px; margin:4px 0; background:{t["line"]};"></span>{rows}</div>'
            f'<div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:{INSET}px;">{lights(t)}</div>'
            f'<div style="position:absolute; left:0; right:0; top:{INSET}px; height:40px; border-bottom:1px solid {t["line"]};"></div></div></div>')


def mark_home_phone(t, variant):
    chip5 = chip(t, "5", "accent")
    mark = f'<span style="display:inline-flex; align-items:center; gap:6px; padding-left:16px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}{wordmark(t)}' + (chip5 if variant != "D" else '') + '</span>'
    bar = (f'<div style="padding-top:54px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;">{mark}<span style="flex:1;"></span>{tbtn(t, "archive")}{tbtn(t, "settings")}</div></div>')
    search = f'<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:15px;">{icon("search", 16)}<span style="flex:1;">Jump to…</span></div>'
    inbox = (f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>{chip5}<span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>' if variant == "D" else '')
    return (f'<div style="width:390px; background:{t["paper"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">{bar}{search}{inbox}'
            + psection(t, "Workers", 6, "dev-brian", "users") + '</div>')


def mark_home_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    rows = [("A", "the mark IS the Inbox entry", "the brand row behaves as the Inbox row: unread chip at its end, the row's wash while the Inbox is open; the Inbox row goes, Home stays; rail = unread dot on the mark; phone = chip beside the wordmark, no Inbox row"),
            ("B", "the mark = Home, and Home = the Inbox", "one entry: the mark opens the Inbox page; the Home row goes too — the saved layout lives in ⌘K only ('Home layout'); rail = mark + search, nothing else above the contexts"),
            ("C", "the mark opens the Inbox, Home stays", "the mark stays a wordmark (no row wash); unread = a 7px accent dot on the leaf; no Inbox row; the Home row keeps the saved layout"),
            ("D", "as today — the mark is inert", "Inbox row (chip) and Home row under Jump to; rail = Inbox icon with the dot + Home; phone = the Inbox row")]
    body = ''.join(f'<div style="display:grid; grid-template-columns:200px 244px 132px 390px; gap:24px; align-items:start; padding:14px 0; border-top:1px solid {t["line"]};">'
                   f'<div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{k}</span>{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>'
                   f'{mark_home_sidebar(t, k)}{mark_home_rail(t, k)}{mark_home_phone(t, k)}</div>' for k, title, note in rows)
    head_row = f'<div style="display:grid; grid-template-columns:200px 244px 132px 390px; gap:24px; padding-bottom:8px;">{eyebrow("variant (drawn with G14 A: leaf + wordmark)")}{eyebrow("sidebar 244")}{eyebrow("rail 56")}{eyebrow("phone top bar + the list under it")}</div>'
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("The mark as Home — what clicking Tend does (ledger 176)")}{head_row}{body}</div>' + FOOT


# ——— G18 the rail and the traffic lights (Brian's ruling on g-q14: the rail = the leaf alone; the lights must not overflow it) ———
OPEN_ICON_X = 42  # the open sidebar's icon column centre: 8 (aside) + 8 (row) + 12 (chevron) + 7 (gap) + 7


def rail_cells(t, w, leaf_top, guide=True, extra_top=0):
    """A rail column w px wide: the leaf, search, Inbox (dot), Home, two contexts; a dashed guide at the open sidebar's icon column."""
    cell = lambda ic, dot_=False, active=False: f'<span style="position:relative; display:inline-flex;">{ibtn(t, ic, 18, active=active, extra="width:40px; height:40px;")}' + (f'<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:{t["accent"]};"></span>' if dot_ else '') + '</span>'
    g = f'<span style="position:absolute; top:0; bottom:0; left:{OPEN_ICON_X}px; border-left:1px dashed {t["accent"]}; opacity:.6;"></span>' if guide else ''
    return (f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:{w}px; flex:none; padding-top:{leaf_top}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">{g}'
            f'<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span>{cell("search")}<span style="width:24px; height:1px; margin:4px 0; background:{t["line"]};"></span>{cell("inbox", dot_=True)}{cell("map")}{cell("users", active=True)}{cell("git")}</div>')


def rail_lights_row(t, option):
    """Rail top + the first pane's tab strip beside it, at real size; 420×230."""
    tab = pane_tab(t, "Extract Sprint Grooming…", "session", True, "live")
    strip = lambda left, top=0: (f'<div style="position:absolute; left:{left}px; right:0; top:{top}px; display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">{tab}{ibtn(t, "plus", 13, extra="height:26px; width:26px; margin-bottom:3px;")}</div>'
                                 f'<div style="position:absolute; left:{left}px; right:0; top:{top + 40}px; height:50px; border-bottom:1px solid {t["line"]}; background:{t["surface"]};"></div>')
    if option == "A":   # the rail widens to 84 = the lights (74) + 10px air; cells centred → the icon column lands on 42
        body = rail_cells(t, 84, INSET + 4) + f'<div style="position:relative; flex:1;">{strip(0)}</div>' + f'<div style="position:absolute; left:0; top:0; width:84px; height:{INSET}px;">{lights(t)}</div>'
    elif option == "B":  # a 38px lights strip across rail + stage; everything starts under it
        body = (f'<div style="position:absolute; left:0; right:0; top:0; height:{INSET}px; background:{t["paper_deep"]}; border-bottom:1px solid {t["line"]};">{lights(t)}</div>'
                + f'<div style="display:flex; flex:1; padding-top:{INSET}px;">{rail_cells(t, 56, 4)}<div style="position:relative; flex:1;">{strip(0)}</div></div>')
    elif option == "C":  # as built: rail 56, the leaf under the lights, the lights overlap the strip's start (28px gutter)
        body = rail_cells(t, 56, INSET + 4) + f'<div style="position:relative; flex:1;">{strip(28)}</div>' + f'<div style="position:absolute; left:0; top:0; width:132px; height:{INSET}px;">{lights(t)}</div>'
    else:               # D: a wider top cell holds lights + leaf side by side; the rail is 56 below it
        body = (rail_cells(t, 56, INSET + 4).replace(f'<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span>', '<span style="height:0;"></span>', 1)
                + f'<div style="position:relative; flex:1;">{strip(56)}</div>'
                + f'<div style="position:absolute; left:0; top:0; width:112px; height:{INSET}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]}; border-bottom:1px solid {t["line"]};">{lights(t)}<span style="position:absolute; left:82px; top:9px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span></div>')
    return f'<div style="position:relative; display:flex; width:420px; height:230px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};">{body}</div>'


def rail_lights_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    rows = [("A", "the rail widens to 84 while collapsed", "84 = the lights' 74 + 10px air; 40px cells centred → the icon column stays at x 42, the open sidebar's column (ledger 175: icons never move on collapse) ✓; the stage loses 28px in the rail state", True),
            ("B", "a 38px lights strip across rail + stage", "the lights own a band over the whole window; tab strips and the leaf start under it; rail 56 → the icon column moves 42 → 28 on collapse ✗; 38px of every pane's height goes to the band", False),
            ("C", "as built — 56px rail, 28px strip gutter", "the leaf under the lights, the lights overlap the first strip's start (the rejected baseline); icon column 28 ✗", False),
            ("D", "a wider top cell only", "a 112px cell holds lights + leaf side by side; the rail is 56 below it and the first strip starts at 112; icon column 28 ✗; the cell's step looks like a second toolbar", False)]
    open_ref = (f'<div style="position:relative; width:244px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;"><span style="position:absolute; top:0; bottom:0; left:{OPEN_ICON_X}px; border-left:1px dashed {t["accent"]}; opacity:.6;"></span>'
                f'<div style="position:relative; height:{INSET}px;">{lights(t)}</div><div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:{t["ink"]};">{icon("leaf", 18, 1.75)}</span>{wordmark(t)}<span style="flex:1;"></span>{ibtn(t, "panel_left", 15)}</div>'
                f'<div style="padding:0 8px 8px;"><div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span><span style="color:{t["muted"]};">{icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">6</span></div>'
                f'<div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span><span style="color:{t["muted"]};">{icon("git", 14)}</span><span style="flex:1;">Pull requests</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">12</span></div></div></div>')
    body = ''.join(f'<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid {t["line"]};">'
                   f'<div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{k}</span>{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>'
                   f'{rail_lights_row(t, k)}<div style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["green"] if ok else t["red"]};">{icon("check" if ok else "x", 12, 2.2)} icon column {"stays at 42" if ok else "moves to 28"}</div></div>' for k, title, note, ok in rows)
    head_row = f'<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding-bottom:8px;">{eyebrow("option")}{eyebrow("rail top + the first pane’s tab strip, real size (dashed = the open sidebar’s icon column, x 42)")}{eyebrow("ledger 175")}</div>'
    ref = f'<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding:14px 0;"><div style="font-size:12px; color:{t["muted"]};">the open sidebar, for the column</div>{open_ref}</div>'
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("The rail and the traffic lights (g-q14 ruled: leaf alone in the rail; ledger 175)")}{head_row}{ref}{body}</div>' + FOOT


# ——— G19 Home = Jump to (Brian: too many ways to reach 'Jump to…'; unify Home, the mark and the palette) ———
def home_sidebar(t, variant):
    chip5 = chip(t, "5", "accent")
    brand = f'<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:{t["ink"]};">{icon("leaf", 18, 1.75)}</span>{wordmark(t)}<span style="flex:1;"></span>{ibtn(t, "panel_left", 15, "Collapse")}</div>'
    search = f'<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:12.5px;">{icon("search", 14)}<span style="flex:1;">Jump to…</span>{kbd(t, "⌘K")}</div>'
    nav_row = lambda ic, label, extra="": f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon(ic, 14)}</span><span style="flex:1;">{label}</span>{extra}</div>'
    inbox = nav_row("inbox", "Inbox", chip5)
    rows = {"A": inbox, "B": inbox, "C": inbox, "D": search + inbox + nav_row("map", "Home")}[variant]
    section = f'<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:{t["ink"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span><span style="color:{t["muted"]};">{icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">dev-brian</span><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">6</span><span style="color:{t["faint"]};">{icon("plus", 12)}</span></div>'
    return f'<div style="width:244px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:{INSET}px;">{lights(t)}</div>{brand}<div style="padding:0 8px 8px;">{rows}{section}</div></div>'


def home_rail(t, variant):
    cell = lambda ic, dot_=False: f'<span style="position:relative; display:inline-flex;">{ibtn(t, ic, 18, extra="width:40px; height:40px;")}' + (f'<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:{t["accent"]};"></span>' if dot_ else '') + '</span>'
    rows = {"A": cell("inbox", True), "B": cell("inbox", True), "C": cell("inbox", True), "D": cell("search") + cell("inbox", True) + cell("map")}[variant]
    return (f'<div style="display:flex; width:132px; height:{INSET + 180}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};">'
            f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:{INSET + 4}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">'
            f'<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span>{rows}<span style="width:24px; height:1px; margin:4px 0; background:{t["line"]};"></span>{cell("users")}{cell("git")}</div>'
            f'<div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:{INSET}px;">{lights(t)}</div><div style="position:absolute; left:0; right:0; top:{INSET}px; height:40px; border-bottom:1px solid {t["line"]};"></div></div></div>')


def home_phone(t, variant):
    chip5 = chip(t, "5", "accent")
    bar = (f'<div style="padding-top:54px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;"><span style="display:inline-flex; align-items:center; gap:6px; padding-left:16px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}{wordmark(t)}</span><span style="flex:1;"></span>'
           + (tbtn(t, "search") if variant in ("B",) else '') + f'{tbtn(t, "archive")}{tbtn(t, "settings")}</div></div>')
    search = f'<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid {t["line"]}; background:{t["surface"]}; color:{t["faint"]}; font-size:15px;">{icon("search", 16)}<span style="flex:1;">Jump to…</span></div>' if variant == "D" else ''
    inbox = f'<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>{chip5}<span style="color:{t["faint"]};">{icon("chevron_r", 14)}</span></div>'
    return f'<div style="width:390px; background:{t["paper"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">{bar}{search}{inbox}{psection(t, "Workers", 6, "dev-brian", "users")}</div>'


def home_result(t, variant):
    """What the mark's click shows, as a 300px pane sketch."""
    tabrow = lambda label, ic: f'<div style="display:flex; align-items:flex-end; gap:2px; height:32px; padding:6px 6px 0; background:{t["paper"]}; border-bottom:1px solid {t["line"]};"><div style="display:flex; align-items:center; gap:6px; height:26px; padding:0 8px; border-radius:6px 6px 0 0; border:1px solid {t["line"]}; border-bottom-color:{t["surface"]}; background:{t["surface"]}; font-size:11.5px; font-weight:500; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon(ic, 12)}</span>{label}</div></div>'
    prow_ = lambda ic, l, s="": f'<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 8px; font-size:11.5px; color:{t["ink"]};"><span style="color:{t["muted"]};">{icon(ic, 12)}</span><span>{l}</span><span style="color:{t["faint"]}; font-size:10.5px;">{s}</span></div>'
    eyebrow = lambda s: f'<div style="padding:6px 8px 2px; font-size:9.5px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["faint"]};">{s}</div>'
    field = f'<div style="display:flex; align-items:center; gap:8px; height:34px; margin:8px; padding:0 10px; border-radius:8px; border:1px solid {t["line_strong"]}; background:{t["surface"]}; font-size:12.5px; color:{t["faint"]};">{icon("search", 13)} Jump to…</div>'
    if variant == "A":
        inner = tabrow("Jump to", "search") + field + eyebrow("Actions") + prow_("plus", "New worker…", "Workers") + eyebrow("Sessions") + prow_("leaf", "Assess Deadline…", "needs you") + eyebrow("Pull requests") + prow_("git", "#3075 workspace…", "yours")
    elif variant == "B":
        inner = (f'<div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; height:100%; padding:4px; background:{t["paper"]};">'
                 + ''.join(f'<div style="display:flex; flex-direction:column; border:1px solid {t["line"]}; border-radius:6px; background:{t["surface"]}; overflow:hidden;">{tabrow(l, ic)}<div style="padding:6px 8px; font-size:11.5px; font-weight:600; color:{t["ink"]};">{l}</div></div>' for l, ic in [("Workers", "users"), ("Pull requests", "git")]) + '</div>')
    elif variant == "C":
        inner = (tabrow("Home", "leaf") + field + f'<div style="display:grid; grid-template-columns:1fr 1fr; padding:0 4px;"><div>{eyebrow("Actions")}{prow_("plus", "New worker…")}{prow_("terminal", "Open shell…")}</div><div>{eyebrow("Sessions")}{prow_("leaf", "Assess Deadline…")}{prow_("leaf", "Extract Sprint…")}</div>'
                 f'<div>{eyebrow("Pull requests")}{prow_("git", "#3075 workspace…")}</div><div>{eyebrow("Contexts")}{prow_("users", "Workers", "6")}</div></div>')
    else:
        inner = f'<div style="display:grid; place-items:center; height:100%; font-size:11.5px; color:{t["faint"]};">nothing — the mark is inert</div>'
    return f'<div style="width:300px; height:{INSET + 180}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["surface"]};">{inner}</div>'


def home_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    rows = [("A", "the mark = Jump to, as a page", "click the mark → the palette opens as a PAGE tab in the focused pane (input + sections); ⌘K opens the same thing as the overlay; the sidebar's Jump to row and the Home row go; the saved layout = ⌘K 'Home layout'"),
            ("B", "the mark = Home (the saved layout); the palette is ⌘K only", "no search row in the sidebar or the rail; the Home row goes (the mark is Home); the phone keeps a search press in the bar (no ⌘K there)"),
            ("C", "Home = the palette's sections as a page", "one 'Jump to' surface: a Home page with the input at the top and Actions · Sessions · Pull requests · Plans · Contexts laid out in columns; reached by the mark (and ⌘K as the overlay); the Home row goes; the saved layout = ⌘K 'Home layout'"),
            ("D", "as today", "Jump to row · Inbox · Home rows; rail = search · Inbox · Home; the phone list starts with the search field; the mark is inert")]
    body = ''.join(f'<div style="display:grid; grid-template-columns:180px 244px 132px 300px 390px; gap:20px; align-items:start; padding:14px 0; border-top:1px solid {t["line"]};">'
                   f'<div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{k}</span>{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>'
                   f'{home_sidebar(t, k)}{home_rail(t, k)}{home_result(t, k)}{home_phone(t, k)}</div>' for k, title, note in rows)
    head_row = f'<div style="display:grid; grid-template-columns:180px 244px 132px 300px 390px; gap:20px; padding-bottom:8px;">{eyebrow("variant")}{eyebrow("sidebar 244")}{eyebrow("rail 56")}{eyebrow("what the mark’s click shows")}{eyebrow("phone top bar + the list")}</div>'
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1380px;">{eyebrow("Home = Jump to — one way to jump (g-q16 ruled: the Inbox stays; the mark = leaf + wordmark)")}{head_row}{body}</div>' + FOOT


# ——— G20 menu switch + choice rows (Brian's notes 3): a menu row is a verb; facts without a verb never sit in a menu ———
def mswitch(t, on, disabled=False):
    return (f'<span style="position:relative; display:inline-block; width:26px; height:16px; border-radius:8px; background:{t["accent"] if on else t["line_strong"]}; {"opacity:.4;" if disabled else ""}">'
            f'<span style="position:absolute; top:2px; left:{12 if on else 2}px; width:12px; height:12px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>')


def mrow(t, label, right="", hover=False, focus=False, disabled=False, danger=False):
    ring = f'box-shadow:0 0 0 2px {t["accent"]};' if focus else ''
    return (f'<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:{t["red"] if danger else t["ink"]}; background:{t["hover"] if hover else "transparent"}; {ring} {"opacity:.4;" if disabled else ""}"><span>{label}</span>{right}</div>')


def menu_box(t, rows, w=236, bg=None):
    return f'<div style="width:{w}px; padding:4px; border-radius:8px; background:{bg or t["surface"]}; box-shadow:{t["pop"]};">{rows}</div>'


def menu_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    cap = lambda html, name: f'<div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">{html}<span style="font-family:{MONO}; font-size:10px; color:{t["faint"]};">{name}</span></div>'
    val = lambda s: f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{s}</span>'
    choice_right = lambda s: f'<span style="display:inline-flex; align-items:center; gap:6px;">{val(s)}<span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span></span>'
    states = f'<div style="display:flex; gap:16px; flex-wrap:wrap;">' + ''.join(cap(menu_box(t, mrow(t, "Fixing", mswitch(t, on, dis), hover=h, focus=f, disabled=dis)), n) for on, h, f, dis, n in [(False, False, False, False, "off"), (True, False, False, False, "on"), (True, True, False, False, "hover · click toggles, the menu stays"), (False, False, True, False, "focus ring (:focus-visible)"), (True, False, False, True, "disabled 40% · reason as tooltip")]) + '</div>'
    radio = lambda l, on: f'<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 10px 0 22px; border-radius:5px; font-size:12.5px; color:{t["ink"]};">{dot(t["accent"] if on else t["line_strong"], 12, hollow=not on)}<span>{l}</span></div>'
    check_row = lambda l, on: f'<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:{t["ink"]}; {"background:" + t["hover"] + ";" if on else ""}"><span>{l}</span>' + (f'<span style="color:{t["ink"]};">{icon("check", 13, 2.2)}</span>' if on else '') + '</div>'
    submenu = menu_box(t, check_row("Agent decides", False) + check_row("Auto post", False) + check_row("Ask me", True), 180, bg=t["card"])  # RULED: 180 · 4px · r8 · card · pop; rows 28 · 0 10px · r5 · 12.5 ink; current = 4% wash + 13px check 2.2
    choice = f'<div style="display:flex; gap:16px; flex-wrap:wrap; align-items:flex-start;">' + cap(menu_box(t, mrow(t, "Post review", choice_right("Ask me"))), "choice row · label · value · chevron") \
        + cap(f'<div style="display:flex; gap:4px; align-items:flex-start;">{menu_box(t, mrow(t, "Post review", choice_right("Ask me"), hover=True))}{submenu}</div>', "RULED (a): submenu 180 · padding 4 · radius 8 · card · pop shadow; rows 28 · 0 10px · radius 5 · 12.5 ink; current = 4% wash + check 13/2.2") \
        + cap(menu_box(t, mrow(t, "Post review", f'<span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span>') + radio("Agent decides", False) + radio("Auto post", False) + radio("Ask me", True)), "(b) inline radio group · opens in place") + '</div>'
    full = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Reviewing", mswitch(t, False)) + mrow(t, "Fixing", mswitch(t, True)) + mrow(t, "Post review", choice_right("Ask me")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")))
    adrift = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Release from dev-brian", val("→ local")) + mrow(t, "Reviewing", mswitch(t, False)) + mrow(t, "Fixing", mswitch(t, True)) + mrow(t, "Post review", choice_right("Ask me")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")))
    old = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Machine", val("dev-brian"), disabled=True) + mrow(t, "Reviewing", val("off")) + mrow(t, "Fixing", val("on")) + mrow(t, "Post review", val("agent-choice")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")))
    menus = f'<div style="display:flex; gap:24px; flex-wrap:wrap; align-items:flex-start;">' + cap(full, "the prs ⋯ as it reads (236px): verbs only — the machine lives in the header subtitle") + cap(adrift, "adrift: the machine returns as a verb row") + cap(old, "as built (for contrast): a mono fact, an inert row") + '</div>'
    body = (f'<div style="display:flex; flex-direction:column; gap:22px; padding:28px; width:1100px;">{eyebrow("Menu switch + choice rows (ledger notes 3): a menu row is a verb; a fact without a verb never sits in a menu")}'
            f'{eyebrow("1 · switch row — label · 26×16 switch (accent track on, line-strong off, 12px knob); click toggles in place, the menu stays open")}{states}'
            f'{eyebrow("2 · choice row — Post review: Agent decides · Auto post · Ask me; choosing keeps the menu open")}{choice}'
            f'{eyebrow("3 · the Pull requests ⋯")}{menus}</div>')
    return head(t) + body + FOOT


# ——— G21 back / forward arrows (Brian's backlog): a per-pane history, ‹ › presses, ⌘[ ⌘] ———
def nav_arrows(t, back=True, fwd=False, tip=None, box=24, size=14):
    """The one primitive: two IconButtons; disabled at the ends (40%); hover tooltip = the destination."""
    b = ibtn(t, "chevron_l", size, "Back · ⌘[", extra=f"width:{box}px; height:{box}px;" + ("" if back else " opacity:.4;"))
    f = ibtn(t, "chevron_r", size, "Forward · ⌘]", extra=f"width:{box}px; height:{box}px;" + ("" if fwd else " opacity:.4;") + (f" background:{t['hover']};" if tip else ""))
    tip_html = f'<span style="position:absolute; left:{box + 2}px; top:{box + 6}px; padding:4px 8px; border-radius:6px; background:{t["ink"]}; color:{t["paper"]}; font-size:11.5px; white-space:nowrap; z-index:5;">{tip}</span>' if tip else ''
    return f'<span style="position:relative; display:inline-flex; gap:1px;">{b}{f}{tip_html}</span>'


def nav_strip(t, arrows_first=True, left=0, tip=None):
    tab = pane_tab(t, "Extract Sprint Grooming…", "session", True, "live")
    ar = f'<span style="display:inline-flex; margin-bottom:3px; margin-right:4px;">{nav_arrows(t, tip=tip)}</span>' if arrows_first else ''
    return (f'<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 {8 + left}px; background:{t["paper"]}; border-bottom:1px solid {t["line"]};">{ar}{tab}{pane_tab(t, "Workers", "context", False)}'
            f'{ibtn(t, "plus", 13, extra="height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span><div style="display:flex; gap:1px; margin-bottom:3px;">{ibtn(t, "split", 14, extra="height:26px; width:26px;")}{ibtn(t, "dots", 14, extra="height:26px; width:26px;")}</div></div>')


def nav_header(t, arrows=False):
    ar = f'<span style="margin-right:2px;">{nav_arrows(t)}</span>' if arrows else ''
    return (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 {12 if arrows else 20}px; border-bottom:1px solid {t["line"]}; background:{t["surface"]};">{ar}'
            f'<div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Extract Sprint Grooming Action Items</div><div style="font-size:11.5px; color:{t["muted"]};">Workers · dev-brian · Kimi K3 · 2h</div></div><span style="flex:1;"></span>'
            f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["green"], 7)} settled</span>{ibtn(t, "shapes", 15)}{ibtn(t, "dots", 15)}</div>')


def nav_rail84(t, arrows=False):
    cells = (f'<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:{t["ink"]};">{icon("leaf", 20, 1.75)}</span>'
             + (f'<span style="display:inline-flex; gap:0;">{nav_arrows(t, box=36, size=16)}</span>' if arrows else '') + ibtn(t, "search", 18, extra="width:40px; height:40px;"))
    return (f'<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:84px; flex:none; padding-top:{INSET + 4}px; background:{t["paper_deep"]}; border-right:1px solid {t["line"]};">{lights(t)}{cells}</div>')


def nav_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    box = lambda inner, w=620, h=140: f'<div style="position:relative; display:flex; width:{w}px; height:{h}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["surface"]};">{inner}</div>'
    col = lambda *parts: f'<div style="display:flex; flex-direction:column; flex:1; min-width:0;">{"".join(parts)}</div>'
    a_open = box(col(nav_strip(t, tip="Workers"), nav_header(t)))
    a_rail = box(nav_rail84(t) + col(f'<div style="height:{INSET}px; background:{t["paper"]};"></div>'.replace(f'height:{INSET}px', 'height:0px') + nav_strip(t), nav_header(t)), 620, 140)
    b = box(col(nav_strip(t, arrows_first=False), nav_header(t, arrows=True)))
    c_side = (f'<div style="width:244px; background:{t["paper_deep"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:{INSET}px;">{lights(t)}</div>'
              f'<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:{t["ink"]};">{icon("leaf", 18, 1.75)}</span>{wordmark(t)}<span style="width:6px;"></span>{nav_arrows(t)}<span style="flex:1;"></span>{ibtn(t, "panel_left", 15)}</div></div>')
    c_rail = f'<div style="display:flex; width:84px; height:{INSET + 132}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;">{nav_rail84(t, arrows=True)}</div>'
    phone = (f'<div style="width:390px; background:{t["paper"]}; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden;"><div style="padding-top:54px; border-bottom:1px solid {t["line"]};"><div style="display:flex; align-items:center; gap:0; height:48px; padding:0 8px 0 4px;">'
             f'{nav_arrows(t, box=44, size=20)}<div style="flex:1; min-width:0; padding:0 4px;"><div style="font-size:15px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming Action Items</div><div style="font-size:11.5px; color:{t["muted"]};">Workers · dev-brian · 2h</div></div>'
             f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:{t["muted"]};">{dot(t["green"], 7)} settled</span>{tbtn(t, "shapes")}{tbtn(t, "dots")}</div></div></div>')
    keys = f'<div style="display:flex; gap:14px; align-items:center; font-size:12px; color:{t["muted"]};">{kbd(t, "⌘[")} back {kbd(t, "⌘]")} forward <span style="color:{t["faint"]};">· a history entry = a tab activation or an open-in-place (row click, palette ↵, card click), never a split · disabled at the ends · tooltip = the destination</span></div>'
    row = lambda k, title, note, drawing: (f'<div style="display:grid; grid-template-columns:220px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid {t["line"]};">'
                                            f'<div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};"><span style="font-family:{MONO}; font-size:11px; font-weight:400; color:{t["faint"]};">{k}</span>{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>{drawing}</div>')
    body = (row("A", "in the pane's tab strip, before the first tab", "the history belongs to the pane, so the arrows sit where its tabs are; 24px presses at the strip's baseline; in the rail state (G18 A, rail 84) the strip starts clean beside the rail — no lights gutter to clear", f'<div style="display:flex; flex-direction:column; gap:12px;">{a_open}{a_rail}</div>')
            + row("B", "in the 50px header, before the name", "the arrows ride the header of every tab kind (session · desk · page); the strip stays tabs only; a page's header is 50px too, so the place is stable", b)
            + row("C", "in the sidebar / rail top row, beside the mark", "one pair for the window (per-window history); in the rail two 36px cells under the leaf — the pair leaves the pane it acts on", f'<div style="display:flex; gap:16px; align-items:flex-start;">{c_side}{c_rail}</div>')
            + row("phone", "the back chevron IS the primitive", "the phone's bar back chevron becomes ‹ with a › beside it (44px targets), disabled at the ends; the stack navigation is the same per-screen history", phone))
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("Back / forward — a per-pane history of what the active tab showed (Linear / Cursor style)")}{keys}{body}</div>' + FOOT


# ——— G22b the subagent card (Brian's ruling 3): info at rest, click = the child full screen, drag = split; no Caveat, no steer line ———
def grip(t):
    d = f'<span style="width:3px; height:3px; border-radius:50%; background:{t["faint"]};"></span>'
    return f'<span style="display:inline-grid; grid-template-columns:3px 3px; gap:2px; padding:2px; flex:none;">{d * 6}</span>'


def wash(hex_, pct=10):
    h = hex_.lstrip("#"); r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return f"rgb({r} {g} {b} / {pct}%)"


def sub_card(t, name, state, word, age, last, hover=False, w=800, ring=False, emph=None):
    """emph (G22c): None · 'rail' (2px left rail) · 'chip' (the word on its wash, first) · 'ground' (amber wash for needs you) · 'wordfirst' (13/600 word in the colour, first)."""
    col = {"live": t['green'], "needs": t['amber'], "rest": t['faint']}[state]
    chips = chip(t, "Kimi K3") + chip(t, "xhigh")
    state_html = (f'<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:{t["amber"] if state == "needs" else t["muted"]};">'
                  + (icon("check", 12, 2.2, "color:" + t["green"]) if word == "returned" else dot(col, 7, hollow=(state == "rest"))) + f' {word}</span>')
    lead = grip(t) if hover else f'<span style="color:{t["muted"]};">{icon("users", 13)}</span>'
    first = ''
    if emph == "chip":
        mark = icon("check", 11, 2.4, "display:inline; vertical-align:-1px; margin-right:3px;") if word == "returned" else ''
        first = f'<span style="display:inline-flex; align-items:center; height:18px; padding:0 6px; border-radius:4px; font-size:11px; font-weight:500; color:{col if state != "rest" else t["muted"]}; background:{wash(col) if state != "rest" else t["hover"]}; white-space:nowrap;">{mark}{word}</span>'
        state_html = ''
    elif emph == "wordfirst":
        first = f'<span style="font-size:13px; font-weight:600; color:{col if state != "rest" else t["muted"]}; white-space:nowrap;">{word}</span><span style="color:{t["faint"]};">·</span>'
        state_html = ''
    head_row = (f'<div style="display:flex; align-items:center; gap:8px; height:24px;">{lead}{first}'
                f'<span style="font-size:13px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</span><span style="display:inline-flex; gap:4px;">{chips}</span><span style="flex:1;"></span>{state_html}<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span>'
                + (f'<span style="display:inline-flex; gap:1px; margin-left:4px;">{ibtn(t, "split", 13, "Open beside", extra="width:24px; height:24px;")}{ibtn(t, "dots", 13, extra="width:24px; height:24px;")}</span>' if hover else '') + '</div>')
    last_html = f'<div style="margin:4px 0 0 {26 if hover else 21}px; font-size:12.5px; color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{last}</div>'
    ringcss = f'border-color:{t["accent"]}; box-shadow:0 0 0 3px {t["accent_wash"]};' if ring else ''
    extra = ''
    if emph == "rail":
        extra = f'border-left:2px solid {col};'
    elif emph == "ground" and state == "needs":
        extra = f'background:{wash(t["amber"], 8)};'
    return f'<div style="width:{w}px; max-width:100%; margin:6px 0; padding:8px 12px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["hover"] if hover else t["surface"]}; cursor:pointer; {ringcss} {extra}">{head_row}{last_html}</div>'


def sub_frames(t):
    """The sequence: the card at rest in the parent's pane → dragged to the right edge → the split with the child full screen."""
    from gen_s2 import trace, para, composer
    FW, FH = 1044, 400
    lines_parent = lambda ring=False: (para(t, "Delegated both. I'll keep the summary here and fold their results in when they return.")
                                       + sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", w=9999, ring=ring)
                                       + sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", w=9999))
    parent = lambda ring=False, single=True: pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)],
                                                  session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live")
                                                  + f'<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">{lines_parent(ring)}</div>', focused=single)
    back_chip = f'<span style="display:inline-flex; align-items:center; gap:5px; padding:1px 7px 1px 5px; border-radius:5px; background:{t["accent_wash"]}; color:{t["accent_text"]};">{icon("users", 11)} Extract Sprint Grooming…</span>'
    child = pane(t, [("rank worker", "session", True, "live")],
                 session_head(t, "rank worker", f'Workers · 14m · {back_chip}', "working", "live")
                 + f'<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">{trace(t, "read", "read", "src/daemon-supervisor.ts")}{para(t, "Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.")}</div>'
                 + composer(t, "Message…", state=("working", "live")), focused=True)
    frame = lambda inner: f'<div style="position:relative; display:flex; width:{FW}px; height:{FH}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};">{inner}</div>'
    f1 = frame(f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">{parent()}</main>')
    ghost = (f'<div style="position:absolute; top:150px; left:640px; width:300px; padding:8px 12px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; transform:rotate(-2deg); z-index:30;">'
             f'<div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:{t["ink"]};">{grip(t)}rank worker<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:{t["muted"]};">{dot(t["green"], 7)} working</span></div></div>')
    wash = (f'<div style="position:absolute; top:40px; right:0; bottom:0; width:{FW * 0.4:.0f}px; background:rgb(91 99 201 / 18%); box-shadow:inset 3px 0 0 {t["accent"]}; z-index:25;"></div>'
            f'<div style="position:absolute; top:200px; right:{FW * 0.2 - 36:.0f}px; padding:4px 8px; border-radius:6px; background:{t["ink"]}; color:{t["paper"]}; font-size:11.5px; z-index:31;">Split right</div>')
    f2 = frame(f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">{parent()}</main>{wash}{ghost}')
    f3 = frame(f'<main style="display:grid; grid-template-columns:1fr 6px 1fr; flex:1; min-width:0;">{parent(ring=True, single=False)}<div style="border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};"></div>{child}</main>')
    return f1, f2, f3


def subagent_sheet(t):
    from gen_s2 import worker_row
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    row = lambda title, note, drawing: (f'<div style="display:grid; grid-template-columns:220px 800px; gap:24px; align-items:start; padding:12px 0; border-top:1px solid {t["line"]};">'
                                        f'<div><div style="font-size:13px; font-weight:600; color:{t["ink"]};">{title}</div><div style="margin-top:4px; font-size:11.5px; color:{t["muted"]};">{note}</div></div>{drawing}</div>')
    wide = lambda title, note, drawing: (f'<div style="display:flex; flex-direction:column; gap:8px; padding:12px 0; border-top:1px solid {t["line"]};"><div style="display:flex; gap:12px; align-items:baseline;"><span style="font-size:13px; font-weight:600; color:{t["ink"]};">{title}</span><span style="font-size:11.5px; color:{t["muted"]};">{note}</span></div>{drawing}</div>')
    rest = sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor")
    hov = sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", hover=True)
    needs = sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?")
    ret = sub_card(t, "spike worker", "rest", "returned", "3h", "the SIGTERM test went green · 2 files · report in the child")
    lists = (f'<div style="width:800px; padding:4px 8px; background:{t["surface"]}; border:1px solid {t["line"]}; border-radius:8px;">'
             + worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"], "3 of 5 action items were Fireflies' own", inside=[("rank worker", "live", "working", "14m", ["monorepo", "main"], "ranking by project now")])
             + f'<div style="height:8px;"></div><div style="width:244px; padding:4px 8px; background:{t["paper_deep"]}; border-radius:8px;">'
             + f'<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:{t["ink"]};">{dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming…</span><span style="color:{t["faint"]}; margin-left:-4px;">{icon("chevron_d", 11)}</span><span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">2h</span></div>'
             + f'<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 40px; border-radius:6px; font-size:12px; color:{t["ink"]};"><span style="position:absolute; left:30px; top:-2px; width:8px; height:16px; border-left:1.5px solid {t["line_strong"]}; border-bottom:1.5px solid {t["line_strong"]}; border-radius:0 0 0 5px;"></span>{dot(t["green"], 6)}<span style="flex:1;">rank worker</span><span style="font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">14m</span></div></div></div>')
    f1, f2, f3 = sub_frames(t)
    body = (row("At rest", "users icon · goal (one line) · model · effort (mono chips) · the state as a WORD with its dot · age · the last line of what it is doing (12.5px sans, muted, one line — never an extension fact, never Caveat). Nothing to press but the card.", rest)
            + row("Hover", "the hover token + a drag grip where the icon was; Open beside · ⋯ at the right. CLICK = the child opens full screen in this pane (its tab replaces the active one); ⌘-click = a tab; DRAG to a pane edge = split with it.", hov)
            + row("Needs you, at rest", "the word amber; the last line = the question's first line, in sans. Answering happens full screen.", needs)
            + row("Returned, at rest", "✓ returned · the summary as the last line; the report lives in the child (full screen).", ret)
            + row("Elsewhere: rows stay rows", "the Workers page child (38px) and the sidebar child (28px) keep the row grammar with the word — the card is the transcript's view.", lists)
            + wide("1 · rest", "the parent's pane; two cards in the transcript", f1)
            + wide("2 · drag", "the card carried to the pane's right edge: the same wash + 'Split right' as a sidebar row drag", f2)
            + wide("3 · split", "the child FULL SCREEN beside its parent — its header crumb wears a jump-back chip (parent name) like the link chip; the card wears the accent ring while that pane is open", f3))
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("The subagent card (G22b, Brian’s ruling 3): info at rest; click = the child full screen; drag = split; ⌘-click = a tab; no small view, no steer line, no Caveat")}{body}</div>' + FOOT


# ——— G22c state emphasis on the subagent card (Brian: working / needs you / returned are not visible enough at a glance) ———
def emph_frame(t, emph):
    from gen_s2 import para
    FW, FH = 1044, 384
    cards = (sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", w=9999, emph=emph)
             + sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", w=9999, emph=emph)
             + sub_card(t, "spike worker", "rest", "returned", "3h", "the SIGTERM test went green · 2 files", w=9999, emph=emph))
    body = (session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live")
            + f'<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">{para(t, "Delegated all three. I will keep the summary here and fold their results in when they return.")}{cards}</div>')
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], body, focused=True)
    return f'<div style="position:relative; display:flex; width:{FW}px; height:{FH}px; border:1px solid {t["line"]}; border-radius:8px; overflow:hidden; background:{t["paper"]};"><main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">{one}</main></div>'


def emphasis_sheet(t):
    eyebrow = lambda s: f'<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:{t["muted"]};">{s}</div>'
    rows = [("a", "rail", "a 2px left rail in the state colour", "green · amber · faint, like the PR Working rows; the rest of the card as G22b"),
            ("b", "chip", "a state chip at the card's left edge, before the goal", "the word on its 10% wash (green · amber; returned = ✓ on the hover wash); the right-hand dot + word go"),
            ("c", "ground", "a tinted ground for needs you only", "the amber wash (8%) under the whole card; working and returned stay plain"),
            ("d", "wordfirst", "the state word FIRST, 13px/600 in the colour", "then the goal; the dot is dropped; returned in muted")]
    body = ''.join(f'<div style="display:flex; flex-direction:column; gap:8px; padding:12px 0; border-top:1px solid {t["line"]};"><div style="display:flex; gap:12px; align-items:baseline;"><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{k}</span><span style="font-size:13px; font-weight:600; color:{t["ink"]};">{title}</span><span style="font-size:11.5px; color:{t["muted"]};">{note}</span></div>{emph_frame(t, e)}</div>' for k, e, title, note in rows)
    return head(t) + f'<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">{eyebrow("State emphasis on the subagent card (G22c) — three cards at rest in one transcript: working · needs you · returned")}{body}</div>' + FOOT


# ——— Settings navigation (ledger 174): A nav column + panel · B grouped pages · C one page with a sticky rail ———
SECTIONS = ["Appearance", "Contexts", "Phone", "Machines", "Keyboard"]


def section_panel(t, name):
    if name == "Appearance":
        return f'<div style="display:flex; gap:4px; padding:4px 10px;">{press(t, "Light", "quiet")}{press(t, "Dark", "ghost")}{press(t, "System", "ghost")}</div>'
    if name == "Contexts":
        return f'<div style="padding:4px 10px;"><div style="display:flex; align-items:center; width:520px; height:28px; padding:0 10px; border-radius:6px; border:1px solid {t["line_strong"]}; background:{t["card"]}; font-family:{MONO}; font-size:11.5px; color:{t["ink"]};">/Users/brian/.config/tend/contexts</div></div>'
    if name == "Phone":
        return (fact_row(t, "Gateway", "tend.local:7420", dswitch(t, True))
                + f'<div style="display:flex; align-items:center; gap:12px; padding:8px 10px; border-bottom:1px solid {t["line"]};"><span style="flex:1; font-size:12.5px; color:{t["ink"]};">Pairing code</span><span style="font-family:{MONO}; font-size:15px; letter-spacing:.12em; color:{t["ink"]};">4F2K-9QW1</span>{press(t, "New code", "quiet", None, "sm")}{qr(t)}</div>'
                + fact_row(t, f'<span style="display:inline-flex; align-items:center; gap:8px;">Brian’s iPhone {chip(t, "connected", "green", False)}</span>', "paired 3d", press(t, "Revoke", "ghost", None, "sm"))
                + fact_row(t, f'<span style="color:{t["muted"]};">Brian’s iPad</span>', "paired 12d", press(t, "Revoke", "ghost", None, "sm")))
    if name == "Machines":
        return (fact_row(t, "workers", "dev-brian") + fact_row(t, "prs", "dev-brian") + fact_row(t, "planner", "dev-brian", press(t, "Release", "quiet", None, "sm"))
                + fact_row(t, "shells", "dev-brian") + fact_row(t, "toolwrights", "local"))
    return keyboard_body(t)


def settings_nav_a(t):
    """A: a 200px section column at the pane's left, one panel at the right."""
    nav = ''.join(f'<div style="display:flex; align-items:center; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; background:{t["selected"] if s == "Phone" else "transparent"}; color:{t["ink"] if s == "Phone" else t["muted"]};">{s}</div>' for s in SECTIONS)
    body = (page_head(t, "Settings", "Phone")
            + f'<div style="display:grid; grid-template-columns:200px 1fr; flex:1; min-height:0;">'
            f'<div style="padding:8px; border-right:1px solid {t["line"]}; background:{t["paper"]};">{nav}</div>'
            f'<div style="padding:12px 8px; overflow:hidden;">{section_panel(t, "Phone")}</div></div>')
    one = pane(t, [("Settings", "settings", True), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


def settings_pages_b(t):
    """B: a Settings index of rows; each section is a page tab of its own (Settings › Phone beside it)."""
    facts = {"Appearance": "Light", "Contexts": "~/.config/tend/contexts", "Phone": "on · 2 devices", "Machines": "2", "Keyboard": "44"}
    icons_ = {"Appearance": "settings", "Contexts": "file", "Phone": "kbd", "Machines": "bolt", "Keyboard": "command"}
    rows = ''.join(f'<div style="display:flex; align-items:center; gap:12px; height:38px; padding:0 8px 0 12px; border-radius:6px; border-bottom:1px solid {t["line"]}; background:{t["hover"] if s == "Phone" else "transparent"};">'
                   f'<span style="color:{t["muted"]};">{icon(icons_[s], 13)}</span><span style="flex:1; font-size:13px; font-weight:500; color:{t["ink"]};">{s}</span><span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{facts[s]}</span><span style="color:{t["faint"]};">{icon("chevron_r", 12)}</span></div>' for s in SECTIONS)
    index = pane(t, [("Settings", "settings", True), ("Workers", "context", False)], page_head(t, "Settings") + f'<div style="padding:4px 8px;">{rows}</div>', focused=False)
    crumb = f'<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:{t["muted"]};"><span style="font-weight:600; color:{t["ink"]};">Settings</span><span style="color:{t["faint"]};">›</span><span style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Phone</span></div>'
    phead = f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">{crumb}<span style="flex:1;"></span>{ibtn(t, "dots", 15, "More")}</div>'
    page = pane(t, [("Phone", "settings", True), ("Settings", "settings", False)], phead + f'<div style="padding:12px 8px;">{section_panel(t, "Phone")}</div>', focused=True)
    stage = (f'<main style="display:grid; grid-template-columns:1fr 6px 1.3fr; flex:1; min-width:0; background:{t["paper"]};">{index}'
             f'<div style="border-left:1px solid {t["line"]}; border-right:1px solid {t["line"]};"></div>{page}</main>')
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


def settings_rail_c(t):
    """C: one long page; a sticky rail of section names at the left follows the scroll (Phone in view)."""
    rail_ = ''.join(f'<div style="display:flex; align-items:center; gap:8px; height:24px; font-size:12px; color:{t["ink"] if s == "Phone" else t["muted"]};"><span style="width:2px; height:14px; border-radius:1px; background:{t["accent"] if s == "Phone" else "transparent"};"></span>{s}</div>' for s in SECTIONS)
    sections = ''.join(plate(t, s, "" if s not in ("Machines", "Keyboard") else (2 if s == "Machines" else 44)) + section_panel(t, s) for s in ["Phone", "Machines", "Keyboard"])
    body = (page_head(t, "Settings")
            + f'<div style="display:grid; grid-template-columns:160px 1fr; flex:1; min-height:0;">'
            f'<div style="padding:12px 8px 0 20px;">{rail_}</div>'
            f'<div style="padding:0 8px 4px; overflow:hidden;">{sections}</div></div>')
    one = pane(t, [("Settings", "settings", True), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t, active="")}{stage}</div>' + FOOT


def phone_settings_index(t):
    """A/B on the phone: the section list, one screen deep to each section."""
    facts = {"Appearance": "Light", "Contexts": "~/.config/tend/contexts", "Phone": "on · 2 devices", "Machines": "2", "Keyboard": "44"}
    bar = phone_bar(t, title="Settings", back="Home")
    rows = ''.join(prow_plain(t, s, f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:170px;">{facts[s]}</span>') for s in SECTIONS)
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden; padding-top:6px;">{rows}</div>')


def phone_settings_section(t):
    bar = phone_bar(t, title="Phone", sub="Settings", back="Settings")
    val = lambda s: f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{s}</span>'
    body = (prow_plain(t, "Gateway", pswitch(t, True), chevron=False)
            + f'<div style="display:flex; align-items:center; gap:12px; padding:10px 16px; border-bottom:1px solid {t["line"]};"><span style="flex:1; font-size:15px; color:{t["ink"]};">Pairing code</span><span style="font-family:{MONO}; font-size:17px; letter-spacing:.12em; color:{t["ink"]};">4F2K-9QW1</span>{qr(t, 56)}</div>'
            + prow_plain(t, f'<span style="display:inline-flex; align-items:center; gap:8px;">This phone {chip(t, "connected", "green", False)}</span>', val("paired 3d"), chevron=False)
            + prow_plain(t, f'<span style="color:{t["muted"]};">Brian’s iPad</span>', val("paired 12d"), chevron=False)
            + f'<div style="padding:16px 16px 0;">{ppress(t, "New code", "quiet")}</div>')
    return phone_frame(t, bar + f'<div style="flex:1; overflow:hidden; padding-top:6px;">{body}</div>')


def phone_settings_rail(t):
    """C on the phone: one long page, a sticky strip of section chips under the bar."""
    bar = phone_bar(t, title="Settings", back="Home")
    strip = (f'<div style="display:flex; gap:4px; padding:8px 16px; border-bottom:1px solid {t["line"]}; background:{t["paper"]}; overflow:hidden; white-space:nowrap;">'
             + ''.join(f'<span style="display:inline-flex; align-items:center; height:32px; padding:0 12px; border-radius:16px; font-size:13px; font-weight:500; background:{t["selected"] if s == "Phone" else "transparent"}; color:{t["ink"] if s == "Phone" else t["muted"]};">{s}</span>' for s in SECTIONS) + '</div>')
    val = lambda s: f'<span style="font-family:{MONO}; font-size:12px; color:{t["faint"]};">{s}</span>'
    body = (pplate(t, "Phone", "")
            + prow_plain(t, "Gateway", pswitch(t, True), chevron=False)
            + prow_plain(t, f'<span style="display:inline-flex; align-items:center; gap:8px;">This phone {chip(t, "connected", "green", False)}</span>', val("paired 3d"), chevron=False)
            + prow_plain(t, f'<span style="color:{t["muted"]};">Brian’s iPad</span>', val("paired 12d"), chevron=False)
            + pplate(t, "Machines", 2)
            + prow_plain(t, "workers", val("dev-brian"), chevron=False) + prow_plain(t, "prs", val("dev-brian"), chevron=False)
            + prow_plain(t, "planner", val("dev-brian"), chevron=False) + prow_plain(t, "shells", val("dev-brian"), chevron=False)
            + prow_plain(t, "toolwrights", val("local"), chevron=False))
    return phone_frame(t, bar + strip + f'<div style="flex:1; overflow:hidden;">{body}</div>')


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("G1PhoneInbox.dc.html", phone_inbox(S2_LIGHT))
    write("G1PhoneInboxDark.dc.html", phone_inbox(S2_DARK))
    write("G2PhoneArchive.dc.html", phone_archive(S2_LIGHT))
    write("G3PhoneSettings.dc.html", phone_settings(S2_LIGHT))
    write("G4PhoneDesk.dc.html", phone_desk(S2_LIGHT))
    write("G4PhoneDeskDark.dc.html", phone_desk(S2_DARK))
    write("G5PhoneContextMenu.dc.html", phone_context_menu(S2_LIGHT))
    write("G6PhoneIntake.dc.html", phone_intake(S2_LIGHT))
    write("G7Terminal.dc.html", terminal(S2_LIGHT))
    write("G7TerminalDark.dc.html", terminal(S2_DARK))
    write("G8TerminalLost.dc.html", terminal(S2_LIGHT, lost=True))
    write("G9Settings.dc.html", settings(S2_LIGHT))
    write("G10Keyboard.dc.html", settings(S2_LIGHT, keyboard=True))
    write("G11FrameWords.dc.html", frame_words(S2_LIGHT))
    write("G12Archive.dc.html", archive(S2_LIGHT))
    write("G13Desk.dc.html", desk(S2_LIGHT))
    write("G14Mark.dc.html", mark_sheet(S2_LIGHT))
    write("G14MarkDark.dc.html", mark_sheet(S2_DARK))
    write("G22cStateEmphasis.dc.html", emphasis_sheet(S2_LIGHT))
    write("G22cStateEmphasisDark.dc.html", emphasis_sheet(S2_DARK))
    write("G21NavArrows.dc.html", nav_sheet(S2_LIGHT))
    write("G21NavArrowsDark.dc.html", nav_sheet(S2_DARK))
    write("G22SubagentCard.dc.html", subagent_sheet(S2_LIGHT))
    write("G22SubagentCardDark.dc.html", subagent_sheet(S2_DARK))
    write("G18RailLights.dc.html", rail_lights_sheet(S2_LIGHT))
    write("G18RailLightsDark.dc.html", rail_lights_sheet(S2_DARK))
    write("G19HomeJump.dc.html", home_sheet(S2_LIGHT))
    write("G19HomeJumpDark.dc.html", home_sheet(S2_DARK))
    write("G20MenuRows.dc.html", menu_sheet(S2_LIGHT))
    write("G20MenuRowsDark.dc.html", menu_sheet(S2_DARK))
    write("G17MarkHome.dc.html", mark_home_sheet(S2_LIGHT))
    write("G17MarkHomeDark.dc.html", mark_home_sheet(S2_DARK))
    write("G15SettingsNavA.dc.html", settings_nav_a(S2_LIGHT))
    write("G15SettingsPagesB.dc.html", settings_pages_b(S2_LIGHT))
    write("G15SettingsRailC.dc.html", settings_rail_c(S2_LIGHT))
    write("G16PhoneSettingsIndex.dc.html", phone_settings_index(S2_LIGHT))
    write("G16PhoneSettingsSection.dc.html", phone_settings_section(S2_LIGHT))
    write("G16PhoneSettingsRail.dc.html", phone_settings_rail(S2_LIGHT))
