import { writeFileSync } from "node:fs";
import { board_head,divider,sheet } from "./gen_board";
import { composer,contexts,pane,para,trace,user } from "./gen_s2";
import { FOOT,HAND,MONO,S2_DARK,S2_LIGHT,chip,ci_mark,dot,head,ibtn,icon,lookup,press,type Palette } from "./lib";
/** Stage 2 on a phone (390×844) and a tablet (1180×820 landscape, 820×1180
portrait). Same tokens, same pieces; the shell folds by width:
  ≥1100  sidebar + N panes, sheet beside the chat (vertical divider)
  700–1100 sidebar as a rail or a slide-over, 1–2 panes; portrait → the
         sheet stacks ABOVE the chat (horizontal divider)
  <700   one pane, stack navigation; the sheet fills the screen and the
         chat becomes a bottom drawer. No splits, no detach. */
export const [PW, PH] = [390, 844] as const;
export function phone_frame(t: Palette, body: string) {
    return head(t, "body { overflow:hidden; }") + `<div style="display:flex; flex-direction:column; width:${PW}px; height:${PH}px; background:${t["paper"]}; overflow:hidden;">${body}</div>` + FOOT;
}
export function phone_bar(t: Palette, title: string | null = null, back: string | boolean | null = null, right = "", sub: string | null = null, state: readonly [
    string,
    string
] | null = null) {
    /** 44px bar under the (real) status bar; 54px top inset left for it. */
    let left = "";
    if (back) {
        left = `<button type="button" style="display:inline-flex; align-items:center; gap:2px; height:44px; padding:0 8px 0 4px; border:0; background:transparent; color:${t["ink"]}; font-size:15px;">${icon("chevron_l", 20)}</button>`;
    }
    else {
        left = `<span style="font-family:${HAND}; font-size:22px; font-weight:600; color:${t["ink"]}; padding-left:16px;">Tend</span>`;
    }
    let st = state ? `<span style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${t["muted"]};">${dot(state[1], 7, state[0] === "resting")} ${state[0]}</span>` : "";
    let mid = "";
    if (title) {
        mid = `<div style="flex:1; min-width:0; padding:0 4px;"><div style="font-size:15px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</div>` + (sub ? `<div style="font-size:11.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${sub}</div>` : "") + "</div>";
    }
    else {
        mid = "<span style=\"flex:1;\"></span>";
    }
    return `<div style="padding-top:54px; background:${t["paper"]}; border-bottom:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; height:48px; padding:0 8px 0 4px;">${left}${mid}${st}${right}</div></div>`;
}
export function tbtn(t: Palette, name: string, active = false, badge: string | null = null) {
    let b = badge ? `<span style="position:absolute; right:4px; bottom:4px; display:inline-grid; place-items:center; width:12px; height:12px; border-radius:3px; background:${t["surface"]}; color:${t["muted"]};">${icon(badge, 9, 2.2)}</span>` : "";
    return `<span style="position:relative; display:inline-flex;"><button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; padding:0; border:0; border-radius:8px; background:${active ? t["selected"] : "transparent"}; color:${active ? t["ink"] : t["muted"]};">${icon(name, 20)}</button>${b}</span>`;
}
export function phone_pair(t: Palette) {
    let body = `<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; flex:1; gap:28px; padding:0 28px;"><div style="display:flex; align-items:center; gap:8px; color:${t["ink"]};">${icon("leaf", 26, 1.6)}<span style="font-family:${HAND}; font-size:34px; font-weight:600;">Tend</span></div><div style="display:flex; flex-direction:column; gap:10px; width:100%;"><div style="display:flex; align-items:center; justify-content:center; height:56px; border-radius:12px; border:1px solid ${t["line_strong"]}; background:${t["surface"]}; font-family:${MONO}; font-size:24px; letter-spacing:.18em; color:${t["faint"]};">XXXX-XXXX</div><button type="button" style="height:48px; border:0; border-radius:12px; background:${t["ink"]}; color:${t["paper"]}; font-size:15px; font-weight:600;">Pair</button><button type="button" style="display:inline-flex; align-items:center; justify-content:center; gap:8px; height:44px; border:0; border-radius:12px; background:transparent; color:${t["muted"]}; font-size:14px;">${icon("kbd", 16)} Scan the code instead</button></div><div style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">Settings › Phone on your Mac</div></div>`;
    return phone_frame(t, body);
}
export function prow(t: Palette, name: string, state: string, age: string, indent = true, glyph: string | null = null, children: readonly (readonly [
    string,
    string,
    string,
    boolean?,
    string?,
    never?,
    boolean?
])[] | null = null, child = false) {
    let col = lookup({ "live": t["green"], "needs": t["amber"], "rest": t["faint"] }, state);
    let g = glyph ? `<span style="color:${t["faint"]};">${icon(glyph, 12)}</span>` : "";
    let fold = children ? `<span style="color:${t["faint"]};">${icon("chevron_d", 13)}</span>` : "";
    let tree = child ? `<span style="position:absolute; left:34px; top:-2px; width:10px; height:24px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 6px;"></span>` : "";
    let pad = child ? 48 : indent ? 28 : 16;
    let out = `<div style="position:relative; display:flex; align-items:center; gap:10px; height:44px; padding:0 16px 0 ${pad}px; font-size:${child ? 14 : 15}px; color:${state === "rest" ? t["muted"] : t["ink"]};">${tree}${dot(col, 8, state === "rest")}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span>${g}${fold}<span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${age}</span><span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
    if (children) {
        out += children.map((c) => prow(t, c[0], c[1], c[2], c[3], c[4], c[5], true)).join("");
    }
    return out;
}
export function psection(t: Palette, label: string, count: string | number, machine: string, icon_name: string, open_ = true, add = true) {
    return `<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 12px 0 16px; margin-top:6px; font-size:15px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 14)}</span><span style="color:${t["muted"]};">${icon(icon_name, 16)}</span><span style="flex:1;">${label}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${machine}</span><span style="font-family:${MONO}; font-size:12px; color:${t["faint"]};">${count}</span>` + (add ? `<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; border:0; border-radius:8px; background:transparent; color:${t["muted"]};">${icon("plus", 16)}</button>` : "") + "</div>";
}
export function phone_home(t: Palette) {
    let bar = phone_bar(t, undefined, undefined, `${tbtn(t, "archive")}${tbtn(t, "settings")}`);
    let search = `<div style="margin:10px 16px 4px; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:15px;">${icon("search", 16)}<span style="flex:1;">Jump to…</span></div>`;
    let inbox = `<div style="display:flex; align-items:center; gap:10px; height:44px; padding:0 16px; font-size:15px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("inbox", 18)}</span><span style="flex:1;">Inbox</span>${chip(t, "5", "accent")}<span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
    let body = bar + `<div style="flex:1; overflow:hidden;">${search}${inbox}` + psection(t, "Workers", 6, "dev-brian", "users") + prow(t, "Extract Sprint Grooming Action Items", "live", "2h", undefined, "shapes", [
        ["rank worker", "live", "14m"] as const,
        ["deadline worker", "needs", "41m"] as const
    ]) + prow(t, "Previews V2 Prototyping Reuse", "live", "14m") + prow(t, "Assess Deadline Notifications Scope", "needs", "41m") + prow(t, "Demo Deep-Link Comment Selection", "live", "5h") + `<div style="padding:0 0 4px 44px; font-size:13px; color:${t["faint"]};">+ 2 more</div>` + psection(t, "Pull requests", 12, "dev-brian", "git", undefined, false) + prow(t, "#3268 select deep-linked comment card", "live", "6h", undefined, undefined, [["fix lane · round 3", "live", "22m"] as const]) + prow(t, "#3075 workspace document registry", "needs", "28h") + prow(t, "#3119 ADR-053 notification system", "rest", "8d") + prow(t, "#3080 canary OpenCode on sandbox Vertex", "rest", "7h") + `<div style="padding:0 0 4px 44px; font-size:13px; color:${t["faint"]};">+ 8 more</div>` + psection(t, "Planner", 0, "dev-brian", "list", false) + psection(t, "Shells", 0, "dev-brian", "terminal", false) + psection(t, "Toolwrights", 0, "local", "wrench", false) + "</div>";
    return phone_frame(t, body);
}
export function phone_prs(t: Palette) {
    let bar = phone_bar(t, "Pull requests", "Home", `${tbtn(t, "refresh")}${tbtn(t, "dots")}`, "example-org/monorepo · 25 open · fixing on · reviewing off");
    let plate = (l: string, n: string | number) => `<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 16px; margin-top:6px; font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["muted"]};">${l}<span style="font-family:${MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:${t["faint"]};">${n}</span></div>`;
    let ok = [ci_mark(t, true), ""] as const;
    let bad = [ci_mark(t, false), ""] as const;
    let mu = (s: string) => [s, `color:${t["muted"]};`] as const;
    let line = (num: string | number, title: string, age: string, facts: readonly (readonly [
        string,
        string
    ])[], working = false) => `<div style="display:flex; align-items:center; gap:10px; min-height:56px; padding:6px 16px 6px 14px; border-left:2px solid ${working ? t["green"] : "transparent"};"><div style="flex:1; min-width:0;"><div style="display:flex; gap:8px; align-items:baseline;"><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">#${num}</span><span style="font-size:14.5px; font-weight:500; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${title}</span></div><div style="font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px;">` + facts.map(([f, s]) => `<span style="${s}">${f}</span>`).join(`<span style="color:${t["faint"]};"> · </span>`) + `</div></div><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span><span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
    let body = bar + `<div style="flex:1; overflow:hidden;">` + `<div style="margin:10px 16px 0; display:flex; align-items:center; gap:8px; height:36px; padding:0 10px; border-radius:8px; border:1px solid ${t["line"]}; color:${t["faint"]}; font-size:14px;">${icon("search", 14)} Filter</div>` + plate("Needs you", 1) + line(3075, "feat(db): establish workspace document registry", "28h", [
        bad,
        ["changes requested", `color:${t["amber"]};`] as const,
        mu("conflict")
    ]) + plate("Working", 1) + line(3268, "fix(dashboard): select deep-linked comment card", "6h", [
        ok,
        ["fixing", `color:${t["green"]};`] as const,
        mu("17 threads")
    ], true) + plate("Yours", 10) + line(3119, "docs(arch): ADR-053 — notification system", "8d", [bad, mu("ADR approval gate")]) + line(3080, "ci: canary OpenCode on sandbox Vertex", "7h", [ok, mu("queued behind #3129")]) + line(3307, "fix(dashboard): harden mention composer", "6h", [ok, mu("waiting on @alanpog")]) + plate("Market", 10) + line(3220, "feat(auth): reset-email deliverability", "47h", [mu("with their author")]) + plate("Drafts", 3).replace(">Drafts", () => `><span style="color:${t["faint"]};">${icon("chevron_r", 12)}</span>Drafts`) + "</div>";
    return phone_frame(t, body);
}
export function pcomposer(t: Palette, placeholder = "Message…") {
    return `<div style="padding:8px 12px 0; background:${t["paper"]}; border-top:1px solid ${t["line"]};"><div style="display:flex; align-items:center; gap:4px; min-height:48px; padding:4px 6px 4px 14px; border-radius:24px; border:1px solid ${t["line_strong"]}; background:${t["card"]};"><span style="flex:1; font-size:15px; color:${t["faint"]};">${placeholder}</span>${ibtn(t, "paperclip", 18, undefined, undefined, "width:40px; height:40px;")}<button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; border:0; border-radius:50%; background:${t["ink"]}; color:${t["paper"]};">${icon("send", 16)}</button></div><div style="display:flex; gap:6px; align-items:center; height:34px; padding:0 4px; font-size:12px; color:${t["faint"]};">${press(t, "Kimi K3", "ghost", null, "sm")}${press(t, "xhigh", "ghost", null, "sm")}</div></div>`;
}
export function phone_session(t: Palette) {
    let bar = phone_bar(t, "Extract Sprint Grooming Action Items", "Home", `${tbtn(t, "shapes")}${tbtn(t, "dots")}`, "Workers · dev-brian · 2h", ["settled", t["green"]] as const);
    let lines = [user(t, "Check today's sprint grooming on Fireflies and pull the action points that were on my plate."), trace(t, "think", "Thinking", ""), trace(t, "mcp", "mcp", "fireflies · get_transcripts"), para(t, "Connected — today's <strong>Sprint Grooming</strong> (71 min, Tiago)."), `<h4 style="margin:12px 0 4px; font-size:14px; font-weight:600; color:${t["ink"]};">3 confirmed, 2 Fireflies missed</h4>`, para(t, "<strong>1. Clean up notification telemetry.</strong> Tiago (10:09): <em>“clean up the telemetry stuff…”</em>"), para(t, "<strong>2. Missed — retention / cascading-deletion spike.</strong> A research spike starting at the Org entity."), para(t, "<strong>Net: Fireflies caught 3 of 5.</strong> Telemetry cleanup, the retention spike, Linear project cleanup, the lifecycle breakdown, Jackson's first-run list.")];
    let body = bar + `<div style="flex:1; min-height:0; overflow:hidden; padding:12px 16px 0; font-size:15px;">${lines.join("")}</div>` + pcomposer(t, "Message…");
    return phone_frame(t, body);
}
export function phone_sheet(t: Palette) {
    let bar = phone_bar(t, "Extract Sprint Grooming Action Items", "Home", `${tbtn(t, "shapes", true)}${tbtn(t, "dots")}`, "Workers · dev-brian · 2h", ["settled", t["green"]] as const);
    let s = sheet(t);
    s = s.replaceAll("bottom:12px; left:50%; transform:translateX(-50%); display:flex;", () => "display:none; bottom:12px; left:50%; transform:translateX(-50%);");
    let tools = [
        ["select", "pointer"] as const,
        ["hand", "hand"] as const,
        ["smart", "sparkles"] as const,
        ["rect", "square"] as const,
        ["arrow", "arrow_ur"] as const,
        ["pencil", "pencil"] as const,
        ["text", "type"] as const,
        ["more", "dots"] as const
    ].map(([n, g]) => `<span style="display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; border-radius:8px; background:${n === "select" ? t["selected"] : "transparent"}; color:${n === "select" ? t["ink"] : t["muted"]};">${icon(g, 20)}</span>`).join("");
    let strip = `<div style="position:absolute; left:50%; transform:translateX(-50%); bottom:150px; display:flex; gap:2px; padding:4px; border-radius:12px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:6;">${tools}</div>`;
    let drawer = `<div style="position:absolute; left:0; right:0; bottom:0; padding:6px 12px 10px; border-radius:16px 16px 0 0; background:${t["paper"]}; box-shadow:${t["pop"]}; z-index:7;"><div style="width:36px; height:4px; margin:0 auto 8px; border-radius:2px; background:${t["line_strong"]};"></div><div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:13px; color:${t["muted"]};">${icon("shapes", 14)}<span style="color:${t["ink"]}; font-weight:500; white-space:nowrap;">1 selected</span><span style="white-space:nowrap;">· rides along</span><span style="flex:1;"></span>${chip(t, "2 new", "accent")}</div><div style="display:flex; align-items:center; gap:4px; height:44px; padding:0 6px 0 14px; border-radius:22px; border:1px solid ${t["line_strong"]}; background:${t["card"]};"><span style="flex:1; font-size:15px; color:${t["faint"]};">Message…</span><button type="button" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; border:0; border-radius:50%; background:${t["ink"]}; color:${t["paper"]};">${icon("send", 15)}</button></div></div>`;
    s = s.replace("<div style=\"position:absolute; inset:0;\">", () => "<div style=\"position:absolute; left:0; top:0; width:880px; height:780px; transform:scale(.5); transform-origin:0 0;\">");
    s = s.slice(undefined, -6) + strip + drawer + "</div>";
    let body = bar + s;
    return phone_frame(t, body);
}
export function phone_palette(t: Palette) {
    let bar = `<div style="padding-top:54px; background:${t["paper"]};"><div style="display:flex; align-items:center; gap:8px; height:56px; padding:0 12px 0 16px;"><div style="flex:1; display:flex; align-items:center; gap:8px; height:40px; padding:0 12px; border-radius:10px; border:1px solid ${t["line_strong"]}; background:${t["surface"]}; font-size:15px; color:${t["ink"]};">${icon("search", 16)}<span>dead</span><span style="width:1px; height:18px; background:${t["ink"]};"></span></div><button type="button" style="height:40px; padding:0 6px; border:0; background:transparent; color:${t["muted"]}; font-size:15px;">Cancel</button></div></div>`;
    let res = (ic: string, l: string, s: string, badge: string | null = null) => `<div style="display:flex; align-items:center; gap:12px; height:52px; padding:0 16px;"><span style="color:${t["muted"]};">${icon(ic, 18)}</span><div style="flex:1; min-width:0;"><div style="font-size:15px; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${l}</div><div style="font-size:12px; color:${t["faint"]};">${s}</div></div>${badge || ""}</div>`;
    let body = bar + `<div style="flex:1; overflow:hidden;">` + `<div style="padding:8px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["faint"]};">Actions</div>` + res("plus", "New worker…", "Workers") + res("archive", "Restore from archive…", "12 archived") + `<div style="padding:12px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["faint"]};">Sessions</div>` + res("leaf", "Assess Deadline Notifications Ticket Scope", "Workers · needs you · 41m", dot(t["amber"], 8)) + `<div style="padding:12px 16px 2px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["faint"]};">Pull requests</div>` + res("git", "#3305 emit idempotent net-new Deadline events", "market · 2h") + "</div>";
    return phone_frame(t, body);
}
export const [TL_W, TL_H] = [1180, 820] as const;
export const [TP_W, TP_H] = [820, 1180] as const;
export function rail(t: Palette) {
    /** The sidebar folded to a 56px icon rail (tablet landscape). */
    let items = [
        ["inbox", false, true] as const,
        ["map", false, false] as const,
        ["users", true, false] as const,
        ["git", false, false] as const,
        ["list", false, false] as const,
        ["terminal", false, false] as const,
        ["wrench", false, false] as const
    ];
    let rows = items.map(([n, a, b]) => `<span style="position:relative; display:inline-flex;">${ibtn(t, n, 18, undefined, a, "width:40px; height:40px;")}` + (b ? `<span style="position:absolute; top:6px; right:6px; width:7px; height:7px; border-radius:50%; background:${t["accent"]};"></span>` : "") + "</span>").join("");
    return `<aside style="display:flex; flex-direction:column; align-items:center; gap:4px; width:56px; flex:none; padding:8px 0; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};"><span style="font-family:${HAND}; font-size:19px; font-weight:600; color:${t["ink"]}; margin-bottom:6px;">T</span>${ibtn(t, "search", 18, undefined, undefined, "width:40px; height:40px;")}<span style="width:24px; height:1px; margin:4px 0; background:${t["line"]};"></span>${rows}<span style="flex:1;"></span>${ibtn(t, "settings", 16, undefined, undefined, "width:40px; height:40px;")}${ibtn(t, "panel_left", 16, undefined, undefined, "width:40px; height:40px;")}</aside>`;
}
export function tablet_landscape(t: Palette) {
    let lines = [user(t, "Draw the supervisor contradiction, then rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"), para(t, "Drawn. The contradiction is the blue arrow."), `<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["paper"]}; font-size:12.5px; color:${t["muted"]};">${icon("shapes", 14)}<span style="color:${t["ink"]}; font-weight:500;">diagram-proof</span><span>· 2 selected</span></div>`, para(t, "Ranking by risk now — rewording the decision diamond so it names the handler.")];
    let chat_col = `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:12px 14px 0;">${lines.join("")}</div>` + composer(t, "Message…").replaceAll("padding:8px 16px 6px", () => "padding:8px 10px 6px") + "</div>";
    let body = board_head(t, "both") + `<div style="display:grid; grid-template-columns:1fr 8px 340px; flex:1; min-height:0;">${sheet(t, true)}${divider(t)}${chat_col}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], body, true);
    return head(t, "body { overflow:hidden; }") + `<div style="display:flex; width:${TL_W}px; height:${TL_H}px;">${rail(t)}<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main></div>` + FOOT;
}
export function tablet_landscape_home(t: Palette) {
    let base = contexts(t);
    return base.replaceAll("<div style=\"display:flex; height:900px;\">", () => `<div style="display:flex; width:${TL_W}px; height:${TL_H}px; overflow:hidden;">`).replaceAll("height: 900px", () => `height: ${TL_H}px`);
}
export function tablet_portrait(t: Palette) {
    let lines = [user(t, "Draw the supervisor contradiction, then rank the boxes by risk."), trace(t, "mcp", "tend", "board.patch · 6 shapes, 4 arrows"), para(t, "Drawn. The contradiction is the blue arrow — the test says the supervisor re-arms every time, the logs say it stays up.")];
    let hdiv = `<div style="position:relative; height:8px; background:${t["paper"]}; border-top:1px solid ${t["line"]}; border-bottom:1px solid ${t["line"]};"><span style="position:absolute; left:50%; top:2px; width:28px; height:2px; margin-left:-14px; border-radius:2px; background:${t["line_strong"]};"></span></div>`;
    let chat = `<div style="display:flex; flex-direction:column; min-height:0; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:12px 18px 0;">${lines.join("")}</div>` + composer(t, "Message…") + "</div>";
    let s = sheet(t, true).replaceAll("bottom:12px; left:50%;", () => "bottom:10px; left:50%;");
    let body = board_head(t, "both").replaceAll("padding:0 12px 0 20px", () => "padding:0 12px 0 52px") + `<div style="display:grid; grid-template-rows:1fr 8px 300px; flex:1; min-height:0;">${s}${hdiv}${chat}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let handle = `<div style="position:absolute; top:54px; left:8px; z-index:9;">${ibtn(t, "panel_left", 18, "Sidebar", undefined, "width:36px; height:36px; background:" + t["surface"] + "; box-shadow:" + t["pop"] + ";")}</div>`;
    return head(t, "body { overflow:hidden; }") + `<div style="position:relative; display:flex; width:${TP_W}px; height:${TP_H}px;"><main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>${handle}</div>` + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("M1Pair.dc.html", phone_pair(S2_LIGHT));
    write("M2Home.dc.html", phone_home(S2_LIGHT));
    write("M3Prs.dc.html", phone_prs(S2_LIGHT));
    write("M4Session.dc.html", phone_session(S2_LIGHT));
    write("M5Sheet.dc.html", phone_sheet(S2_LIGHT));
    write("M6Palette.dc.html", phone_palette(S2_LIGHT));
    write("M2HomeDark.dc.html", phone_home(S2_DARK));
    write("M4SessionDark.dc.html", phone_session(S2_DARK));
    write("M5SheetDark.dc.html", phone_sheet(S2_DARK));
    write("T1Landscape.dc.html", tablet_landscape(S2_LIGHT));
    write("T2LandscapeHome.dc.html", tablet_landscape_home(S2_LIGHT));
    write("T3Portrait.dc.html", tablet_portrait(S2_LIGHT));
    write("T1LandscapeDark.dc.html", tablet_landscape(S2_DARK));
}
if (import.meta.main)
    generate();
