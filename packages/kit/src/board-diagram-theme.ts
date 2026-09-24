/**
 * The board's Mermaid theme (BD-53), from the design system's tokens.
 *
 * Mermaid paints a diagram from `themeVariables`. This file is the one
 * mapping from the tokens a screen resolves to those variables, so a
 * diagram wears the sheet's own ink, surface and accent in both
 * appearances and never a colour of Mermaid's choosing. It is pure: the
 * caller hands in the tokens' resolved values (the renderer reads them
 * with `getComputedStyle`), and a token it does not hand in falls back to
 * the design reference, so a test can read the theme with no DOM at all.
 *
 * Mermaid's variables are opaque colours — it derives borders and washes
 * from them with its own arithmetic — so a token with alpha or a
 * `color-mix` is composited over the board's paper first.
 *
 * The contract holds for what Mermaid paints from these variables, which
 * is every type in the table but one: a sankey colours its nodes and
 * links from d3's own Tableau scale and reads no theme variable for them,
 * so it wears Mermaid's hues in both appearances and the AA rule in
 * `design-system.test.ts` is not proved for it. Tend does not restyle it:
 * a rule aimed at one diagram type would be Tend reading the drawing.
 */

import { S2_DARK, S2_LIGHT } from "./tokens"

export type DiagramAppearance = "light" | "dark"

/** The tokens a diagram is painted from, as `--color-<name>` names. */
export const DIAGRAM_TOKENS = [
  "board-paper",
  "surface",
  "ink",
  "paper-deep",
  "accent-wash",
  "accent",
  "green",
  "amber",
  "brick",
  "muted",
] as const
export type DiagramToken = (typeof DIAGRAM_TOKENS)[number]

export type DiagramTokens = Partial<Record<DiagramToken, string>> & { readonly "font-sans"?: string }

export type DiagramTheme = {
  readonly appearance: DiagramAppearance
  readonly darkMode: boolean
  readonly fontFamily: string
  readonly themeVariables: Readonly<Record<string, string>>
}

/** The design reference's values for what the stylesheet holds and
 *  `tokens.ts` does not name: brick, and the board's paper (the surface). */
const REFERENCE: Record<DiagramAppearance, Record<DiagramToken, string>> = {
  light: {
    "board-paper": S2_LIGHT.surface,
    surface: S2_LIGHT.surface,
    ink: S2_LIGHT.ink,
    "paper-deep": S2_LIGHT.paper_deep,
    "accent-wash": S2_LIGHT.accent_wash,
    accent: S2_LIGHT.accent,
    green: S2_LIGHT.green,
    amber: S2_LIGHT.amber,
    brick: "#a2543f",
    muted: S2_LIGHT.muted,
  },
  dark: {
    "board-paper": S2_DARK.surface,
    surface: S2_DARK.surface,
    ink: S2_DARK.ink,
    "paper-deep": S2_DARK.paper_deep,
    "accent-wash": S2_DARK.accent_wash,
    accent: S2_DARK.accent,
    green: S2_DARK.green,
    amber: S2_DARK.amber,
    brick: "#d99a7c",
    muted: S2_DARK.muted,
  },
}

/** The stylesheet's `--font-sans`, for a screen that cannot read it. */
export const DIAGRAM_FONT_FALLBACK = '"Geist", -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif'

export type Rgba = { readonly r: number; readonly g: number; readonly b: number; readonly a: number }

const channel = (value: string, scale: number): number | undefined => {
  const trimmed = value.trim()
  if (trimmed === "none") return 0
  const percent = trimmed.endsWith("%")
  const number = Number(percent ? trimmed.slice(0, -1) : trimmed)
  if (!Number.isFinite(number)) return undefined
  return Math.max(0, Math.min(1, percent ? number / 100 : number / scale))
}

/**
 * A CSS colour as a browser writes it back, read into channels in 0..1:
 * `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` with commas or spaces
 * and a `/ alpha`, `color(srgb r g b / a)` and `transparent`. Anything
 * else — a `var()` a test never resolved, an empty string — is undefined.
 */
