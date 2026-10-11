
import { BOARD_COLORS, type BoardColor } from "../../boards/src/board-geometry"
import { BOARD_WASH_OPACITY, BOARD_ACCENT_WASH, BOARD_PALETTE } from "../../boards/src/board-palette"
import { S2_DARK, S2_LIGHT } from "./tokens"

export type DiagramAppearance = "light" | "dark"

export const DIAGRAM_TOKENS = [
  "board-paper",
  "surface",
  "paper-deep",
  "board-accent-wash",
  "board-ink",
  "board-accent",
  "board-green",
  "board-amber",
  "board-brick",
  "board-muted",
] as const
export type DiagramToken = (typeof DIAGRAM_TOKENS)[number]

export type DiagramTokens = Partial<Record<DiagramToken, string>> & { readonly "font-sans"?: string }

export type DiagramTheme = {
  readonly appearance: DiagramAppearance
  readonly darkMode: boolean
  readonly fontFamily: string
  readonly themeVariables: Readonly<Record<string, string>>
  readonly boardClasses: Readonly<Record<BoardColor, { readonly stroke: string; readonly fill: string }>>
}

const REFERENCE: Record<DiagramAppearance, Record<DiagramToken, string>> = {
  light: {
    "board-paper": S2_LIGHT.surface,
    surface: S2_LIGHT.surface,
    "paper-deep": S2_LIGHT.paper_deep,
    "board-accent-wash": BOARD_ACCENT_WASH.light,
    "board-ink": BOARD_PALETTE.light.ink,
    "board-accent": BOARD_PALETTE.light.accent,
    "board-green": BOARD_PALETTE.light.green,
    "board-amber": BOARD_PALETTE.light.amber,
    "board-brick": BOARD_PALETTE.light.brick,
    "board-muted": BOARD_PALETTE.light.muted,
  },
  dark: {
    "board-paper": S2_DARK.surface,
    surface: S2_DARK.surface,
    "paper-deep": S2_DARK.paper_deep,
    "board-accent-wash": BOARD_ACCENT_WASH.dark,
    "board-ink": BOARD_PALETTE.dark.ink,
    "board-accent": BOARD_PALETTE.dark.accent,
    "board-green": BOARD_PALETTE.dark.green,
    "board-amber": BOARD_PALETTE.dark.amber,
    "board-brick": BOARD_PALETTE.dark.brick,
    "board-muted": BOARD_PALETTE.dark.muted,
  },
}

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

export const compositeOver = (color: Rgba, paper: Rgba): string => {
  const a = color.a
  const mix = (top: number, under: number) => top * a + under * (1 - a)
  return `#${hexOf(mix(color.r, paper.r))}${hexOf(mix(color.g, paper.g))}${hexOf(mix(color.b, paper.b))}`
}

const luminance = ({ r, g, b }: Rgba): number => {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export const contrastRatio = (a: string, b: string): number => {
  const first = parseCssColor(a)
  const second = parseCssColor(b)
  if (first === undefined || second === undefined) return 1
  const [low, high] = [luminance(first), luminance(second)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

export const AA_CONTRAST = 4.5

export const DIAGRAM_SCALE: readonly DiagramToken[] = ["board-accent", "board-green", "board-amber", "board-brick", "board-muted"]

const PIE_SLICES = 12
const COLOR_SCALES = 12
const GIT_BRANCHES = 8

export const diagramThemeOf = (tokens: DiagramTokens, appearance: DiagramAppearance): DiagramTheme => {
  const reference = REFERENCE[appearance]
  const paper = parseCssColor(tokens["board-paper"] ?? "") ?? parseCssColor(reference["board-paper"])!
  const paperHex = compositeOver({ ...paper, a: 1 }, paper)
  const opaque = (name: DiagramToken): string => {
    const parsed = parseCssColor(tokens[name] ?? "") ?? parseCssColor(reference[name])!
    return compositeOver(parsed, paper)
  }
  const surface = opaque("surface")
  const ink = opaque("board-ink")
  const deep = opaque("paper-deep")
  const wash = opaque("board-accent-wash")
  const muted = opaque("board-muted")
  const labelOn = (fill: string): string => {
    const onInk = contrastRatio(ink, fill)
    const onSurface = contrastRatio(surface, fill)
    if (onInk >= AA_CONTRAST) return ink
    if (onSurface >= AA_CONTRAST) return surface
    return onInk >= onSurface ? ink : surface
  }
  const scale = DIAGRAM_SCALE.map((name) => opaque(name))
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
    boardClasses: Object.fromEntries(BOARD_COLORS.map(color => {
      const stroke = opaque(`board-${color}`)
      const fill = compositeOver({ ...parseCssColor(stroke)!, a: BOARD_WASH_OPACITY }, paper)
      return [color, { stroke, fill }]
    })) as Record<BoardColor, { stroke: string; fill: string }>,
    themeVariables: {
      background: "transparent",
      fontFamily: font,
      fontSize: "14px",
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
      critBkgColor: opaque("board-brick"),
      critBorderColor: ink,
      gridColor: muted,
      todayLineColor: opaque("board-brick"),
      fillType0: surface,
      fillType1: deep,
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
      quadrant1Fill: deep,
      quadrant2Fill: surface,
      quadrant3Fill: surface,
      quadrant4Fill: deep,
      quadrantXAxisTextFill: ink,
      quadrantYAxisTextFill: ink,
      quadrantPointFill: opaque("board-accent"),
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
