import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import type { ConversationPromptInput, ReviveThen, SessionAsk } from "../../../../packages/tend/src/index"
import { createSessionHost, type ConversationCustody } from "./session-host"
import type { PromptVoice } from "../conversations/conversation-host"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { STATION_CLOSURE, type StationMailRun } from "./session-mail"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  voices.splice(0)
  for (const close of cleanup.splice(0).reverse()) await close()
})

const ID = "sess-conversation"

type Delivered = { id: string; message: string }

type Revived = { id: string; then: ReviveThen }

const voices: PromptVoice[] = []

type Resting = "awake" | "released" | "rested"

const seed = (writer: StateWriter, directory: string, resting: Resting = "awake") =>
  writer.write((document) => ({
    ...document,
    stations: [{
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null,
      conditions: [], sessions: [{
        id: ID, callsign: `called-${ID}`, identityRevision: 0, displayName: "Conversation", alive: resting === "awake", machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { kind: "configured-agent" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        run: {
          kind: "conversation", keepAlive: false, rest: resting === "released" ? { kind: "released" as const } : { kind: "none" as const }, program: "fake", stateDir: join(directory, "conversations", ID),
          summary: { status: resting === "awake" ? "idle" : "exited", revision: 3, epoch: 1, pendingRequests: 0 },
        },
      }],
    }],
  }))

const daemonOver = async (directory: string, delivered: Delivered[], refuse: { next?: string } = {}, revived: Revived[] = [], steps: string[] = [], held: { revive?: Promise<void> } = {}) => {
  const runtime = createDaemonRuntime()
  cleanup.push(() => runtime.dispose())
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused" })
  host.wireConversations({
    prompt: async (id: string, input: { message: string }, voice: PromptVoice) => {
      voices.push(voice)
      const refusal = refuse.next
      refuse.next = undefined
      if (refusal !== undefined) throw new Error(refusal)
      delivered.push({ id, message: input.message })
    },
    revive: async (id: string, options: { then: ReviveThen }) => {
      revived.push({ id, then: options.then })
      steps.push(`revive then ${options.then}`)
      await held.revive
      await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => (session.id === id ? { ...session, alive: true } : session)) })) }))
    },
    configure: async (_id: string, change: { setting: string }) => {
      if (writer.current().stations[0]!.sessions[0]!.alive !== true) throw new Error("The session is resting — revive it first.")
      const refusal = refuse.next
      refuse.next = undefined
      if (refusal !== undefined) throw new Error(refusal)
      steps.push(`configure ${change.setting}`)
    },
    continueInterruptedTurn: async () => { steps.push("continue the interrupted turn") },
  } as unknown as ConversationCustody)
  const revision = () => writer.current().stations[0]!.sessions[0]!.inputRevision ?? 0
  return { host, writer, revision, dispose: () => runtime.dispose() }
}

const world = async (resting: Resting = "awake") => {
  const directory = await temporary.create("tend-prompt-")
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const delivered: Delivered[] = []
  const revived: Revived[] = []
  const refuse: { next?: string } = {}
  const steps: string[] = []
  const held: { revive?: Promise<void> } = {}
  const daemon = await daemonOver(directory, delivered, refuse, revived, steps, held)
  await seed(daemon.writer, directory, resting)
  return { ...daemon, directory, delivered, revived, refuse, steps, held }
}

const prompt = (host: Awaited<ReturnType<typeof world>>["host"], input: Omit<ConversationPromptInput, "id" | "recall" | "delivery"> & { delivery?: ConversationPromptInput["delivery"] }) =>
  host.userVerbs().prompt({ id: ID, recall: null, delivery: "queue", ...input })

test("a prompt carrying a request id reaches the program exactly as a bare one, once for any number of exact retries", async () => {
  const { host, delivered, revision } = await world()
  await prompt(host, { message: "Keep the existing name.", requestId: "reply-one" })
  await prompt(host, { message: "Keep the existing name.", requestId: "reply-one" })
  expect(delivered).toEqual([{ id: ID, message: "Keep the existing name." }])
  expect(revision()).toBe(1)
})

test("the same request id with different words is refused, and nothing reaches the program", async () => {
  const { host, delivered, revision } = await world()
  await prompt(host, { message: "Keep the existing name.", requestId: "reply-one" })
  await expect(prompt(host, { message: "Rename it.", requestId: "reply-one" })).rejects.toThrow("changed on retry")
  await expect(prompt(host, { message: "Keep the existing name.", requestId: "reply-one", delivery: "steer" })).rejects.toThrow("changed on retry")
  expect(delivered).toHaveLength(1)
  expect(revision()).toBe(1)
})

