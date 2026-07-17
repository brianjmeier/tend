import { describe, expect, test } from "bun:test"

const stylesheet = await Bun.file(new URL("./styles.css", import.meta.url)).text()

const themeVariables = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const block = stylesheet.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))?.[1]
  if (block === undefined) throw new Error(`Missing ${selector} theme block`)
  return new Map(
    [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [
      match[1],
      match[2],
    ]),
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

const zIndex = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const block = stylesheet.match(
    new RegExp(`^\\s*${escaped}\\s*\\{([^}]+)\\}`, "m"),
  )?.[1]
  const raw = block?.match(/z-index:\s*([^;]+)/)?.[1]?.trim()
  if (raw === undefined) throw new Error(`Missing ${selector} z-index`)
  const token = raw.match(/^var\((--[\w-]+)\)$/)?.[1]
  if (token === undefined) return Number(raw)
  const rootBlock = stylesheet.match(/:root\s*\{([^}]+)\}/)?.[1]
  const value = rootBlock?.match(new RegExp(`${token}:\\s*(\\d+)`))?.[1]
  if (value === undefined) throw new Error(`Missing ${token} z-index token`)
  return Number(value)
}

const declarations = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const block = stylesheet.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))?.[1]
  if (block === undefined) throw new Error(`Missing ${selector} declarations`)
  return block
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
    expect(declarations(".session-window__session")).toMatch(
      /\bcolor:\s*var\(--ink\)\s*;/,
    )
  })

  test("keeps the modal settings layer above agent-controlled surfaces", () => {
    expect(zIndex(".dialog-layer")).toBeGreaterThan(zIndex(".artifact-panel"))
    expect(zIndex(".dialog-layer")).toBeGreaterThan(
      zIndex(".session-window-layer"),
    )
    expect(declarations(".dialog-layer")).toMatch(/\binset:\s*0\s*;/)
  })
})
