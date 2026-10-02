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

import { rulesOf, selectorsOf, specificityOf } from "../../../apps/daemon/src/stations/css-specificity"
import { AA_CONTRAST, contrastRatio as themeContrastRatio, DIAGRAM_TOKENS, diagramThemeOf, type DiagramTokens } from "./board-diagram-theme"
import { BOARD_COLORS } from "../../boards/src/board-geometry"
import { BOARD_ACCENT_WASH, BOARD_PALETTE, BOARD_SELECTION, BOARD_WASH_OPACITY } from "../../boards/src/board-palette"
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
const boardBlockOf = (selector: string): string => {
  const start = stylesheet.indexOf(`${selector} {`)
  return stylesheet.slice(start, stylesheet.indexOf("\n}", start))
}
const BOARD_APPEARANCES = [["light", "@theme"], ["dark", ':root[data-appearance="dark"]']] as const
/* A token as the selector's element resolves it: its own declaration or the
   theme's, following an alias to another token. */
const valueIn = (selector: string, name: string): string | undefined => {
  const declared = (block: string) => boardBlockOf(block).match(new RegExp(`--color-${name}: ([^;\\n]+);`))?.[1]
  const value = declared(selector) ?? declared("@theme")
  const alias = value?.match(/^var\(--color-([a-z-]+)\)$/)?.[1]
  return alias === undefined ? value : valueIn(selector, alias)
}
const hexIn = (selector: string, name: string): string => {
  const value = valueIn(selector, name)
  if (value === undefined || !/^#[0-9a-f]{6}$/.test(value)) throw new Error(`Missing ${selector} ${name}`)
  return value
}

test("every board colour reads on the board's paper in both appearances, and the paper is the surface", () => {
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    const paper = hexIn(selector, "surface")
    for (const colour of [...BOARD_COLORS, "selection", "presence"]) {
      expect(contrastRatio(hexIn(selector, `board-${colour}`), paper), `${appearance}: ${colour} on the paper`).toBeGreaterThanOrEqual(3)
    }
  }
  /* The one paper token the board names is the surface. */
  expect(stylesheet).toContain("--color-board-paper: var(--color-surface);")
  /* The agent's presence label is text in the presence colour on the surface. */
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    expect(contrastRatio(hexIn(selector, "board-presence"), hexIn(selector, "surface")), `${appearance}: the presence label`).toBeGreaterThanOrEqual(4.5)
  }
})

const washOver = (colour: string, paper: string): string =>
  `#${[1, 3, 5].map((offset) => {
    const [over, under] = [colour, paper].map((hex) => Number.parseInt(hex.slice(offset, offset + 2), 16))
    return Math.round(over! * BOARD_WASH_OPACITY + under! * (1 - BOARD_WASH_OPACITY)).toString(16).padStart(2, "0")
  }).join("")}`

test("a washed box's words read on its own wash, and its ink outline on every wash, in both appearances", () => {
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    const paper = hexIn(selector, "surface")
    for (const colour of BOARD_COLORS) {
      const wash = washOver(hexIn(selector, `board-${colour}`), paper)
      expect(contrastRatio(hexIn(selector, `board-${colour}`), wash), `${appearance}: ${colour} on its wash`).toBeGreaterThanOrEqual(3.5)
      expect(contrastRatio(hexIn(selector, "board-ink"), wash), `${appearance}: ink on the ${colour} wash`).toBeGreaterThanOrEqual(4.5)
    }
  }
})

/* BD-40: a board colour carries a meaning, so no two may be mistaken for
   each other, and the selection and the agent's presence are told from
   every one of them and from each other. Distance is
   CIE76 ΔE*ab in CIELAB (D65). */
const labOf = (hex: string): readonly [number, number, number] => {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const deltaE = (first: string, second: string): number => {
  const [l1, a1, b1] = labOf(first)
  const [l2, a2, b2] = labOf(second)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}
const BOARD_DISTANCE = 20

test("every pair of board colours, the selection and the agent's presence included, stays apart in both appearances", () => {
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    const names = [...BOARD_COLORS, "selection", "presence"]
    for (const [index, first] of names.entries()) {
      for (const second of names.slice(index + 1)) {
        const distance = deltaE(hexIn(selector, `board-${first}`), hexIn(selector, `board-${second}`))
        expect(distance, `${appearance}: ${first} against ${second}`).toBeGreaterThanOrEqual(BOARD_DISTANCE)
      }
    }
  }
})

test("the stylesheet's board colours are the board palette the agent's image draws", () => {
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    for (const colour of BOARD_COLORS) {
      expect(hexIn(selector, `board-${colour}`), `${appearance} ${colour}`).toBe(BOARD_PALETTE[appearance][colour])
    }
    expect(valueIn(selector, "board-accent-wash"), `${appearance} accent wash`).toBe(BOARD_ACCENT_WASH[appearance])
  }
  expect(hexIn("@theme", "board-selection")).toBe(BOARD_SELECTION)
})

/* BD-53: a Mermaid diagram wears the sheet's tokens. Ink must read on every
   fill it is painted over, and each scale's label on its slice, in both
   appearances — from the stylesheet's own values, and from the reference
   the theme falls back to when a screen cannot read them. This covers the
   variables Mermaid honours; a sankey paints from d3's own scale and reads
   none of them (see `board-diagram-theme.ts`), so nothing here speaks for
   its colours. */
test("the diagram theme keeps AA contrast on every fill and every scale in both appearances", () => {
  const tokensOf = (selector: string): DiagramTokens => {
    const tokens: Record<string, string> = {}
    for (const name of DIAGRAM_TOKENS) {
      const value = valueIn(selector, name)
      if (value !== undefined && !value.includes("var(")) tokens[name] = value
    }
    return tokens
  }
  for (const [appearance, selector] of BOARD_APPEARANCES) {
    const fromSheet = diagramThemeOf(tokensOf(selector), appearance)
    const fromReference = diagramThemeOf({}, appearance)
    /* The reference the theme falls back to is the stylesheet's, so a token
       edit that leaves the fallback behind fails here. */
    expect(fromReference.themeVariables.cScale3, `${appearance} brick`).toBe(fromSheet.themeVariables.cScale3)
    for (const theme of [fromSheet, fromReference]) {
      const { themeVariables: v } = theme
      const ink = v.primaryTextColor!
      for (const fill of ["primaryColor", "secondaryColor", "tertiaryColor", "mainBkg", "clusterBkg", "noteBkgColor", "activationBkgColor", "edgeLabelBackground", "actorBkg"]) {
        expect(themeContrastRatio(ink, v[fill]!), `${appearance}: ink on ${fill}`).toBeGreaterThanOrEqual(AA_CONTRAST)
      }
      for (let index = 0; index < 12; index += 1) {
        expect(themeContrastRatio(v[`cScaleLabel${index}`]!, v[`cScale${index}`]!), `${appearance}: label on cScale${index}`).toBeGreaterThanOrEqual(AA_CONTRAST)
      }
      for (let index = 0; index < 8; index += 1) {
        expect(themeContrastRatio(v[`gitBranchLabel${index}`]!, v[`git${index}`]!), `${appearance}: label on git${index}`).toBeGreaterThanOrEqual(AA_CONTRAST)
      }
      expect(v.background).toBe("transparent")
    }
  }
})
