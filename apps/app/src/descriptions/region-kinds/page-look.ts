import { inkProperty, PAGE_INKS, PAGE_TONES, toneClass, toneProperty, TONE_PARTS, type PageInk, type PageTone, type TonePart } from "../../../../../packages/protocol/src/index"
import type { Face } from "../../settings/appearance"

export type TokenOf = (token: string) => string

const INK_TOKENS: Readonly<Record<PageInk, string>> = { paper: "--color-surface", ink: "--color-ink", "quiet-ink": "--color-muted", line: "--color-line" }

const TONE_TOKENS: Readonly<Record<PageTone, Readonly<Record<TonePart, string>>>> = {
  plain: { fill: "--color-turn", edge: "--color-line-strong", ink: "--color-ink" },
  good: { fill: "--color-green-wash", edge: "--color-green", ink: "--color-green" },
  warn: { fill: "--color-amber-wash", edge: "--color-amber", ink: "--color-amber" },
  waits: { fill: "--color-waits-wash", edge: "--color-waits", ink: "--color-waits-text" },
}

const OWN = { link: "--color-accent-text", raised: "--color-turn", sans: "--font-sans", mono: "--font-mono", prose: "--text-prose", meta: "--text-meta", heading: "--text-page-heading", subheading: "--text-touch", turn: "--duration-pop", curve: "--ease-out" } as const

export const PAGE_TOKENS: readonly string[] = [...Object.values(INK_TOKENS), ...Object.values(TONE_TOKENS).flatMap((parts) => Object.values(parts)), ...Object.values(OWN)]

const properties = (read: TokenOf): string =>
  [...PAGE_INKS.map((ink) => `${inkProperty(ink)}:${read(INK_TOKENS[ink])}`), ...PAGE_TONES.flatMap((tone) => TONE_PARTS.map((part) => `${toneProperty(tone, part)}:${read(TONE_TOKENS[tone][part])}`))].join(";")

const toneRules = (tone: PageTone): string => {
  const of = (part: TonePart): string => `var(${toneProperty(tone, part)})`
  return `.${toneClass(tone)}{background-color:${of("fill")};border-color:${of("edge")};color:${of("ink")};fill:${of("fill")};stroke:${of("edge")}}svg text.${toneClass(tone)}{fill:${of("ink")};stroke:none}`
}

export const pageLook = (face: Face, read: TokenOf): string => {
  const ink = `var(${inkProperty("ink")})`
  const quiet = `var(${inkProperty("quiet-ink")})`
  const line = `var(${inkProperty("line")})`
  return [
    `:root{color-scheme:${face};${properties(read)}}`,
    "*,*::before,*::after{box-sizing:border-box}",
    `html{background:var(${inkProperty("paper")});color:${ink};font-family:${read(OWN.sans)};font-size:${read(OWN.prose)};line-height:1.55;overflow-wrap:break-word;max-width:var(--room,100vw)}`,
    `html::-webkit-scrollbar{height:8px}html::-webkit-scrollbar-thumb{background:var(${toneProperty("plain", "edge")});border-radius:4px}`,
    `h1,h2,h3,h4,h5,h6{color:${ink};line-height:1.3;margin:.9em 0 .4em}h1{font-size:${read(OWN.heading)}}h2,h3{font-size:${read(OWN.subheading)}}h4,h5,h6{font-size:${read(OWN.prose)}}`,
    "p,ul,ol,dl,table,pre,blockquote,details{margin:.5em 0}ul,ol{padding-left:22px}",
    `small,figcaption,.quiet{color:${quiet}}`,
    `a{color:${read(OWN.link)}}`,
    `code,kbd,pre{font-family:${read(OWN.mono)};font-size:${read(OWN.meta)}}code{background:${read(OWN.raised)};border-radius:4px;padding:0 3px}pre{white-space:pre-wrap;background:${read(OWN.raised)};border:1px solid ${line};border-radius:8px;padding:8px}pre code{padding:0;background:none}`,
    `table{border-collapse:collapse;max-width:100%}th,td{border:1px solid ${line};padding:4px 8px;text-align:left;vertical-align:top}th{background:${read(OWN.raised)}}`,
    `blockquote{margin-left:0;padding-left:10px;color:${quiet}}hr{border:0;border-top:1px solid ${line}}`,
    `img,video,canvas{max-width:100%;height:auto}svg[viewBox]{max-width:100%;height:auto}svg[viewBox]:not([width]){width:calc(var(--room,100vw) - 16px)}svg{color:${ink}}svg text{fill:currentColor}`,
    `details{border:1px solid ${line};border-radius:8px;padding:0 10px}`,
    "summary{display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer;list-style:none;font-weight:600}summary::-webkit-details-marker{display:none}",
    `summary::before{content:"";flex:none;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);transition:transform ${read(OWN.turn)} ${read(OWN.curve)}}details[open]>summary::before{transform:rotate(45deg)}`,
    "@media (pointer:coarse){summary{min-height:40px}}",
    ...PAGE_TONES.map(toneRules),
  ].join("")
}
