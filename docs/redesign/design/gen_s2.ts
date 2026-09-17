import { writeFileSync } from "node:fs";
import { FOOT,HAND,MONO,S2_DARK,S2_LIGHT,chip,ci_mark,dot,head,ibtn,icon,kbd,lookup,option_card,press,type Palette } from "./lib";
/** Stage 2 — reimagine. One multiplexer for everything: a sidebar navigator,
and a stage of PANES. A pane holds tabs; a tab is a session (chat, board,
desk) or a context page (Workers, Pull requests). Panes split by drag,
by ⌘\, or from the palette. Sessions side by side, at last. */
export const [W, H] = [1440, 900] as const;
export const SIDEBAR = 244;
export function sidebar(t: Palette, active = "extract", inbox = 5, glyphs: Record<string, string> | null = null) {
    const rowGlyphs = glyphs ?? { extract: "shapes" };
    function row(name: string, state: string, age: string, key: string | null = null, indent = false, children: readonly (readonly [
        string,
        string,
        string,
        string?,
        boolean?,
        never?,
        boolean?
    ])[] | null = null, child = false) {
        let col = lookup({
            "live": t["green"], "needs": t["amber"], "rest": t["faint"], "none": t["faint"]
        }, state);
        let on = key === active;
        let bg = on ? t["selected"] : "transparent";
        let color = state !== "rest" ? t["ink"] : t["muted"];
        let pad = child ? "0 8px 0 40px" : indent ? "0 8px 0 26px" : "0 8px 0 10px";
        let fold = children ? `<span style="color:${t["faint"]}; margin-left:-4px;">${icon("chevron_d", 11)}</span>` : "";
        let glyph = Object.hasOwn(rowGlyphs, key ?? "") ? `<span style="color:${t["faint"]};">${icon(rowGlyphs[key ?? ""], 11)}</span>` : "";
        let tree = child ? `<span style="position:absolute; left:30px; top:-2px; width:8px; height:16px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 5px;"></span>` : "";
        let out = `<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:${pad}; border-radius:6px; background:${bg}; font-size:${child ? 12 : 12.5}px; color:${color};">${tree}${dot(col, 6, state === "rest")}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span>${glyph}${fold}<span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${age}</span></div>`;
        if (children) {
            out += children.map((c) => row(c[0], c[1], c[2], c[3], c[4], c[5], true)).join("");
        }
        return out;
    }
    function section(label: string, count: string | number, icon_name: string, open_ = true, machine: string | null = null, add = true) {
        let mach = machine ? `<span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">${machine}</span>` : "";
        let plus = add ? `<span style="color:${t["faint"]};">${icon("plus", 12)}</span>` : "";
        return `<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px 0 8px; border-radius:6px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}</span><span style="color:${t["muted"]};">${icon(icon_name, 14)}</span><span style="flex:1;">${label}</span>${mach}<span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${count}</span>${plus}</div>`;
    }
    let nav = `<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Jump to…</span>${kbd(t, "⌘K")}</div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("inbox", 14)}</span><span style="flex:1;">Inbox</span>${chip(t, String(inbox), "accent")}</div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("map", 14)}</span><span style="flex:1;">Home</span></div>`;
    let body = nav + section("Workers", 6, "users", undefined, "dev-brian") + row("Demo Deep-Link Comment Selection", "live", "5h", "demo", true) + row("Simplify Deep-Linked Comment Sel…", "live", "3h", "simplify", true) + row("Extract Sprint Grooming Action Items", "live", "2h", "extract", true, [
        ["rank worker", "live", "14m"] as const,
        ["deadline worker", "needs", "41m"] as const
    ]) + row("Previews V2 Prototyping Reuse", "live", "14m", "previews", true) + row("Assess Deadline Notifications Scope", "needs", "41m", "assess", true) + row("Investigate Missing Tend Workers", "rest", "3d", "invest", true) + section("Pull requests", 12, "git", undefined, "dev-brian", false) + row("#3268 select deep-linked comment card", "live", "6h", "pr3268", true, [["fix lane · round 3", "live", "22m"] as const]) + row("#3075 workspace document registry", "needs", "28h", "pr3075", true) + row("#3119 ADR-053 notification system", "rest", "8d", "pr3119", true) + row("#3080 canary OpenCode on sandbox Vertex", "rest", "7h", "pr3080", true) + row("#3307 harden mention composer selection", "rest", "6h", "pr3307", true) + row("#3141 pin bun 1.3 in CI", "rest", "2d", "pr3141", true) + `<div style="padding:2px 0 0 26px; font-size:11.5px; color:${t["faint"]};">+ 6 more</div>` + section("Planner", 0, "list", false, "dev-brian") + section("Shells", 0, "terminal", false, "dev-brian") + section("Toolwrights", 0, "wrench", false, "local");
    let foot = `<div style="margin-top:auto; display:flex; align-items:center; gap:4px; padding:6px 4px 0; border-top:1px solid ${t["line"]};">${ibtn(t, "archive", 15, "Archive")}${ibtn(t, "settings", 15, "Settings")}<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; padding:0 6px; font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${dot(t["green"], 6)} 2 machines</span></div>`;
    let brand = `<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 4px 0 10px;"><span style="font-family:${HAND}; font-size:22px; font-weight:600; color:${t["ink"]};">Tend</span><span style="flex:1;"></span>${ibtn(t, "panel_left", 15, "Collapse")}</div>`;
    return `<aside style="display:flex; flex-direction:column; width:${SIDEBAR}px; flex:none; padding:0 8px 8px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]}; overflow:hidden;">${brand}${body}${foot}</aside>`;
}
export function pane_tab(t: Palette, label: string, kind: string, active = false, state: string | null = null) {
    let ic = lookup({
        "session": "leaf", "desk": "git", "context": "users", "prs": "git", "term": "terminal", "inbox": "inbox", "archive": "archive", "settings": "settings"
    }, kind);
    let color = active ? t["ink"] : t["muted"];
    let bg = active ? t["surface"] : "transparent";
    let border = active ? `border:1px solid ${t["line"]}; border-bottom-color:${t["surface"]};` : "border:1px solid transparent;";
    let st = state ? dot(lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state), 6, state === "rest") : "";
    let x = active ? `<span style="color:${t["faint"]}; margin-left:2px;">${icon("x", 11)}</span>` : "";
    return `<div style="display:flex; align-items:center; gap:7px; height:32px; margin-bottom:-1px; padding:0 10px; border-radius:7px 7px 0 0; background:${bg}; ${border} font-size:12.5px; font-weight:500; color:${color}; white-space:nowrap; max-width:260px;"><span style="color:${t["muted"]};">${icon(ic, 13)}</span><span style="overflow:hidden; text-overflow:ellipsis;">${label}</span>${st}${x}</div>`;
}
export function pane(t: Palette, tabs: readonly (readonly [
    string,
    string,
    boolean?,
    string?
])[], body: string, focused = false, w = "1fr") {
    let tabs_html = tabs.map((tb) => pane_tab(t, ...tb)).join("");
    let strip = `<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0 8px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};">${tabs_html}${ibtn(t, "plus", 13, "New tab", undefined, "height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span><div style="display:flex; gap:1px; margin-bottom:3px;">${ibtn(t, "split", 14, "Split right", undefined, "height:26px; width:26px;")}${ibtn(t, "dots", 14, "More", undefined, "height:26px; width:26px;")}</div></div>`;
    let ring = focused ? `box-shadow: inset 0 0 0 1px ${t["line_strong"]};` : "";
    return `<section style="display:flex; flex-direction:column; min-width:0; min-height:0; background:${t["surface"]}; ${ring}">${strip}${body}</section>`;
}
export function session_head(t: Palette, name: string, meta: string, state_word: string, state: string, menu = false) {
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let menu_html = "";
    if (menu) {
        let rows = [
            ["Rename", "R"] as const,
            ["Split right", "⌘\\"] as const,
            ["Split down", "⌘⇧\\"] as const,
            ["Open board", "B"] as const,
            ["Move to…", ""] as const,
            ["Copy session id", ""] as const,
            ["Archive", "⌘E"] as const,
            ["Kill", ""] as const
        ];
        let items = rows.map(([label, k]) => `<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${label === "Kill" ? t["red"] : t["ink"]}; ${label === "Rename" ? "background:" + t["hover"] + ";" : ""}"><span>${label}</span>${k ? kbd(t, k) : ""}</div>`).join("");
        menu_html = `<div style="position:absolute; top:44px; right:8px; width:200px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:3;">${items}</div>`;
    }
    return `<div style="position:relative; display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div style="min-width:0;"><div style="display:flex; align-items:center; gap:8px; font-size:14.5px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</div><div style="font-size:11.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${meta}</div></div><span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]}; white-space:nowrap;">${dot(col, 7, state === "rest")} ${state_word}</span>${ibtn(t, "shapes", 15, "Board · B")}${ibtn(t, "dots", 15, "More", menu)}${menu_html}</div>`;
}
export function trace(t: Palette, kind: string, label: string, arg: string) {
    let ic = lookup({
        "think": "brain", "bash": "terminal", "read": "file", "mcp": "wrench"
    }, kind);
    return `<div style="display:flex; align-items:center; gap:8px; height:24px; font-size:12px; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_r", 11)}</span>${icon(ic, 12)}<span style="font-weight:500;">${label}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${arg}</span></div>`;
}
export function composer(t: Palette, placeholder: string, model = "Kimi K3", level = "xhigh", primary: string | null = null, running = false, state: readonly [
    string,
    string
] = ["settled", "live"] as const) {
    let send = `<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border:0; border-radius:50%; background:${running ? t["red"] : t["ink"]}; color:${t["paper"]}; cursor:pointer;">${icon(running ? "square" : "send", 13)}</button>`;
    if (primary) {
        send = press(t, primary, "primary", "bolt", "sm");
    }
    return `<div style="margin-top:auto; padding:8px 16px 6px;"><div style="border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; box-shadow:${t["shadow"]};"><div style="padding:10px 12px 2px; font-size:13.5px; color:${t["faint"]};">${placeholder}</div><div style="display:flex; align-items:center; gap:2px; padding:4px 6px 6px;">${ibtn(t, "paperclip", 14)}${press(t, model, "ghost", null, "sm")}${press(t, level, "ghost", null, "sm")}<span style="flex:1;"></span>${send}</div></div><div style="display:flex; align-items:center; gap:10px; padding:5px 6px 0; font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${dot(lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state[1]), 6, state[1] === "rest")} ${state[0]}<span>MCP 3</span><span>LSP on</span><span>41k · $0.12</span></div></div>`;
}
export function chat_body(t: Palette, name: string, meta: string, state_word: string, state: string, lines: readonly string[], placeholder = "Message…", menu = false, running = false) {
    let content = lines.join("");
    return session_head(t, name, meta, state_word, state, menu) + `<div style="flex:1; min-height:0; overflow:hidden; padding:14px 20px 0;">${content}</div>` + composer(t, placeholder, undefined, undefined, undefined, running, [state_word, state] as const);
}
export function user(t: Palette, text: string) {
    return `<div style="display:flex; justify-content:flex-end; margin:6px 0 10px;"><div style="max-width:88%; padding:8px 12px; border-radius:10px; background:${t["paper_deep"]}; font-size:13.5px; line-height:1.5; color:${t["ink"]};">${text}</div></div>`;
}
export function para(t: Palette, text: string) {
    return `<p style="margin:8px 0; font-size:13.5px; line-height:1.55; color:${t["ink"]};">${text}</p>`;
}
export function shell(t: Palette, menu = true) {
    let left_lines = [user(t, "Check today's sprint grooming on Fireflies and pull the action points that were on my plate."), trace(t, "think", "Thinking", ""), para(t, "I'll load the Fireflies skill to get your meeting data."), trace(t, "read", "read", "~/.pi/agent/skills/fireflies/SKILL.md"), trace(t, "mcp", "mcp", "fireflies · get_transcripts"), para(t, "Connected — today's <strong>Sprint Grooming</strong> (71 min, Tiago)."), `<h4 style="margin:12px 0 4px; font-size:13px; font-weight:600; color:${t["ink"]};">3 confirmed, 2 Fireflies missed</h4>`, para(t, "<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff…”</em>"), para(t, "<strong>2. Missed — retention / cascading-deletion spike.</strong> A research spike starting at the Org entity."), para(t, "<strong>Net: Fireflies caught 3 of 5.</strong> Telemetry cleanup, the retention spike, Linear project cleanup, the lifecycle breakdown, Jackson's first-run list.")];
    let right_lines = [user(t, "Scope THE-4335 — accept net-new Deadline notifications. Keep it small."), trace(t, "think", "Thinking", ""), trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts"), trace(t, "bash", "bash", "rg -n 'deadline' apps/pred-eng/src | head -40"), para(t, "Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately."), option_card(t, "A", "Emit only", "pred-eng emits idempotent source events; the dashboard ignores them until THE-4398 lands. ~1 day.", true), option_card(t, "B", "Emit + deliver", "also the per-case subscription table and the first delivery path. ~3 days, touches RLS.")];
    let left = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], chat_body(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "settled", "live", left_lines, undefined, menu), true);
    let right = pane(t, [
        ["Assess Deadline Notifications Ticket Scope", "session", true, "needs"] as const,
        ["#3268", "desk", false] as const
    ], chat_body(t, "Assess Deadline Notifications Ticket Scope", "Workers · dev-brian · monorepo/main · Kimi K3 · 41m", "needs you", "needs", right_lines, "Answer, or steer…"));
    let stage = `<main style="display:grid; grid-template-columns:1fr 6px 1fr; flex:1; min-width:0; background:${t["paper"]};">${left}<div style="background:${t["paper"]}; border-left:1px solid ${t["line"]}; border-right:1px solid ${t["line"]};"></div>${right}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}${stage}</div>` + FOOT;
}
export function subagent(t: Palette, name: string, state: string, word: string, age: string, hand: string, open_ = false, body: string | null = null, returned: string | null = null) {
    /** A background worker delegated from this conversation, printed where the
      delegation happened — folded like a trace, with the child's own word. */
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let head_row = `<div style="display:flex; align-items:center; gap:8px; height:30px; padding:0 8px; border-radius:6px; background:${open_ ? t["paper"] : "transparent"}; font-size:12.5px;"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}</span><span style="color:${t["muted"]};">${icon("users", 13)}</span><span style="font-weight:600; color:${t["ink"]};">${name}</span>${dot(col, 6, state === "rest")}<span style="color:${t["muted"]};">${word === "returned" ? icon("check", 12, 2.2, "display:inline; vertical-align:-2px; margin-right:4px; color:" + t["green"]) : ""}${word} · ${age}</span><span style="flex:1; min-width:0; font-family:${HAND}; font-size:15px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${hand}</span><span style="display:flex; gap:1px;">${ibtn(t, "split", 13, "Open beside", undefined, "width:24px; height:24px;")}${ibtn(t, "dots", 13, undefined, undefined, "width:24px; height:24px;")}</span></div>`;
    let inner = "";
    if (open_ && body) {
        inner = `<div style="margin:2px 0 6px 14px; padding:4px 0 6px 12px; border-left:2px solid ${t["line_strong"]};">${body}<div style="display:flex; align-items:center; gap:4px; height:30px; margin-top:6px; padding:0 4px 0 10px; border-radius:15px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; max-width:420px;"><span style="flex:1; font-size:12.5px; color:${t["faint"]};">Steer ${name}…</span><span style="display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; background:${t["ink"]}; color:${t["paper"]};">${icon("send", 11)}</span></div></div>`;
    }
    if (returned) {
        inner += `<div style="margin:0 0 6px 34px; font-size:12.5px; color:${t["muted"]};">${icon("check", 12, 2.2, "display:inline; vertical-align:-2px; margin-right:6px; color:" + t["green"])}returned · ${returned}</div>`;
    }
    return `<div style="margin:6px 0;">${head_row}${inner}</div>`;
}
export function worker_row(t: Palette, name: string, state: string, word: string, age: string, chips: readonly string[], hand: string | null = null, hover = false, inside: readonly (readonly [
    string,
    string,
    string,
    string,
    readonly string[],
    string?,
    boolean?,
    never?,
    boolean?
])[] | null = null, child = false) {
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let bg = hover ? t["hover"] : "transparent";
    let acts = hover ? `<div style="display:flex; gap:1px;">${ibtn(t, "pencil", 13, "Rename", undefined, "width:24px; height:24px;")}${ibtn(t, "split", 13, "Open beside", undefined, "width:24px; height:24px;")}${ibtn(t, "dots", 13, "More", undefined, "width:24px; height:24px;")}</div>` : `<div style="width:74px;"></div>`;
    let chips_html = chips.map((c) => chip(t, c)).join("");
    let hand_html = hand ? `<span style="font-family:${HAND}; font-size:15px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${hand}</span>` : "";
    let dim = state === "rest" ? t["muted"] : t["ink"];
    let fold = inside ? `<span style="display:inline-flex; align-items:center; gap:4px; margin-left:8px; flex:none; white-space:nowrap; font-family:${MONO}; font-size:11px; font-weight:400; color:${t["muted"]};">${icon("chevron_d", 11)}${inside.length} inside</span>` : "";
    let tree = child ? `<span style="position:absolute; left:16px; top:-6px; width:10px; height:24px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 6px;"></span>` : "";
    let pad = child ? "0 8px 0 34px" : "0 8px 0 12px";
    let out = `<div style="position:relative; display:grid; grid-template-columns:14px minmax(200px, 1.1fr) 110px minmax(0, 1fr) auto 40px auto; align-items:center; gap:12px; height:38px; padding:${pad}; border-radius:6px; background:${bg}; border-bottom:1px solid ${t["line"]};">${tree}${dot(col, 7, state === "rest")}<span style="display:flex; align-items:center; min-width:0; font-size:13px; font-weight:${child ? 400 : 500}; color:${dim};"><span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span>${fold}</span><span style="font-size:12px; color:${t["muted"]};">${word}</span>${hand_html}<span style="display:flex; gap:4px;">${chips_html}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; text-align:right;">${age}</span>${acts}</div>`;
    if (inside) {
        out += inside.map((c) => worker_row(t, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], true)).join("");
    }
    return out;
}
export function subagents(t: Palette) {
    /** The frontline chat with two background workers printed as subagents. */
    let lines = [user(t, "Split the supervisor work: one worker ranks the boxes, one scopes THE-4335. Keep going yourself on the summary."), trace(t, "think", "Thinking", ""), trace(t, "mcp", "tend", "actions.workers.delegate ×2 · background"), para(t, "Delegated both. I'll keep the summary here and fold their results in when they return."), subagent(t, "rank worker", "live", "working", "14m", "ranking by project now", true, trace(t, "read", "read", "src/daemon-supervisor.ts") + para(t, "Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal.")), subagent(t, "deadline worker", "needs", "needs you", "41m", "two scopes for THE-4335 — which one?", true, para(t, "Two honest scopes — pick one. I lean A.") + option_card(t, "A", "Emit only", "~1 day", true) + option_card(t, "B", "Emit + deliver", "~3 days, touches RLS")), subagent(t, "spike worker", "rest", "returned", "3h", "", undefined, undefined, "the SIGTERM test went green · 2 files · report folded above"), para(t, "Meanwhile the summary: Fireflies caught 3 of 5 action items; the two it missed are the retention spike and Jackson's first-run list.")];
    let header = session_head(t, "Extract Sprint Grooming Action Items", "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", "working", "live");
    header = header.replace("<span style=\"flex:1;\"></span>", () => `<span style="display:inline-flex; align-items:center; gap:6px; margin-left:8px; font-family:${MONO}; font-size:11px; color:${t["muted"]};">${icon("users", 12)} 3 inside</span><span style="flex:1;"></span>`);
    let body = header + `<div style="flex:1; min-height:0; overflow:hidden; padding:14px 20px 0;">${lines.join("")}</div>` + composer(t, "Message…", undefined, undefined, undefined, undefined, ["working", "live"] as const);
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}${stage}</div>` + FOOT;
}
export function contexts(t: Palette, menu = false) {
    let head_row = `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Workers</div><div style="font-size:11.5px; color:${t["muted"]};">dev-brian · 6 sessions · 2 inside · 5 live</div></div><span style="flex:1;"></span>${press(t, "By state", "ghost", "chevron_d", "sm")}${press(t, "New worker", "primary", "plus", "sm")}${ibtn(t, "dots", 15, "Context menu", menu)}</div>`;
    if (menu) {
        let rows = [
            ["Default model", "Kimi K3 · xhigh", false] as const,
            ["Machine", "dev-brian", false] as const,
            ["Reload context", "outdated", false] as const,
            ["Archive all resting", "1", false] as const,
            ["Copy path", "", false] as const,
            ["Close tab", "⌘W", false] as const
        ];
        let items = rows.map(([l, v,]) => `<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${t["ink"]}; ${l === "Default model" ? "background:" + t["hover"] + ";" : ""}"><span>${l}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${v}</span></div>`).join("");
        head_row += `<div style="position:absolute; top:88px; right:8px; width:236px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:9;">${items}</div>`;
    }
    let plate = (label: string, n: string | number) => `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span></div>`;
    let rows = plate("Live", 5) + worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"], "3 of 5 action items were Fireflies' own", undefined, [
        [
            "rank worker", "live", "working", "14m",
            ["monorepo", "main"],
            "ranking by project now"
        ] as const,
        [
            "deadline worker", "needs", "needs you", "41m",
            ["monorepo", "main"],
            "two scopes — which one?"
        ] as const
    ]) + worker_row(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"], "reading the previews router", true) + worker_row(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope THE-4335 — which one?") + worker_row(t, "Demo Deep-Link Comment Selection Improvement", "live", "working", "5h", ["monorepo", "brian/the-4725"], "running the e2e suite again") + worker_row(t, "Simplify Deep-Linked Comment Selection", "live", "settled", "3h", ["monorepo", "main"], "pushed the simplification, 12 files") + plate("Resting", 1) + worker_row(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"]);
    let workers_pane = pane(t, [
        ["Workers", "context", true] as const,
        ["Extract Sprint Grooming…", "session", false, "live"] as const
    ], `<div style="position:relative; display:flex; flex-direction:column; flex:1; min-height:0;">${head_row}<div style="padding:4px 8px;">${rows}</div></div>`, true);
    function pr_row(t: Palette, num: string | number, title: string, age: string, facts: readonly (readonly [
        string,
        string
    ])[], working = false, hover = false, stacked: readonly (readonly [
        string | number,
        string,
        string,
        readonly (readonly [
            string,
            string
        ])[],
        boolean?,
        boolean?,
        never?,
        boolean?
    ])[] | null = null, child = false) {
        let facts_html = facts.map(([f, s]) => `<span style="${s}">${f}</span>`).join(`<span style="color:${t["faint"]};"> · </span>`);
        let bg = hover ? t["hover"] : "transparent";
        let rail = working ? `border-left:2px solid ${t["green"]};` : "border-left:2px solid transparent;";
        let verb = hover ? press(t, "Watch", "quiet", null, "sm") : "";
        let fold = stacked ? `<span style="display:inline-flex; align-items:center; gap:4px; color:${t["muted"]};">${icon("chevron_d", 12)}<span style="font-family:${MONO}; font-size:11px;">${stacked.length} ${stacked.map((c) => !(typeof c[0] === "number")).some(Boolean) ? "inside" : "stacked"}</span></span>` : "";
        let tree = child ? `<span style="position:absolute; left:26px; top:-4px; width:12px; height:26px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 6px;"></span>` : "";
        let pad = child ? "0 8px 0 46px" : "0 8px 0 10px";
        let numtxt = typeof num === "number" ? `#${num}` : "";
        let row = `<div style="position:relative; display:flex; align-items:center; gap:10px; height:42px; padding:${pad}; border-radius:6px; background:${bg}; ${rail}">${tree}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; width:42px;">${numtxt}</span><div style="flex:1; min-width:0;"><div style="font-size:13px; font-weight:500; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</div><div style="display:flex; gap:8px; font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span>${facts_html}</span>${fold}</div></div>${verb}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span></div>`;
        if (stacked) {
            row += stacked.map((c) => pr_row(t, c[0], c[1], c[2], c[3], c[4], c[5], c[6], true)).join("");
        }
        return row;
    }
    let ok = [ci_mark(t, true), ""] as const;
    let bad = [ci_mark(t, false), ""] as const;
    let mu = (s: string) => [s, `color:${t["muted"]};`] as const;
    plate = (label: string, n: string | number) => `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span></div>`;
    let prs_head = `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Pull requests</div><div style="font-size:11.5px; color:${t["muted"]};">example-org/monorepo · 25 open · fixing on · reviewing off</div></div><span style="flex:1;"></span><div style="display:flex; align-items:center; gap:6px; width:180px; height:28px; padding:0 8px; border-radius:6px; border:1px solid ${t["line"]}; color:${t["faint"]}; font-size:12px;">${icon("search", 13)} Filter</div>${ibtn(t, "refresh", 14)}${ibtn(t, "dots", 15)}</div>`;
    let prs_body = plate("Needs you", 1) + pr_row(t, 3075, "feat(db): establish workspace document registry foundation", "28h", [
        bad,
        ["changes requested", `color:${t["amber"]};`] as const,
        mu("conflict")
    ], undefined, true, [[
            3131, "feat(db): registry migrations + RLS on top of #3075", "26h",
            [ok, mu("waits on #3075")]
        ] as const]) + plate("Working", 1) + pr_row(t, 3268, "fix(dashboard): select deep-linked comment card", "6h", [
        ok,
        ["fixing", `color:${t["green"]};`] as const,
        mu("17 threads")
    ], true, undefined, [[
            "lane", "fix lane · round 3 · replying to 4 threads", "22m",
            [
                ["working", `color:${t["green"]};`] as const,
                mu("Kimi K3")
            ]
        ] as const]) + plate("Yours", 10) + pr_row(t, 3119, "docs(arch): ADR-053 — notification system", "8d", [bad, mu("ADR approval gate · auto merge on")]) + pr_row(t, 3080, "ci: canary OpenCode on sandbox Vertex identity", "7h", [ok, mu("watched"), mu("queued behind #3129")]) + pr_row(t, 3307, "fix(dashboard): harden mention composer selection", "6h", [ok, mu("waiting on @alanpog")]) + plate("Market", 10) + pr_row(t, 3220, "feat(auth): add reset-email deliverability diagnostics", "47h", [mu("with their author")]) + pr_row(t, 3303, "feat(devservers): least-privilege sandbox-secret access", "21h", [mu("CI + CodeRabbit at head")]) + `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span>Drafts<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">3</span></div>`;
    let prs_pane = pane(t, [
        ["Pull requests", "prs", true] as const,
        ["#3075", "desk", false, "needs"] as const
    ], prs_head + `<div style="padding:2px 8px;">${prs_body}</div>`);
    let stage = `<main style="display:grid; grid-template-columns:1.15fr 6px 1fr; flex:1; min-width:0; background:${t["paper"]};">${workers_pane}<div style="border-left:1px solid ${t["line"]}; border-right:1px solid ${t["line"]};"></div>${prs_pane}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t, "")}${stage}</div>` + FOOT;
}
export function palette(t: Palette) {
    let base = shell(t, false);
    let res = [
        ["Split right", "current pane", "⌘\\", "split", true] as const,
        ["Split down", "current pane", "⌘⇧\\", "split", false] as const,
        ["Move to pane 2 →", "Extract Sprint Grooming…", "", "split", false] as const,
        ["Open beside", "Assess Deadline Notifications Ticket Scope", "", "leaf", false] as const,
        ["Open beside", "#3075 workspace document registry", "", "git", false] as const
    ];
    let rows = res.map(([label, sub, k, ic, on]) => `<div style="display:flex; align-items:center; gap:10px; height:36px; padding:0 12px; border-radius:7px; background:${on ? t["selected"] : "transparent"};"><span style="color:${t["muted"]};">${icon(ic, 15)}</span><span style="font-size:13.5px; color:${t["ink"]};">${label}</span><span style="font-size:12px; color:${t["faint"]};">${sub}</span><span style="flex:1;"></span>${k ? kbd(t, k) : ""}</div>`).join("");
    let box = `<div style="position:absolute; top:120px; left:50%; width:620px; margin-left:-310px; border-radius:12px; background:${t["surface"]}; box-shadow:${t["pop"]}; overflow:hidden; z-index:20;"><div style="display:flex; align-items:center; gap:10px; height:48px; padding:0 16px; border-bottom:1px solid ${t["line"]}; font-size:15px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("search", 16)}</span><span>split</span><span style="width:1px; height:18px; background:${t["ink"]};"></span></div><div style="padding:6px;"><div style="padding:6px 12px 4px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["faint"]};">Actions</div>${rows}</div><div style="display:flex; gap:14px; align-items:center; height:34px; padding:0 14px; border-top:1px solid ${t["line"]}; font-size:11.5px; color:${t["faint"]};"><span>${kbd(t, "↑↓")} move</span><span>${kbd(t, "↵")} run</span><span>${kbd(t, "⌘↵")} open beside</span><span style="flex:1;"></span><span>sessions · PRs · plans · verbs</span></div></div>`;
    let scrim = `<div style="position:absolute; inset:0; background:rgb(0 0 0 / 22%); z-index:10;"></div>`;
    return base.replaceAll("</x-dc>", () => `${scrim}${box}</x-dc>`).replaceAll("<div style=\"display:flex; height:900px;\">", () => "<div style=\"position:relative; display:flex; height:900px;\">");
}
export function new_worker(t: Palette) {
    let base = contexts(t);
    let field = (label: string, body: string) => `<div style="display:flex; flex-direction:column; gap:5px;"><span style="font-size:11.5px; font-weight:500; color:${t["muted"]};">${label}</span>${body}</div>`;
    let pop = `<div style="position:absolute; top:96px; right:410px; width:420px; padding:14px; border-radius:12px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:20;"><div style="font-size:14px; font-weight:600; color:${t["ink"]};">New worker</div><div style="margin-top:10px; display:flex; flex-direction:column; gap:12px;">` + field("Goal", `<div style="min-height:72px; padding:8px 10px; border-radius:8px; border:1px solid ${t["line_strong"]}; background:${t["card"]}; font-size:13.5px; line-height:1.5; color:${t["ink"]};">Scope THE-4335 — accept net-new Deadline notifications. Keep it small; ask before touching RLS.<span style="display:inline-block; width:1px; height:15px; background:${t["ink"]}; vertical-align:-2px;"></span></div>`) + `<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">` + field("Repository", press(t, "monorepo", "quiet", "git", "sm")) + field("Branch", press(t, "main · fresh clone", "quiet", null, "sm")) + field("Model", press(t, "Kimi K3 · xhigh", "quiet", null, "sm")) + field("Where", press(t, "dev-brian", "quiet", null, "sm")) + "</div>" + `<div style="display:flex; align-items:center; gap:8px;"><span style="flex:1; font-size:11.5px; color:${t["faint"]};">${kbd(t, "⌘↵")} start</span>${press(t, "Cancel", "ghost", null, "sm")}${press(t, "Start worker", "primary", "bolt", "sm")}</div>` + "</div></div>";
    return base.replaceAll("</x-dc>", () => `${pop}</x-dc>`).replaceAll("<div style=\"display:flex; height:900px;\">", () => "<div style=\"position:relative; display:flex; height:900px;\">");
}
export function drag(t: Palette) {
    let base = shell(t, false);
    let ghost = `<div style="position:absolute; top:430px; left:1110px; display:flex; align-items:center; gap:8px; height:30px; padding:0 12px; border-radius:7px; background:${t["surface"]}; box-shadow:${t["pop"]}; font-size:12.5px; color:${t["ink"]}; transform:rotate(-2deg); z-index:30;">${dot(t["amber"], 6)} Assess Deadline Notifications Scope</div>`;
    let wash = `<div style="position:absolute; top:40px; left:1140px; width:300px; height:860px; background:rgb(91 99 201 / 18%); box-shadow:inset 3px 0 0 ${t["accent"]}; z-index:25;"></div><div style="position:absolute; top:470px; left:1150px; padding:4px 8px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; z-index:31;">Split right</div>`;
    return base.replaceAll("</x-dc>", () => `${wash}${ghost}</x-dc>`).replaceAll("<div style=\"display:flex; height:900px;\">", () => "<div style=\"position:relative; display:flex; height:900px;\">");
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("Main.dc.html", shell(S2_LIGHT));
    write("S2ShellDark.dc.html", shell(S2_DARK));
    write("S2Contexts.dc.html", contexts(S2_LIGHT));
    write("S2ContextsMenu.dc.html", contexts(S2_LIGHT, true));
    write("S2ContextsDark.dc.html", contexts(S2_DARK));
    write("S2Palette.dc.html", palette(S2_LIGHT));
    write("S2NewWorker.dc.html", new_worker(S2_LIGHT));
    write("S2Drag.dc.html", drag(S2_LIGHT));
    write("S2Subagents.dc.html", subagents(S2_LIGHT));
    write("S2SubagentsDark.dc.html", subagents(S2_DARK));
}
if (import.meta.main)
    generate();
