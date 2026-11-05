import { MINUTE, SECOND, testClock } from "tend/testing"
import { expect, test } from "bun:test"

import { repositoriesOf } from "./managed-repositories"
import type { Fallbacks } from "./provider-retry"
import type { RosterEntry } from "./roster-entry"
import { exactEntry } from "./roster-shape"
import { createSupervisorMail } from "./supervisor-mail"
import type { WorkerSession, WorkerTend } from "./worker-tend"

const FIREWORKS = "litellm/fireworks/global/deepseek-v4-1-flash"
const VENICE = "litellm/venice/us/deepseek-v4-1-flash"
const DEEPSEEK: Fallbacks = new Map([[FIREWORKS, [VENICE]], [VENICE, [FIREWORKS]]])
const NONE: Fallbacks = new Map()
const MODEL_GROUP_404 = `litellm.NotFoundError: NotFoundError: Fireworks_aiException - No fallback model group found for lookup_groups=fireworks/global/deepseek-v4-1-flash. Fallbacks=[]. Received Model Group=fireworks/global/deepseek-v4-1-flash`
const HERE_ONLY: ReadonlySet<string> = new Set()

const background = (): RosterEntry => ({
  slot: "sub",
  role: "background",
  origin: { kind: "session", sessionId: "sess-boss" },
  supervisor: "sess-boss",
  root: "boss",
  goal: "Fix the thing.",
  sessionId: "sess-sub",
  workspace: { mode: "isolated", cwd: "/work/sub", repository: "tend", branch: "main" },
  createdAt: "2026-11-05T04:00:00.000Z",
})

type Sent = { id: string; body: string; tags?: string[]; requestId: string }

/** One sub-Worker under its supervisor, with the station's mail run as the loop runs it: scan, retry, claim, mail. */
const worldOf = (fallbacks: Fallbacks) => {
  const clock = testClock({ startsAt: Date.parse("2026-11-05T04:13:00.000Z") })
  let entries = [background()]
  const roster = {
    entries: async () => entries,
    mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => {
      const next = change(entries)
      entries = next.entries
      return next.result
    },
    patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => {
      entries = entries.map((entry) => (entry.slot === slot ? change(entry) : entry))
    },
  }
  let model = FIREWORKS
  let revision = 1
  let items: unknown[] = []
  let status: "idle" | "running" = "idle"
  const sent: Sent[] = []
  const configured: { id: string; setting: string; value: string | null }[] = []
  const mailbox: { id: string; revision: number; from: { kind: string; sessionId?: string }; body: string; createdAt: string }[] = []
  const tend = {
    sessions: {
      messages: async () => ({ messages: mailbox, nextRevision: mailbox.length }),
      transcript: async () => ({ items, status: "idle", program: { settings: [{ id: "model", value: model }] } }),
      send: async (input: Sent) => {
        sent.push(input)
        if (input.id === "sess-boss") mailbox.push({ id: `m${mailbox.length + 1}`, revision: mailbox.length + 1, from: { kind: "station" }, body: input.body, createdAt: new Date(clock.now()).toISOString() })
      },
      configure: async (input: { id: string; setting: string; value: string | null }) => {
        configured.push(input)
        if (input.setting === "model" && input.value !== null) model = input.value
      },
    },
  } as unknown as WorkerTend
  const sessionsNow = (): Map<string, WorkerSession> => new Map<string, WorkerSession>([
    ["sess-boss", { id: "sess-boss", displayName: "boss", alive: false }],
    ["sess-sub", { id: "sess-sub", displayName: "sub", alive: true, conversation: { program: "pi", status, revision, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }],
  ])
  let mail = createSupervisorMail({ roster: roster as never, now: () => new Date(clock.now()).toISOString(), monitors: async () => [], fallbacks })
  const pass = async () => {
    const sessions = sessionsNow()
    const scans = await mail.scanRests(tend, sessions, entries, HERE_ONLY)
    const retried = await mail.retryProviderFailures(tend, sessions, scans)
    expect(retried.failures).toEqual([])
    const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, retried.scans, HERE_ONLY)
    expect(await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)).toEqual([])
  }
  const turnEnds = async (end: unknown[]) => {
    status = "running"
    revision += 1
    await pass()
    status = "idle"
    revision += 1
    items = end
    await pass()
  }
  const failsWith = (message: string) => turnEnds([{ item: { role: "user", parts: [{ kind: "text", text: "go" }] } }, { item: { role: "agent", parts: [], detail: { role: "assistant", stopReason: "error", errorMessage: message } } }])
  const succeeds = () => turnEnds([{ item: { role: "agent", parts: [{ kind: "text", text: "Committed the fix." }] } }])
  const after = async (ms: number) => {
    clock.advance(ms)
    await pass()
  }
  return {
    clock, sent, configured, pass, failsWith, succeeds, after,
    entry: () => entries[0]!,
    model: () => model,
    retries: () => sent.filter((mail) => mail.id === "sess-sub" && mail.tags?.includes("provider-retry") === true),
    toSupervisor: () => sent.filter((mail) => mail.id === "sess-boss"),
    reload: () => {
      entries = entries.map((entry) => exactEntry(JSON.parse(JSON.stringify(entry)), repositoriesOf(["me/tend"])))
      mail = createSupervisorMail({ roster: roster as never, now: () => new Date(clock.now()).toISOString(), monitors: async () => [], fallbacks })
    },
  }
}

