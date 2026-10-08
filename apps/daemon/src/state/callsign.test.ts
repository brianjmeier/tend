import { describe, expect, test } from "bun:test"

import { callsignOf, sessionIdOfReference } from "./callsign"

describe("callsignOf", () => {
  test("a session id is always called by the same word pair", () => {
    expect(callsignOf("sess-9d17c32c-a5ff", new Set())).toBe(callsignOf("sess-9d17c32c-a5ff", new Set()))
    expect(callsignOf("sess-9d17c32c-a5ff", new Set())).toMatch(/^[a-z]+-[a-z]+$/)
  })

  test("a pair already taken passes to the next free one", () => {
    const own = callsignOf("sess-a", new Set())
    const next = callsignOf("sess-a", new Set([own]))
    expect(next).not.toBe(own)
    expect(next).toMatch(/^[a-z]+-[a-z]+$/)
  })
})

describe("sessionIdOfReference", () => {
  const document = {
    stations: [{ sessions: [{ id: "sess-live", callsign: "amber-otter" }] }],
    archived: [{ session: { id: "sess-shelved", callsign: "calm-lynx" } }],
  }

  test("a callsign names its session's id, live or archived", () => {
    expect(sessionIdOfReference(document, "amber-otter")).toBe("sess-live")
    expect(sessionIdOfReference(document, "calm-lynx")).toBe("sess-shelved")
  })

  test("an id, or a word nobody is called by, stays as it was", () => {
    expect(sessionIdOfReference(document, "sess-live")).toBe("sess-live")
    expect(sessionIdOfReference(document, "brisk-heron")).toBe("brisk-heron")
  })
})
