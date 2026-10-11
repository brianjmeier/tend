
import { describe, expect, test } from "bun:test"

import {
  AA_CONTRAST,
  compositeOver,
  contrastRatio,
  DIAGRAM_FONT_FALLBACK,
  DIAGRAM_SCALE,
  diagramThemeOf,
  parseCssColor,
} from "./board-diagram-theme"
import { BOARD_PALETTE, BOARD_WASH_OPACITY } from "../../boards/src/board-palette"
import { S2_DARK, S2_LIGHT } from "./tokens"

describe("reading a colour as a browser writes it back", () => {
  test("hex, rgb with commas or spaces, color(srgb), transparent; anything else is undefined", () => {
    expect(parseCssColor("#1a1a1c")).toEqual({ r: 26 / 255, g: 26 / 255, b: 28 / 255, a: 1 })
    expect(parseCssColor("#fff")).toEqual({ r: 1, g: 1, b: 1, a: 1 })
    expect(parseCssColor("#00000080")!.a).toBeCloseTo(128 / 255)
    expect(parseCssColor("rgb(26, 26, 28)")).toEqual({ r: 26 / 255, g: 26 / 255, b: 28 / 255, a: 1 })
    expect(parseCssColor("rgba(26, 26, 28, 0.5)")!.a).toBe(0.5)
    expect(parseCssColor("rgb(26 26 28 / 8%)")!.a).toBeCloseTo(0.08)
    expect(parseCssColor("color(srgb 0.5 0.25 1 / 0.2)")).toEqual({ r: 0.5, g: 0.25, b: 1, a: 0.2 })
    expect(parseCssColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(parseCssColor("")).toBeUndefined()
    expect(parseCssColor("var(--color-ink)")).toBeUndefined()
    expect(parseCssColor("color-mix(in srgb, #fff 18%, transparent)")).toBeUndefined()
  })

  test("compositing flattens alpha onto the paper and answers opaque hex", () => {
    const white = parseCssColor("#ffffff")!
    expect(compositeOver(parseCssColor("rgb(0 0 0 / 50%)")!, white)).toBe("#808080")
    expect(compositeOver(parseCssColor("#5b63c9")!, white)).toBe("#5b63c9")
    expect(compositeOver(parseCssColor("transparent")!, parseCssColor("#29292d")!)).toBe("#29292d")
  })

  test("contrast is WCAG's", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBe(21)
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1)
    expect(contrastRatio("#1a1a1c", "#ffffff")).toBeGreaterThan(16)
  })
})

