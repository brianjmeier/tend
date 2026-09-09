import { writeFileSync } from "node:fs";
import { FOOT,HAND,MONO,S1_DARK,S1_LIGHT,SANS,chip,ci_mark,dot,head,ibtn,icon,kbd,lookup,note_text,press,type Palette } from "./lib";
/** Stage 1 — clean-up. Same layout as today (Home tiles, rail + stage), with
the lines, type, colour and verb placement fixed. */
export const [W, H] = [1440, 900] as const;
export function appbar(t: Palette, staged: boolean | null = null) {
    let left = `<div style="display:flex; align-items:center; gap:10px;"><span style="font-family:${HAND}; font-size:22px; font-weight:600; color:${t["ink"]}; letter-spacing:.01em;">Tend</span>`;
    if (staged) {
        left += `${press(t, "Home", "ghost", "chevron_l", "sm")}${ibtn(t, "panel_left", 16, "Hide the rail")}`;
    }
    left += "</div>";
    let search = `<div style="display:flex; align-items:center; gap:8px; width:340px; height:30px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Search or jump to…</span>${kbd(t, "⌘K")}</div>`;
    let right = `<div style="display:flex; align-items:center; gap:2px;"><span style="position:relative; display:inline-flex;">${ibtn(t, "inbox", 16, "Inbox")}<span style="position:absolute; top:5px; right:5px; width:6px; height:6px; border-radius:50%; background:${t["accent"]};"></span></span>${ibtn(t, "archive", 16, "Archive")}${ibtn(t, "settings", 16, "Settings")}</div>`;
    return `<header style="display:grid; grid-template-columns:1fr auto 1fr; align-items:center; height:48px; padding:0 14px; border-bottom:1px solid ${t["line"]}; background:${t["paper"]};">${left}${search}<div style="display:flex; justify-content:flex-end;">${right}</div></header>`;
}
export function tab(t: Palette, label: string, count: string | number, active = false) {
    let color = active ? t["ink"] : t["muted"];
    let under = active ? `box-shadow: inset 0 -2px 0 ${t["ink"]};` : "";
    return `<div style="display:flex; align-items:center; gap:6px; height:40px; padding:0 4px; font-size:13px; font-weight:500; color:${color}; ${under}">${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${count}</span></div>`;
}
export function tile_head(t: Palette, tabs: readonly (readonly [
    string,
    number,
    boolean?
])[], machine: string, actions = "") {
    let tabs_html = tabs.map((tb) => tab(t, ...tb)).join("");
    return `<div style="display:flex; align-items:center; gap:14px; height:40px; padding:0 8px 0 14px; border-bottom:1px solid ${t["line"]};">${tabs_html}${ibtn(t, "plus", 14, "Add a context tab")}<span style="flex:1;"></span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${machine}</span>${actions}</div>`;
}
export function worker_card(t: Palette, title: string, state: string, word: string, age: string, chips: readonly string[], hand: string | null = null, hover = false, resting = false, menu = false) {
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let bg = resting ? t["paper_deep"] : t["card"];
    let border = hover ? t["line_strong"] : t["line"];
    let acts = "";
    if (hover) {
        acts = `<div style="display:flex; gap:2px; margin:-4px -6px 0 0;">${ibtn(t, "pencil", 14, "Rename")}${ibtn(t, "archive", 14, "Archive")}${ibtn(t, "dots", 14, "More", menu)}</div>`;
    }
    else {
        acts = `<div style="width:28px; height:20px;"></div>`;
    }
    let chips_html = chips.map((c) => chip(t, c)).join("");
    let hand_html = hand ? `<div style="margin-top:8px; font-family:${HAND}; font-size:15px; line-height:1.15; color:${t["muted"]};">${hand}</div>` : "";
    let menu_html = "";
    if (menu) {
        let rows = [
            ["Open", "", false] as const,
            ["Rename", "R", false] as const,
            ["Split right", "⌘\\\\", false] as const,
            ["Move to…", "", false] as const,
            ["Archive", "⌘E", false] as const,
            ["Kill", "", true] as const
        ];
        let items = rows.map(([label, k, danger]) => `<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${danger ? t["red"] : t["ink"]}; ${label === "Rename" ? "background:" + t["hover"] + ";" : ""}"><span>${label}</span>${k ? kbd(t, k) : ""}</div>`).join("");
        menu_html = `<div style="position:absolute; top:34px; right:8px; width:176px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:2;">${items}</div>`;
    }
    let dim = resting ? `opacity:.72;` : "";
    return `<article style="position:relative; display:flex; flex-direction:column; padding:12px 14px 12px; border-radius:8px; background:${bg}; border:1px solid ${border}; ${!resting ? "box-shadow:" + t["shadow"] + ";" : ""}"><div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;"><div style="font-size:13.5px; font-weight:500; line-height:1.3; color:${t["ink"]}; ${dim}">${title}</div>${acts}</div><div style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:12px; color:${t["muted"]};">${dot(col, 7, state === "rest")}<span>${word}</span><span style="color:${t["faint"]};">·</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span><span style="flex:1;"></span><span style="display:flex; gap:4px;">${chips_html}</span></div>${hand_html}${menu_html}</article>`;
}
export function pr_line(t: Palette, num: string | number, title: string, age: string, facts: readonly (readonly [
    string,
    string
])[], verb: string | null = null, hover = false, working = false) {
    let bg = hover ? t["hover"] : "transparent";
    let facts_html = facts.map(([f, s]) => `<span style="${s}">${f}</span>`).join("");
    facts_html = facts.map(([f, s]) => `<span style="${s}">${f}</span>`).join(`<span style="color:${t["faint"]};"> · </span>`);
    let verb_html = verb && hover ? press(t, verb, "quiet", null, "sm") : "";
    let left_rail = working ? `border-left:2px solid ${t["green"]};` : "border-left:2px solid transparent;";
    return `<div style="display:flex; align-items:center; gap:12px; height:44px; padding:0 10px 0 12px; border-radius:6px; background:${bg}; ${left_rail}"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; width:44px;">#${num}</span><div style="flex:1; min-width:0;"><div style="font-size:13px; font-weight:500; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</div><div style="font-size:11.5px; line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:1px;">${facts_html}</div></div>${verb_html}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; width:44px; text-align:right;">${age}</span></div>`;
}
export function plate(t: Palette, label: string, count: string | number) {
    return `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 12px; font-size:12px; font-weight:500; color:${t["muted"]};">${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${count}</span></div>`;
}
export function home(t: Palette) {
    let ci = (ok: boolean) => [ci_mark(t, ok), ""] as const;
    let workers = [worker_card(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"], "pulled the transcript — 3 of 5 action items were Fireflies' own"), worker_card(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"], "reading the previews router before I touch it", true, undefined, true), worker_card(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope THE-4335 — which one?"), worker_card(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"], undefined, undefined, true)];
    let workers_html = workers.join("");
    let yours = [pr_line(t, 3268, "fix(dashboard): select deep-linked comment card before the in-content reveal", "6h", [
            ci(true),
            [`fixing`, `color:${t["green"]};`] as const,
            ["review · @alanpog · 17 threads", `color:${t["muted"]};`] as const
        ], undefined, undefined, true), pr_line(t, 3119, "docs(arch): ADR-053 — notification system user-owned deliveries", "8d", [
            ci(false),
            ["ADR approval gate", `color:${t["red"]};`] as const,
            ["auto merge on", `color:${t["muted"]};`] as const
        ]), pr_line(t, 3075, "feat(db): establish workspace document registry foundation", "28h", [
            ci(false),
            ["changes requested · @alanpog", `color:${t["muted"]};`] as const,
            ["conflict", `color:${t["amber"]};`] as const,
            ["1 stacked", `color:${t["muted"]};`] as const
        ], "Watch", true), pr_line(t, 3080, "ci: canary OpenCode on sandbox Vertex identity", "7h", [
            ci(true),
            ["watched", `color:${t["muted"]};`] as const,
            ["blocked", `color:${t["amber"]};`] as const
        ]), pr_line(t, 3307, "fix(dashboard): harden mention composer selection contrast", "6h", [
            ci(true),
            ["changes requested · @alanpog", `color:${t["muted"]};`] as const
        ])];
    let market = [pr_line(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [["with their author", `color:${t["muted"]};`] as const]), pr_line(t, 3303, "feat(devservers): least-privilege sandbox-secret access", "21h", [["CI + CodeRabbit at head", `color:${t["muted"]};`] as const]), pr_line(t, 3317, "feat(preview-router): add hostname→service proxy service", "17h", [ci(true)])];
    let prs_html = plate(t, "Needs you", 0) + plate(t, "Working", 1) + yours[0] + plate(t, "Yours", 11) + yours.slice(1, undefined).join("") + plate(t, "Market", 10) + market.join("");
    let tile = (head: string, body: string, extra = "") => `<section style="display:flex; flex-direction:column; min-width:0; border-radius:10px; background:${t["surface"]}; border:1px solid ${t["line"]}; overflow:hidden; ${extra}">${head}${body}</section>`;
    let workers_tile = tile(tile_head(t, [
        ["Workers", 6, true] as const,
        ["Shells", 0] as const,
        ["Toolwrights", 0] as const
    ], "dev-brian", `${ibtn(t, "dots", 14, "Context menu")}${press(t, "New worker", "primary", "plus", "sm")}`), `<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; padding:12px;">${workers_html}</div>`);
    let prs_tile = tile(tile_head(t, [
        ["Pull requests", 9, true] as const,
        ["Planner", 0] as const
    ], "dev-brian", `${ibtn(t, "refresh", 14, "Refresh")}${ibtn(t, "dots", 14, "Reviewing · Fixing · Refresh")}`), `<div style="display:flex; flex-direction:column; padding:4px 6px 8px;">${prs_html}</div><div style="margin-top:auto; display:flex; gap:8px; align-items:center; height:30px; padding:0 14px; border-top:1px solid ${t["line"]}; font-family:${MONO}; font-size:11px; color:${t["faint"]};">${dot(t["green"], 6)} fixing on · reviewing off · 1/30 workers · updated just now</div>`);
    return head(t) + appbar(t) + `<main style="display:grid; grid-template-columns:1fr 1fr; gap:12px; padding:12px; height:${H - 48}px;">${workers_tile}${prs_tile}</main>` + FOOT;
}
export function rail_row(t: Palette, name: string, state: string, age: string, active = false) {
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let bg = active ? t["selected"] : "transparent";
    return `<div style="display:flex; align-items:center; gap:8px; height:30px; padding:0 8px 0 10px; border-radius:6px; background:${bg}; font-size:12.5px; color:${state !== "rest" ? t["ink"] : t["muted"]};">${dot(col, 6, state === "rest")}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${age}</span></div>`;
}
export function rail_head(t: Palette, label: string, count: string | number, open_ = true) {
    return `<div style="display:flex; align-items:center; gap:6px; height:28px; padding:0 6px 0 10px; margin-top:8px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["muted"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}<span style="flex:1;">${label}</span><span style="font-family:${MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:${t["faint"]};">${count}</span></div>`;
}
export function rail(t: Palette) {
    return `<aside style="width:260px; flex:none; border-right:1px solid ${t["line"]}; background:${t["paper"]}; padding:6px 8px; overflow:hidden;">${rail_head(t, "Workers", 6)}${rail_row(t, "Demo Deep-Link Comment Selection", "live", "5h")}${rail_row(t, "Simplify Deep-Linked Comment Selection", "live", "3h")}${rail_row(t, "Extract Sprint Grooming Action Items", "live", "2h", true)}${rail_row(t, "Previews V2 Prototyping Reuse", "live", "14m")}${rail_row(t, "Assess Deadline Notifications Scope", "needs", "41m")}${rail_row(t, "Investigate Missing Tend Workers", "rest", "3d")}${rail_head(t, "Pull requests", 9)}${rail_row(t, "#3268 fix(dashboard): select deep-linked…", "live", "6h")}${rail_row(t, "#3075 feat(db): workspace document registry", "needs", "28h")}${rail_row(t, "#3119 docs(arch): ADR-053 — notification…", "rest", "8d")}${rail_head(t, "Planner", 0, false)}${rail_head(t, "Shells", 0, false)}${rail_head(t, "Toolwrights", 0, false)}</aside>`;
}
export function trace(t: Palette, kind: string, label: string, arg: string, open_ = false, body: string | null = null) {
    let ic = lookup({
        "think": "brain", "bash": "terminal", "read": "file", "mcp": "wrench"
    }, kind);
    let row = `<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 6px; border-radius:5px; font-size:12px; color:${t["muted"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}${icon(ic, 13)}<span style="font-weight:500; color:${t["muted"]};">${label}</span><span style="font-family:${MONO}; font-size:11.5px; color:${t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${arg}</span></div>`;
    if (open_ && body) {
        row += `<div style="margin:2px 0 6px 14px; padding:6px 0 6px 12px; border-left:2px solid ${t["line_strong"]}; font-size:12.5px; line-height:1.5; color:${t["muted"]};">${body}</div>`;
    }
    return row;
}
export function session(t: Palette) {
    let menu_rows = [
        ["Rename", "R"] as const,
        ["Split right", "⌘\\\\"] as const,
        ["Open board", "B"] as const,
        ["Move to…", ""] as const,
        ["Copy session id", ""] as const,
        ["Archive", "⌘E"] as const,
        ["Kill", ""] as const
    ];
    let menu = menu_rows.map(([label, k]) => `<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${label === "Kill" ? t["red"] : t["ink"]}; ${label === "Rename" ? "background:" + t["hover"] + ";" : ""}"><span>${label}</span>${k ? kbd(t, k) : ""}</div>`).join("");
    menu = `<div style="position:absolute; top:40px; right:10px; width:196px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:3;">${menu}</div>`;
    let header = `<div style="position:relative; display:flex; align-items:center; gap:10px; height:52px; padding:0 18px 0 22px; border-bottom:1px solid ${t["line"]};"><div style="min-width:0;"><div style="display:flex; align-items:center; gap:8px; font-size:15px; font-weight:600; color:${t["ink"]};"><span>Extract Sprint Grooming Action Items</span><span style="color:${t["faint"]};">${icon("pencil", 13)}</span></div><div style="display:flex; align-items:center; gap:6px; margin-top:1px; font-size:11.5px; color:${t["muted"]};"><span>Workers</span><span style="color:${t["faint"]};">·</span><span style="font-family:${MONO};">dev-brian</span><span style="color:${t["faint"]};">·</span><span style="font-family:${MONO};">monorepo/main</span><span style="color:${t["faint"]};">·</span><span>Kimi K3</span><span style="color:${t["faint"]};">·</span><span>2h</span></div></div><span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["green"], 7)} settled</span>${ibtn(t, "board", 16, "Board")}${ibtn(t, "split", 16, "Split right")}${ibtn(t, "dots", 16, "More", true)}${menu}</div>`;
    let user = (text: string) => `<div style="display:flex; justify-content:flex-end; margin:18px 0 6px;"><div style="max-width:640px; padding:10px 14px; border-radius:12px; background:${t["paper_deep"]}; font-size:14.5px; line-height:1.5; color:${t["ink"]};">${text}</div></div>`;
    let para = (text: string) => `<p style="margin:10px 0; font-size:14.5px; line-height:1.55; color:${t["ink"]};">${text}</p>`;
    let transcript = user("Can you see my latest Fireflies meetings? I had one minutes ago and it was a sprint grooming meeting. Check that one from today and pull the action points that were on my plate.") + trace(t, "think", "Thinking", "", true, "The user wants the action items assigned to Brian from today's sprint grooming. I should load the Fireflies skill first.") + para("I'll load the Fireflies skill to get your meeting data.") + trace(t, "read", "read", "~/.pi/agent/skills/fireflies/SKILL.md") + trace(t, "bash", "bash", "ls ~/.pi/tools/ff; find ~/brian-setup -name ff -path '*tools*' | head -5") + trace(t, "mcp", "mcp", "fireflies · get_transcripts") + para("Connected — 20 Fireflies tools live. Today's <strong>Sprint Grooming</strong> (19:15 UTC, 71 min, organised by Tiago).") + `<h4 style="margin:14px 0 6px; font-size:13px; font-weight:600; color:${t["ink"]};">What the transcript actually says — 3 confirmed, 2 Fireflies missed</h4>` + para("<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff so that notifications we can do telemetry next Sprint.”</em>") + para("<strong>2. Missed by Fireflies — retention / cascading-deletion spike.</strong> Same breath (10:20): a research spike on cascading deletion, starting at the Org entity.") + para("<strong>Net: Fireflies caught 3 of 5.</strong> Your plate = telemetry cleanup, the retention spike, Linear project cleanup (Tuesday), the lifecycle-notification breakdown, and the first-run list for Jackson.");
    let composer = `<div style="margin-top:auto; padding:10px 0 0;"><div style="border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["surface"]}; box-shadow:${t["shadow"]};"><div style="padding:12px 14px 4px; font-size:14.5px; color:${t["faint"]};">Message the agent — / for commands</div><div style="display:flex; align-items:center; gap:4px; padding:4px 8px 8px;">${ibtn(t, "paperclip", 15, "Attach")}${press(t, "Kimi K3", "ghost", null, "sm")}${press(t, "xhigh", "ghost", null, "sm")}<span style="flex:1;"></span><button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; border:0; border-radius:50%; background:${t["ink"]}; color:${t["paper"]}; cursor:pointer;">${icon("send", 14)}</button></div></div><div style="display:flex; gap:10px; align-items:center; height:24px; padding:0 4px; font-family:${MONO}; font-size:11px; color:${t["faint"]};">${dot(t["green"], 6)} settled<span>·</span>MCP 4<span>·</span>LSP off</div></div>`;
    let stage = `<section style="display:flex; flex-direction:column; flex:1; min-width:0; background:${t["paper"]};">${header}<div style="display:flex; flex-direction:column; flex:1; min-height:0; width:800px; max-width:100%; margin:0 auto; padding:0 20px 10px; overflow:hidden;"><div style="flex:1; overflow:hidden;">${transcript}</div>${composer}</div></section>`;
    return head(t) + appbar(t, true) + `<main style="display:flex; height:${H - 48}px;">${rail(t)}${stage}</main>` + FOOT;
}
export function desk(t: Palette) {
    let step = (label: string, facts: string, mark = "hollow") => `<div style="display:flex; align-items:baseline; gap:12px; padding:7px 0; border-bottom:1px solid ${t["line"]};">${dot(mark === "done" ? t["green"] : mark === "half" ? t["amber"] : t["faint"], 9, mark === "hollow", "position:relative; top:1px;")}<span style="width:64px; font-size:13px; font-weight:600; color:${t["ink"]};">${label}</span><span style="flex:1; font-size:12.5px; color:${t["muted"]}; line-height:1.4;">${facts}</span></div>`;
    let header = `<div style="display:flex; align-items:center; gap:10px; height:52px; padding:0 18px 0 22px; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]};"><span style="font-weight:600; color:${t["ink"]};">Pull requests</span><span style="color:${t["faint"]};">›</span><span style="font-family:${MONO};">#3075</span></div><span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["amber"], 7)} needs you</span>${press(t, "GitHub", "quiet", "external", "sm")}${press(t, "Watch", "quiet", null, "sm")}${ibtn(t, "split", 16, "Split right")}${ibtn(t, "dots", 16, "More")}</div>`;
    let body = `<div style="width:800px; max-width:100%; margin:0 auto; padding:26px 20px;"><div style="display:flex; align-items:center; gap:8px;">${chip(t, "yours", "neutral", false)}${chip(t, "changes requested", "amber", false)}${chip(t, "conflict", "amber", false)}${chip(t, "1 stacked on it", "neutral", false)}</div><h1 style="margin:10px 0 4px; font-size:21px; font-weight:600; line-height:1.3; color:${t["ink"]};"><span style="font-family:${MONO}; font-size:15px; font-weight:400; color:${t["faint"]}; margin-right:8px;">#3075</span>feat(db): establish workspace document registry foundation (THE-4289)</h1><div style="display:flex; align-items:center; gap:8px; font-size:12px; color:${t["muted"]};"><span style="display:inline-grid; place-items:center; width:20px; height:20px; border-radius:50%; background:${t["paper_deep"]}; font-family:${MONO}; font-size:9px; color:${t["muted"]};">BR</span>you · 28h · brian/the-4289-foundation-workspace-document-registry → main</div><div style="margin-top:22px;">` + step("CI", ci_mark(t, false) + " <span style=\"color:" + t["red"] + ";\">ADR Approval Gate</span> · 11 other checks green", "hollow") + step("Review", "changes requested · @alanpog · 22 threads · <span style=\"color:" + t["red"] + ";\">fix lane returned without reporting</span>", "half") + step("Rebase", "<span style=\"color:" + t["amber"] + ";\">conflict with main</span> · 3 files", "hollow") + step("Land", "dropped from the queue · dirty <span style=\"margin-left:10px;\">" + chip(t, "auto merge off", "neutral", false) + "</span>", "hollow") + `</div><div style="margin-top:22px; border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["surface"]}; box-shadow:${t["shadow"]};"><div style="padding:12px 14px 4px; font-size:14.5px; color:${t["faint"]};">Say what you want done on #3075</div><div style="display:flex; align-items:center; gap:4px; padding:4px 8px 8px;">${ibtn(t, "paperclip", 15)}${press(t, "Kimi K3", "ghost", null, "sm")}${press(t, "xhigh", "ghost", null, "sm")}<span style="flex:1;"></span>${press(t, "Fix", "primary", "bolt", "sm")}</div></div></div>`;
    return head(t) + appbar(t, true) + `<main style="display:flex; height:${H - 48}px;">${rail(t)}<section style="flex:1; min-width:0;">${header}${body}</section></main>` + FOOT;
}
export function kit(t: Palette) {
    let col = (title: string, ...items: string[]) => `<div style="display:flex; flex-direction:column; gap:10px;"><div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${title}</div>` + items.join("") + "</div>";
    let row = (...xs: string[]) => `<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">` + xs.join("") + "</div>";
    let type_row = (name: string, size: number, weight: number, fam: string, sample: string) => `<div style="display:grid; grid-template-columns:120px 1fr; align-items:baseline; gap:12px;"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${name} · ${size}px</span><span style="font-family:${fam}; font-size:${size}px; font-weight:${weight}; color:${t["ink"]};">${sample}</span></div>`;
    let cards = `<div style="display:grid; grid-template-columns:repeat(2, 300px); gap:10px;">` + worker_card(t, "Assess Deadline Notifications Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope it — which?") + worker_card(t, "Previews V2 Prototyping Reuse", "live", "working", "14m", ["monorepo", "main"], "reading the previews router", true) + worker_card(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"]) + worker_card(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"], undefined, undefined, true) + "</div>";
    let lines = `<div style="width:620px; border:1px solid ${t["line"]}; border-radius:8px; padding:4px; background:${t["surface"]};">` + pr_line(t, 3268, "fix(dashboard): select deep-linked comment card", "6h", [
        [ci_mark(t, true), ""] as const,
        ["fixing", `color:${t["green"]};`] as const,
        ["17 threads", `color:${t["muted"]};`] as const
    ], undefined, undefined, true) + pr_line(t, 3075, "feat(db): establish workspace document registry", "28h", [
        [ci_mark(t, false), ""] as const,
        ["changes requested", `color:${t["muted"]};`] as const,
        ["conflict", `color:${t["amber"]};`] as const
    ], "Watch", true) + pr_line(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [["with their author", `color:${t["muted"]};`] as const]) + "</div>";
    let rails = `<div style="width:260px; padding:6px; border:1px solid ${t["line"]}; border-radius:8px; background:${t["paper"]};">${rail_head(t, "Workers", 3)}${rail_row(t, "Extract Sprint Grooming", "live", "2h", true)}${rail_row(t, "Assess Deadline Scope", "needs", "41m")}${rail_row(t, "Investigate Missing Workers", "rest", "3d")}</div>`;
    let body = `<div style="display:grid; grid-template-columns:1fr; gap:28px; padding:28px;">` + col("Type — one sans, mono only for ids", type_row("title", 15, 600, SANS, "Session on stage"), type_row("card", 13.5, 500, SANS, "Session card title"), type_row("body", 14.5, 400, SANS, "Assistant prose in the transcript"), type_row("ui", 12.5, 500, SANS, "Buttons, menu rows, tabs"), type_row("meta", 12, 400, SANS, "state · age · machine"), type_row("mono", 11, 400, MONO, "#3075 · monorepo/main · a1b2c3d"), type_row("eyebrow", 11, 600, SANS, "PLATES AND RAIL HEADERS"), type_row("hand", 15, 400, HAND, "the agent's latest word, in the hand")) + col("Lines & surfaces", row(`<div style="width:160px; height:56px; border-radius:8px; background:${t["card"]}; border:1px solid ${t["line"]}; box-shadow:${t["shadow"]};"></div>`, `<div style="width:160px; height:56px; border-radius:8px; background:${t["surface"]}; border:1px solid ${t["line"]};"></div>`, `<div style="width:160px; height:56px; border-radius:8px; background:${t["paper_deep"]};"></div>`, `<div style="width:160px; height:56px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]};"></div>`, note_text(t, "card 9% hairline · tile 9% · resting = deeper paper, no line · popover = shadow"))) + col("Presses & chips", row(press(t, "New worker", "primary", "plus"), press(t, "GitHub", "quiet", "external"), press(t, "Watch", "quiet"), press(t, "Stop fixing", "danger"), press(t, "Kimi K3", "ghost"), ibtn(t, "dots", 16), ibtn(t, "split", 16), ibtn(t, "board", 16)), row(chip(t, "monorepo"), chip(t, "main"), chip(t, "yours", "neutral", false), chip(t, "needs you", "amber", false), chip(t, "conflict", "red", false), chip(t, "queued", "accent", false), kbd(t, "⌘K"), kbd(t, "⌘\\\\"))) + col("Cards — state dot + word + age, chips neutral, hand line = the agent's last word, actions on hover", cards) + col("PR lines — number, title, ≤3 facts, verb on hover, age", lines) + col("Rail rows", rails) + "</div>";
    return head(t) + body + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("S1Home.dc.html", home(S1_LIGHT));
    write("S1HomeDark.dc.html", home(S1_DARK));
    write("S1Session.dc.html", session(S1_LIGHT));
    write("S1SessionDark.dc.html", session(S1_DARK));
    write("S1Desk.dc.html", desk(S1_LIGHT));
    write("S1Kit.dc.html", kit(S1_LIGHT));
    write("S1KitDark.dc.html", kit(S1_DARK));
}
if (import.meta.main)
    generate();