test("a sub-Worker that fails on a gateway's missing route is retried in its own session, with growing waits, and its supervisor hears nothing", async () => {
  const world = worldOf(DEEPSEEK)
  await world.failsWith(MODEL_GROUP_404)
  expect(world.toSupervisor()).toEqual([])
  expect(world.retries()).toEqual([])

  await world.after(29 * SECOND)
  expect(world.retries()).toEqual([])
  await world.after(1 * SECOND)
  expect(world.retries()).toHaveLength(1)
  expect(world.retries()[0]!.body).toContain("temporary provider error")

  await world.failsWith(MODEL_GROUP_404)
  await world.after(59 * SECOND)
  expect(world.retries()).toHaveLength(1)
  await world.after(1 * SECOND)
  expect(world.retries()).toHaveLength(2)
  expect(world.toSupervisor()).toEqual([])
  expect(world.configured).toEqual([])

  await world.succeeds()
  expect(world.entry().providerRetry).toBeUndefined()
  await world.failsWith(MODEL_GROUP_404)
  await world.after(30 * SECOND)
  expect(world.retries()).toHaveLength(3)
})

test("after ten minutes of failures the sub-Worker moves to its fallback route in the same session, then its supervisor hears the failure naming both routes", async () => {
  const world = worldOf(DEEPSEEK)
  await world.failsWith(MODEL_GROUP_404)
  while (world.configured.length === 0) {
    await world.after(30 * SECOND)
    if (world.entry().providerRetry?.retryAt === null) await world.failsWith(MODEL_GROUP_404)
  }
  expect(world.configured).toEqual([{ id: "sess-sub", setting: "model", value: VENICE }])
  expect(world.toSupervisor()).toHaveLength(1)
  expect(world.toSupervisor()[0]!.body).toContain(`${FIREWORKS}`)
  expect(world.toSupervisor()[0]!.body).toContain(`switched it to ${VENICE}`)
  expect(world.entry().providerRetry).toMatchObject({ routes: [FIREWORKS, VENICE], attempts: 0 })

  while (world.toSupervisor().length === 1) {
    await world.failsWith(MODEL_GROUP_404)
    await world.after(4 * MINUTE)
  }
  expect(world.configured).toHaveLength(1)
  expect(world.toSupervisor()).toHaveLength(2)
  const failure = world.toSupervisor()[1]!.body
  expect(failure).toContain("failed")
  expect(failure).toContain(`${FIREWORKS}, ${VENICE}`)
  expect(failure).toContain("kept failing, not the request")
  expect(failure).not.toContain("invalid")
  expect(failure).not.toContain("no fallbacks")
})

test("a model with no fallbacks is retried for ten minutes, then its supervisor is told it has none", async () => {
  const world = worldOf(NONE)
  await world.failsWith(MODEL_GROUP_404)
  while (world.toSupervisor().length === 0) {
    await world.after(30 * SECOND)
    if (world.entry().providerRetry?.retryAt === null) await world.failsWith(MODEL_GROUP_404)
  }
  expect(world.configured).toEqual([])
  expect(world.toSupervisor()).toHaveLength(1)
  expect(world.toSupervisor()[0]!.body).toContain("That model has no fallbacks in Workers settings (fallbacks).")
  expect(world.toSupervisor()[0]!.body).toContain(FIREWORKS)
})

test("a second failure after the supervisor's mail resumed the Worker reaches the supervisor too, and a rescan of that rest stays quiet", async () => {
  const world = worldOf(DEEPSEEK)
  await world.failsWith("401: invalid api key")
  expect(world.toSupervisor()).toHaveLength(1)
  expect(world.toSupervisor()[0]!.body).toContain("refused the credentials")

  await world.failsWith("401: invalid api key")
  expect(world.toSupervisor()).toHaveLength(2)
  expect(world.retries()).toEqual([])

  await world.pass()
  await world.after(MINUTE)
  expect(world.toSupervisor()).toHaveLength(2)
})

test("a reload in the middle of the retry window keeps the attempts and the routes tried", async () => {
  const world = worldOf(DEEPSEEK)
  await world.failsWith(MODEL_GROUP_404)
  await world.after(30 * SECOND)
  await world.failsWith(MODEL_GROUP_404)
  expect(world.entry().providerRetry).toMatchObject({ attempts: 1, routes: [FIREWORKS] })

  world.reload()
  expect(world.entry().providerRetry).toMatchObject({ attempts: 1, routes: [FIREWORKS] })
  await world.after(59 * SECOND)
  expect(world.retries()).toHaveLength(1)
  await world.after(1 * SECOND)
  expect(world.retries()).toHaveLength(2)
  expect(world.entry().providerRetry).toMatchObject({ attempts: 2, routes: [FIREWORKS] })
})
