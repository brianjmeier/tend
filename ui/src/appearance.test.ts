import { describe, expect, test } from "bun:test"

import { declaration, rule, stylesheet } from "./stylesheet-reading"

const themeVariables = (selector: string) => {
  /* The values live on the --color-* tokens: light in @theme, dark in the
     appearance block. The semantic names in :root are aliases over them, so
     a name resolves by walking the var() chain to its hex. */
  const tables = [rule(":root"), rule("@theme")]
  if (selector !== ":root") tables.push(rule(selector))
  const declared = new Map(
    tables
      .flatMap((text) => [...text.matchAll(/(--[\w-]+):\s*([^;]+)/g)])
      .map((match) => [match[1], match[2].trim()]),
  )
  const resolve = (name: string): string | undefined => {
    const seen = new Set<string>()
    let current: string | undefined = name
    while (current !== undefined && !seen.has(current)) {
      seen.add(current)
      const value = declared.get(current)
      const ref = value?.match(/^var\((--[\w-]+)\)$/)?.[1]
      if (ref === undefined) return value
      current = ref
    }
    return undefined
  }
  return new Map(
    [...declared.keys()].flatMap((name) => {
      const value = resolve(name)
      return value !== undefined && /^#[0-9a-f]{6}$/i.test(value)
        ? [[name, value]]
        : []
    }),
  )
}

const luminance = (hex: string) => {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((value) => Number.parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    )
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

const contrast = (foreground: string, background: string) => {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
    (left, right) => right - left,
  )
  return (lighter + 0.05) / (darker + 0.05)
}

/** A stacking order, whether the rule spells it or names a token for it. */
const zIndex = (selector: string) => {
  const raw = declaration(selector, "z-index")
  const token = raw.match(/^var\((--[\w-]+)\)$/)?.[1]
  return Number(token === undefined ? raw : declaration(":root", token))
}

describe("appearance tokens", () => {
  test.each([
    [":root", "light"],
    [':root[data-appearance="dark"]', "dark"],
  ])("keeps %s semantic text at WCAG AA contrast", (selector) => {
    const variables = themeVariables(selector)
    for (const [foreground, background] of [
      ["--ink", "--paper"],
      ["--muted", "--paper"],
      ["--error-text", "--error-bg"],
      ["--positive-text", "--surface"],
      ["--warning-text", "--surface"],
      ["--critical-text", "--surface"],
      ["--presentation-text", "--surface"],
    ]) {
      expect(
        contrast(variables.get(foreground)!, variables.get(background)!),
        `${selector} ${foreground} on ${background}`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  test("themes the app, native form controls, terminal states, and floating chrome", () => {
    expect(stylesheet).toContain("color-scheme: dark")
    expect(stylesheet).toContain("select:focus-visible")
    expect(stylesheet).toContain("background: var(--app-bar-bg)")
    expect(stylesheet).toContain("background: var(--terminal-state-bg)")
    expect(stylesheet).toContain("background: var(--dialog-overlay)")
  })

  test("uses paper ink for the current session in floating window chrome", () => {
    expect(rule(".session-window__session")).toMatch(
      /\bcolor:\s*var\(--ink\)\s*;/,
    )
  })

  test("keeps the modal settings layer above agent-controlled surfaces", () => {
    expect(zIndex(".dialog-layer")).toBeGreaterThan(zIndex(".artifact-panel"))
    expect(zIndex(".dialog-layer")).toBeGreaterThan(
      zIndex(".session-window-layer"),
    )
    expect(rule(".dialog-layer")).toMatch(/\binset:\s*0\s*;/)
  })
})
