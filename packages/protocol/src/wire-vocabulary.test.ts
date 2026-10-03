import { describe, expect, test } from "bun:test"

describe("wire-vocabulary", () => {
  test("imports nothing", async () => {
    const source = await Bun.file(
      new URL("./wire-vocabulary.ts", import.meta.url),
    ).text()
    const importStatement = /^\s*import\b|\brequire\s*\(/m
    expect(source).not.toMatch(importStatement)
  })

  test("holds vocabulary, not behavior — no I/O, no timers, no dispatch", async () => {
    const source = await Bun.file(
      new URL("./wire-vocabulary.ts", import.meta.url),
    ).text()
    expect(source).not.toMatch(/\bfetch\s*\(|\bBun\.|\bprocess\.|\bsetTimeout\b/)
  })
})
