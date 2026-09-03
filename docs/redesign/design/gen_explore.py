#!/usr/bin/env python3
"""Explorations — files, an editor, a browser inside Tend. The idea that
resolves the overlap with the board: a session's sheet area holds SHEETS of
several kinds (board · file · diff · page), all tethered to the session the
same way the board is, all 'shown' by the agent through one verb, all with a
selection that rides with the next message."""
from lib import *
from gen_s2 import sidebar, pane, trace, composer, user, para, W, H
from gen_board import sheet_chrome, view_switch, sheet as board_sheet


def sheet_tabs(t, tabs, active):
    """The island that lists what the session is showing: kind icon · name."""
    ic = {"board": "shapes", "file": "file", "diff": "git", "page": "external"}
    items = ''.join(
        f'<span style="display:inline-flex; align-items:center; gap:6px; height:24px; padding:0 9px; border-radius:6px; background:{t["selected"] if n == active else "transparent"}; font-size:12px; font-weight:{500 if n == active else 400}; color:{t["ink"] if n == active else t["muted"]};">'
        f'<span style="color:{t["muted"]};">{icon(ic[k], 12)}</span>{n}</span>' for n, k in tabs)
    return (f'<div style="position:absolute; top:10px; left:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5;">'
            f'{items}{ibtn(t, "plus", 13, "Show…", extra="width:24px; height:24px;")}</div>')


def head_row(t, which, name="Extract Sprint Grooming Action Items", meta="Workers · dev-brian · monorepo/main · Kimi K3 · 2h", state_word="settled", col=None):
    col = col or t['green']
    return (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
            f'<div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:{t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{name}</div>'
            f'<div style="font-size:11.5px; color:{t["muted"]};">{meta}</div></div><span style="flex:1;"></span>{view_switch(t, which)}'
            f'<span style="display:inline-flex; align-items:center; gap:6px; margin-left:6px; font-size:12px; color:{t["muted"]};">{dot(col, 7)} {state_word}</span>{ibtn(t, "dots", 15)}</div>')


CODE = [
    (118, "export function isThreadScopedNotificationFocusReady("),
    (119, "  surface: NotificationFocusSurface,"),
    (120, "  intent: NotificationIntent,"),
    (121, "): boolean {"),
    (122, "  const scope = resolveWorkspaceRouteId(intent.href)"),
    (123, "  if (scope === null) return false"),
    (124, "  const index = surface.threadIndex(scope)"),
    (125, "  if (index === undefined) return false"),
    (126, ""),
    (127, "  // A cached index that is fresh-but-stale still defeats the"),
    (128, "  // deep link: the card the notification points at may not be"),
    (129, "  // in it yet. Wait for status freshness before selecting."),
    (130, "  if (surface.isFetching(scope)) return false"),
    (131, ""),
    (132, "  const thread = index.byId.get(intent.threadId)"),
    (133, "  if (thread === undefined) return false"),
    (134, "  if (thread.status === 'paused') {"),
    (135, "    // paused fetches look settled to the caller — treat them"),
    (136, "    // as unsettled or the focus fires on an empty card"),
    (137, "    return false"),
    (138, "  }"),
    (139, "  return surface.isMounted(thread.cardId)"),
    (140, "}"),
    (141, ""),
    (142, "export function selectDeepLinkedCard("),
    (143, "  surface: NotificationFocusSurface,"),
    (144, "  intent: NotificationIntent,"),
    (145, "): void {"),
    (146, "  if (!isThreadScopedNotificationFocusReady(surface, intent)) return"),
    (147, "  surface.select(intent.threadId, { reveal: 'before-content' })"),
    (148, "}"),
]


def code_lines(t, lines, selected=(), hot=(), diff=None):
    out = []
    for n, text in lines:
        sel = n in selected
        hot_ = n in hot
        bg = t['accent_wash'] if sel else ('rgb(224 187 102 / 14%)' if hot_ else 'transparent')
        kind = diff.get(n) if diff else None
        if kind == "-":
            bg = t['red_wash']
        elif kind == "+":
            bg = 'rgb(61 139 82 / 12%)'
        gutter = f'<span style="width:34px; text-align:right; padding-right:10px; color:{t["faint"]}; user-select:none;">{n}</span>'
        mark = f'<span style="width:12px; color:{t["red"] if kind == "-" else t["green"]};">{kind or " "}</span>' if diff else ''
        esc = text.replace("<", "&lt;").replace(">", "&gt;")
        out.append(f'<div style="display:flex; height:20px; align-items:center; background:{bg}; font-family:{MONO}; font-size:12px; color:{t["ink"]}; white-space:pre;">{gutter}{mark}{esc}</div>')
    return ''.join(out)


