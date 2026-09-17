import { writeFileSync } from "node:fs";
import { phone_bar, phone_frame, tbtn } from "./gen_mobile";
import { composer, H, pane, para, session_head, sidebar, trace, user } from "./gen_s2";
import { chip, dot, FOOT, head, ibtn, icon, ICONS, MONO, press, S2_DARK, S2_LIGHT, type Palette } from "./lib";
/** "Before it runs" — a Worker's workflow as a flow diagram on the desk's `plan`
region. The same boxes the Worker drew on the board, now carrying their plan:
title · model · effort · actions, ports on the left (consumes) and right
(produces) edges, connectors whose line style IS the via (move · spawn · send),
the handoff riding each connector, and an inlet on the target showing where the
artefact lands. One node's brief is open in a flyout. At lock the drawing does
not change shape; it starts to fill. Marks are the board's: open arrow tips
(board-geometry `arrowHeadPoints`), soft corners, the kit's lucide glyphs. */
type Kind = "text" | "file" | "files";
type Inject = "prompt" | "mail" | "workspace";
type Via = "move" | "spawn" | "send";
type Node = { title: string; model: string; effort: string; actions: readonly string[]; consumes: readonly (readonly [string, Kind, Inject, string])[]; produces: readonly (readonly [string, Kind])[]; brief: string };
type Edge = { from: number; to: number; via: Via; name: string; kind: Kind; inject: Inject; path?: string };
type Pt = readonly [number, number];
export const NODES: readonly Node[] = [
    { title: "Research", model: "Kimi K3", effort: "high", actions: ["readRepo"], consumes: [], produces: [["findings", "text"]], brief: "Read the grooming notes and the code they touch. Name every file the change needs and why, one line each. Leave with `findings`." },
    { title: "Build", model: "Opus 5", effort: "high", actions: ["runTests"], consumes: [["findings", "text", "prompt", "Research"], ["verdict", "text", "mail", "Review"]], produces: [["diff", "file"]], brief: "Build exactly what Research named. Tests first where a test can fail; run the suite before you leave. Leave with an outcome: what landed, or `failed: &lt;why&gt;`." },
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
export type Mood = { word: string; dot_color: string; dot_hollow: boolean; box: string; edges: readonly string[]; occupants: readonly (string | null)[] };
export function moods(t: Palette): Record<string, Mood> {
    let ls = t["line_strong"] ?? "", ink = t["ink"] ?? "", g = t["green"] ?? "", a = t["amber"] ?? "", f = t["faint"] ?? "";
    return {
        planned: { word: "planned", dot_color: f, dot_hollow: true, box: ls, edges: [ls, ls, ls], occupants: [null, null, null] },
        ready: { word: "ready", dot_color: ink, dot_hollow: true, box: ink, edges: [ink, ink, ink], occupants: [null, null, null] },
        running: { word: "running", dot_color: g, dot_hollow: false, box: ink, edges: [g, a, ink], occupants: [null, "Extract Sprint Grooming…", "review the diff"] },
        done: { word: "done", dot_color: f, dot_hollow: false, box: ink, edges: [g, g, g], occupants: [null, null, null] }
    };
}
/** Kind marks: the kit's lucide outlines at one weight — `file`, `files`, and
three short lines for text (lucide `text`). */
const KIND_ICON: Record<Kind, string> = {
    text: "<path d=\"M17 6.1H3\"/><path d=\"M21 12.1H3\"/><path d=\"M15.1 18H3\"/>",
    file: ICONS["file"] ?? "",
    files: "<path d=\"M20 7h-3a2 2 0 0 1-2-2V2\"/><path d=\"M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z\"/><path d=\"M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8\"/>"
};
export function glyph(paths: string, size = 11, color = "currentColor") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block; flex:none;">${paths}</svg>`;
}
export function kind_glyph(kind: Kind, size = 11) {
    return glyph(KIND_ICON[kind], size);
}
export function plane(color: string, size = 12) {
    return glyph(ICONS["send"] ?? "", size, color);
}
/** The board's open tip: 9 back, ±4 across, following the last segment. */
export function arrow_head([ax, ay]: Pt, [bx, by]: Pt) {
    let l = Math.hypot(bx - ax, by - ay);
    let dx = (bx - ax) / l, dy = (by - ay) / l;
    let p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
    return `M${p(bx - dx * 9 - dy * 4, by - dy * 9 + dx * 4)} L${p(bx, by)} L${p(bx - dx * 9 + dy * 4, by - dy * 9 - dx * 4)}`;
}
/** An orthogonal polyline with soft corners (radius 6). */
export function soft(points: readonly Pt[], r = 6) {
    let d = `M${points[0]![0]} ${points[0]![1]}`;
    for (let i = 1; i < points.length - 1; i++) {
        let [px, py] = points[i - 1]!, [cx, cy] = points[i]!, [nx, ny] = points[i + 1]!;
        let ux = Math.sign(cx - px), uy = Math.sign(cy - py), vx = Math.sign(nx - cx), vy = Math.sign(ny - cy);
        d += ` L${cx - ux * r} ${cy - uy * r} Q${cx} ${cy} ${cx + vx * r} ${cy + vy * r}`;
    }
    let [ex, ey] = points[points.length - 1]!;
    return d + ` L${ex} ${ey}`;
}
export function connector(points: readonly Pt[], stroke: string, dashed = false) {
    let a = points[points.length - 2]!, b = points[points.length - 1]!;
    return `<path d="${soft(points)}" stroke="${stroke}" ${dashed ? "stroke-dasharray=\"4 4\"" : ""}/><path d="${arrow_head(a, b)}" stroke="${stroke}"/>`;
}
export function port(t: Palette, side: "left" | "right", y: number, name: string, kind: Kind, color: string) {
    let x = side === "left" ? -6 : BOX_W - 58;
    return `<span style="position:absolute; left:${x}px; top:${y - 9}px; display:inline-flex; align-items:center; justify-content:center; gap:4px; width:64px; height:18px; border-radius:9px; border:1px solid ${color}; background:${t["surface"]}; font-family:${MONO}; font-size:10px; color:${t["ink"]}; white-space:nowrap;"><span style="color:${t["muted"]};">${kind_glyph(kind, 10)}</span>${name}</span>`;
}
export function inlet(t: Palette, node: Node) {
    let line = (inner: string) => `<div style="position:absolute; left:10px; right:10px; top:29px; display:flex; align-items:center; gap:5px; font-family:${MONO}; font-size:9.5px; color:${t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${inner}</div>`;
    let prompt = node.consumes.find((c) => c[2] === "prompt");
    if (prompt) return line(`<span style="padding:1px 5px; border-radius:3px; background:${t["paper_deep"]};">## From ${prompt[3]}: ${prompt[0]}</span>`);
    let ws = EDGES.find((e) => e.inject === "workspace" && NODES[e.to] === node);
    if (ws) return line(`<span style="color:${t["faint"]};">${kind_glyph("file", 10)}</span><span style="overflow:hidden; text-overflow:ellipsis;">${ws.path}</span>`);
    return "";
}
export function node_box(t: Palette, i: number, mood: Mood, open_brief = false) {
    let n = NODES[i]!;
    let x = PAD + i * (BOX_W + GAP);
    let title = `<div style="position:absolute; left:10px; top:8px; right:30px; font-size:12.5px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${n.title}</div>`;
    let brief = `<span title="brief" style="position:absolute; right:6px; top:6px; display:inline-grid; place-items:center; width:20px; height:20px; border-radius:5px; background:${open_brief ? t["selected"] : "transparent"}; color:${open_brief ? t["ink"] : t["faint"]};">${icon("file", 12)}</span>`;
    let has_inlet = n.consumes.some((c) => c[2] !== "mail");
    let meta_y = has_inlet ? 50 : 30;
    let meta = `<div style="position:absolute; left:10px; top:${meta_y}px; font-family:${MONO}; font-size:10.5px; color:${t["muted"]}; white-space:nowrap;">${n.model} · ${n.effort}</div>`;
    let chips = `<div style="position:absolute; left:10px; top:${meta_y + 18}px; display:flex; gap:4px;">${n.actions.map((a) => chip(t, a)).join("")}</div>`;
    let ports = n.consumes.map((c, k) => port(t, "left", k === 0 ? PORT_A : PORT_B, c[0], c[1], mood.box)).join("") + n.produces.map((p) => port(t, "right", PORT_A, p[0], p[1], mood.box)).join("");
    let mail = n.consumes.some((c) => c[2] === "mail") ? `<span style="position:absolute; left:64px; top:${PORT_B - 6}px; color:${t["muted"]};">${plane(t["muted"] ?? "", 11)}</span>` : "";
    let who = mood.occupants[i];
    let occupant = who ? `<div style="position:absolute; left:10px; right:10px; top:${BOX_H - 20}px; display:flex; align-items:center; gap:5px; font-size:10.5px; color:${t["ink"]}; white-space:nowrap; overflow:hidden;">${dot(t["green"] ?? "", 6)}<span style="overflow:hidden; text-overflow:ellipsis;">${who}</span></div>` : "";
    return `<div style="position:absolute; left:${x}px; top:${BOX_Y}px; width:${BOX_W}px; height:${BOX_H}px; border:1.5px solid ${mood.box}; border-radius:8px; background:${t["surface"]};">${title}${brief}${inlet(t, n)}${meta}${chips}${ports}${mail}${occupant}</div>`;
}
export function connectors(t: Palette, mood: Mood) {
    let y1 = BOX_Y + PORT_A, y2 = BOX_Y + PORT_B;
    let bx = (i: number) => PAD + i * (BOX_W + GAP);
    let [c0, c1, c2] = [mood.edges[0] ?? "", mood.edges[1] ?? "", mood.edges[2] ?? ""];
    let mid = (i: number) => bx(i) + BOX_W + GAP / 2;
    let name = (x: number, y: number, text: string) => `<span style="position:absolute; left:${x}px; top:${y}px; transform:translateX(-50%); padding:0 3px; background:${t["surface"]}; font-family:${MONO}; font-size:10.5px; color:${t["ink"]}; white-space:nowrap;">${text}</span>`;
    let into = (x: number, y: number, text: string) => `<span style="position:absolute; left:${x}px; top:${y}px; transform:translateX(-50%); padding:0 3px; background:${t["surface"]}; font-size:11px; color:${t["muted"]}; white-space:nowrap;">${text}</span>`;
    let hollow = (x: number, y: number, c: string, r = 3.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${t["surface"]}" stroke="${c}"/>`;
    let e0 = connector([[bx(0) + BOX_W + 6, y1], [bx(1) - 8, y1]], c0) + hollow(mid(0), y1, c0);
    let fx = bx(1) + BOX_W + 6;
    let e1 = connector([[fx, y1], [bx(2) - 8, y1]], c1) + `<path d="M${fx + 8} ${y1} q6 0 9 6 l6 10" stroke="${c1}"/>` + hollow(fx + 8, y1, c1);
    let by = BOX_Y + BOX_H + 18;
    let e2 = connector([[bx(2) + BOX_W + 6, y1], [FW - 8, y1], [FW - 8, by], [bx(1) - 20, by], [bx(1) - 20, y2], [bx(1) - 8, y2]], c2, true);
    let svg = `<svg style="position:absolute; left:0; top:0;" width="${FW}" height="${FH}" viewBox="0 0 ${FW} ${FH}" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${e0}${e1}${e2}</svg>`;
    let env_x = (bx(1) - 20 + FW) / 2;
    let labels = name(mid(0), y1 - 22, "findings") + into(mid(0), y1 + 8, "→ prompt") + name(mid(1), y1 - 22, "diff") + into(mid(1), y1 + 14, "→ workspace") + `<span style="position:absolute; left:${env_x - 8}px; top:${by - 6}px; padding:0 3px; background:${t["surface"]};">${plane(c2 === (t["line_strong"] ?? "") ? t["muted"] ?? "" : c2)}</span>` + name(env_x + 46, by - 8, "verdict") + into(env_x + 100, by - 8, "→ mail");
    return svg + labels;
}
export function eyebrow(t: Palette, inner: string, upper = false) {
    return `<span style="display:inline-flex; align-items:center; gap:6px; font-size:11px; letter-spacing:.05em; ${upper ? "text-transform:uppercase; font-weight:600;" : ""} color:${t["muted"]}; white-space:nowrap;">${inner}</span>`;
}
export function frame_label(t: Palette, mood: Mood, x = 12, y = -9) {
    let inner = `${dot(mood.dot_color, 7, mood.dot_hollow)}<span>${mood.word}</span><span style="color:${t["faint"]};">·</span><span style="font-weight:600; color:${t["ink"]};">${WORKFLOW_NAME}</span><span style="color:${t["faint"]};">·</span><span style="font-family:${MONO}; font-size:10.5px;">3 nodes · 3 edges</span>`;
    return `<span style="position:absolute; left:${x}px; top:${y}px; padding:0 6px; background:${t["surface"]};">${eyebrow(t, inner)}</span>`;
}
export function diagram(t: Palette, mood: Mood, open_brief: number | null = null) {
    let frame = `<div style="position:absolute; inset:0; border:1.5px solid ${t["line_strong"]}; border-radius:10px;"></div>`;
    let boxes = NODES.map((_, i) => node_box(t, i, mood, open_brief === i)).join("");
    return `<div style="position:relative; width:${FW}px; height:${FH}px;">${frame}${frame_label(t, mood)}${connectors(t, mood)}${boxes}</div>`;
}
export function flyout(t: Palette, i: number, w = 440, caret_x = 194) {
    let n = NODES[i]!;
    let fence = `<div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:${t["paper_deep"]}; font-family:${MONO}; font-size:11px; line-height:1.55; color:${t["ink"]}; white-space:pre-wrap;">${n.brief}\n\n<span style="color:${t["accent_text"]};">## From Research: findings</span>\nEvery file the change touches and why, one line each.\n<span style="color:${t["muted"]};">&lt;body&gt;</span></div>`;
    let later = `<div style="display:flex; align-items:center; gap:6px; margin-top:8px; font-size:11.5px; color:${t["muted"]};">${plane(t["muted"] ?? "", 12)}<span>later, when Review hands over: <span style="font-family:${MONO}; font-size:10.5px;">From Review: verdict</span></span></div>`;
    let head_row = `<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 6px 0 12px; border-bottom:1px solid ${t["line"]};"><span style="font-size:13px; font-weight:600; color:${t["ink"]};">${n.title}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["muted"]};">${n.model} · ${n.effort}</span><span style="flex:1;"></span>${press(t, "Open node", "ghost", "external", "sm")}${ibtn(t, "x", 12, "Close", undefined, "width:24px; height:24px;")}</div>`;
    let standing = eyebrow(t, "standing brief", true) + `<p style="margin:4px 0 0; font-size:12.5px; line-height:1.5; color:${t["ink"]};">${n.brief}</p>`;
    let arrival = `<div style="margin-top:12px; padding-top:10px; border-top:1px solid ${t["line"]};">${eyebrow(t, "on arrival", true)}${fence}${later}</div>`;
    return `<div style="position:relative; width:${w}px; border-radius:10px; background:${t["surface"]}; box-shadow:${t["pop"]};"><span style="position:absolute; left:${caret_x}px; top:-6px; width:12px; height:12px; transform:rotate(45deg); background:${t["surface"]}; box-shadow:-1px -1px 0 ${t["line"]};"></span>${head_row}<div style="padding:10px 12px 12px;">${standing}${arrival}</div></div>`;
}
export function key_row(t: Palette) {
    let c = t["muted"] ?? "";
    let item = (mark: string, word: string) => `<span style="display:inline-flex; align-items:center; gap:6px;">${mark}<span>${word}</span></span>`;
    let line = (dashed = false, fork = false) => `<svg width="30" height="14" viewBox="0 0 30 14" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1 5H27" ${dashed ? "stroke-dasharray=\"4 4\"" : ""}/><path d="${arrow_head([1, 5], [28, 5])}"/>${fork ? `<path d="M7 5q6 0 9 6l3 3"/><circle cx="7" cy="5" r="3" fill="${t["surface"]}"/>` : `<circle cx="13" cy="5" r="3" fill="${t["surface"]}"/>`}</svg>`;
    return `<div style="display:flex; align-items:center; gap:18px; font-family:${MONO}; font-size:10.5px; color:${c}; white-space:nowrap;">${item(line(), "move")}${item(line(false, true), "spawn")}${item(line(true), "send")}<span style="color:${t["faint"]};">·</span>${item(kind_glyph("text"), "text")}${item(kind_glyph("file"), "file")}${item(kind_glyph("files"), "files")}</div>`;
}
export function plan_region(t: Palette) {
    let m = moods(t)["planned"]!;
    let grid = `background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;`;
    let tabs = `<div style="position:absolute; top:10px; left:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5;"><span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; background:${t["selected"]}; font-size:12px; font-weight:500; color:${t["ink"]};">plan</span><span style="display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; font-size:12px; color:${t["muted"]};">board</span></div>`;
    let zoom = `<div style="position:absolute; top:10px; right:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5;"><span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-size:12px; color:${t["muted"]};">fit</span><span style="width:1px; height:14px; background:${t["line_strong"]};"></span><span style="display:inline-flex; align-items:center; height:24px; padding:0 8px; font-family:${MONO}; font-size:11px; color:${t["ink"]};">100%</span></div>`;
    let d = `<div style="position:absolute; left:11px; top:64px;">${diagram(t, m, 1)}</div>`;
    let fly = `<div style="position:absolute; left:${11 + PAD + BOX_W + GAP + BOX_W - 16 - 200}px; top:${64 + FH + 14}px;">${flyout(t, 1)}</div>`;
    let key = `<div style="position:absolute; left:14px; right:14px; bottom:12px; display:flex; justify-content:center;">${key_row(t)}</div>`;
    return `<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:${t["surface"]}; ${grid}">${tabs}${zoom}${d}${fly}${key}</div>`;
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
        planned: "the Worker has defined; outlines and connectors muted; nothing stands anywhere",
        ready: "locked — the outline turns to ink; the same drawing, nothing added",
        running: "Research left along the move (green, taken); the owner stands in Build; the spawn Workers drew is amber; Review's send not yet sent",
        done: "every connector taken; the boxes empty out; the record keeps what flowed"
    };
    let cell = (name: string) => `<div style="display:flex; flex-direction:column; gap:10px;"><div style="width:${FW}px; height:${FH}px;">${diagram(t, ms[name]!)}</div><div style="max-width:${FW}px; font-size:12px; color:${t["muted"]};">${captions[name]}</div></div>`;
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:22px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">The plan over time — same geometry in every frame</span><span style="font-size:12px; color:${t["muted"]};">the frame label is the one place a state word appears; a session is a hollow dot on a connector, a green one in a box</span></div><div style="display:grid; grid-template-columns:repeat(2, ${FW}px); gap:36px 40px;">${cell("planned")}${cell("ready")}${cell("running")}${cell("done")}</div></div>`;
    return head(t) + `<div style="width:1500px; height:640px; background:${t["paper"]};">${body}</div>` + FOOT;
}
export function phone(t: Palette) {
    let m = moods(t)["planned"]!;
    let bar = phone_bar(t, "Extract Sprint Grooming Action Items", "Home", `${tbtn(t, "shapes")}${tbtn(t, "dots")}`, "Workers · dev-brian", ["working", t["green"] ?? ""] as const);
    let [X, W, BH, VGAP] = [12, 334, 112, 56] as const;
    let box = (i: number, y: number) => {
        let n = NODES[i]!;
        let where = (c: readonly [string, Kind, Inject, string]) => c[2] === "prompt" ? `## From ${c[3]}: ${c[0]}` : c[2] === "workspace" ? ".tend/handoff/diff.patch" : `mail from ${c[3]}`;
        let cons = n.consumes.length ? n.consumes.map((c) => `<span style="display:inline-flex; align-items:center; gap:5px;"><span style="color:${t["faint"]};">${c[2] === "mail" ? plane(t["faint"] ?? "", 10) : kind_glyph(c[1], 10)}</span>${c[0]} <span style="color:${t["faint"]};">· ${where(c)}</span></span>`).join("") : `<span style="color:${t["faint"]};">starts from the brief</span>`;
        let prod = n.produces.map((p) => `<span style="color:${t["muted"]};">${kind_glyph(p[1], 10)}</span>${p[0]}`).join("");
        return `<div style="position:absolute; left:${X}px; top:${y}px; width:${W}px; height:${BH}px; border:1.5px solid ${m.box}; border-radius:8px; background:${t["surface"]};"><div style="position:absolute; left:10px; top:8px; font-size:13px; font-weight:600; color:${t["ink"]};">${n.title}</div><span style="position:absolute; right:6px; top:6px; display:inline-grid; place-items:center; width:20px; height:20px; color:${t["faint"]};">${icon("file", 12)}</span><div style="position:absolute; left:10px; right:10px; top:30px; display:flex; flex-direction:column; gap:2px; font-family:${MONO}; font-size:10px; line-height:14px; color:${t["muted"]}; white-space:nowrap; overflow:hidden;">${cons}</div><div style="position:absolute; left:10px; top:64px; display:flex; align-items:center; gap:6px; font-family:${MONO}; font-size:10.5px; color:${t["muted"]};">${n.model} · ${n.effort}${n.actions.map((a) => chip(t, a)).join("")}</div><div style="position:absolute; right:10px; bottom:8px; display:flex; align-items:center; gap:5px; font-family:${MONO}; font-size:10px; color:${t["ink"]};">${prod}</div></div>`;
    };
    let y0 = 30;
    let ys = [y0, y0 + BH + VGAP, y0 + 2 * (BH + VGAP)] as const;
    let cx = X + W - 46;
    let c = m.edges[0] ?? "";
    let hollow = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${t["surface"]}" stroke="${c}"/>`;
    let v0 = connector([[cx, ys[0] + BH + 2], [cx, ys[1] - 8]], c) + hollow(cx, ys[0] + BH + VGAP / 2);
    let fy = ys[1] + BH + 2;
    let v1 = connector([[cx, fy], [cx, ys[2] - 8]], c) + `<path d="M${cx} ${fy + 8} q0 6 -6 9 l-10 6" stroke="${c}"/>` + hollow(cx, fy + 8);
    let rx = X + W + 12;
    let v2 = connector([[cx, ys[2] + BH + 2], [cx, ys[2] + BH + 18], [rx, ys[2] + BH + 18], [rx, ys[1] + 36], [X + W + 8, ys[1] + 36]], c, true);
    let FWp = W + 24 + 12, FHp = ys[2] + BH + 36;
    let svg = `<svg style="position:absolute; left:0; top:0;" width="${FWp}" height="${FHp}" viewBox="0 0 ${FWp} ${FHp}" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${v0}${v1}${v2}</svg>`;
    let lab = (y: number, nm: string, into: string) => `<span style="position:absolute; left:${X + 10}px; top:${y}px; display:inline-flex; align-items:baseline; gap:8px; white-space:nowrap;"><span style="font-family:${MONO}; font-size:10.5px; color:${t["ink"]};">${nm}</span><span style="font-size:11px; color:${t["muted"]};">${into}</span></span>`;
    let labels = lab(ys[0] + BH + 12, "findings", "→ prompt") + lab(ys[1] + BH + 12, "diff", "→ workspace") + `<span style="position:absolute; left:${rx - 6}px; top:${ys[1] + BH + 8}px; padding:2px 0; background:${t["surface"]};">${plane(t["muted"] ?? "")}</span>` + lab(ys[2] + BH + 8, "verdict", "→ mail");
    let frame = `<div style="position:absolute; left:0; top:0; width:${FWp}px; height:${FHp}px; border:1.5px solid ${t["line_strong"]}; border-radius:10px;"></div>` + frame_label(t, m, 10, -9);
    let dia = `<div style="position:relative; margin:22px 16px 0; width:${FWp}px; height:${FHp}px;">${frame}${svg}${NODES.map((_, i) => box(i, ys[i]!)).join("")}${labels}</div>`;
    let grid = `background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px;`;
    let seg = `<div style="display:flex; gap:2px; margin:10px 16px 0; padding:3px; border-radius:8px; background:${t["paper_deep"]}; font-size:12.5px;"><span style="flex:1; text-align:center; height:26px; line-height:26px; border-radius:6px; background:${t["surface"]}; font-weight:500; color:${t["ink"]}; box-shadow:${t["shadow"]};">plan</span><span style="flex:1; text-align:center; height:26px; line-height:26px; color:${t["muted"]};">board</span><span style="flex:1; text-align:center; height:26px; line-height:26px; color:${t["muted"]};">chat</span></div>`;
    let key = `<div style="display:flex; justify-content:center; margin:18px 16px 0;">${key_row(t).replace("gap:18px;", "gap:10px 16px; flex-wrap:wrap; justify-content:center;")}</div>`;
    return phone_frame(t, bar + `<div style="flex:1; min-height:0; overflow:hidden; background:${t["surface"]}; ${grid}">${seg}${dia}${key}</div>`);
}
export function alternatives(t: Palette) {
    let ink = t["ink"] ?? "", mu = t["muted"] ?? "";
    let thumb = (title: string, why: string, body: string) => `<div style="display:flex; flex-direction:column; gap:10px; width:560px;"><div style="font-size:13.5px; font-weight:600; color:${t["ink"]};">${title}</div><div style="position:relative; width:560px; height:250px; border:1px solid ${t["line_strong"]}; border-radius:10px; background:${t["surface"]}; background-image: radial-gradient(circle, ${t["line_strong"]} 0.8px, transparent 0.9px); background-size: 22px 22px; overflow:hidden;">${body}</div><div style="font-size:12px; line-height:1.5; color:${t["muted"]};"><span style="font-weight:600; color:${t["ink"]};">why not ·</span> ${why}</div></div>`;
    let small = (x: number, y: number, w: number, label: string, sub = "") => `<div style="position:absolute; left:${x}px; top:${y}px; width:${w}px; height:52px; padding:6px 8px; border:1.5px solid ${ink}; border-radius:6px; background:${t["surface"]}; font-size:12px; font-weight:600; color:${ink};">${label}<div style="font-family:${MONO}; font-size:10px; font-weight:400; color:${mu};">${sub}</div></div>`;
    let lane = (y: number, name: string) => `<div style="position:absolute; left:0; right:0; top:${y}px; height:80px; border-top:1px dashed ${t["line_strong"]};"></div><span style="position:absolute; left:10px; top:${y + 6}px;">${eyebrow(t, name)}</span>`;
    let sw_svg = `<svg style="position:absolute; inset:0;" width="560" height="250" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${connector([[262, 76], [298, 76]], ink)}${connector([[365, 104], [365, 148]], ink)}<circle cx="365" cy="112" r="3.5" fill="${t["surface"]}"/><path d="M365 112 q0 6 6 9 l8 6"/>${connector([[432, 176], [470, 176], [470, 80], [436, 80]], ink, true)}</svg>`;
    let swim = lane(30, "session 1 · the owner") + lane(125, "session 2 · spawned") + small(130, 50, 130, "Research", "Kimi K3 · high") + small(300, 50, 130, "Build", "Opus 5 · high") + small(300, 150, 130, "Review", "Kimi K3 · xhigh") + sw_svg + `<span style="position:absolute; left:470px; top:214px;">${eyebrow(t, "time →")}</span>`;
    let band = (d: string) => `<path d="${d}" fill="${t["accent_wash"]}" stroke="${t["accent"]}" stroke-width="1"/>`;
    let sankey = `<svg style="position:absolute; inset:0;" width="560" height="250" fill="none">${band("M180 122 C 250 122, 270 84, 338 84 V90 C 270 90, 250 128, 180 128 Z")}${band("M372 112 V168 H444 V112 Z")}${band("M472 196 C 520 196, 520 90, 472 90 V93 C 516 93, 516 193, 472 193 Z")}</svg>` + small(50, 100, 130, "Research", "findings · 2 KB") + small(340, 60, 130, "Build", "diff · 40 files") + small(340, 168, 130, "Review", "verdict · 1 line") + `<span style="position:absolute; left:60px; top:204px;">${eyebrow(t, "width = how much flows")}</span>`;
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
