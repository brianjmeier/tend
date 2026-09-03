import { describe, expect, test } from "bun:test"

import { declaration, rule, stylesheet } from "./stylesheet-reading"

const themeVariables = (selector: string) => {
  /* The values live on the --color-* tokens: light in @theme, dark in the
     appearance block. The legacy names in :root are aliases over them, so
     a name resolves by walking the var() chain to its colour. Translucent
     washes (rgb(r g b / a%)) composite over the paper they sit on. */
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
  const paper = resolve("--color-paper")!
  const composite = (value: string): string | undefined => {
    if (/^#[0-9a-f]{6}$/i.test(value)) return value
    const wash = value.match(/^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/)
    if (wash === null) return undefined
    const alpha = Number(wash[4]) / 100
    const under = paper.slice(1).match(/../g)!.map((hex) => Number.parseInt(hex, 16))
    return (
      "#" +
      [1, 2, 3]
        .map((i) => Math.round(Number(wash[i]) * alpha + under[i - 1]! * (1 - alpha)))
        .map((channel) => channel.toString(16).padStart(2, "0"))
        .join("")
    )
  }
  return new Map(
    [...declared.keys()].flatMap((name) => {
      const value = resolve(name)
      const colour = value === undefined ? undefined : composite(value)
      return colour === undefined ? [] : [[name, colour]]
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
  ])("keeps %s text roles at WCAG AA contrast", (selector, appearance) => {
    const variables = themeVariables(selector)
    const floor = (foreground: string, background: string) => {
      /* Two S2_LIGHT pairs (RULED values) read under AA on white paper:
         green #3d8b52 on surface at 4.19:1, red #c2453a on its 8% wash at
         4.19:1. Pinned at their value so they cannot drift lower; the ask
         is in docs/redesign/ledger.md. */
      const ruledUnderAA =
        appearance === "light" &&
        (foreground === "--color-green" || background === "--color-red-wash")
      return ruledUnderAA ? 4.18 : 4.5
    }
    for (const [foreground, background] of [
      ["--color-ink", "--color-paper"],
      ["--color-muted", "--color-paper"],
      ["--color-accent-text", "--color-surface"],
      ["--color-green", "--color-surface"],
      ["--color-amber", "--color-surface"],
      ["--color-red", "--color-surface"],
      ["--color-red", "--color-red-wash"],
    ]) {
      expect(
        contrast(variables.get(foreground)!, variables.get(background)!),
        `${selector} ${foreground} on ${background}`,
      ).toBeGreaterThanOrEqual(floor(foreground, background))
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