def file_tree(t):
    row = lambda name, depth, kind, on=False: (
        f'<div style="display:flex; align-items:center; gap:6px; height:24px; padding-left:{8 + depth * 12}px; border-radius:5px; background:{t["selected"] if on else "transparent"}; font-size:12px; color:{t["ink"] if on else t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">'
        f'<span style="color:{t["faint"]};">{icon("chevron_d" if kind == "open" else ("chevron_r" if kind == "dir" else "file"), 11)}</span>{name}</div>')
    return (f'<div style="width:196px; flex:none; padding:90px 6px 8px; border-right:1px solid {t["line"]}; background:{t["paper"]}; overflow:hidden;">'
            f'<div style="display:flex; align-items:center; gap:6px; height:24px; padding:0 8px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["muted"]};">monorepo <span style="font-family:{MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:{t["faint"]};">main</span></div>'
            + row("apps", 0, "open") + row("dashboard", 1, "open") + row("lib", 2, "open") + row("comments", 3, "dir") + row("notification-center", 3, "open")
            + row("focus.ts", 4, "file", True) + row("gc-case-focus-surface.ts", 4, "file") + row("notification-deep-link-prefetch.ts", 4, "file")
            + row("test", 1, "dir") + row("pred-eng", 0, "dir") + row("src", 0, "dir")
            + f'<div style="margin-top:10px; padding:0 8px; font-family:{MONO}; font-size:10.5px; color:{t["faint"]};">3 changed · 1 untracked</div></div>')


def file_sheet(t, tabs, active, selected=(), hot=(), diff=None, island=None, presence=None, tree=True, path="apps/dashboard/lib/notification-center/focus.ts"):
    crumb = (f'<div style="position:absolute; top:46px; left:10px; right:10px; display:flex; align-items:center; gap:8px; height:30px; padding:0 4px 0 12px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5; font-family:{MONO}; font-size:11.5px; color:{t["muted"]}; white-space:nowrap;">'
             f'{icon("file", 12)}<span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; direction:rtl; text-align:left;"><bdi>{path}</bdi></span>'
             f'<span style="color:{t["faint"]};">{"editing" if diff else "read"}</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
             f'{ibtn(t, "search", 13, "Find", extra="width:26px; height:24px;")}{ibtn(t, "shapes", 13, "Pin to board", extra="width:26px; height:24px;")}{ibtn(t, "external", 13, "Open in editor", extra="width:26px; height:24px;")}</div>')
    right = ''
    body = (f'<div style="display:flex; height:100%;">{file_tree(t) if tree else ""}'
            f'<div style="flex:1; min-width:0; padding:90px 0 0; overflow:hidden;">{code_lines(t, CODE, selected, hot, diff)}</div></div>')
    return (f'<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:{t["surface"]};">{body}{sheet_tabs(t, tabs, active)}{crumb}{right}{island or ""}{presence or ""}</div>')


