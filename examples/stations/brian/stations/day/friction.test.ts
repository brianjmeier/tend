/**
 * DAY-06 on Day's side (Brian, 2026-10-01): an agent in one of Day's flows
 * records friction it noticed — its judgment, with the facts Day already
 * holds as evidence when it judges them relevant; Day's assistant may
 * propose a retrospective on the friction of one station, which waits in
 * Needs you under that station's group and is never automatic; Brian's Take
 * asks the Retrospective through a `retrospect` request; what the
 * Retrospective found for that station stands under its group too.
 */

import { describe, expect, test } from "bun:test"

import { RETROSPECT, STOP_RETROSPECT, type Retrospects } from "./lib/friction"
import { dropRetrospective, factsOf, frictionRowsOf, heardRetrospects, heardStops, NO_FRICTION, noteFriction, proposeRetrospective, reopeningsOf, stopOpeningsOf, stopRetrospective, takeRetrospective, type FrictionRowInputs } from "./friction"
import type { DrawnNeedStation, Hop } from "./presentation"

const HOUR = 3_600_000
const NOW = Date.parse("2026-10-01T12:00:00Z")
const STATIONS: Readonly<Record<string, DrawnNeedStation>> = {
  day: { id: "day", title: "Day", icon: "sun" },
  workers: { id: "workers", title: "Workers", icon: "users" },
}
const stationOf = (id: string): DrawnNeedStation => STATIONS[id] ?? { id, title: id, icon: "shapes" }
const titleOf = (id: string): string => stationOf(id).title
const talkToDay = (compose: string): Hop => ({ label: "Ask Day about this", to: { kind: "day" }, compose })

const LOG = [
  { at: NOW - 2 * HOUR, what: "Workers refused · Night start · no repository" },
  { at: NOW - 30 * HOUR, what: "Day's proposal dropped · Plan the release" },
]
const facts = factsOf(LOG, NOW)
const ids = (() => {
  let n = 0
  return () => `fr-${++n}`
})()
const noted = (station = "day") => noteFriction(NO_FRICTION, { station, flow: "Night", step: "start", what: "The start was refused twice", why: "I had to propose a repository by hand", evidence: [facts[0]!.ref] }, { now: NOW, by: "s-assistant", facts, newId: ids, home: "day" })

describe("noticing friction", () => {
  test("Day offers the facts of the last day, each by a ref; older ones are not offered", () => {
    expect(facts).toEqual([{ ref: expect.stringMatching(/^fact:/), at: NOW - 2 * HOUR, headline: "Workers refused · Night start · no repository" }])
  })

  test("a record keeps the station, flow, step, what, why, the facts named as evidence copied in, and who noticed; a ref Day does not hold is refused by name", () => {
    const { book, record } = noted()
    expect(record).toEqual({ id: record.id, station: "day", flow: "Night", step: "start", what: "The start was refused twice", why: "I had to propose a repository by hand",
      evidence: [{ ref: facts[0]!.ref, at: NOW - 2 * HOUR, headline: "Workers refused · Night start · no repository" }], by: "s-assistant", at: NOW })
    expect(book.records).toEqual([record])
    expect(() => noteFriction(NO_FRICTION, { flow: "Night", what: "x", why: "y", evidence: ["fact:nope"] }, { now: NOW, by: "s", facts, newId: ids, home: "day" })).toThrow("Day holds no fact fact:nope; read frictionFacts for the ones it holds.")
  })

  test("a record with no station is Day's own; one with no flow, what or why is refused", () => {
    expect(noteFriction(NO_FRICTION, { flow: "Tidy", what: "x", why: "y" }, { now: NOW, by: "s", facts, newId: ids, home: "day" }).record).toMatchObject({ station: "day", step: "", evidence: [] })
    expect(() => noteFriction(NO_FRICTION, { flow: " ", what: "x", why: "y" }, { now: NOW, by: "s", facts, newId: ids, home: "day" })).toThrow("A friction record names its flow")
    expect(() => noteFriction(NO_FRICTION, { flow: "Tidy", what: "x", why: "" }, { now: NOW, by: "s", facts, newId: ids, home: "day" })).toThrow("why it felt wrong")
  })
})

