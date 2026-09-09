import { writeFileSync } from "node:fs";
import { H,pane,sidebar } from "./gen_s2";
import { FOOT,head,ibtn,icon,lookup,MONO,press,S2_DARK,S2_LIGHT,type Palette } from "./lib";
/** The Inbox — one list of everything that needs you, across contexts and
machines. Replaces the per-card mail drawer and the archive badge count. */
export function inbox_row(t: Palette, kind: string, title: string, what: string, age: string, source: string, unread = true, hover = false) {
    let ic = lookup({
        "needs": ["users", t["amber"]] as const, "pr": ["git", t["amber"]] as const, "returned": ["check", t["green"]] as const, "mail": ["inbox", t["accent"]] as const, "failed": ["x", t["red"]] as const
    }, kind);
    let bg = hover ? t["hover"] : "transparent";
    let read = hover ? `${ibtn(t, "check", 14, "Mark read", undefined, "width:26px; height:26px;")}${ibtn(t, "split", 14, "Open beside", undefined, "width:26px; height:26px;")}` : "";
    return `<div style="display:flex; align-items:center; gap:12px; height:48px; padding:0 10px 0 12px; border-radius:6px; background:${bg}; border-bottom:1px solid ${t["line"]};"><span style="width:6px; height:6px; border-radius:50%; background:${unread ? t["accent"] : "transparent"};"></span><span style="color:${ic[1]};">${icon(ic[0], 15)}</span><div style="flex:1; min-width:0;"><div style="display:flex; align-items:baseline; gap:8px; font-size:13px; color:${unread ? t["ink"] : t["muted"]};"><span style="font-weight:${unread ? 600 : 500};">${title}</span><span style="color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${what}</span></div><div style="font-size:11.5px; color:${t["faint"]};">${source}</div></div>${read}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span></div>`;
}
export function inbox(t: Palette) {
    let head_row = `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Inbox</div><div style="font-size:11.5px; color:${t["muted"]};">5 unread · 2 need you</div></div><span style="flex:1;"></span>${press(t, "Needs you", "ghost", null, "sm")}${press(t, "All", "quiet", null, "sm")}${press(t, "Mark all read", "ghost", "check", "sm")}</div>`;
    let plate = (l: string) => `<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; margin-top:8px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>${l}</div>`;
    let rows = plate("Today") + inbox_row(t, "needs", "deadline worker", "asks: two scopes for THE-4335 — which one?", "41m", "Workers · Extract Sprint Grooming › deadline worker", undefined, true) + inbox_row(t, "pr", "#3075", "changes requested by @alanpog · conflict with main", "28h", "Pull requests · yours") + inbox_row(t, "returned", "spike worker", "returned: the SIGTERM test went green · 2 files", "3h", "Workers · Extract Sprint Grooming › spike worker") + inbox_row(t, "mail", "rank worker", "sent a note: the ranking needs the PR list — can you refresh it?", "14m", "Workers") + inbox_row(t, "failed", "fix lane for #3202", "launch failed: the daemon is stopping", "6h", "Pull requests") + inbox_row(t, "returned", "Simplify Deep-Linked Comment Selection", "returned: pushed 12 files, PR #3307 opened", "3h", "Workers", false) + plate("Earlier") + inbox_row(t, "pr", "#3129", "ADR approval gate failing — you can approve", "2d", "Pull requests · yours", false);
    let body = head_row + `<div style="padding:4px 8px;">${rows}</div>`;
    let one = pane(t, [
        ["Inbox", "inbox", true] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    let side = sidebar(t, "", 5).replaceAll("<span style=\"flex:1;\">Inbox</span>", () => "<span style=\"flex:1; font-weight:600;\">Inbox</span>");
    return head(t) + `<div style="display:flex; height:${H}px;">${side}${stage}</div>` + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("S2Inbox.dc.html", inbox(S2_LIGHT));
    write("S2InboxDark.dc.html", inbox(S2_DARK));
}
if (import.meta.main)
    generate();
