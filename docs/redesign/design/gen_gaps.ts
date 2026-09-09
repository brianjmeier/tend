import { writeFileSync } from "node:fs";
import { PH,phone_bar,phone_frame,phone_prs,psection,PW,tbtn } from "./gen_mobile";
import { composer,H,pane,pane_tab,para,session_head,sidebar,trace,worker_row } from "./gen_s2";
import { chip,ci_mark,dot,FOOT,HAND,head,ibtn,icon,kbd,lookup,MONO,press,S2_DARK,S2_LIGHT,type Palette } from "./lib";
/** The gap round (handoff page 5). Screens the handoff never drew, in the
Stage 2 language: the phone pages h7 left to the ledger (Inbox, Archive,
Settings, the desk, the context ⋯ as a sheet, the intake as a form), the
terminal pane (h8), Settings and its Keyboard section, the frame words
(ledger 32) as a decidable sheet, and the desktop Archive and desk as the
references the built screens are reviewed against. Same tokens, same
pieces; every value is lib.ts's or a page-1/page-3 generator's. */
export const PLATE_H_PHONE = 36;
export function pplate(t: Palette, label: string, n: string | number, open_ = true) {
    /** h1's plate (chevron · 12px/500 sentence case · mono count) at touch height. */
    return `<div style="display:flex; align-items:center; gap:8px; height:${PLATE_H_PHONE}px; padding:0 16px; margin-top:6px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}</span>${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span></div>`;
}
export function ppress(t: Palette, label: string, kind = "quiet", icon_name: string | null = null) {
    /** The kit press at touch height (36px, 14px/500, radius 8). */
    let styles = lookup({
        "primary": `background:${t["ink"]}; color:${t["paper"]}; border:1px solid transparent;`, "quiet": `background:${t["surface"]}; color:${t["ink"]}; border:1px solid ${t["line_strong"]}; box-shadow:${t["shadow"]};`, "ghost": `background:transparent; color:${t["muted"]}; border:1px solid transparent;`, "danger": `background:transparent; color:${t["red"]}; border:1px solid ${t["line_strong"]};`
    }, kind);
    let ic = icon_name ? icon(icon_name, 15) : "";
    return `<button type="button" style="display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 14px; border-radius:8px; font-size:14px; font-weight:500; white-space:nowrap; ${styles}">${ic}${label}</button>`;
}
export function pswitch(t: Palette, on: boolean) {
    return `<span style="position:relative; display:inline-block; width:40px; height:24px; border-radius:12px; background:${on ? t["accent"] : t["line_strong"]};"><span style="position:absolute; top:2px; left:${on ? 18 : 2}px; width:20px; height:20px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>`;
}
export function prow_plain(t: Palette, left: string | number, right = "", chevron = true, height = 44, pad = 16) {
    /** A 44px settings/fact row: label · value · chevron. */
    let ch = chevron ? `<span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span>` : "";
    return `<div style="display:flex; align-items:center; gap:10px; height:${height}px; padding:0 ${pad}px; font-size:15px; color:${t["ink"]};">${left}<span style="flex:1;"></span>${right}${ch}</div>`;
}
export function pinbox_row(t: Palette, kind: string, title: string, what: string, source: string, age: string, unread = true) {
    let ic = lookup({
        "needs": ["users", t["amber"]] as const, "pr": ["git", t["amber"]] as const, "returned": ["check", t["green"]] as const, "mail": ["inbox", t["accent"]] as const, "failed": ["x", t["red"]] as const
    }, kind);
    return `<div style="display:flex; align-items:center; gap:10px; min-height:56px; padding:6px 16px 6px 14px; border-bottom:1px solid ${t["line"]};"><span style="width:6px; height:6px; flex:none; border-radius:50%; background:${unread ? t["accent"] : "transparent"};"></span><span style="color:${unread ? ic[1] : t["faint"]}; flex:none;">${icon(ic[0], 18)}</span><div style="flex:1; min-width:0;"><div style="display:flex; align-items:baseline; gap:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:14.5px; color:${unread ? t["ink"] : t["muted"]};"><span style="font-weight:${unread ? 600 : 500};">${title}</span><span style="color:${t["muted"]}; font-size:13px;">${what}</span></div><div style="font-size:12px; color:${t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${source}</div></div><span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${age}</span><span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
}
export function phone_inbox(t: Palette) {
    let bar = phone_bar(t, "Inbox", "Home", tbtn(t, "check"), "5 unread · 2 need you");
    let filters = `<div style="display:flex; align-items:center; gap:6px; height:52px; padding:0 16px;">${ppress(t, "Needs you", "ghost")}${ppress(t, "All", "quiet")}</div>`;
    let rows = pplate(t, "Today", 6) + pinbox_row(t, "needs", "deadline worker", "asks: two scopes for THE-4335 — which one?", "Workers · Extract Sprint Grooming › deadline worker", "41m") + pinbox_row(t, "pr", "#3075", "changes requested by @alanpog · conflict with main", "Pull requests · yours", "28h") + pinbox_row(t, "returned", "spike worker", "returned: the SIGTERM test went green · 2 files", "Workers · Extract Sprint Grooming › spike worker", "3h") + pinbox_row(t, "mail", "rank worker", "sent a note: the ranking needs the PR list", "Workers", "14m") + pinbox_row(t, "failed", "fix lane for #3202", "launch failed: the daemon is stopping", "Pull requests", "6h") + pinbox_row(t, "returned", "Simplify Deep-Linked Comment Selection", "returned: pushed 12 files, PR #3307 opened", "Workers", "3h", false) + pplate(t, "Earlier", 1) + pinbox_row(t, "pr", "#3129", "ADR approval gate failing — you can approve", "Pull requests · yours", "2d", false);
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden;">${filters}${rows}</div>`);
}
export function phone_archive(t: Palette) {
    let bar = phone_bar(t, "Archive", "Home", undefined, "41 archived");
    let search = `<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:15px;">${icon("search", 16)}<span style="flex:1;">Search</span></div>`;
    let row = (title: string, kind = "leaf") => `<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon(kind, 14)}</span><span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</span>${press(t, "Restore", "quiet", null, "sm")}</div>`;
    let body = search + pplate(t, "Workers", 12) + row("Fix PR #3129: registry migrations") + row("Simplify Deep-Linked Comment Selection") + row("Investigate stale worker cards") + row("Draft the ADR-053 summary") + pplate(t, "Pull requests", 26) + row("fix lane · #3129") + row("review lane · #3202") + row("fix lane · #3075") + pplate(t, "Toolwrights", 3) + row("Add the shot script") + row("Board text-fit spike") + pplate(t, "Boards · Extract Sprint Grooming", 1) + row("diagram-proof", "shapes");
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden;">${body}</div>`);
}
export function phone_settings(t: Palette) {
    let bar = phone_bar(t, "Settings", "Home");
    let val = (s: string) => `<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${s}</span>`;
    let body = pplate(t, "Appearance", "") + `<div style="display:flex; align-items:center; gap:6px; height:52px; padding:0 16px;">${ppress(t, "Light", "quiet")}${ppress(t, "Dark", "ghost")}${ppress(t, "System", "ghost")}</div>` + pplate(t, "Contexts directory", "") + prow_plain(t, `<span style="font-family:${MONO}; font-size:13px; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">~/.config/tend/contexts</span>`) + pplate(t, "Phone", "") + prow_plain(t, "Gateway", pswitch(t, true), false) + prow_plain(t, `<span style="display:inline-flex; align-items:center; gap:8px;">This phone ${chip(t, "connected", "green", false)}</span>`, val("paired 3d"), false) + prow_plain(t, `<span style="color:${t["muted"]};">Brian’s iPad</span>`, val("paired 12d"), false) + pplate(t, "Machines", 2) + prow_plain(t, "workers", val("dev-brian"), false) + prow_plain(t, "prs", val("dev-brian"), false) + prow_plain(t, "planner", val("dev-brian"), false) + prow_plain(t, "shells", val("dev-brian"), false) + prow_plain(t, "toolwrights", val("local"), false);
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden;">${body}</div>`);
}
export function pcomposer_verb(t: Palette, placeholder: string, verb: string) {
    /** The desk's composer on the phone: the pill, the primary press is the verb. */
    return `<div style="padding:8px 12px 10px; background:${t["paper"]}; border-top:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; min-height:48px; padding:4px 6px 4px 14px; border-radius:24px; border:1px solid ${t["line_strong"]}; background:${t["card"]};"><span style="flex:1; font-size:15px; color:${t["faint"]};">${placeholder}</span>${ibtn(t, "paperclip", 18, undefined, undefined, "width:40px; height:40px;")}<button type="button" style="display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 14px 0 10px; border:0; border-radius:18px; background:${t["ink"]}; color:${t["paper"]}; font-size:14px; font-weight:500;">${icon("bolt", 14)}${verb}</button></div></div>`;
}
export function phone_desk(t: Palette) {
    let bar = phone_bar(t, "#3075", "Pull requests", `${tbtn(t, "external")}${tbtn(t, "dots")}`, "Pull requests · yours", ["needs you", t["amber"]] as const);
    let step = (label: string, facts: string, mark = "hollow", extra = "") => `<div style="display:flex; align-items:flex-start; gap:12px; min-height:48px; padding:12px 0; border-bottom:1px solid ${t["line"]};">${dot(mark === "done" ? t["green"] : mark === "half" ? t["amber"] : t["faint"], 9, mark === "hollow", "margin-top:4px;")}<span style="width:60px; font-size:14px; font-weight:600; color:${t["ink"]};">${label}</span><span style="flex:1; font-size:13px; line-height:1.45; color:${t["muted"]};">${facts}</span>${extra}</div>`;
    let body = `<div style="flex:1; min-height:0; overflow:hidden; padding:14px 16px 0;"><div style="display:flex; flex-wrap:wrap; gap:6px;">${chip(t, "yours", "neutral", false)}${chip(t, "changes requested", "amber", false)}${chip(t, "conflict", "red", false)}${chip(t, "1 stacked", "neutral", false)}</div><h1 style="margin:10px 0 4px; font-size:17px; font-weight:600; line-height:1.3; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:13px; font-weight:400; color:${t["faint"]}; margin-right:6px;">#3075</span>feat(db): establish workspace document registry foundation</h1><div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="display:inline-grid; place-items:center; flex:none; width:20px; height:20px; border-radius:50%; background:${t["paper_deep"]}; font-family:${MONO}; font-size:9px; color:${t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation → main</div><div style="margin-top:14px;">` + step("CI", ci_mark(t, false) + " <span style=\"color:" + t["amber"] + ";\">ADR Approval Gate</span> · 11 checks green") + step("Review", "<span style=\"color:" + t["amber"] + ";\">changes requested</span> · @alanpog · 22 threads", "half") + step("Rebase", "<span style=\"color:" + t["amber"] + ";\">conflict with main</span> · 3 files") + step("Land", "auto merge", undefined, pswitch(t, false)) + "</div></div>";
    return phone_frame(t, bar + body + pcomposer_verb(t, "Message…", "Fix"));
}
export function phone_context_menu(t: Palette) {
    let base = phone_prs(t);
    let outer = `<div style="display:flex; flex-direction:column; width:${PW}px; height:${PH}px; background:${t["paper"]}; overflow:hidden;">`;
    if (!base.includes(outer))
        throw new Error("gen_mobile.phone_frame changed");
    base = base.replace(outer, () => outer.replace("display:flex;", () => "position:relative; display:flex;"));
    let row = (label: string, value: string | number = "", danger = false) => `<div style="display:flex; align-items:center; gap:12px; height:48px; padding:0 20px; font-size:15px; color:${danger ? t["red"] : t["ink"]};"><span style="flex:1;">${label}</span>${value}</div>`;
    let val = (s: string) => `<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${s}</span>`;
    let sheet = `<div style="position:absolute; inset:0; background:rgb(0 0 0 / 22%); z-index:10;"></div><div style="position:absolute; left:0; right:0; bottom:0; padding:6px 0 24px; border-radius:16px 16px 0 0; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:11;"><div style="width:36px; height:4px; margin:0 auto 6px; border-radius:2px; background:${t["line_strong"]};"></div><div style="display:flex; align-items:center; gap:8px; height:40px; padding:0 20px; font-size:13px; color:${t["muted"]};"><span style="color:${t["muted"]};">${icon("git", 15)}</span><span style="font-weight:600; color:${t["ink"]};">Pull requests</span><span>· dev-brian</span></div>` + row("Default model", val("Kimi K3 · xhigh")) + row("Machine", val("dev-brian")) + row("Reviewing", pswitch(t, false)) + row("Fixing", pswitch(t, true)) + row("Post review", val("Agent decides")) + row("Refresh") + row("Reload context", chip(t, "outdated", "amber", false)) + row("Archive all resting", val("1")) + "</div>";
    if (!base.endsWith("</div>" + FOOT))
        throw new Error("gen_mobile.phone_frame tail changed");
    return base.slice(undefined, -("</div>" + FOOT).length) + sheet + "</div>" + FOOT;
}
export function phone_intake(t: Palette) {
    let bar = `<div style="padding-top:54px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;"><button type="button" style="height:44px; padding:0 12px; border:0; background:transparent; color:${t["muted"]}; font-size:15px;">Cancel</button><div style="flex:1; text-align:center; font-size:15px; font-weight:600; color:${t["ink"]};">New worker</div><span style="width:70px;"></span></div></div>`;
    let label = (s: string) => `<div style="padding:14px 16px 5px; font-size:11.5px; font-weight:500; color:${t["muted"]};">${s}</div>`;
    let choice = (l: string, v: string, ic: string | null = null) => `<div style="display:flex; align-items:center; gap:10px; height:44px; margin:0 16px; border-bottom:1px solid ${t["line"]}; font-size:15px; color:${t["ink"]};"><span style="width:96px; color:${t["muted"]};">${l}</span>` + (ic ? `<span style="color:${t["muted"]};">${icon(ic, 14)}</span>` : "") + `<span style="flex:1;">${v}</span><span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
    let body = label("Goal") + `<div style="margin:0 16px; min-height:120px; padding:10px 12px; border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; font-size:15px; line-height:1.5; color:${t["ink"]};">Scope THE-4335 — accept net-new Deadline notifications. Keep it small; ask before touching RLS.<span style="display:inline-block; width:1px; height:17px; background:${t["ink"]}; vertical-align:-3px;"></span></div>` + `<div style="height:10px;"></div>` + choice("Repository", "monorepo", "git") + choice("Branch", "main · fresh clone") + choice("Model", "Kimi K3 · xhigh") + choice("Where", "dev-brian") + `<div style="padding:24px 16px 0;"><button type="button" style="display:inline-flex; align-items:center; justify-content:center; gap:8px; width:100%; height:48px; border:0; border-radius:12px; background:${t["ink"]}; color:${t["paper"]}; font-size:15px; font-weight:600;">${icon("bolt", 16)}Start worker</button></div>`;
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden;">${body}</div>`);
}
export function sidebar_shells(t: Palette) {
    /** The page-1 sidebar with the Shells section open on one live shell. */
    let side = sidebar(t, "");
    let closed = `<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px 0 8px; border-radius:6px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span><span style="color:${t["muted"]};">${icon("terminal", 14)}</span><span style="flex:1;">Shells</span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">dev-brian</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">0</span><span style="color:${t["faint"]};">${icon("plus", 12)}</span></div>`;
    if (!side.includes(closed))
        throw new Error("gen_s2.sidebar's Shells section changed");
    let opened = closed.replace(icon("chevron_r", 12), () => icon("chevron_d", 12)).replace(">0</span>", () => ">1</span>");
    let row = `<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; background:${t["selected"]}; font-size:12.5px; color:${t["ink"]};">${dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">zsh · ~/dev/michiadas</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">12m</span></div>`;
    return side.replace(closed, () => opened + row);
}
export function term_head(t: Palette, state: readonly [
    string,
    string
] = ["settled", "live"] as const) {
    /** session_head without the sheet toggle: a shell has no board. */
    let h = session_head(t, "zsh · ~/dev/michiadas", "Shells · dev-brian · 12m", state[0], state[1]);
    let toggle = ibtn(t, "shapes", 15, "Board · B");
    if (!h.includes(toggle))
        throw new Error("gen_s2.session_head's sheet toggle changed");
    return h.replace(toggle, () => "");
}
export function term_body(t: Palette, dim = false) {
    /** dim: the last scrollback stays, in muted/faint ink (h8: the last board dimmed). */
    let p = (s: string) => `<span style="color:${dim ? t["faint"] : t["muted"]};">${s}</span>`;
    let lines = [p("brian@dev-brian ~/dev/michiadas %") + " git status -sb", p("## claude/stage2-redesign...origin/claude/stage2-redesign [ahead 3]"), p(" M tend/ui/src/shell/Shell.tsx"), p(" M tend/ui/src/kit/rows.tsx"), p("?? tend/ui/src/sheet/"), p("brian@dev-brian ~/dev/michiadas %") + " bun test ui/", p("bun test v1.3.0 (a1b2c3d)"), p(""), p(" 412 pass"), p(" 0 fail"), p(" Ran 412 tests across 61 files. [4.21s]"), p("brian@dev-brian ~/dev/michiadas %") + (!dim ? ` <span style="display:inline-block; width:8px; height:15px; background:${t["ink"]}; vertical-align:-3px;"></span>` : "")];
    return `<div style="flex:1; min-height:0; overflow:hidden; padding:12px 20px; background:${t["paper"]}; font-family:${MONO}; font-size:12.5px; line-height:1.5; color:${dim ? t["muted"] : t["ink"]}; white-space:pre;">` + lines.join("\n") + "</div>";
}
export function banner(t: Palette, text: string, tone = "lost", retry = true, detail: string | null = null) {
    /** The kit Banner (overlays.tsx): paper-deep row, icon · sentence · Retry. */
    return `<div style="padding:6px 12px; background:${t["paper_deep"]}; border-bottom:1px solid ${t["line"]}; font-size:12.5px; color:${t["ink"]};"><div style="display:flex; align-items:center; gap:10px; min-height:24px;"><span style="color:${tone === "lost" ? t["red"] : t["amber"]};">${icon(tone === "lost" ? "x" : "clock", 14)}</span><span style="flex:1;">${text}</span>` + (retry ? press(t, "Retry", "quiet", null, "sm") : "") + "</div>" + (detail ? `<div style="margin-top:4px; padding-left:24px; font-family:${MONO}; font-size:11px; color:${t["muted"]};">${detail}</div>` : "") + "</div>";
}
export function terminal(t: Palette, lost = false) {
    let tab = pane_tab(t, "zsh · ~/dev/michiadas", "term", true, "live");
    if (lost) {
        if (!tab.includes(dot(t["green"], 6)))
            throw new Error("Design assertion failed");
        tab = tab.replace(dot(t["green"], 6), () => dot(t["red"], 6));
    }
    let strip = `<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};">${tab}${pane_tab(t, "Shells", "context", false)}${ibtn(t, "plus", 13, "New tab", undefined, "height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span><div style="display:flex; gap:1px; margin-bottom:3px;">${ibtn(t, "split", 14, "Split right", undefined, "height:26px; width:26px;")}${ibtn(t, "dots", 14, "More", undefined, "height:26px; width:26px;")}</div></div>`;
    let head_row = term_head(t, lost ? ["lost", "rest"] as const : ["settled", "live"] as const);
    if (lost) {
        if (!head_row.includes(dot(t["faint"], 7, true)))
            throw new Error("Design assertion failed");
        head_row = head_row.replace(dot(t["faint"], 7, true), () => dot(t["red"], 7));
    }
    let body = head_row + (lost ? banner(t, "attach failed · dev-brian") : "") + term_body(t, lost);
    let one = `<section style="display:flex; flex-direction:column; min-width:0; min-height:0; background:${t["surface"]}; box-shadow: inset 0 0 0 1px ${t["line_strong"]};">${strip}${body}</section>`;
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar_shells(t)}${stage}</div>` + FOOT;
}
export function plate(t: Palette, label: string, n: string | number = "", open_ = true) {
    return `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}</span>${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span></div>`;
}
export function page_head(t: Palette, title: string, sub: string | null = null, right = "") {
    return `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">${title}</div>` + (sub ? `<div style="font-size:11.5px; color:${t["muted"]};">${sub}</div>` : "") + `</div><span style="flex:1;"></span>${right}</div>`;
}
export function dswitch(t: Palette, on: boolean) {
    return `<span style="position:relative; display:inline-block; width:30px; height:18px; border-radius:9px; background:${on ? t["accent"] : t["line_strong"]};"><span style="position:absolute; top:2px; left:${on ? 14 : 2}px; width:14px; height:14px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>`;
}
export function fact_row(t: Palette, label: string, value: string | number = "", verb = "", height = 34) {
    return `<div style="display:flex; align-items:center; gap:12px; height:${height}px; padding:0 10px; border-bottom:1px solid ${t["line"]}; font-size:12.5px; color:${t["ink"]};"><span style="flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${label}</span><span style="font-family:${MONO}; font-size:11px; color:${t["muted"]};">${value}</span>${verb}</div>`;
}
export function qr(t: Palette, size = 72) {
    let cells = Array.from({ length: Math.max(0, Math.ceil((12 - 0) / 1)) }, (_, i) => 0 + i * 1).flatMap((y) => Array.from({ length: Math.max(0, Math.ceil((12 - 0) / 1)) }, (_, i) => 0 + i * 1).filter((x) => (x * 7 + y * 13 + x * y) % 5 < 2 || x < 3 && y < 3 || x > 8 && y < 3 || x < 3 && y > 8).map((x) => `<rect x="${x * 6}" y="${y * 6}" width="6" height="6"/>`)).join("");
    return `<svg width="${size}" height="${size}" viewBox="0 0 72 72" fill="${t["ink"]}" style="display:block; flex:none; border-radius:4px; background:#fff; padding:2px; box-sizing:border-box;">${cells}</svg>`;
}
export function settings_body(t: Palette) {
    return plate(t, "Appearance") + `<div style="display:flex; gap:4px; padding:4px 10px;">${press(t, "Light", "quiet")}${press(t, "Dark", "ghost")}${press(t, "System", "ghost")}</div>` + plate(t, "Contexts directory") + `<div style="padding:4px 10px;"><div style="display:flex; align-items:center; width:520px; height:28px; padding:0 10px; border-radius:6px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; font-family:${MONO}; font-size:11.5px; color:${t["ink"]};">/Users/brian/.config/tend/contexts</div></div>` + plate(t, "Phone") + fact_row(t, "Gateway", "tend.local:7420", dswitch(t, true)) + `<div style="display:flex; align-items:center; gap:12px; padding:8px 10px; border-bottom:1px solid ${t["line"]};"><span style="flex:1; font-size:12.5px; color:${t["ink"]};">Pairing code</span><span style="font-family:${MONO}; font-size:15px; letter-spacing:.12em; color:${t["ink"]};">4F2K-9QW1</span>${press(t, "New code", "quiet", null, "sm")}${qr(t)}</div>` + fact_row(t, `<span style="display:inline-flex; align-items:center; gap:8px;">Brian’s iPhone ${chip(t, "connected", "green", false)}</span>`, "paired 3d", press(t, "Revoke", "ghost", null, "sm")) + fact_row(t, `<span style="color:${t["muted"]};">Brian’s iPad</span>`, "paired 12d", press(t, "Revoke", "ghost", null, "sm")) + plate(t, "Machines", 2) + fact_row(t, "workers", "dev-brian") + fact_row(t, "prs", "dev-brian") + fact_row(t, "planner", "dev-brian", press(t, "Release", "quiet", null, "sm")) + fact_row(t, "shells", "dev-brian") + fact_row(t, "toolwrights", "local");
}
export const KEYS = {
    "Shell": [
        ["⌘K", "Jump to…"] as const,
        ["⌘B", "Sidebar"] as const,
        ["⌘\\", "Split right"] as const,
        ["⌘⇧\\", "Split down"] as const,
        ["⌘W", "Close tab"] as const,
        ["⌘1…9", "Focus pane"] as const,
        ["⌘⇧]", "Next tab"] as const,
        ["⌘⇧[", "Previous tab"] as const,
        ["⌘↵", "Open beside"] as const,
        ["⌘E", "Archive"] as const
    ], "Session": [
        ["R", "Rename"] as const,
        ["B", "Board"] as const,
        ["⌘⇧B", "Board, from anywhere"] as const,
        ["↑ ↓", "Move between option cards"] as const,
        ["↵", "Answer the card"] as const,
        ["A B C", "Jump to a card"] as const,
        ["Esc", "Abort the run · close a menu"] as const
    ], "Sheet": [
        ["V", "Select"] as const,
        ["H", "Hand"] as const,
        ["S", "Smart draw"] as const,
        ["R", "Rectangle"] as const,
        ["D", "Diamond"] as const,
        ["O", "Ellipse"] as const,
        ["A", "Arrow"] as const,
        ["L", "Line"] as const,
        ["P", "Pencil"] as const,
        ["T", "Text"] as const,
        ["E", "Eraser"] as const,
        ["C", "Colour"] as const,
        ["Esc", "Clear the selection"] as const,
        ["⌘A", "Select all"] as const,
        ["⌫", "Delete"] as const,
        ["⌘D", "Duplicate"] as const,
        ["⌘Z · ⌘⇧Z", "Undo · redo"] as const,
        ["Space + drag", "Pan"] as const,
        ["⌘ + wheel", "Zoom"] as const
    ], "Composer": [
        ["↵", "Send"] as const,
        ["⇧↵", "New line"] as const,
        ["⌘↵", "Follow-up"] as const,
        ["Tab", "Queue while a run is live"] as const,
        ["⌥↑ ⌥↓", "Thinking level"] as const,
        ["⌘S", "Stash"] as const,
        ["Esc", "Abort"] as const,
        ["/", "Commands"] as const
    ]
};
export function keyboard_body(t: Palette) {
    let row = (k: string, w: string) => `<div style="display:flex; align-items:center; gap:12px; height:28px; padding:0 10px; font-size:12.5px; color:${t["ink"]};"><span style="display:inline-flex; gap:4px; width:150px; flex:none;">` + k.split(" · ").map((part) => kbd(t, part)).join("") + `</span><span style="color:${t["muted"]};">${w}</span></div>`;
    let out = "";
    for (const [group, keys] of Object.entries(KEYS)) {
        out += plate(t, group, keys.length);
        out += `<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); column-gap:24px; padding:0 0 4px;">` + keys.map(([k, w]) => row(k, w)).join("") + "</div>";
    }
    return out;
}
export function settings(t: Palette, keyboard = false) {
    let body = page_head(t, "Settings") + `<div style="padding:4px 8px;">${keyboard ? keyboard_body(t) : settings_body(t) + plate(t, "Keyboard shortcuts", 44, false)}</div>`;
    let one = pane(t, [
        ["Settings", "settings", true] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function archive(t: Palette) {
    let row = (title: string, kind = "leaf", hover = false) => `<div style="display:flex; align-items:center; gap:12px; height:38px; padding:0 8px 0 12px; border-radius:6px; border-bottom:1px solid ${t["line"]}; background:${hover ? t["hover"] : "transparent"};"><span style="color:${t["muted"]};">${icon(kind, 13)}</span><span style="flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:13px; font-weight:500; color:${t["ink"]};">${title}</span>` + (hover ? press(t, "Restore", "quiet", null, "sm") : "") + "</div>";
    let search = `<div style="display:flex; align-items:center; gap:6px; width:180px; height:28px; padding:0 8px; border-radius:6px; border:1px solid ${t["line"]}; color:${t["faint"]}; font-size:12px;">${icon("search", 13)} Search</div>`;
    let body = page_head(t, "Archive", "41 archived", search) + `<div style="padding:4px 8px;">` + plate(t, "Workers", 12) + row("Fix PR #3129: registry migrations", undefined, true) + row("Simplify Deep-Linked Comment Selection") + row("Investigate stale worker cards") + row("Draft the ADR-053 summary") + plate(t, "Pull requests", 26) + row("fix lane · #3129") + row("review lane · #3202") + row("fix lane · #3075") + plate(t, "Toolwrights", 3) + row("Add the shot script") + row("Board text-fit spike") + plate(t, "Boards · Extract Sprint Grooming", 1) + row("diagram-proof", "shapes") + "</div>";
    let one = pane(t, [
        ["Archive", "archive", true] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function desk(t: Palette) {
    let step = (label: string, facts: string, mark = "hollow", extra = "") => `<div style="display:flex; align-items:baseline; gap:12px; padding:7px 0; border-bottom:1px solid ${t["line"]};">${dot(mark === "done" ? t["green"] : mark === "half" ? t["amber"] : t["faint"], 9, mark === "hollow", "position:relative; top:1px;")}<span style="width:64px; font-size:13px; font-weight:600; color:${t["ink"]};">${label}</span><span style="flex:1; font-size:12.5px; color:${t["muted"]}; line-height:1.4;">${facts}</span>${extra}</div>`;
    let crumb = `<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]};"><span style="font-weight:600; color:${t["ink"]};">Pull requests</span><span style="color:${t["faint"]};">›</span><span style="font-family:${MONO};">#3075</span></div>`;
    let right = `<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["amber"], 7)} needs you</span>${press(t, "GitHub", "quiet", "external", "sm")}${press(t, "Watch", "quiet", null, "sm")}${ibtn(t, "split", 15, "Split right")}${ibtn(t, "dots", 15, "More")}`;
    let header = `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};">${crumb}<span style="flex:1;"></span>${right}</div>`;
    let body = `<div style="flex:1; min-height:0; overflow:hidden; display:flex; flex-direction:column;"><div style="width:800px; max-width:100%; padding:26px 20px 0;"><div style="display:flex; align-items:center; gap:8px;">${chip(t, "yours", "neutral", false)}${chip(t, "changes requested", "amber", false)}${chip(t, "conflict", "red", false)}${chip(t, "1 stacked", "neutral", false)}</div><h1 style="margin:10px 0 4px; font-size:21px; font-weight:600; line-height:1.3; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:15px; font-weight:400; color:${t["faint"]}; margin-right:8px;">#3075</span>feat(db): establish workspace document registry foundation</h1><div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]};"><span style="display:inline-grid; place-items:center; width:20px; height:20px; border-radius:50%; background:${t["paper_deep"]}; font-family:${MONO}; font-size:9px; color:${t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation-workspace-document-registry → main</div><div style="margin-top:22px;">` + step("CI", ci_mark(t, false) + " <span style=\"color:" + t["amber"] + ";\">ADR Approval Gate</span> · 11 checks green") + step("Review", "<span style=\"color:" + t["amber"] + ";\">changes requested</span> · @alanpog · 22 threads", "half") + step("Rebase", "<span style=\"color:" + t["amber"] + ";\">conflict with main</span> · 3 files") + step("Land", "auto merge", undefined, dswitch(t, false)) + `</div></div><div style="margin-top:auto; width:800px; max-width:100%; padding:8px 20px 6px;"><div style="border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; box-shadow:${t["shadow"]};"><div style="padding:10px 12px 2px; font-size:13.5px; color:${t["faint"]};">Message…</div><div style="display:flex; align-items:center; gap:2px; padding:4px 6px 6px;">${ibtn(t, "paperclip", 14)}${press(t, "Kimi K3", "ghost", null, "sm")}${press(t, "xhigh", "ghost", null, "sm")}<span style="flex:1;"></span>${press(t, "Fix", "primary", "bolt", "sm")}</div></div><div style="display:flex; align-items:center; gap:10px; padding:5px 6px 0; font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${dot(t["amber"], 6)} needs you<span>28h</span></div></div></div>`;
    let one = pane(t, [
        ["#3075", "desk", true, "needs"] as const,
        ["Pull requests", "prs", false] as const
    ], header + body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "pr3075")}${stage}</div>` + FOOT;
}
export const FRAMES = [
    ["provisioning", true, "provisioning", "setting up", "first start", "cloning the contexts home", "none — it finishes on its own"] as const,
    ["reconnecting", true, "reconnecting", "reconnecting", "reaching dev-brian", "ssh: retry 3 of 5", "none — it retries on its own"] as const,
    ["context-unavailable", false, "unreachable", "offline", "can’t reach dev-brian", "ssh: connection timed out", "Retry (host.retry)"] as const,
    ["duplicate-id", false, "duplicate", "declared twice", "two folders, one name", "workers · ~/contexts/workers, ~/old/workers", "Retry after you move one"] as const,
    ["loop-failing", false, "failing", "poll failing", "stale · 4m", "gh: timeout after 20s", "Retry (host.retry)"] as const,
    ["reload-failing", false, "build failed", "won’t build", "code error", "view.tsx:41 — no matching export", "Reload (host.reload) when a version is pending, else Retry"] as const
];
export function frame_words(t: Palette) {
    let Wt = 1240;
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let side_snip = (word: string, busy: boolean) => `<div style="width:244px; padding:6px 8px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px;"><div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span><span style="color:${t["muted"]};">${icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">dev-brian</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">6</span><span style="color:${t["faint"]};">${icon("plus", 12)}</span></div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:${t["muted"]};">${busy ? dot(t["muted"], 6, true) : dot(t["red"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${word}</span>` + (busy ? "" : press(t, "Retry", "ghost", null, "sm")) + `</div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:${t["ink"]}; opacity:${!busy ? ".5" : "1"};">${dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming Action Items</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">2h</span></div></div>`;
    let ban = (word: string, busy: boolean, detail: string) => `<div style="width:560px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["surface"]};">${banner(t, `${word} · ${detail}`, busy ? "warn" : "lost", !busy)}</div>`;
    let word_cell = (w: string, on = false) => `<div style="display:flex; align-items:center; gap:6px; height:28px; padding:0 8px; border-radius:6px; font-size:12.5px; color:${t["ink"]}; ${on ? "background:" + t["selected"] + ";" : ""}">${w}</div>`;
    let rows = "";
    for (const [kind, busy, a, b, c, detail, retry] of FRAMES) {
        rows += `<div style="display:grid; grid-template-columns:150px 244px 560px 1fr; gap:16px; align-items:start; padding:12px 0; border-top:1px solid ${t["line"]};"><div><div style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${kind}</div><div style="margin-top:6px; font-size:11.5px; color:${t["muted"]};">Retry: ${retry}</div></div>${side_snip(a, busy)}${ban(a, busy, detail)}<div style="display:flex; flex-direction:column; gap:2px;">` + word_cell(`<span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]}; width:14px;">A</span>${a}`, true) + word_cell(`<span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]}; width:14px;">B</span>${b}`) + word_cell(`<span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]}; width:14px;">C</span>${c}`) + "</div></div>";
    }
    let head_row = `<div style="display:grid; grid-template-columns:150px 244px 560px 1fr; gap:16px; padding-bottom:8px;">${eyebrow("wire kind · Retry rule")}${eyebrow("sidebar — the frame row under the section")}${eyebrow("page banner (kit Banner)")}${eyebrow("the word — A today · B · C")}</div>`;
    let legend = `<div style="display:flex; gap:18px; align-items:center; font-size:12px; color:${t["muted"]};"><span style="display:inline-flex; align-items:center; gap:6px;">${dot(t["muted"], 7, true)} busy (pulses) — no Retry</span><span style="display:inline-flex; align-items:center; gap:6px;">${dot(t["red"], 7)} lost — Retry</span><span style="display:inline-flex; align-items:center; gap:6px;">${chip(t, "outdated", "amber", false)} pending version on the section header — Retry reads Reload</span><span style="display:inline-flex; align-items:center; gap:6px;">rows under a lost frame: muted (h8)</span></div>`;
    let body = `<div style="display:flex; flex-direction:column; gap:12px; padding:28px; width:${Wt}px;">${eyebrow("Frame words — the machine state of a context (ledger 32)")}${legend}${head_row}${rows}</div>`;
    return head(t) + body + FOOT;
}
export const INSET = 38;
export function lights(t: Palette) {
    return ([14, 37, 60] as const).map((x) => `<span style="position:absolute; top:12px; left:${x}px; width:14px; height:14px; border-radius:50%; border:1px solid ${t["line_strong"]};"></span>`).join("");
}
export function wordmark(t: Palette, size = 22) {
    return `<span style="font-family:${HAND}; font-size:${size}px; font-weight:600; line-height:1; color:${t["ink"]};">Tend</span>`;
}
export function leaf_as_t(t: Palette, size = 22) {
    /** B: the leaf stands where the T stands — the stem is the T's stroke. */
    return `<span style="display:inline-flex; align-items:flex-end; gap:0; color:${t["ink"]};">${icon("leaf", Math.round(size * 1.05), 1.9, "margin-bottom:-2px; margin-right:-3px;")}<span style="font-family:${HAND}; font-size:${size}px; font-weight:600; line-height:1;">end</span></span>`;
}
export function mark_sidebar(t: Palette, option: string) {
    let marks: Record<string, string> = {
        "A": `<span style="color:${t["ink"]};">${icon("leaf", 18, 1.75)}</span>${wordmark(t)}`, "B": leaf_as_t(t), "C": wordmark(t), "D": wordmark(t)
    };
    return `<div style="width:244px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:${INSET}px;">${lights(t)}</div><div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;">${marks[option]}<span style="flex:1;"></span>${ibtn(t, "panel_left", 15, "Collapse")}</div><div style="margin:0 8px 8px; display:flex; align-items:center; gap:8px; height:30px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Jump to…</span>${kbd(t, "⌘K")}</div></div>`;
}
export function mark_rail(t: Palette, option: string) {
    let marks: Record<string, string> = {
        "A": `<span style="display:inline-flex; align-items:center; gap:2px; color:${t["ink"]};">${icon("leaf", 16, 1.75)}<span style="font-family:${HAND}; font-size:19px; font-weight:600; line-height:1;">T</span></span>`, "B": `<span style="color:${t["ink"]};">${icon("leaf", 22, 1.9)}</span>`, "C": `<span style="color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span>`, "D": `<span style="font-family:${HAND}; font-size:19px; font-weight:600; line-height:1; color:${t["ink"]};">T</span>`
    };
    return `<div style="display:flex; width:132px; height:${INSET + 96}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};"><div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:${INSET + 4}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};"><span style="display:inline-grid; place-items:center; height:28px;">${marks[option]}</span>${ibtn(t, "search", 18, undefined, undefined, "width:40px; height:40px;")}</div><div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:${INSET}px;">${lights(t)}</div><div style="position:absolute; left:0; right:0; top:${INSET}px; height:40px; border-bottom:1px solid ${t["line"]};"></div></div></div>`;
}
export function mark_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let rows = [
        ["A", "leaf + wordmark", "the app icon's leaf (18px, ink, 1.75 stroke) before the Caveat wordmark; rail = leaf + T"] as const,
        ["B", "the T is the leaf", "the leaf stands in the T's place, its stem the T's stroke; rail = the leaf alone (it is the T)"] as const,
        ["C", "leaf in the rail, wordmark in the sidebar", "the sidebar keeps the drawn wordmark; the rail's T becomes the leaf"] as const,
        ["D", "wordmark alone", "page 1 as drawn: Caveat 'Tend' 22px in the sidebar, T 19px in the rail; the leaf lives only in the app icon and the loader"] as const
    ];
    let body = rows.map(([k, title, note]) => `<div style="display:grid; grid-template-columns:200px 244px 132px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid ${t["line"]};"><div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${k}</span>${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${mark_sidebar(t, k)}${mark_rail(t, k)}<div style="display:flex; align-items:center; gap:14px; height:44px;"><span style="display:inline-grid; place-items:center; width:44px; height:44px; border-radius:10px; background:${t["paper"]}; border:1px solid ${t["line"]}; color:${t["ink"]};">${icon("leaf", 26, 1.7)}</span><span style="font-size:11.5px; color:${t["faint"]};">the app icon (icon-source.svg)</span></div></div>`).join("");
    let head_row = `<div style="display:grid; grid-template-columns:200px 244px 132px 1fr; gap:24px; padding-bottom:8px;">${eyebrow("option")}${eyebrow("sidebar 244 — under the 38px traffic-light inset")}${eyebrow("rail 56 — the lights overflow it")}${eyebrow("")}</div>`;
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("The mark — the leaf and the wordmark (ledger 173), ink only")}${head_row}${body}</div>` + FOOT;
}
export function mark_home_sidebar(t: Palette, variant: string) {
    /** The 244px sidebar top: inset · brand row · Jump to · the nav rows the variant keeps. */
    let chip5 = chip(t, "5", "accent");
    let active = variant === "A";
    let brand = `<div style="display:flex; align-items:center; gap:8px; height:44px; margin:0 8px; padding:0 4px 0 10px; border-radius:6px; background:${active ? t["selected"] : "transparent"};"><span style="color:${t["ink"]};">${icon("leaf", 18, 1.75)}</span>${wordmark(t)}<span style="flex:1;"></span>` + ((["A", "B"] as const).some(item => item === variant) ? chip5 : "") + `${ibtn(t, "panel_left", 15, "Collapse")}</div>`;
    if (variant === "C") {
        brand = brand.replace(icon("leaf", 18, 1.75), () => `<span style="position:relative; display:inline-flex;">${icon("leaf", 18, 1.75)}<span style="position:absolute; top:-2px; right:-3px; width:7px; height:7px; border-radius:50%; background:${t["accent"]}; box-shadow:0 0 0 2px ${t["paper_deep"]};"></span></span>`);
    }
    let nav_row = (ic: string, label: string, extra = "") => `<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon(ic, 14)}</span><span style="flex:1;">${label}</span>${extra}</div>`;
    let rows = lookup({
        "A": nav_row("map", "Home"), "B": "", "C": nav_row("map", "Home"), "D": nav_row("inbox", "Inbox", chip5) + nav_row("map", "Home")
    }, variant);
    let search = `<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Jump to…</span>${kbd(t, "⌘K")}</div>`;
    let section = `<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span><span style="color:${t["muted"]};">${icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">dev-brian</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">6</span><span style="color:${t["faint"]};">${icon("plus", 12)}</span></div>`;
    return `<div style="width:244px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:${INSET}px;">${lights(t)}</div>${brand}<div style="padding:0 8px 8px;">${search}${rows}${section}</div></div>`;
}
export function mark_home_rail(t: Palette, variant: string) {
    let mark = `<span style="display:inline-flex; align-items:center; gap:2px; color:${t["ink"]};">${icon("leaf", 16, 1.75)}<span style="font-family:${HAND}; font-size:19px; font-weight:600; line-height:1;">T</span></span>`;
    let unread = variant !== "D" ? `<span style="position:absolute; top:4px; right:6px; width:7px; height:7px; border-radius:50%; background:${t["accent"]};"></span>` : "";
    let active = variant === "A" ? `background:${t["selected"]};` : "";
    let cell = (ic: string, dot_ = false, on = false) => `<span style="position:relative; display:inline-flex;">${ibtn(t, ic, 18, undefined, on, "width:40px; height:40px;")}` + (dot_ ? `<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:${t["accent"]};"></span>` : "") + "</span>";
    let rows = lookup({
        "A": cell("map"), "B": "", "C": cell("map"), "D": cell("inbox", true) + cell("map")
    }, variant);
    return `<div style="display:flex; width:132px; height:${INSET + 176}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};"><div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:${INSET + 4}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};"><span style="position:relative; display:inline-grid; place-items:center; width:40px; height:32px; border-radius:6px; ${active}">${mark}${unread}</span>${ibtn(t, "search", 18, undefined, undefined, "width:40px; height:40px;")}<span style="width:24px; height:1px; margin:4px 0; background:${t["line"]};"></span>${rows}</div><div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:${INSET}px;">${lights(t)}</div><div style="position:absolute; left:0; right:0; top:${INSET}px; height:40px; border-bottom:1px solid ${t["line"]};"></div></div></div>`;
}
export function mark_home_phone(t: Palette, variant: string) {
    let chip5 = chip(t, "5", "accent");
    let mark = `<span style="display:inline-flex; align-items:center; gap:6px; padding-left:16px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}${wordmark(t)}` + (variant !== "D" ? chip5 : "") + "</span>";
    let bar = `<div style="padding-top:54px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;">${mark}<span style="flex:1;"></span>${tbtn(t, "archive")}${tbtn(t, "settings")}</div></div>`;
    let search = `<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:15px;">${icon("search", 16)}<span style="flex:1;">Jump to…</span></div>`;
    let inbox = variant === "D" ? `<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>${chip5}<span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>` : "";
    return `<div style="width:390px; background:${t["paper"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;">${bar}${search}${inbox}` + psection(t, "Workers", 6, "dev-brian", "users") + "</div>";
}
export function mark_home_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let rows = [
        ["A", "the mark IS the Inbox entry", "the brand row behaves as the Inbox row: unread chip at its end, the row's wash while the Inbox is open; the Inbox row goes, Home stays; rail = unread dot on the mark; phone = chip beside the wordmark, no Inbox row"] as const,
        ["B", "the mark = Home, and Home = the Inbox", "one entry: the mark opens the Inbox page; the Home row goes too — the saved layout lives in ⌘K only ('Home layout'); rail = mark + search, nothing else above the contexts"] as const,
        ["C", "the mark opens the Inbox, Home stays", "the mark stays a wordmark (no row wash); unread = a 7px accent dot on the leaf; no Inbox row; the Home row keeps the saved layout"] as const,
        ["D", "as today — the mark is inert", "Inbox row (chip) and Home row under Jump to; rail = Inbox icon with the dot + Home; phone = the Inbox row"] as const
    ];
    let body = rows.map(([k, title, note]) => `<div style="display:grid; grid-template-columns:200px 244px 132px 390px; gap:24px; align-items:start; padding:14px 0; border-top:1px solid ${t["line"]};"><div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${k}</span>${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${mark_home_sidebar(t, k)}${mark_home_rail(t, k)}${mark_home_phone(t, k)}</div>`).join("");
    let head_row = `<div style="display:grid; grid-template-columns:200px 244px 132px 390px; gap:24px; padding-bottom:8px;">${eyebrow("variant (drawn with G14 A: leaf + wordmark)")}${eyebrow("sidebar 244")}${eyebrow("rail 56")}${eyebrow("phone top bar + the list under it")}</div>`;
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("The mark as Home — what clicking Tend does (ledger 176)")}${head_row}${body}</div>` + FOOT;
}
export const OPEN_ICON_X = 42;
export function rail_cells(t: Palette, w: number, leaf_top: number, guide = true, extra_top = 0) {
    /** A rail column w px wide: the leaf, search, Inbox (dot), Home, two contexts; a dashed guide at the open sidebar's icon column. */
    let cell = (ic: string, dot_ = false, active = false) => `<span style="position:relative; display:inline-flex;">${ibtn(t, ic, 18, undefined, active, "width:40px; height:40px;")}` + (dot_ ? `<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:${t["accent"]};"></span>` : "") + "</span>";
    let g = guide ? `<span style="position:absolute; top:0; bottom:0; left:${OPEN_ICON_X}px; border-left:1px dashed ${t["accent"]}; opacity:.6;"></span>` : "";
    return `<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:${w}px; flex:none; padding-top:${leaf_top}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};">${g}<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span>${cell("search")}<span style="width:24px; height:1px; margin:4px 0; background:${t["line"]};"></span>${cell("inbox", true)}${cell("map")}${cell("users", undefined, true)}${cell("git")}</div>`;
}
export function rail_lights_row(t: Palette, option: string) {
    /** Rail top + the first pane's tab strip beside it, at real size; 420×230. */
    let tab = pane_tab(t, "Extract Sprint Grooming…", "session", true, "live");
    let strip = (left: string | number, top = 0) => `<div style="position:absolute; left:${left}px; right:0; top:${top}px; display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};">${tab}${ibtn(t, "plus", 13, undefined, undefined, "height:26px; width:26px; margin-bottom:3px;")}</div><div style="position:absolute; left:${left}px; right:0; top:${top + 40}px; height:50px; border-bottom:1px solid ${t["line"]}; background:${t["surface"]};"></div>`;
    let body = "";
    if (option === "A") {
        body = rail_cells(t, 84, INSET + 4) + `<div style="position:relative; flex:1;">${strip(0)}</div>` + `<div style="position:absolute; left:0; top:0; width:84px; height:${INSET}px;">${lights(t)}</div>`;
    }
    else {
        if (option === "B") {
            body = `<div style="position:absolute; left:0; right:0; top:0; height:${INSET}px; background:${t["paper_deep"]}; border-bottom:1px solid ${t["line"]};">${lights(t)}</div>` + `<div style="display:flex; flex:1; padding-top:${INSET}px;">${rail_cells(t, 56, 4)}<div style="position:relative; flex:1;">${strip(0)}</div></div>`;
        }
        else {
            if (option === "C") {
                body = rail_cells(t, 56, INSET + 4) + `<div style="position:relative; flex:1;">${strip(28)}</div>` + `<div style="position:absolute; left:0; top:0; width:132px; height:${INSET}px;">${lights(t)}</div>`;
            }
            else {
                body = rail_cells(t, 56, INSET + 4).replace(`<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span>`, () => "<span style=\"height:0;\"></span>") + `<div style="position:relative; flex:1;">${strip(56)}</div>` + `<div style="position:absolute; left:0; top:0; width:112px; height:${INSET}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]}; border-bottom:1px solid ${t["line"]};">${lights(t)}<span style="position:absolute; left:82px; top:9px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span></div>`;
            }
        }
    }
    return `<div style="position:relative; display:flex; width:420px; height:230px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};">${body}</div>`;
}
export function rail_lights_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let rows = [
        ["A", "the rail widens to 84 while collapsed", "84 = the lights' 74 + 10px air; 40px cells centred → the icon column stays at x 42, the open sidebar's column (ledger 175: icons never move on collapse) ✓; the stage loses 28px in the rail state", true] as const,
        ["B", "a 38px lights strip across rail + stage", "the lights own a band over the whole window; tab strips and the leaf start under it; rail 56 → the icon column moves 42 → 28 on collapse ✗; 38px of every pane's height goes to the band", false] as const,
        ["C", "as built — 56px rail, 28px strip gutter", "the leaf under the lights, the lights overlap the first strip's start (the rejected baseline); icon column 28 ✗", false] as const,
        ["D", "a wider top cell only", "a 112px cell holds lights + leaf side by side; the rail is 56 below it and the first strip starts at 112; icon column 28 ✗; the cell's step looks like a second toolbar", false] as const
    ];
    let open_ref = `<div style="position:relative; width:244px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><span style="position:absolute; top:0; bottom:0; left:${OPEN_ICON_X}px; border-left:1px dashed ${t["accent"]}; opacity:.6;"></span><div style="position:relative; height:${INSET}px;">${lights(t)}</div><div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:${t["ink"]};">${icon("leaf", 18, 1.75)}</span>${wordmark(t)}<span style="flex:1;"></span>${ibtn(t, "panel_left", 15)}</div><div style="padding:0 8px 8px;"><div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span><span style="color:${t["muted"]};">${icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">6</span></div><div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span><span style="color:${t["muted"]};">${icon("git", 14)}</span><span style="flex:1;">Pull requests</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">12</span></div></div></div>`;
    let body = rows.map(([k, title, note, ok]) => `<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid ${t["line"]};"><div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${k}</span>${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${rail_lights_row(t, k)}<div style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${ok ? t["green"] : t["red"]};">${icon(ok ? "check" : "x", 12, 2.2)} icon column ${ok ? "stays at 42" : "moves to 28"}</div></div>`).join("");
    let head_row = `<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding-bottom:8px;">${eyebrow("option")}${eyebrow("rail top + the first pane’s tab strip, real size (dashed = the open sidebar’s icon column, x 42)")}${eyebrow("ledger 175")}</div>`;
    let ref = `<div style="display:grid; grid-template-columns:200px 420px 1fr; gap:24px; align-items:start; padding:14px 0;"><div style="font-size:12px; color:${t["muted"]};">the open sidebar, for the column</div>${open_ref}</div>`;
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("The rail and the traffic lights (g-q14 ruled: leaf alone in the rail; ledger 175)")}${head_row}${ref}${body}</div>` + FOOT;
}
export function home_sidebar(t: Palette, variant: string) {
    let chip5 = chip(t, "5", "accent");
    let brand = `<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:${t["ink"]};">${icon("leaf", 18, 1.75)}</span>${wordmark(t)}<span style="flex:1;"></span>${ibtn(t, "panel_left", 15, "Collapse")}</div>`;
    let search = `<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Jump to…</span>${kbd(t, "⌘K")}</div>`;
    let nav_row = (ic: string, label: string, extra = "") => `<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon(ic, 14)}</span><span style="flex:1;">${label}</span>${extra}</div>`;
    let inbox = nav_row("inbox", "Inbox", chip5);
    let rows = lookup({
        "A": inbox, "B": inbox, "C": inbox, "D": search + inbox + nav_row("map", "Home")
    }, variant);
    let section = `<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span><span style="color:${t["muted"]};">${icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">dev-brian</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">6</span><span style="color:${t["faint"]};">${icon("plus", 12)}</span></div>`;
    return `<div style="width:244px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:${INSET}px;">${lights(t)}</div>${brand}<div style="padding:0 8px 8px;">${rows}${section}</div></div>`;
}
export function home_rail(t: Palette, variant: string) {
    let cell = (ic: string, dot_ = false) => `<span style="position:relative; display:inline-flex;">${ibtn(t, ic, 18, undefined, undefined, "width:40px; height:40px;")}` + (dot_ ? `<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:${t["accent"]};"></span>` : "") + "</span>";
    let rows = lookup({
        "A": cell("inbox", true), "B": cell("inbox", true), "C": cell("inbox", true), "D": cell("search") + cell("inbox", true) + cell("map")
    }, variant);
    return `<div style="display:flex; width:132px; height:${INSET + 180}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};"><div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding-top:${INSET + 4}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};"><span style="display:inline-grid; place-items:center; width:40px; height:28px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span>${rows}<span style="width:24px; height:1px; margin:4px 0; background:${t["line"]};"></span>${cell("users")}${cell("git")}</div><div style="position:relative; flex:1;"><div style="position:absolute; left:-56px; top:0; width:132px; height:${INSET}px;">${lights(t)}</div><div style="position:absolute; left:0; right:0; top:${INSET}px; height:40px; border-bottom:1px solid ${t["line"]};"></div></div></div>`;
}
export function home_phone(t: Palette, variant: string) {
    let chip5 = chip(t, "5", "accent");
    let bar = `<div style="padding-top:54px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;"><span style="display:inline-flex; align-items:center; gap:6px; padding-left:16px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}${wordmark(t)}</span><span style="flex:1;"></span>` + ((["B"] as const).some(item => item === variant) ? tbtn(t, "search") : "") + `${tbtn(t, "archive")}${tbtn(t, "settings")}</div></div>`;
    let search = variant === "D" ? `<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:15px;">${icon("search", 16)}<span style="flex:1;">Jump to…</span></div>` : "";
    let inbox = `<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>${chip5}<span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
    return `<div style="width:390px; background:${t["paper"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;">${bar}${search}${inbox}${psection(t, "Workers", 6, "dev-brian", "users")}</div>`;
}
export function home_result(t: Palette, variant: string) {
    /** What the mark's click shows, as a 300px pane sketch. */
    let tabrow = (label: string, ic: string) => `<div style="display:flex; align-items:flex-end; gap:2px; height:32px; padding:6px 6px 0; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:6px; height:26px; padding:0 8px; border-radius:6px 6px 0 0; border:1px solid ${t["line"]}; border-bottom-color:${t["surface"]}; background:${t["surface"]}; font-size:11.5px; font-weight:500; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon(ic, 12)}</span>${label}</div></div>`;
    let prow_ = (ic: string, l: string, s = "") => `<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 8px; font-size:11.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon(ic, 12)}</span><span>${l}</span><span style="color:${t["faint"]}; font-size:10.5px;">${s}</span></div>`;
    let eyebrow = (s: string) => `<div style="padding:6px 8px 2px; font-size:9.5px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["faint"]};">${s}</div>`;
    let field = `<div style="display:flex; align-items:center; gap:8px; height:34px; margin:8px; padding:0 10px; border-radius:8px; border:1px solid ${t["line_strong"]}; background:${t["surface"]}; font-size:12.5px; color:${t["faint"]};">${icon("search", 13)} Jump to…</div>`;
    let inner = "";
    if (variant === "A") {
        inner = tabrow("Jump to", "search") + field + eyebrow("Actions") + prow_("plus", "New worker…", "Workers") + eyebrow("Sessions") + prow_("leaf", "Assess Deadline…", "needs you") + eyebrow("Pull requests") + prow_("git", "#3075 workspace…", "yours");
    }
    else {
        if (variant === "B") {
            inner = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; height:100%; padding:4px; background:${t["paper"]};">` + [
                ["Workers", "users"] as const,
                ["Pull requests", "git"] as const
            ].map(([l, ic]) => `<div style="display:flex; flex-direction:column; border:1px solid ${t["line"]}; border-radius:6px; background:${t["surface"]}; overflow:hidden;">${tabrow(l, ic)}<div style="padding:6px 8px; font-size:11.5px; font-weight:600; color:${t["ink"]};">${l}</div></div>`).join("") + "</div>";
        }
        else {
            if (variant === "C") {
                inner = tabrow("Home", "leaf") + field + `<div style="display:grid; grid-template-columns:1fr 1fr; padding:0 4px;"><div>${eyebrow("Actions")}${prow_("plus", "New worker…")}${prow_("terminal", "Open shell…")}</div><div>${eyebrow("Sessions")}${prow_("leaf", "Assess Deadline…")}${prow_("leaf", "Extract Sprint…")}</div><div>${eyebrow("Pull requests")}${prow_("git", "#3075 workspace…")}</div><div>${eyebrow("Contexts")}${prow_("users", "Workers", "6")}</div></div>`;
            }
            else {
                inner = `<div style="display:grid; place-items:center; height:100%; font-size:11.5px; color:${t["faint"]};">nothing — the mark is inert</div>`;
            }
        }
    }
    return `<div style="width:300px; height:${INSET + 180}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["surface"]};">${inner}</div>`;
}
export function home_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let rows = [
        ["A", "the mark = Jump to, as a page", "click the mark → the palette opens as a PAGE tab in the focused pane (input + sections); ⌘K opens the same thing as the overlay; the sidebar's Jump to row and the Home row go; the saved layout = ⌘K 'Home layout'"] as const,
        ["B", "the mark = Home (the saved layout); the palette is ⌘K only", "no search row in the sidebar or the rail; the Home row goes (the mark is Home); the phone keeps a search press in the bar (no ⌘K there)"] as const,
        ["C", "Home = the palette's sections as a page", "one 'Jump to' surface: a Home page with the input at the top and Actions · Sessions · Pull requests · Plans · Contexts laid out in columns; reached by the mark (and ⌘K as the overlay); the Home row goes; the saved layout = ⌘K 'Home layout'"] as const,
        ["D", "as today", "Jump to row · Inbox · Home rows; rail = search · Inbox · Home; the phone list starts with the search field; the mark is inert"] as const
    ];
    let body = rows.map(([k, title, note]) => `<div style="display:grid; grid-template-columns:180px 244px 132px 300px 390px; gap:20px; align-items:start; padding:14px 0; border-top:1px solid ${t["line"]};"><div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${k}</span>${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${home_sidebar(t, k)}${home_rail(t, k)}${home_result(t, k)}${home_phone(t, k)}</div>`).join("");
    let head_row = `<div style="display:grid; grid-template-columns:180px 244px 132px 300px 390px; gap:20px; padding-bottom:8px;">${eyebrow("variant")}${eyebrow("sidebar 244")}${eyebrow("rail 56")}${eyebrow("what the mark’s click shows")}${eyebrow("phone top bar + the list")}</div>`;
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1380px;">${eyebrow("Home = Jump to — one way to jump (g-q16 ruled: the Inbox stays; the mark = leaf + wordmark)")}${head_row}${body}</div>` + FOOT;
}
export function mswitch(t: Palette, on: boolean, disabled = false) {
    return `<span style="position:relative; display:inline-block; width:26px; height:16px; border-radius:8px; background:${on ? t["accent"] : t["line_strong"]}; ${disabled ? "opacity:.4;" : ""}"><span style="position:absolute; top:2px; left:${on ? 12 : 2}px; width:12px; height:12px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgb(0 0 0 / 20%);"></span></span>`;
}
export function mrow(t: Palette, label: string, right = "", hover = false, focus = false, disabled = false, danger = false) {
    let ring = focus ? `box-shadow:0 0 0 2px ${t["accent"]};` : "";
    return `<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${danger ? t["red"] : t["ink"]}; background:${hover ? t["hover"] : "transparent"}; ${ring} ${disabled ? "opacity:.4;" : ""}"><span>${label}</span>${right}</div>`;
}
export function menu_box(t: Palette, rows: string, w = 236, bg: string | null = null) {
    return `<div style="width:${w}px; padding:4px; border-radius:8px; background:${bg || t["surface"]}; box-shadow:${t["pop"]};">${rows}</div>`;
}
export function menu_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let cap = (html: string, name: string) => `<div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">${html}<span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">${name}</span></div>`;
    let val = (s: string) => `<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${s}</span>`;
    let choice_right = (s: string) => `<span style="display:inline-flex; align-items:center; gap:6px;">${val(s)}<span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span></span>`;
    let states = `<div style="display:flex; gap:16px; flex-wrap:wrap;">` + [
        [false, false, false, false, "off"] as const,
        [true, false, false, false, "on"] as const,
        [true, true, false, false, "hover · click toggles, the menu stays"] as const,
        [false, false, true, false, "focus ring (:focus-visible)"] as const,
        [true, false, false, true, "disabled 40% · reason as tooltip"] as const
    ].map(([on, h, f, dis, n]) => cap(menu_box(t, mrow(t, "Fixing", mswitch(t, on, dis), h, f, dis)), n)).join("") + "</div>";
    let radio = (l: string, on: boolean) => `<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 10px 0 22px; border-radius:5px; font-size:12.5px; color:${t["ink"]};">${dot(on ? t["accent"] : t["line_strong"], 12, !on)}<span>${l}</span></div>`;
    let check_row = (l: string, on: boolean) => `<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${t["ink"]}; ${on ? "background:" + t["hover"] + ";" : ""}"><span>${l}</span>` + (on ? `<span style="color:${t["ink"]};">${icon("check", 13, 2.2)}</span>` : "") + "</div>";
    let submenu = menu_box(t, check_row("Agent decides", false) + check_row("Auto post", false) + check_row("Ask me", true), 180, t["card"]);
    let choice = `<div style="display:flex; gap:16px; flex-wrap:wrap; align-items:flex-start;">` + cap(menu_box(t, mrow(t, "Post review", choice_right("Ask me"))), "choice row · label · value · chevron") + cap(`<div style="display:flex; gap:4px; align-items:flex-start;">${menu_box(t, mrow(t, "Post review", choice_right("Ask me"), true))}${submenu}</div>`, "RULED (a): submenu 180 · padding 4 · radius 8 · card · pop shadow; rows 28 · 0 10px · radius 5 · 12.5 ink; current = 4% wash + check 13/2.2") + cap(menu_box(t, mrow(t, "Post review", `<span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>`) + radio("Agent decides", false) + radio("Auto post", false) + radio("Ask me", true)), "(b) inline radio group · opens in place") + "</div>";
    let full = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Reviewing", mswitch(t, false)) + mrow(t, "Fixing", mswitch(t, true)) + mrow(t, "Post review", choice_right("Ask me")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")));
    let adrift = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Release from dev-brian", val("→ local")) + mrow(t, "Reviewing", mswitch(t, false)) + mrow(t, "Fixing", mswitch(t, true)) + mrow(t, "Post review", choice_right("Ask me")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")));
    let old = menu_box(t, mrow(t, "Default model", val("Kimi K3 · xhigh")) + mrow(t, "Machine", val("dev-brian"), undefined, undefined, true) + mrow(t, "Reviewing", val("off")) + mrow(t, "Fixing", val("on")) + mrow(t, "Post review", val("agent-choice")) + mrow(t, "Refresh") + mrow(t, "Archive all resting", val("6")) + mrow(t, "Close tab", kbd(t, "⌘W")));
    let menus = `<div style="display:flex; gap:24px; flex-wrap:wrap; align-items:flex-start;">` + cap(full, "the prs ⋯ as it reads (236px): verbs only — the machine lives in the header subtitle") + cap(adrift, "adrift: the machine returns as a verb row") + cap(old, "as built (for contrast): a mono fact, an inert row") + "</div>";
    let body = `<div style="display:flex; flex-direction:column; gap:22px; padding:28px; width:1100px;">${eyebrow("Menu switch + choice rows (ledger notes 3): a menu row is a verb; a fact without a verb never sits in a menu")}${eyebrow("1 · switch row — label · 26×16 switch (accent track on, line-strong off, 12px knob); click toggles in place, the menu stays open")}${states}${eyebrow("2 · choice row — Post review: Agent decides · Auto post · Ask me; choosing keeps the menu open")}${choice}${eyebrow("3 · the Pull requests ⋯")}${menus}</div>`;
    return head(t) + body + FOOT;
}
export function nav_arrows(t: Palette, back = true, fwd = false, tip: string | null = null, box = 24, size = 14) {
    /** The one primitive: two IconButtons; disabled at the ends (40%); hover tooltip = the destination. */
    let b = ibtn(t, "chevron_l", size, "Back · ⌘[", undefined, `width:${box}px; height:${box}px;` + (back ? "" : " opacity:.4;"));
    let f = ibtn(t, "chevron_r", size, "Forward · ⌘]", undefined, `width:${box}px; height:${box}px;` + (fwd ? "" : " opacity:.4;") + (tip ? ` background:${t["hover"]};` : ""));
    let tip_html = tip ? `<span style="position:absolute; left:${box + 2}px; top:${box + 6}px; padding:4px 8px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; white-space:nowrap; z-index:5;">${tip}</span>` : "";
    return `<span style="position:relative; display:inline-flex; gap:1px;">${b}${f}${tip_html}</span>`;
}
export function nav_strip(t: Palette, arrows_first = true, left: number = 0, tip: string | null = null) {
    let tab = pane_tab(t, "Extract Sprint Grooming…", "session", true, "live");
    let ar = arrows_first ? `<span style="display:inline-flex; margin-bottom:3px; margin-right:4px;">${nav_arrows(t, undefined, undefined, tip)}</span>` : "";
    return `<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 ${8 + left}px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};">${ar}${tab}${pane_tab(t, "Workers", "context", false)}${ibtn(t, "plus", 13, undefined, undefined, "height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span><div style="display:flex; gap:1px; margin-bottom:3px;">${ibtn(t, "split", 14, undefined, undefined, "height:26px; width:26px;")}${ibtn(t, "dots", 14, undefined, undefined, "height:26px; width:26px;")}</div></div>`;
}
export function nav_header(t: Palette, arrows = false) {
    let ar = arrows ? `<span style="margin-right:2px;">${nav_arrows(t)}</span>` : "";
    return `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 ${arrows ? 12 : 20}px; border-bottom:1px solid ${t["line"]}; background:${t["surface"]};">${ar}<div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Extract Sprint Grooming Action Items</div><div style="font-size:11.5px; color:${t["muted"]};">Workers · dev-brian · Kimi K3 · 2h</div></div><span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["green"], 7)} settled</span>${ibtn(t, "shapes", 15)}${ibtn(t, "dots", 15)}</div>`;
}
export function nav_rail84(t: Palette, arrows = false) {
    let cells = `<span style="display:inline-grid; place-items:center; width:40px; height:28px; color:${t["ink"]};">${icon("leaf", 20, 1.75)}</span>` + (arrows ? `<span style="display:inline-flex; gap:0;">${nav_arrows(t, undefined, undefined, undefined, 36, 16)}</span>` : "") + ibtn(t, "search", 18, undefined, undefined, "width:40px; height:40px;");
    return `<div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; width:84px; flex:none; padding-top:${INSET + 4}px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};">${lights(t)}${cells}</div>`;
}
export function nav_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let box = (inner: string, w = 620, h = 140) => `<div style="position:relative; display:flex; width:${w}px; height:${h}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["surface"]};">${inner}</div>`;
    let col = (...parts: string[]) => `<div style="display:flex; flex-direction:column; flex:1; min-width:0;">${parts.join("")}</div>`;
    let a_open = box(col(nav_strip(t, undefined, undefined, "Workers"), nav_header(t)));
    let a_rail = box(nav_rail84(t) + col(`<div style="height:${INSET}px; background:${t["paper"]};"></div>`.replaceAll(`height:${INSET}px`, () => "height:0px") + nav_strip(t), nav_header(t)), 620, 140);
    let b = box(col(nav_strip(t, false), nav_header(t, true)));
    let c_side = `<div style="width:244px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><div style="position:relative; height:${INSET}px;">${lights(t)}</div><div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 18px;"><span style="color:${t["ink"]};">${icon("leaf", 18, 1.75)}</span>${wordmark(t)}<span style="width:6px;"></span>${nav_arrows(t)}<span style="flex:1;"></span>${ibtn(t, "panel_left", 15)}</div></div>`;
    let c_rail = `<div style="display:flex; width:84px; height:${INSET + 132}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;">${nav_rail84(t, true)}</div>`;
    let phone = `<div style="width:390px; background:${t["paper"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;"><div style="padding-top:54px; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:0; height:48px; padding:0 8px 0 4px;">${nav_arrows(t, undefined, undefined, undefined, 44, 20)}<div style="flex:1; min-width:0; padding:0 4px;"><div style="font-size:15px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming Action Items</div><div style="font-size:11.5px; color:${t["muted"]};">Workers · dev-brian · 2h</div></div><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["green"], 7)} settled</span>${tbtn(t, "shapes")}${tbtn(t, "dots")}</div></div></div>`;
    let keys = `<div style="display:flex; gap:14px; align-items:center; font-size:12px; color:${t["muted"]};">${kbd(t, "⌘[")} back ${kbd(t, "⌘]")} forward <span style="color:${t["faint"]};">· a history entry = a tab activation or an open-in-place (row click, palette ↵, card click), never a split · disabled at the ends · tooltip = the destination</span></div>`;
    let row = (k: string, title: string, note: string, drawing: string) => `<div style="display:grid; grid-template-columns:220px 1fr; gap:24px; align-items:start; padding:14px 0; border-top:1px solid ${t["line"]};"><div><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${k}</span>${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${drawing}</div>`;
    let body = row("A", "in the pane's tab strip, before the first tab", "the history belongs to the pane, so the arrows sit where its tabs are; 24px presses at the strip's baseline; in the rail state (G18 A, rail 84) the strip starts clean beside the rail — no lights gutter to clear", `<div style="display:flex; flex-direction:column; gap:12px;">${a_open}${a_rail}</div>`) + row("B", "in the 50px header, before the name", "the arrows ride the header of every tab kind (session · desk · page); the strip stays tabs only; a page's header is 50px too, so the place is stable", b) + row("C", "in the sidebar / rail top row, beside the mark", "one pair for the window (per-window history); in the rail two 36px cells under the leaf — the pair leaves the pane it acts on", `<div style="display:flex; gap:16px; align-items:flex-start;">${c_side}${c_rail}</div>`) + row("phone", "the back chevron IS the primitive", "the phone's bar back chevron becomes ‹ with a › beside it (44px targets), disabled at the ends; the stack navigation is the same per-screen history", phone);
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("Back / forward — a per-pane history of what the active tab showed (Linear / Cursor style)")}${keys}${body}</div>` + FOOT;
}
export function grip(t: Palette) {
    let d = `<span style="width:3px; height:3px; border-radius:50%; background:${t["faint"]};"></span>`;
    return `<span style="display:inline-grid; grid-template-columns:3px 3px; gap:2px; padding:2px; flex:none;">${d.repeat(6)}</span>`;
}
export function wash(hex_: string, pct = 10) {
    let h = hex_.replace(/^[#]+/, "");
    let [r, g, b] = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] as const;
    return `rgb(${r} ${g} ${b} / ${pct}%)`;
}
export function sub_card(t: Palette, name: string, state: string, word: string, age: string, last: string, hover = false, w = 800, ring = false, emph: string | null = null) {
    /** emph (G22c): None · 'rail' (2px left rail) · 'chip' (the word on its wash, first) · 'ground' (amber wash for needs you) · 'wordfirst' (13/600 word in the colour, first). */
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let chips = chip(t, "Kimi K3") + chip(t, "xhigh");
    let state_html = `<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:${state === "needs" ? t["amber"] : t["muted"]};">` + (word === "returned" ? icon("check", 12, 2.2, "color:" + t["green"]) : dot(col, 7, state === "rest")) + ` ${word}</span>`;
    let lead = hover ? grip(t) : `<span style="color:${t["muted"]};">${icon("users", 13)}</span>`;
    let first = "";
    if (emph === "chip") {
        let mark = word === "returned" ? icon("check", 11, 2.4, "display:inline; vertical-align:-1px; margin-right:3px;") : "";
        first = `<span style="display:inline-flex; align-items:center; height:18px; padding:0 6px; border-radius:4px; font-size:11px; font-weight:500; color:${state !== "rest" ? col : t["muted"]}; background:${state !== "rest" ? wash(col) : t["hover"]}; white-space:nowrap;">${mark}${word}</span>`;
        state_html = "";
    }
    else {
        if (emph === "wordfirst") {
            first = `<span style="font-size:13px; font-weight:600; color:${state !== "rest" ? col : t["muted"]}; white-space:nowrap;">${word}</span><span style="color:${t["faint"]};">·</span>`;
            state_html = "";
        }
    }
    let head_row = `<div style="display:flex; align-items:center; gap:8px; height:24px;">${lead}${first}<span style="font-size:13px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span><span style="display:inline-flex; gap:4px;">${chips}</span><span style="flex:1;"></span>${state_html}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span>` + (hover ? `<span style="display:inline-flex; gap:1px; margin-left:4px;">${ibtn(t, "split", 13, "Open beside", undefined, "width:24px; height:24px;")}${ibtn(t, "dots", 13, undefined, undefined, "width:24px; height:24px;")}</span>` : "") + "</div>";
    let last_html = `<div style="margin:4px 0 0 ${hover ? 26 : 21}px; font-size:12.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${last}</div>`;
    let ringcss = ring ? `border-color:${t["accent"]}; box-shadow:0 0 0 3px ${t["accent_wash"]};` : "";
    let extra = "";
    if (emph === "rail") {
        extra = `border-left:2px solid ${col};`;
    }
    else {
        if (emph === "ground" && state === "needs") {
            extra = `background:${wash(t["amber"], 8)};`;
        }
    }
    return `<div style="width:${w}px; max-width:100%; margin:6px 0; padding:8px 12px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${hover ? t["hover"] : t["surface"]}; cursor:pointer; ${ringcss} ${extra}">${head_row}${last_html}</div>`;
}
export function sub_frames(t: Palette) {
    /** The sequence: the card at rest in the parent's pane → dragged to the right edge → the split with the child full screen. */
    let [FW, FH] = [1044, 400] as const;
    let lines_parent = (ring = false) => para(t, "Delegated both. I'll keep the summary here and fold their results in when they return.") + sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", undefined, 9999, ring) + sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", undefined, 9999);
    let parent = (ring = false, single = true) => pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live") + `<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">${lines_parent(ring)}</div>`, single);
    let back_chip = `<span style="display:inline-flex; align-items:center; gap:5px; padding:1px 7px 1px 5px; border-radius:5px; background:${t["accent_wash"]}; color:${t["accent_text"]};">${icon("users", 11)} Extract Sprint Grooming…</span>`;
    let child = pane(t, [["rank worker", "session", true, "live"] as const], session_head(t, "rank worker", `Workers · 14m · ${back_chip}`, "working", "live") + `<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">${trace(t, "read", "read", "src/daemon-supervisor.ts")}${para(t, "Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.")}</div>` + composer(t, "Message…", undefined, undefined, undefined, undefined, ["working", "live"] as const), true);
    let frame = (inner: string) => `<div style="position:relative; display:flex; width:${FW}px; height:${FH}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};">${inner}</div>`;
    let f1 = frame(`<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">${parent()}</main>`);
    let ghost = `<div style="position:absolute; top:150px; left:640px; width:300px; padding:8px 12px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; transform:rotate(-2deg); z-index:30;"><div style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:600; color:${t["ink"]};">${grip(t)}rank worker<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:${t["muted"]};">${dot(t["green"], 7)} working</span></div></div>`;
    let wash = `<div style="position:absolute; top:40px; right:0; bottom:0; width:${(FW * 0.4).toFixed(0)}px; background:rgb(91 99 201 / 18%); box-shadow:inset 3px 0 0 ${t["accent"]}; z-index:25;"></div><div style="position:absolute; top:200px; right:${(FW * 0.2 - 36).toFixed(0)}px; padding:4px 8px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; z-index:31;">Split right</div>`;
    let f2 = frame(`<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">${parent()}</main>${wash}${ghost}`);
    let f3 = frame(`<main style="display:grid; grid-template-columns:1fr 6px 1fr; flex:1; min-width:0;">${parent(true, false)}<div style="border-left:1px solid ${t["line"]}; border-right:1px solid ${t["line"]};"></div>${child}</main>`);
    return [f1, f2, f3] as const;
}
export function subagent_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let row = (title: string, note: string, drawing: string) => `<div style="display:grid; grid-template-columns:220px 800px; gap:24px; align-items:start; padding:12px 0; border-top:1px solid ${t["line"]};"><div><div style="font-size:13px; font-weight:600; color:${t["ink"]};">${title}</div><div style="margin-top:4px; font-size:11.5px; color:${t["muted"]};">${note}</div></div>${drawing}</div>`;
    let wide = (title: string, note: string, drawing: string) => `<div style="display:flex; flex-direction:column; gap:8px; padding:12px 0; border-top:1px solid ${t["line"]};"><div style="display:flex; gap:12px; align-items:baseline;"><span style="font-size:13px; font-weight:600; color:${t["ink"]};">${title}</span><span style="font-size:11.5px; color:${t["muted"]};">${note}</span></div>${drawing}</div>`;
    let rest = sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor");
    let hov = sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", true);
    let needs = sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?");
    let ret = sub_card(t, "spike worker", "rest", "returned", "3h", "the SIGTERM test went green · 2 files · report in the child");
    let lists = `<div style="width:800px; padding:4px 8px; background:${t["surface"]}; border:1px solid ${t["line"]}; border-radius:8px;">` + worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"], "3 of 5 action items were Fireflies' own", undefined, [[
            "rank worker", "live", "working", "14m",
            ["monorepo", "main"],
            "ranking by project now"
        ] as const]) + `<div style="height:8px;"></div><div style="width:244px; padding:4px 8px; background:${t["paper_deep"]}; border-radius:8px;">` + `<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; font-size:12.5px; color:${t["ink"]};">${dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming…</span><span style="color:${t["faint"]}; margin-left:-4px;">${icon("chevron_d", 11)}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">2h</span></div>` + `<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 40px; border-radius:6px; font-size:12px; color:${t["ink"]};"><span style="position:absolute; left:30px; top:-2px; width:8px; height:16px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 5px;"></span>${dot(t["green"], 6)}<span style="flex:1;">rank worker</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">14m</span></div></div></div>`;
    let [f1, f2, f3] = sub_frames(t);
    let body = row("At rest", "users icon · goal (one line) · model · effort (mono chips) · the state as a WORD with its dot · age · the last line of what it is doing (12.5px sans, muted, one line — never an extension fact, never Caveat). Nothing to press but the card.", rest) + row("Hover", "the hover token + a drag grip where the icon was; Open beside · ⋯ at the right. CLICK = the child opens full screen in this pane (its tab replaces the active one); ⌘-click = a tab; DRAG to a pane edge = split with it.", hov) + row("Needs you, at rest", "the word amber; the last line = the question's first line, in sans. Answering happens full screen.", needs) + row("Returned, at rest", "✓ returned · the summary as the last line; the report lives in the child (full screen).", ret) + row("Elsewhere: rows stay rows", "the Workers page child (38px) and the sidebar child (28px) keep the row grammar with the word — the card is the transcript's view.", lists) + wide("1 · rest", "the parent's pane; two cards in the transcript", f1) + wide("2 · drag", "the card carried to the pane's right edge: the same wash + 'Split right' as a sidebar row drag", f2) + wide("3 · split", "the child FULL SCREEN beside its parent — its header crumb wears a jump-back chip (parent name) like the link chip; the card wears the accent ring while that pane is open", f3);
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("The subagent card (G22b, Brian’s ruling 3): info at rest; click = the child full screen; drag = split; ⌘-click = a tab; no small view, no steer line, no Caveat")}${body}</div>` + FOOT;
}
export function emph_frame(t: Palette, emph: string) {
    let [FW, FH] = [1044, 384] as const;
    let cards = sub_card(t, "rank worker", "live", "working", "14m", "reading src/daemon-supervisor.ts — three of the five boxes depend on the supervisor", undefined, 9999, undefined, emph) + sub_card(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", undefined, 9999, undefined, emph) + sub_card(t, "spike worker", "rest", "returned", "3h", "the SIGTERM test went green · 2 files", undefined, 9999, undefined, emph);
    let body = session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live") + `<div style="flex:1; min-height:0; overflow:hidden; padding:10px 20px 0;">${para(t, "Delegated all three. I will keep the summary here and fold their results in when they return.")}${cards}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], body, true);
    return `<div style="position:relative; display:flex; width:${FW}px; height:${FH}px; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden; background:${t["paper"]};"><main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0;">${one}</main></div>`;
}
export function emphasis_sheet(t: Palette) {
    let eyebrow = (s: string) => `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${s}</div>`;
    let rows = [
        ["a", "rail", "a 2px left rail in the state colour", "green · amber · faint, like the PR Working rows; the rest of the card as G22b"] as const,
        ["b", "chip", "a state chip at the card's left edge, before the goal", "the word on its 10% wash (green · amber; returned = ✓ on the hover wash); the right-hand dot + word go"] as const,
        ["c", "ground", "a tinted ground for needs you only", "the amber wash (8%) under the whole card; working and returned stay plain"] as const,
        ["d", "wordfirst", "the state word FIRST, 13px/600 in the colour", "then the goal; the dot is dropped; returned in muted"] as const
    ];
    let body = rows.map(([k, e, title, note]) => `<div style="display:flex; flex-direction:column; gap:8px; padding:12px 0; border-top:1px solid ${t["line"]};"><div style="display:flex; gap:12px; align-items:baseline;"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${k}</span><span style="font-size:13px; font-weight:600; color:${t["ink"]};">${title}</span><span style="font-size:11.5px; color:${t["muted"]};">${note}</span></div>${emph_frame(t, e)}</div>`).join("");
    return head(t) + `<div style="display:flex; flex-direction:column; gap:8px; padding:28px; width:1100px;">${eyebrow("State emphasis on the subagent card (G22c) — three cards at rest in one transcript: working · needs you · returned")}${body}</div>` + FOOT;
}
export const SECTIONS = ["Appearance", "Contexts", "Phone", "Machines", "Keyboard"];
export function section_panel(t: Palette, name: string) {
    if (name === "Appearance") {
        return `<div style="display:flex; gap:4px; padding:4px 10px;">${press(t, "Light", "quiet")}${press(t, "Dark", "ghost")}${press(t, "System", "ghost")}</div>`;
    }
    if (name === "Contexts") {
        return `<div style="padding:4px 10px;"><div style="display:flex; align-items:center; width:520px; height:28px; padding:0 10px; border-radius:6px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; font-family:${MONO}; font-size:11.5px; color:${t["ink"]};">/Users/brian/.config/tend/contexts</div></div>`;
    }
    if (name === "Phone") {
        return fact_row(t, "Gateway", "tend.local:7420", dswitch(t, true)) + `<div style="display:flex; align-items:center; gap:12px; padding:8px 10px; border-bottom:1px solid ${t["line"]};"><span style="flex:1; font-size:12.5px; color:${t["ink"]};">Pairing code</span><span style="font-family:${MONO}; font-size:15px; letter-spacing:.12em; color:${t["ink"]};">4F2K-9QW1</span>${press(t, "New code", "quiet", null, "sm")}${qr(t)}</div>` + fact_row(t, `<span style="display:inline-flex; align-items:center; gap:8px;">Brian’s iPhone ${chip(t, "connected", "green", false)}</span>`, "paired 3d", press(t, "Revoke", "ghost", null, "sm")) + fact_row(t, `<span style="color:${t["muted"]};">Brian’s iPad</span>`, "paired 12d", press(t, "Revoke", "ghost", null, "sm"));
    }
    if (name === "Machines") {
        return fact_row(t, "workers", "dev-brian") + fact_row(t, "prs", "dev-brian") + fact_row(t, "planner", "dev-brian", press(t, "Release", "quiet", null, "sm")) + fact_row(t, "shells", "dev-brian") + fact_row(t, "toolwrights", "local");
    }
    return keyboard_body(t);
}
export function settings_nav_a(t: Palette) {
    /** A: a 200px section column at the pane's left, one panel at the right. */
    let nav = SECTIONS.map((s) => `<div style="display:flex; align-items:center; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; background:${s === "Phone" ? t["selected"] : "transparent"}; color:${s === "Phone" ? t["ink"] : t["muted"]};">${s}</div>`).join("");
    let body = page_head(t, "Settings", "Phone") + `<div style="display:grid; grid-template-columns:200px 1fr; flex:1; min-height:0;"><div style="padding:8px; border-right:1px solid ${t["line"]}; background:${t["paper"]};">${nav}</div><div style="padding:12px 8px; overflow:hidden;">${section_panel(t, "Phone")}</div></div>`;
    let one = pane(t, [
        ["Settings", "settings", true] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function settings_pages_b(t: Palette) {
    /** B: a Settings index of rows; each section is a page tab of its own (Settings › Phone beside it). */
    let facts: Record<string, string> = {
        "Appearance": "Light", "Contexts": "~/.config/tend/contexts", "Phone": "on · 2 devices", "Machines": "2", "Keyboard": "44"
    };
    let icons_: Record<string, string> = {
        "Appearance": "settings", "Contexts": "file", "Phone": "kbd", "Machines": "bolt", "Keyboard": "command"
    };
    let rows = SECTIONS.map((s) => `<div style="display:flex; align-items:center; gap:12px; height:38px; padding:0 8px 0 12px; border-radius:6px; border-bottom:1px solid ${t["line"]}; background:${s === "Phone" ? t["hover"] : "transparent"};"><span style="color:${t["muted"]};">${icon(icons_[s], 13)}</span><span style="flex:1; font-size:13px; font-weight:500; color:${t["ink"]};">${s}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${facts[s]}</span><span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span></div>`).join("");
    let index = pane(t, [
        ["Settings", "settings", true] as const,
        ["Workers", "context", false] as const
    ], page_head(t, "Settings") + `<div style="padding:4px 8px;">${rows}</div>`, false);
    let crumb = `<div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]};"><span style="font-weight:600; color:${t["ink"]};">Settings</span><span style="color:${t["faint"]};">›</span><span style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Phone</span></div>`;
    let phead = `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};">${crumb}<span style="flex:1;"></span>${ibtn(t, "dots", 15, "More")}</div>`;
    let page = pane(t, [
        ["Phone", "settings", true] as const,
        ["Settings", "settings", false] as const
    ], phead + `<div style="padding:12px 8px;">${section_panel(t, "Phone")}</div>`, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr 6px 1.3fr; flex:1; min-width:0; background:${t["paper"]};">${index}<div style="border-left:1px solid ${t["line"]}; border-right:1px solid ${t["line"]};"></div>${page}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function settings_rail_c(t: Palette) {
    /** C: one long page; a sticky rail of section names at the left follows the scroll (Phone in view). */
    let rail_ = SECTIONS.map((s) => `<div style="display:flex; align-items:center; gap:8px; height:24px; font-size:12px; color:${s === "Phone" ? t["ink"] : t["muted"]};"><span style="width:2px; height:14px; border-radius:1px; background:${s === "Phone" ? t["accent"] : "transparent"};"></span>${s}</div>`).join("");
    let sections = ["Phone", "Machines", "Keyboard"].map((s) => plate(t, s, !(["Machines", "Keyboard"] as const).some(item => item === s) ? "" : s === "Machines" ? 2 : 44) + section_panel(t, s)).join("");
    let body = page_head(t, "Settings") + `<div style="display:grid; grid-template-columns:160px 1fr; flex:1; min-height:0;"><div style="padding:12px 8px 0 20px;">${rail_}</div><div style="padding:0 8px 4px; overflow:hidden;">${sections}</div></div>`;
    let one = pane(t, [
        ["Settings", "settings", true] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function phone_settings_index(t: Palette) {
    /** A/B on the phone: the section list, one screen deep to each section. */
    let facts: Record<string, string> = {
        "Appearance": "Light", "Contexts": "~/.config/tend/contexts", "Phone": "on · 2 devices", "Machines": "2", "Keyboard": "44"
    };
    let bar = phone_bar(t, "Settings", "Home");
    let rows = SECTIONS.map((s) => prow_plain(t, s, `<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:170px;">${facts[s]}</span>`)).join("");
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden; padding-top:6px;">${rows}</div>`);
}
export function phone_settings_section(t: Palette) {
    let bar = phone_bar(t, "Phone", "Settings", undefined, "Settings");
    let val = (s: string) => `<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${s}</span>`;
    let body = prow_plain(t, "Gateway", pswitch(t, true), false) + `<div style="display:flex; align-items:center; gap:12px; padding:10px 16px; border-bottom:1px solid ${t["line"]};"><span style="flex:1; font-size:15px; color:${t["ink"]};">Pairing code</span><span style="font-family:${MONO}; font-size:17px; letter-spacing:.12em; color:${t["ink"]};">4F2K-9QW1</span>${qr(t, 56)}</div>` + prow_plain(t, `<span style="display:inline-flex; align-items:center; gap:8px;">This phone ${chip(t, "connected", "green", false)}</span>`, val("paired 3d"), false) + prow_plain(t, `<span style="color:${t["muted"]};">Brian’s iPad</span>`, val("paired 12d"), false) + `<div style="padding:16px 16px 0;">${ppress(t, "New code", "quiet")}</div>`;
    return phone_frame(t, bar + `<div style="flex:1; overflow:hidden; padding-top:6px;">${body}</div>`);
}
export function phone_settings_rail(t: Palette) {
    /** C on the phone: one long page, a sticky strip of section chips under the bar. */
    let bar = phone_bar(t, "Settings", "Home");
    let strip = `<div style="display:flex; gap:4px; padding:8px 16px; border-bottom:1px solid ${t["line"]}; background:${t["paper"]}; overflow:hidden; white-space:nowrap;">` + SECTIONS.map((s) => `<span style="display:inline-flex; align-items:center; height:32px; padding:0 12px; border-radius:16px; font-size:13px; font-weight:500; background:${s === "Phone" ? t["selected"] : "transparent"}; color:${s === "Phone" ? t["ink"] : t["muted"]};">${s}</span>`).join("") + "</div>";
    let val = (s: string) => `<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${s}</span>`;
    let body = pplate(t, "Phone", "") + prow_plain(t, "Gateway", pswitch(t, true), false) + prow_plain(t, `<span style="display:inline-flex; align-items:center; gap:8px;">This phone ${chip(t, "connected", "green", false)}</span>`, val("paired 3d"), false) + prow_plain(t, `<span style="color:${t["muted"]};">Brian’s iPad</span>`, val("paired 12d"), false) + pplate(t, "Machines", 2) + prow_plain(t, "workers", val("dev-brian"), false) + prow_plain(t, "prs", val("dev-brian"), false) + prow_plain(t, "planner", val("dev-brian"), false) + prow_plain(t, "shells", val("dev-brian"), false) + prow_plain(t, "toolwrights", val("local"), false);
    return phone_frame(t, bar + strip + `<div style="flex:1; overflow:hidden;">${body}</div>`);
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("G1PhoneInbox.dc.html", phone_inbox(S2_LIGHT));
    write("G1PhoneInboxDark.dc.html", phone_inbox(S2_DARK));
    write("G2PhoneArchive.dc.html", phone_archive(S2_LIGHT));
    write("G3PhoneSettings.dc.html", phone_settings(S2_LIGHT));
    write("G4PhoneDesk.dc.html", phone_desk(S2_LIGHT));
    write("G4PhoneDeskDark.dc.html", phone_desk(S2_DARK));
    write("G5PhoneContextMenu.dc.html", phone_context_menu(S2_LIGHT));
    write("G6PhoneIntake.dc.html", phone_intake(S2_LIGHT));
    write("G7Terminal.dc.html", terminal(S2_LIGHT));
    write("G7TerminalDark.dc.html", terminal(S2_DARK));
    write("G8TerminalLost.dc.html", terminal(S2_LIGHT, true));
    write("G9Settings.dc.html", settings(S2_LIGHT));
    write("G10Keyboard.dc.html", settings(S2_LIGHT, true));
    write("G11FrameWords.dc.html", frame_words(S2_LIGHT));
    write("G12Archive.dc.html", archive(S2_LIGHT));
    write("G13Desk.dc.html", desk(S2_LIGHT));
    write("G14Mark.dc.html", mark_sheet(S2_LIGHT));
    write("G14MarkDark.dc.html", mark_sheet(S2_DARK));
    write("G22cStateEmphasis.dc.html", emphasis_sheet(S2_LIGHT));
    write("G22cStateEmphasisDark.dc.html", emphasis_sheet(S2_DARK));
    write("G21NavArrows.dc.html", nav_sheet(S2_LIGHT));
    write("G21NavArrowsDark.dc.html", nav_sheet(S2_DARK));
    write("G22SubagentCard.dc.html", subagent_sheet(S2_LIGHT));
    write("G22SubagentCardDark.dc.html", subagent_sheet(S2_DARK));
    write("G18RailLights.dc.html", rail_lights_sheet(S2_LIGHT));
    write("G18RailLightsDark.dc.html", rail_lights_sheet(S2_DARK));
    write("G19HomeJump.dc.html", home_sheet(S2_LIGHT));
    write("G19HomeJumpDark.dc.html", home_sheet(S2_DARK));
    write("G20MenuRows.dc.html", menu_sheet(S2_LIGHT));
    write("G20MenuRowsDark.dc.html", menu_sheet(S2_DARK));
    write("G17MarkHome.dc.html", mark_home_sheet(S2_LIGHT));
    write("G17MarkHomeDark.dc.html", mark_home_sheet(S2_DARK));
    write("G15SettingsNavA.dc.html", settings_nav_a(S2_LIGHT));
    write("G15SettingsPagesB.dc.html", settings_pages_b(S2_LIGHT));
    write("G15SettingsRailC.dc.html", settings_rail_c(S2_LIGHT));
    write("G16PhoneSettingsIndex.dc.html", phone_settings_index(S2_LIGHT));
    write("G16PhoneSettingsSection.dc.html", phone_settings_section(S2_LIGHT));
    write("G16PhoneSettingsRail.dc.html", phone_settings_rail(S2_LIGHT));
}
if (import.meta.main)
    generate();
