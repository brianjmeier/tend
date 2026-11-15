import { describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"

const stylesheet = await Bun.file(new URL("./design-system.css", import.meta.url)).text()

const fontsFolder = new URL("../public/fonts/", import.meta.url).pathname

const APPEARANCES = [
  ["light", "@theme"],
  ["dark", ':root[data-appearance="dark"]'],
] as const

const blockOf = (selector: string): string => {
  const start = stylesheet.indexOf(`${selector} {`)
  return stylesheet.slice(start, stylesheet.indexOf("\n}", start))
}

const hexIn = (selector: string, name: string): string => {
  const hex = blockOf(selector).match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1]
  if (hex === undefined) throw new Error(`${selector} declares no --color-${name}`)
  return hex
}

const luminance = (hex: string): number => {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
  return channels.reduce((sum, channel, index) => sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!, 0)
}

const contrastRatio = (first: string, second: string): number => {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

const PALETTES = ["role-1", "role-2", "role-3", "role-4", "role-5", "role-6", "role-7", "home"]

describe("the design system sheet", () => {
  test("it reads utilities only from the app's own folder", () => {
    expect(stylesheet.match(/^@source .*$/gm)).toEqual(['@source "./";'])
  })

  test("it ships exactly the fonts it names", () => {
    const named = [...stylesheet.matchAll(/url\("\/fonts\/([^"]+)"\)/g)].map((match) => match[1]!).sort()
    expect(readdirSync(fontsFolder).sort()).toEqual(named)
  })

  test("nothing is !important, and the base layer takes the browser's chrome off every button", () => {
    expect(stylesheet).not.toContain("!important")
    const button = stylesheet.match(/\n  button \{([^}]*)\}/)?.[1] ?? ""
    expect(button).toMatch(/border-width:\s*0/)
    expect(button).toMatch(/background-color:\s*transparent/)
    expect(button).toMatch(/padding:\s*0/)
  })

  test("the width variants and the dark variant use :is(), never :where()", () => {
    const variants = stylesheet.match(/^@custom-variant .*$/gm) ?? []
    expect(variants).toHaveLength(4)
    variants.forEach((variant) => {
      expect(variant).toContain(":is(")
      expect(variant).not.toContain(":where(")
    })
  })

  test("the garden shell's colours are the sheet's own, scoped to nothing a page has to set", () => {
    expect(stylesheet.includes("data-garden-shell")).toBe(false)
    expect(["paper-deep", "line", "line-strong", "selected"].map((name) => hexIn("@theme", name))).toEqual(["#f6f5f3", "#e8e6e4", "#c9c5c1", "#ebe9e7"])
    expect(["paper", "ink", "muted", "line", "selected"].map((name) => hexIn(':root[data-appearance="dark"]', name))).toEqual(["#0f0f0e", "#f1efec", "#a8a49e", "#292827", "#242322"])
  })

  test("the working pulse rests for a person who asks for reduced motion", () => {
    expect(stylesheet.replaceAll(/\s+/g, " ")).toContain("@media (prefers-reduced-motion: reduce) { :root { --animate-working: none; } }")
  })

  test("the dark swap redefines tokens only", () => {
    const body = blockOf(':root[data-appearance="dark"]')
    const declarations = body
      .slice(body.indexOf("{") + 1)
      .split(";")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    declarations.forEach((declaration) => expect(declaration).toMatch(/^--[a-z0-9-]+:/))
  })

  test("secondary text reads on every solid surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["muted", "faint"].forEach((foreground) =>
        ["paper", "paper-deep", "surface", "card", "turn"].forEach((background) =>
          expect([appearance, foreground, background, contrastRatio(hexIn(selector, foreground), hexIn(selector, background)) >= 4.5]).toEqual([appearance, foreground, background, true]),
        ),
      ),
    )
  })

  test("a role's words read on its own wash in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      PALETTES.forEach((palette) =>
        expect([appearance, palette, contrastRatio(hexIn(selector, `${palette}-text`), hexIn(selector, `${palette}-wash`)) >= 4.5]).toEqual([appearance, palette, true]),
      ),
    )
  })
})
