import { describe, expect, test } from "bun:test"

import { canWrite, writeAt } from "./settings"

describe("a setting", () => {
  test("writes a value at the place its path names, the rest as it was", () => {
    const columns = { build: { auto: true, cap: 2 }, review: { auto: false } }
    expect(writeAt(columns, ["build", "auto"], false)).toEqual({ build: { auto: false, cap: 2 }, review: { auto: false } })
    expect(writeAt("dark", [], "light")).toBe("light")
    expect(columns.build.auto).toBe(true)
  })

  test("never makes a place: a path it holds no place at writes nothing", () => {
    expect(writeAt({ build: { auto: true } }, ["ship", "auto"], true)).toBeNull()
    expect(writeAt({ build: [true] }, ["build", "0"], false)).toBeNull()
    expect(writeAt("dark", ["theme"], "light")).toBeNull()
  })

  test("its field writes only what it can make: a select one of its options, a toggle a boolean, text or a secret a string, JSON anything", () => {
    expect([canWrite({ kind: "select", options: ["light", "dark"] }, "dark"), canWrite({ kind: "select", options: ["light"] }, "dark")]).toEqual([true, false])
    expect([canWrite({ kind: "toggle" }, true), canWrite({ kind: "toggle" }, "true")]).toEqual([true, false])
    expect([canWrite({ kind: "text" }, "x"), canWrite({ kind: "secret" }, 1)]).toEqual([true, false])
    expect([canWrite({ kind: "json" }, { days: [1, 2] }), canWrite({ kind: "json" }, null)]).toEqual([true, true])
  })
})
