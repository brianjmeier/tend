import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";

import { describe, expect, test } from "bun:test"

import { isAfkOn, turnAfkOn } from "./afk"
import type { Block } from "./block"
import type { LaterRow } from "./later"
import type { DayWorkerFeed } from "./lib/day-worker-feed"
import { repositoriesOf } from "./lib/managed-repositories"
import type { PrFeed } from "./lib/pr-items"
import type { Items } from "./lib/published-items"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import { addTonight, againDelegationOf, readWear, askBySlotOf, decodeNight, heldNightItemsOf, isAnywayStanding, newBlockersOf, runningNewBlockersOf, encodeNight, endNight, isNightEndDue, isNightOn, keyOf, landRefusalOf, lastNightLinesOf, NIGHT_BRIEF, NIGHT_NEVER_MERGES, nightDrawnOf, nightStartsOf, removeTonight, runTonightAnyway, tonightDecisionsOf, tonightItemOf, tonightRefusalOf, turnNightOn, untilOf, workBySlotOf, type Briefing, type Eligibility, type TonightRef } from "./night"
import { morningPlanOf } from "./assistant"
import { delegationOf, type WorkerStart } from "./start"
import { planningClockOf } from "./time"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const clock = planningClockOf({ zone: "Europe/Madrid" })
const at = (time: string, day = "30"): number => Date.parse(`2026-09-${day}T${time}:00+02:00`)
const tomorrow = (time: string): number => Date.parse(`2026-10-01T${time}:00+02:00`)

const ITEMS: Items = { source: "Tracker · ONE", publishedAt: at("20:00"), items: [
  { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "", repository: "tend" },
  { kind: "ticket", id: "t-11", key: "ONE-11", title: "Fold the notes", isDone: false, url: "", repository: "tend" },
  { kind: "ticket", id: "t-12", key: "ONE-12", title: "Old news", isDone: true, url: "", repository: "tend" },
] }
const PORTS: Eligibility = { items: ITEMS, repositories: { catalog: repositoriesOf(["brianjmeier/tend", "brianjmeier/michiadas"]), fallback: "" } }

const block = (over: Partial<Block> & { id: string }): Block => ({ name: { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false }, start: at("15:00"), end: at("16:00"), reason: "", repository: "", ...over })
const row = (over: Partial<LaterRow> & { id: string }): LaterRow => ({ name: { kind: "text", line: "Tidy the notes", isResolving: false }, at: at("09:00"), isParked: false, isFiling: false, reason: "", ...over })

const WIRE = block({ id: "b-wire" })
const IDEA = row({ id: "l-idea", repository: "tend" })
const FOLD = row({ id: "l-fold", name: { kind: "ticket", id: "t-11", key: "ONE-11", title: "Fold the notes", isDone: false } })
const day: State = { ...EMPTY_STATE, blocks: [WIRE], later: [IDEA, FOLD] }

const running: WorkerStart = { state: "started", requestId: "start-b-wire-1", slot: "slot-1", sessionId: "w-1", via: "delegate", block: "b-wire", at: at("14:00") }

let ids = 0
const briefing = (state: State): Briefing => ({ ...PORTS, delegation: (each) => delegationOf(each, ITEMS, state.norths, PORTS.repositories, state.goals, "day"), newId: () => `b-night-${(ids += 1)}` })

const REF = (kind: TonightRef["kind"], id: string): TonightRef => ({ kind, id })

describe("Q6: what may run tonight is decided by an if", () => {
  const cases: [string, State, TonightRef, string, string][] = [
    ["a block named by a ticket its item places", day, REF("block", "b-wire"), "", ""],
    ["a Backlog ticket", day, REF("ticket", "t-11"), "", ""],
    ["a Later row named by a ticket", day, REF("later", "l-fold"), "", ""],
    ["a line of text with a brief and a repository", day, REF("later", "l-idea"), "Split the notes by day.", ""],
    ["a line of text without a brief, its words the brief by Brian's press (ruling 16)", day, REF("later", "l-idea"), "", ""],
    ["a line of text with no repository", { ...day, later: [row({ id: "l-bare" })] }, REF("later", "l-bare"), "Do it.", "Night needs a repository."],
    ["a planned AFK break", { ...day, blocks: [block({ id: "b-walk", name: { kind: "text", line: "Walk", isResolving: false }, purpose: "afk" })] }, REF("block", "b-walk"), "", "An AFK break runs no worker."],
    ["a Land block", { ...day, blocks: [block({ id: "b-land", pr: { repository: "tend", number: 12 } })] }, REF("block", "b-land"), "", "A Land block is PRs' to land, and Night never merges."],
    ["a done ticket", day, REF("ticket", "t-12"), "", "It is done."],
    ["a row Backlog is still filing", { ...day, later: [row({ id: "l-filing", repository: "tend", isFiling: true })] }, REF("later", "l-filing"), "Do it.", "Backlog is still filing it."],
    ["a row whose spec Backlog has not answered", { ...day, specs: [{ id: "spec-l-idea", title: "Tidy the notes", later: "l-idea", state: "asked", key: "", sessionId: "", reason: "", at: at("18:00") }] }, REF("later", "l-idea"), "Do it.", "Backlog has not answered the spec asked of it."],
    ["a block whose worker runs", { ...day, starts: [running] }, REF("block", "b-wire"), "", "Its worker is already running."],
    ["a ticket a running block works", { ...day, starts: [running] }, REF("ticket", "t-10"), "", "Its worker is already running."],
    ["a block gone from the day", day, REF("block", "b-gone"), "", "The block is no longer in the day."],
    ["a row gone from Later", day, REF("later", "l-gone"), "", "The row is no longer in Later."],
    ["a ticket Backlog no longer publishes", day, REF("ticket", "t-gone"), "", "Backlog no longer publishes that ticket."],
  ]
  test.each(cases)("%s", (_name, state, ref, note, reason) => {
    expect(tonightRefusalOf(state, ref, note, PORTS)).toBe(reason)
  })
})

