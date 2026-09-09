import { existsSync,readFileSync,readdirSync,writeFileSync } from "node:fs";
import { FACES,FOOT,MONO,S2_DARK,S2_LIGHT,SANS,chip,dot,head,icon,press,type Palette } from "./lib";
// A licensed optional font can still be dropped beside the design sources.
const _soehne = existsSync("fonts") ? ["soehne", "Soehne", "Sohne"].flatMap(prefix => readdirSync("fonts").filter(name => name.startsWith(prefix)).sort().map(name => "fonts/" + name))[0] : undefined;
/** Two comparison sheets for Brian's open rulings: every ACCENT option and every
FONT option, each on one screen, the same UI fragment repeated per option. */
export const BRASS_DARK = "#d8ab66";
export const BLUE_LIGHT = "#2653c5";
export function hex_rgb(h: string) {
    h = h.replace(/^[#]+/, "");
    return `${parseInt(h.slice(0, 2), 16)} ${parseInt(h.slice(2, 4), 16)} ${parseInt(h.slice(4, 6), 16)}`;
}
export function with_accent(t: Palette, accent: string, text: string | null = null) {
    let u = { ...t };
    u["accent"] = accent;
    u["accent_wash"] = `rgb(${hex_rgb(accent)} / ${t === S2_LIGHT ? "9%" : "14%"})`;
    u["accent_text"] = text || accent;
    return u;
}
export function fragment(t: Palette, font: string | null = null) {
    /** Where the accent shows: inbox count · link · keyboard focus ring · lean chip · selected shape · linked card ring. */
    let ff = font ? `font-family:${font};` : "";
    let focus = `box-shadow:0 0 0 2px ${t["paper"]}, 0 0 0 4px ${t["accent"]};`;
    let row = (ic: string, label: string, tail = "") => `<div style="display:flex; align-items:center; gap:8px; height:26px; padding:0 8px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon(ic, 14)}</span><span style="flex:1;">${label}</span>${tail}</div>`;
    let side = `<div style="width:118px; flex:none; padding:6px 6px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]};">` + row("inbox", "Inbox", chip(t, "5", "accent")) + row("map", "Home") + `<div style="display:flex; align-items:center; gap:6px; height:26px; margin-top:4px; padding:0 8px; border-radius:6px; background:${t["selected"]}; font-size:12px; color:${t["ink"]};">${dot(t["green"], 6)}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint</span></div>` + `<div style="display:flex; align-items:center; gap:6px; height:26px; padding:0 8px; font-size:12px; color:${t["ink"]};">${dot(t["amber"], 6)}<span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Assess Deadline</span></div></div>`;
    let head_row = `<div style="display:flex; align-items:center; gap:8px; height:36px; padding:0 10px; border-bottom:1px solid ${t["line"]};"><span style="font-size:13px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Extract Sprint Grooming</span><span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:${t["muted"]};">${dot(t["green"], 6)} settled</span><span style="border-radius:6px; ${focus}">${press(t, "Watch", "quiet", null, "sm")}</span></div>`;
    let prose = `<p style="margin:8px 10px 6px; font-size:12.5px; line-height:1.5; color:${t["ink"]};">Changes requested on <a href="#" style="color:${t["accent_text"]}; text-decoration:none;">#3075</a> — the registry migration conflicts with main.</p>`;
    let card = `<div style="margin:0 10px; padding:6px 8px; border:1px solid ${t["accent"]}; border-radius:8px; background:${t["card"]}; box-shadow:0 0 0 3px ${t["accent_wash"]};"><div style="display:flex; align-items:center; gap:6px;"><span style="display:inline-grid; place-items:center; width:14px; height:14px; border-radius:50%; border:1.5px solid ${t["accent"]}; background:${t["accent"]}; color:${t["paper"]};">${icon("check", 9, 2.5)}</span><span style="font-size:12.5px; font-weight:600; color:${t["ink"]};">Emit only</span><span style="flex:1;"></span>${chip(t, "lean", "accent", false)}</div></div>`;
    let shape = `<div style="position:relative; margin:10px 10px 0 10px; height:44px;"><div style="position:absolute; left:0; top:4px; width:120px; height:34px; border:1.5px solid ${t["accent"]}; border-radius:6px; background:${t["surface"]}; display:grid; place-items:center; font-size:11px; color:${t["ink"]};">supervisor</div>` + [
        [-3, 1] as const,
        [117, 1] as const,
        [-3, 35] as const,
        [117, 35] as const
    ].map(([x, y]) => `<span style="position:absolute; left:${x}px; top:${y}px; width:6px; height:6px; border:1.5px solid ${t["accent"]}; background:${t["surface"]}; border-radius:1px;"></span>`).join("") + `<div style="position:absolute; left:136px; top:2px; width:130px; padding:5px 8px; border:1.5px solid ${t["ink"]}; border-radius:7px; background:${t["surface"]}; box-shadow:0 0 0 3px ${t["accent_wash"]}; border-color:${t["accent"]};"><div style="font-size:11.5px; font-weight:600; color:${t["ink"]};">rank worker</div><div style="display:flex; align-items:center; gap:5px; font-size:10.5px; color:${t["muted"]};">${dot(t["green"], 5)} working · 14m</div></div></div>`;
    let main = `<div style="flex:1; min-width:0; background:${t["surface"]};">${head_row}${prose}${card}${shape}</div>`;
    return `<div style="display:flex; width:400px; height:230px; overflow:hidden; border:1px solid ${t["line_strong"]}; border-radius:10px; background:${t["paper"]}; ${ff}">${side}${main}</div>`;
}
export function panel(t: Palette, title: string, sub: string, body: string, w = 400) {
    return `<div style="width:${w}px;"><div style="display:flex; align-items:baseline; gap:8px; margin:0 0 8px 2px;"><span style="font-size:13px; font-weight:600; color:${t["ink"]};">${title}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${sub}</span></div>${body}</div>`;
}
export const ACCENTS = [
    [
        "A · indigo, both",
        [S2_LIGHT["accent"], S2_LIGHT["accent_text"]] as const,
        ["#8087e6", "#9aa0f0"] as const,
        "as first drawn"
    ] as const,
    [
        "B · indigo light, brass dark — RULED, with champagne #d9b477",
        [S2_LIGHT["accent"], S2_LIGHT["accent_text"]] as const,
        [S2_DARK["accent"], S2_DARK["accent_text"]] as const,
        "the ruling: indigo light · champagne dark (see the brass sheet)"
    ] as const,
    [
        "C · Tend blue light, brass dark",
        [BLUE_LIGHT, "#2046a8"] as const,
        [BRASS_DARK, "#e6c079"] as const,
        "today's two accents on the neutral skin"
    ] as const,
    [
        "D · ink, no hue",
        [S2_LIGHT["ink"], S2_LIGHT["ink"]] as const,
        [S2_DARK["ink"], S2_DARK["ink"]] as const,
        "focus, links and counts in ink; only the dots carry colour"
    ] as const
];
export function accent_sheet() {
    let t = S2_LIGHT;
    let cols = "";
    for (const [name, [la, lt], [da, dt], note] of ACCENTS) {
        let L = with_accent(S2_LIGHT, la, lt);
        let D = with_accent(S2_DARK, da, dt);
        cols += `<div style="display:flex; flex-direction:column; gap:10px;"><div style="margin-left:2px;"><div style="font-size:13.5px; font-weight:600; color:${t["ink"]};">${name}</div><div style="font-size:11.5px; color:${t["muted"]};">${note}</div><div style="display:flex; gap:8px; margin-top:8px;"><div style="flex:1; height:44px; border-radius:8px; background:${la}; display:flex; align-items:flex-end; padding:5px 8px; font-family:${MONO}; font-size:11px; color:#fff;">light ${la}</div><div style="flex:1; height:44px; border-radius:8px; background:${da}; display:flex; align-items:flex-end; padding:5px 8px; font-family:${MONO}; font-size:11px; color:#111;">dark ${da}</div></div></div>${fragment(L)}${fragment(D)}</div>`;
    }
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">Accent — four options, light and dark</span><span style="font-size:12px; color:${t["muted"]};">the accent appears only here: inbox count · link · keyboard focus ring · lean chip · answered card · selected shape · linked-card ring</span></div><div style="display:grid; grid-template-columns:repeat(4, 400px); gap:32px;">${cols}</div></div>`;
    return head(t) + `<div style="width:1800px; height:700px; background:${t["paper"]};">${body}</div>` + FOOT;
}
const format = _soehne?.endsWith(".woff2") ? "woff2" : _soehne?.endsWith(".woff") ? "woff" : "opentype";
export const SOEHNE_CSS = _soehne ? "@font-face { font-family: 'Söhne'; font-weight: 400 700; src: url(data:font/" + format + ";base64," + readFileSync(_soehne).toString("base64") + ") format('" + format + "'); }" : "";
export const FONTS = [
    ["A · System sans", "-apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif", "SF Pro on the Mac, Segoe on Windows; ships nothing", ""] as const,
    ["B · Geist — RULED", "'Geist', " + SANS, "Vercel's face; the Linear/Cursor feel", "Geist"] as const,
    ["C · Inter", "'Inter', " + SANS, "the default of most product UIs", "Inter"] as const,
    ["D · IBM Plex Sans", "'IBM Plex Sans', " + SANS, "warmer, more character at 13px", "IBM Plex Sans"] as const,
    ["E · Söhne", "'Söhne', 'Soehne', " + SANS, "Klim, licensed — " + (_soehne ? "embedded from fonts/" : "NOT INSTALLED: shows system sans until a licensed woff2 is dropped in design/fonts/soehne.woff2"), "Söhne"] as const
];
export function font_sheet() {
    let t = S2_LIGHT;
    let links = "<style>" + FONTS.map(([, , , q]) => FACES[q] ?? "").join("") + SOEHNE_CSS + "</style>";
    let cols = "";
    for (const [name, fam, note,] of FONTS) {
        let sample = `<div style="margin-top:10px; padding:10px 12px; border:1px solid ${t["line"]}; border-radius:8px; background:${t["surface"]}; font-family:${fam};"><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Extract Sprint Grooming Action Items</div><div style="font-size:11.5px; color:${t["muted"]};">Workers · dev-brian · monorepo/main · Kimi K3 · 2h</div><p style="margin:8px 0 0; font-size:13.5px; line-height:1.55; color:${t["ink"]};">Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately.</p><div style="display:flex; gap:6px; margin-top:8px;">${press(t, "Start worker", "primary", "bolt", "sm")}${press(t, "Watch", "quiet", null, "sm")}${chip(t, "monorepo")}${chip(t, "needs you", "amber", false)}</div><div style="margin-top:8px; font-size:12.5px; color:${t["ink"]};">0123456789 · Illegal — l1I O0 · fixing · settled · needs you</div></div>`;
        cols += `<div><div style="font-size:13.5px; font-weight:600; color:${t["ink"]};">${name}</div><div style="font-size:11.5px; color:${t["muted"]};">${note}</div>${fragment(t, fam)}${sample}</div>`;
    }
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">Font — five options, the same fragment and sample</span><span style="font-size:12px; color:${t["muted"]};">mono stays ui-monospace, the hand line stays Caveat in every option</span></div><div style="display:grid; grid-template-columns:repeat(5, 400px); gap:32px;">${cols}</div></div>`;
    return head(t).replace("<helmet>", () => "<helmet>" + links) + `<div style="width:2230px; height:560px; background:${t["paper"]};">${body}</div>` + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("OptionsAccent.dc.html", accent_sheet());
    write("OptionsFont.dc.html", font_sheet());
}
if (import.meta.main)
    generate();
