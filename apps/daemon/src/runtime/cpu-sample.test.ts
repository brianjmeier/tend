import { describe, expect, test } from "bun:test"

import { hottestFrameOf } from "./cpu-sample"

const at = (name: string, file: string, line: number) => ({ name, sourceURL: `/tend/apps/daemon/src/${file}`, line })
const native = (name: string) => ({ name, sourceURL: null, line: 4_294_967_295 })

describe("the hottest sampled frame", () => {
  test("names the most sampled place, crediting a native leaf to the code that called it", () => {
    const parse = { frames: [native("parse"), at("readPart", "state-parts.ts", 40), at("load", "store.ts", 9)] }
    const present = { frames: [at("presentBoard", "boards.ts", 120)] }
    expect(hottestFrameOf([present, parse, parse, present, parse])).toBe("parse in readPart (state-parts.ts:40)")
  })

  test("an empty sample names nothing", () => {
    expect(hottestFrameOf([])).toBeNull()
    expect(hottestFrameOf([{ frames: [] }])).toBeNull()
  })
})
