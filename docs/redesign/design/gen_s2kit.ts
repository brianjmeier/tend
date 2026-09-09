import { writeFileSync } from "node:fs";
import { sheet_chrome } from "./gen_board";
import { composer,pane_tab,para,session_head,trace,user,worker_row } from "./gen_s2";
import { FOOT,HAND,MONO,S2_DARK,S2_LIGHT,SANS,chip,ci_mark,dot,head,ibtn,icon,kbd,note_text,option_card,press,type Palette } from "./lib";
/** Stage 2 — the design system sheet: tokens, type, lines & surfaces,
presses, chips, the state-dot language, icons, sidebar rows, pane tabs,
session header, list rows, traces, composer, palette rows, board chrome. */
export const W = 1240;
export function sec(gap = 10, t: Palette, title: string, ...items: string[]) {
    return `<div style="display:flex; flex-direction:column; gap:${gap}px;"><div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">${title}</div>` + items.join("") + "</div>";
}
export function row(gap = 8, ...xs: string[]) {
    return `<div style="display:flex; gap:${gap}px; align-items:center; flex-wrap:wrap;">` + xs.join("") + "</div>";
}
export function swatch(t: Palette, name: string, value: string | number, text: string | null = null) {
    let fg = text || (!(["ink"] as const).some(item => item === name) ? t["ink"] : t["paper"]);
    return `<div style="display:flex; flex-direction:column; gap:4px; width:118px;"><div style="height:44px; border-radius:7px; background:${value}; border:1px solid ${t["line"]};"></div><span style="font-size:11.5px; font-weight:500; color:${t["ink"]};">${name}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${value}</span></div>`;
}
export function kit(t: Palette) {
    let type_row = (name: string, size: number, weight: number, fam: string, sample: string, extra = "") => `<div style="display:grid; grid-template-columns:150px 1fr; align-items:baseline; gap:12px;"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${name} · ${size}px/${weight}</span><span style="font-family:${fam}; font-size:${size}px; font-weight:${weight}; color:${t["ink"]}; ${extra}">${sample}</span></div>`;
    let lab = (html: string, name: string) => `<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;">${html}<span style="font-family:${MONO}; font-size:9.5px; color:${t["faint"]};">${name}</span></span>`;
    let dots = row(18, ...[...[
            [t["green"], false, "settled"] as const,
            [t["green"], false, "working (pulses)"] as const,
            [t["amber"], false, "needs you"] as const,
            [t["red"], false, "broken · lost"] as const,
            [t["green"], true, "queued"] as const,
            [t["faint"], true, "resting"] as const,
            [t["faint"], true, "gone (card greyed)"] as const,
            [t["accent"], false, "unread (inbox only)"] as const
        ].map(([c, h, w]) => `<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(c, 7, h)} ${w}</span>`), ...[`<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(t["faint"], 7, true)} ${icon("check", 12, 2.2, "display:inline; vertical-align:-2px; color:" + t["green"])} returned</span>`]]);
    let icons = row(4, ...["leaf", "users", "git", "list", "terminal", "wrench", "shapes", "inbox", "map", "search", "settings", "archive", "plus", "x", "dots", "split", "panel_left", "pencil", "play", "square", "send", "paperclip", "brain", "file", "external", "check", "refresh", "bolt", "clock", "command", "kbd"].map((n) => `<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px; width:52px; color:${t["muted"]};">${icon(n, 16)}<span style="font-family:${MONO}; font-size:9.5px; color:${t["faint"]};">${n}</span></span>`));
    let tabs = `<div style="display:flex; align-items:flex-end; gap:2px; height:40px; padding:8px 8px 0; width:760px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]}; border-radius:8px 8px 0 0;">` + pane_tab(t, "Extract Sprint Grooming Action Items", "session", true, "live") + pane_tab(t, "#3075", "desk", false, "needs") + pane_tab(t, "Workers", "context", false) + pane_tab(t, "dev-brian · zsh", "term", false, "live") + `${ibtn(t, "plus", 13, undefined, undefined, "height:26px; width:26px; margin-bottom:3px;")}<span style="flex:1;"></span>` + `<div style="display:flex; gap:1px; margin-bottom:3px;">${ibtn(t, "split", 14, undefined, undefined, "height:26px; width:26px;")}${ibtn(t, "dots", 14, undefined, undefined, "height:26px; width:26px;")}</div></div>`;
    let header = `<div style="width:760px; background:${t["surface"]}; border:1px solid ${t["line"]}; border-radius:8px; overflow:hidden;">${session_head(t, "Assess Deadline Notifications Ticket Scope", "Workers · dev-brian · monorepo/main · Kimi K3 · 41m", "needs you", "needs")}</div>`;
    let side_rows = `<div style="width:244px; padding:6px 8px; background:${t["paper_deep"]}; border:1px solid ${t["line"]}; border-radius:8px;"><div style="display:flex; align-items:center; gap:7px; height:28px; padding:0 8px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span><span style="color:${t["muted"]};">${icon("users", 14)}</span><span style="flex:1;">Workers</span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">dev-brian</span><span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">6</span><span style="color:${t["faint"]};">${icon("plus", 12)}</span></div>` + [
        ["Extract Sprint Grooming Action Items", t["green"], "live", "2h", true] as const,
        ["Assess Deadline Notifications", t["amber"], "needs", "41m", false] as const,
        ["Investigate Missing Tend Workers", t["faint"], "rest", "3d", false] as const
    ].map(([n, c, st, a, on]) => `<div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 26px; border-radius:6px; background:${on ? t["selected"] : "transparent"}; font-size:12.5px; color:${st === "rest" ? t["muted"] : t["ink"]};">${dot(c, 6, st === "rest")}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${n}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${a}</span></div>`).join("") + "</div>";
    let ok = [ci_mark(t, true), ""] as const;
    let bad = [ci_mark(t, false), ""] as const;
    let mu = (s: string) => [s, `color:${t["muted"]};`] as const;
    let pr_row = (num: string | number, title: string, age: string, facts: readonly (readonly [
        string,
        string
    ])[], working = false, hover = false) => `<div style="display:flex; align-items:center; gap:10px; height:42px; padding:0 8px 0 10px; border-radius:6px; background:${hover ? t["hover"] : "transparent"}; border-left:2px solid ${working ? t["green"] : "transparent"};"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]}; width:42px;">#${num}</span><div style="flex:1; min-width:0;"><div style="font-size:13px; font-weight:500; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</div><div style="font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">` + facts.map(([f, s]) => `<span style="${s}">${f}</span>`).join(`<span style="color:${t["faint"]};"> · </span>`) + "</div></div>" + (hover ? press(t, "Watch", "quiet", null, "sm") : "") + `<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span></div>`;
    let lists = `<div style="width:760px; padding:4px 8px; background:${t["surface"]}; border:1px solid ${t["line"]}; border-radius:8px;">` + worker_row(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"], "reading the previews router", true) + worker_row(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"], "two ways to scope THE-4335 — which one?") + worker_row(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"]) + `<div style="height:8px;"></div>` + pr_row(3268, "fix(dashboard): select deep-linked comment card", "6h", [
        ok,
        ["fixing", `color:${t["green"]};`] as const,
        mu("17 threads")
    ], true) + pr_row(3075, "feat(db): establish workspace document registry foundation", "28h", [
        bad,
        ["changes requested", `color:${t["amber"]};`] as const,
        mu("conflict")
    ], undefined, true) + "</div>";
    let chat = `<div style="width:760px; padding:12px 16px 0; background:${t["surface"]}; border:1px solid ${t["line"]}; border-radius:8px;">` + user(t, "Scope THE-4335 — keep it small.") + trace(t, "think", "Thinking", "") + trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts") + trace(t, "bash", "bash", "rg -n 'deadline' apps/pred-eng/src | head -40") + trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows") + para(t, "Two honest scopes for THE-4335 — pick one. I lean A.") + option_card(t, "A", "Emit only", "pred-eng emits idempotent source events. ~1 day.", true) + option_card(t, "B", "Emit + deliver", "also the subscription table. ~3 days, touches RLS.") + option_card(t, "A", "Emit only", "pred-eng emits idempotent source events. ~1 day.", undefined, true) + option_card(t, "B", "Emit + deliver", "also the subscription table. ~3 days, touches RLS.").replace("<div style=\"", () => "<div style=\"opacity:.6; ") + composer(t, "Message…").replaceAll("padding:8px 16px 6px", () => "padding:8px 0 10px") + "</div>";
    let menu_rows = [
        ["Rename", "R"] as const,
        ["Split right", "⌘\\"] as const,
        ["Archive", "⌘E"] as const,
        ["Kill", ""] as const
    ];
    let menu = `<div style="width:200px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]};">` + menu_rows.map(([l, k]) => `<div style="display:flex; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${l === "Kill" ? t["red"] : t["ink"]}; ${l === "Rename" ? "background:" + t["hover"] + ";" : ""}"><span>${l}</span>${k ? kbd(t, k) : ""}</div>`).join("") + "</div>";
    let pal = `<div style="width:520px; border-radius:12px; background:${t["surface"]}; box-shadow:${t["pop"]}; overflow:hidden;"><div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 14px; border-bottom:1px solid ${t["line"]}; font-size:14px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("search", 15)}</span>split</div><div style="padding:6px;">` + [
        ["Split right", "current pane", "⌘\\", "split", true] as const,
        ["Open beside", "Assess Deadline Notifications", "", "leaf", false] as const
    ].map(([l, s, k, ic, on]) => `<div style="display:flex; align-items:center; gap:10px; height:34px; padding:0 12px; border-radius:7px; background:${on ? t["selected"] : "transparent"};"><span style="color:${t["muted"]};">${icon(ic, 14)}</span><span style="font-size:13px; color:${t["ink"]};">${l}</span><span style="font-size:12px; color:${t["faint"]};">${s}</span><span style="flex:1;"></span>${k ? kbd(t, k) : ""}</div>`).join("") + "</div></div>";
    let sw = (c: string, on = false) => `<span style="width:14px; height:14px; border-radius:50%; background:${c}; box-shadow:${on ? "0 0 0 2px " + t["surface"] + ", 0 0 0 3px " + t["ink"] : "none"};"></span>`;
    let island = `<div style="display:inline-flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; white-space:nowrap;"><span style="font-size:12px; color:${t["muted"]};">2 selected</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span><span style="display:flex; gap:7px; align-items:center;">${sw(t["ink"], true)}${sw(t["accent"])}${sw(t["green"])}${sw(t["amber"])}${sw(t["red"])}${sw(t["faint"])}</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span><span style="display:flex; gap:2px; font-family:${MONO}; font-size:11px; color:${t["muted"]};"><span style="padding:2px 5px;">S</span><span style="padding:2px 5px; border-radius:4px; background:${t["selected"]}; color:${t["ink"]};">M</span><span style="padding:2px 5px;">L</span><span style="padding:2px 5px; font-weight:700;">B</span></span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span><span style="display:flex; gap:10px; font-size:12.5px; color:${t["ink"]};"><span>Link</span><span>Duplicate</span><span style="color:${t["red"]};">Delete</span></span></div>`;
    let board_bits = `<div style="position:relative; width:760px; height:150px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["surface"]}; background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size:22px 22px; overflow:hidden;">` + sheet_chrome(t).replaceAll("bottom:12px", () => "bottom:10px") + `<div style="position:absolute; left:16px; top:60px;">${island}</div>` + `<span style="position:absolute; left:600px; top:108px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:${t["surface"]}; box-shadow:${t["shadow"]}; font-family:${HAND}; font-size:15px; color:${t["amber"]};">${dot(t["amber"], 6)} pi · rewording the question</span>` + "</div>";
    let tokens = row(12, swatch(t, "paper", t["paper"]), swatch(t, "paper deep", t["paper_deep"]), swatch(t, "surface", t["surface"]), swatch(t, "card", t["card"]), swatch(t, "ink", t["ink"]), swatch(t, "muted", t["muted"]), swatch(t, "faint", t["faint"]), swatch(t, "accent", t["accent"]), swatch(t, "green", t["green"]), swatch(t, "amber", t["amber"]), swatch(t, "red", t["red"]));
    let lines = row(undefined, `<div style="width:150px; height:52px; border-radius:8px; background:${t["card"]}; border:1px solid ${t["line"]}; box-shadow:${t["shadow"]};"></div>`, `<div style="width:150px; height:52px; border-radius:8px; background:${t["surface"]}; border:1px solid ${t["line_strong"]};"></div>`, `<div style="width:150px; height:52px; border-radius:8px; background:${t["paper_deep"]};"></div>`, `<div style="width:150px; height:52px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]};"></div>`, `<div style="width:150px; height:52px; border-radius:8px; background:${t["selected"]};"></div>`, note_text(t, "line 8% · line-strong 14% · resting = deeper paper · popover = shadow + 6% ring · selected = 6% ink wash"));
    let radii = row(undefined, ...[
        ["chip", 4] as const,
        ["row", 5] as const,
        ["press", 6] as const,
        ["tab", 7] as const,
        ["card", 8] as const,
        ["menu", 8] as const,
        ["pane", 10] as const,
        ["palette", 12] as const
    ].map(([n, r]) => `<span style="display:inline-flex; align-items:center; justify-content:center; width:64px; height:36px; border-radius:${r}px; border:1px solid ${t["line_strong"]}; font-family:${MONO}; font-size:10.5px; color:${t["muted"]};">${n} ${r}</span>`));
    let spacing = row(14, ...[4, 6, 8, 10, 12, 14, 16, 20, 24, 32].map((s) => `<span style="display:inline-flex; flex-direction:column; align-items:center; gap:4px;"><span style="width:${s}px; height:${s}px; background:${t["accent_wash"]}; border:1px solid ${t["accent"]};"></span><span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">${s}</span></span>`));
    let body = `<div style="display:flex; flex-direction:column; gap:30px; padding:28px; width:${W}px;">` + sec(undefined, t, "Tokens — colour by role (light / dark pairs in tokens.ts S2_LIGHT · S2_DARK)", tokens) + sec(undefined, t, "Type — system sans; mono for ids, branches, machines, ages; the hand only for the agent's own words", type_row("pane title", 14.5, 600, SANS, "Extract Sprint Grooming Action Items"), type_row("prose", 13.5, 400, SANS, "Assistant text in a pane, 1.55 line-height"), type_row("row title", 13, 500, SANS, "Session or PR name in a list"), type_row("ui", 12.5, 500, SANS, "Presses, tabs, menu rows, sidebar rows"), type_row("meta", 11.5, 400, SANS, "Workers · dev-brian · monorepo/main · 2h"), type_row("eyebrow", 11, 600, SANS, "LIVE · RESTING · ACTIONS", "letter-spacing:.05em; text-transform:uppercase;"), type_row("mono", 11, 400, MONO, "#3075 · monorepo/main · a1b2c3d · 14m"), type_row("hand", 15, 400, HAND, "pi · rewording the question")) + sec(undefined, t, "Lines, surfaces, elevation", lines) + sec(undefined, t, "Radii · spacing (4px step)", radii, spacing) + sec(undefined, t, "State dots — one language everywhere (sidebar, tabs, rows, headers, board cards)", dots) + sec(undefined, t, "Presses & chips", row(undefined, lab(press(t, "New worker", "primary", "plus"), "primary"), lab(press(t, "Start worker", "primary", "bolt"), "primary · icon"), lab(press(t, "GitHub", "quiet", "external"), "quiet · icon"), lab(press(t, "Watch", "quiet"), "quiet"), lab(press(t, "Stop fixing", "danger"), "danger"), lab(press(t, "Kimi K3", "ghost"), "ghost"), lab(press(t, "xhigh", "ghost", null, "sm"), "ghost · sm"), lab(ibtn(t, "dots", 16), "icon"), lab(ibtn(t, "split", 16), "icon"), lab(ibtn(t, "shapes", 16), "icon"), lab(ibtn(t, "plus", 16, undefined, true), "icon · active")), row(undefined, chip(t, "monorepo"), chip(t, "main"), chip(t, "brian/the-4725"), chip(t, "yours", "neutral", false), chip(t, "needs you", "amber", false), chip(t, "conflict", "red", false), chip(t, "queued", "accent", false), chip(t, "2", "accent"), kbd(t, "⌘K"), kbd(t, "⌘\\\\"), kbd(t, "⌘↵"), kbd(t, "R"))) + sec(undefined, t, "Icons — lucide, 16px, 1.75 stroke, one weight; never emoji", icons) + sec(undefined, t, "Sidebar — section header (chevron · icon · name · machine · count · +) and rows (dot · name · age)", side_rows) + sec(undefined, t, "Pane tab strip — icon · name · state dot · × ; + adds a tab; split and ⋯ at the end", tabs) + sec(undefined, t, "Session header — name (inline rename) · crumb line · state · board · ⋯ (every verb)", header) + sec(undefined, t, "List rows — worker row (dot · name · word · hand line · chips · age · hover verbs) and PR row (id · title · ≤3 facts · verb on hover · age)", lists) + sec(undefined, t, "Conversation — user block, traces (chevron · icon · verb · mono arg), prose, answer presses, composer (attach · model · thinking · send)", chat) + sec(undefined, t, "Menus & palette", row(24, menu, pal)) + sec(undefined, t, "Board chrome — floating islands on the sheet: boards, zoom, selection island, presence, tool strip with key hints", board_bits) + "</div>";
    return head(t) + body + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("S2Kit.dc.html", kit(S2_LIGHT));
    write("S2KitDark.dc.html", kit(S2_DARK));
}
if (import.meta.main)
    generate();
