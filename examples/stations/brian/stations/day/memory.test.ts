import { describe, expect, test } from "bun:test"

import { decodeState, EMPTY_STATE, encodeState, hasRunOn, ranOn, type State } from "./memory"
import { EMPTY_CALENDAR } from "./calendar/state"
import { EMPTY_CALENDAR_OUTBOX, enqueueCalendarWrites } from "./calendar/outbox"
import { planningClockOf } from "./time"

const utc = (iso: string): number => Date.parse(iso)

const IDEA = { id: "l-1", name: { kind: "text" as const, line: "A richer station layout", isResolving: false }, isParked: true, isFiling: false, reason: "" }
const STATE: State = {
  blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: utc("2026-09-23T17:00:00Z"), end: utc("2026-09-23T18:30:00Z"), reason: "", repository: "" }],
  later: [{ ...IDEA, at: utc("2026-09-23T13:18:00Z") }],
  log: [{ at: utc("2026-09-23T12:05:00Z"), what: "north agreed", refers: { kind: "north", id: "project:p-tend" } }],
  ran: { "wrap-up": "2026-09-22" },
  calendar: EMPTY_CALENDAR,
  calendarOutbox: EMPTY_CALENDAR_OUTBOX,
  goals: [],
  goalProposals: [],
  norths: [{ scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedAt: utc("2026-09-23T12:05:00Z"), revision: 2, history: [{ line: "The first flow.", at: utc("2026-09-22T12:05:00Z") }, { line: "One working station flow, end to end.", at: utc("2026-09-23T12:05:00Z"), proposedBy: "s-notes" }] }],
  approvals: [{ scope: { kind: "project", id: "p-tend", name: "Tend" }, revision: 1, steer: [], approver: { kind: "user" }, intents: [], at: utc("2026-09-23T12:05:00Z") }],
  undo: {
    entries: [{ what: "cut Close the loop 14:00 – 15:30", before: [], after: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: utc("2026-09-23T17:00:00Z"), end: utc("2026-09-23T18:30:00Z"), reason: "", repository: "" }], later: { before: [], after: [{ ...IDEA, at: utc("2026-09-23T13:18:00Z") }] }, focus: { before: [], after: [] } }],
    position: 1,
    last: { kind: "act", isRefused: false, what: "cut Close the loop 14:00 – 15:30", reason: "", ids: ["b1"], at: utc("2026-09-23T12:10:00Z") },
  },
  starts: [
    { state: "refused", requestId: "start-b1-a", refusal: "The repository is not managed here: nowhere.", block: "b1", at: utc("2026-09-23T12:11:00Z") },
    { state: "accepted", requestId: "start-b1-b", slot: "slot-7", block: "b1", at: utc("2026-09-23T12:13:00Z") },
  ],
  focus: [],
  closure: [],
  afk: [],
  proposals: [{ id: "p-1", scope: { kind: "repo", id: "tend", name: "tend" }, line: "Notes into the intake flow.", proposedBy: "s-notes", block: "b1", at: utc("2026-09-23T13:40:00Z"), ticket: { title: "Fold the notes", filing: "asked", note: "" } }],
  assistant: { sessionId: "s-day", spawnedAt: utc("2026-09-23T11:00:00Z"), epochs: 2, grants: [{ sessionId: "s-day", epoch: "assistant-2", resources: ["w-1"], isMinted: true }] },
  assistantProposals: [{ id: "dp-1", kind: "block", title: "Review the intake", start: utc("2026-09-23T19:00:00Z"), end: utc("2026-09-23T20:00:00Z"), later: "", goalId: "", reason: "It fits before Wrap up.", at: utc("2026-09-23T11:05:00Z"), cut: "cut-1" }],
  specs: [{ id: "spec-l1", title: "Intake notes", later: "l1", state: "speccing", key: "ONE-9", sessionId: "s-spec", reason: "", at: utc("2026-09-23T13:00:00Z") }],
  unblocks: [{ id: "unblock-1", key: "ONE-13", blockedBy: "ONE-11", state: "unblocked", reason: "", at: utc("2026-09-23T13:10:00Z") }],
  lands: [{ block: "b1", id: "land-b1", state: "accepted", reason: "", prs: [11, 12], at: utc("2026-09-23T13:10:00Z"), end: { state: "Held", reason: "#12 CI · failing", at: utc("2026-09-23T14:00:00Z") } }],
  night: {
    list: [{ ref: { kind: "ticket", id: "t-9" }, note: "", at: utc("2026-09-23T21:00:00Z") }],
    window: { id: "n-1", epoch: "n-1", from: utc("2026-09-24T00:00:00Z"), until: utc("2026-09-24T10:00:00Z"), afkEpoch: "afk-1", endedAt: utc("2026-09-24T10:00:00Z"), endedBy: "the set hour" },
    started: [{ epoch: "n-1", item: "ticket:t-9", title: "Intake notes", block: "b-9", requestId: "night-a-b", refusal: "", at: utc("2026-09-24T00:00:00Z") }],
  },
  needs: {
    seen: [{ id: "worker:slot-7:2026-09-23T13:00:00.000Z", at: utc("2026-09-23T13:05:00Z") }],
    dismissed: [{ id: "start:b1:1", at: utc("2026-09-23T13:06:00Z") }],
    snoozed: [{ id: "report:r-1:1", title: "Report · Wed 23 Sep", until: utc("2026-09-23T14:06:00Z"), at: utc("2026-09-23T13:06:00Z") }],
  },
}

