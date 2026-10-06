import { cp, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { World } from "../../../tests/acceptance/world"

export const fixtureStamp = "2026-10-04T12:00:00.000Z"
export const backlogQuestion = "Which independently buildable part should start first, and what evidence would show that the result is complete? ".repeat(3) + "\nReference: https://fixture.invalid/" + "x".repeat(350)
const row = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, url: null, project: "Tend", parent: null, priority: "high", status: "prioritized", plate: "next",
  state: "needs", refs: [], isMine: true, isMuted: false, isBlocked: false, blockedBy: [], ageHours: 3,
  pending: null, actionError: null, headline: "Asks you", headlineTone: "warn", press: "answer",
  isSpecced: false, changedSinceSpec: false, landing: null, question: backlogQuestion, draft: null,
  stacked: [], instruction: null, sessions: {}, session: null, whyNot: { spec: [], start: [] },
  body: "An isolated fixture ticket for wrapping and keyboard navigation. No external tracker is connected.",
  cycle: 18, spec: null, ask: { id: "qa-question-1", from: "qa-no-provider", kind: "text", question: backlogQuestion, options: [] },
  ...extra,
})

export const fixtureDraws = {
  backlog: {
    rows: [row("TEND-425", "Keep the next request readable in a narrow pane"), row("TEND-426", "Retain the filter facet when navigating back", { state: "resting", ask: null, question: null, press: "spec", headline: "No spec" })],
    switches: { speccing: "off", starting: "off" }, sources: ["Fixture tracker"], readAge: 0,
    filter: { current: [{ assignee: "me" }], saved: [{ assignee: "me" }], isDefault: true, listed: 2, cost: "fast", choices: { assignees: [{ id: "qa-person", name: "Fixture colleague" }], projects: ["Tend", "Navigation"], cycles: [{ number: 18, relative: "current" }, { number: 19, relative: "next" }] } },
  },
  retrospective: {
    window: { from: "2026-09-27T12:00:00.000Z", to: fixtureStamp },
    runs: [{ id: "qa-run-1", at: fixtureStamp, session: "qa-no-provider", state: "reported", findings: [
      { id: "qa-run-1:f0", question: 2, subject: "TEND-425", what: "A long request is hard to read in a narrow pane", since: "The question includes the evidence needed for a review", severity: "high", discussion: null },
      { id: "qa-run-1:f1", question: 5, subject: "Filters", what: "Returning to a filter facet loses the earlier query", since: "The person retraces their selection", severity: "medium", discussion: null },
    ], edits: [], facts: [{ tags: ["qa"], sentence: "All data in this retrospective is deterministic fixture content." }] }],
  },
  tunnels: { tunnels: [], outcomes: [], remote: { kind: "polling" }, checkedAt: fixtureStamp },
}

const inertTerminal = `const terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("This visual fixture starts no terminal or provider.") }, async alive() { return false }, async kill() {}, attach() { throw new Error("Native attachment is outside this fixture.") } }`

export async function seedAuditStations(world: World, repo: string) {
  for (const name of ["backlog", "retrospective", "tunnels"] as const) {
    const directory = join(world.stationsRoot, name)
    await mkdir(directory, { recursive: true })
    await cp(join(repo, "examples/stations/brian/stations", name), directory, { recursive: true, dereference: true, filter: source => !/\.(test|gate)\.[cm]?[jt]sx?$/.test(source) })
    await writeFile(join(directory, "seed.json"), JSON.stringify(fixtureDraws[name], null, 2))
    const actions = name === "tunnels" ? `
      list: { description: "Read this fixture's tunnel draw.", access: "all", input: {}, async run(tend) { await tend.draw(draw); return {} } },
      open: { description: "Record an isolated tunnel intent; no SSH or port forwarding.", access: "all", input: { port: "number" }, async run(tend, input) { if (!Number.isInteger(input.port) || input.port < 1024 || input.port > 65535) throw new Error("Use a whole port from 1024 to 65535."); draw = { ...draw, outcomes: [{ request: "open " + input.port, result: "refused", message: "Fixture boundary: no SSH tunnel is created.", at: ${JSON.stringify(fixtureStamp)} }] }; await tend.draw(draw); return { fixture: true } } },
      close: { description: "Refuse a real tunnel action in the fixture.", access: "all", input: { port: "number" }, async run() { throw new Error("Fixture boundary: no SSH tunnel exists.") } },
    ` : `
      refresh: { description: "Restate deterministic fixture data.", access: "all", input: {}, async run(tend) { await tend.draw(draw); return {} } },
      run: { description: "Refuse a provider launch in the fixture.", access: "all", input: {}, async run() { throw new Error("Fixture boundary: no provider is connected.") } },
    `
    await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local } from "tend"\nimport initial from "./seed.json"\n${inertTerminal}\nlet draw = initial\nexport default defineStation({ id: ${JSON.stringify(name)}, title: ${JSON.stringify(name[0]!.toUpperCase() + name.slice(1))}, machine: local({ terminal }), loop: { every: "60s", async run(tend) { await tend.draw(draw) } }, actions: { ${actions} } })\n`)
  }
  await world.host.tick()
}