describe("the diagram theme", () => {
  test("light and dark are the reference tokens, composited over the board's paper, with the background transparent", () => {
    const light = diagramThemeOf({}, "light")
    expect(light.darkMode).toBe(false)
    expect(light.fontFamily).toBe(DIAGRAM_FONT_FALLBACK)
    expect(light.themeVariables.background).toBe("transparent")
    expect(light.themeVariables.primaryColor).toBe(S2_LIGHT.surface)
    expect(light.themeVariables.primaryTextColor).toBe(S2_LIGHT.ink)
    expect(light.themeVariables.lineColor).toBe(S2_LIGHT.ink)
    expect(light.themeVariables.primaryBorderColor).toBe(S2_LIGHT.ink)
    expect(light.themeVariables.secondaryColor).toBe(S2_LIGHT.paper_deep)
    expect(light.themeVariables.tertiaryColor).toMatch(/^#[0-9a-f]{6}$/)
    expect(light.themeVariables.tertiaryColor).not.toBe(S2_LIGHT.surface)
    expect(contrastRatio(light.themeVariables.tertiaryColor!, S2_LIGHT.surface)).toBeLessThan(1.3)
    const dark = diagramThemeOf({}, "dark")
    expect(dark.darkMode).toBe(true)
    expect(dark.themeVariables.primaryColor).toBe(S2_DARK.surface)
    expect(dark.themeVariables.textColor).toBe(S2_DARK.ink)
    expect(dark.themeVariables.secondaryColor).toBe(S2_DARK.paper_deep)
    for (const [name, value] of Object.entries({ ...light.themeVariables, ...dark.themeVariables })) {
      if (name === "background" || name === "fontFamily" || name === "fontSize") continue
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  test("the tokens the screen resolved win over the reference, alpha and all", () => {
    const theme = diagramThemeOf(
      { "board-ink": "rgb(10, 20, 30)", surface: "#101010", "board-paper": "#000000", "board-accent-wash": "rgb(255 255 255 / 50%)", "font-sans": "Test Sans" },
      "light",
    )
    expect(theme.themeVariables.primaryTextColor).toBe("#0a141e")
    expect(theme.themeVariables.primaryColor).toBe("#101010")
    expect(theme.themeVariables.tertiaryColor).toBe("#808080")
    expect(theme.fontFamily).toBe("Test Sans")
    expect(theme.themeVariables.fontFamily).toBe("Test Sans")
  })

  test("pie, cScale and git cycle accent, green, amber, brick and muted, each with a label that reads on it", () => {
    for (const appearance of ["light", "dark"] as const) {
      const { themeVariables } = diagramThemeOf({}, appearance)
      const palette = BOARD_PALETTE[appearance]
      expect(DIAGRAM_SCALE).toEqual(["board-accent", "board-green", "board-amber", "board-brick", "board-muted"])
      expect([0, 1, 2, 3, 4].map((index) => themeVariables[`cScale${index}`])).toEqual([
        palette.accent,
        palette.green,
        palette.amber,
        palette.brick,
        palette.muted,
      ])
      for (let index = 0; index < 12; index += 1) {
        expect(themeVariables[`pie${index + 1}`], `pie${index + 1}`).toBe(themeVariables[`cScale${index % 5}`]!)
        expect(themeVariables[`cScale${index}`]).toBe(themeVariables[`cScale${index % 5}`]!)
        const label = themeVariables[`cScaleLabel${index}`]!
        expect([themeVariables.primaryTextColor, themeVariables.primaryColor]).toContain(label)
        expect(contrastRatio(label, themeVariables[`cScale${index}`]!), `${appearance} cScaleLabel${index}`).toBeGreaterThanOrEqual(AA_CONTRAST)
      }
      for (let index = 0; index < 8; index += 1) {
        expect(themeVariables[`git${index}`]).toBe(themeVariables[`cScale${index % 5}`]!)
        expect(contrastRatio(themeVariables[`gitBranchLabel${index}`]!, themeVariables[`git${index}`]!)).toBeGreaterThanOrEqual(AA_CONTRAST)
      }
      expect(new Set([0, 1, 2, 3, 4].map((index) => themeVariables[`cScale${index}`])).size).toBe(5)
    }
  })
})

test("diagram palette classes use each resolved board colour and its 12 percent wash over paper", () => {
  const light = diagramThemeOf({}, "light")
  const dark = diagramThemeOf({}, "dark")
  for (const [theme, appearance] of [[light, "light"], [dark, "dark"]] as const) {
    const accent = theme.boardClasses.accent
    expect(accent.stroke).toBe(BOARD_PALETTE[appearance].accent)
    expect(accent.fill).toBe(compositeOver({ ...parseCssColor(BOARD_PALETTE[appearance].accent)!, a: BOARD_WASH_OPACITY }, parseCssColor(theme.themeVariables.mainBkg!)!))
  }
  const custom = diagramThemeOf({ "board-accent": "#000000", "board-paper": "#ffffff" }, "light")
  expect(custom.boardClasses.accent).toEqual({ stroke: "#000000", fill: "#e0e0e0" })
  expect(Object.keys(light.boardClasses)).toEqual(["ink", "accent", "green", "amber", "brick", "muted"])
})