describe("nothing in the store is a wall-clock string", () => {
  test("blocks, rows of Later and log lines are written as UTC instants and read back as the same instants", () => {
    const written = encodeState(STATE)
    expect(written).toEqual({
      blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: "2026-09-23T17:00:00.000Z", end: "2026-09-23T18:30:00.000Z", reason: "", repository: "" }],
      later: [{ ...IDEA, at: "2026-09-23T13:18:00.000Z" }],
      log: [{ at: "2026-09-23T12:05:00.000Z", what: "north agreed", refers: { kind: "north", id: "project:p-tend" } }],
      ran: { "wrap-up": "2026-09-22" },
      calendar: { selectedCalendarIds: [], occurrences: [], allDay: [], syncedAt: null, prompt: { consumed: [], refused: [] } },
      calendarOutbox: { next: 1, writes: [], step: null },
      goals: [],
      goalProposals: [],
      norths: [{ scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedAt: "2026-09-23T12:05:00.000Z", revision: 2, history: [{ line: "The first flow.", at: "2026-09-22T12:05:00.000Z" }, { line: "One working station flow, end to end.", at: "2026-09-23T12:05:00.000Z", proposedBy: "s-notes" }] }],
      approvals: [{ scope: { kind: "project", id: "p-tend", name: "Tend" }, revision: 1, steer: [], approver: { kind: "user" }, intents: [], at: "2026-09-23T12:05:00.000Z" }],
      undo: {
        entries: [{ what: "cut Close the loop 14:00 – 15:30", before: [], after: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: "2026-09-23T17:00:00.000Z", end: "2026-09-23T18:30:00.000Z", reason: "", repository: "" }], later: { before: [], after: [{ ...IDEA, at: "2026-09-23T13:18:00.000Z" }] }, focus: { before: [], after: [] } }],
        position: 1,
        last: { kind: "act", isRefused: false, what: "cut Close the loop 14:00 – 15:30", reason: "", ids: ["b1"], at: "2026-09-23T12:10:00.000Z" },
      },
      starts: [
        { state: "refused", requestId: "start-b1-a", refusal: "The repository is not managed here: nowhere.", block: "b1", at: "2026-09-23T12:11:00.000Z" },
        { state: "accepted", requestId: "start-b1-b", slot: "slot-7", block: "b1", at: "2026-09-23T12:13:00.000Z" },
      ],
      focus: [],
      closure: [],
      afk: [],
      proposals: [{ id: "p-1", scope: { kind: "repo", id: "tend", name: "tend" }, line: "Notes into the intake flow.", proposedBy: "s-notes", block: "b1", at: "2026-09-23T13:40:00.000Z", ticket: { title: "Fold the notes", filing: "asked", note: "" } }],
      assistant: { sessionId: "s-day", spawnedAt: "2026-09-23T11:00:00.000Z", epochs: 2, grants: [{ sessionId: "s-day", epoch: "assistant-2", resources: ["w-1"], isMinted: true }] },
      assistantProposals: [{ id: "dp-1", kind: "block", title: "Review the intake", start: "2026-09-23T19:00:00.000Z", end: "2026-09-23T20:00:00.000Z", later: "", goalId: "", reason: "It fits before Wrap up.", at: "2026-09-23T11:05:00.000Z", cut: "cut-1" }],
      specs: [{ id: "spec-l1", title: "Intake notes", later: "l1", state: "speccing", key: "ONE-9", sessionId: "s-spec", reason: "", at: "2026-09-23T13:00:00.000Z" }],
      unblocks: [{ id: "unblock-1", key: "ONE-13", blockedBy: "ONE-11", state: "unblocked", reason: "", at: "2026-09-23T13:10:00.000Z" }],
      lands: [{ block: "b1", id: "land-b1", state: "accepted", reason: "", prs: [11, 12], at: "2026-09-23T13:10:00.000Z", end: { state: "Held", reason: "#12 CI · failing", at: "2026-09-23T14:00:00.000Z" } }],
      night: {
        list: [{ ref: { kind: "ticket", id: "t-9" }, note: "", at: "2026-09-23T21:00:00.000Z" }],
        window: { id: "n-1", epoch: "n-1", from: "2026-09-24T00:00:00.000Z", until: "2026-09-24T10:00:00.000Z", afkEpoch: "afk-1", endedAt: "2026-09-24T10:00:00.000Z", endedBy: "the set hour" },
        started: [{ epoch: "n-1", item: "ticket:t-9", title: "Intake notes", block: "b-9", requestId: "night-a-b", refusal: "", at: "2026-09-24T00:00:00.000Z" }],
      },
      needs: {
        seen: [{ id: "worker:slot-7:2026-09-23T13:00:00.000Z", at: "2026-09-23T13:05:00.000Z" }],
        dismissed: [{ id: "start:b1:1", at: "2026-09-23T13:06:00.000Z" }],
        snoozed: [{ id: "report:r-1:1", title: "Report · Wed 23 Sep", until: "2026-09-23T14:06:00.000Z", at: "2026-09-23T13:06:00.000Z" }],
      },
    })
    expect(decodeState(JSON.parse(JSON.stringify(written)))).toEqual(STATE)
  })

  test("a Take outside the blocks keeps its sides in the edit history across a restart: the Goal as it stood, the thing on tonight's list, the spec asked", () => {
    const goal = { id: "g-1", line: "Ship Day", agreedAt: utc("2026-09-23T12:00:00Z"), revision: 1, history: [{ line: "Ship Day", at: utc("2026-09-23T12:00:00Z") }] }
    const entry = { what: "took the Goal Ship Day", before: [], after: [], later: { before: [], after: [] }, focus: { before: [], after: [] },
      goals: { before: [], after: [goal] },
      tonight: { before: [], after: [{ ref: { kind: "ticket" as const, id: "t-9" }, note: "", at: utc("2026-09-23T21:00:00Z") }] },
      specs: { before: [], after: [STATE.specs[0]!] } }
    const taken: State = { ...STATE, goals: [goal], undo: { ...STATE.undo, entries: [entry], position: 1 } }
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(taken)))).undo.entries[0]).toEqual(entry)
  })

  test("a Day file written before Needs you remembers nothing seen, dismissed or snoozed", () => {
    const { needs: _older, ...legacy } = encodeState(STATE)
    expect(decodeState(legacy).needs).toEqual({ seen: [], dismissed: [], snoozed: [] })
  })

  test("a Day file written before Night reads back with an empty list and no night", () => {
    const { night: _older, ...legacy } = encodeState(STATE)
    expect(decodeState(legacy).night).toEqual({ list: [], started: [] })
  })

  test("queued Calendar writes survive restart and an older Day store starts with an empty outbox", () => {
    const queued = enqueueCalendarWrites(EMPTY_CALENDAR_OUTBOX, [{ kind: "blockMoved", block: STATE.blocks[0]! }], utc("2026-09-23T12:10:00Z"))
    expect(decodeState(encodeState({ ...STATE, calendarOutbox: queued })).calendarOutbox).toEqual(queued)
    const { calendarOutbox: _older, ...legacy } = encodeState(STATE)
    expect(decodeState(legacy).calendarOutbox).toEqual(EMPTY_CALENDAR_OUTBOX)
  })

  test("a block edge written as a wall-clock time is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: "14:00", end: "2026-09-23T18:30:00.000Z", reason: "", repository: "" }] }
    expect(() => decodeState(file)).toThrow("A block in day.json is not one: its edges must be UTC instants and its end after its start.")
  })

  test("a local date-time without its zone is refused", () => {
    const file = { ...encodeState(STATE), log: [{ at: "2026-09-23T09:05:00", what: "north agreed" }] }
    expect(() => decodeState(file)).toThrow("A log line in day.json is not one: it must carry a UTC instant and what happened.")
  })

  test("a block that ends before it starts is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: "2026-09-23T18:30:00.000Z", end: "2026-09-23T17:00:00.000Z", reason: "", repository: "" }] }
    expect(() => decodeState(file)).toThrow("A block in day.json is not one")
  })

  test("a block keeps the repository attached to it; one written before blocks had repositories holds none", () => {
    const attached = { ...encodeState(STATE), blocks: [{ ...encodeState(STATE).blocks[0]!, repository: "tend" }] }
    expect(decodeState(attached).blocks[0]!.repository).toBe("tend")
    const { repository: _, ...older } = encodeState(STATE).blocks[0]!
    expect(decodeState({ ...encodeState(STATE), blocks: [older] }).blocks[0]!.repository).toBe("")
  })

  test("a block's repository that is not one short line is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ ...encodeState(STATE).blocks[0]!, repository: "two\nlines" }] }
    expect(() => decodeState(file)).toThrow("A block in day.json is not one")
  })

  test("a block whose name is not a ticket, a project or a line of text is refused", () => {
    const file = { ...encodeState(STATE), blocks: [{ ...encodeState(STATE).blocks[0]!, name: { kind: "meeting", line: "Product sync" } }] }
    expect(() => decodeState(file)).toThrow("A block's name in day.json is not one: a ticket, a project or a line of text.")
  })

  test("a once-a-day mark keys a planning day, never a time", () => {
    const file = { ...encodeState(STATE), ran: { "wrap-up": "2026-09-23T21:00:00.000Z" } }
    expect(() => decodeState(file)).toThrow("The once-a-day marks in day.json must each name a planning day, YYYY-MM-DD.")
  })

  test("a store that has never been written reads as an empty day", () => {
    expect(decodeState(encodeState(EMPTY_STATE))).toEqual(EMPTY_STATE)
  })

  test("a store written before norths existed reads as a day with none", () => {
    expect(decodeState({ blocks: [], log: [], ran: {} })).toEqual(EMPTY_STATE)
  })

  test("a store written before calendar import existed reads an empty calendar without changing its older fields", () => {
    const { calendar: _, ...older } = encodeState(STATE)
    const read = decodeState(older)
    expect(read.calendar).toEqual(EMPTY_CALENDAR)
    expect(read.blocks).toEqual(STATE.blocks)
    expect(read.norths).toEqual(STATE.norths)
  })

  test("Goal suggestions are durable and older Day files start with none", () => {
    const proposed = {
      id: "suggestion-one", status: "pending" as const,
      source: { worker: "session-one", slot: "slot-7", requestId: "start-b1-b", block: "b1" },
      intent: { kind: "new" as const, line: "Make Day useful" },
      at: utc("2026-09-23T13:00:00Z"),
      ticket: { title: "A Day ticket", filing: "suggested" as const, note: "", attempts: 0 },
    }
    const state = { ...STATE, goalProposals: [proposed] }
    expect(decodeState(encodeState(state)).goalProposals).toEqual([proposed])
    const { goalProposals: _, ...older } = encodeState(state)
    expect(decodeState(older).goalProposals).toEqual([])
    const written = encodeState(state)
    expect(() => decodeState({ ...written, goalProposals: [written.goalProposals[0], written.goalProposals[0]] })).toThrow("two Goal suggestions")
  })

  test("a store written before the edit history existed reads with an empty one", () => {
    const { undo: _, ...before } = encodeState(STATE)
    expect(decodeState(before).undo).toEqual(EMPTY_STATE.undo)
  })

  test("a store written before Later existed reads with nothing in it, and its entries touched no row of Later", () => {
    const { later: _, ...before } = encodeState(STATE)
    const entries = before.undo.entries.map(({ later: __, ...entry }) => entry)
    const read = decodeState({ ...before, undo: { ...before.undo, entries } })
    expect(read.later).toEqual([])
    expect(read.undo.entries[0]!.later).toEqual({ before: [], after: [] })
  })

  test("a row of Later stamped with a wall-clock time is refused", () => {
    const file = encodeState(STATE)
    expect(() => decodeState({ ...file, later: [{ ...file.later[0]!, at: "10:18" }] })).toThrow("A row in Later in day.json is not one")
  })

  test("an edit history standing at a position it does not hold is refused, and so is a block in it that is not one", () => {
    const file = encodeState(STATE)
    expect(() => decodeState({ ...file, undo: { ...file.undo, position: 2 } })).toThrow("day.json's edit history stands at a position it does not hold.")
    expect(() => decodeState({ ...file, undo: { ...file.undo, entries: [{ what: "cut", before: [], after: [{ id: "b1", start: "14:00", end: "15:00" }] }] } })).toThrow("A block in day.json is not one")
  })

  test("a store written before workers were started from blocks reads with none; a start that is not asked, accepted into a slot or refused with the reason is refused", () => {
    const { starts: _, ...before } = encodeState(STATE)
    expect(decodeState(before).starts).toEqual([])
    const file = encodeState(STATE)
    expect(() => decodeState({ ...file, starts: [{ ...file.starts[1]!, slot: "" }] })).toThrow("A worker's start in day.json is not one")
    expect(() => decodeState({ ...file, starts: [{ ...file.starts[0]!, at: "10:11" }] })).toThrow("A worker's start in day.json is not one")
    expect(() => decodeState({ ...file, starts: [{ ...file.starts[0]!, state: "started" }] })).toThrow("A worker's start in day.json is not one")
  })

  test("two norths over one scope are refused: a scope has one north", () => {
    const file = encodeState(STATE)
    expect(() => decodeState({ ...file, norths: [...file.norths, file.norths[0]] })).toThrow("day.json holds two norths for project p-tend; a scope has one.")
  })
})

describe("every once-a-day rule keys on the planning day", () => {
  const buenosAires = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })

  test("a 21:00 Wrap up in Buenos Aires is filed under today, and a restart at 23:30 does not run it again", () => {
    const wrapUp = utc("2026-09-24T00:00:00Z")
    const after = ranOn(EMPTY_STATE, "wrap-up", buenosAires.dayOf(wrapUp))
    expect(after.ran).toEqual({ "wrap-up": "2026-09-23" })
    expect(hasRunOn(after, "wrap-up", buenosAires.dayOf(utc("2026-09-24T02:30:00Z")))).toBe(true)
  })

  test("tomorrow's Wrap up has not run, and another rule's mark says nothing about it", () => {
    const after = ranOn(EMPTY_STATE, "wrap-up", "2026-09-23")
    expect(hasRunOn(after, "wrap-up", buenosAires.dayOf(utc("2026-09-25T00:00:00Z")))).toBe(false)
    expect(hasRunOn(after, "report", "2026-09-23")).toBe(false)
  })
})
