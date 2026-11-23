import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { PROCEDURES } from "./procedures"

const decodes = (value: unknown): boolean => decodeWith(PROCEDURES["code.yours"].answer, value).kind !== "refused"

describe("your folder, as the machine that loads it reads it", () => {
  test("is asked of one machine and answered there", () => {
    const reading = PROCEDURES["code.yours"]
    expect([decodeWith(reading.input, { machine: "mac" }).kind, reading.addresses({ machine: "mac" }), reading.silent]).toEqual(["decoded", { kind: "machine", machine: "mac" }, "refused"] as never)
  })

  test("is unnamed, loading a folder, current with the roles and toolkits that came from it, or refused in words with what still runs from it and from the shipped folder", () => {
    expect([
      decodes({ kind: "unnamed", from: "here" }),
      decodes({ kind: "loading", from: "here", folder: "/Users/you/tend-code" }),
      decodes({ kind: "current", from: "here", folder: "/Users/you/tend-code", roles: ["lighter"], toolkits: ["Lamp"] }),
      decodes({ kind: "refused", from: "here", folder: "/Users/you/tend-code", why: "/Users/you/tend-code/roles/lighter.ts: lighter picks lamp.off, which no toolkit has", roles: [], toolkits: [], shipped: { roles: ["gardener"], toolkits: ["Pull requests"] } }),
    ]).toEqual([true, true, true, true])
  })

  test("says whether the folder was named on this machine or handed to it from the machine you sit at, and refuses a reading that says neither", () => {
    expect([
      decodes({ kind: "unnamed", from: "handed" }),
      decodes({ kind: "current", from: "handed", folder: "/Users/you/tend-code", roles: ["lighter"], toolkits: [] }),
      decodes({ kind: "unnamed" }),
      decodes({ kind: "loading", from: "somewhere", folder: "/Users/you/tend-code" }),
    ]).toEqual([true, true, false, false])
  })

  test("refuses a reading that names no folder while it loads, or a refusal without its words", () => {
    expect([decodes({ kind: "loading" }), decodes({ kind: "refused", from: "here", folder: "/mine", roles: [], toolkits: [], shipped: { roles: [], toolkits: [] } }), decodes({ kind: "current", from: "here", folder: "/mine", roles: ["Not An Id"], toolkits: [] })]).toEqual([false, false, false])
  })
})
