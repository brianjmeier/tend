import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { doctor, type AuditManifest } from "./serve"

const repo = resolve(import.meta.dir, "../../..")
const [manifestPath] = Bun.argv.slice(2)
assert.ok(manifestPath)
const manifest: AuditManifest = JSON.parse(await readFile(manifestPath, "utf8"))
await doctor(manifest)
const directory = join(manifest.stations, "day")
await mkdir(directory, { recursive: true })
await cp(join(repo, "examples/stations/brian/stations/day"), directory, { recursive: true, dereference: true, filter: source => !/(^|\/)node_modules(\/|$)/.test(source) && !/\.(test|gate)\.[cm]?[jt]sx?$/.test(source) })
await writeFile(join(directory, "settings.json"), JSON.stringify({ zone: "America/Argentina/Buenos_Aires", hours: "09:00–17:00", wrapUp: "16:00", repository: "tend", assistantCheckout: "" }, null, 2))
const start = Date.parse("2026-10-04T12:00:00Z")
const end = start + 8 * 3_600_000
const draw = {
  day: { label: "Sun 4 Oct", now: start + 90 * 60_000, nowLabel: "10:30", rail: { start, end, hours: 8 }, firstHourAt: start, hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"] },
  zone: "America/Argentina/Buenos_Aires", calendar: { selectedCalendarIds: [], allDay: [], meetings: [], prompt: null, freshness: { syncedAt: null, ageMinutes: null, stale: true } }, calendarMode: "read-only", retiredCalendarWrites: 0,
  repositories: ["tend", "fixture-project"], goals: [{ id: "qa-goal-1", line: "Keep the next useful result visible", repository: "tend", agreedLabel: "agreed 09:00", revision: 1 }], norths: [], proposals: [], goalProposals: [], sources: ["Deterministic QA fixture"], names: [], afk: "off",
  doubled: { title: "", fromLabel: "", span: null, headline: "", press: { action: "back", label: "Back", icon: "home" }, menu: [] }, catchUp: { waiting: [], answered: [], nothingNeeded: 0 }, workers: [],
  blocks: [{ id: "qa-day-full", title: "The day is already planned", span: { start, end }, spanLabel: "09:00 – 17:00", state: "resting", word: "", headline: "Fixture occupied rail for an honest Plan refusal", headlineTone: "none", chips: [], age: "", press: null, menu: [], children: [] }],
  later: Array.from({ length: 30 }, (_, index) => ({ id: "qa-later-" + (index + 1), title: index === 0 ? "Follow up the first deferred task" : "Deferred fixture task " + (index + 1), span: null, spanLabel: "", state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: { action: "plan", label: "Plan", icon: "clock" }, menu: [] })),
  wrapUp: { span: { start: end - 3_600_000, end }, isOnRail: false, timeLabel: "16:00", state: "resting", headline: "Fixture only", press: { action: "wrapUp", label: "Wrap up", icon: "sunset", reason: "No provider in this fixture" }, menu: [] }, corner: { key: "", text: "", press: { action: "back", label: "Back", icon: "home" } },
  log: { count: 0, day: "2026-10-04", dayLabel: "Sun 4 Oct", filters: ["all", "answered", "held", "declined", "nothing needed"].map(value => ({ value, label: value + " 0", empty: "Nothing logged in this fixture." })), lines: [], earlier: { day: "", label: "Earlier day", reason: "Fixture has one day" }, later: { day: "", label: "Later day", reason: "Fixture has one day" } },
}
await writeFile(join(directory, "seed.json"), JSON.stringify(draw, null, 2))
await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local } from "tend"\nimport { DAY_CORE_SETTINGS } from "./settings"\nimport initial from "./seed.json"\nlet draw = initial\nconst terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("No terminal or provider in this fixture") }, async alive() { return false }, async kill() {}, attach() { throw new Error("No native attachment") } }\nexport default defineStation({ id: "day", title: "Day", machine: local({ terminal }), settings: DAY_CORE_SETTINGS, loop: { every: "60s", async run(tend) { await tend.draw(draw) } }, actions: {
  plan: { description: "Refuse an isolated Later Plan when the rail has no time.", access: "all", input: { id: "string" }, async run(tend, input) { const row = draw.later.find(row => row.id === input.id); if (!row) throw new Error("That fixture Later row is gone."); throw new Error("No empty time remains for " + row.title + ".") } },
  createGoal: { description: "Add a Goal only to this fixture's real durable draw.", access: "all", input: { line: "string", repository: { type: "string", optional: true } }, async run(tend, input) { if (!input.line.trim()) throw new Error("Write the Goal first."); draw = { ...draw, goals: [...draw.goals, { id: "qa-goal-" + (draw.goals.length + 1), line: input.line.trim(), ...(input.repository ? { repository: input.repository } : {}), agreedLabel: "agreed in fixture", revision: 1 }] }; await tend.draw(draw); return {} } },
  reviseGoal: { description: "Revise a fixture Goal.", access: "all", input: { id: "string", line: "string" }, async run(tend, input) { draw = { ...draw, goals: draw.goals.map(goal => goal.id === input.id ? { ...goal, line: input.line.trim(), revision: goal.revision + 1 } : goal) }; await tend.draw(draw); return {} } }
} })\n`)
const response = await fetch(new URL("/__ui_audit_sync", manifest.url), { method: "POST", headers: { "x-ui-audit-nonce": manifest.nonce }, signal: AbortSignal.timeout(60000) })
assert.equal(response.status, 200, await response.clone().text())
console.log(JSON.stringify({ added: "day", directory, state: await response.json(), boundaries: "Goal and Later actions are isolated fixture implementations; no planner/calendar/provider services." }, null, 2))