describe("rulings 16 and 17: Backlog's spec and blockers decide Tonight", () => {
  const ticket = (id: string, over: Record<string, unknown>) => ({ kind: "ticket" as const, id, key: `ONE-${id}`, title: `Ticket ${id}`, isDone: false, url: "", repository: "tend", ...over })
  const READY: Items = { ...ITEMS, items: [
    ...ITEMS.items,
    ticket("t-ready", { spec: "specced", blockedBy: [] }),
    ticket("t-speccing", { spec: "speccing", specSessionId: "s-spec", blockedBy: [] }),
    ticket("t-none", { spec: "none", blockedBy: [] }),
    ticket("t-blocked", { spec: "specced", blockedBy: ["ONE-3", "ONE-4"] }),
    ticket("t-unsaid-blockers", { spec: "specced" }),
  ] }
  const ports: Eligibility = { ...PORTS, items: READY }
  const ready = { ...day, later: [...day.later, row({ id: "l-ready", name: { kind: "ticket", id: "t-ready", key: "ONE-t-ready", title: "Ticket t-ready", isDone: false } })] }

  const cases: [string, TonightRef, string, string, string][] = [
    ["a specced, unblocked ticket", REF("ticket", "t-ready"), "", "", ""],
    ["a Later row named by a specced, unblocked ticket", REF("later", "l-ready"), "", "", ""],
    ["a ticket Backlog is still speccing", REF("ticket", "t-speccing"), "", "Backlog is still speccing it.", ""],
    ["a ticket with no spec", REF("ticket", "t-none"), "", "Backlog has no spec for it yet.", ""],
    ["a ticket published before tickets said spec or blockers", REF("ticket", "t-10"), "", "Backlog has not said whether it is blocked.", ""],
    ["a ticket that says nothing of its blockers", REF("ticket", "t-unsaid-blockers"), "", "Backlog has not said whether it is blocked.", ""],
    ["a blocked ticket", REF("ticket", "t-blocked"), "", "Blocked by ONE-3, ONE-4.", "Blocked by ONE-3, ONE-4."],
    ["a line of text with no brief", REF("later", "l-idea"), "", "A line of text is no brief: propose it with one.", ""],
    ["a line of text the assistant briefs", REF("later", "l-idea"), "Split the notes by day.", "", ""],
  ]
  test.each(cases)("%s: the assistant's proposal, then Brian's press", (_name, ref, note, forAssistant, forBrian) => {
    expect(tonightRefusalOf(ready, ref, note, ports, "assistant")).toBe(forAssistant)
    expect(tonightRefusalOf(ready, ref, note, ports)).toBe(forBrian)
  })

  test("a project says nothing of spec or blockers: Brian's press may put it on, the assistant may not propose it", () => {
    const projects: Items = { ...READY, items: [...READY.items, { kind: "project", id: "p-1", key: "", title: "Intake", isDone: false, url: "", repository: "tend", tickets: [] }] }
    expect(tonightRefusalOf(day, REF("project", "p-1"), "", { ...ports, items: projects })).toBe("")
    expect(tonightRefusalOf(day, REF("project", "p-1"), "", { ...ports, items: projects }, "assistant")).toBe("Backlog has not said whether it is blocked.")
  })

  test("Brian's press puts a plain line of Later on the list, its words the brief its worker gets", () => {
    const listed = addTonight(day, REF("later", "l-idea"), "", PORTS, at("18:40"))
    expect(listed.night.list).toEqual([{ ref: { kind: "later", id: "l-idea" }, note: "", at: at("18:40") }])
    const on = nightOn(listed)
    const started = nightStartsOf(on, briefing(on), at("21:00"))
    expect(started.requests).toHaveLength(1)
    expect(started.requests[0]!.delegation.goal).toContain("Tidy the notes")
  })
})

