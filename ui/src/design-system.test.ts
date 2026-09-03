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

import { rulesOf, selectorsOf, specificityOf } from "../../src/css-specificity"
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
  test("no .css under ui/src besides design-system.css", () => {
    expect(cssFilesUnder(root)).toEqual(["design-system.css"])
  })

  test("design-system.css holds only layers, Tailwind's imports, faces, tokens, voices, variants, the dark swap and the base resets", () => {
    const allowed = [
      /^@layer theme, base, utilities$/,
      /^@import "tailwindcss\/(theme|utilities)\.css" layer\((theme|utilities)\)$/,
      /^@font-face$/,
      /^@theme$/,
      /^@utility [a-z0-9-]+$/,
      /^@custom-variant (phone|tablet|touch) \(&:is\(/,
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

  test("the width variants weigh (0,3,0) through :is(), never :where() (ledger 241)", () => {
    const variants = stylesheet.match(/^@custom-variant .*$/gm) ?? []
    expect(variants).toHaveLength(3)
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