describe("proposing a retrospective — never automatic", () => {
  const { book, record } = noted()
  const proposed = proposeRetrospective(book, { station: "day", records: [record.id], why: "Night refused two starts" }, { now: NOW + 1, by: "s-assistant", newId: () => "rp-1" })

  test("the assistant's proposal waits in Needs you under the station's group: Take asks the Retrospective, Drop in its ⋯, the hop its assistant", () => {
    const [row] = frictionRowsOf(inputs({ book: proposed.book }))
    expect(row).toMatchObject({
      id: "retro-proposal:rp-1", station: { title: "Day" }, title: "Run a retrospective on Day?", word: "Friction", headline: "1 record · Night refused two starts",
      target: "rp-1", lead: { action: "takeRetrospective", label: "Take", icon: "check" }, menu: [{ label: "Drop", action: "dropRetrospective", danger: true }],
      isBlocked: false, canDismiss: false, canSnooze: true,
    })
    expect(row!.hop.lead).toMatchObject({ label: "Talk to Day's assistant", to: { kind: "session", sessionId: "s-assistant" } })
  })

  test("records about another station are that station's retrospective; a record Day does not hold is refused; one proposal per station waits at a time", () => {
    const other = noted("workers")
    expect(() => proposeRetrospective(other.book, { station: "day", records: [other.record.id], why: "w" }, { now: NOW, by: "s", newId: () => "rp-2" })).toThrow(`${other.record.id} is about workers, not day: propose a retrospective on workers for it.`)
    expect(() => proposeRetrospective(book, { station: "day", records: ["fr-x"], why: "w" }, { now: NOW, by: "s", newId: () => "rp-2" })).toThrow("Day holds no friction record fr-x.")
    expect(() => proposeRetrospective(proposed.book, { station: "day", records: [record.id], why: "w" }, { now: NOW, by: "s", newId: () => "rp-2" })).toThrow("A retrospective on day already waits on Brian.")
    const onWorkers = proposeRetrospective(other.book, { station: "workers", records: [other.record.id], why: "Tidy folders twice" }, { now: NOW, by: "s", newId: () => "rp-3" })
    expect(frictionRowsOf(inputs({ book: onWorkers.book }))[0]).toMatchObject({ station: { title: "Workers" }, title: "Run a retrospective on Workers?" })
  })

  test("Take opens the retrospect request with the station by id and by title, the records in full and why; the row leaves; Drop takes the proposal away", () => {
    const taken = takeRetrospective(proposed.book, "rp-1", NOW + 2, titleOf)
    expect(taken.opening).toEqual({ id: "rp-1", kind: RETROSPECT, input: { station: "day", title: "Day", records: [record], why: "Night refused two starts" } })
    expect(frictionRowsOf(inputs({ book: taken.book }))).toEqual([])
    expect(() => takeRetrospective(taken.book, "rp-1", NOW + 3, titleOf)).toThrow("The Retrospective was already asked.")
    expect(dropRetrospective(proposed.book, "rp-1").proposals).toEqual([])
  })

  test("the Retrospective's answer is heard: accepted keeps the run, a refusal is a row Brian takes again (the refusal audit), and an ask the daemon lost is opened again", () => {
    const taken = takeRetrospective(proposed.book, "rp-1", NOW + 2, titleOf)
    expect(reopeningsOf(taken.book, new Set(), titleOf)).toEqual([taken.opening])
    expect(reopeningsOf(taken.book, new Set(["rp-1"]), titleOf)).toEqual([])
    const accepted = heardRetrospects(taken.book, new Map([["rp-1", { state: "settled", result: { accepted: true, run: "friction-rp-1" }, at: "x" }]]), titleOf, () => "rp-2")
    expect(accepted.heard).toEqual(["rp-1"])
    expect(accepted.lines).toEqual(["Retrospective started on Day's friction · friction-rp-1"])
    expect(accepted.book.proposals[0]).toMatchObject({ state: "accepted", run: "friction-rp-1" })
    const refused = heardRetrospects(taken.book, new Map([["rp-1", { state: "refused", refusal: "No program.", at: "x" }]]), titleOf, () => "rp-2")
    const [row] = frictionRowsOf(inputs({ book: refused.book }))
    expect(row).toMatchObject({ title: "Run a retrospective on Day?", word: "Refused", headline: "No program.", lead: { action: "takeRetrospective", label: "Take" } })
    expect(takeRetrospective(refused.book, "rp-1", NOW + 4, titleOf).opening.id).toBe("rp-1")
  })
})

