import { describe, expect, test } from "bun:test"

import { callsignOf, sessionIdOfReference } from "./callsign"
import { sessionRecordOf, stateDocumentOf, stationRecordOf } from "../test-support/documents"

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
  const document = stateDocumentOf({
    stations: [{ ...stationRecordOf("workers"), sessions: [sessionRecordOf("sess-live", { callsign: "amber-otter" })] }],
    archived: [{ stationId: "workers", session: sessionRecordOf("sess-shelved", { callsign: "calm-lynx" }) }],
  })

  test("a callsign names its session's id, live or archived", () => {
    expect(sessionIdOfReference(document, "amber-otter")).toBe("sess-live")
    expect(sessionIdOfReference(document, "calm-lynx")).toBe("sess-shelved")
  })

  test("an id, or a word nobody is called by, stays as it was", () => {
    expect(sessionIdOfReference(document, "sess-live")).toBe("sess-live")
    expect(sessionIdOfReference(document, "brisk-heron")).toBe("brisk-heron")
  })
})

describe("sessionIdOfReference by id prefix", () => {
  const document = stateDocumentOf({
    stations: [{ ...stationRecordOf("workers"), sessions: [sessionRecordOf("sess-b05600b5-7d21", { callsign: "sage-yak" })] }],
    archived: [{ stationId: "workers", session: sessionRecordOf("sess-9ec59e8b-7292", { callsign: "humble-heron" }) }],
  })

  test("a prefix of sess- and eight hex characters names the live or archived session it starts", () => {
    expect(sessionIdOfReference(document, "sess-b05600b5")).toBe("sess-b05600b5-7d21")
    expect(sessionIdOfReference(document, "sess-9ec59e8b")).toBe("sess-9ec59e8b-7292")
  })
})
