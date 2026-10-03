import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * What Day asks other stations for, on the assistant's word or Brian's press
 * (slices 5–7, 2026-09-30): a tidy of the workers goes to Workers as
 * proposals Brian confirms there; a ticket goes to Backlog to file and spec,
 * its conversation opened from Day; a Land block draws PRs' own words and
 * asks PRs for a land only on Brian's press.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND } from "./assistant"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import type { DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import type { PrFeed, PrItem, PrLand } from "./lib/pr-items"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createDayStore } from "./store"
import { daySettingsOf } from "./settings"
import { textName } from "./block"
import { presentDay } from "./presentation"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
/** Wednesday 30 September 2026, 08:30 in Madrid. */
const NOW = Date.parse("2026-09-30T06:30:00Z")
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00+02:00`)

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-asks-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const fact = (sessionId: string): DayWorkerLifecycleFact => ({ slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "", hand: "", at: null, lifecycle: "running", children: [] })

const pr = (number: number, over: Partial<PrItem> = {}): PrItem => ({
  number, repository: "brian/tend", title: `PR ${number}`, url: `https://github.com/brian/tend/pull/${number}`, reason: "Merge · auto merge on",
  stack: { root: number, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: true, isMine: true, landing: null, updatedAt: NOW, ...over,
})
const STACK: PrItem[] = [pr(12), pr(13, { reason: "reviewing", stack: { root: 12, position: 1, parent: 12 } }), pr(20, { reason: "Fix ready · held: CI" })]
const feedOf = (items: PrItem[], status: PrFeed["status"] = "fresh", lands: PrLand[] = []): PrFeed => ({ repository: "brian/tend", publishedAt: NOW, items, lands, status })

const harness = () => {
  const draws: DayDraw[] = []
  const kit = requestTestKit({ stations: ["day", "backlog", "workers", "prs"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: kit.handle("day"),
    sessions: {
      spawn: async () => ({ id: "s-1" }),
      send: async () => {},
      revive: async () => {},
      await: async () => ({ kind: "session", state: "resting" }),
    },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
  } as unknown as Tend<DayDraw>
  return { tend, draws, kit }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [fact("w-1")] }), prItems: async () => feedOf(STACK),
  sleep: never, assistant: true, ...seams,
})

const assistantSession: SessionSummary = { id: "s-1", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const asAssistant = { machine: "m", id: "day", title: "Day", sessions: [assistantSession], requests: [], asked: [], caller: { kind: "agent", sessionId: "s-1" } } as never
const asBrian = { machine: "m", id: "day", title: "Day", sessions: [assistantSession], requests: [], asked: [], caller: { kind: "user" } } as never
const tickProps = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [assistantSession], ...kit.props("day") }) as never
const load = () => createDayStore(join(root, "day.json")).load()

describe("a tidy (slice 6)", () => {
  const archive = { proposals: [{ kind: "archive", workerId: "w-1", reason: "It reported and returned yesterday." }] }

  test("only the assistant proposes one", async () => {
    const { tend } = harness()
    await expect(dayWith().actions!.proposeTidy!.run(tend, archive as never, asBrian)).rejects.toThrow("Only Day's assistant")
  })

  test("goes to Workers as one tidy request, its proposal named by kind and worker, logged; the same proposal again is the same request", async () => {
    const station = dayWith()
    const { tend, kit } = harness()
    expect(await station.actions!.proposeTidy!.run(tend, archive as never, asAssistant)).toMatchObject({ asked: 1 })
    await station.actions!.proposeTidy!.run(tend, archive as never, asAssistant)
    expect(kit.standing).toHaveLength(1)
    expect(kit.standing[0]).toMatchObject({ to: "workers", kind: "tidy", input: { proposals: [{ id: "archive:w-1", kind: "archive", workerId: "w-1", reason: "It reported and returned yesterday." }] } })
    expect((await load()).log.map((line) => line.what)).toContain("Day proposed a tidy · archive Worker w-1")
  })

  test("names only a worker standing in Workers' feed, and only a kind Workers takes", async () => {
    const { tend } = harness()
    await expect(dayWith().actions!.proposeTidy!.run(tend, { proposals: [{ kind: "archive", workerId: "w-9", reason: "Gone." }] } as never, asAssistant)).rejects.toThrow("not a worker in Workers' feed")
    await expect(dayWith().actions!.proposeTidy!.run(tend, { proposals: [{ kind: "kill", workerId: "w-1", reason: "No." }] } as never, asAssistant)).rejects.toThrow("not a tidy Workers takes")
  })

  test("Workers' answer is logged on the next tick, a line per proposal, and the request forgotten (ruling 12)", async () => {
    const station = dayWith()
    const { tend, kit } = harness()
    const tidy = { proposals: [...archive.proposals, { kind: "newFolder", name: "Reviews", reason: "Review workers." }, { kind: "file", workerId: "w-1", folder: "Old", reason: "It reviews." }] }
    await station.actions!.proposeTidy!.run(tend, tidy as never, asAssistant)
    expect(kit.standing[0]!.input).toMatchObject({ proposals: [{ kind: "archive" }, { id: "newFolder:Reviews", kind: "newFolder", name: "Reviews" }, { id: "file:w-1", kind: "file", workerId: "w-1", folder: "Old" }] })
    await kit.handle("workers").settle({ id: kit.standing[0]!.id, result: { results: [{ id: "archive:w-1", state: "pending" }, { id: "newFolder:Reviews", state: "applied" }, { id: "file:w-1", state: "refused", reason: "No folder is called “Old”." }], accepted: 1 } })
    await station.loop!.run(tend, tickProps(kit))
    expect((await load()).log.map((line) => line.what)).toEqual(expect.arrayContaining([
      "Day proposed a tidy · archive Worker w-1 · make the folder Reviews · file Worker w-1 in Old",
      "Waits on Brian on Workers' page · archive Worker w-1",
      "Workers did it · make the folder Reviews",
      "Workers refused · file Worker w-1 in Old · No folder is called “Old”.",
    ]))
    expect(kit.standing).toEqual([])
  })
})

