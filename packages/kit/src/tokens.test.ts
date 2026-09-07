/**
 * The token gate: design-system.css says exactly what lib.py says, in both
 * appearances. A value that drifts — a rounded alpha, a re-tinted accent, a
 * dark swap left behind — fails here, by string, before any pixel is looked
 * at.
 */

import { describe, expect, test } from "bun:test"

import {
  RETIRED_TOKENS,
  S2_DARK,
  S2_FONTS,
  S2_LIGHT,
  S2_RADII,
  S2_TYPE,
  tokenNameOf,
  type S2ColourName,
} from "./tokens"

const sheet = await Bun.file(
  new URL("./design-system.css", import.meta.url),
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

    test(`${name}: secondary text reads at 4.5:1 on the human turn's ground`, () => {
      const turn = rgbOf(palette.turn)
      for (const grey of ["muted", "faint"] as const) {
        expect(contrast(rgbOf(palette[grey]), turn), `${name} ${grey} on the turn`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(rgbOf(palette.ink), turn), `${name} ink on the turn`).toBeGreaterThanOrEqual(7)
    })
  }
})

/* ——— dark structure (design audit 2026-09-05, TDA-30/31/39): the dark
   sheet kept its text ratios but lost its edges — card against paper read
   1.12, the human turn against the surface 1.03. The audit's floors, pinned
   so a palette edit cannot flatten dark again. ——— */
describe("dark structure (TDA-30 / TDA-31 / TDA-39)", () => {
  test("the dark card stands off the paper at least as clearly as the light paper-deep off the paper", () => {
    const lightStep = contrast(rgbOf(S2_LIGHT.paper_deep), rgbOf(S2_LIGHT.paper))
    const darkStep = contrast(rgbOf(S2_DARK.card), rgbOf(S2_DARK.paper))
    expect(darkStep).toBeGreaterThanOrEqual(lightStep)
    expect(darkStep).toBeGreaterThanOrEqual(1.18)
  })

  test("the human turn is visibly distinct from the surface it sits on, in both appearances", () => {
    const lightTurn = contrast(rgbOf(S2_LIGHT.turn), rgbOf(S2_LIGHT.surface))
    const darkTurn = contrast(rgbOf(S2_DARK.turn), rgbOf(S2_DARK.surface))
    /* Light: paper-deep on white, the drawn 1.14. Dark read 1.03 before the
       audit; its floor is higher because the same ratio is a smaller step
       in a dark room — #2b2b31 on #1c1c1f is 1.21, ΔL* ≈ 7 against light's
       5.4, and still leaves faint text AA on it. */
    expect(lightTurn).toBeGreaterThanOrEqual(1.14)
    expect(darkTurn).toBeGreaterThanOrEqual(1.2)
    expect(darkTurn).toBeGreaterThanOrEqual(lightTurn)
  })

  test("dark keeps two secondary greys; light has one (muted = faint)", () => {
    expect(S2_LIGHT.faint).toBe(S2_LIGHT.muted)
    expect(S2_DARK.faint).not.toBe(S2_DARK.muted)
    /* Faint is the quieter of the two, and both read on the dark card. */
    expect(luminance(rgbOf(S2_DARK.faint))).toBeLessThan(luminance(rgbOf(S2_DARK.muted)))
    for (const grey of ["muted", "faint"] as const) {
      expect(contrast(rgbOf(S2_DARK[grey]), rgbOf(S2_DARK.card))).toBeGreaterThanOrEqual(4.5)
    }
  })

  test("TDA-32's floors hold on the dark surface: muted at least 6.5, faint at least 6 (visual review 2026-09-05)", () => {
    const surface = rgbOf(S2_DARK.surface)
    expect(contrast(rgbOf(S2_DARK.muted), surface)).toBeGreaterThanOrEqual(6.5)
    expect(contrast(rgbOf(S2_DARK.faint), surface)).toBeGreaterThanOrEqual(6)
    /* A visible step between the two stays: at least 0.6 of contrast
       ratio apart on the surface (#94949c → #9a9aa2 kept ΔL* ≈ 3.4). */
    expect(contrast(rgbOf(S2_DARK.muted), surface) - contrast(rgbOf(S2_DARK.faint), surface)).toBeGreaterThanOrEqual(0.6)
  })

  test("both secondary names stay declared in both appearances (the light merge is a value merge, not a rename)", () => {
    for (const name of ["--color-muted", "--color-faint"]) {
      expect(declared(light, name)).toBeDefined()
      expect(declared(dark, name)).toBeDefined()
    }
  })

  test("dark edges read: line 10%, line-strong 16%, and no card shadow", () => {
    expect(alphaOf(S2_DARK.line)).toBe(0.1)
    expect(alphaOf(S2_DARK.line_strong)).toBe(0.16)
    expect(S2_DARK.shadow).toBe("none")
  })
})

/* ——— the retired aliases (TDA-32 / TDA-38): every retirement points at a
   role the sheet does declare, and the only retired names still declared
   are the bridge — the names the shipped screens wear until their rename —
   each aliased onto exactly its RETIRED_TOKENS role. The list is pinned so
   the bridge shrinks on purpose, never by accident. ——— */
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
