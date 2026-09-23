import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { Tend } from "tend"

import type { Block, BlockName } from "./block"
import { createDayContext, type DayDraw, type DaySeams } from "./context"
import { EMPTY_STATE } from "./memory"
import { agreeNorth } from "./north"
import { createDayStore } from "./store"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { DAY_SETTINGS, daySettingsOf } from "./settings"

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, {})

test("Day stands as a station of its own that declares the zone it keeps time in", () => {
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), SETTINGS)
  expect(station).toMatchObject({ id: "day", title: "Day", icon: "clock", settings: DAY_SETTINGS })
  expect(DAY_SETTINGS.zone).toMatchObject({ kind: "text", title: "Time zone — an IANA name like Europe/Madrid" })
})

test("Day runs where the profile's workers run, and spawns no agent of its own", () => {
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), SETTINGS)
  expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-example" })
  expect(station.machine).not.toHaveProperty("agent")
})

const utc = (iso: string): number => Date.parse(iso)
const tendOf = (draws: DayDraw[]) => ({ draw: async (draw: DayDraw) => { draws.push(draw) } }) as unknown as Tend<DayDraw>
const props = { machine: "m", id: "day", title: "Day", sessions: [] }

test("every half minute the loop draws the day from the store: the rail in the zone, today's blocks on it", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-station-"))
  const path = join(root, "day.json")
  await createDayStore(path).save({ ...EMPTY_STATE, blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop" }, start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z"), reason: "" }] })
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, {}), statePath: path }, { now: () => utc("2026-09-21T13:12:00Z") })
  const draws: DayDraw[] = []
  expect(station.loop?.every).toBe("30s")
  await station.loop!.run(tendOf(draws), props)
  expect(draws).toHaveLength(1)
  expect(draws[0]!.day).toMatchObject({ label: "Mon 21 Sep", nowLabel: "10:12", hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"] })
  expect(draws[0]!.blocks.map((block) => block.spanLabel)).toEqual(["13:00 – 15:00"])
  await rm(root, { recursive: true, force: true })
})

test("Refresh is Brian's press and draws the day again at once", async () => {
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...SETTINGS, statePath: join(await mkdtemp(join(tmpdir(), "day-station-")), "day.json") }, { now: () => utc("2026-09-21T13:12:00Z") })
  const draws: DayDraw[] = []
  expect(station.actions?.refresh).toMatchObject({ access: "user", title: "Refresh day" })
  await station.actions!.refresh!.run(tendOf(draws), {} as never, { ...props, caller: { kind: "user" } })
  expect(draws).toHaveLength(1)
})

describe("✎ agrees a north", () => {
  const TEND = { kind: "project" as const, id: "p-tend", name: "Tend" }
  const stationAt = async (at: string) => {
    const path = join(await mkdtemp(join(tmpdir(), "day-station-")), "day.json")
    const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, {}), statePath: path }, { now: () => utc(at) })
    return { station, path }
  }
  const user = { ...props, caller: { kind: "user" as const } }

  test("it is Brian's press alone", async () => {
    const { station } = await stationAt("2026-09-21T12:05:00Z")
    expect(station.actions?.agreeNorth).toMatchObject({ access: "user", title: "Agree the north" })
  })

  test("agreeing writes the north to disk at the next revision, records the approval with an empty steer, logs it, and draws the day again", async () => {
    const { station, path } = await stationAt("2026-09-21T12:05:00Z")
    const draws: DayDraw[] = []
    await station.actions!.agreeNorth!.run(tendOf(draws), { scope: TEND, line: "One working station flow, end to end." } as never, user)
    const stored = await createDayStore(path).load()
    expect(stored.norths).toEqual([{ scope: TEND, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 1, history: [{ line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] }])
    expect(stored.approvals).toEqual([{ scope: TEND, revision: 1, steer: [], approver: { kind: "user" }, intents: [], at: utc("2026-09-21T12:05:00Z") }])
    expect(stored.log).toEqual([{ at: utc("2026-09-21T12:05:00Z"), what: "north agreed · Tend · One working station flow, end to end." }])
    expect(draws).toHaveLength(1)
    expect(draws[0]!.norths).toEqual([{ scope: TEND, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 1 }])
  })

  test("an edit builds on what is on disk and names the sessions Brian steered", async () => {
    const { station, path } = await stationAt("2026-09-21T15:40:00Z")
    await createDayStore(path).save({ ...EMPTY_STATE, norths: agreeNorth([], { scope: TEND, line: "The first flow.", steer: [], approver: { kind: "user" }, at: utc("2026-09-21T12:05:00Z") }).norths })
    await station.actions!.agreeNorth!.run(tendOf([]), { scope: TEND, line: "The morning, end to end.", steer: ["s-1"] } as never, user)
    const stored = await createDayStore(path).load()
    expect(stored.norths[0]).toMatchObject({ line: "The morning, end to end.", revision: 2 })
    expect(stored.approvals).toEqual([{ scope: TEND, revision: 2, steer: ["s-1"], approver: { kind: "user" }, intents: [{ kind: "north", to: "s-1", scope: TEND, revision: 2 }], at: utc("2026-09-21T15:40:00Z") }])
  })

  test("the same line again writes nothing and logs nothing", async () => {
    const { station, path } = await stationAt("2026-09-21T15:40:00Z")
    const standing = { ...EMPTY_STATE, norths: agreeNorth([], { scope: TEND, line: "The first flow.", steer: [], approver: { kind: "user" }, at: utc("2026-09-21T12:05:00Z") }).norths }
    await createDayStore(path).save(standing)
    await station.actions!.agreeNorth!.run(tendOf([]), { scope: TEND, line: "The first flow." } as never, user)
    expect(await createDayStore(path).load()).toEqual(standing)
  })

  test("a paragraph is refused with the reason and nothing is written", async () => {
    const { station, path } = await stationAt("2026-09-21T15:40:00Z")
    await expect(station.actions!.agreeNorth!.run(tendOf([]), { scope: TEND, line: "Finish.\nThen test." } as never, user)).rejects.toThrow("A north is one line of at most 200 characters, with nothing around it.")
    expect(await createDayStore(path).load()).toEqual(EMPTY_STATE)
  })
})

