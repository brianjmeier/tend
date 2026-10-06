import { expect, test } from "bun:test"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk, region, until } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { fixtureCalendars, prepareDayScenarios } from "./day-scenarios"

test("Day Calendar fixture DTO/actions preserve its view/goals/rail and commit only private selection", async () => {
  const world = await openAuditWorld()
  try {
    const directory = join(world.stationsRoot, "day")
    await mkdir(directory)
    await cp(join(resolve(import.meta.dir, "../../.."), "examples/stations/brian/stations/day"), directory, { recursive: true, dereference: true, filter: file => !/\.(test|gate)\.[jt]sx?$/.test(file) })
    await writeFile(join(directory, "settings.json"), JSON.stringify({ zone: "America/Argentina/Buenos_Aires" }))
    const start = Date.parse("2026-10-04T12:00:00Z")
    const draw = { goals: [{ id: "qa-goal", line: "Keep the fixture goal", revision: 1 }], day: { label: "Sun 4 Oct", now: start, nowLabel: "09:00", rail: { start, end: start + 8 * 3600000, hours: 8 }, firstHourAt: start, hours: ["09:00"] }, calendar: { selectedCalendarIds: [], allDay: [], meetings: [], prompt: null, freshness: { syncedAt: null, ageMinutes: null, stale: true } }, later: [], wrapUp: { span: { start: start + 7 * 3600000, end: start + 8 * 3600000 }, isOnRail: false, timeLabel: "16:00", state: "resting", headline: "Fixture", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" }, menu: [] } }
    const prepared = await prepareDayScenarios({ scratch: world.root, dayDirectory: directory, draw })
    expect(await readFile(join(prepared.source, "tend.view.tsx"), "utf8")).toBe(await readFile(join(directory, "tend.view.tsx"), "utf8"))
    await cp(prepared.source, directory, { recursive: true })
    await world.host.tick()
    await until("the owned Day fixture's initial draw", () => region(world, "day") ?? undefined)
    expect(world.writer.current().stations[0]!.conditions).toEqual([])
    const catalog = await expectOk(world, "actions.day.listCalendars", {})
    expect(catalog).toEqual({ calendars: fixtureCalendars })
    expect(region(world, "day").calendar.selectedCalendarIds).toEqual([fixtureCalendars[0]!.id])
    await expectOk(world, "actions.day.selectCalendars", { calendarIds: fixtureCalendars.map(calendar => calendar.id) })
    const disk = JSON.parse(await readFile(join(world.stateDirectory, "state-document.json"), "utf8"))
    expect(disk.stations[0].draw.calendar.selectedCalendarIds).toEqual(fixtureCalendars.map(calendar => calendar.id))
    expect(disk.stations[0].draw.goals).toEqual(draw.goals)
    expect(disk.stations[0].draw.day.rail).toEqual(draw.day.rail)
    await expectOk(world, "actions.day.qaWrapClock", { at: "17:20" })
    expect(region(world, "day").day.nowLabel).toBe("17:20")
    expect(region(world, "day").wrapUp.state).toBe("settled")
    await expectOk(world, "actions.day.createGoal", { line: "Keep a newer Goal across source refresh" })
    const beforeRefresh = structuredClone(region(world, "day"))
    await writeFile(join(directory, "seed.json"), JSON.stringify(beforeRefresh))
    await world.host.tick()
    const pending = world.writer.current().stations.find(station => station.id === "day")!.pendingVersion
    expect(pending).toBeDefined()
    await world.host.reload("day", pending!.fingerprint)
    await until("the refreshed Day fixture's current draw", () => region(world, "day") ?? undefined)
    expect(region(world, "day").day.nowLabel).toBe("17:20")
    await expectOk(world, "actions.day.qaWrapClock", { at: "restore" })
    expect(region(world, "day").day).toEqual(draw.day)
    expect(region(world, "day").wrapUp).toEqual(draw.wrapUp)
    expect(region(world, "day").day.rail).toEqual(draw.day.rail)
    expect(region(world, "day").calendar.selectedCalendarIds).toEqual(fixtureCalendars.map(calendar => calendar.id))
    expect(region(world, "day").goals).toEqual(beforeRefresh.goals)
  } finally { await closeWorlds() }
}, 60000)
