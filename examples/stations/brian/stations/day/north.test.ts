import { describe, expect, test } from "bun:test"

import { agreeNorth, decodeApproval, decodeNorth, encodeApproval, encodeNorth, northOf, type North, type Scope } from "./north"

const utc = (iso: string): number => Date.parse(iso)

const TEND: Scope = { kind: "project", id: "p-tend", name: "Tend" }
const AI_SHARING: Scope = { kind: "repo", id: "ai-sharing", name: "ai-sharing" }
const BRIAN = { kind: "user" } as const

const first = agreeNorth([], { scope: TEND, line: "One working station flow, end to end.", steer: [], approver: BRIAN, at: utc("2026-09-21T12:05:00Z") })

describe("a north per scope", () => {
  test("the first line agreed for a scope is its north at revision 1, stamped when it was agreed", () => {
    expect(first.norths).toEqual([
      { scope: TEND, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 1, history: [{ line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] },
    ])
  })

  test("editing bumps the revision and appends the new line to the history, which keeps every line agreed", () => {
    const edited = agreeNorth(first.norths, { scope: TEND, line: "The morning, end to end.", steer: [], approver: BRIAN, at: utc("2026-09-21T15:40:00Z") })
    expect(edited.norths).toEqual([
      {
        scope: TEND,
        line: "The morning, end to end.",
        agreedAt: utc("2026-09-21T15:40:00Z"),
        revision: 2,
        history: [{ line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }, { line: "The morning, end to end.", at: utc("2026-09-21T15:40:00Z") }],
      },
    ])
  })

  test("several norths stand side by side, each keyed by its own scope; agreeing one leaves the other as it was", () => {
    const two = agreeNorth(first.norths, { scope: AI_SHARING, line: "Mirror Day once Brian says.", steer: [], approver: BRIAN, at: utc("2026-09-21T12:10:00Z") })
    const edited = agreeNorth(two.norths, { scope: TEND, line: "The morning, end to end.", steer: [], approver: BRIAN, at: utc("2026-09-21T15:40:00Z") })
    expect(edited.norths.map((north) => [north.scope.id, north.line, north.revision])).toEqual([["p-tend", "The morning, end to end.", 2], ["ai-sharing", "Mirror Day once Brian says.", 1]])
  })

  test("a scope's north is found by its kind and id, and a scope with none has none", () => {
    expect(northOf(first.norths, { kind: "project", id: "p-tend" })?.line).toBe("One working station flow, end to end.")
    expect(northOf(first.norths, { kind: "repo", id: "p-tend" })).toBeNull()
    expect(northOf(first.norths, { kind: "station", id: "day" })).toBeNull()
  })

  test("the line agreed again unchanged changes nothing and records nothing", () => {
    const again = agreeNorth(first.norths, { scope: TEND, line: "One working station flow, end to end.", steer: ["s-1"], approver: BRIAN, at: utc("2026-09-21T16:00:00Z") })
    expect(again).toEqual({ norths: first.norths, approval: null })
  })

  test("a scope renamed since keeps its north and wears the new name", () => {
    const renamed = agreeNorth(first.norths, { scope: { ...TEND, name: "Tend app" }, line: "The morning, end to end.", steer: [], approver: BRIAN, at: utc("2026-09-21T15:40:00Z") })
    expect(renamed.norths).toHaveLength(1)
    expect(renamed.norths[0]!.scope).toEqual({ kind: "project", id: "p-tend", name: "Tend app" })
  })
})

describe("the north is one line, never a paragraph", () => {
  test.each([
    ["a paragraph", "Finish the flow.\nThen the tests."],
    ["an empty line", ""],
    ["a line with space around it", " Finish the flow. "],
    ["a line past 200 characters", "x".repeat(201)],
  ])("%s is refused with the reason", (_, line) => {
    expect(() => agreeNorth(first.norths, { scope: TEND, line, steer: [], approver: BRIAN, at: utc("2026-09-21T15:40:00Z") })).toThrow("A north is one line of at most 200 characters, with nothing around it.")
  })
})

describe("approving a change records one tuple", () => {
  test("the revision, the steer Brian named, the approver and the outgoing intents; an empty steer sends nothing", () => {
    expect(first.approval).toEqual({ scope: TEND, revision: 1, steer: [], approver: BRIAN, intents: [], at: utc("2026-09-21T12:05:00Z") })
  })

  test("each session named in the steer gets one intent to hear the new revision, in the order named, once", () => {
    const steered = agreeNorth(first.norths, { scope: TEND, line: "The morning, end to end.", steer: ["s-2", "s-1", "s-2"], approver: BRIAN, at: utc("2026-09-21T15:40:00Z") })
    expect(steered.approval).toEqual({
      scope: TEND,
      revision: 2,
      steer: ["s-2", "s-1"],
      approver: BRIAN,
      intents: [{ kind: "north", to: "s-2", scope: TEND, revision: 2 }, { kind: "north", to: "s-1", scope: TEND, revision: 2 }],
      at: utc("2026-09-21T15:40:00Z"),
    })
  })
})

describe("on disk every time is an instant", () => {
  const north: North = first.norths[0]!

  test("a north and its approval are written as UTC instants and read back the same", () => {
    expect(encodeNorth(north)).toEqual({ scope: TEND, line: north.line, agreedAt: "2026-09-21T12:05:00.000Z", revision: 1, history: [{ line: north.line, at: "2026-09-21T12:05:00.000Z" }] })
    expect(decodeNorth(JSON.parse(JSON.stringify(encodeNorth(north))))).toEqual(north)
    expect(decodeApproval(JSON.parse(JSON.stringify(encodeApproval(first.approval!))))).toEqual(first.approval!)
  })

  test("a north stamped with a wall-clock time is refused", () => {
    expect(() => decodeNorth({ ...encodeNorth(north), agreedAt: "09:05" })).toThrow("A north in day.json is not one")
  })

  test("a north whose revision is not its history's length is refused", () => {
    expect(() => decodeNorth({ ...encodeNorth(north), revision: 2 })).toThrow("A north in day.json is not one")
  })

  test("a north over a scope kind Day does not know is refused", () => {
    expect(() => decodeNorth({ ...encodeNorth(north), scope: { kind: "team", id: "t", name: "T" } })).toThrow("A north in day.json is not one")
  })
})