export const parseCssColor = (value: string): Rgba | undefined => {
  const text = value.trim().toLowerCase()
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 }
  if (text.startsWith("#")) {
    const hex = text.slice(1)
    const wide = hex.length === 3 || hex.length === 4 ? [...hex].map((digit) => digit + digit).join("") : hex
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(wide)) return undefined
    const at = (index: number) => Number.parseInt(wide.slice(index, index + 2), 16) / 255
    return { r: at(0), g: at(2), b: at(4), a: wide.length === 8 ? at(6) : 1 }
  }
  const call = /^(rgba?|color)\((.*)\)$/.exec(text)
  if (call === null) return undefined
  let body = call[2]!.trim()
  if (call[1] === "color") {
    if (!body.startsWith("srgb ")) return undefined
    body = body.slice(5)
  }
  const [channels = "", alpha] = body.split("/")
  const parts = channels.trim().split(/\s*,\s*|\s+/).filter((part) => part !== "")
  if (parts.length !== 3 && parts.length !== 4) return undefined
  const scale = call[1] === "color" ? 1 : 255
  const r = channel(parts[0]!, scale)
  const g = channel(parts[1]!, scale)
  const b = channel(parts[2]!, scale)
  const a = alpha !== undefined ? channel(alpha, 1) : parts[3] !== undefined ? channel(parts[3], 1) : 1
  if (r === undefined || g === undefined || b === undefined || a === undefined) return undefined
  return { r, g, b, a }
}

const hexOf = (value: number): string => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, "0")

/** The colour flattened onto `paper`: an opaque `#rrggbb`. */
export const compositeOver = (color: Rgba, paper: Rgba): string => {
  const a = color.a
  const mix = (top: number, under: number) => top * a + under * (1 - a)
  return `#${hexOf(mix(color.r, paper.r))}${hexOf(mix(color.g, paper.g))}${hexOf(mix(color.b, paper.b))}`
}

