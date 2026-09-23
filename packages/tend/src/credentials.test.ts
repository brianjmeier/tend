import { describe, expect, test } from "bun:test"

import {
  credentialDeclarationsOf,
  defineStation,
  local,
  type TendVerbName,
  type Terminal,
} from "./index"

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => ({ result: Promise.resolve("fake-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const station = (credentials: unknown) =>
  defineStation({
    id: "day",
    title: "Day",
    machine: local({ terminal: fakeTerminal() }),
    credentials: credentials as never,
  })

// @ts-expect-error Reading a provider credential is trusted station code's alone — no wire verb, no agent tool.
const readIsNotAVerb: TendVerbName = "credentials.read"
void readIsNotAVerb
// @ts-expect-error Writing one back is handle-only too.
const writeIsNotAVerb: TendVerbName = "credentials.write"
void writeIsNotAVerb

describe("declaring credentials on defineStation", () => {
  test("a name alone is read-only; an object may say writable", () => {
    const config = station([
      "LINEAR_API_KEY",
      { name: "GOOGLE_REFRESH_TOKEN", writable: true },
      { name: "JEV_KEY" },
    ])

    expect(credentialDeclarationsOf(config)).toEqual([
      { name: "LINEAR_API_KEY", writable: false },
      { name: "GOOGLE_REFRESH_TOKEN", writable: true },
      { name: "JEV_KEY", writable: false },
    ])
  })

  test("a station that declares none has none", () => {
    expect(
      credentialDeclarationsOf(
        defineStation({ id: "plain", title: "Plain", machine: local({ terminal: fakeTerminal() }) }),
      ),
    ).toEqual([])
  })

  test("credentials must be a list", () => {
    expect(() => station({ LINEAR_API_KEY: true })).toThrow(
      'credentials must be a list of names or { name, writable } declarations.',
    )
  })

  test("a name that cannot be a store key is refused, naming it", () => {
    expect(() => station(["../keys"])).toThrow(
      'The credential name "../keys" must be letters, digits, hyphens or underscores — no dots, no spaces.',
    )
    expect(() => station([{ name: "" }])).toThrow(
      'The credential name "" must be letters, digits, hyphens or underscores — no dots, no spaces.',
    )
  })

  test("a declaration knows only name and writable", () => {
    expect(() => station([{ name: "TOKEN", secret: true }])).toThrow(
      'The credential "TOKEN" does not know the key "secret".',
    )
    expect(() => station([{ name: "TOKEN", writable: "yes" }])).toThrow(
      'The credential "TOKEN" writable must be true or false.',
    )
    expect(() => station([42])).toThrow(
      'credentials must be a list of names or { name, writable } declarations.',
    )
  })

  test("a name is declared once", () => {
    expect(() => station(["TOKEN", { name: "TOKEN", writable: true }])).toThrow(
      'The credential "TOKEN" is declared twice.',
    )
  })
})