test("a prompt expecting an input revision is admitted only while that revision stands", async () => {
  const { host, delivered, revision } = await world()
  await prompt(host, { message: "Default.", expectedInputRevision: 0 })
  expect(revision()).toBe(1)
  await expect(prompt(host, { message: "Stale default.", expectedInputRevision: 0 })).rejects.toThrow("input revision changed; expected 0, current 1")
  expect(delivered).toEqual([{ id: ID, message: "Default." }])
  expect(revision()).toBe(1)
})

test("an exact retry answers from the first prompt before the revision is checked again", async () => {
  const { host, delivered } = await world()
  const input = { message: "Default.", requestId: "reply-two", expectedInputRevision: 0 }
  await prompt(host, input)
  await prompt(host, input)
  expect(delivered).toHaveLength(1)
})

test("a request id outlives the daemon that admitted it", async () => {
  const { host, directory, delivered, dispose } = await world()
  await prompt(host, { message: "Keep the existing name.", requestId: "reply-one" })
  await dispose()
  const next = await daemonOver(directory, delivered)
  await next.host.userVerbs().prompt({ id: ID, message: "Keep the existing name.", delivery: "queue", recall: null, requestId: "reply-one" })
  expect(delivered).toHaveLength(1)
})

test("a prompt the program refused frees its request id, and its revision stays advanced", async () => {
  const { host, delivered, refuse, revision } = await world()
  refuse.next = "The conversation is compacting; wait for it to finish before sending a message."
  await expect(prompt(host, { message: "Keep the existing name.", requestId: "reply-one", expectedInputRevision: 0 })).rejects.toThrow("compacting")
  expect(revision()).toBe(1)
  await expect(prompt(host, { message: "Keep the existing name.", requestId: "reply-one", expectedInputRevision: 0 })).rejects.toThrow("input revision changed")
  await prompt(host, { message: "Keep the existing name.", requestId: "reply-one" })
  expect(delivered).toEqual([{ id: ID, message: "Keep the existing name." }])
})

test("a malformed request id or expected revision is refused before anything is admitted", async () => {
  const { host, delivered, revision } = await world()
  await expect(prompt(host, { message: "Hi.", requestId: "no spaces" })).rejects.toThrow("requestId")
  await expect(prompt(host, { message: "Hi.", expectedInputRevision: -1 })).rejects.toThrow("expectedInputRevision")
  expect(delivered).toEqual([])
  expect(revision()).toBe(0)
})

test("the person's prompt to a conversation the daemon released wakes it for his words, then reaches it", async () => {
  const { host, delivered, revived } = await world("released")
  await prompt(host, { message: "Back to the registry." })
  expect(revived).toEqual([{ id: ID, then: "words" }])
  expect(delivered).toEqual([{ id: ID, message: "Back to the registry." }])
})

test("a station's prompt to a conversation the daemon released wakes it to continue, then queues the station's words", async () => {
  const { host, delivered, revived } = await world("released")
  await host.verbsFor("workers").prompt({ id: ID, message: "CI went red.", delivery: "queue", recall: null }, STATION_CLOSURE)
  expect(revived).toEqual([{ id: ID, then: "continue" }])
  expect(delivered).toEqual([{ id: ID, message: "CI went red." }])
})

test("the person's prompt to a conversation he rested wakes it for his words and reaches it, as one send", async () => {
  const { host, delivered, revived } = await world("rested")
  await prompt(host, { message: "Anyone there?" })
  expect(revived).toEqual([{ id: ID, then: "words" }])
  expect(delivered).toEqual([{ id: ID, message: "Anyone there?" }])
})

test("Stop while the person's words wait on the revive they asked for takes them back, files and all, and they are never delivered", async () => {
  const { host, delivered, revived, held } = await world("rested")
  const reviving = Promise.withResolvers<void>()
  held.revive = reviving.promise
  const picture = { type: "file" as const, machine: "local", id: "early", name: "early.png", mimeType: "image/png", sizeBytes: 4 }
  const sent = host.userVerbs().prompt({ id: ID, message: "Too early.", recall: "Too early.", delivery: "queue", attachments: [picture] })
  while (revived.length === 0) await new Promise<void>(resolve => { setImmediate(resolve) })
  expect(await host.userVerbs().recall({ id: ID })).toEqual({ stopping: false, withdrawn: [{ message: "Too early.", recall: "Too early.", attachments: [picture] }] })
  reviving.resolve()
  expect(await sent).toEqual({ turn: "recalled" })
  expect(delivered).toEqual([])
})

test("a station's prompt to a conversation the person rested does not wake it: his rest stands against a station", async () => {
  const { host, revived } = await world("rested")
  await host.verbsFor("workers").prompt({ id: ID, message: "CI went red.", delivery: "queue", recall: null }, STATION_CLOSURE).catch(() => undefined)
  expect(revived).toEqual([])
})

