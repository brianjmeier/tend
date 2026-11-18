import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { canWrite, control, listedSetting, writeAt } from "./settings"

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

  test("a list writes an array and nothing else, names the field that titles its rows, and says what a new item starts as", () => {
    const decisions = { kind: "list", titledBy: "says", starts: { says: "" } } as const
    expect([canWrite(decisions, []), canWrite(decisions, [{ says: "a" }, 2]), canWrite(decisions, { says: "a" }), canWrite(decisions, null), canWrite(decisions, "[]")]).toEqual([true, true, false, false, false])
    expect([decodeWith(control, decisions).kind, decodeWith(control, { kind: "list", titledBy: "says" }).kind, decodeWith(control, { kind: "list", starts: {} }).kind]).toEqual(["decoded", "refused", "refused"])
    expect(decodeWith(control, decisions)).toEqual({ kind: "decoded", value: decisions } as never)
  })
})

describe("a listed setting", () => {
  const setting = { id: "hours.zone", path: [], label: "Time zone", value: "local", control: { kind: "select", options: ["utc", "local"] } }
  const kindOf = (value: unknown): string => decodeWith(listedSetting, value).kind

  test("says where its value comes from: chosen at a garden it names, or the default", () => {
    const home = { kind: "chosen", at: "t-home" }
    expect(kindOf({ setting, chosen: false, from: home, above: home, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: false, from: { kind: "chosen" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, chosen: false, from: { kind: "above" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, chosen: false, above: home, default: "utc" })).toBe("refused")
  })

  test("says where its value would come from without this garden's own choice, which is what clearing it gives", () => {
    const here = { kind: "chosen", at: "t-outer" }
    expect(kindOf({ setting, chosen: true, from: here, above: { kind: "chosen", at: "t-home" }, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: true, from: here, default: "utc" })).toBe("refused")
  })

  test("carries its declared default, which may be null and is never left out", () => {
    expect(kindOf({ setting, chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" }, default: null, items: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" }, items: null })).toBe("refused")
  })

  test("a list says where each of its items was chosen; any other setting has no items, and says so", () => {
    const decisions = { id: "safety-rules.decisions", path: [], label: "Decisions", value: [{ says: "a" }, { says: "b" }], control: { kind: "list", titledBy: "says", starts: { says: "" } } }
    const items = [{ value: { says: "a" }, from: { kind: "chosen", at: "t-outer" } }, { value: { says: "b" }, from: { kind: "default" } }]
    const here = { kind: "chosen", at: "t-outer" }
    expect(kindOf({ setting: decisions, chosen: true, from: here, above: { kind: "default" }, default: [{ says: "b" }], items })).toBe("decoded")
    expect(kindOf({ setting: decisions, chosen: true, from: here, above: { kind: "default" }, default: [], items: [{ value: { says: "a" } }] })).toBe("refused")
    expect(kindOf({ setting: decisions, chosen: true, from: here, above: { kind: "default" }, default: [] })).toBe("refused")
  })
})
