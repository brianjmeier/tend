import { describe, expect, test } from "bun:test"

import { ambiguousReferenceWords, missedReferenceWords, resolveSessionReference, sessionIdOfReference, type ReferableSession } from "./session-reference"

const SAGE_YAK: ReferableSession = { id: "sess-b05600b5-7d21", callsign: "sage-yak", archived: false }
const HUMBLE_HERON: ReferableSession = { id: "sess-9ec59e8b-7292", callsign: "humble-heron", archived: false }
const CALM_LYNX: ReferableSession = { id: "sess-b05611aa-0c3e", callsign: "calm-lynx", archived: true }
const AMBER_BISON: ReferableSession = { id: "sess-0a1b2c3d-4e5f", callsign: "amber-bison", archived: false }
const SESSIONS = [AMBER_BISON, SAGE_YAK, HUMBLE_HERON, CALM_LYNX]

describe("resolveSessionReference", () => {
  test("an exact id or callsign names its session", () => {
    expect(resolveSessionReference(SESSIONS, "sess-b05600b5-7d21")).toEqual({ kind: "session", id: SAGE_YAK.id })
    expect(resolveSessionReference(SESSIONS, "humble-heron")).toEqual({ kind: "session", id: HUMBLE_HERON.id })
    expect(resolveSessionReference(SESSIONS, "calm-lynx")).toEqual({ kind: "session", id: CALM_LYNX.id })
  })

  test("an id prefix of sess- and eight hex characters names the one session it starts", () => {
    expect(resolveSessionReference(SESSIONS, "sess-b05600b5")).toEqual({ kind: "session", id: SAGE_YAK.id })
    expect(resolveSessionReference(SESSIONS, "sess-9ec59e8b-72")).toEqual({ kind: "session", id: HUMBLE_HERON.id })
  })

  test("a prefix shorter than eight hex characters names nobody", () => {
    expect(resolveSessionReference(SESSIONS, "sess-9ec59e8")).toEqual({ kind: "unknown" })
    expect(resolveSessionReference(SESSIONS, "sess-")).toEqual({ kind: "unknown" })
  })

  test("a prefix two sessions start is ambiguous, naming both", () => {
    const twin: ReferableSession = { id: "sess-b05600b5-ffff", callsign: "tidy-gecko", archived: false }

    expect(resolveSessionReference([...SESSIONS, twin], "sess-b05600b5")).toEqual({ kind: "ambiguous", matches: [SAGE_YAK, twin] })
  })

  test("a session listed twice is one session", () => {
    expect(resolveSessionReference([SAGE_YAK, { ...SAGE_YAK, archived: true }], "sess-b05600b5")).toEqual({ kind: "session", id: SAGE_YAK.id })
  })

  test("a callsign two machines share is ambiguous", () => {
    const elsewhere: ReferableSession = { id: "sess-11111111-2222", callsign: "sage-yak", archived: false }

    expect(resolveSessionReference([SAGE_YAK, elsewhere], "sage-yak")).toEqual({ kind: "ambiguous", matches: [SAGE_YAK, elsewhere] })
  })
})

test("an ambiguous reference is refused naming each match by callsign and full id", () => {
  const twin: ReferableSession = { id: "sess-b05600b5-ffff", callsign: "tidy-gecko", archived: true }

  expect(ambiguousReferenceWords("sess-b05600b5", [SAGE_YAK, twin])).toBe(
    `"sess-b05600b5" names 2 sessions: sage-yak (sess-b05600b5-7d21), tidy-gecko (sess-b05600b5-ffff, archived). Name one by its full id.`,
  )
})

describe("missedReferenceWords", () => {
  test("a missed id names the sessions whose ids share the longest prefix with it", () => {
    expect(missedReferenceWords(SESSIONS, "sess-b05600b6", "on this Mac")).toBe(
      `No session's id starts with "sess-b05600b6" on this Mac. Closest: sage-yak (sess-b05600b5-7d21).`,
    )
  })

  test("an archived session among the closest says so", () => {
    expect(missedReferenceWords(SESSIONS, "sess-b0561000", "on this Mac")).toBe(
      `No session's id starts with "sess-b0561000" on this Mac. Closest: calm-lynx (sess-b05611aa-0c3e, archived).`,
    )
  })

  test("a missed id near no session says so and points to sessions.peers", () => {
    expect(missedReferenceWords(SESSIONS, "sess-ffffffff", "on this Mac")).toBe(
      `No session's id starts with "sess-ffffffff" on this Mac, and none is near it. sessions.peers lists the sessions you can reach.`,
    )
  })

  test("a missed callsign names the live callsigns that share a word with it", () => {
    expect(missedReferenceWords(SESSIONS, "sage-heron", "on this Mac")).toBe(
      `No session called "sage-heron" on this Mac. Live peers: humble-heron, sage-yak.`,
    )
  })

  test("a missed callsign finds the names near it whatever case either is written in", () => {
    const moss: ReferableSession = { id: "sess-aaaa0000-0001", callsign: "Moss Tayberry", archived: false }
    expect(missedReferenceWords([moss], "moss thyme", "on this Mac")).toBe(`No session called "moss thyme" on this Mac. Live peers: Moss Tayberry.`)
    expect(missedReferenceWords([moss], "thyme-tayberry", "on this Mac")).toBe(`No session called "thyme-tayberry" on this Mac. Live peers: Moss Tayberry.`)
  })

  test("a missed callsign near no live session never falls back to an unrelated list", () => {
    expect(missedReferenceWords(SESSIONS, "brisk-otter", "on this Mac")).toBe(
      `No session called "brisk-otter" on this Mac, and none is near it. sessions.peers lists the sessions you can reach.`,
    )
  })
})

describe("sessionIdOfReference", () => {
  test("a reference that names one session becomes its full id", () => {
    expect(sessionIdOfReference(SESSIONS, "sess-b05600b5", "on this machine")).toBe(SAGE_YAK.id)
    expect(sessionIdOfReference(SESSIONS, "sage-yak", "on this machine")).toBe(SAGE_YAK.id)
  })

  test("an ambiguous reference is refused", () => {
    const twin: ReferableSession = { id: "sess-b05600b5-ffff", callsign: "tidy-gecko", archived: false }

    expect(() => sessionIdOfReference([...SESSIONS, twin], "sess-b05600b5", "on this machine")).toThrow(`"sess-b05600b5" names 2 sessions`)
  })

  test("a partial id that starts no session is refused naming the closest", () => {
    expect(() => sessionIdOfReference(SESSIONS, "sess-b05600b6", "on this machine")).toThrow(
      `No session's id starts with "sess-b05600b6" on this machine. Closest: sage-yak (sess-b05600b5-7d21).`,
    )
  })

  test("any other unknown reference stays as it was, for the verb to answer", () => {
    expect(sessionIdOfReference(SESSIONS, "sess-ffffffff-0000", "on this machine")).toBe("sess-ffffffff-0000")
    expect(sessionIdOfReference(SESSIONS, "brisk-otter", "on this machine")).toBe("brisk-otter")
  })
})