describe("undoing a Take — Brian's ruling 2026-10-01: the Retrospective is asked to stop the run and archive it", () => {
  const { book, record } = noted()
  const proposed = proposeRetrospective(book, { station: "day", records: [record.id], why: "Night refused two starts" }, { now: NOW + 1, by: "s-assistant", newId: () => "rp-1" })
  const taken = takeRetrospective(proposed.book, "rp-1", NOW + 2, titleOf)
  const accepted = heardRetrospects(taken.book, new Map([["rp-1", { state: "settled", result: { accepted: true, run: "friction-rp-1" }, at: "x" }]]), titleOf, () => "rp-2").book
  const STOP = { id: "stop-rp-1", kind: STOP_RETROSPECT, input: { request: "rp-1" } } as const

  test("a run the Retrospective started is asked to stop at once; a Take not answered yet waits for its run, then is asked; no row stands meanwhile", () => {
    const stopping = stopRetrospective(accepted, "rp-1")
    expect(stopping.opening).toEqual(STOP)
    expect(stopping.book.proposals[0]).toMatchObject({ state: "stopping", run: "friction-rp-1" })
    expect(frictionRowsOf(inputs({ book: stopping.book }))).toEqual([])
    expect(stopOpeningsOf(stopping.book, new Set())).toEqual([STOP])
    expect(stopOpeningsOf(stopping.book, new Set(["stop-rp-1"]))).toEqual([])
    const early = stopRetrospective(taken.book, "rp-1")
    expect(early.opening).toBeNull()
    expect(stopOpeningsOf(early.book, new Set())).toEqual([])
    expect(reopeningsOf(early.book, new Set(), titleOf)).toEqual([taken.opening])
    const ran = heardRetrospects(early.book, new Map([["rp-1", { state: "settled", result: { accepted: true, run: "friction-rp-1" }, at: "x" }]]), titleOf, () => "rp-2")
    expect(ran.book.proposals[0]).toMatchObject({ state: "stopping", run: "friction-rp-1" })
    expect(stopOpeningsOf(ran.book, new Set())).toEqual([STOP])
    const neverRan = heardRetrospects(early.book, new Map([["rp-1", { state: "refused", refusal: "No program.", at: "x" }]]), titleOf, () => "rp-2")
    expect(neverRan.book.proposals).toEqual([{ ...proposed.book.proposals[0], id: "rp-2", state: "proposed", at: NOW + 2 }])
    expect(neverRan.lines).toEqual(["Retrospective on Day's friction refused · No program. · its friction is back in Needs you"])
  })

  test("the Retrospective's answer is heard: stopped, the run is gone but never the issues — its friction is back in Needs you as a proposal of its own, the changes withdrawn and kept logged; refused, it stands as accepted again, the refusal logged", () => {
    const stopping = stopRetrospective(accepted, "rp-1").book
    const stopped = heardStops(stopping, new Map([["stop-rp-1", { state: "settled", result: { stopped: true, run: "friction-rp-1", withdrawn: ["ask:a", "ask:b"], allowed: ["ask:c"] }, at: "x" }]]), titleOf, () => "rp-2")
    expect(stopped.heard).toEqual(["stop-rp-1"])
    expect(stopped.book.proposals).toEqual([{ ...proposed.book.proposals[0], id: "rp-2", state: "proposed", at: NOW + 2 }])
    expect(stopped.book.records).toEqual(stopping.records)
    expect(frictionRowsOf(inputs({ book: stopped.book }))).toEqual([expect.objectContaining({ id: "retro-proposal:rp-2", title: "Run a retrospective on Day?", word: "Friction", target: "rp-2" })])
    expect(stopped.lines).toEqual(["Retrospective on Day's friction stopped · its run friction-rp-1 archived · 2 staged changes withdrawn · 1 allowed change kept · its friction is back in Needs you"])
    expect(takeRetrospective(stopped.book, "rp-2", NOW + 5, titleOf).opening).toMatchObject({ id: "rp-2", input: { station: "day", records: [{ id: record.id }] } })
    const refused = heardStops(stopping, new Map([["stop-rp-1", { state: "refused", refusal: "No run for rp-1.", at: "x" }]]), titleOf, () => "rp-2")
    expect(refused.book.proposals[0]).toMatchObject({ state: "accepted", run: "friction-rp-1" })
    expect(refused.lines).toEqual(["The Retrospective did not stop its run on Day's friction · No run for rp-1."])
    expect(heardStops(stopping, new Map(), titleOf, () => "rp-2")).toEqual({ book: stopping, heard: [], lines: [] })
  })

  test("only a Take asked or answered stops: one proposed, refused or already stopping changes nothing", () => {
    expect(stopRetrospective(proposed.book, "rp-1")).toEqual({ book: proposed.book, opening: null })
    const stopping = stopRetrospective(accepted, "rp-1").book
    expect(stopRetrospective(stopping, "rp-1")).toEqual({ book: stopping, opening: null })
    expect(stopRetrospective(NO_FRICTION, "rp-x")).toEqual({ book: NO_FRICTION, opening: null })
  })
})

describe("what the Retrospective found", () => {
  const retrospects: Retrospects = { publishedAt: NOW, runs: [
    { requestId: "rp-1", run: "friction-rp-1", station: "workers", session: "s-r", state: "reported", findings: [{ id: "friction-rp-1:f0", severity: "medium", subject: "Tidy · folders", what: "Filing into a new folder took two tidies" }], improvements: [] },
    { requestId: "rp-2", run: "friction-rp-2", station: "day", session: "s-r2", state: "working", findings: [], improvements: [] },
  ] }

  test("each finding stands under the group of the station it is about, its hop the finding's desk in the Retrospective — one with no improvement needs Brian too (ruling 2026-10-01), never the Log only; a run still working shows nothing yet", () => {
    const rows = frictionRowsOf(inputs({ retrospects }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: "retro-finding:friction-rp-1:f0", station: { title: "Workers" }, title: "Filing into a new folder took two tidies", word: "Finding", headline: "Medium · Tidy · folders",
      lead: null, canDismiss: true, canSnooze: true,
    })
    expect(rows[0]!.severity).toBe("needs")
    expect(rows[0]!.hop.lead).toEqual({ label: "Open in Retrospective", to: { kind: "desk", station: "retrospective", desk: "friction-rp-1:f0" }, compose: "" })
  })
})

function inputs(over: Partial<FrictionRowInputs> = {}): FrictionRowInputs {
  return { book: NO_FRICTION, retrospects: { publishedAt: 0, runs: [] }, stationOf, talkToDay, retrospectiveId: "retrospective", ...over }
}