const filed = (sessionId: string) => ({ item: { kind: "ticket", id: "t-9", key: "ONE-9", title: "Intake notes", isDone: false, url: "", repository: "" }, source: "Tracker · ONE", sessionId })

describe("a ticket specced with Backlog (slice 5)", () => {
  test("the assistant proposes it; Brian's Take asks Backlog to file and spec; its answer is kept, logged, and its conversation opens from the Log (ruling 11)", async () => {
    const station = dayWith()
    const { tend, kit, draws } = harness()
    await expect(station.actions!.fileAndSpec!.run(tend, { title: "Intake notes", reason: "x" } as never, asBrian)).rejects.toThrow("Only Day's assistant")
    const proposed = await station.actions!.fileAndSpec!.run(tend, { title: "Intake notes", notes: "Brian wants the notes folded in.", reason: "He asked for a ticket." } as never, asAssistant) as { id: string }
    expect(kit.standing).toEqual([])
    expect(draws.at(-1)!.assistant!.proposals).toMatchObject([{ title: "Intake notes", word: "Spec" }])
    await station.actions!.takeDayProposal!.run(tend, { id: proposed.id } as never, asBrian)
    expect(kit.standing[0]).toMatchObject({ to: "backlog", kind: "file-and-spec", input: { title: "Intake notes", notes: "Brian wants the notes folded in." } })
    await kit.handle("backlog").settle({ id: kit.standing[0]!.id, result: filed("s-spec") })
    await station.loop!.run(tend, tickProps(kit))
    expect((await load()).specs).toMatchObject([{ state: "speccing", key: "ONE-9", sessionId: "s-spec" }])
    expect(kit.standing).toEqual([])
    const line = draws.at(-1)!.log.lines.find((each) => each.what === "Backlog specs · ONE-9 · Intake notes")
    expect(line?.menu).toEqual([{ label: "Open the conversation", action: "openSession", opens: { kind: "worker", id: "s-spec" } }])
    const read = await station.actions!.read!.run(tend, {} as never, asAssistant) as { day: string }
    expect(read.day).toContain("ONE-9 · Intake notes · Backlog's spec conversation s-spec is open with Brian")
  })

  test("Spec with Backlog on an idea in Later sends its words; a refusal stands on the row, and a spec the row becomes the ticket", async () => {
    const station = dayWith()
    const { tend, kit, draws } = harness()
    const store = createDayStore(join(root, "day.json"))
    await store.save({ ...(await store.load()), later: [{ id: "l-1", name: textName("Fold the intake notes", false), at: NOW, isParked: false, isFiling: false, reason: "" }] })
    await station.actions!.specWithBacklog!.run(tend, { id: "l-1" } as never, asBrian)
    expect(kit.standing[0]).toMatchObject({ id: "spec-l-1", to: "backlog", kind: "file-and-spec", input: { title: "Fold the intake notes" } })
    await kit.handle("backlog").settle({ id: "spec-l-1", refusal: "The tracker is down." })
    await station.loop!.run(tend, tickProps(kit))
    expect(draws.at(-1)!.later[0]).toMatchObject({ headline: "Backlog did not spec it: The tracker is down." })
    await station.actions!.specWithBacklog!.run(tend, { id: "l-1" } as never, asBrian)
    await kit.handle("backlog").settle({ id: "spec-l-1", result: filed("s-spec") })
    await station.loop!.run(tend, tickProps(kit))
    const row = draws.at(-1)!.later[0]!
    expect(row.title).toBe("Intake notes")
    expect(row.menu).toContainEqual({ label: "Open the spec conversation", action: "openSession", opens: { kind: "worker", id: "s-spec" } })
  })
})

