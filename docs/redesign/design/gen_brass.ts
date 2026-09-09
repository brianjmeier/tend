import { writeFileSync } from "node:fs";
import { BRASS_DARK,fragment,with_accent } from "./gen_options";
import { FOOT,MONO,S2_DARK,S2_LIGHT,head } from "./lib";
/** Dark-mode brass alternatives, the same dark fragment per candidate. */
export function lum(h: string) {
    h = h.replace(/^[#]+/, "");
    let [r, g, b] = ([0, 2, 4] as const).map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    let f = (c: number) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string) {
    let [la, lb] = [lum(a), lum(b)] as const;
    let [hi, lo] = [Math.max(la, lb), Math.min(la, lb)] as const;
    return (hi + 0.05) / (lo + 0.05);
}
export const BRASS = [
    [BRASS_DARK, "current", "today's dark accent — warm, a little orange"] as const,
    ["#e0b56b", "sunnier", "one step brighter; more presence on the ring"] as const,
    ["#d9b477", "champagne — RULED", "paler and softer; less saturated; now S2_DARK.accent"] as const,
    ["#cbb27e", "greyed brass", "desaturated, Linear-like; calmest"] as const,
    ["#c8a25a", "antique", "deeper and more olive; oldest-looking"] as const,
    ["#d4a74f", "gold", "more saturated, more yellow"] as const,
    ["#e3c58a", "pale gold", "lightest; best contrast, least colour"] as const
];
export function sheet() {
    let t = S2_LIGHT;
    let cols = "";
    for (const [hex_, name, note] of BRASS) {
        let D = with_accent(S2_DARK, hex_, hex_);
        let cr = contrast(hex_, S2_DARK["paper"]);
        cols += `<div><div style="display:flex; align-items:baseline; gap:8px;"><span style="font-size:13.5px; font-weight:600; color:${t["ink"]};">${name}</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${hex_} · ${cr.toFixed(1)}:1 on ${S2_DARK["paper"]}</span></div><div style="font-size:11.5px; color:${t["muted"]};">${note}</div><div style="height:36px; margin:8px 0 10px; border-radius:8px; background:${hex_};"></div>${fragment(D)}</div>`;
    }
    let body = `<div style="padding:28px 32px;"><div style="display:flex; align-items:baseline; gap:12px; margin-bottom:18px;"><span style="font-size:18px; font-weight:600; color:${t["ink"]};">Brass — dark alternatives to ${BRASS_DARK}</span><span style="font-size:12px; color:${t["muted"]};">the same dark fragment; contrast is the accent as text on the dark paper (4.5:1 is the floor for links)</span></div><div style="display:grid; grid-template-columns:repeat(4, 400px); gap:32px 32px;">${cols}</div></div>`;
    return head(t) + `<div style="width:1800px; height:820px; background:${t["paper"]};">${body}</div>` + FOOT;
}
export function generate() {
    writeFileSync("OptionsBrass.dc.html", sheet());
}
if (import.meta.main)
    generate();
