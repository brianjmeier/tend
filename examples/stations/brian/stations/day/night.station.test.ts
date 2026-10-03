import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Night at Day's boundary (slice 8, Q5–Q7, Q10): Good night turns AFK on and
 * starts every Tonight item through Workers' delegate request in one pass,
 * once per night; the station wears the moon while it is on; a restart past
 * the set hour still ends it; and no land leaves Day during it but Brian's own.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND } from "./assistant"
import type { Block } from "./block"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { DELEGATE } from "./lib/delegate-requests"
import { LAND } from "./lib/land-requests"
import type { PrFeed } from "./lib/pr-items"
import type { Items } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { NIGHT_BRIEF, NIGHT_NEVER_MERGES } from "./night"
import { presentDay } from "./presentation"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00+02:00`)
const tomorrow = (time: string): number => Date.parse(`2026-10-01T${time}:00+02:00`)

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-night-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const ITEMS: Items = { source: "Tracker · ONE", publishedAt: at("20:00"), items: [
  { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "", repository: "tend" },
  { kind: "ticket", id: "t-11", key: "ONE-11", title: "Fold the notes", isDone: false, url: "", repository: "tend", spec: "specced", blockedBy: [] },
  { kind: "ticket", id: "t-13", key: "ONE-13", title: "Split the log", isDone: false, url: "", repository: "tend", spec: "specced", blockedBy: ["ONE-11"] },
] }
const WIRE: Block = { id: "b-wire", name: { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false }, start: at("15:00"), end: at("16:00"), reason: "", repository: "" }
const LAND_BLOCK: Block = { id: "b-land", name: { kind: "text", line: "Land #12 · PR 12", isResolving: false }, start: at("16:00"), end: at("17:00"), reason: "", repository: "", pr: { repository: "brian/tend", number: 12 } }
const PRS: PrFeed = { status: "fresh", repository: "brian/tend", publishedAt: at("20:00"), items: [
  { number: 12, repository: "brian/tend", title: "PR 12", url: "https://github.com/brian/tend/pull/12", reason: "Merge · approved", stack: { root: 12, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: at("12:00") },
], lands: [] }

const harness = (stations: string[] = ["day", "backlog", "workers", "prs"]) => {
  const draws: DayDraw[] = []
  const kit = requestTestKit({ stations })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: kit.handle("day"),
    sessions: { spawn: async () => ({ id: "s-1" }), send: async () => {}, revive: async () => {}, await: async () => ({ kind: "session", state: "resting" }) },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
  } as unknown as Tend<DayDraw>
  return { tend, draws, kit }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

let now = at("21:00")
const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => now, names: { read: async () => ITEMS }, workerFeed: async () => ({ status: "fresh", at: now, workers: [] }), prItems: async () => PRS,
  sleep: never, assistant: true, ...seams,
})

const assistantSession: SessionSummary = { id: "s-1", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const asBrian = { machine: "m", id: "day", title: "Day", sessions: [assistantSession], requests: [], asked: [], caller: { kind: "user" } } as never
const asAssistant = { machine: "m", id: "day", title: "Day", sessions: [assistantSession], requests: [], asked: [], caller: { kind: "agent", sessionId: "s-1" } } as never
const tickProps = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [assistantSession], ...kit.props("day") }) as never
const load = () => createDayStore(join(root, "day.json")).load()

const seed = async (): Promise<void> => {
  const store = createDayStore(join(root, "day.json"))
  await store.save({ ...(await store.load()), blocks: [WIRE, LAND_BLOCK] })
}

const delegates = (kit: ReturnType<typeof requestTestKit>) => kit.standing.filter((request) => request.to === "workers" && request.kind === DELEGATE)

const goodNight = async (stations?: string[]) => {
  now = at("21:00")
  await seed()
  const station = dayWith()
  const { tend, draws, kit } = harness(stations)
  await station.actions!.tonight!.run(tend, { id: "b-wire" } as never, asBrian)
  const proposed = await station.actions!.proposeTonight!.run(tend, { ref: { kind: "ticket", id: "t-11" }, reason: "Specced and small." } as never, asAssistant) as { id: string }
  await station.actions!.takeDayProposal!.run(tend, { id: proposed.id } as never, asBrian)
  await station.actions!.night!.run(tend, {} as never, asBrian)
  return { station, tend, draws, kit }
}

describe("Good night", () => {
  test("turns AFK on and starts every Tonight item through Workers in one pass, each told to leave its pull request open", async () => {
    const { draws, kit } = await goodNight()
    const asked = delegates(kit)
    expect(asked).toHaveLength(2)
    for (const request of asked) expect((request.input as { goal: string }).goal.endsWith(NIGHT_BRIEF)).toBe(true)
    expect(kit.standing.some((request) => request.kind === LAND)).toBe(false)
    const state = await load()
    expect(state.afk.at(-1)).toMatchObject({ name: "Night" })
    expect(state.afk.at(-1)!.to).toBeUndefined()
    expect(state.night.window).toMatchObject({ from: at("21:00"), until: tomorrow("07:00") })
    const drawn = draws.at(-1)!
    expect(drawn.afk).toBe("on")
    expect(drawn.night).toMatchObject({ mode: "night", untilLabel: "07:00", subtitle: "Night until 07:00 · 2 running" })
    expect(drawn.night!.rows.map((row) => [row.title, row.headline])).toEqual([["Wire the day cut", "Running · starting"], ["Fold the notes", "Running · starting"]])
  })

  test("Q10: the station wears the moon while Night is on, and its subtitle says so; the sun again once it is over", async () => {
    const { station, tend, draws } = await goodNight()
    expect(presentDay({ draw: draws.at(-1)! } as never)).toMatchObject({ icon: "moon", subtitle: "Night until 07:00 · 2 running" })
    await station.actions!.day!.run(tend, {} as never, asBrian)
    expect(presentDay({ draw: draws.at(-1)! } as never)).toMatchObject({ icon: "sun" })
  })

  test("a tick, and a restart, open nothing again: each item starts once per night", async () => {
    const { station, tend, kit } = await goodNight()
    await station.loop!.run(tend, tickProps(kit))
    expect(delegates(kit)).toHaveLength(2)
    now = at("23:00")
    await dayWith().loop!.run(tend, tickProps(kit))
    expect(delegates(kit)).toHaveLength(2)
  })

  test("a request that never reached Workers is asked again on the tick, still told to leave its pull request open", async () => {
    const { station } = await goodNight(["day", "backlog", "prs"])
    expect(await load()).toMatchObject({ starts: [{ state: "asked" }, { state: "asked" }] })
    const { tend, kit } = harness()
    await station.loop!.run(tend, tickProps(kit))
    const again = delegates(kit)
    expect(again.map((request) => request.id)).toEqual((await load()).night.started.map((start) => start.requestId))
    for (const request of again) expect((request.input as { goal: string }).goal.endsWith(NIGHT_BRIEF)).toBe(true)
  })
})

describe("v23: Night ends itself", () => {
  test("a Day restarted past the set hour ends the night on its first tick — at the hour — closes AFK, and starts nothing", async () => {
    const { tend, kit, draws } = await goodNight()
    now = tomorrow("09:30")
    const restarted = dayWith()
    await restarted.loop!.run(tend, tickProps(kit))
    const state = await load()
    expect(state.night.window).toMatchObject({ endedAt: tomorrow("07:00"), endedBy: "the set hour" })
    expect(state.afk.at(-1)!.to).toBe(tomorrow("07:00"))
    expect(state.night.list).toEqual([])
    expect(delegates(kit)).toHaveLength(2)
    expect(draws.at(-1)!.night).toMatchObject({ mode: "day" })
    expect(presentDay({ draw: draws.at(-1)! } as never)).toMatchObject({ icon: "sun" })
  })

  test("Day on the rail and Back each end it at once; workers already asked for stay asked", async () => {
    const byRail = await goodNight()
    now = at("23:00")
    await byRail.station.actions!.day!.run(byRail.tend, {} as never, asBrian)
    expect((await load()).night.window).toMatchObject({ endedAt: at("23:00"), endedBy: "Day" })
    expect((await load()).afk.at(-1)!.to).toBe(at("23:00"))
    expect(delegates(byRail.kit)).toHaveLength(2)
    await expect(byRail.station.actions!.day!.run(byRail.tend, {} as never, asBrian)).rejects.toThrow("Night is not on.")
  })

  test("Back ends Night too", async () => {
    const { station, tend } = await goodNight()
    now = at("23:30")
    await station.actions!.back!.run(tend, {} as never, asBrian)
    const state = await load()
    expect(state.night.window).toMatchObject({ endedAt: at("23:30"), endedBy: "Back" })
    expect(state.afk.at(-1)!.to).toBe(at("23:30"))
  })
})

describe("Q5: Night never merges", () => {
  test("while Night is on, a land from anyone but Brian is refused; Brian's own press still asks PRs", async () => {
    const { station, tend, kit } = await goodNight()
    await expect(station.actions!.land!.run(tend, { id: "b-land" } as never, asAssistant)).rejects.toThrow(NIGHT_NEVER_MERGES)
    expect(kit.standing.some((request) => request.kind === LAND)).toBe(false)
    await station.actions!.land!.run(tend, { id: "b-land" } as never, asBrian)
    expect(kit.standing.filter((request) => request.kind === LAND)).toHaveLength(1)
  })
})

describe("Tonight and its proposal", () => {
  test("Tonight on a block needs Brian's hand; a thing that may not run is refused with the reason; during Night it starts at once", async () => {
    now = at("21:00")
    await seed()
    const station = dayWith()
    const { tend, kit } = harness()
    await expect(station.actions!.tonight!.run(tend, { id: "b-land" } as never, asBrian)).rejects.toThrow("A Land block is PRs' to land, and Night never merges.")
    await station.actions!.night!.run(tend, {} as never, asBrian)
    expect(delegates(kit)).toHaveLength(0)
    await station.actions!.tonight!.run(tend, { id: "b-wire" } as never, asBrian)
    expect(delegates(kit)).toHaveLength(1)
    expect(station.actions!.tonight!.access).toBe("user")
  })

  test("the assistant proposes only what Backlog publishes specced and unblocked (ruling 17); Brian's press on a line of Later needs no brief (ruling 16)", async () => {
    now = at("21:00")
    await seed()
    const store = createDayStore(join(root, "day.json"))
    await store.save({ ...(await store.load()), later: [{ id: "l-idea", name: { kind: "text", line: "Tidy the notes", isResolving: false }, at: at("09:00"), isParked: false, isFiling: false, reason: "", repository: "tend" }] })
    const station = dayWith()
    const { tend, kit } = harness()
    await expect(station.actions!.proposeTonight!.run(tend, { ref: { kind: "ticket", id: "t-10" }, reason: "x" } as never, asAssistant)).rejects.toThrow("Not for tonight: Backlog has not said whether it is blocked.")
    await expect(station.actions!.proposeTonight!.run(tend, { ref: { kind: "ticket", id: "t-13" }, reason: "x" } as never, asAssistant)).rejects.toThrow("Not for tonight: Blocked by ONE-11.")
    await expect(station.actions!.proposeTonight!.run(tend, { ref: { kind: "later", id: "l-idea" }, reason: "x" } as never, asAssistant)).rejects.toThrow("A line of text is no brief")
    await station.actions!.tonight!.run(tend, { id: "l-idea" } as never, asBrian)
    await station.actions!.night!.run(tend, {} as never, asBrian)
    expect(delegates(kit).map((request) => (request.input as { goal: string }).goal)).toEqual([expect.stringContaining("Tidy the notes")])
  })

  test("the refusal audit: Tonight on a blocked ticket's block lists it and raises Blocked by ONE-11 · decide; Run tonight anyway starts it at night", async () => {
    now = at("21:00")
    const store = createDayStore(join(root, "day.json"))
    const SPLIT: Block = { id: "b-split", name: { kind: "ticket", id: "t-13", key: "ONE-13", title: "Split the log", isDone: false }, start: at("15:00"), end: at("16:00"), reason: "", repository: "" }
    await store.save({ ...(await store.load()), blocks: [WIRE, LAND_BLOCK, SPLIT] })
    const station = dayWith()
    const { tend, kit, draws } = harness()
    const tonightRows = () => draws.at(-1)!.needsYou!.groups.flatMap((group) => group.rows).filter((each) => each.id.startsWith("tonight:"))
    await station.actions!.tonight!.run(tend, { id: "b-split" } as never, asBrian)
    expect(tonightRows()).toMatchObject([{ title: "Split the log", word: "Blocked by ONE-11", headline: "decide", target: "block:b-split", hop: { lead: { label: "Ask Day about this", to: { kind: "day" } } } }])
    await station.actions!.night!.run(tend, {} as never, asBrian)
    expect(delegates(kit)).toHaveLength(0)
    await station.actions!.tonightAnyway!.run(tend, { id: "block:b-split" } as never, asBrian)
    expect(delegates(kit)).toHaveLength(1)
    expect(tonightRows()).toEqual([])
    expect((await load()).log.some((line) => line.what === "Tonight anyway · Split the log · over Blocked by ONE-11.")).toBe(true)
    expect(station.actions!.tonightAnyway!.access).toBe("user")
  })

  test("the refusal audit: the assistant proposes a repository; Brian's Take attaches it to the block", async () => {
    now = at("21:00")
    await seed()
    const station = dayWith()
    const { tend } = harness()
    const proposed = await station.actions!.proposeRepository!.run(tend, { id: "b-wire", repository: "michiadas", reason: "The day cut lives there." } as never, asAssistant) as { id: string }
    await expect(station.actions!.proposeRepository!.run(tend, { id: "b-wire", repository: "tend", reason: "x" } as never, asBrian)).rejects.toThrow("Only Day's assistant")
    await station.actions!.takeDayProposal!.run(tend, { id: proposed.id } as never, asBrian)
    expect((await load()).blocks.find((block) => block.id === "b-wire")!.repository).toBe("michiadas")
  })

  test("Good night waits, saying AFK is on, while an AFK window is open (ruling 19)", async () => {
    now = at("21:00")
    await seed()
    const station = dayWith()
    const { tend, draws } = harness()
    await station.actions!.afk!.run(tend, {} as never, asBrian)
    expect(draws.at(-1)!.night!.goodNight).toMatchObject({ action: "night", reason: "AFK is on." })
    await expect(station.actions!.night!.run(tend, {} as never, asBrian)).rejects.toThrow("AFK is on.")
    expect((await load()).night.window).toBeUndefined()
  })

  test("only the assistant proposes for tonight; the Tonight item stands in a block's ⋯", async () => {
    now = at("21:00")
    await seed()
    const station = dayWith()
    const { tend, draws } = harness()
    await expect(station.actions!.proposeTonight!.run(tend, { ref: { kind: "ticket", id: "t-11" }, reason: "x" } as never, asBrian)).rejects.toThrow("Only Day's assistant")
    await station.actions!.refresh!.run(tend, {} as never, asBrian)
    expect(draws.at(-1)!.blocks.find((block) => block.id === "b-wire")!.menu).toContainEqual({ label: "Tonight", action: "tonight" })
    expect(draws.at(-1)!.blocks.find((block) => block.id === "b-land")!.menu.map((item) => item.action)).not.toContain("tonight")
  })

  test("the assistant reads tonight's list and last night in the day; a press past the hour ends the night at the hour", async () => {
    const { station, tend } = await goodNight()
    now = tomorrow("07:30")
    await station.actions!.day!.run(tend, {} as never, asBrian)
    now = tomorrow("08:00")
    const read = await dayWith().actions!.read!.run(tend, {} as never, asAssistant) as { day: string }
    expect(read.day).toContain("Tonight (keys name what proposeTonight takes):\n  Night is off.")
    expect(read.day).toContain("Last night:\n  Night 21:00–07:00 · ended 07:00 on the set hour · 2 started")
    expect(read.day).toContain("Doubles answered 0 · held 0 · declined 0")
  })
})
