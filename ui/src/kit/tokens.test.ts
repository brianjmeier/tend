/**
 * The token gate: design-system.css says exactly what lib.py says, in both
 * appearances. A value that drifts — a rounded alpha, a re-tinted accent, a
 * dark swap left behind — fails here, by string, before any pixel is looked
 * at.
 */

import { describe, expect, test } from "bun:test"

import {
  S2_DARK,
  S2_FONTS,
  S2_LIGHT,
  S2_RADII,
  S2_TYPE,
  tokenNameOf,
  type S2ColourName,
} from "./tokens"

const sheet = await Bun.file(
  new URL("../design-system.css", import.meta.url),
).text()
const libPy = await Bun.file(
  new URL("../../../docs/redesign/design/lib.py", import.meta.url),
).text()

/** One palette dict out of lib.py: `NAME = dict(key="value", …)`. */
const libPalette = (name: string): Record<string, string> => {
  const body = libPy.match(new RegExp(`^${name} = dict\\(([\\s\\S]*?)^\\)`, "m"))?.[1]
  if (body === undefined) throw new Error(`lib.py has no ${name}`)
  return Object.fromEntries(
    [...body.matchAll(/(\w+)="([^"]*)"/g)].map((match) => [match[1], match[2]]),
  )
}

const darkStart = sheet.indexOf(':root[data-appearance="dark"]')
const light = sheet.slice(0, darkStart)
const dark = sheet.slice(darkStart, sheet.indexOf("}", darkStart))

/** The first declared value of a custom property in a slice of the sheet. */
const declared = (text: string, name: string): string => {
  const value = text.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]
  if (value === undefined) throw new Error(`${name} is not declared`)
  return value.trim()
}

const quoted = (value: string) => value.replaceAll("'", '"')

describe("the colour and elevation roles", () => {
  const names = Object.keys(S2_LIGHT) as readonly S2ColourName[]

  test("tokens.ts is lib.py, key for key", () => {
    expect(libPalette("S2_LIGHT")).toEqual({ ...S2_LIGHT })
    expect(libPalette("S2_DARK")).toEqual({ ...S2_DARK })
  })

  test("every lib.py name has a token, and the light value is lib.py's", () => {
    for (const name of names) {
      expect(declared(light, tokenNameOf[name])).toBe(S2_LIGHT[name])
    }
  })

  test("the dark block swaps every one of them to S2_DARK", () => {
    expect(darkStart).toBeGreaterThan(0)
    for (const name of names) {
      expect(declared(dark, tokenNameOf[name])).toBe(S2_DARK[name])
    }
  })

  test("light and dark declare the same set — nothing is left to inherit", () => {
    const lightNames = [...light.matchAll(/--(?:color|shadow)-[a-z-]+(?=\s*:)/g)]
      .map((match) => match[0])
    const darkNames = [...dark.matchAll(/--(?:color|shadow)-[a-z-]+(?=\s*:)/g)]
      .map((match) => match[0])
    for (const name of Object.values(tokenNameOf)) {
      expect(lightNames).toContain(name)
      expect(darkNames).toContain(name)
    }
  })
})

describe("the faces", () => {
  test("sans is Geist over the system stack; mono and hand are lib.py's", () => {
    for (const [name, stack] of Object.entries(S2_FONTS)) {
      expect(quoted(declared(light, name))).toBe(quoted(stack))
    }
  })
})

describe("radii and type", () => {
  test("each radius role is the page-2 value", () => {
    for (const [role, px] of Object.entries(S2_RADII)) {
      expect(declared(light, `--radius-${role}`)).toBe(`${px}px`)
    }
  })

  test("each type role is the page-2 size", () => {
    for (const [role, [px]] of Object.entries(S2_TYPE)) {
      expect(declared(light, `--text-${role}`)).toBe(`${px}px`)
    }
    expect(declared(light, "--text-prose--line-height")).toBe("1.55")
    expect(declared(light, "--text-eyebrow--font-weight")).toBe("600")
    expect(declared(light, "--text-eyebrow--letter-spacing")).toBe("0.05em")
  })

  test("the spacing step is 4px", () => {
    expect(declared(light, "--spacing")).toBe("4px")
  })
})