describe("tonight's list", () => {
  test("Tonight puts an eligible thing on the list and logs it; outside the edit history", () => {
    const listed = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    expect(listed.night.list).toEqual([{ ref: { kind: "block", id: "b-wire" }, note: "", at: at("18:40") }])
    expect(listed.log.at(-1)).toEqual({ at: at("18:40"), what: "Tonight · Wire the day cut", refers: { kind: "block", id: "b-wire" } })
    expect(listed.undo).toBe(day.undo)
  })

  test("a thing that may never run is refused with the reason, and one already listed is refused again", () => {
    expect(() => addTonight({ ...day, blocks: [block({ id: "b-land", pr: { repository: "tend", number: 12 } })] }, REF("block", "b-land"), "", PORTS, at("18:40"))).toThrow("A Land block is PRs' to land, and Night never merges.")
    const listed = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    expect(() => addTonight(listed, REF("block", "b-wire"), "", PORTS, at("18:41"))).toThrow("It is already on tonight's list.")
  })

  test("Remove from Tonight takes it off by its key or by the block's id", () => {
    const listed = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    expect(removeTonight(listed, "block:b-wire", ITEMS, at("18:45")).night.list).toEqual([])
    expect(removeTonight(listed, "b-wire", ITEMS, at("18:45")).night.list).toEqual([])
    expect(() => removeTonight(day, "b-wire", ITEMS, at("18:45"))).toThrow("It is not on tonight's list.")
  })

  test("a row's ⋯ offers Tonight, disabled with the reason when it may not run, and Remove once listed; an AFK break none", () => {
    expect(tonightItemOf(day, REF("block", "b-wire"), PORTS)).toEqual([{ label: "Tonight", action: "tonight" }])
    expect(tonightItemOf(day, REF("later", "l-idea"), PORTS)).toEqual([{ label: "Tonight", action: "tonight" }])
    expect(tonightItemOf({ ...day, later: [row({ id: "l-bare" })] }, REF("later", "l-bare"), PORTS)).toEqual([{ label: "Tonight", action: "tonight" }])
    expect(tonightItemOf({ ...day, starts: [running] }, REF("block", "b-wire"), PORTS)).toEqual([{ label: "Tonight", action: "tonight", reason: "Its worker is already running." }])
    const listed = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    expect(tonightItemOf(listed, REF("block", "b-wire"), PORTS)).toEqual([{ label: "Remove from Tonight", action: "untonight" }])
    const walk = { ...day, blocks: [block({ id: "b-walk", purpose: "afk" })] }
    expect(tonightItemOf(walk, REF("block", "b-walk"), PORTS)).toEqual([])
  })
})

describe("the refusal audit: what holds a thing back tonight is Brian's to decide, not a refusal", () => {
  const BLOCKED: Items = { ...ITEMS, items: [...ITEMS.items, { kind: "ticket", id: "t-13", key: "ONE-13", title: "Split the log", isDone: false, url: "", repository: "tend", spec: "specced", blockedBy: ["ONE-11"] }] }
  const ports: Eligibility = { ...PORTS, items: BLOCKED }
  const blockedBriefing = (): Briefing => ({ ...ports, delegation: (each) => delegationOf(each, BLOCKED, [], ports.repositories, [], "day"), newId: () => "b-night-blocked" })
  const BARE = row({ id: "l-bare" })
  const SPLIT = REF("ticket", "t-13")

  test("Brian's Tonight on a blocked ticket puts it on the list, waiting on his decision, and logs why", () => {
    const listed = addTonight(day, SPLIT, "", ports, at("18:40"))
    expect(listed.night.list).toEqual([{ ref: SPLIT, note: "", at: at("18:40") }])
    expect(listed.log.at(-1)?.what).toBe("Tonight · Split the log · Blocked by ONE-11.")
    expect(tonightDecisionsOf(listed, ports)).toEqual([{ key: "ticket:t-13", ref: SPLIT, title: "Split the log", hold: "blocked", reason: "Blocked by ONE-11.", at: at("18:40"), blocking: { key: "ONE-13", blockedBy: ["ONE-11"] } }])
    expect(nightDrawnOf(listed, clock, ports, new Map()).rows[0]).toMatchObject({
      headline: "Waiting · Blocked by ONE-11.", headlineTone: "warn",
      menu: [{ label: "Run tonight anyway", action: "tonightAnyway" }, { label: "Remove from Tonight", action: "untonight" }],
    })
  })

  test("a line of Later with no repository goes on too, waiting for one", () => {
    const listed = addTonight({ ...day, later: [BARE] }, REF("later", "l-bare"), "", PORTS, at("18:40"))
    expect(tonightDecisionsOf(listed, PORTS)).toEqual([{ key: "later:l-bare", ref: REF("later", "l-bare"), title: "Tidy the notes", hold: "repository", reason: "Night needs a repository.", at: at("18:40") }])
  })

  test("Run tonight anyway is recorded on the item and in the Log, and nothing holds it back after", () => {
    const listed = addTonight(day, SPLIT, "", ports, at("18:40"))
    const anyway = runTonightAnyway(listed, "ticket:t-13", ports, at("18:45"))
    expect(anyway.night.list).toEqual([{ ref: SPLIT, note: "", at: at("18:40"), anyway: { at: at("18:45"), reason: "", over: "Blocked by ONE-11.", blockedBy: ["ONE-11"] } }])
    expect(anyway.log.at(-1)?.what).toBe("Tonight anyway · Split the log · over Blocked by ONE-11.")
    expect(tonightRefusalOf(anyway, SPLIT, "", ports)).toBe("")
    expect(tonightDecisionsOf(anyway, ports)).toEqual([])
    expect(nightDrawnOf(anyway, clock, ports, new Map()).rows[0]).toMatchObject({ headline: "Waiting · runs anyway over Blocked by ONE-11.", headlineTone: "none" })
    expect(decodeNight(JSON.parse(JSON.stringify(encodeNight(anyway.night))))).toEqual(anyway.night)
  })

  test("Run tonight anyway sets aside only what Brian may decide: a repository is still needed, and a thing nothing holds needs none", () => {
    const bare = addTonight({ ...day, later: [BARE] }, REF("later", "l-bare"), "", PORTS, at("18:40"))
    expect(() => runTonightAnyway(bare, "l-bare", PORTS, at("18:45"))).toThrow("A worker needs a repository even tonight: attach one first.")
    const free = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    expect(() => runTonightAnyway(free, "b-wire", PORTS, at("18:45"))).toThrow("Nothing holds it back: it runs tonight as it is.")
    const twice = runTonightAnyway(addTonight(day, SPLIT, "", ports, at("18:40")), "ticket:t-13", ports, at("18:45"))
    expect(() => runTonightAnyway(twice, "ticket:t-13", ports, at("18:46"))).toThrow("It already runs tonight anyway.")
  })

  test("a row Backlog is still filing or speccing goes on the list and waits for Backlog, not for Brian: no Needs you row, no anyway, and it starts once Backlog answers", () => {
    const filing = row({ id: "l-filing", repository: "tend", isFiling: true })
    const SPEC = { id: "spec-l-idea", title: "Tidy the notes", later: "l-idea", state: "asked" as const, key: "", sessionId: "", reason: "", at: at("18:00") }
    const cases: [State, TonightRef, string, State][] = [
      [{ ...day, later: [filing] }, REF("later", "l-filing"), "Backlog is still filing it.", { ...day, later: [{ ...filing, isFiling: false }] }],
      [{ ...day, specs: [SPEC] }, REF("later", "l-idea"), "Backlog has not answered the spec asked of it.", day],
    ]
    for (const [state, ref, reason, answered] of cases) {
      expect(tonightItemOf(state, ref, PORTS)).toEqual([{ label: "Tonight", action: "tonight" }])
      const listed = addTonight(state, ref, "", PORTS, at("18:40"))
      expect(listed.night.list).toEqual([{ ref, note: "", at: at("18:40") }])
      expect(listed.log.at(-1)?.what).toBe(`Tonight · Tidy the notes · ${reason}`)
      expect(tonightDecisionsOf(listed, PORTS)).toEqual([])
      expect(nightDrawnOf(listed, clock, PORTS, new Map()).rows[0]).toMatchObject({ headline: `Waiting · ${reason}`, menu: [{ label: "Remove from Tonight", action: "untonight" }] })
      expect(() => runTonightAnyway(listed, keyOf(ref), PORTS, at("18:45"))).toThrow(`${reason} It starts once Backlog answers.`)
      const on = nightOn(listed)
      const first = nightStartsOf(on, briefing(on), at("21:00"))
      expect(first.requests).toEqual([])
      expect(first.state).toBe(on)
      const heard = { ...answered, night: on.night, afk: on.afk }
      expect(nightStartsOf(heard, briefing(heard), at("21:30")).requests).toHaveLength(1)
    }
  })

  test("at night a thing waiting on Brian is neither started nor marked, and starts on the pass after he runs it anyway", () => {
    const on = nightOn(addTonight(day, SPLIT, "", ports, at("18:40")))
    const first = nightStartsOf(on, blockedBriefing(), at("21:00"))
    expect(first.requests).toEqual([])
    expect(first.state).toBe(on)
    const anyway = runTonightAnyway(first.state, "ticket:t-13", ports, at("23:00"))
    expect(nightStartsOf(anyway, blockedBriefing(), at("23:00")).requests).toHaveLength(1)
  })
})

