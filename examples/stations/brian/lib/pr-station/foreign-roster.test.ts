import { UNSPLIT } from "./testing/side"
import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, test } from "bun:test"
import { agentCaller, conversationTestKit, requestTestKit } from "tend/testing"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { StationProps, Tend } from "tend"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { settingsOf } from "../prs-settings"
import type { WorkerCard } from "../worker-delegation"
import { defaultRosterRoot } from "../worker-roster"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"
import { graphqlStdoutOf, nodeOf, tendOf } from "./testing/tend"
import { ME, NOW, type World } from "./testing/world"
import type { PrsDraw } from "./view"

const scratches: string[] = []
afterEach(async () => {
  for (const scratch of scratches.splice(0)) await rm(scratch, { recursive: true, force: true })
})

test("a PRs pass completes on a Workers roster where one entry carries a field PRs doesn't know yet", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-foreign-roster-")))
  scratches.push(scratch)
  const now = Date.parse(NOW)
  const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
  const kit = conversationTestKit()
  const worker = await kit.sessions.spawn({ displayName: "worker:one · One", conversation: { keepAlive: false } })
  const world: World = { prs: [{ number: 1, author: ME, ci: "green" }] }
  const remembered = await tendOf(world)
  const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
    if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
    return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, world.prs!.map((pr) => nodeOf(pr, world, now, now - 60_000))) }
  } }) } }
  const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
  world.me = settings.me
  await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
  await writeFile(settings.statePath, remembered.stateFile(), { mode: 0o600 })
  remembered.dispose()

  const workersRoot = defaultRosterRoot(environment, profile.state.namespace("workers"))
  await mkdir(workersRoot, { recursive: true, mode: 0o700 })
  const roster = JSON.stringify({ version: 1, entries: [{
    slot: "one", role: "background", origin: { kind: "station", stationId: "workers", goal: "One" }, supervisor: null, root: "one", goal: "One", sessionId: worker.id,
    workspace: { mode: "foreign" }, createdAt: NOW, fieldFromTheFuturePrs: { stage: "new" },
  }] })
  await writeFile(join(workersRoot, "roster.json"), roster, { mode: 0o600 })

  const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
  const tend = { sessions: { ...kit.sessions, transcript: async () => ({ items: [] }), messages: async () => ({ messages: [], nextRevision: 0 }), draw: async () => {} }, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }), patch: async () => {} }, draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
  const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: kit.props().map((session) => ({ ...session, machine: "local" })), ...requests.props("fixers"), fallback: null, caller: agentCaller(worker.id), agentChoice: { kind: "not-requested" }, checked: null, signal: new AbortController().signal } as unknown as StationProps
  const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })

  await station.loop!.run(tend, ctx)
  expect(await readFile(join(workersRoot, "roster.json"), "utf8")).toBe(roster)
})
