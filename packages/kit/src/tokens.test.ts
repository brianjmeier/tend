
import { describe, expect, test } from "bun:test"

import {
  GARDEN_DARK,
  GARDEN_LIGHT,
  RETIRED_TOKENS,
  S2_DARK,
  S2_FONTS,
  S2_LIGHT,
  S2_RADII,
  S2_TYPE,
  tokenNameOf,
  type S2ColourName,
} from "./tokens"
import { measurePairs } from "./token-contrast"

const sheet = await Bun.file(
  new URL("./design-system.css", import.meta.url),
).text()
const darkStart = sheet.indexOf(':root[data-appearance="dark"]')
const light = sheet.slice(0, darkStart)
const dark = sheet.slice(darkStart, sheet.indexOf("}", darkStart))

const declared = (text: string, name: string): string => {
  const value = text.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]
  if (value === undefined) throw new Error(`${name} is not declared`)
  return value.trim()
}

const quoted = (value: string) => value.replaceAll("'", '"')

const gardenBlock = (selector: string): string => {
  const start = sheet.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`${selector} is not declared`)
  return sheet.slice(start, sheet.indexOf("}", start))
}

describe("the garden shell's colour roles", () => {
  const blocks = [
    ["light", GARDEN_LIGHT, S2_LIGHT, "[data-garden-shell]"],
    ["dark", GARDEN_DARK, S2_DARK, ':root[data-appearance="dark"] [data-garden-shell]'],
  ] as const

  for (const [appearance, garden, base, selector] of blocks) {
    test(`${appearance}: every pair the kit draws meets its bar on the garden shell's values too`, () => {
      const failing = measurePairs({ ...base, ...garden })
        .filter((result) => !result.passes)
        .map((result) => `${result.label} ${result.ratio.toFixed(2)}:1 < ${result.minimum}`)
      expect(failing).toEqual([])
    })

    test(`${appearance}: the garden shell's block declares exactly its values, under the shell's root`, () => {
      const block = gardenBlock(selector)
      const names = Object.keys(garden) as S2ColourName[]
      for (const name of names) {
        expect(declared(block, tokenNameOf[name])).toBe(garden[name]!)
      }
      expect([...block.matchAll(/--(?:color|shadow)-[a-z0-9-]+(?=\s*:)/g)].map((match) => match[0]).sort()).toEqual(names.map((name) => tokenNameOf[name]).sort())
    })
  }
})

describe("the colour and elevation roles", () => {
  const names = Object.keys(S2_LIGHT) as readonly S2ColourName[]

  for (const [appearance, palette] of [["light", S2_LIGHT], ["dark", S2_DARK]] as const) {
    test(`${appearance}: every pair the kit draws meets its bar — 4.5:1 for text, 3:1 for edges, rings and marks`, () => {
      const failing = measurePairs(palette)
        .filter((result) => !result.passes)
        .map((result) => `${result.label} ${result.ratio.toFixed(2)}:1 < ${result.minimum}`)
      expect(failing).toEqual([])
    })
  }

  test("every reference role has a token with the same light value", () => {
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
    const lightNames = [...light.matchAll(/--(?:color|shadow)-[a-z0-9-]+(?=\s*:)/g)]
      .map((match) => match[0])
    const darkNames = [...dark.matchAll(/--(?:color|shadow)-[a-z0-9-]+(?=\s*:)/g)]
      .map((match) => match[0])
    for (const name of Object.values(tokenNameOf)) {
      expect(lightNames).toContain(name)
      expect(darkNames).toContain(name)
    }
  })
})

describe("the faces", () => {
  test("sans is Geist over the system stack; mono and hand are the design reference's", () => {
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
    expect(declared(light, "--text-prose--line-height")).toBe("1.6")
    expect(declared(light, "--text-eyebrow--font-weight")).toBe("600")
    expect(declared(light, "--text-eyebrow--letter-spacing")).toBe("0.05em")
  })

  test("the spacing step is 4px", () => {
    expect(declared(light, "--spacing")).toBe("4px")
  })
})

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
      for (const word of ["green", "red"] as const) {
        const ink = rgbOf(palette[word])
        for (const [groundName, ground] of [["paper", paper], ["surface", surface]] as const) {
          expect(contrast(ink, ground), `${name} ${word} on ${groundName}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(contrast(rgbOf(palette.red), wash), `${name} red on the red wash`).toBeGreaterThanOrEqual(4.5)
    })

    test(`${name}: secondary text reads at 4.5:1 on the human turn's ground`, () => {
      const turn = rgbOf(palette.turn)
      for (const grey of ["muted", "faint"] as const) {
        expect(contrast(rgbOf(palette[grey]), turn), `${name} ${grey} on the turn`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(rgbOf(palette.ink), turn), `${name} ink on the turn`).toBeGreaterThanOrEqual(7)
    })
  }
})