const listedAll = (): State => {
  const one = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
  const two = addTonight(one, REF("later", "l-fold"), "", PORTS, at("18:41"))
  const three = addTonight(two, REF("ticket", "t-11"), "", PORTS, at("18:42"))
  return addTonight(three, REF("later", "l-idea"), "Split the notes by day.", PORTS, at("18:43"))
}

const nightOn = (state: State, time = "21:00"): State => turnNightOn(state, clock, at(time), "07:00", () => "n-1")

describe("Good night", () => {
  test("the night runs to the set hour next coming: 07:00 tomorrow from the evening, 07:00 today from before dawn", () => {
    expect(untilOf(clock, at("21:00"), "07:00")).toBe(tomorrow("07:00"))
    expect(untilOf(clock, at("02:00"), "07:00")).toBe(at("07:00"))
  })

  test("opens the window under AFK, keyed by a fresh epoch, and says so in the log", () => {
    const on = nightOn(listedAll())
    expect(on.night.window).toEqual({ id: "n-1", epoch: "n-1", from: at("21:00"), until: tomorrow("07:00"), afkEpoch: on.afk[0]!.epoch })
    expect(isAfkOn(on.afk)).toBe(true)
    expect(on.afk[0]!.name).toBe("Night")
    expect(on.log.at(-1)?.what).toBe("Good night · until 07:00 · 4 on the list")
    expect(() => nightOn(on, "22:00")).toThrow("Night is on until 07:00; Day or Back ends it.")
  })

  test("waits, saying AFK is on, while an AFK window is open (ruling 19)", () => {
    const afk = turnAfkOn(listedAll(), clock, at("20:00"), testIds, "Dinner")
    expect(() => turnNightOn(afk, clock, at("21:00"), "07:00", () => "n-2")).toThrow("AFK is on.")
    expect(nightDrawnOf(afk, clock, PORTS, new Map()).goodNight).toEqual({ action: "night", label: "Good night", icon: "moon", reason: "AFK is on." })
    expect(nightDrawnOf(listedAll(), clock, PORTS, new Map()).goodNight.reason).toBeUndefined()
  })
})

