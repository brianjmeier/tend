/**
 * The ratchet (h9, slice 6): ONE stylesheet, and nothing in it a screen
 * composes. `styles.css` (3685 lines of component classes) and
 * `chat/chat.css` (1152) are gone; every screen is utilities on the tokens
 * (h1 kit-first). This test keeps them gone: no other .css under ui/src, and
 * design-system.css holds only the layers, Tailwind's two imports, the
 * faces, the tokens, the voices, the width variants, the dark swap and the
 * document's base resets — never a `.class { … }` of its own.
 */

import { describe, expect, test } from "bun:test"
import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"

import { rulesOf, selectorsOf, specificityOf } from "../../../apps/daemon/src/contexts/css-specificity"
import { stylesheet } from "./stylesheet-reading"

const root = new URL("./", import.meta.url).pathname

const cssFilesUnder = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : cssFilesUnder(path)
    return name.endsWith(".css") ? [path.slice(root.length)] : []
  })

/** The top-level statements of the sheet: at-rules by name, rules by selector. */
const topLevel = (css: string): readonly string[] => {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const statements: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < text.length; at += 1) {
    const character = text[at]
    if (character === '"') {
      at = text.indexOf('"', at + 1)
      continue
    }
    if (character === "{") {
      if (depth === 0) statements.push(text.slice(start, at).trim())
      depth += 1
    } else if (character === "}") {
      depth -= 1
      if (depth === 0) start = at + 1
    } else if (character === ";" && depth === 0) {
      statements.push(text.slice(start, at).trim())
      start = at + 1
    }
  }
  return statements.filter((statement) => statement.length > 0)
}

describe("the one stylesheet (slice 6 ratchet)", () => {
  test("kit owns the sole design-system stylesheet", () => {
    expect(cssFilesUnder(root)).toEqual(["design-system.css"])
  })

  test("design-system.css holds only layers, Tailwind's imports, faces, tokens, voices, variants, the dark swap and the base resets", () => {
    const allowed = [
      /^@layer theme, base, utilities$/,
      /^@import "tailwindcss\/(theme|utilities)\.css" layer\((theme|utilities)\)$/,
      /^@source "\.(?:[^"\n]+)"$/,
      /^@font-face$/,
      /^@theme$/,
      /^@utility [a-z0-9-]+$/,
      /^@custom-variant (phone|tablet|touch|dark) \(&:is\(/,
      /^:root\[data-appearance="dark"\]$/,
      /^@layer base$/,
    ]
    const statements = topLevel(stylesheet)
    expect(statements.length).toBeGreaterThan(20)
    const strays = statements.filter((statement) => !allowed.some((pattern) => pattern.test(statement)))
    expect(strays).toEqual([])
    /* Exactly the two Tailwind imports, once each. */
    expect(statements.filter((statement) => statement.startsWith("@import")).sort()).toEqual([
      '@import "tailwindcss/theme.css" layer(theme)',
      '@import "tailwindcss/utilities.css" layer(utilities)',
    ])
  })

  test("the base layer resets the document, never a class; nothing anywhere is !important", () => {
    const base = rulesOf(stylesheet).filter((rule) => rule.layer === "base")
    expect(base.length).toBeGreaterThan(3)
    for (const { selector } of base) {
      expect(selector, `${selector} is a class rule — a component's, not the document's`).not.toMatch(/\.[a-zA-Z]/)
    }
    expect(stylesheet).not.toContain("!important")
  })

  test("the width variants and the dark variant weigh (0,3,0) through :is(), never :where() (ledger 241)", () => {
    const variants = stylesheet.match(/^@custom-variant .*$/gm) ?? []
    expect(variants).toHaveLength(4)
    /* `dark:` reads the appearance mark the token swap reads (PR design
       ruling 27), never the OS's prefers-color-scheme. */
    expect(variants).toContain('@custom-variant dark (&:is(:root[data-appearance="dark"] *));')
    for (const variant of variants) {
      expect(variant).toContain(":is(")
      expect(variant).not.toContain(":where(")
      const selector = `.x${variant.slice(variant.indexOf("(&") + 2, variant.lastIndexOf(")"))}`
      expect(specificityOf(selector)).toEqual([0, 3, 0])
    }
  })

  test("the dark swap redefines tokens only", () => {
    const dark = selectorsOf(stylesheet).filter((selector) => selector.includes('data-appearance="dark"'))
    expect(dark.length).toBeGreaterThanOrEqual(1)
    const block = stylesheet.slice(stylesheet.indexOf(':root[data-appearance="dark"] {'))
    const body = block.slice(block.indexOf("{") + 1, block.indexOf("\n}"))
    const declarations = body
      .replaceAll(/\/\*[\s\S]*?\*\//g, "")
      .split(";")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    for (const declaration of declarations) expect(declaration, declaration).toMatch(/^--[a-z0-9-]+:/)
  })
})


const luminance = (hex: string): number => {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
  return channels.reduce((sum, channel, index) => sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!, 0)
}
const contrastRatio = (first: string, second: string): number => {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

test("secondary text remains readable on every solid application surface in both appearances", () => {
  for (const selector of ["@theme", ':root[data-appearance="dark"]']) {
    const start = stylesheet.indexOf(selector + " {")
    const block = stylesheet.slice(start, stylesheet.indexOf("}", start))
    const color = (name: string): number => {
      const hex = block.match(new RegExp(`--color-${name}: (#[0-9a-f]{6})`))?.[1]
      if (hex === undefined) throw new Error(`Missing ${selector} ${name}`)
      return luminance(hex)
    }
    for (const foreground of ["muted", "faint"]) {
      for (const background of ["paper", "paper-deep", "surface", "card", "turn"]) {
        const [low, high] = [color(foreground), color(background)].sort((a, b) => a - b)
        expect((high! + 0.05) / (low! + 0.05), `${selector}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  }
})

/* BD-58: an arrow's head and dash are drawn in the shape's colour, and a
   hollow head is filled with the paper. Every board colour must read as a
   graphic on the sheet's paper in both appearances (WCAG 1.4.11, 3:1), or a
   head drawn in it would vanish — and the paper the canvas fills a hollow
   head with is the surface the boxes stand on. */
test("every board colour reads on the board's paper in both appearances, and the paper is the surface", () => {
  const blockOf = (selector: string): string => {
    const start = stylesheet.indexOf(`${selector} {`)
    return stylesheet.slice(start, stylesheet.indexOf("\n}", start))
  }
  const BOARD_COLOURS = ["ink", "accent", "green", "amber", "brick", "muted"] as const
  for (const [appearance, selector] of [["light", "@theme"], ["dark", ':root[data-appearance="dark"]']] as const) {
    const block = blockOf(selector)
    const hex = (name: string): string => {
      const value = block.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1]
      if (value === undefined) throw new Error(`Missing ${selector} ${name}`)
      return value
    }
    const paper = hex("surface")
    for (const colour of BOARD_COLOURS) {
      expect(contrastRatio(hex(colour), paper), `${appearance}: ${colour} on the paper`).toBeGreaterThanOrEqual(3)
    }
  }
  /* The one paper token the board names is the surface. */
  expect(stylesheet).toContain("--color-board-paper: var(--color-surface);")
})
