#!/usr/bin/env python3
"""The Inbox — one list of everything that needs you, across contexts and
machines. Replaces the per-card mail drawer and the archive badge count."""
from lib import *
from gen_s2 import sidebar, pane, W, H


def inbox_row(t, kind, title, what, age, source, unread=True, hover=False):
    ic = {"needs": ("users", t['amber']), "pr": ("git", t['amber']), "returned": ("check", t['green']), "mail": ("inbox", t['accent']), "failed": ("x", t['red'])}[kind]
    bg = t['hover'] if hover else 'transparent'
    read = f'{ibtn(t, "check", 14, "Mark read", extra="width:26px; height:26px;")}{ibtn(t, "split", 14, "Open beside", extra="width:26px; height:26px;")}' if hover else ''
    return (f'<div style="display:flex; align-items:center; gap:12px; height:48px; padding:0 10px 0 12px; border-radius:6px; background:{bg}; border-bottom:1px solid {t["line"]};">'
            f'<span style="width:6px; height:6px; border-radius:50%; background:{t["accent"] if unread else "transparent"};"></span>'
            f'<span style="color:{ic[1]};">{icon(ic[0], 15)}</span>'
            f'<div style="flex:1; min-width:0;"><div style="display:flex; align-items:baseline; gap:8px; font-size:13px; color:{t["ink"] if unread else t["muted"]};"><span style="font-weight:{600 if unread else 500};">{title}</span><span style="color:{t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{what}</span></div>'
            f'<div style="font-size:11.5px; color:{t["faint"]};">{source}</div></div>{read}'
            f'<span style="font-family:{MONO}; font-size:11px; color:{t["faint"]};">{age}</span></div>')


def inbox(t):
    head_row = (f'<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid {t["line"]};">'
                f'<div><div style="font-size:14.5px; font-weight:600; color:{t["ink"]};">Inbox</div><div style="font-size:11.5px; color:{t["muted"]};">5 unread · 2 need you</div></div><span style="flex:1;"></span>'
                f'{press(t, "Needs you", "ghost", None, "sm")}{press(t, "All", "quiet", None, "sm")}{press(t, "Mark all read", "ghost", "check", "sm")}</div>')
    plate = lambda l: f'<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; margin-top:8px; font-size:12px; font-weight:500; color:{t["muted"]};"><span style="color:{t["faint"]};">{icon("chevron_d", 12)}</span>{l}</div>'
    rows = (plate("Today")
            + inbox_row(t, "needs", "deadline worker", "asks: two scopes for THE-4335 — which one?", "41m", "Workers · Extract Sprint Grooming › deadline worker", hover=True)
            + inbox_row(t, "pr", "#3075", "changes requested by @alanpog · conflict with main", "28h", "Pull requests · yours")
            + inbox_row(t, "returned", "spike worker", "returned: the SIGTERM test went green · 2 files", "3h", "Workers · Extract Sprint Grooming › spike worker")
            + inbox_row(t, "mail", "rank worker", "sent a note: the ranking needs the PR list — can you refresh it?", "14m", "Workers")
            + inbox_row(t, "failed", "fix lane for #3202", "launch failed: the daemon is stopping", "6h", "Pull requests")
            + inbox_row(t, "returned", "Simplify Deep-Linked Comment Selection", "returned: pushed 12 files, PR #3307 opened", "3h", "Workers", unread=False)
            + plate("Earlier")
            + inbox_row(t, "pr", "#3129", "ADR approval gate failing — you can approve", "2d", "Pull requests · yours", unread=False))
    body = head_row + f'<div style="padding:4px 8px;">{rows}</div>'
    one = pane(t, [("Inbox", "inbox", True), ("Workers", "context", False)], body, focused=True)
    stage = f'<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:{t["paper"]};">{one}</main>'
    side = sidebar(t, active="", inbox=5).replace('<span style="flex:1;">Inbox</span>', '<span style="flex:1; font-weight:600;">Inbox</span>')
    return head(t) + f'<div style="display:flex; height:{H}px;">{side}{stage}</div>' + FOOT


def write(p, s):
    from pathlib import Path
    Path(p).write_text(s)


if __name__ == "__main__":
    write("S2Inbox.dc.html", inbox(S2_LIGHT))
    write("S2InboxDark.dc.html", inbox(S2_DARK))