describe("a block cut by hand", () => {
  const PROJECT: BlockName = { kind: "project", id: "p-day", name: "Bring the Day station to life", tickets: [{ id: "THE-4401", title: "Agree on the smallest useful scope", isDone: true }, { id: "THE-4402", title: "Prototype the focus-group view", isDone: false }] }
  const user = { ...props, caller: { kind: "user" as const } }
  const stationWith = async (seams: DaySeams = {}) => {
    const path = join(await mkdtemp(join(tmpdir(), "day-station-")), "day.json")
    const written: Block[] = []
    const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, {}), statePath: path }, {
      now: () => utc("2026-09-21T13:12:00Z"),
      newId: () => "b-cut",
      calendar: { blockCut: async (block) => { written.push(block) } },
      ...seams,
    })
    return { station, path, written }
  }
  const THIRTEEN = utc("2026-09-21T16:00:00Z")
  const FIFTEEN = utc("2026-09-21T18:00:00Z")

  test("cutting is Brian's press, and asks for nothing but where and a name", async () => {
    const { station } = await stationWith()
    expect(station.actions?.cut).toMatchObject({ access: "user", title: "Cut a block" })
    expect(Object.keys(station.actions!.cut!.input)).toEqual(["start", "end", "name"])
  })

  test("a line of text cuts a block where it was dropped: on disk, in the log, handed to the calendar's seam, drawn at once", async () => {
    const { station, path, written } = await stationWith()
    const draws: DayDraw[] = []
    expect(await station.actions!.cut!.run(tendOf(draws), { start: THIRTEEN, end: FIFTEEN, name: "  Close the loop " } as never, user)).toEqual({ id: "b-cut" })
    const block: Block = { id: "b-cut", name: { kind: "text", line: "Close the loop" }, start: THIRTEEN, end: FIFTEEN, reason: "" }
    const stored = await createDayStore(path).load()
    expect(stored.blocks).toEqual([block])
    expect(stored.log).toEqual([{ at: utc("2026-09-21T13:12:00Z"), what: "block cut · Close the loop · 13:00 – 15:00" }])
    expect(written).toEqual([block])
    expect(draws.at(-1)!.blocks).toMatchObject([{ id: "b-cut", title: "Close the loop", spanLabel: "13:00 – 15:00", headline: "Not begun" }])
  })

  test("a Linear ticket's id cuts a ticket's block", async () => {
    const { station, path } = await stationWith()
    await station.actions!.cut!.run(tendOf([]), { start: THIRTEEN, end: FIFTEEN, name: "THE-4410" } as never, user)
    expect((await createDayStore(path).load()).blocks[0]!.name).toEqual({ kind: "ticket", id: "THE-4410", title: "" })
  })

  test("a name Linear knows is read through the one seam: a project's block carries its tickets", async () => {
    const { station } = await stationWith({ names: async (name) => (name === "Bring the Day station to life" ? PROJECT : { kind: "text", line: name }) })
    const draws: DayDraw[] = []
    await station.actions!.cut!.run(tendOf(draws), { start: THIRTEEN, end: FIFTEEN, name: "Bring the Day station to life" } as never, user)
    expect(draws.at(-1)!.blocks[0]).toMatchObject({ chips: ["Project · Linear"], headline: "Not begun · 1 of 2 tickets done", children: [{ id: "THE-4401" }, { id: "THE-4402" }] })
  })

  test("no name, or a block that ends before it starts, is refused with the reason and nothing is written", async () => {
    const { station, path, written } = await stationWith()
    await expect(station.actions!.cut!.run(tendOf([]), { start: THIRTEEN, end: FIFTEEN, name: "  " } as never, user)).rejects.toThrow("A block's name is one line of at most 200 characters")
    await expect(station.actions!.cut!.run(tendOf([]), { start: FIFTEEN, end: THIRTEEN, name: "Close the loop" } as never, user)).rejects.toThrow("A block ends after it starts.")
    expect(await createDayStore(path).load()).toEqual(EMPTY_STATE)
    expect(written).toEqual([])
  })
})