describe("dark structure (TDA-30 / TDA-31 / TDA-39)", () => {
  test("decorative surface roles share one paper in both appearances", () => {
    for (const palette of [S2_LIGHT, S2_DARK]) {
      for (const role of ["paper_deep", "surface", "card"] as const) {
        expect(palette[role]).toBe(palette.paper)
      }
    }
  })

  test("the human turn is visibly distinct from the surface it sits on, in both appearances", () => {
    const lightTurn = contrast(rgbOf(S2_LIGHT.turn), rgbOf(S2_LIGHT.surface))
    const darkTurn = contrast(rgbOf(S2_DARK.turn), rgbOf(S2_DARK.surface))
    expect(lightTurn).toBeGreaterThanOrEqual(1.14)
    expect(darkTurn).toBeGreaterThanOrEqual(1.2)
    expect(darkTurn).toBeGreaterThanOrEqual(lightTurn)
  })

  test("dark keeps two secondary greys; light has one (muted = faint)", () => {
    expect(S2_LIGHT.faint).toBe(S2_LIGHT.muted)
    expect(S2_DARK.faint).not.toBe(S2_DARK.muted)
    expect(luminance(rgbOf(S2_DARK.faint))).toBeLessThan(luminance(rgbOf(S2_DARK.muted)))
    for (const grey of ["muted", "faint"] as const) {
      expect(contrast(rgbOf(S2_DARK[grey]), rgbOf(S2_DARK.card))).toBeGreaterThanOrEqual(4.5)
    }
  })

  test("TDA-32's floors hold on the dark surface: muted at least 6.5, faint at least 6 (visual review 2026-09-05)", () => {
    const surface = rgbOf(S2_DARK.surface)
    expect(contrast(rgbOf(S2_DARK.muted), surface)).toBeGreaterThanOrEqual(6.5)
    expect(contrast(rgbOf(S2_DARK.faint), surface)).toBeGreaterThanOrEqual(6)
    expect(contrast(rgbOf(S2_DARK.muted), surface) - contrast(rgbOf(S2_DARK.faint), surface)).toBeGreaterThanOrEqual(0.6)
  })

  test("both secondary names stay declared in both appearances (the light merge is a value merge, not a rename)", () => {
    for (const name of ["--color-muted", "--color-faint"]) {
      expect(declared(light, name)).toBeDefined()
      expect(declared(dark, name)).toBeDefined()
    }
  })

  test("edges are opaque tints that step up from paper to line to line-strong, and dark has no card shadow", () => {
    for (const palette of [S2_LIGHT, S2_DARK]) {
      const paper = rgbOf(palette.paper)
      const line = contrast(rgbOf(palette.line), paper)
      const strong = contrast(rgbOf(palette.line_strong), paper)
      expect(alphaOf(palette.line)).toBe(1)
      expect(line).toBeGreaterThan(1.1)
      expect(strong).toBeGreaterThan(line)
    }
    expect(S2_DARK.shadow).toBe("none")
  })
})

const BRIDGED_ALIASES: readonly string[] = [
  "--text-stamp",
  "--text-note",
  "--text-body",
  "--color-surface-strong",
  "--color-warning-text",
  "--color-dialog-overlay",
  "--color-board-paper",
]

describe("the retired aliases", () => {
  const declaredNames = new Set([...sheet.matchAll(/--(?:color|shadow|radius|text|animate)-[a-z-]+(?=\s*:)/g)].map((match) => match[0]))

  test("every mapping lands on a declared role", () => {
    for (const [retired, role] of Object.entries(RETIRED_TOKENS)) {
      expect(declaredNames.has(role), `${retired} → ${role}, which is not a role`).toBe(true)
    }
  })

  test("no retired name is declared outside the bridge", () => {
    for (const retired of Object.keys(RETIRED_TOKENS)) {
      if (BRIDGED_ALIASES.includes(retired)) continue
      expect(declaredNames.has(retired), `${retired} is still declared`).toBe(false)
    }
  })

  test("the bridge declares each name once, in light only, as its role", () => {
    for (const retired of BRIDGED_ALIASES) {
      const role = RETIRED_TOKENS[retired]
      expect(role, `${retired} is not a retirement`).toBeDefined()
      expect(declared(light, retired)).toBe(`var(${role})`)
      expect(dark.includes(`${retired}:`), `${retired} is redeclared in dark`).toBe(false)
    }
  })

  test("the type voices read role tokens only", () => {
    const voices = [...sheet.matchAll(/@utility type-[a-z-]+ \{([^}]*)\}/g)].map((match) => match[1]!)
    expect(voices.length).toBeGreaterThan(3)
    for (const body of voices) {
      for (const token of body.matchAll(/var\((--[a-z-]+)\)/g)) {
        expect(RETIRED_TOKENS[token[1]!], `${token[1]} is retired`).toBeUndefined()
      }
    }
  })
})

 test("accent-filled controls have readable foregrounds in both appearances", () => {
   for (const palette of [S2_LIGHT, S2_DARK]) {
     expect(contrast(rgbOf(palette.accent_foreground), rgbOf(palette.accent))).toBeGreaterThanOrEqual(4.5)
   }
 })