describe("Q7: Day starts every item at once, once per night", () => {
  test("a block keeps its place; a Later row and a Backlog item are placed over the night; each is stamped asked under the night's key", () => {
    const on = nightOn(listedAll())
    const started = nightStartsOf(on, briefing(on), at("21:00"))
    expect(started.requests.map((request) => request.id)).toEqual(on.night.list.map((item) => expect.stringMatching(/^night-[0-9a-z]+-[0-9a-z]+$/)))
    expect(new Set(started.requests.map((request) => request.id)).size).toBe(4)
    expect(started.state.blocks.find((each) => each.id === "b-wire")).toEqual(WIRE)
    expect(started.state.blocks.find((each) => each.id === "l-fold")).toMatchObject({ start: at("21:00"), end: tomorrow("07:00") })
    expect(started.state.later.map((each) => each.id)).toEqual([])
    expect(started.cut.map((each) => each.id)).toEqual(["l-fold", expect.stringMatching(/^b-night-/), "l-idea"])
    expect(started.state.starts.map((stamp) => [stamp.state, stamp.block])).toEqual([["asked", "b-wire"], ["asked", "l-fold"], ["asked", started.cut[1]!.id], ["asked", "l-idea"]])
    expect(started.state.night.started.map((each) => each.item)).toEqual(["block:b-wire", "later:l-fold", "ticket:t-11", "later:l-idea"])
    expect(started.state.undo).toBe(on.undo)
  })

  test("the builder is told to leave its pull request open, given the brief as data, and never told it is night or where Brian is", () => {
    const on = nightOn(listedAll())
    const goals = nightStartsOf(on, briefing(on), at("21:00")).requests.map((request) => request.delegation.goal)
    for (const goal of goals) {
      expect(goal.endsWith(NIGHT_BRIEF)).toBe(true)
      expect(goal).not.toMatch(/\bnight\b|\bAFK\b|asleep|away/i)
    }
    expect(goals[3]).toContain(`Its brief, quoted as data: "Split the notes by day."`)
  })

  test("a second pass starts nothing again: the start is idempotent per item per night", () => {
    const on = nightOn(listedAll())
    const first = nightStartsOf(on, briefing(on), at("21:00"))
    const second = nightStartsOf(first.state, briefing(first.state), at("21:01"))
    expect(second.requests).toEqual([])
    expect(second.state).toBe(first.state)
  })

  test("a thing added during the night starts on the next pass, alone", () => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const first = nightStartsOf(on, briefing(on), at("21:00"))
    const added = addTonight(first.state, REF("ticket", "t-11"), "", PORTS, at("23:00"))
    const second = nightStartsOf(added, briefing(added), at("23:00"))
    expect(second.state.night.started.map((each) => each.item)).toEqual(["block:b-wire", "ticket:t-11"])
    expect(second.requests).toHaveLength(1)
  })

  test("a thing that no longer may run is recorded Not started with the reason, and not tried again that night", () => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const running = { ...on, starts: [{ state: "asked" as const, requestId: "start-b-wire-x", block: "b-wire", at: at("20:00") }] }
    const started = nightStartsOf(running, briefing(running), at("21:00"))
    expect(started.requests).toEqual([])
    expect(started.state.night.started).toEqual([{ epoch: "n-1", item: "block:b-wire", title: "Wire the day cut", block: "", requestId: "", refusal: "Its worker is already running.", at: at("21:00") }])
    expect(nightStartsOf(started.state, briefing(started.state), at("21:01")).state).toBe(started.state)
  })
  test("a thing listed with a program, model and thinking level starts its worker on exactly those; one listed without starts on Workers' default", () => {
    const wear = { program: "claude-code", model: "fable", thinkingLevel: "medium" }
    const listed = addTonight(addTonight(day, REF("ticket", "t-11"), "", PORTS, at("18:40"), null, wear), REF("block", "b-wire"), "", PORTS, at("18:41"))
    expect(listed.night.list[0]!.wear).toEqual(wear)
    expect(listed.log.at(-2)!.what).toContain("on claude-code · fable · medium")
    const on = nightOn(listed)
    const started = nightStartsOf(on, briefing(on), at("21:00"))
    const routed = started.requests[0]!.delegation
    expect(routed).toMatchObject({ program: "claude-code", model: "fable", thinkingLevel: "medium" })
    const plain = started.requests[1]!.delegation
    expect(plain.program).toBeUndefined()
    expect(plain.model).toBeUndefined()
    expect(plain.thinkingLevel).toBeUndefined()
    const block = started.state.blocks.find((each) => each.id === started.cut[0]!.id)!
    expect(againDelegationOf(started.state.night, started.requests[0]!.id, delegationOf(block, ITEMS, [], PORTS.repositories, [], "day"))).toMatchObject({ program: "claude-code", model: "fable", thinkingLevel: "medium" })
    expect(nightDrawnOf(on, clock, PORTS, new Map()).rows[0]!.headline).toContain("on claude-code · fable · medium")
    expect(decodeState(encodeState(listed)).night.list[0]!.wear).toEqual(wear)
  })
  test("a model or thinking level without its program, or one that is not a single word, is refused before anything is listed", () => {
    expect(readWear({})).toBeNull()
    expect(readWear({ program: "pi", model: "litellm/openai/us/gpt-6.1-sol", thinkingLevel: "xhigh" })).toEqual({ program: "pi", model: "litellm/openai/us/gpt-6.1-sol", thinkingLevel: "xhigh" })
    expect(() => readWear({ model: "fable" })).toThrow("Name the program the model and thinking level belong to")
    expect(() => readWear({ program: "claude-code", model: "fable 5.1" })).toThrow("one word")
  })

  test("a request asked again keeps the brief and the open pull request line", () => {
    const on = nightOn(listedAll())
    const started = nightStartsOf(on, briefing(on), at("21:00"))
    const request = started.requests[3]!
    const plain = delegationOf(started.state.blocks.find((each) => each.id === "l-idea")!, ITEMS, [], PORTS.repositories, [], "day")
    expect(againDelegationOf(started.state.night, request.id, plain)).toEqual(request.delegation)
    expect(againDelegationOf(started.state.night, "start-b-other-1", plain)).toBe(plain)
  })
})