describe("a Land block (slice 7)", () => {
  const takeLand = async (station: ReturnType<typeof dayWith>, tend: Tend<DayDraw>, number: number) => {
    const proposed = await station.actions!.proposeLand!.run(tend, { pr: number, start: at("10:00"), end: at("11:00"), reason: "Both are approved." } as never, asAssistant) as { id: string }
    await station.actions!.takeDayProposal!.run(tend, { id: proposed.id } as never, asBrian)
    return (await load()).blocks[0]!
  }

  test("the assistant proposes it in PRs' words; taken, it draws the stack bottom first, each PR in PRs' words with Open in PRs, and Land leads", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    await expect(station.actions!.proposeLand!.run(tend, { pr: 12, start: at("10:00"), end: at("11:00"), reason: "x" } as never, asBrian)).rejects.toThrow("Only Day's assistant")
    await expect(station.actions!.proposeLand!.run(tend, { pr: 99, start: at("10:00"), end: at("11:00"), reason: "x" } as never, asAssistant)).rejects.toThrow("#99 is not among PRs' pull requests")
    const block = await takeLand(station, tend, 12)
    expect(block).toMatchObject({ name: { kind: "text", line: "Land #12 · PR 12" }, pr: { repository: "brian/tend", number: 12 } })
    const drawn = draws.at(-1)!.blocks[0]!
    expect(drawn.press).toEqual({ action: "land", label: "Land", icon: "merge" })
    expect(drawn.children).toEqual([
      { id: "#12", title: "PR 12", state: "resting", word: "Merge · auto merge on", age: "", menu: [{ label: "Open in PRs", action: "openPr", href: "https://github.com/brian/tend/pull/12" }] },
      { id: "#13", title: "PR 13", state: "resting", word: "reviewing", age: "", menu: [{ label: "Open in PRs", action: "openPr", href: "https://github.com/brian/tend/pull/13" }] },
    ])
    expect(drawn.menu.map((item) => item.action)).not.toContain("delegate")
  })

  test("Land asks PRs for the stack from its root; PRs' refusal stands in its words and Land may be pressed again; once taken, the rows wear PRs' landing words", async () => {
    let feed = feedOf(STACK)
    const station = dayWith({ prItems: async () => feed })
    const { tend, kit, draws } = harness()
    const block = await takeLand(station, tend, 12)
    await station.actions!.land!.run(tend, { id: block.id } as never, asBrian)
    expect(kit.standing[0]).toMatchObject({ id: `land-${block.id}`, to: "prs", kind: "land", input: { stackRoot: { repository: "brian/tend", number: 12 } } })
    expect(draws.at(-1)!.blocks[0]!.press).toMatchObject({ reason: "Landing is asked; PRs answers on its next pass." })
    await expect(station.actions!.land!.run(tend, { id: block.id } as never, asBrian)).rejects.toThrow("Landing is asked")
    await kit.handle("prs").settle({ id: `land-${block.id}`, refusal: "#13 is a draft." })
    await station.loop!.run(tend, tickProps(kit))
    expect(draws.at(-1)!.blocks[0]).toMatchObject({ headline: "Not started · PRs refused: #13 is a draft.", headlineTone: "warn", press: { action: "land" } })
    expect(draws.at(-1)!.blocks[0]!.press!.reason).toBeUndefined()
    await station.actions!.land!.run(tend, { id: block.id } as never, asBrian)
    await kit.handle("prs").settle({ id: `land-${block.id}`, result: { accepted: true, prs: [12, 13] } })
    feed = feedOf([pr(12, { landing: "Landing · #13 next" }), pr(13, { landing: "Waiting · after #12", stack: { root: 12, position: 1, parent: 12 } })])
    await station.loop!.run(tend, tickProps(kit))
    const drawn = draws.at(-1)!.blocks[0]!
    expect(drawn.headline).toBe("Not started · Landing")
    expect(drawn.children.map((child) => [child.id, child.word, child.state])).toEqual([["#12", "Landing · #13 next", "working"], ["#13", "Waiting · after #12", "working"]])
    expect((await load()).log.map((line) => line.what)).toContain("PRs lands #12, #13")
    expect(kit.standing).toEqual([])
  })

  test("a land that ends by itself is the block's state and one corner line; merged PRs stay as Merged; Clear asks PRs to clear it (rulings 3, 4)", async () => {
    let feed = feedOf(STACK)
    const station = dayWith({ prItems: async () => feed })
    const { tend, kit, draws } = harness()
    const block = await takeLand(station, tend, 12)
    await station.actions!.land!.run(tend, { id: block.id } as never, asBrian)
    await kit.handle("prs").settle({ id: `land-${block.id}`, result: { accepted: true, prs: [12, 13] } })
    feed = feedOf([pr(12, { isMerged: true, reason: "Merged", landing: "Merged" }), pr(13, { isMerged: true, reason: "Merged", landing: "Merged", stack: { root: 12, position: 1, parent: 12 } })], "fresh", [{ root: 12, prs: [12, 13], state: "Landed", reason: "", endedAt: NOW }])
    await station.loop!.run(tend, tickProps(kit))
    const drawn = draws.at(-1)!
    expect(drawn.blocks[0]).toMatchObject({ headline: "Landed", state: "settled" })
    expect(drawn.blocks[0]!.children.map((child) => [child.id, child.word])).toEqual([["#12", "Merged"], ["#13", "Merged"]])
    expect(drawn.corner).toMatchObject({ words: "Landed · Land #12 · PR 12", press: { action: "showRecord" } })
    expect((await load()).log.map((line) => line.what)).toContain("Landed · Land #12 · PR 12")
    expect(drawn.blocks[0]!.menu).toContainEqual({ label: "Clear", action: "clearLand" })
    await station.actions!.clearLand!.run(tend, { id: block.id } as never, asBrian)
    expect(kit.standing[0]).toMatchObject({ id: `clear-land-${block.id}`, to: "prs", kind: "clear-land", input: { root: { repository: "brian/tend", number: 12 } } })
    await kit.handle("prs").settle({ id: `clear-land-${block.id}`, result: { cleared: true } })
    feed = feedOf(STACK)
    await station.loop!.run(tend, tickProps(kit))
    expect((await load()).lands).toEqual([])
    expect(kit.standing).toEqual([])
    expect(draws.at(-1)!.blocks[0]!.press).toEqual({ action: "land", label: "Land", icon: "merge" })
  })

  test("a Held land counts in needs you and says PRs' reason", async () => {
    let feed = feedOf(STACK)
    const station = dayWith({ prItems: async () => feed })
    const { tend, kit, draws } = harness()
    const block = await takeLand(station, tend, 20)
    await station.actions!.land!.run(tend, { id: block.id } as never, asBrian)
    await kit.handle("prs").settle({ id: `land-${block.id}`, result: { accepted: true, prs: [20] } })
    feed = feedOf(STACK, "fresh", [{ root: 20, prs: [20], state: "Held", reason: "#20 CI · failing", endedAt: NOW }])
    await station.loop!.run(tend, tickProps(kit))
    expect(draws.at(-1)!.blocks[0]).toMatchObject({ headline: "Held · #20 CI · failing", needsYou: true })
    expect(draws.at(-1)!.corner.words).toBe("Land held · #20 CI · failing · Land #20 · PR 20")
    expect(presentDay({ draw: draws.at(-1)! } as never).count).toBe(1)
  })

  test("a PR that roots no stack lands alone", async () => {
    const station = dayWith()
    const { tend, kit } = harness()
    const block = await takeLand(station, tend, 20)
    await station.actions!.land!.run(tend, { id: block.id } as never, asBrian)
    expect(kit.standing[0]!.input).toEqual({ pr: { repository: "brian/tend", number: 20 } })
  })

  test("with nothing published by PRs, Land waits and says so; a stale list is named", async () => {
    let feed = feedOf(STACK)
    const station = dayWith({ prItems: async () => feed })
    const { tend, draws } = harness()
    const block = await takeLand(station, tend, 20)
    feed = feedOf([], "missing")
    await expect(station.actions!.land!.run(tend, { id: block.id } as never, asBrian)).rejects.toThrow("PRs has published no pull requests yet")
    await station.actions!.refresh!.run(tend, {} as never, asBrian)
    expect(draws.at(-1)!.blocks[0]).toMatchObject({ headline: "Not started · PRs has published nothing", press: { reason: "PRs has published no pull requests yet; Land waits on its list." }, children: [] })
    feed = feedOf(STACK, "stale")
    await station.actions!.refresh!.run(tend, {} as never, asBrian)
    expect(draws.at(-1)!.blocks[0]!.headline).toBe("Not started · PRs' list is stale")
  })

  test("the assistant reads PRs' pull requests in PRs' words", async () => {
    const { tend } = harness()
    const read = await dayWith().actions!.read!.run(tend, {} as never, asAssistant) as { day: string }
    expect(read.day).toContain("#13 · PR 13 · reviewing · stack root #12 position 1")
  })
})
