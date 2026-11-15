import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { canWrite, listedSetting, writeAt } from "./settings"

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

describe("a listed setting", () => {
  const setting = { id: "hours.zone", path: [], label: "Time zone", value: "local", control: { kind: "select", options: ["utc", "local"] } }
  const kindOf = (value: unknown): string => decodeWith(listedSetting, value).kind

  test("says where its value comes from: chosen at a garden it names, or the default", () => {
    const home = { kind: "chosen", at: "t-home" }
    expect(kindOf({ setting, chosen: false, from: home, above: home, default: "utc" })).toBe("decoded")
    expect(kindOf({ setting, chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: "utc" })).toBe("decoded")
    expect(kindOf({ setting, chosen: false, from: { kind: "chosen" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, chosen: false, from: { kind: "above" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, chosen: false, above: home, default: "utc" })).toBe("refused")
  })

  test("says where its value would come from without this garden's own choice, which is what clearing it gives", () => {
    const here = { kind: "chosen", at: "t-outer" }
    expect(kindOf({ setting, chosen: true, from: here, above: { kind: "chosen", at: "t-home" }, default: "utc" })).toBe("decoded")
    expect(kindOf({ setting, chosen: true, from: here, default: "utc" })).toBe("refused")
  })

  test("carries its declared default, which may be null and is never left out", () => {
    expect(kindOf({ setting, chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" }, default: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" } })).toBe("refused")
  })
})
