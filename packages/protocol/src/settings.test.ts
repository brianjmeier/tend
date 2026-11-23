import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { canWrite, control, kindRefusal, lengthWords, listedSetting, writeAt } from "./settings"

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

  test("a folder is named from the root or left empty, and a repository is a folder or the address git fetches it from", () => {
    const folder = { kind: "folder" } as const
    const repository = { kind: "repository" } as const
    expect([canWrite(folder, ""), canWrite(folder, "/Users/you/code"), canWrite(folder, "code"), canWrite(folder, 7)]).toEqual([true, true, false, false])
    expect(kindRefusal(folder, "code")).toBe("a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and code does not start at /")
    expect([canWrite(repository, "git@github.com:you/code.git"), canWrite(repository, "/Users/you/code"), canWrite(repository, 7)]).toEqual([true, true, false])
    expect(kindRefusal(repository, 7)).toBe("a repository is a folder named from the root, like /Users/you/code, or the address git fetches it from, and 7 is not text")
  })

  test("a count is a whole number from its least to its most, and says so in words", () => {
    const most = { kind: "count", least: 1, most: 100 } as const
    expect([canWrite(most, 1), canWrite(most, 100), canWrite(most, 0), canWrite(most, 101), canWrite(most, 2.5), canWrite(most, "8")]).toEqual([true, true, false, false, false, false])
    expect(kindRefusal(most, 0)).toBe("a count here is a whole number from 1 to 100, and 0 is not")
  })

  test("a length of time is kept in milliseconds, at least its least, and refused in hours and minutes", () => {
    const idle = { kind: "duration", least: 60_000 } as const
    expect([canWrite(idle, 60_000), canWrite(idle, 7_200_000), canWrite(idle, 59_999), canWrite(idle, 90_000.5), canWrite(idle, "2h")]).toEqual([true, true, false, false, false])
    expect([kindRefusal(idle, 30_000), kindRefusal(idle, 0), kindRefusal({ kind: "duration", least: 7_200_000 }, 5_400_000)]).toEqual([
      "a length of time here is at least 1 minute, and 30 seconds is shorter",
      "a length of time here is at least 1 minute, and 0 seconds is shorter",
      "a length of time here is at least 2 hours, and 1 hour 30 minutes is shorter",
    ])
    expect([lengthWords(60_000), lengthWords(7_200_000), lengthWords(5_400_000), lengthWords(120_000)]).toEqual(["1 minute", "2 hours", "1 hour 30 minutes", "2 minutes"])
  })

  test("an ssh host is one name, or left empty while none is chosen", () => {
    const host = { kind: "sshHost" } as const
    expect([canWrite(host, ""), canWrite(host, "devbox"), canWrite(host, "dev box"), canWrite(host, "-oProxy"), canWrite(host, 1)]).toEqual([true, true, false, false, false])
    expect(kindRefusal(host, "dev box")).toBe('an ssh host is one name from ~/.ssh/config, like devbox, and "dev box" is not one')
  })

  test("each new kind decodes with what it needs and is refused without it", () => {
    const kinds = [
      { kind: "folder" },
      { kind: "repository" },
      { kind: "count", least: 1, most: 8 },
      { kind: "duration", least: 60_000 },
      { kind: "sshHost" },
    ]
    expect(kinds.map((one) => decodeWith(control, one).kind)).toEqual(["decoded", "decoded", "decoded", "decoded", "decoded"])
    expect([{ kind: "count", least: 1 }, { kind: "count", most: 8 }, { kind: "duration" }].map((one) => decodeWith(control, one).kind)).toEqual(["refused", "refused", "refused"])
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
    expect(kindOf({ setting, heading: "Working hours", chosen: false, from: home, above: home, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, heading: "Working hours", chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, heading: "Working hours", chosen: false, from: { kind: "chosen" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, heading: "Working hours", chosen: false, from: { kind: "above" }, above: home, default: "utc" })).toBe("refused")
    expect(kindOf({ setting, heading: "Working hours", chosen: false, above: home, default: "utc" })).toBe("refused")
  })

  test("says where its value would come from without this garden's own choice, which is what clearing it gives", () => {
    const here = { kind: "chosen", at: "t-outer" }
    expect(kindOf({ setting, heading: "Working hours", chosen: true, from: here, above: { kind: "chosen", at: "t-home" }, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, heading: "Working hours", chosen: true, from: here, default: "utc" })).toBe("refused")
  })

  test("carries its declared default, which may be null and is never left out", () => {
    expect(kindOf({ setting, heading: "Working hours", chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" }, default: null, items: null })).toBe("decoded")
    expect(kindOf({ setting, heading: "Working hours", chosen: true, from: { kind: "chosen", at: "t-home" }, above: { kind: "default" }, items: null })).toBe("refused")
  })

  test("a list says where each of its items was chosen; any other setting has no items, and says so", () => {
    const decisions = { id: "safety-rules.decisions", path: [], label: "Decisions", value: [{ says: "a" }, { says: "b" }], control: { kind: "list", titledBy: "says", starts: { says: "" } } }
    const items = [{ value: { says: "a" }, from: { kind: "chosen", at: "t-outer" } }, { value: { says: "b" }, from: { kind: "default" } }]
    const here = { kind: "chosen", at: "t-outer" }
    expect(kindOf({ setting: decisions, heading: "Safety rules", chosen: true, from: here, above: { kind: "default" }, default: [{ says: "b" }], items })).toBe("decoded")
    expect(kindOf({ setting: decisions, heading: "Safety rules", chosen: true, from: here, above: { kind: "default" }, default: [], items: [{ value: { says: "a" } }] })).toBe("refused")
    expect(kindOf({ setting: decisions, heading: "Safety rules", chosen: true, from: here, above: { kind: "default" }, default: [] })).toBe("refused")
  })

  test("says the words it is headed by, which are never left out", () => {
    expect(kindOf({ setting, heading: "Working hours", chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: "utc", items: null })).toBe("decoded")
    expect(kindOf({ setting, chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: "utc", items: null })).toBe("refused")
  })
})
