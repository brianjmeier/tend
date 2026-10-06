import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"
import { prepareDayClockBaseline } from "./day-clock-baseline"

export const fixtureCalendars = [{ id: "qa-work-calendar", label: "QA work calendar" }, { id: "qa-personal-calendar", label: "QA personal calendar" }]

export async function prepareDayScenarios(input: { scratch: string; dayDirectory: string; draw: any }) {
  const source = join(input.scratch, "qa-day-scenarios-" + crypto.randomUUID())
  await mkdir(source, { mode: 0o700 })
  await cp(input.dayDirectory, source, { recursive: true, dereference: true })
  const view = await readFile(join(source, "tend.view.tsx"), "utf8")
  const viewHash = new Bun.CryptoHasher("sha256").update(view).digest("hex")
  const draw = structuredClone(input.draw)
  draw.calendar = { ...draw.calendar, selectedCalendarIds: [fixtureCalendars[0]!.id] }
  draw.calendarConnection = null
  draw.meetings = { automatic: [{ series: "qa-planning-meeting", title: "QA planning review (fixture; no transcript is read)", press: { action: "askFirstMeeting", label: "Ask first", icon: "x" } }] }
  draw.assistant = { isWired: false, proposals: [], reach: { canDo: [], groups: [{ id: "day", title: "Change your day", headline: "Fixture display only; no assistant or grants", held: "No assistant in this fixture", on: 0, operations: [], actions: [] }] } }
  await writeFile(join(source, "seed.json"), JSON.stringify(draw, null, 2))
  await writeFile(join(source, "tend.station.ts"), `import { defineStation, local } from "tend";
import { DAY_CORE_SETTINGS } from "./settings";
import { listCalendarsInput, selectCalendarsInput, createGoalInput, reviseGoalInput } from "./action-inputs";
import initial from "./seed.json";
const calendars = ${JSON.stringify(fixtureCalendars)};
let draw = initial;
const baseline = structuredClone(initial);
const terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("No terminal or provider in this fixture") }, async alive() { return false }, async kill() {}, attach() { throw new Error("No native attachment") } };
const publish = async tend => { await tend.draw(draw); return {}; };
export default defineStation({ id: "day", title: "Day", machine: local({ terminal }), settings: DAY_CORE_SETTINGS, loop: { every: "60s", run: publish }, actions: {
  listCalendars: { description: "Return two deterministic calendar DTOs; no service or auth is contacted.", access: "user", delegable: true, input: listCalendarsInput, async run() { return { calendars }; } },
  selectCalendars: { description: "Immediately persist only the fixture's selected calendar draw.", access: "user", delegable: true, input: selectCalendarsInput, async run(tend, input) { if (input.calendarIds.some(id => !calendars.some(calendar => calendar.id === id))) throw new Error("Unknown fixture calendar"); draw = { ...draw, calendar: { ...draw.calendar, selectedCalendarIds: [...new Set(input.calendarIds)] } }; return publish(tend); } },
  askFirstMeeting: { description: "Remove only the fixture's automatic-meeting preference; no transcript/provider runs.", access: "user", delegable: true, input: { id: "string" }, async run(tend, input) { draw = { ...draw, meetings: { automatic: draw.meetings.automatic.filter(meeting => meeting.series !== input.id) } }; return publish(tend); } },
  plan: { description: "Refuse a Later Plan in this occupied fixture rail.", access: "all", input: { id: "string" }, async run(tend, input) { const row = draw.later.find(row => row.id === input.id); if (!row) throw new Error("That fixture Later row is gone."); throw new Error("No empty time remains for " + row.title + "."); } },
  createGoal: { description: "Add only a fixture Goal through the actual draw writer.", access: "all", input: createGoalInput, async run(tend, input) { if (!input.line.trim()) throw new Error("Write the Goal first."); draw = { ...draw, goals: [...draw.goals, { id: "qa-goal-" + (draw.goals.length + 1), line: input.line.trim(), ...(input.repository ? { repository: input.repository } : {}), agreedLabel: "agreed in fixture", revision: 1 }] }; return publish(tend); } },
  reviseGoal: { description: "Revise only a fixture Goal.", access: "all", input: reviseGoalInput, async run(tend, input) { draw = { ...draw, goals: draw.goals.map(goal => goal.id === input.id ? { ...goal, line: input.line.trim(), revision: goal.revision + 1 } : goal) }; return publish(tend); } },
  wrapUp: { description: "Refuse new work in the settled fixture scenario.", access: "all", input: {}, async run() { throw new Error("The fixture day is already wrapped up; no work is run."); } },
  qaWrapClock: { description: "Choose a deterministic rail clock for a QA capture; does not run work.", access: "user", delegable: true, input: { at: { type: "string", enum: ["restore", "16:59", "17:00", "17:20", "next-day"] } }, async run(tend, input) {
    if (input.at === "restore") { draw = { ...draw, day: structuredClone(baseline.day), wrapUp: structuredClone(baseline.wrapUp) }; return publish(tend); }
    const hour = 3600000; const start = baseline.day.rail.start; const end = start + 9 * hour; const shift = input.at === "next-day" ? 24 * hour : 0;
    const now = input.at === "16:59" ? start + 7 * hour + 59 * 60000 : input.at === "17:00" ? start + 8 * hour : input.at === "next-day" ? start + shift : start + 8 * hour + 20 * 60000;
    draw = { ...draw, day: { ...baseline.day, label: input.at === "next-day" ? "Mon 5 Oct" : baseline.day.label, now, nowLabel: input.at === "next-day" ? "09:00" : input.at, rail: { start: start + shift, end: end + shift, hours: 9 }, firstHourAt: start + shift, hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"] }, wrapUp: { ...baseline.wrapUp, span: { start: start + 8 * hour + shift, end: end + shift }, isOnRail: true, timeLabel: "17:00", state: input.at === "16:59" || input.at === "next-day" ? "resting" : "settled", headline: input.at === "next-day" ? "New fixture day · no work started" : input.at === "16:59" ? "Fixture day · not wrapped up yet" : "Wrapped up 17:00 · fixture summary", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" }, menu: [] } };
    return publish(tend);
  } }
} });
`)
  await prepareDayClockBaseline(source, draw)
  return { source, viewHash, draw }
}