const luminance = ({ r, g, b }: Rgba): number => {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** WCAG contrast between two opaque colours. */
export const contrastRatio = (a: string, b: string): number => {
  const first = parseCssColor(a)
  const second = parseCssColor(b)
  if (first === undefined || second === undefined) return 1
  const [low, high] = [luminance(first), luminance(second)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** WCAG AA for ordinary text. */
export const AA_CONTRAST = 4.5

/** The scales Mermaid cycles through — pie slices, colour scales, git
 *  branches — in the sheet's own hues, before they repeat. */
export const DIAGRAM_SCALE: readonly DiagramToken[] = ["accent", "green", "amber", "brick", "muted"]

/** How many of each numbered variable Mermaid reads. */
const PIE_SLICES = 12
const COLOR_SCALES = 12
const GIT_BRANCHES = 8

/**
 * The theme for an appearance from the tokens as resolved on screen.
 * Missing tokens take the design reference for that appearance.
 */
export const diagramThemeOf = (tokens: DiagramTokens, appearance: DiagramAppearance): DiagramTheme => {
  const reference = REFERENCE[appearance]
  const paper = parseCssColor(tokens["board-paper"] ?? "") ?? parseCssColor(reference["board-paper"])!
  const paperHex = compositeOver({ ...paper, a: 1 }, paper)
  const opaque = (name: DiagramToken): string => {
    const parsed = parseCssColor(tokens[name] ?? "") ?? parseCssColor(reference[name])!
    return compositeOver(parsed, paper)
  }
  const surface = opaque("surface")
  const ink = opaque("ink")
  const deep = opaque("paper-deep")
  const wash = opaque("accent-wash")
  const muted = opaque("muted")
  /* A scale's label is ink or surface, whichever reads on that fill. */
  const labelOn = (fill: string): string => {
    const onInk = contrastRatio(ink, fill)
    const onSurface = contrastRatio(surface, fill)
    if (onInk >= AA_CONTRAST) return ink
    if (onSurface >= AA_CONTRAST) return surface
    return onInk >= onSurface ? ink : surface
  }
  const scale = DIAGRAM_SCALE.map((name) => opaque(name))
  /* Mermaid counts pie slices from 1 and the other scales from 0. */
  const cycled = (prefix: string, count: number, first: 0 | 1, label?: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (let index = 0; index < count; index += 1) {
      const fill = scale[index % scale.length]!
      out[`${prefix}${index + first}`] = fill
      if (label !== undefined) out[`${label}${index + first}`] = labelOn(fill)
    }
    return out
  }
  const font = tokens["font-sans"]?.trim() || DIAGRAM_FONT_FALLBACK
  return {
    appearance,
    darkMode: appearance === "dark",
    fontFamily: font,
    themeVariables: {
      background: "transparent",
      fontFamily: font,
      fontSize: "14px",
      /* The print voice: surfaces with ink lines and ink words. */
      primaryColor: surface,
      primaryTextColor: ink,
      primaryBorderColor: ink,
      secondaryColor: deep,
      secondaryTextColor: ink,
      secondaryBorderColor: ink,
      tertiaryColor: wash,
      tertiaryTextColor: ink,
      tertiaryBorderColor: ink,
      lineColor: ink,
      textColor: ink,
      titleColor: ink,
      mainBkg: surface,
      nodeBorder: ink,
      nodeTextColor: ink,
      clusterBkg: deep,
      clusterBorder: ink,
      edgeLabelBackground: paperHex,
      /* Sequence. */
      actorBkg: surface,
      actorBorder: ink,
      actorTextColor: ink,
      actorLineColor: muted,
      signalColor: ink,
      signalTextColor: ink,
      labelBoxBkgColor: surface,
      labelBoxBorderColor: ink,
      labelTextColor: ink,
      loopTextColor: ink,
      noteBkgColor: wash,
      noteTextColor: ink,
      noteBorderColor: ink,
      activationBkgColor: deep,
      activationBorderColor: ink,
      sequenceNumberColor: surface,
      /* Gantt and journey. */
      sectionBkgColor: deep,
      altSectionBkgColor: surface,
      sectionBkgColor2: wash,
      taskBkgColor: surface,
      taskBorderColor: ink,
      taskTextColor: ink,
      taskTextLightColor: ink,
      taskTextOutsideColor: ink,
      taskTextDarkColor: ink,
      taskTextClickableColor: ink,
      activeTaskBkgColor: wash,
      activeTaskBorderColor: ink,
      doneTaskBkgColor: deep,
      doneTaskBorderColor: muted,
      critBkgColor: opaque("brick"),
      critBorderColor: ink,
      gridColor: muted,
      todayLineColor: opaque("brick"),
      fillType0: surface,
      fillType1: deep,
      /* Class, state, ER, requirement. */
      classText: ink,
      relationColor: ink,
      relationLabelColor: ink,
      relationLabelBackground: paperHex,
      labelColor: ink,
      altBackground: deep,
      stateBkg: surface,
      stateLabelColor: ink,
      compositeBackground: deep,
      compositeTitleBackground: deep,
      compositeBorder: ink,
      transitionColor: ink,
      transitionLabelColor: ink,
      attributeBackgroundColorOdd: surface,
      attributeBackgroundColorEven: deep,
      requirementBackground: surface,
      requirementBorderColor: ink,
      requirementTextColor: ink,
      relationLineColor: ink,
      /* Pie, colour scales and git, cycling the sheet's hues. */
      pieTitleTextColor: ink,
      pieSectionTextColor: surface,
      pieLegendTextColor: ink,
      pieStrokeColor: paperHex,
      pieOuterStrokeColor: ink,
      ...cycled("pie", PIE_SLICES, 1),
      ...cycled("cScale", COLOR_SCALES, 0, "cScaleLabel"),
      ...cycled("git", GIT_BRANCHES, 0, "gitBranchLabel"),
      commitLabelColor: ink,
      commitLabelBackground: surface,
      tagLabelColor: ink,
      tagLabelBackground: deep,
      tagLabelBorder: ink,
      gitInv0: ink,
      /* Quadrant, xychart and the rest read the primaries. */
      quadrant1Fill: deep,
      quadrant2Fill: surface,
      quadrant3Fill: surface,
      quadrant4Fill: deep,
      quadrantXAxisTextFill: ink,
      quadrantYAxisTextFill: ink,
      quadrantPointFill: opaque("accent"),
      quadrantPointTextFill: ink,
      quadrantInternalBorderStrokeFill: muted,
      quadrantExternalBorderStrokeFill: ink,
      quadrantTitleFill: ink,
      archEdgeColor: ink,
      archEdgeArrowColor: ink,
      archGroupBorderColor: ink,
    },
  }
}
