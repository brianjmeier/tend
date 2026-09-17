import { writeFileSync } from "node:fs";
import { phone_bar, phone_frame, tbtn } from "./gen_mobile";
import { composer, H, pane, para, session_head, sidebar, trace, user } from "./gen_s2";
import { chip, dot, FOOT, HAND, head, ibtn, icon, MONO, press, S2_DARK, S2_LIGHT, type Palette } from "./lib";
/** "Before it runs" — a Worker's workflow as a flow diagram on the desk's `plan`
region. The same boxes the Worker drew on the board, now carrying their plan:
title · model · effort · actions, ports on the left (consumes) and right
(produces) edges, connectors whose line style IS the via (move · spawn · send),
the handoff riding each connector, and an inlet on the target showing where the
artefact lands. One node's brief is open in a flyout. At lock the drawing does
not change shape; it starts to fill. */
type Kind = "text" | "file" | "files";
type Inject = "prompt" | "mail" | "workspace";
type Via = "move" | "spawn" | "send";
type Node = { title: string; model: string; effort: string; actions: readonly string[]; consumes: readonly (readonly [string, Kind, Inject, string])[]; produces: readonly (readonly [string, Kind])[]; brief: string; from?: string };
type Edge = { from: number; to: number; via: Via; name: string; kind: Kind; inject: Inject; path?: string };
export const NODES: readonly Node[] = [
    { title: "Research", model: "Kimi K3", effort: "high", actions: ["readRepo"], consumes: [], produces: [["findings", "text"]], brief: "Read the grooming notes and the code they touch. Name every file the change needs and why, one line each. Leave with `findings`." },
    { title: "Build", model: "Opus 5", effort: "high", actions: ["runTests"], consumes: [["findings", "text", "prompt", "Research"], ["verdict", "text", "mail", "Review"]], produces: [["diff", "file"]], brief: "Build exactly what Research named. Tests first where a test can fail; run the suite before you leave. Leave with an outcome: what landed, or `failed: &lt;why&gt;`.", from: "Research" },
    { title: "Review", model: "Kimi K3", effort: "xhigh", actions: ["runTests", "comment"], consumes: [["diff", "file", "workspace", "Build"]], produces: [["verdict", "text"]], brief: "Review the diff in your workspace against the findings. Run the suite once. Hand `verdict` to whoever is standing in Build." }
];
export const EDGES: readonly Edge[] = [
    { from: 0, to: 1, via: "move", name: "findings", kind: "text", inject: "prompt" },
    { from: 1, to: 2, via: "spawn", name: "diff", kind: "file", inject: "workspace", path: ".tend/handoff/diff.patch" },
    { from: 2, to: 1, via: "send", name: "verdict", kind: "text", inject: "mail" }
];
export const WORKFLOW_NAME = "grooming workflow";
export const [BOX_W, BOX_H, GAP, PAD] = [160, 146, 96, 14] as const;
export const [PORT_A, PORT_B] = [96, 120] as const;
export const FW = PAD * 2 + 3 * BOX_W + 2 * GAP;
export const FH = 218;
const BOX_Y = PAD + 22;
export type Mood = { word: string; dot_color: string; dot_hollow: boolean; box: string; edges: readonly string[]; occupants: readonly (string | null)[]; travelling: readonly boolean[] };
export function moods(t: Palette): Record<string, Mood> {
    let m = t["muted"] ?? "", ink = t["ink"] ?? "", g = t["green"] ?? "", a = t["amber"] ?? "", f = t["faint"] ?? "";
    return {
        planned: { word: "planned", dot_color: f, dot_hollow: true, box: m, edges: [m, m, m], occupants: [null, null, null], travelling: [false, false, false] },
        ready: { word: "ready", dot_color: ink, dot_hollow: true, box: ink, edges: [ink, ink, ink], occupants: [null, null, null], travelling: [false, false, false] },
        running: { word: "running", dot_color: g, dot_hollow: false, box: ink, edges: [g, a, ink], occupants: [null, "Extract Sprint Grooming…", "review the diff"], travelling: [false, false, false] },
        done: { word: "done", dot_color: f, dot_hollow: false, box: ink, edges: [g, g, g], occupants: [null, null, null], travelling: [false, false, false] }
    };
}
export function kind_glyph(kind: Kind, size = 10) {
    let d = { text: "<path d=\"M1.5 2.5h7M1.5 5h7M1.5 7.5h4.5\"/>", file: "<path d=\"M2 1h4l2.5 2.5V9H2z\"/><path d=\"M6 1v2.5h2.5\"/>", files: "<path d=\"M3.5 1h3l2 2v5h-5z\"/><path d=\"M1.5 3v5.5h5\"/>" }[kind];
    return `<svg width="${size}" height="${size}" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block; flex:none;">${d}</svg>`;
}
export function envelope(color: string, size = 12) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" fill="none" stroke="${color}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block;"><rect x=".75" y="2" width="10.5" height="8" rx="1.2"/><path d="m1 2.75 5 3.75 5-3.75"/></svg>`;
}
export function port(t: Palette, side: "left" | "right", y: number, name: string, kind: Kind, color: string) {
    let x = side === "left" ? -6 : BOX_W - 58;
    return `<span style="position:absolute; left:${x}px; top:${y - 9}px; display:inline-flex; align-items:center; justify-content:center; gap:4px; width:64px; height:18px; border-radius:9px; border:1px solid ${color}; background:${t["surface"]}; font-family:${MONO}; font-size:10px; color:${t["ink"]}; white-space:nowrap;">${kind_glyph(kind)}${name}</span>`;
}
export function inlet(t: Palette, node: Node) {
    let fence = (label: string) => `<div style="position:absolute; left:6px; right:6px; top:27px; height:16px; display:flex; align-items:center; gap:4px; padding:0 5px; border-radius:3px; background:${t["paper_deep"]}; font-family:${MONO}; font-size:8.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden;">${label}</div>`;
    let prompt = node.consumes.find((c) => c[2] === "prompt");
    if (prompt) return fence(`## From ${prompt[3]}: ${prompt[0]}`);
    let ws = EDGES.find((e) => e.inject === "workspace" && NODES[e.to] === node);
    if (ws) return `<div style="position:absolute; left:6px; right:6px; top:27px; height:16px; display:inline-flex; align-items:center; gap:3px; padding:0 4px; border:1px solid ${t["line_strong"]}; border-bottom:0; border-radius:4px 4px 0 0; background:${t["paper_deep"]}; font-family:${MONO}; font-size:8.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${kind_glyph("file", 8)}${ws.path}</div><div style="position:absolute; left:6px; right:6px; top:43px; border-top:1px solid ${t["line_strong"]};"></div>`;
    return "";
}
export function node_box(t: Palette, i: number, mood: Mood, open_brief = false) {
    let n = NODES[i]!;
    let x = PAD + i * (BOX_W + GAP);
    let title = `<div style="position:absolute; left:10px; top:7px; right:30px; font-size:12.5px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${n.title}</div>`;
    let brief = `<span title="brief" style="position:absolute; right:6px; top:5px; display:inline-grid; place-items:center; width:20px; height:20px; border-radius:5px; background:${open_brief ? t["selected"] : "transparent"}; color:${open_brief ? t["ink"] : t["faint"]};">${icon("file", 12)}</span>`;
    let meta_y = n.consumes.some((c) => c[2] !== "mail") ? 47 : 27;
    let meta = `<div style="position:absolute; left:10px; top:${meta_y}px; font-family:${MONO}; font-size:10.5px; color:${t["muted"]}; white-space:nowrap;">${n.model} · ${n.effort}</div>`;
    let chips = `<div style="position:absolute; left:10px; top:${meta_y + 17}px; display:flex; gap:4px;">${n.actions.map((a) => chip(t, a)).join("")}</div>`;
    let ports = n.consumes.map((c, k) => port(t, "left", k === 0 ? PORT_A : PORT_B, c[0], c[1], mood.box)).join("") + n.produces.map((p) => port(t, "right", PORT_A, p[0], p[1], mood.box)).join("");
    let mail = n.consumes.some((c) => c[2] === "mail") ? `<span style="position:absolute; left:62px; top:${PORT_B - 6}px;">${envelope(t["muted"] ?? "")}</span>` : "";
    let who = mood.occupants[i];
    let occupant = who ? `<div style="position:absolute; left:10px; right:10px; top:${BOX_H - 19}px; display:flex; align-items:center; gap:5px; font-size:10.5px; color:${t["ink"]}; white-space:nowrap; overflow:hidden;">${dot(t["green"] ?? "", 6)}<span style="overflow:hidden; text-overflow:ellipsis;">${who}</span></div>` : "";
    return `<div style="position:absolute; left:${x}px; top:${BOX_Y}px; width:${BOX_W}px; height:${BOX_H}px; border:1.5px solid ${mood.box}; border-radius:8px; background:${t["surface"]};">${title}${brief}${inlet(t, n)}${meta}${chips}${ports}${mail}${occupant}</div>`;
}
export function connectors(t: Palette, mood: Mood, id: string) {
    let y1 = BOX_Y + PORT_A, y2 = BOX_Y + PORT_B;
    let bx = (i: number) => PAD + i * (BOX_W + GAP);
    let marker = (c: string, k: number) => `<marker id="${id}-ah${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="${c}" stroke="none"/></marker>`;
    let [c0, c1, c2] = [mood.edges[0] ?? "", mood.edges[1] ?? "", mood.edges[2] ?? ""];
    let label = (x: number, y: number, html: string, color = t["muted"]) => `<span style="position:absolute; left:${x}px; top:${y}px; transform:translateX(-50%); display:inline-flex; align-items:center; gap:4px; padding:0 3px; background:${t["surface"]}; font-family:${MONO}; font-size:10px; color:${color}; white-space:nowrap;">${html}</span>`;
    let gap_mid = (i: number) => bx(i) + BOX_W + GAP / 2;
    let e0 = `<path d="M${bx(0) + BOX_W + 6} ${y1} H${bx(1) - 8}" stroke="${c0}" marker-end="url(#${id}-ah0)"/>`;
    let e0_dot = `<circle cx="${gap_mid(0)}" cy="${y1}" r="3.5" fill="${mood.travelling[0] ? t["green"] : t["surface"]}" stroke="${mood.travelling[0] ? t["green"] : c0}" stroke-width="1.5"/>`;
    let fx = bx(1) + BOX_W + 6;
    let e1 = `<path d="M${fx} ${y1} H${bx(2) - 8}" stroke="${c1}" marker-end="url(#${id}-ah1)"/><path d="M${fx + 10} ${y1} l10 10" stroke="${c1}"/><circle cx="${fx + 10}" cy="${y1}" r="2.5" fill="${c1}" stroke="none"/><circle cx="${fx + 22}" cy="${y1 + 12}" r="3" fill="${t["surface"]}" stroke="${c1}" stroke-width="1.5"/>`;
    let by = BOX_Y + BOX_H + 18;
    let e2 = `<path d="M${bx(2) + BOX_W + 6} ${y1} H${FW - 8} V${by} H${bx(1) - 20} V${y2} H${bx(1) - 8}" stroke="${c2}" stroke-dasharray="4 4" marker-end="url(#${id}-ah2)"/>`;
    let svg = `<svg style="position:absolute; left:0; top:0;" width="${FW}" height="${FH}" viewBox="0 0 ${FW} ${FH}" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><defs>${marker(c0, 0)}${marker(c1, 1)}${marker(c2, 2)}</defs>${e0}${e0_dot}${e1}${e2}</svg>`;
    let env_x = (bx(1) - 20 + FW) / 2;
    let labels = label(gap_mid(0), y1 - 20, `${kind_glyph("text")} findings`) + label(gap_mid(0), y1 + 8, "→ prompt") + label(gap_mid(1), y1 - 20, `${kind_glyph("file")} diff`) + label(gap_mid(1), y1 + 14, "→ workspace") + `<span style="position:absolute; left:${env_x - 8}px; top:${by - 6}px; padding:0 2px; background:${t["surface"]};">${envelope(c2)}</span>` + label(env_x + 58, by - 7, `${kind_glyph("text")} verdict → mail`);
    return svg + labels;
}
export function frame_label(t: Palette, mood: Mood, x = 12, y = -9) {
    return `<span style="position:absolute; left:${x}px; top:${y}px; display:inline-flex; align-items:center; gap:6px; padding:0 6px; background:${t["surface"]}; font-size:11px; color:${t["muted"]}; white-space:nowrap;">${dot(mood.dot_color, 7, mood.dot_hollow)}<span>${mood.word}</span><span style="color:${t["faint"]};">·</span><span style="font-weight:600; color:${t["ink"]};">${WORKFLOW_NAME}</span><span style="color:${t["faint"]};">·</span><span style="font-family:${MONO}; font-size:10.5px;">3 nodes · 3 edges</span></span>`;
}
export function diagram(t: Palette, mood: Mood, id: string, open_brief: number | null = null) {
    let frame = `<div style="position:absolute; inset:0; border:1.5px solid ${t["line_strong"]}; border-radius:10px;"></div>`;
    let boxes = NODES.map((_, i) => node_box(t, i, mood, open_brief === i)).join("");
    return `<div style="position:relative; width:${FW}px; height:${FH}px;">${frame}${frame_label(t, mood)}${connectors(t, mood, id)}${boxes}</div>`;
}
export function flyout(t: Palette, i: number, w = 440, caret_x = 194) {
    let n = NODES[i]!;
    let fence = `<div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:${t["paper_deep"]}; font-family:${MONO}; font-size:11px; line-height:1.55; color:${t["ink"]}; white-space:pre-wrap;">${n.brief}\n\n<span style="color:${t["accent_text"]};">## From Research: findings</span>\nEvery file the change touches and why, one line each.\n<span style="color:${t["muted"]};">&lt;body&gt;</span></div>`;
    let later = `<div style="display:flex; align-items:center; gap:6px; margin-top:8px; font-size:11.5px; color:${t["muted"]};">${envelope(t["muted"] ?? "")}<span>later, when Review hands over: a mail headed <span style="font-family:${MONO}; font-size:10.5px;">From Review: verdict</span></span></div>`;
    let head_row = `<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 6px 0 12px; border-bottom:1px solid ${t["line"]};"><span style="font-size:13px; font-weight:600; color:${t["ink"]};">${n.title}</span><span style="font-size:12px; color:${t["muted"]};">· brief</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${n.model} · ${n.effort}</span><span style="flex:1;"></span>${press(t, "Open node", "ghost", "external", "sm")}${ibtn(t, "x", 12, "Close", undefined, "width:24px; height:24px;")}</div>`;
    let standing = `<div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">standing brief</div><p style="margin:4px 0 0; font-size:12.5px; line-height:1.5; color:${t["ink"]};">${n.brief}</p>`;
    let arrival = `<div style="margin-top:12px; padding-top:10px; border-top:1px solid ${t["line"]};"><div style="font-size:11px; font-weight:600; letter-spacing:.05em; text-transform:uppercase; color:${t["muted"]};">on arrival · what the session sees</div>${fence}${later}</div>`;
    return `<div style="position:relative; width:${w}px; border-radius:10px; background:${t["surface"]}; box-shadow:${t["pop"]};"><span style="position:absolute; left:${caret_x}px; top:-6px; width:12px; height:12px; transform:rotate(45deg); background:${t["surface"]}; box-shadow:-1px -1px 0 ${t["line_strong"]};"></span>${head_row}<div style="padding:10px 12px 12px;">${standing}${arrival}</div></div>`;
}
export function key_row(t: Palette) {
    let item = (glyph: string, word: string) => `<span style="display:inline-flex; align-items:center; gap:5px;">${glyph}<span>${word}</span></span>`;
    let line = (dash: string) => `<svg width="22" height="10" viewBox="0 0 22 10" fill="none" stroke="${t["muted"]}" stroke-width="1.5" stroke-linecap="round"><path d="M1 5H18" ${dash}/><path d="m15 2 4 3-4 3" stroke-dasharray="none"/></svg>`;
    let fork = `<svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="${t["muted"]}" stroke-width="1.5" stroke-linecap="round"><path d="M1 4H18"/><path d="m15 1 4 3-4 3"/><path d="M6 4l5 6"/><circle cx="6" cy="4" r="1.6" fill="${t["muted"]}" stroke="none"/><circle cx="12" cy="11" r="1.6" fill="${t["surface"]}"/></svg>`;
    return `<div style="display:flex; align-items:center; gap:16px; font-family:${MONO}; font-size:10.5px; color:${t["muted"]}; white-space:nowrap;">${item(line(""), "move · same session")}${item(fork, "spawn · new session")}${item(line("stroke-dasharray=\"3 3\""), "send · a message")}<span style="color:${t["faint"]};">·</span>${item(kind_glyph("text"), "text")}${item(kind_glyph("file"), "file")}${item(kind_glyph("files"), "files")}</div>`;
}
export function plan_region(t: Palette) {
    let m = moods(t)["planned"]!;
    let grid = `background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;`;
    let tabs = `<div style="position:absolute; top:10px; left:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5;"><span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; background:${t["selected"]}; font-size:12px; font-weight:500; color:${t["ink"]};">plan</span><span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; font-size:12px; color:${t["muted"]};">board</span></div>`;
    let zoom = `<div style="position:absolute; top:10px; right:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5;"><span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-size:12px; color:${t["muted"]};">fit</span><span style="width:1px; height:14px; background:${t["line_strong"]};"></span><span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-family:${MONO}; font-size:11px; color:${t["ink"]};">100%</span></div>`;
    let d = `<div style="position:absolute; left:11px; top:64px;">${diagram(t, m, "p1", 1)}</div>`;
    let fly = `<div style="position:absolute; left:${11 + PAD + BOX_W + GAP + BOX_W - 16 - 200}px; top:${64 + FH + 14}px;">${flyout(t, 1)}</div>`;
    let note = `<span style="position:absolute; left:20px; bottom:44px; font-family:${HAND}; font-size:15px; color:${t["muted"]};">say it in chat, or move and rename the boxes — define redraws</span>`;
    let key = `<div style="position:absolute; left:14px; right:14px; bottom:12px; display:flex; justify-content:center;">${key_row(t)}</div>`;
    return `<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:${t["surface"]}; ${grid}">${tabs}${zoom}${d}${fly}${note}${key}</div>`;
}
export function chat_column(t: Palette) {
    let lines = [user(t, "Plan the grooming work as a workflow — research, build, review. I want to see the shape before it runs."), trace(t, "mcp", "tend", "define · 3 nodes, 3 edges"), para(t, "Drawn — the plan is on the desk. Research moves into Build carrying <strong>findings</strong> into its prompt; Build spawns Review with the <strong>diff</strong> in its workspace; Review mails its <strong>verdict</strong> to whoever is still standing in Build."), para(t, "Say what to change. I lock when you're happy.")];
    return `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">${lines.join("")}</div>` + composer(t, "Message…", undefined, undefined, undefined, undefined, ["working", "live"] as const) + "</div>";
}
export function desk(t: Palette) {
    let divider = `<div style="position:relative; background:${t["paper"]}; border-left:1px solid ${t["line"]}; border-right:1px solid ${t["line"]};"><span style="position:absolute; top:50%; left:2px; width:2px; height:28px; margin-top:-14px; border-radius:2px; background:${t["line_strong"]};"></span></div>`;
    let body = session_head(t, "Extract Sprint Grooming Action Items", "Worker · dev-brian · monorepo · main", "working", "live") + `<div style="display:grid; grid-template-columns:1.55fr 8px 1fr; flex:1; min-height:0;">${plan_region(t)}${divider}${chat_column(t)}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], body, true);
    let stage = `<main style="display:grid; grid-template-columns:1fr; flex:1; min-width:0; background:${t["paper"]};">${one}</main>`;
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}${stage}</div>` + FOOT;
}
export function states(t: Palette) {
    let ms = moods(t);
    let captions: Record<string, string> = {
        planned: "the Worker has defined; boxes and connectors muted; nothing stands anywhere",
        ready: "locked — the outline turns to ink; the same drawing, nothing added",
        running: "Research left along the move (green, taken); the owner stands in Build; the spawn Workers drew is amber; Review's send not yet sent",
        done: "every connector taken; the boxes empty out; the record keeps what flowed"
    };
    let cell = (name: string) => `<div style="display:flex; flex-direction:column; gap:10px;"><div style="width:${FW}px; height:${FH}px;">${diagram(t, ms[name]!, "s-" + name)}</div><div style="max-width:${FW}px; font-size:12px; color:${t["muted"]};">${captions[name]}</div></div>`;
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:22px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">The plan over time — same geometry in every frame</span><span style="font-size:12px; color:${t["muted"]};">the frame label is the one place a state word appears; a session is a dot, on a connector or in a box</span></div><div style="display:grid; grid-template-columns:repeat(2, ${FW}px); gap:36px 40px;">${cell("planned")}${cell("ready")}${cell("running")}${cell("done")}</div></div>`;
    return head(t) + `<div style="width:1500px; height:640px; background:${t["paper"]};">${body}</div>` + FOOT;
}
export function phone(t: Palette) {
    let m = moods(t)["planned"]!;
    let bar = phone_bar(t, "Extract Sprint Grooming Action Items", "Home", `${tbtn(t, "shapes")}${tbtn(t, "dots")}`, "Workers · dev-brian", ["working", t["green"] ?? ""] as const);
    let [X, W, BH, VGAP] = [12, 334, 112, 56] as const;
    let box = (i: number, y: number) => {
        let n = NODES[i]!;
        let cons = n.consumes.length ? n.consumes.map((c) => `<span style="display:inline-flex; align-items:center; gap:4px;">${c[2] === "mail" ? envelope(t["muted"] ?? "", 10) : "←"} ${kind_glyph(c[1])}${c[0]} <span style="color:${t["faint"]};">· ${c[2] === "prompt" ? "## From " + c[3] + ": " + c[0] : c[2] === "workspace" ? ".tend/handoff/diff.patch" : "mail from " + c[3]}</span></span>`).join("") : `<span style="color:${t["faint"]};">← nothing · starts from the brief</span>`;
        let prod = n.produces.map((p) => `${kind_glyph(p[1])}${p[0]} →`).join("");
        return `<div style="position:absolute; left:${X}px; top:${y}px; width:${W}px; height:${BH}px; border:1.5px solid ${m.box}; border-radius:8px; background:${t["surface"]};"><div style="position:absolute; left:10px; top:7px; font-size:13px; font-weight:600; color:${t["ink"]};">${n.title}</div><span style="position:absolute; right:6px; top:5px; display:inline-grid; place-items:center; width:20px; height:20px; color:${t["faint"]};">${icon("file", 12)}</span><div style="position:absolute; left:10px; right:10px; top:28px; display:flex; flex-direction:column; gap:2px; font-family:${MONO}; font-size:10px; line-height:14px; color:${t["muted"]}; white-space:nowrap; overflow:hidden;">${cons}</div><div style="position:absolute; left:10px; top:62px; display:flex; align-items:center; gap:6px; font-family:${MONO}; font-size:10.5px; color:${t["muted"]};">${n.model} · ${n.effort}${n.actions.map((a) => chip(t, a)).join("")}</div><div style="position:absolute; right:10px; bottom:6px; display:flex; align-items:center; gap:4px; font-family:${MONO}; font-size:10px; color:${t["ink"]};">${prod}</div></div>`;
    };
    let y0 = 30;
    let ys = [y0, y0 + BH + VGAP, y0 + 2 * (BH + VGAP)];
    let cx = X + W - 46;
    let c = m.edges[0] ?? "";
    let mk = (k: number) => `<marker id="ph-ah${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="${c}" stroke="none"/></marker>`;
    let v0 = `<path d="M${cx} ${ys[0]! + BH + 2} V${ys[1]! - 8}" stroke="${c}" marker-end="url(#ph-ah0)"/><circle cx="${cx}" cy="${ys[0]! + BH + VGAP / 2}" r="3.5" fill="${t["surface"]}" stroke="${c}" stroke-width="1.5"/>`;
    let fy = ys[1]! + BH + 2;
    let v1 = `<path d="M${cx} ${fy} V${ys[2]! - 8}" stroke="${c}" marker-end="url(#ph-ah1)"/><circle cx="${cx}" cy="${fy + 10}" r="2.5" fill="${c}" stroke="none"/><path d="M${cx} ${fy + 10} l-10 10" stroke="${c}"/><circle cx="${cx - 12}" cy="${fy + 22}" r="3" fill="${t["surface"]}" stroke="${c}" stroke-width="1.5"/>`;
    let rx = X + W + 12;
    let v2 = `<path d="M${cx} ${ys[2]! + BH + 2} V${ys[2]! + BH + 18} H${rx} V${ys[1]! + 36} H${X + W + 8}" stroke="${c}" stroke-dasharray="4 4" marker-end="url(#ph-ah2)"/>`;
    let FWp = W + 24 + 12, FHp = ys[2]! + BH + 36;
    let svg = `<svg style="position:absolute; left:0; top:0;" width="${FWp}" height="${FHp}" viewBox="0 0 ${FWp} ${FHp}" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><defs>${mk(0)}${mk(1)}${mk(2)}</defs>${v0}${v1}${v2}</svg>`;
    let lab = (y: number, html: string) => `<span style="position:absolute; left:${X + 10}px; top:${y}px; display:inline-flex; align-items:center; gap:4px; font-family:${MONO}; font-size:10px; color:${t["muted"]}; white-space:nowrap;">${html}</span>`;
    let labels = lab(ys[0]! + BH + 12, `${kind_glyph("text")} findings → prompt <span style="color:${t["faint"]};">· the session moves</span>`) + lab(ys[1]! + BH + 12, `${kind_glyph("file")} diff → workspace <span style="color:${t["faint"]};">· a new session</span>`) + `<span style="position:absolute; left:${rx - 6}px; top:${ys[1]! + BH + 8}px; padding:2px 0; background:${t["paper"]};">${envelope(c)}</span>` + lab(ys[2]! + BH + 8, `${kind_glyph("text")} verdict → mail <span style="color:${t["faint"]};">· back to Build</span>`);
    let frame = `<div style="position:absolute; left:0; top:0; width:${FWp}px; height:${FHp}px; border:1.5px solid ${t["line_strong"]}; border-radius:10px;"></div>` + frame_label(t, m, 10, -9);
    let dia = `<div style="position:relative; margin:22px 16px 0; width:${FWp}px; height:${FHp}px;">${frame}${svg}${NODES.map((_, i) => box(i, ys[i]!)).join("")}${labels}</div>`;
    let note = `<div style="margin:14px 20px 0; font-family:${HAND}; font-size:15px; color:${t["muted"]};">say it in chat, or move the boxes on the board — define redraws</div>`;
    let grid = `background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;`;
    let seg = `<div style="display:flex; gap:2px; margin:10px 16px 0; padding:3px; border-radius:8px; background:${t["paper_deep"]}; font-size:12.5px;"><span style="flex:1; text-align:center; height:26px; line-height:26px; border-radius:6px; background:${t["surface"]}; font-weight:500; color:${t["ink"]}; box-shadow:${t["shadow"]};">plan</span><span style="flex:1; text-align:center; height:26px; line-height:26px; color:${t["muted"]};">board</span><span style="flex:1; text-align:center; height:26px; line-height:26px; color:${t["muted"]};">chat</span></div>`;
    return phone_frame(t, bar + `<div style="flex:1; min-height:0; overflow:hidden; background:${t["surface"]}; ${grid}">${seg}${dia}${note}</div>`);
}
export function alternatives(t: Palette) {
    let ink = t["ink"] ?? "", mu = t["muted"] ?? "";
    let thumb = (title: string, why: string, body: string) => `<div style="display:flex; flex-direction:column; gap:10px; width:560px;"><div style="font-size:13.5px; font-weight:600; color:${t["ink"]};">${title}</div><div style="position:relative; width:560px; height:250px; border:1px solid ${t["line_strong"]}; border-radius:10px; background:${t["surface"]}; background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px; overflow:hidden;">${body}</div><div style="font-size:12px; line-height:1.5; color:${t["muted"]};"><span style="font-weight:600; color:${t["ink"]};">why not ·</span> ${why}</div></div>`;
    let small = (x: number, y: number, w: number, label: string, sub = "") => `<div style="position:absolute; left:${x}px; top:${y}px; width:${w}px; height:52px; padding:6px 8px; border:1.5px solid ${ink}; border-radius:6px; background:${t["surface"]}; font-size:12px; font-weight:600; color:${ink};">${label}<div style="font-family:${MONO}; font-size:10px; font-weight:400; color:${mu};">${sub}</div></div>`;
    let lane = (y: number, name: string) => `<div style="position:absolute; left:0; right:0; top:${y}px; height:80px; border-top:1px dashed ${t["line_strong"]};"></div><span style="position:absolute; left:10px; top:${y + 6}px; font-family:${MONO}; font-size:10.5px; color:${mu};">${name}</span>`;
    let ah = `<defs><marker id="alt-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="${ink}" stroke="none"/></marker></defs>`;
    let sw_svg = `<svg style="position:absolute; inset:0;" width="560" height="250" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linecap="round">${ah}<path d="M262 76 H298" marker-end="url(#alt-ah)"/><path d="M365 104 V148" marker-end="url(#alt-ah)"/><circle cx="365" cy="112" r="2.5" fill="${ink}"/><path d="M365 112 l10 8" /><circle cx="378" cy="122" r="3" fill="${t["surface"]}"/><path d="M432 176 H470 V80 H436" stroke-dasharray="4 4" marker-end="url(#alt-ah)"/></svg>`;
    let swim = lane(30, "session 1 · the owner") + lane(125, "session 2 · spawned") + small(130, 50, 130, "Research", "Kimi K3 · high") + small(300, 50, 130, "Build", "Opus 5 · high") + small(300, 150, 130, "Review", "Kimi K3 · xhigh") + sw_svg + `<span style="position:absolute; left:470px; top:212px; font-family:${HAND}; font-size:14px; color:${mu};">time →</span>`;
    let band = (d: string) => `<path d="${d}" fill="${t["accent_wash"]}" stroke="${t["accent"]}" stroke-width="1"/>`;
    let sankey = `<svg style="position:absolute; inset:0;" width="560" height="250" fill="none">${band("M180 122 C 250 122, 270 84, 338 84 V90 C 270 90, 250 128, 180 128 Z")}${band("M372 112 V168 H444 V112 Z")}${band("M472 196 C 520 196, 520 90, 472 90 V93 C 516 93, 516 193, 472 193 Z")}</svg>` + small(50, 100, 130, "Research", "findings · 2 KB") + small(340, 60, 130, "Build", "diff · 40 files") + small(340, 168, 130, "Review", "verdict · 1 line") + `<span style="position:absolute; left:60px; top:200px; font-family:${HAND}; font-size:14px; color:${mu};">width = how much flows</span>`;
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:22px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">Two other directions</span><span style="font-size:12px; color:${t["muted"]};">both draw the plan as a diagram; neither keeps the board's own boxes</span></div><div style="display:flex; gap:40px;">${thumb("A · a swimlane per session", "it invents sessions before any exist (who is in lane 2 is decided by <span style=\"font-family:" + MONO + ";\">via</span>, not drawn), turns the shape into a schedule, and stops matching the boxes the Worker drew — at lock the picture would change shape instead of filling.", swim)}${thumb("B · a Sankey — connector width is the artefact", "size is unknown before it runs, so every band would be a guess at plan time and a surprise at run time (a one-line verdict beside a forty-file diff); the widths bury the one fact Brian asked for, <em>how</em> it is injected.", sankey)}</div></div>`;
    return head(t) + `<div style="width:1240px; height:440px; background:${t["paper"]};">${body}</div>` + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("P1-plan-desktop.dc.html", desk(S2_LIGHT));
    write("P1-plan-dark.dc.html", desk(S2_DARK));
    write("P2-states.dc.html", states(S2_LIGHT));
    write("P3-phone.dc.html", phone(S2_LIGHT));
    write("P4-alternatives.dc.html", alternatives(S2_LIGHT));
}
if (import.meta.main)
    generate();