export async function activateDayScenarios(manifest: AuditManifest) {
  const state = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
  const day = state.stations.find((station: any) => station.id === "day")
  if (!day?.draw) throw new Error("The owned Day draw is absent")
  const prepared = await prepareDayScenarios({ scratch: manifest.scratch, dayDirectory: join(manifest.stations, "day"), draw: day.draw })
  const receipt = await publishOwnedStation(manifest, "day", prepared.source)
  const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
  const view = after.stations.find((station: any) => station.id === "day").view
  const response = await fetch(new URL(view.href, manifest.url))
  if (!response.ok) throw new Error("The activated Day bundle did not answer")
  const bundleSha256 = new Bun.CryptoHasher("sha256").update(await response.text()).digest("hex")
  await writeFile(join(manifest.evidence, "day-scenarios.json"), JSON.stringify({ receipt, view, bundleSha256, preservedBeforeViewSha256: prepared.viewHash, calendars: fixtureCalendars, initiallySelected: [fixtureCalendars[0]!.id], preservedGoalsAndRail: true, reach: "Read-only held DTO; no assistant or grants", meetings: "Fixture preference DTO/action; no transcript reader", wrapClock: "qaWrapClock is prepared but not invoked during Settings setup", boundary: "Calendar business behavior is doubled; catalogue DTOs, SDK action journal/draw writes and renderer controls are real." }, null, 2) + "\n")
  return receipt
}

if (import.meta.main) {
  const [file] = Bun.argv.slice(2)
  if (!file) throw new Error("Usage: day-scenarios.ts /absolute/owned-manifest.json")
  const { doctor } = await import("./serve")
  const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
  await doctor(manifest)
  console.log(JSON.stringify(await activateDayScenarios(manifest), null, 2))
}
