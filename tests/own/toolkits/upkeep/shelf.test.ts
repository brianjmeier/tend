import { describe, expect, test } from "bun:test"

import { TROUBLES_KEPT } from "./bounds"
import { newestKept } from "./shelf"

const row = (key: string, lastAt: string) => ({ key, lastAt })

describe("newestKept, the troubles a machine and the board's copy of it keep", () => {
  test("two troubles filed at the same instant at the cap: both sides keep the same one, whatever order they hold them in", () => {
    const later = Array.from({ length: TROUBLES_KEPT - 1 }, (_, at) => row(`k${at}`, `2026-12-02T10:${String(at % 60).padStart(2, "0")}:00.000Z`))
    const tied = [row("b", "2026-12-02T09:00:00.000Z"), row("a", "2026-12-02T09:00:00.000Z")]
    const one = newestKept([...later, ...tied]).map((kept) => kept.key)
    const other = newestKept([tied[1]!, ...later, tied[0]!]).map((kept) => kept.key)
    expect([one.length, [...one].sort(), one.includes("a"), one.includes("b")]).toEqual([TROUBLES_KEPT, [...other].sort(), true, false])
  })
})
