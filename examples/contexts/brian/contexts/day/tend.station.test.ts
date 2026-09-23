import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { Tend } from "tend"

import { createDayContext, type DayDraw } from "./context"
import { EMPTY_STATE } from "./memory"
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
  await createDayStore(path).save({ ...EMPTY_STATE, blocks: [{ id: "b1", title: "Close the loop", start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z") }] })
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
