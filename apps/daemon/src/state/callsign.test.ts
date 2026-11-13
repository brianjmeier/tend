import { describe, expect, test } from "bun:test"

import { callsignOf, sessionIdOfReference } from "./callsign"
import { sessionRecordOf, stateDocumentOf, stationRecordOf } from "../test-support/documents"

describe("callsignOf", () => {
  test("a session id is always called by the same one plant word, written as a name", () => {
    expect(callsignOf("sess-9d17c32c-a5ff", new Set())).toBe(callsignOf("sess-9d17c32c-a5ff", new Set()))
    expect(callsignOf("sess-9d17c32c-a5ff", new Set())).toMatch(/^[A-Z][a-z]+$/)
  })

  test("a word already taken passes to the next free one", () => {
    const own = callsignOf("sess-a", new Set())
    const next = callsignOf("sess-a", new Set([own]))
    expect(next).not.toBe(own)
    expect(next).toMatch(/^[A-Z][a-z]+$/)
  })

  test("a word held in another case is taken too", () => {
    const own = callsignOf("sess-a", new Set())
    expect(callsignOf("sess-a", new Set([own.toLowerCase()]))).not.toBe(own)
  })

  test("a two-word name held with a hyphen is taken too", () => {
    const singles = new Set<string>()
    for (let name = callsignOf("sess-a", singles); !name.includes(" "); name = callsignOf("sess-a", singles)) singles.add(name)
    const pair = callsignOf("sess-a", singles)
    expect(callsignOf("sess-a", new Set([...singles, pair.replace(" ", "-").toLowerCase()]))).not.toBe(pair)
  })

  test("different ids start on different words, so names do not open alike", () => {
    const names = Array.from({ length: 40 }, (_, index) => callsignOf(`sess-${index.toString(16).padStart(8, "0")}-0000`, new Set()))
    expect(new Set(names).size).toBeGreaterThan(30)
  })

  test("once every single word is taken, a session is called by two different plant words, and no name is given twice", () => {
    const taken = new Set<string>()
    const mint = () => {
      const name = callsignOf("sess-a", taken)
      taken.add(name)
      return name
    }
    const singles: string[] = []
    let name = mint()
    while (!name.includes(" ")) {
      singles.push(name)
      name = mint()
    }
    const second = mint()

    expect(singles.length).toBeGreaterThan(250)
    expect(new Set(singles).size).toBe(singles.length)
    expect([name, second].every((pair) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(pair))).toBe(true)
    expect(name.split(" ")[0]).not.toBe(name.split(" ")[1])
    expect(second).not.toBe(name)
    expect(singles).toContain(name.split(" ")[0]!)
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

  test("a callsign names its session whatever case it is written in", () => {
    const named = stateDocumentOf({ stations: [{ ...stationRecordOf("workers"), sessions: [sessionRecordOf("sess-live", { callsign: "Clover" })] }] })
    expect(sessionIdOfReference(named, "clover")).toBe("sess-live")
    expect(sessionIdOfReference(named, "CLOVER")).toBe("sess-live")
    expect(sessionIdOfReference(document, "Amber-Otter")).toBe("sess-live")
  })

  test("a two-word name names its session written with a space or a hyphen", () => {
    const named = stateDocumentOf({ stations: [{ ...stationRecordOf("workers"), sessions: [sessionRecordOf("sess-live", { callsign: "Moss Tayberry" })] }] })
    expect(sessionIdOfReference(named, "Moss Tayberry")).toBe("sess-live")
    expect(sessionIdOfReference(named, "moss-tayberry")).toBe("sess-live")
    expect(sessionIdOfReference(named, "moss")).toBe("moss")
    expect(sessionIdOfReference(document, "amber otter")).toBe("sess-live")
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