test("a revive that does not say what follows it is refused before anything wakes", async () => {
  const { host, revived } = await world("released")
  await expect(host.userVerbs().revive(ID, {} as never)).rejects.toThrow('then is "continue"')
  await expect(host.verbsFor("workers").revive(ID, undefined as never)).rejects.toThrow('then is "continue"')
  expect(revived).toEqual([])
})

test("compacting a conversation a person rested wakes it without speaking, compacts it, then carries on any interrupted turn", async () => {
  const { host, steps } = await world("rested")
  await host.userVerbs().configure({ id: ID, setting: "compact", value: null })
  expect(steps).toEqual(["revive then words", "configure compact", "continue the interrupted turn"])
})

test("a station compacting a conversation the daemon released wakes and compacts it the same way", async () => {
  const { host, steps } = await world("released")
  await host.verbsFor("workers").configure({ id: ID, setting: "compact", value: null })
  expect(steps).toEqual(["revive then words", "configure compact", "continue the interrupted turn"])
})

test("a compaction the program refuses after the wake still carries on the interrupted turn, and the refusal is the caller's", async () => {
  const { host, refuse, steps } = await world("rested")
  refuse.next = "Nothing to compact (session too small)"
  await expect(host.userVerbs().configure({ id: ID, setting: "compact", value: null })).rejects.toThrow("Nothing to compact")
  expect(steps).toEqual(["revive then words", "continue the interrupted turn"])
})

test("compacting an awake conversation neither wakes it nor speaks", async () => {
  const { host, steps } = await world("awake")
  await host.userVerbs().configure({ id: ID, setting: "compact", value: null })
  expect(steps).toEqual(["configure compact"])
})

test("who speaks a prompt: the person's composer, and the person's own action relaying what they typed, are the person; a station's closure or an agent's action relaying a recall, and a station's own words, are the station's", async () => {
  const { host } = await world()
  const station: PromptVoice = { kind: "spoken", by: { kind: "station", stationId: "workers" } }
  const byPerson: StationMailRun = { kind: "action", action: "replyToWorker", caller: { kind: "user" }, tags: [] }
  const byAgent: StationMailRun = { kind: "action", action: "replyToWorker", caller: { kind: "agent", sessionId: "sess-lead", callsign: "called-lead", stationId: "workers", refs: [] }, tags: [] }
  await host.userVerbs().prompt({ id: ID, message: "Ship it.", recall: "Ship it.", delivery: "queue" })
  await host.verbsFor("workers").prompt({ id: ID, message: "Ship it.", recall: "Ship it.", delivery: "queue" }, byPerson)
  await host.verbsFor("workers").prompt({ id: ID, message: "(via Lead Worker) Ship it.", recall: "(via Lead Worker) Ship it.", delivery: "queue" }, STATION_CLOSURE)
  await host.verbsFor("workers").prompt({ id: ID, message: "Ship it now.", recall: "Ship it now.", delivery: "queue" }, byAgent)
  await host.verbsFor("workers").prompt({ id: ID, message: "Push it.", recall: null, delivery: "queue" }, byPerson)
  expect(voices).toEqual([{ kind: "person" }, { kind: "person" }, station, station, station])
})

test("the person's words to a session with open questions of its own carry one line naming each by id and first question, and how to close it; a session with none gets its words untouched", async () => {
  const { host, writer, delivered } = await world()
  await prompt(host, { message: "Go ahead." })
  const asked = (id: string, question: string, raisedBy: SessionAsk["raisedBy"], answer: SessionAsk["answer"] = null): SessionAsk => ({
    id, askedAt: "2026-10-30T16:00:00.000Z", raisedBy, context: "c", wait: { waits: true }, answer,
    questions: [{ question, options: [], answer: { kind: "words" } }, { question: "And then?", options: [], answer: { kind: "words" } }],
  })
  const closed: SessionAsk["answer"] = { at: "2026-10-30T16:01:00.000Z", by: { kind: "asker" }, values: ["x", "y"], delivery: { kind: "delivered", at: "2026-10-30T16:01:00.000Z" } }
  await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => ({ ...session, asks: [
    asked("ask:gcs", "May I start\nfake GCS?", { kind: "agent" }),
    asked("ask:done", "Already settled?", { kind: "agent" }, closed),
    asked("ask:station", "Stage it?", { kind: "station", stationId: "workers" }),
    asked("ask:restack", "Restack lane A?", { kind: "agent" }),
  ] })) })) }))
  await prompt(host, { message: "Yes, start it." })
  expect(delivered.map((each) => each.message)).toEqual([
    "Go ahead.",
    "Yes, start it.\n\n[tend] Your open questions: ask:gcs \"May I start fake GCS?\"; ask:restack \"Restack lane A?\". If this answers it, close it with sessions.withdrawAsk({ ask, why, answeredElsewhere }).",
  ])
})
