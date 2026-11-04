import { UNSPLIT } from "./testing/side"
import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, test } from "bun:test"
import { conversationTestKit, requestTestKit } from "tend/testing"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { StationProps, Tend } from "tend"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { FIXERS_LEAD } from "./lease-targets"
import { settingsOf } from "../prs-settings"
import type { WorkerCard } from "../worker-delegation"
import { createWorkerRoster, defaultRosterRoot } from "../worker-roster"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"
import { graphqlStdoutOf, nodeOf, tendOf } from "./testing/tend"
import { headOf, ME, NOW, type World } from "./testing/world"
import type { PrsDraw } from "./view"

const LEAD_NAME = FIXERS_LEAD.name

const scratches: string[] = []
afterEach(async () => {
  for (const scratch of scratches.splice(0)) await rm(scratch, { recursive: true, force: true })
})

const OLDER_HEAD = "0ld".padEnd(40, "0")
const LONG_AGO = new Date(Date.parse(NOW) - 3 * 24 * 60 * 60_000).toISOString()

const standing = async (open: { isOpen: boolean; isRemembered?: boolean; clone?: string }) => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-retirement-")))
  scratches.push(scratch)
  const now = Date.parse(NOW)
  const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
  const kit = conversationTestKit()
  const worker = await kit.sessions.spawn({ displayName: "worker:fix-1 · Fix #1", conversation: { keepAlive: false } })
  const lead = await kit.sessions.spawn({ displayName: LEAD_NAME, refs: [{ kind: "fixers-lead", id: "lead" }], conversation: { keepAlive: false } })
  const world: World = { prs: open.isRemembered === false ? [] : [{ number: 1, author: ME, ci: "failing", remembered: { session: { id: worker.id, state: "running", role: "fix" } } }] }
  const remembered = await tendOf(world)
  const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
    if (argv[0] === "git" && argv[1] === "-C" && argv[2] === open.clone) {
      const ran = Bun.spawnSync([...argv])
      return { exitCode: ran.exitCode, stdout: ran.stdout.toString(), stderr: ran.stderr.toString() }
    }
    if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "view") return { exitCode: 0, stderr: "", stdout: JSON.stringify({ state: open.isOpen ? "OPEN" : "CLOSED", headRefOid: headOf(1) }) }
    if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
    return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, open.isOpen ? [nodeOf(world.prs![0]!, world, now, now - 60_000)] : []) }
  } }) } }
  const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
  world.me = settings.me
  await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
  await writeFile(settings.statePath, remembered.stateFile(), { mode: 0o600 })
  remembered.dispose()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await roster.mutate(() => ({
    entries: [{ slot: "fix-1", role: "background", origin: { kind: "station", stationId: "fixers", goal: "Fix #1" }, supervisor: null, root: "fix-1", goal: "Fix #1", sessionId: worker.id, ...(open.clone === undefined ? { workspace: { mode: "foreign" as const } } : { workspace: { mode: "isolated" as const, cwd: open.clone, repository: "monorepo", branch: "brian/fix-1" }, done: { at: NOW, summary: "Reviewed", pr: 1, inputRevision: null } }), createdAt: NOW }],
    result: undefined,
  }))
  const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
  const lastActive = new Map<string, string>()
  const tend = { sessions: { ...kit.sessions, transcript: async () => ({ revision: 0, items: [] }), messages: async () => ({ messages: [], nextRevision: 0 }), draw: async () => {}, await: async () => ({ kind: "timeout" }), ask: async () => ({ id: "ask-1" }) }, grants: { mint: async () => {} }, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }), patch: async () => {} }, draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
  const ctx = (): StationProps => ({ id: "fixers", title: "Pull Requests", machine: "local", sessions: kit.props().map((session) => ({ ...session, machine: "local", ...(lastActive.has(session.id) ? { lastActiveAt: lastActive.get(session.id)! } : {}) })), ...requests.props("fixers"), fallback: null, signal: new AbortController().signal }) as unknown as StationProps
  const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
  const pass = () => station.loop!.run(tend, ctx())
  const ranAt = async (head: string, handled: boolean) => {
    const state = JSON.parse(await readFile(settings.statePath, "utf8"))
    const memory = state.memories["1"]
    memory.lastAssignments = { [worker.id]: { lane: "fix", assignmentId: "fix-1", head } }
    memory.handled = handled ? { fix: head } : {}
    await writeFile(settings.statePath, JSON.stringify(state), { mode: 0o600 })
  }
  const onBoard = () => kit.props().map((session) => session.id)
  return { kit, worker, lead, pass, ranAt, onBoard, lastActive }
}

test("a resting PR worker untouched for three days leaves the board, its lane unfinished; the Fixers lead, untouched as long, stays", async () => {
  const s = await standing({ isOpen: true })
  await s.ranAt(headOf(1), false)
  s.kit.rest(s.worker.id)
  s.kit.rest(s.lead.id)
  s.lastActive.set(s.worker.id, LONG_AGO)
  s.lastActive.set(s.lead.id, LONG_AGO)
  await s.pass()
  expect(s.onBoard()).not.toContain(s.worker.id)
  expect(s.onBoard()).toContain(s.lead.id)
})

test("a resting PR worker whose lane landed leaves once the PR's head moved past where it ran; at that head it stays", async () => {
  const atHead = await standing({ isOpen: true })
  await atHead.ranAt(headOf(1), true)
  atHead.kit.rest(atHead.worker.id)
  await atHead.pass()
  await atHead.pass()
  expect(atHead.onBoard()).toContain(atHead.worker.id)
  const moved = await standing({ isOpen: true })
  await moved.ranAt(OLDER_HEAD, true)
  moved.kit.rest(moved.worker.id)
  await moved.pass()
  await moved.pass()
  expect(moved.onBoard()).not.toContain(moved.worker.id)
})

test("a resting PR worker whose PR was closed unmerged leaves the board once GitHub says so, though PRs no longer holds that PR", async () => {
  const clone = join(await realpath(await mkdtemp(join(tmpdir(), "tend-prs-clone-"))), "checkout")
  scratches.push(dirname(clone))
  const remote = join(dirname(clone), "remote.git")
  const inClone = (...argv: string[]) => Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", ...argv])
  inClone("init", "-q", "--bare", "-b", "main", remote)
  inClone("clone", "-q", remote, clone)
  await writeFile(join(clone, "a.ts"), "one\n")
  inClone("-C", clone, "add", ".")
  inClone("-C", clone, "commit", "-q", "-m", "one")
  inClone("-C", clone, "push", "-q", "origin", "main")
  const s = await standing({ isOpen: false, isRemembered: false, clone })
  s.kit.rest(s.worker.id)
  await s.pass()
  await s.pass()
  await s.pass()
  expect(s.onBoard()).not.toContain(s.worker.id)
})