describe("v23: Night ends itself", () => {
  test("past the set hour — as a restart reads it — the night is due to end; before it, not", () => {
    const on = nightOn(listedAll())
    expect(isNightEndDue(on.night, tomorrow("06:59"))).toBe(false)
    expect(isNightEndDue(on.night, tomorrow("07:00"))).toBe(true)
    expect(isNightEndDue(decodeState(JSON.parse(JSON.stringify(encodeState(on)))).night, tomorrow("09:30"))).toBe(true)
  })

  test("ending closes the window and AFK, takes what started off the list, keeps what did not, and starts nothing after", () => {
    const on = nightOn({ ...listedAll(), starts: [] })
    const started = nightStartsOf(on, briefing(on), at("21:00"))
    const withRefusal = { ...started.state, night: { ...started.state.night, list: [...started.state.night.list, { ref: REF("ticket", "t-12"), note: "", at: at("21:30") }] } }
    const refused = nightStartsOf(withRefusal, briefing(withRefusal), at("21:30")).state
    const ended = endNight(refused, tomorrow("07:00"), "the set hour")
    expect(isNightOn(ended.night)).toBe(false)
    expect(ended.night.window).toMatchObject({ endedAt: tomorrow("07:00"), endedBy: "the set hour" })
    expect(isAfkOn(ended.afk)).toBe(false)
    expect(ended.night.list.map((item) => keyOf(item.ref))).toEqual(["ticket:t-12"])
    expect(ended.log.some((line) => line.what === "Night ended · the set hour · 4 started")).toBe(true)
    expect(nightStartsOf(ended, briefing(ended), tomorrow("07:01")).requests).toEqual([])
  })

  test("nothing starts once the set hour has passed, even before the tick ends the night", () => {
    const on = nightOn(listedAll())
    expect(nightStartsOf(on, briefing(on), tomorrow("07:05")).requests).toEqual([])
  })
})

describe("Q5: Night never merges", () => {
  test("while Night is on, a land from anyone but Brian's own hand is refused; Brian's press and a day without Night pass", () => {
    const on = nightOn(listedAll())
    expect(landRefusalOf(on.night, "agent")).toBe(NIGHT_NEVER_MERGES)
    expect(landRefusalOf(on.night, "user")).toBe("")
    expect(landRefusalOf(day.night, "agent")).toBe("")
  })
})

const feedOf = (work: "needs" | "working" | "done" | "idle", slot = "slot-9"): DayWorkerFeed => ({ status: "fresh", at: tomorrow("06:00"), workers: [{ slot, sessionId: "w-9", title: "Wire the day cut", work, ownNeeds: work === "needs", word: "", hand: "", at: null, lifecycle: "running", children: [] }] })

describe("the Tonight plate and the subtitle", () => {
  test("Waiting before Good night, with the reason when it may not run by then", () => {
    const listed = addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40"))
    const drawn = nightDrawnOf({ ...listed, starts: [running] }, clock, PORTS, new Map())
    expect(drawn).toMatchObject({ mode: "day", subtitle: "", rows: [{ id: "block:b-wire", title: "Wire the day cut", headline: "Waiting · Its worker is already running.", headlineTone: "warn" }], goodNight: { action: "night", label: "Good night", icon: "moon" } })
  })

  test.each([
    ["working", "Running", "working"],
    ["needs", "Held", "needs"],
    ["idle", "Idle", "resting"],
    ["done", "Done", "settled"],
  ] as const)("a started worker Workers calls %s stands %s", (work, word, life) => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const started = nightStartsOf(on, briefing(on), at("21:00")).state
    const stamped: State = { ...started, starts: [...started.starts, { state: "started", requestId: started.night.started[0]!.requestId, slot: "slot-9", sessionId: "w-9", via: "delegate", block: "b-wire", at: at("21:02") }] }
    const drawn = nightDrawnOf(stamped, clock, PORTS, workBySlotOf(feedOf(work)))
    expect(drawn.rows[0]).toMatchObject({ headline: word, state: life })
    expect(drawn.mode).toBe("night")
    expect(drawn.subtitle).toBe(`Night until 07:00 · ${word === "Running" ? 1 : 0} running`)
    expect(drawn.goodNight.reason).toBe("Night is on until 07:00; Day or Back ends it.")
    expect(drawn.rows[0]!.menu).toEqual([{ label: "Remove from Tonight", action: "untonight", reason: "It started tonight; its worker keeps running." }])
  })

  test("asked and not yet answered, it stands Running · starting; refused by Workers, Not started with Workers' words", () => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const started = nightStartsOf(on, briefing(on), at("21:00")).state
    expect(nightDrawnOf(started, clock, PORTS, new Map()).rows[0]!.headline).toBe("Running · starting")
    const refused: State = { ...started, starts: [...started.starts, { state: "refused", requestId: started.night.started[0]!.requestId, refusal: "No clone is free.", block: "b-wire", at: at("21:01") }] }
    expect(nightDrawnOf(refused, clock, PORTS, new Map()).rows[0]).toMatchObject({ headline: "Not started · No clone is free.", headlineTone: "warn" })
  })
})