def explore_files(t):
    tabs = [("diagram-proof", "board"), ("focus.ts", "file"), ("prefetch.ts", "file")]
    island = (f'<div style="position:absolute; top:344px; left:330px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:6; white-space:nowrap;">'
              f'<span style="font-size:12px; color:{t["muted"]};">9 lines · 132–140</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span>Ask</span><span>Edit</span><span>Pin to board</span><span>Copy link</span></span></div>')
    presence = (f'<span style="position:absolute; top:268px; right:34px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:{t["surface"]}; box-shadow:{t["shadow"]}; font-family:{HAND}; font-size:15px; color:{t["amber"]}; z-index:6;">{dot(t["amber"], 6)} pi · this is the race</span>')
    sheet = file_sheet(t, tabs, "focus.ts", selected=range(132, 141), hot=range(127, 131), island=island, presence=presence)
    lines = [
        user(t, "Where exactly does the stale index defeat the deep link? Show me, don't explain."),
        trace(t, "think", "Thinking", ""), trace(t, "bash", "bash", "rg -n 'isFetching' apps/dashboard/lib | head"),
        trace(t, "mcp", "tend", "show · focus.ts:118-148 · highlight 127-130"),
        para(t, "It's the freshness gate: a cached index that is <em>fresh-but-stale</em> passes the first two checks and only the <code style=\"font-family:ui-monospace; font-size:12px;\">isFetching</code> guard (highlighted) stops the focus from firing on a card that isn't there yet."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("file", 14)}<span style="color:{t["ink"]}; font-weight:500;">focus.ts</span><span>· lines 132–140 selected ride with the next message</span></div>',
        para(t, "The paused branch you selected is the second half: paused fetches look settled to the caller, so I treat them as unsettled. Want me to pin both ranges on the diagram next to “who handles the signal?”"),
    ]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid {t["line"]}; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Ask about the selection…") + '</div>')
    both = head_row(t, "both") + f'<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">{sheet}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], both, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def explore_diff(t):
    tabs = [("diagram-proof", "board"), ("focus.ts", "diff")]
    diff = {127: "-", 128: "-", 129: "-", 130: "-", 134: "+", 135: "+", 136: "+", 137: "+", 138: "+"}
    island = (f'<div style="position:absolute; top:386px; left:330px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:6; white-space:nowrap;">'
              f'<span style="font-size:12px; color:{t["muted"]};">hunk 2 of 3</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'{press(t, "Accept", "primary", "check", "sm")}{press(t, "Reject", "quiet", None, "sm")}<span style="font-size:12.5px; color:{t["ink"]};">Ask</span></div>')
    sheet = file_sheet(t, tabs, "focus.ts", diff=diff, island=island, tree=False)
    lines = [
        user(t, "Fix the paused-fetch case, and show me the diff before you commit."),
        trace(t, "think", "Thinking", ""), trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts"),
        trace(t, "mcp", "tend", "show · diff focus.ts · 3 hunks · unstaged"),
        para(t, "Two hunks: I dropped the comment that described the bug and added the paused branch. The third hunk is the test."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("git", 14)}<span style="color:{t["ink"]}; font-weight:500;">focus.ts</span><span>· 3 hunks · 1 accepted · 2 waiting</span></div>',
        para(t, "Accept or reject each hunk on the sheet; whatever you reject I'll rework. I won't commit until every hunk is settled."),
    ]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid {t["line"]}; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Say what to change…", running=False) + '</div>')
    both = head_row(t, "both", state_word="needs you", col=t['amber']) + f'<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">{sheet}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "needs"), ("Workers", "context", False)], both, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def page_mock(t):
    """A mock of the dashboard's case page (a thing the agent is looking at)."""
    card = lambda title, body, hot=False: (
        f'<div style="padding:10px 12px; border-radius:8px; border:1px solid {t["accent"] if hot else t["line"]}; background:{t["surface"]}; {"box-shadow:0 0 0 3px " + t["accent_wash"] + ";" if hot else ""}">'
        f'<div style="font-size:12.5px; font-weight:600; color:{t["ink"]};">{title}</div><div style="margin-top:3px; font-size:11.5px; color:{t["muted"]}; line-height:1.4;">{body}</div></div>')
    return (f'<div style="display:grid; grid-template-columns:180px 1fr 260px; height:100%; background:{t["paper_deep"]};">'
            f'<div style="padding:16px 12px; border-right:1px solid {t["line"]};">' + ''.join(f'<div style="height:24px; margin-bottom:4px; border-radius:5px; background:{t["hover"] if i == 2 else "transparent"}; font-size:12px; line-height:24px; padding:0 8px; color:{t["muted"]};">{n}</div>' for i, n in enumerate(["Cases", "Deadlines", "Notifications", "Documents", "Reports"])) + '</div>'
            f'<div style="padding:16px 18px;"><div style="font-size:16px; font-weight:600; color:{t["ink"]};">Case 4189 · Meridian v. Halcyon</div><div style="font-size:12px; color:{t["muted"]}; margin-top:2px;">GC · deadline in 6 days</div>'
            f'<div style="display:flex; flex-direction:column; gap:8px; margin-top:16px;">'
            + card("Thread · filing deadline moved?", "@alanpog: the clerk's note says the 14th — did we capture it?")
            + card("Thread · exhibit list", "3 replies · last by @luchiniatwork", hot=True)
            + card("Thread · retention policy", "resolved") + '</div></div>'
            f'<div style="padding:16px 14px; border-left:1px solid {t["line"]};"><div style="font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:{t["muted"]};">Notifications</div>'
            + ''.join(f'<div style="margin-top:8px; padding:8px 10px; border-radius:7px; background:{t["surface"]}; border:1px solid {t["line"]}; font-size:11.5px; color:{t["ink"]};">{n}</div>' for n in ["You were mentioned in exhibit list", "Deadline moved to the 14th", "New reply · retention policy"]) + '</div></div>')


def explore_browser(t):
    tabs = [("diagram-proof", "board"), ("focus.ts", "file"), ("case 4189", "page")]
    address = (f'<div style="position:absolute; top:46px; left:10px; right:10px; display:flex; align-items:center; gap:6px; height:30px; padding:0 6px 0 4px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:5; white-space:nowrap;">'
               f'{ibtn(t, "chevron_l", 13, "Back", extra="width:24px; height:24px;")}{ibtn(t, "chevron_r", 13, "Forward", extra="width:24px; height:24px; opacity:.4;")}{ibtn(t, "refresh", 12, "Reload", extra="width:24px; height:24px;")}'
               f'<span style="display:inline-flex; flex:1; min-width:0; align-items:center; gap:6px; height:22px; padding:0 10px; border-radius:6px; background:{t["paper_deep"]}; font-family:{MONO}; font-size:11.5px; color:{t["muted"]};">{dot(t["green"], 6)} dev-brian:3000<span style="color:{t["ink"]};">/gc/cases/4189?thread=t-88</span></span>'
               f'<span style="width:1px; height:16px; background:{t["line_strong"]};"></span>{ibtn(t, "select_el" if False else "command", 13, "Pick an element", extra="width:24px; height:24px;")}{ibtn(t, "shapes", 13, "Pin to board", extra="width:24px; height:24px;")}{ibtn(t, "external", 13, "Open outside", extra="width:24px; height:24px;")}</div>')
    island = (f'<div style="position:absolute; top:344px; left:230px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:{t["surface"]}; box-shadow:{t["pop"]}; z-index:6; white-space:nowrap;">'
              f'<span style="font-family:{MONO}; font-size:11.5px; color:{t["muted"]};">article.thread-card[data-thread=t-88]</span><span style="width:1px; height:16px; background:{t["line_strong"]};"></span>'
              f'<span style="display:flex; gap:10px; font-size:12.5px; color:{t["ink"]};"><span>Ask</span><span>Snapshot</span><span>Pin to board</span></span></div>')
    presence = f'<span style="position:absolute; top:430px; left:236px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:{t["surface"]}; box-shadow:{t["shadow"]}; font-family:{HAND}; font-size:15px; color:{t["amber"]}; z-index:6;">{dot(t["amber"], 6)} pi · clicking the deep link now</span>'
    sheet = (f'<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:{t["paper_deep"]};">'
             f'<div style="position:absolute; inset:88px 0 0 0;">{page_mock(t)}</div>{sheet_tabs(t, tabs, "case 4189")}{address}{island}{presence}</div>')
    lines = [
        user(t, "Open the case page on your devbox and show me what the deep link does after the fix."),
        trace(t, "think", "Thinking", ""), trace(t, "bash", "bash", "bun run dev --port 3000 (dashboard, worktree the-4725)"),
        trace(t, "mcp", "tend", "show · page dev-brian:3000/gc/cases/4189?thread=t-88"),
        para(t, "Page is up through the daemon's tunnel. I'm clicking the notification deep link now — watch the exhibit-list card: it should select <em>before</em> the content reveals."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("external", 14)}<span style="color:{t["ink"]}; font-weight:500;">case 4189</span><span>· the picked element rides with the next message</span></div>',
        para(t, "Selected in 140ms, no flash. Want a snapshot of this state pinned to the diagram as the “after”?"),
    ]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid {t["line"]}; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Ask about the page…") + '</div>')
    both = head_row(t, "both", state_word="working", col=t['green']) + f'<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">{sheet}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], both, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def explore_board_cards(t):
    """The board with a file card and a page card pinned beside the diagram."""
    base = board_sheet(t)
    file_card = (f'<div style="position:absolute; left:40px; top:560px; width:250px; border:1.5px solid {t["ink"]}; border-radius:8px; background:{t["surface"]}; overflow:hidden;">'
                 f'<div style="display:flex; align-items:center; gap:6px; padding:6px 10px; border-bottom:1px solid {t["line"]}; font-family:{MONO}; font-size:11px; color:{t["muted"]};">{icon("file", 12)}focus.ts <span style="color:{t["faint"]};">127–130</span></div>'
                 f'<div style="padding:6px 0;">{code_lines(t, CODE[9:13], hot=range(127, 131))}</div></div>')
    page_card = (f'<div style="position:absolute; left:500px; top:520px; width:200px; border:1.5px solid {t["ink"]}; border-radius:8px; background:{t["surface"]}; overflow:hidden;">'
                 f'<div style="display:flex; align-items:center; gap:6px; padding:6px 10px; border-bottom:1px solid {t["line"]}; font-family:{MONO}; font-size:11px; color:{t["muted"]};">{icon("external", 12)}case 4189 <span style="color:{t["faint"]};">after</span></div>'
                 f'<div style="height:78px; overflow:hidden;"><div style="transform:scale(.34); transform-origin:0 0; width:585px; height:230px; pointer-events:none;">{page_mock(t)}</div></div></div>')
    arrows = (f'<svg style="position:absolute; left:0; top:0;" width="880" height="780" viewBox="0 0 880 780" fill="none" stroke="{t["muted"]}" stroke-width="1.5" stroke-dasharray="4 4">'
              f'<path d="M150 296 V556"/></svg>')
    labels = (f'<span style="position:absolute; left:158px; top:420px; padding:0 4px; background:{t["surface"]}; font-size:11px; color:{t["muted"]};">the gate</span>'
              f'<span style="position:absolute; left:536px; top:690px; padding:0 4px; background:{t["surface"]}; font-size:11px; color:{t["muted"]};">seen live</span>')
    base = base.replace('1 selected', '0 selected').replace('left:70px; top:520px; font-family', 'left:70px; top:470px; font-family')
    # the rank-worker card's spot becomes the page card
    rc = base.index('<div style="position:absolute; left:500px; top:520px; width:200px; padding:8px 10px;')
    rc_end = base.index('</div></div>', rc) + len('</div></div>')
    base = base[:rc] + page_card + base[rc_end:]
    inner = base.replace('</div>' + sheet_chrome(t) + '</div>', arrows + file_card + labels + '</div>' + sheet_chrome(t) + '</div>')
    lines = [
        user(t, "Pin the gate and the after-state on the diagram so I can show Alan."),
        trace(t, "mcp", "tend", "board.patch · pin focus.ts:127-130 · pin page snapshot"),
        para(t, "Pinned both as cards beside the supervisor box, with dashed links back to the shapes they explain. The file card follows the line range if the file changes; the page card is a frozen snapshot with the URL."),
        f'<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid {t["line"]}; background:{t["paper"]}; font-size:12.5px; color:{t["muted"]};">{icon("shapes", 14)}<span style="color:{t["ink"]}; font-weight:500;">diagram-proof</span><span>· 2 cards added</span></div>',
    ]
    chat_col = (f'<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid {t["line"]}; background:{t["surface"]};">'
                f'<div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">{"".join(lines)}</div>' + composer(t, "Message the agent — selection rides along") + '</div>')
    both = head_row(t, "both") + f'<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">{inner}{chat_col}</div>'
    one = pane(t, [("Extract Sprint Grooming Action Items", "session", True, "live"), ("Workers", "context", False)], both, focused=True)
    return head(t) + f'<div style="display:flex; height:{H}px;">{sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:{t["paper"]};">{one}</main></div>' + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("X1Files.dc.html", explore_files(S2_LIGHT))
    write("X2Diff.dc.html", explore_diff(S2_LIGHT))
    write("X3Browser.dc.html", explore_browser(S2_LIGHT))
    write("X4BoardCards.dc.html", explore_board_cards(S2_LIGHT))
    write("X1FilesDark.dc.html", explore_files(S2_DARK))
    write("X3BrowserDark.dc.html", explore_browser(S2_DARK))
