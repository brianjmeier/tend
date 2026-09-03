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

/* ——— the AA pin (ruling 7 b, ledger 275): green and red read at 4.5:1 on the
   paper, the surface and the red wash, in both appearances ——— */
const channel = (hex: string, at: number): number => Number.parseInt(hex.slice(1 + at * 2, 3 + at * 2), 16)
const rgbOf = (value: string): readonly [number, number, number] => {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : null
  if (hex !== null) return [channel(hex, 0), channel(hex, 1), channel(hex, 2)]
  const parts = value.match(/^rgb\((\d+) (\d+) (\d+)/)
  if (parts === null) throw new Error(`not a colour: ${value}`)
  return [Number(parts[1]), Number(parts[2]), Number(parts[3])]
}
const alphaOf = (value: string): number => {
  const wash = value.match(/\/ (\d+)%\)$/)
  return wash === null ? 1 : Number(wash[1]) / 100
}
const over = (top: string, under: readonly [number, number, number]): readonly [number, number, number] => {
  const alpha = alphaOf(top)
  const rgb = rgbOf(top)
  return [0, 1, 2].map((i) => Math.round(rgb[i]! * alpha + under[i]! * (1 - alpha))) as unknown as readonly [number, number, number]
}
const luminance = ([r, g, b]: readonly [number, number, number]): number => {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contrast = (ink: readonly [number, number, number], ground: readonly [number, number, number]): number => {
  const [a, b] = [luminance(ink), luminance(ground)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

describe("the AA pin (ruling 7 b)", () => {
  for (const [name, palette] of [["light", S2_LIGHT], ["dark", S2_DARK]] as const) {
    test(`${name}: green and red read at 4.5:1 on the paper, the surface and the red wash`, () => {
      const paper = rgbOf(palette.paper)
      const surface = rgbOf(palette.surface)
      const wash = over(palette.red_wash, paper)
      /* Green and red on the paper and the surface; red on its own wash (the
         failed row's ground) — the pairings the screens draw. */
      for (const word of ["green", "red"] as const) {
        const ink = rgbOf(palette[word])
        for (const [groundName, ground] of [["paper", paper], ["surface", surface]] as const) {
          expect(contrast(ink, ground), `${name} ${word} on ${groundName}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(contrast(rgbOf(palette.red), wash), `${name} red on the red wash`).toBeGreaterThanOrEqual(4.5)
    })
  }
})