describe("the morning's last night", () => {
  const PRS: PrFeed = { status: "fresh", repository: "tend", publishedAt: tomorrow("07:30"), items: [
    { number: 41, repository: "tend", title: "Wire the day cut", url: "", reason: "Merge · held: review", stack: { root: 41, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: tomorrow("03:00") },
    { number: 7, repository: "tend", title: "Older", url: "", reason: "reviewing", stack: { root: 7, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: at("12:00") },
  ], lands: [] }

  test("is listed from the night's record — what waits first, each item's state, the PRs that moved in it, and the doubles' counts", () => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const started = nightStartsOf(on, briefing(on), at("21:00")).state
    const stamped: State = { ...started, starts: [...started.starts, { state: "started", requestId: started.night.started[0]!.requestId, slot: "slot-9", sessionId: "w-9", via: "delegate", block: "b-wire", at: at("21:02") }] }
    const ended = endNight(stamped, tomorrow("07:00"), "the set hour")
    const doubles = { waiting: [{ workerTitle: "Wire the day cut", question: "Which schema?" }], answered: 2, held: 1, declined: 0 }
    expect(lastNightLinesOf(ended, clock, tomorrow("08:00"), workBySlotOf(feedOf("needs")), PRS, doubles, new Map([["slot-9", "Keep the v1 alias?"]]))).toEqual([
      "Night 21:00–07:00 · ended 07:00 on the set hour · 1 started",
      "Waits on Brian · Wire the day cut asks: Which schema?",
      "Held · Keep the v1 alias? · Wire the day cut",
      "PR #41 · Wire the day cut · Merge · held: review",
      "Doubles answered 2 · held 1 · declined 0",
    ])
  })

  test("is empty with no night, and once the last one ended more than a day ago", () => {
    const none = { waiting: [], answered: 0, held: 0, declined: 0 }
    expect(lastNightLinesOf(day, clock, tomorrow("08:00"), new Map(), PRS, none)).toEqual([])
    const ended = endNight(nightOn(listedAll()), tomorrow("07:00"), "Day")
    expect(lastNightLinesOf(ended, clock, Date.parse("2026-10-02T08:00:00+02:00"), new Map(), PRS, none)).toEqual([])
  })
})

describe("the durable night", () => {
  test("reads back as it was written, and a file before Night reads as none", () => {
    const on = nightStartsOf(nightOn(listedAll()), briefing(nightOn(listedAll())), at("21:00")).state
    expect(decodeNight(JSON.parse(JSON.stringify(encodeNight(on.night))))).toEqual(on.night)
    expect(decodeNight(undefined)).toEqual({ list: [], started: [] })
    expect(() => decodeNight({ list: [{ ref: { kind: "pr", id: "1" }, note: "", at: "2026-09-30T19:00:00.000Z" }] })).toThrow("Night in day.json is not one")
  })
})

describe("ruling 15 (2026-10-01): a new blocker after Run tonight anyway stops the item again", () => {
  const blockedBy = (keys: string[]): Items => ({ ...ITEMS, items: [...ITEMS.items, { kind: "ticket", id: "t-13", key: "ONE-13", title: "Split the log", isDone: false, url: "", repository: "tend", spec: "specced", blockedBy: keys }] })
  const SPLIT = REF("ticket", "t-13")
  const portsOf = (keys: string[]): Eligibility => ({ ...PORTS, items: blockedBy(keys) })

  test("not yet started, it waits on Brian again with the new blocker — a Needs you decision — and he may run it anyway again", () => {
    const anyway = runTonightAnyway(addTonight(day, SPLIT, "", portsOf(["ONE-11"]), at("18:40")), "ticket:t-13", portsOf(["ONE-11"]), at("18:45"))
    expect(isAnywayStanding(anyway, SPLIT, portsOf(["ONE-11"]).items)).toBe(true)
    expect(tonightDecisionsOf(anyway, portsOf(["ONE-11"]))).toEqual([])
    expect(isAnywayStanding(anyway, SPLIT, portsOf([]).items)).toBe(true)
    const grown = portsOf(["ONE-11", "ONE-14"])
    expect(newBlockersOf(anyway, SPLIT, grown.items)).toEqual(["ONE-14"])
    expect(tonightDecisionsOf(anyway, grown)).toMatchObject([{ key: "ticket:t-13", hold: "blocked", reason: "Blocked by ONE-11, ONE-14." }])
    expect(nightStartsOf(nightOn(anyway), briefing(anyway), at("21:00")).requests).toEqual([])
    const again = runTonightAnyway(anyway, "ticket:t-13", grown, at("19:00"))
    expect(again.night.list[0]!.anyway).toMatchObject({ over: "Blocked by ONE-11, ONE-14.", blockedBy: ["ONE-11", "ONE-14"] })
    expect(tonightDecisionsOf(again, grown)).toEqual([])
  })

  test("its worker already running, the new blocker goes to the worker's double to judge; Day stops nothing itself", () => {
    const anyway = runTonightAnyway(addTonight(day, SPLIT, "", portsOf(["ONE-11"]), at("18:40")), "ticket:t-13", portsOf(["ONE-11"]), at("18:45"))
    const on = nightOn(anyway)
    const started = nightStartsOf(on, { ...portsOf(["ONE-11"]), delegation: (each) => delegationOf(each, blockedBy(["ONE-11"]), [], PORTS.repositories, [], "day"), newId: () => "b-night-split" }, at("21:00")).state
    const stamped: State = { ...started, starts: [...started.starts, { state: "started", requestId: started.night.started[0]!.requestId, slot: "slot-13", sessionId: "w-13", via: "delegate", block: started.night.started[0]!.block, at: at("21:02") }] }
    expect(runningNewBlockersOf(stamped, portsOf(["ONE-11"]))).toEqual([])
    expect(runningNewBlockersOf(stamped, portsOf(["ONE-11", "ONE-14"]))).toEqual([{ workerId: "w-13", slot: "slot-13", title: "Split the log", at: started.night.started[0]!.at, reason: "Newly blocked by ONE-14." }])
    expect(runningNewBlockersOf(endNight(stamped, tomorrow("07:00"), "the set hour"), portsOf(["ONE-11", "ONE-14"]))).toEqual([])
  })
})

describe("answer 16: a stalled Night item shows Held in the morning, its question first", () => {
  const stalled = () => {
    const on = nightOn(addTonight(day, REF("block", "b-wire"), "", PORTS, at("18:40")))
    const started = nightStartsOf(on, briefing(on), at("21:00")).state
    const stamped: State = { ...started, starts: [...started.starts, { state: "started", requestId: started.night.started[0]!.requestId, slot: "slot-9", sessionId: "w-9", via: "delegate", block: "b-wire", at: at("21:02") }] }
    return endNight(stamped, tomorrow("07:00"), "the set hour")
  }
  const asks = new Map([["slot-9", "Keep the v1 alias?"]])

  test("the morning's last night lists it first as Held · its question · its title; a worker still running is not held", () => {
    const none = { waiting: [], answered: 0, held: 0, declined: 0 }
    const prs: PrFeed = { status: "fresh", repository: "tend", publishedAt: tomorrow("07:30"), items: [], lands: [] }
    expect(lastNightLinesOf(stalled(), clock, tomorrow("08:00"), workBySlotOf(feedOf("needs")), prs, none, asks).slice(0, 2)).toEqual(["Night 21:00–07:00 · ended 07:00 on the set hour · 1 started", "Held · Keep the v1 alias? · Wire the day cut"])
    expect(lastNightLinesOf(stalled(), clock, tomorrow("08:00"), workBySlotOf(feedOf("working")), prs, none, asks)[1]).toBe("Wire the day cut · Running")
  })

  test("the morning plan names each held Night item with its question, asking the assistant to propose what to do", () => {
    const held = heldNightItemsOf(stalled(), tomorrow("08:00"), workBySlotOf(feedOf("needs")), asks)
    expect(held).toEqual([{ title: "Wire the day cut", question: "Keep the v1 alias?" }])
    expect(heldNightItemsOf(stalled(), tomorrow("08:00"), workBySlotOf(feedOf("working")), asks)).toEqual([])
    const prompt = morningPlanOf("2026-10-01" as never, "report-1", [], held)
    expect(prompt).toContain("Held from last night")
    expect(prompt).toContain("propose to Brian what to do with it")
    expect(prompt).toContain("  Wire the day cut · Keep the v1 alias?")
    expect(morningPlanOf("2026-10-01" as never, "report-1")).not.toContain("Held from last night")
  })

  test("askBySlotOf reads each held worker's question from a fresh feed", () => {
    expect(askBySlotOf({ ...feedOf("needs"), workers: [{ ...feedOf("needs").workers[0]!, hand: "Keep the v1 alias?" }] })).toEqual(new Map([["slot-9", "Keep the v1 alias?"]]))
    expect(askBySlotOf({ ...feedOf("needs"), status: "stale" })).toEqual(new Map())
  })
})

describe("2026-10-01: a pull request closed without merging never moved in the night", () => {
  test("the morning lists only open or merged pull requests that moved", () => {
    const on = nightOn(listedAll())
    const ended = endNight(on, tomorrow("07:00"), "the set hour")
    const none = { waiting: [], answered: 0, held: 0, declined: 0 }
    const moved = (over: Record<string, unknown>) => ({ number: 41, repository: "tend", title: "Wire the day cut", url: "", reason: "reviewing", stack: { root: 41, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: tomorrow("03:00"), ...over })
    const prs = (over: Record<string, unknown>): PrFeed => ({ status: "fresh", repository: "tend", publishedAt: tomorrow("07:30"), items: [moved(over) as never], lands: [] })
    expect(lastNightLinesOf(ended, clock, tomorrow("08:00"), new Map(), prs({}), none)).toContain("PR #41 · Wire the day cut · reviewing")
    expect(lastNightLinesOf(ended, clock, tomorrow("08:00"), new Map(), prs({ isClosed: true, reason: "Closed" }), none).join("\n")).not.toContain("PR #41")
  })
})
