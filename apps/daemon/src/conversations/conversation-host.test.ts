import { plentyOfMemory } from "../test-support/memory"
import { ALLOW_EVERYTHING } from "./agent-fence"
import { createMemoryAdmission, GIB, WAITING_RECHECK_MS } from "../machines/memory-admission"
import { createStartMemory, type StartMemory } from "../machines/start-memory"
import type { SessionMemory } from "../machines/session-memory"
import { testIds } from "../test-support/ids"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { createMailDelivery, MAIL_READY, MailPutToRest } from "../sessions/mail-delivery"
import { createSessionHost } from "../sessions/session-host"
import { makeTendHandle } from "../sessions/tend-handle"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { chmod, realpath } from "node:fs/promises"
import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { Readable } from "node:stream"
import { type StateWriter } from "../state/state-writer"
import { syncOwnerDirectory } from "../state/owner-file"
import {
  isConfiguredAgentSession,
  mapConversationRun,
  projectSnapshot,
  type ConversationRunRecord,
  type ConversationSummary,
  type StateDocument,
} from "../state/state-document"
import { mailDeliveryText } from "../../../../packages/protocol/src/conversation-pages"
import {
  type AgentProgram,
  type ConversationAskRequest,
  type ConversationEvent,
  type ConversationItem,
  type ConversationTransport,
  type TranscriptRootsInput,
} from "../../../../packages/tend/src/index"
import { claudeCode, claudeProjectSlug, claudeSessionFileOf, codex, opencode, pi, piSessionFileOf, piTransport } from "../../../../packages/tend/src/agents"
import { fakeAgent, fakeAgentTransport, fakeSessionFileOf } from "../../../../packages/tend/src/testing"
import type { Report } from "../runtime/report"
import {
  PERSON,
  spokenByStation,
  TRANSCRIPT_MAX_ROWS,
  TranscriptReadCancelled,
  answerOf,
  createConversationHost,
  reportConversationDiagnostic,
  type AgentProgramSpawn,
  type PromptVoice,
  type ConversationHost,
  type ConversationPolicy,
  type ConversationStreamLine,
  type TranscriptFileOps,
  type TranscriptFileStat,
} from "./conversation-host"
import { summarizeConversation, textOfItem, type ConversationRow, type ConversationState } from "./conversation-state"
import { captureTranscriptAccess, intendedTranscriptRoots } from "./transcript-access"
import { ReplayRefusal } from "./fanout"
import { decodeProgramFace } from "../../../../packages/protocol/src/decode"
import { decodeConversationItem } from "../../../../packages/protocol/src/conversation-wire"
import { prepareLaunchFiles } from "./launch-files"
import { reviveRestedByDaemon, standsIn } from "../bootstrap/boot-revive"
import type { ChildSpawn } from "./child"
import { manualTimers } from "./test-support/manual-timers"
import { realTimers } from "../runtime/timers"
import { until } from "./test-support/waits"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import {
  TEST_IDS,
  nextKey,
  temporary,
  FAKE_PI,
  FAKE_PI_BIN,
  fakeProgram,
  piProgram,
  longCompactProgram,
  controlledPiChild,
  PRESENT,
  controlledProgram,
  immediateAckProgram,
  backgroundProgram,
  askFrame,
  TEST_ENVIRONMENT,
  fixtureDirectory,
  worlds,
  world,
  HOST_BOOT,
  rebootedWorld,
  recordOf,
  runOf,
  carriedText,
  settledTurn,
  spawnSettled,
  notesOf,
  handedOf,
  said,
  HELD_LEAD,
  heldBlock,
  userTexts,
  assertFallbackContinuation,
  rows,
  spawnCapturing,
  cleanUpConversationWorlds,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

test("widget refusal diagnostics are fixed, bounded and throttled per conversation", () => {
  const entry: { diagnosticReportedAt?: number } = {}
  const lines: string[] = []
  const reporter = (message: string) => { lines.push(message) }
  reportConversationDiagnostic(entry, "A program widget was ignored because a line exceeded 64 KiB.", reporter, 1_000)
  reportConversationDiagnostic(entry, "A program widget was ignored because its key exceeded 128 UTF-8 bytes.", reporter, 1_001)
  reportConversationDiagnostic(entry, "A program widget was ignored because widget state exceeded 1 MiB.", reporter, 61_000)
  expect(lines).toEqual([
    "[tend] A program widget was ignored because a line exceeded 64 KiB.",
    "[tend] A program widget was ignored because widget state exceeded 1 MiB.",
  ])
  expect(lines.every(line => line.length <= 160)).toBe(true)
  expect(lines.join(" ")).not.toContain("widget-secret")
})


describe("answerOf resolves the program's own options", () => {
  const ask = (fields: Partial<ConversationAskRequest>): ConversationAskRequest =>
    ({ requestId: "q", kind: "select", ...fields })

  test("a choice names exactly one option's value; a duplicate label over distinct values is no ambiguity", () => {
    const duplicateLabels = ask({ options: [{ value: "a", label: "Same" }, { value: "b", label: "Same" }] })
    expect(answerOf(duplicateLabels, { kind: "choice", value: "b" })).toEqual({ kind: "choice", value: "b" })
    expect(() => answerOf(duplicateLabels, { kind: "choice", value: "Same" })).toThrow(/takes one of its options/)
  })

  test("an option value two options share is ambiguous and refused", () => {
    const shared = ask({ options: [{ value: "x", label: "One" }, { value: "x", label: "Two" }] })
    expect(() => answerOf(shared, { kind: "choice", value: "x" })).toThrow(/has 2 options with the value "x"/)
  })

  test("a choice that names no option refuses, never resolving by label or position", () => {
    const permission = ask({ kind: "permission", options: [{ value: "refuse", label: "Refuse" }, { value: "permit", label: "Permit" }] })
    expect(() => answerOf(permission, { kind: "choice", value: "yes" })).toThrow(/takes one of its options/)
    expect(() => answerOf(permission, { kind: "choice", value: "Refuse" })).toThrow(/takes one of its options/)
  })

  test("a freeform select still refuses a choice that names no option; its words are text", () => {
    const freeform = ask({ allowFreeform: true, options: [{ value: "a", label: "Apples" }] })
    expect(() => answerOf(freeform, { kind: "choice", value: "my own" })).toThrow(/takes one of its options/)
    expect(answerOf(freeform, { kind: "text", text: "my own" })).toEqual({ kind: "text", text: "my own" })
  })

  test("text is taken only where the ask takes words; a bare yes is a verdict only where the program lists it", () => {
    expect(answerOf(ask({ kind: "text" }), { kind: "text", text: "words" })).toEqual({ kind: "text", text: "words" })
    expect(answerOf(ask({ kind: "secret" }), { kind: "text", text: "hunter2" })).toEqual({ kind: "text", text: "hunter2" })
    expect(() => answerOf(ask({ kind: "permission", options: [{ value: "refuse", label: "Refuse" }] }), { kind: "text", text: "words" })).toThrow(/takes one of its options/)
    const listed = ask({ kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] })
    expect(answerOf(listed, { kind: "choice", value: "yes" })).toEqual({ kind: "choice", value: "yes" })
    expect(answerOf(ask({ kind: "select", options: [] }), { kind: "cancelled" })).toEqual({ kind: "cancelled" })
  })

  test("a select that takes several takes choices alone, each an exact option once", () => {
    const multiple = ask({ kind: "select", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] })
    expect(answerOf(multiple, { kind: "choices", values: ["b", "a"] })).toEqual({ kind: "choices", values: ["b", "a"] })
    expect(() => answerOf(multiple, { kind: "choice", value: "a" })).toThrow(/takes one or more of its options/)
    expect(() => answerOf(multiple, { kind: "choices", values: ["a", "zzz"] })).toThrow(/takes one of its options/)
    expect(() => answerOf(multiple, { kind: "choices", values: ["a", "a"] })).toThrow(/names the option "a" twice/)
    expect(() => answerOf(multiple, { kind: "choices", values: [] })).toThrow(/takes one or more of its options/)
    const freeformMultiple = ask({ kind: "select", multiple: true, allowFreeform: true, options: [{ value: "a", label: "A" }] })
    expect(answerOf(freeformMultiple, { kind: "text", text: "my own" })).toEqual({ kind: "text", text: "my own" })
    expect(() => answerOf(ask({ kind: "select", options: [{ value: "a", label: "A" }] }), { kind: "choices", values: ["a"] })).toThrow(/takes one of its options/)
  })

  test("a questions ask takes one leaf per question, reordered into the program's own order", () => {
    const group: ConversationAskRequest = { requestId: "g", kind: "questions", questions: [
      { id: "scope", kind: "select", options: [{ value: "dashboard", label: "Scope" }, { value: "shared", label: "Scope" }] },
      { id: "lanes", kind: "select", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { id: "why", kind: "text" },
      { id: "code", kind: "secret" },
    ] }
    expect(answerOf(group, { kind: "answers", answers: [
      { questionId: "code", answer: { kind: "text", text: "s3cret" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
      { questionId: "lanes", answer: { kind: "choices", values: ["b", "a"] } },
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
    ] })).toEqual({ kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "lanes", answer: { kind: "choices", values: ["b", "a"] } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
      { questionId: "code", answer: { kind: "text", text: "s3cret" } },
    ] })
    expect(() => answerOf(group, { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "Scope" } },
      { questionId: "lanes", answer: { kind: "choices", values: ["a"] } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
      { questionId: "code", answer: { kind: "text", text: "s3cret" } },
    ] })).toThrow(/question "scope" takes one of its options/)
    const complete = [
      { questionId: "scope", answer: { kind: "choice" as const, value: "shared" } },
      { questionId: "lanes", answer: { kind: "choices" as const, values: ["a"] } },
      { questionId: "why", answer: { kind: "text" as const, text: "because" } },
      { questionId: "code", answer: { kind: "text" as const, text: "s3cret" } },
    ]
    expect(() => answerOf(group, { kind: "answers", answers: complete.slice(0, 3) })).toThrow(/asks 4 questions; answer each one/)
    expect(() => answerOf(group, { kind: "answers", answers: [...complete, { questionId: "extra", answer: { kind: "text", text: "x" } }] })).toThrow(/asks no question "extra"/)
    expect(() => answerOf(group, { kind: "answers", answers: [...complete, complete[0]!] })).toThrow(/answers the question "scope" more than once/)
    expect(() => answerOf(group, { kind: "answers", answers: complete.map((entry) => entry.questionId === "lanes" ? { questionId: "lanes", answer: { kind: "choices", values: ["a", "zzz"] } } : entry) })).toThrow(/question "lanes" takes one of its options/)
    expect(() => answerOf(group, { kind: "answers", answers: complete.map((entry) => entry.questionId === "scope" ? { questionId: "scope", answer: { kind: "choices", values: ["shared"] } } : entry) })).toThrow(/question "scope" takes one of its options/)
    expect(() => answerOf(group, { kind: "answers", answers: complete.map((entry) => entry.questionId === "why" ? { questionId: "why", answer: { kind: "choice", value: "because" } } : entry) })).toThrow(/question "why" takes one of its options/)
    expect(answerOf(group, { kind: "cancelled" })).toEqual({ kind: "cancelled" })
    expect(() => answerOf(group, { kind: "choice", value: "shared" })).toThrow(/asks its questions; answer each one/)
    expect(() => answerOf(group, { kind: "text", text: "words" })).toThrow(/asks its questions; answer each one/)
    expect(() => answerOf(ask({ kind: "select", options: [{ value: "a", label: "A" }] }), { kind: "answers", answers: [] })).toThrow(/asks one question; answer it alone/)
  })
})

test("the summary says how the last turn ended: by itself, stopped while it ran and by whom, or with the program's exit and its code", async () => {
  const { host, writer } = await world()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Turn ends", program: fakeProgram }, "hello")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "ended" })
  await host.prompt(id, { delivery: "queue", message: "sleep", recall: null }, PERSON)
  await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the running turn")
  expect(runOf(writer, id).summary.turnEnd).toBeUndefined()
  await host.abort(id, "person")
  await until(() => runOf(writer, id).summary.turnEnd?.kind === "interrupted" ? true : undefined, "the turn the person stopped")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
  await host.prompt(id, { delivery: "queue", message: "sleep", recall: null }, PERSON)
  await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the second running turn")
  await host.abort(id, "tend")
  await until(() => runOf(writer, id).summary.turnEnd?.kind === "interrupted" ? true : undefined, "the turn Tend stopped")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "tend" })
  await host.prompt(id, { delivery: "queue", message: "die now", recall: null }, PERSON)
  await until(() => runOf(writer, id).summary.status === "exited" ? true : undefined, "the program's exit")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "exited", code: 3 })
})

test("a rest that cuts a running turn ends it as stopped by whoever asked: the person from the chat, Tend for the station that owns it", async () => {
  const { host, writer, runtime, directory } = await world()
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
  sessions.wireConversations(host)
  const restWhileRunning = async (rest: (id: string) => Promise<void>) => {
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Cut short", program: fakeProgram }, "hello")
    await host.prompt(id, { delivery: "queue", message: "sleep", recall: null }, PERSON)
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the running turn")
    await rest(id)
    await until(() => runOf(writer, id).summary.status === "exited" ? true : undefined, "the rest")
    return runOf(writer, id).summary.turnEnd
  }
  expect(await restWhileRunning((id) => sessions.userVerbs().rest(id))).toEqual({ kind: "interrupted", by: "person" })
  expect(await restWhileRunning((id) => sessions.verbsFor("workers").rest(id))).toEqual({ kind: "interrupted", by: "tend" })
})

test("a stop asked while no turn runs is not carried into the next turn: that turn still ends by itself", async () => {
  const { host, writer } = await world()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Idle stop", program: fakeProgram }, "hello")
  await host.abort(id, "person")
  await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "after", recall: null }, PERSON), "You said: after")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "ended" })
  await host.rest(id, "person")
})

test("a program that exits after its turn ended by itself keeps that end", async () => {
  const { host, writer } = await world()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Rests", program: fakeProgram }, "hello")
  await host.rest(id, "person")
  await until(() => runOf(writer, id).summary.status === "exited" ? true : undefined, "the rest")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "ended" })
})

test("Continue uses the shared fallback for Pi", async () => {
  const { host, writer } = await world()
  await assertFallbackContinuation(host, writer, pi({ executable: FAKE_PI_BIN }))
})

test("a refused fallback continuation remains available without changing the draft", async () => {
  const transport = piTransport()
  const refusing: AgentProgramSpawn = { ...fakeProgram, transport: { ...transport, encode: (request, encodeCtx) => {
    if (request.kind === "prompt" && request.message === "Continue the interrupted work.") throw new Error("Continuation temporarily refused")
    return transport.encode(request, encodeCtx)
  } } }
  const { host } = await world()
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Retry Continue", program: refusing, prompt: { message: "sleep", voice: PERSON } })
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
  await host.draft(id, "Retain this draft")
  await host.abort(id, "person")
  await until(() => host.transcript(id)?.program.settings.some(setting => setting.id === "continue") ? true : undefined, "Continue")
  await expect(host.configure(id, { setting: "continue", value: null })).rejects.toThrow("Continuation temporarily refused")
  expect(host.transcript(id)?.draft).toBe("Retain this draft")
  expect(host.transcript(id)?.program.settings.some(setting => setting.id === "continue")).toBe(true)
})

test("a late stop acknowledgement cannot offer Continue for a newer turn", async () => {
  const child = controlledPiChild("abort")
  const { host } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Late stop", program: fakeProgram })
  const offered = () => host.transcript(id)?.program.settings.some(setting => setting.id === "continue")
  child.speak({ type: "agent_start" })
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the first turn")
  const stopped = host.abort(id, "person")
  await until(() => child.written.some(frame => frame.type === "abort") ? true : undefined, "the held stop")
  child.speak({ type: "agent_settled" })
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the stopped turn")
  expect(offered()).toBe(false)
  await host.prompt(id, { delivery: "queue", message: "new work", recall: "new work" }, PERSON)
  child.speak({ type: "agent_start" })
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the newer turn")
  child.speak({ type: "agent_settled" })
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the newer completion")
  child.release()
  await stopped
  expect(offered()).toBe(false)
})

test("a fresh conversation's first prompt waits until its Tend tools are listed", async () => {
  const listed = Promise.withResolvers<void>()
  const asked: string[] = []
  const { host } = await world({ toolsListed: ({ sessionId }) => { asked.push(sessionId); return listed.promise } })
  const spawned = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fresh", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
  const id = await until(() => asked[0], "the wait for its tools")
  expect(said(host, id)).not.toContain("hello")
  listed.resolve()
  expect(await spawned).toEqual({ id })
  await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the first prompt")
})

test("every child of a conversation holds its first prompt until that child lists its Tend tools, whichever path sends it", async () => {
  const waits: { readonly sessionId: string; readonly listed: ReturnType<typeof Promise.withResolvers<void>> }[] = []
  const { host } = await world({ toolsListed: ({ sessionId }) => { const listed = Promise.withResolvers<void>(); waits.push({ sessionId, listed }); return listed.promise } })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Later", program: fakeProgram })
  expect(waits.map((wait) => wait.sessionId)).toEqual([id])
  const first = host.prompt(id, { delivery: "queue", message: "hello", recall: null }, PERSON)
  await Bun.sleep(50)
  expect(said(host, id)).not.toContain("You said: hello")
  waits[0]!.listed.resolve()
  await first
  await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the first prompt")
  await host.rest(id, "person")
  const revived = host.revive(id, { by: "person", then: "continue", program: fakeProgram })
  await until(() => waits[1], "the revived child's wait for its tools")
  const again = host.prompt(id, { delivery: "queue", message: "again", recall: null }, PERSON)
  await Bun.sleep(50)
  expect(said(host, id)).not.toContain("You said: again")
  waits[1]!.listed.resolve()
  await Promise.all([revived, again])
  await until(() => said(host, id).includes("You said: again") ? true : undefined, "the revived child's prompt")
  expect(waits.map((wait) => wait.sessionId)).toEqual([id, id])
})

test("every prompt that starts a turn on a settled conversation tells the host a turn began", async () => {
  const { host, turns } = await world()
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Turns", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
  await until(() => said(host, id).includes("You said: hello") && host.transcript(id)?.status === "idle" ? true : undefined, "the first turn")
  await host.prompt(id, { delivery: "queue", message: "again", recall: "again" }, PERSON)
  await until(() => said(host, id).includes("You said: again") && host.transcript(id)?.status === "idle" ? true : undefined, "the second turn")
  expect(turns).toEqual([id, id])
})

test("a person's steer into a running turn tells the host a turn began; a queued message, mail and a station's steer do not", async () => {
  const { host, turns } = await world()
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Steered", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
  const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
  expect(turns).toEqual([id])
  await host.prompt(id, { recall: null, message: "queued words", delivery: "queue" }, PERSON)
  await host.deliverMail(id, "from an agent", "steer", "now")
  await host.prompt(id, { recall: null, message: "station words", delivery: "steer" }, spokenByStation("workers"))
  expect(turns).toEqual([id])
  await host.prompt(id, { recall: null, message: "person words", delivery: "steer" }, PERSON)
  expect(turns).toEqual([id, id])
  await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
})

test("a turn the program starts on its own tells the host a turn began too", async () => {
  const child = controlledPiChild()
  const { host, turns } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Own turn", program: fakeProgram })
  child.speak({ type: "agent_start" })
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the program's own turn")
  expect(turns).toEqual([id])
})

test("a conversation's program launches in its session's memory share, which ends when the program rests", async () => {
  const child = controlledPiChild()
  const launched: string[][] = []
  const shares: string[] = []
  const { host } = await world({
    spawnProcess: (input) => { launched.push([input.executable, ...input.args]); return child.process as never },
    memory: {
      wait: plentyOfMemory.wait,
      launch: async (sessionId, program) => ({
        executable: "/usr/bin/systemd-run",
        args: ["--user", "--scope", `--unit=tend-${sessionId}.scope`, "--", program.executable, ...program.args],
        env: program.env,
        running: () => { shares.push(`running ${sessionId}`) },
        ended: () => { shares.push(`ended ${sessionId}`) },
      }),
    },
  })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "In its share", program: fakeProgram })
  expect(launched).toHaveLength(1)
  expect(launched[0]!.slice(0, 5)).toEqual(["/usr/bin/systemd-run", "--user", "--scope", `--unit=tend-${id}.scope`, "--"])
  await host.rest(id, "person")
  expect(shares).toEqual([`running ${id}`, `ended ${id}`])
})

test("a conversation spawned with no prompt starts no turn, and rests with none: its program is sent no prompt and the host hears of no turn", async () => {
  const child = controlledPiChild()
  const { host, turns } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Wordless", program: fakeProgram })
  expect(host.transcript(id)?.status).toBe("idle")
  await host.rest(id, "person")
  expect(child.written.filter(frame => frame.type === "prompt")).toEqual([])
  expect(turns).toEqual([])
})

test("a conversation spawned resting is recorded resting and never launches its program, until it is revived", async () => {
  const child = controlledPiChild()
  let launched = 0
  const { host, writer, turns } = await world({ spawnProcess: () => { launched += 1; return child.process as never } })
  const { id } = await host.spawnRestingInto("workers", { keepAlive: false, displayName: "Resting", program: fakeProgram, skills: { brief: "---\nname: brief\ndescription: the brief\n---\nthe brief" } })

  expect(launched).toBe(0)
  expect(recordOf(writer, id)).toMatchObject({ alive: false, displayName: "Resting", run: { kind: "conversation", program: fakeProgram.id, summary: { status: "exited", epoch: 1 } } })
  expect(host.transcript(id)).toBeUndefined()

  await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
  expect(launched).toBe(1)
  expect(host.transcript(id)?.status).toBe("idle")
  expect(child.written.filter(frame => frame.type === "prompt")).toEqual([])
  expect(turns).toEqual([])
  await host.rest(id, "person")
})

test("a new prompt consumes Continue as soon as it is accepted, before start events arrive", async () => {
  const child = controlledPiChild()
  const { host } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "New words", program: fakeProgram })
  child.speak({ type: "agent_start" })
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
  await host.abort(id, "person")
  child.speak({ type: "agent_settled" })
  await until(() => host.transcript(id)?.program.settings.some(setting => setting.id === "continue") ? true : undefined, "Continue")
  await host.prompt(id, { delivery: "queue", message: "different work", recall: "different work" }, PERSON)
  expect(host.transcript(id)?.program.settings.some(setting => setting.id === "continue")).toBe(false)
  await expect(host.configure(id, { setting: "continue", value: null })).rejects.toThrow(/no manually interrupted turn/)
})


describe("the second program through the same host", () => {
  const program = fakeAgent({ executable: process.execPath })

  test("Continue works for an authored program without native continuation", async () => {
    const { host, writer } = await world()
    await assertFallbackContinuation(host, writer, program)
  })

  test("spawns, prompts, asks, is answered, is configured, and its exit carries its last words", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fake agent", program, prompt: { message: "hello fake", voice: PERSON } })
    await until(() => said(host, id).includes("You said: hello fake") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the fake settle")
    expect(runOf(writer, id).stateDir).toBe(join(directory, "conversations", id))
    expect(await Bun.file(join(directory, "conversations", id, "fake-agent.jsonl")).exists()).toBe(true)
    expect(runOf(writer, id).summary.model).toBe("Fake 1")
    expect(Object.hasOwn(runOf(writer, id).summary, "contextPercent")).toBe(false)

    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    expect(ask).toMatchObject({ kind: "permission", title: "May I?", lean: "permit", detail: { text: "ask me now" } })
    expect(ask.options?.map(option => option.value)).toEqual(["refuse", "permit", "permit-always"])
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting glance")
    expect(runOf(writer, id).summary).toMatchObject({ status: "waiting", question: "May I?", ask: { requestId: ask.requestId, kind: "permission" } })
    const printed = runOf(writer, id).summary.ask!.options!
    expect(printed[0]!.label).toBe("Refuse")
    expect(printed[2]!.label.length).toBe(140)
    expect(printed[2]!.label.endsWith("…")).toBe(true)
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(/takes one of its options/)
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: printed[2]!.label })).rejects.toThrow(/takes one of its options/)
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)
    expect(printed[2]!.value).toBe(ask.options![2]!.value)
    await host.respond(id, ask.requestId, { kind: "choice", value: printed[2]!.value })
    await until(() => said(host, id).includes("You chose: permit-always about ask me now") ? true : undefined, "the answered turn")

    await host.configure(id, { setting: "model", value: "fake-2" })
    expect(runOf(writer, id).configured).toEqual({ model: { modelId: "fake-2" } })
    await until(() => runOf(writer, id).summary.model === "Fake 2" ? true : undefined, "the model on the glance")
    await expect(host.configure(id, { setting: "model", value: "fake-9" })).rejects.toThrow(/no model "fake-9"/)
    await expect(host.configure(id, { setting: "effort", value: "low" })).rejects.toThrow(/has no effort setting/)
    expect(runOf(writer, id).configured).toEqual({ model: { modelId: "fake-2" } })
    await host.configure(id, { setting: "permissionMode", value: "careful" })
    expect(runOf(writer, id).configured).toEqual({ model: { modelId: "fake-2" }, settings: { permissionMode: "careful" } })
    await expect(host.configure(id, { setting: "permissionMode", value: "trusting" })).rejects.toThrow(/no permission mode "trusting"/)
    expect(runOf(writer, id).configured?.settings).toEqual({ permissionMode: "careful" })
    expect(await host.agentInfo(id)).toMatchObject({ models: { models: [{ id: "fake-1", name: "Fake 1" }, { id: "fake-2", name: "Fake 2" }] }, commands: { commands: [{ name: "compact" }] } })

    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me again" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the second ask")
    await host.deliverMail(id, "mail for later", "queue", "now")
    await until(() => host.transcript(id)?.queue.length ? true : undefined, "the queue on the snapshot")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "mail for later" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "cancelled" })
    await until(() => said(host, id).includes("You said: mail for later") ? true : undefined, "the queued mail")

    await host.rest(id, "person")
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), program.transport))).toContain("You said: hello fake")
    await host.revive(id, { by: "person", then: "continue", program })
    expect(said(host, id)).toContain("You said: hello fake")
    expect(runOf(writer, id).summary.epoch).toBe(2)
    const wornMode = await until(
      () => host.transcript(id)?.program.settings.find(setting => setting.id === "permissionMode"),
      "the revived description",
    )
    expect(wornMode).toMatchObject({ value: "careful" })
    expect(host.transcript(id)?.program.settings.find(setting => setting.id === "model")).toMatchObject({ value: "fake-2" })

    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "quit" }, PERSON)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the exit")
    const last = [...lines].reverse().find((line) => line.type === "snapshot")
    expect(last?.type === "snapshot" ? last.state.exit : undefined).toEqual({ code: 3, reason: expect.stringContaining("fake agent quit") })
  })

  test("a steer asked of a program that cannot steer is held until its turn ends", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unsteerable", program })
    expect(host.canSteer(id)).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    await host.deliverMail(id, "steer that falls back", "steer", "now")
    await until(() => host.transcript(id)?.queue.length ? true : undefined, "the queue on the snapshot")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "steer that falls back" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "cancelled" })
    await until(() => said(host, id).includes("You said: steer that falls back") ? true : undefined, "the queued mail")
  })

  test("a program that takes nothing mid-turn has Tend hold prompts and mail, in order, and the turn's end delivers them all as one framed turn", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Held", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    expect(host.canSteer(id)).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    await host.prompt(id, { delivery: "queue", recall: null, message: "first held" }, PERSON)
    await host.deliverMail(id, "second held", "steer", "now")
    await host.prompt(id, { delivery: "steer", recall: null, message: "third held" }, PERSON)
    expect(host.transcript(id)?.queue).toEqual([
      { delivery: "queue", message: "first held" },
      { delivery: "queue", message: "second held" },
      { delivery: "queue", message: "third held" },
    ])
    expect(said(host, id)).not.toContain("first held")
    await host.configure(id, { setting: "model", value: "fake-2" })
    await host.respond(id, ask.requestId, { kind: "cancelled" })

    await until(() => said(host, id).includes("third held") && host.transcript(id)?.status === "idle" ? true : undefined, "the held turn")
    const users = host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => textOfItem(row.item))
    expect(users.filter(text => text.includes("held"))).toEqual([[HELD_LEAD, heldBlock("from the user", "first held"), heldBlock("mail", "second held"), heldBlock("from the user", "third held")].join("\n\n")])
    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("everything held goes as one turn in arrival order, each item under its author, and the row reads back as letters", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Batch", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    const mail = mailDeliveryText([{ header: { from: { kind: "user" }, via: null, tags: [], revision: 4 }, body: "mail words" }])
    await host.prompt(id, { delivery: "queue", recall: null, message: "mine first" }, PERSON)
    await host.deliverMail(id, mail, "queue", "now")
    await host.prompt(id, { delivery: "queue", recall: null, message: "station words" }, spokenByStation("workers"))
    await host.prompt(id, { delivery: "queue", recall: null, message: "mine last" }, PERSON)
    await host.respond(id, ask.requestId, { kind: "cancelled" })
    await until(() => userTexts(host, id).length === 2 && host.transcript(id)?.status === "idle" ? true : undefined, "the batch turn")
    const batch = userTexts(host, id)[1]!
    expect(batch).toBe([HELD_LEAD, heldBlock("from the user", "mine first"), heldBlock("mail", mail), heldBlock("from station workers", "station words"), heldBlock("from the user", "mine last")].join("\n\n"))
    const row = host.transcript(id)!.items.filter(each => each.item.role === "user")[1]!
    expect(row.said?.letters.map(letter => letter.from.kind)).toEqual(["user", "user", "station", "user"])
    expect(row.said?.letters.map(letter => letter.content.kind === "words" ? letter.content.body : "")).toEqual(["mine first", "mail words", "station words", "mine last"])
  })

  test("steering a held message speaks it into the running turn now, whoever sent it, and settles its delivery", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Steer now", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const handed = await host.deliverMail(id, "mail to steer", "queue", "now")
    await host.prompt(id, { delivery: "queue", recall: null, message: "mine to steer" }, PERSON)
    await host.prompt(id, { delivery: "queue", recall: null, message: "stays held" }, PERSON)
    expect(host.transcript(id)?.queue.map(row => row.delivery)).toEqual(["queue", "queue", "queue"])
    await host.steer(id, "mail to steer")
    await host.steer(id, "mine to steer")
    await until(() => host.transcript(id)?.queue.some(row => row.delivery === "queue" && row.message === "stays held") ? true : undefined, "the remaining held row")
    expect(host.transcript(id)?.queue.filter(row => row.delivery === "queue").map(row => row.message)).toEqual(["stays held"])
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await handed.spoken
    await until(() => said(host, id).includes("You said: mine to steer") && said(host, id).includes("You said: stays held") && host.transcript(id)?.status === "idle" ? true : undefined, "every turn")
  })

  test("a steered mail counts as spoken only once the program reads it, and is dropped when the program exits first", async () => {
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host } = await world({
      spawnProcess: input => {
        const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        spawned.push(child)
        return child
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Exits first", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const lost = await host.deliverMail(id, "mail steered into a turn that never reads it", "steer", "now")
    let settledFirst = false
    void lost.spoken.then(() => { settledFirst = true }, () => { settledFirst = true })
    await until(() => host.transcript(id)?.queue.some(row => row.delivery === "steer") ? true : undefined, "the steer in the program's queue")
    expect(settledFirst).toBe(false)
    spawned[0]!.kill()
    await expect(lost.spoken).rejects.toThrow(/exited/)
  })

  describe("a turn that ends on reasoning alone", () => {
    const nudgeWords = "Your last turn ended with reasoning only"
    const thinking = [{ type: "thinking", thinking: "hmm" }]
    const start = async () => {
      const child = controlledPiChild("prompt")
      child.release()
      const { host } = await world({ spawnProcess: () => child.process as never })
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Reasoner", program: fakeProgram })
      const nudges = () => child.written.filter(frame => frame.type === "prompt" && String(frame.message ?? "").startsWith(nudgeWords)).length
      const reads = () => child.written.filter(frame => frame.type === "get_entries").length
      const settle = async (frames: readonly unknown[]) => {
        const before = reads()
        for (const frame of frames) child.speak(frame)
        child.speak({ type: "agent_settled" })
        await until(() => reads() > before ? true : undefined, "the settle read")
      }
      const message = (content: unknown[], stopReason = "stop") => ({ type: "message_end", message: { role: "assistant", content, stopReason } })
      const endTurn = (content: unknown[], stopReason = "stop") => settle([{ type: "agent_start" }, message(content, stopReason)])
      const barrier = () => endTurn([{ type: "text", text: "done" }])
      return { host, id, nudges, endTurn, settle, message, barrier, child }
    }

    test("is nudged once as Tend, and not again while turns stay reasoning-only", async () => {
      const { nudges, endTurn, barrier } = await start()
      await endTurn(thinking)
      await until(() => nudges() === 1 ? true : undefined, "the nudge")
      await endTurn(thinking)
      await barrier()
      expect(nudges()).toBe(1)
    })

    test("a turn with text or a tool call resets it, so the next reasoning-only turn is nudged again", async () => {
      const { nudges, endTurn } = await start()
      await endTurn(thinking)
      await until(() => nudges() === 1 ? true : undefined, "the first nudge")
      await endTurn([{ type: "text", text: "done" }])
      await endTurn(thinking)
      await until(() => nudges() === 2 ? true : undefined, "the second nudge")
    })

    test("an aborted turn is never nudged", async () => {
      const { nudges, endTurn, barrier } = await start()
      await endTurn(thinking, "aborted")
      await barrier()
      expect(nudges()).toBe(0)
    })

    test("a turn the person stopped is never nudged, even when the abort arrives as no note on the last message", async () => {
      const { host, id, nudges, settle, message, barrier, child } = await start()
      child.speak({ type: "agent_start" })
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
      const stopped = host.abort(id, "person")
      await until(() => child.written.some(frame => frame.type === "abort") ? true : undefined, "the stop")
      await settle([message(thinking)])
      await stopped
      await barrier()
      expect(nudges()).toBe(0)
    })

    test("a turn the checker stopped is never nudged", async () => {
      const { host, id, nudges, settle, message, barrier, child } = await start()
      child.speak({ type: "agent_start" })
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
      const stopped = host.abort(id, "tend")
      await until(() => child.written.some(frame => frame.type === "abort") ? true : undefined, "the stop")
      await settle([message(thinking)])
      await stopped
      await barrier()
      expect(nudges()).toBe(0)
    })

    test("a turn that ends with a message held for its end is not nudged, and the next turn's failure does not borrow its reasoning", async () => {
      const { host, id, nudges, settle, message, barrier, child } = await start()
      child.speak({ type: "agent_start" })
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
      await host.prompt(id, { delivery: "queue", recall: null, message: "held words" }, PERSON)
      await settle([message(thinking)])
      await until(() => child.written.some(frame => frame.type === "prompt" && String(frame.message ?? "").includes("held words")) ? true : undefined, "the held words")
      await settle([{ type: "agent_start" }])
      await barrier()
      expect(nudges()).toBe(0)
    })

    test("a turn that ends while an ask is open is not nudged", async () => {
      const { host, id, nudges, message, barrier, child } = await start()
      child.speak({ type: "agent_start" })
      child.speak(message(thinking))
      child.speak(askFrame("ask-open"))
      await until(() => host.transcript(id)?.pendingRequests.length === 1 ? true : undefined, "the ask")
      child.speak({ type: "agent_settled" })
      await barrier()
      expect(nudges()).toBe(0)
    })
  })

  describe("a steer the program never read when its turn settles", () => {
    const steeredInto = async (settleBy: "stop" | "plain") => {
      const child = controlledPiChild("prompt")
      child.release()
      const { host } = await world({ spawnProcess: () => child.process as never })
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unread", program: fakeProgram })
      child.speak({ type: "agent_start" })
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
      const mail = await host.deliverMail(id, "mail steered but never read", "steer", "now")
      const outcome = mail.spoken.then(() => "spoken", () => "dropped")
      const stopped = settleBy === "stop" ? host.abort(id, "person") : Promise.resolve()
      if (settleBy === "stop") await until(() => child.written.some(frame => frame.type === "abort") ? true : undefined, "the stop")
      child.speak({ type: "agent_settled" })
      await stopped
      return outcome
    }

    test("after a stop it is dropped, so the mail goes again", async () => {
      expect(await steeredInto("stop")).toBe("dropped")
    })

    test("without a stop it is dropped too, because the program echoes what it reads", async () => {
      expect(await steeredInto("plain")).toBe("dropped")
    })
  })

  test("a steer of a message that is not waiting, or to a program that cannot take one mid-turn, is refused and leaves the hold alone", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unsteerable held", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    await host.prompt(id, { delivery: "queue", recall: null, message: "first held" }, PERSON)
    await host.prompt(id, { delivery: "queue", recall: null, message: "second held" }, PERSON)
    await expect(host.steer(id, "never held")).rejects.toThrow(/no longer waiting/)
    await expect(host.steer(id, "second held")).rejects.toThrow(/cannot take a message mid-turn/)
    expect(host.transcript(id)?.queue.map(row => row.message)).toEqual(["first held", "second held"])
    await host.respond(id, ask.requestId, { kind: "cancelled" })
    await until(() => host.transcript(id)?.status === "idle" && userTexts(host, id).length === 2 ? true : undefined, "the batch")
    await expect(host.steer(id, "first held")).rejects.toThrow(/no longer waiting/)
  })

  test("prompts held for a turn that never ends wait through a rest and are sent once the conversation wakes", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Rested", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the endless turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "never heard" }, PERSON)
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "never heard" }])
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("You said: never heard") ? true : undefined, "the held prompt after waking")
    expect(host.transcript(id)?.queue).toEqual([])
    expect(userTexts(host, id).filter(text => text.includes("never heard"))).toHaveLength(1)
  })

  test("fork branches into a new session whose first prompt carries the prefix once", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Fake branching", program }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const point = await until(
      () => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt")),
      "the fork point",
    )
    await expect(host.fork(id, "999", { program })).rejects.toThrow(/not a message/)

    const forked = await host.fork(id, point.cursor!, { program })
    expect(forked.text).toBe("second attempt")
    expect(forked.id).toBeTruthy()
    const created = runOf(writer, forked.id!)
    expect(created.handoff?.prefix.rows).toBeGreaterThan(0)

    await host.prompt(forked.id!, { delivery: "queue", recall: null, message: "edited second attempt" }, PERSON)
    await until(
      () => runOf(writer, forked.id!).summary.status === "idle" && said(host, forked.id!).includes("edited second attempt") ? true : undefined,
      "the forked settle",
    )
    const handed = readFileSync(fakeSessionFileOf(created.stateDir!), "utf8").trim().split("\n")[0]!
    expect(handed).toContain("first attempt")
    expect(handed.match(/You said: first attempt/g)?.length).toBe(1)
    expect(handed).not.toContain("You said: second attempt")
    expect(runOf(writer, forked.id!).handoff?.lifecycle).toBe("sent")
    expect(said(host, forked.id!)).toContain("edited second attempt")
  })

  test("a program that refuses the probe never stands, and one that never acknowledges is refused at the probe", async () => {
    const { host, writer } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: fakeAgent({ executable: process.execPath, args: ["--old"] }) }))
      .rejects.toThrow(/does not speak the transport Tend requires \("describe" refused: This fake agent predates who\.\)/)
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })
})

describe("program availability through the host", () => {
  test("reads every peer against the record's launch, with no child and no write", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Chooser", program: fakeProgram })
    await host.rest(id, "person")
    const bin = join(directory, "provider-bin")
    mkdirSync(bin, { recursive: true })
    const present = join(bin, "peer-present")
    writeFileSync(present, "#!/bin/sh\nexit 0\n")
    await chmod(present, 0o755)
    const peers: AgentProgram[] = [
      {
        id: "fake-pi",
        label: "Fake Pi",
        effort: { kind: "none" },
        transport: fakeProgram.transport,
        command: () => ({ executable: "peer-present", args: [], env: { PATH: bin } }),
      },
      {
        id: "ghost",
        label: "Ghost",
        effort: { kind: "none" },
        transport: fakeProgram.transport,
        command: () => ({ executable: "peer-ghost", args: [], env: { PATH: bin } }),
      },
    ]
    const before = writer.current().revision
    const answer = await host.programs(id, peers)
    expect(answer.currentProgram).toBe("fake-pi")
    expect(answer.programs.map(row => row.id)).toEqual(["fake-pi", "ghost"])
    expect(answer.programs[0]).toMatchObject({ id: "fake-pi", label: "Fake Pi", available: true })
    expect(answer.programs[1]).toMatchObject({ id: "ghost", available: false })
    expect(answer.programs[1]?.reason).toBe("Ghost is not on the launch PATH.")
    expect(writer.current().revision).toBe(before)
    expect(host.transcript(id)).toBeUndefined()
  })

  test("a present peer's status command runs through the bounded runner with its own launch environment and no Tend credential; its answer is the row's state (C8)", async () => {
    const { host, directory } = await world({ hostTimers: testClock({ startsAt: 0 }).timers })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Signed", program: fakeProgram })
    await host.rest(id, "person")
    const bin = join(directory, "status-bin")
    mkdirSync(bin, { recursive: true })
    const log = join(directory, "status.log")
    const program = join(bin, "peer-status")
    writeFileSync(program, `#!/bin/sh\n[ "$1 $2" = "auth status" ] || exit 9\nenv > "$STATUS_LOG"\npwd >> "$STATUS_LOG"\necho '{"loggedIn":false}'\nexit 1\n`)
    await chmod(program, 0o755)
    const peer: AgentProgram = {
      id: "peer",
      label: "Peer",
      effort: { kind: "none" },
      install: "install peer from its site",
      status: { args: ["auth", "status"], read: ({ exitCode }) => (exitCode === 0 ? "signed-in" : exitCode === 1 ? "signed-out" : undefined), signIn: "run `peer login`" },
      transport: fakeProgram.transport,
      command: () => ({ executable: "peer-status", args: [], env: { PATH: `${bin}:/usr/bin:/bin`, STATUS_LOG: log } }),
    }
    const answer = await host.programs(id, [peer])
    expect(answer.programs[0]).toEqual({ id: "peer", label: "Peer", state: "signed-out", available: false, reason: "Peer is not signed in: run `peer login`." })
    const seen = readFileSync(log, "utf8")
    expect(seen).toContain(`STATUS_LOG=${log}`)
    expect(seen).not.toContain("TEND_SESSION_TOKEN")
    expect(seen).not.toContain("TEND_SOCKET")
  })

  test("stationPrograms judges every candidate for a session not yet started — no record, no child, no write — with the declared agent current (AG-03)", async () => {
    const { host, writer, directory } = await world()
    const bin = join(directory, "start-bin")
    mkdirSync(bin, { recursive: true })
    const present = join(bin, "peer-present")
    writeFileSync(present, "#!/bin/sh\nexit 0\n")
    await chmod(present, 0o755)
    const peers: AgentProgram[] = [
      {
        id: "fake-pi",
        label: "Fake Pi",
        effort: { kind: "none" },
        transport: fakeProgram.transport,
        command: () => ({ executable: "peer-present", args: [], env: { PATH: bin } }),
      },
      {
        id: "ghost",
        label: "Ghost",
        effort: { kind: "none" },
        install: "install ghost from its site",
        transport: fakeProgram.transport,
        command: () => ({ executable: "peer-ghost", args: [], env: { PATH: bin } }),
      },
      {
        id: "guided",
        label: "Guided",
        effort: { kind: "none" },
        files: { "guide.md": "# Be kind\n" },
        transport: fakeProgram.transport,
        command: ({ files }) => ({ executable: "peer-present", args: [files?.["guide.md"] ?? "no-file"], env: { PATH: bin } }),
      },
    ]
    const before = writer.current().revision
    const answer = await host.stationPrograms(peers, "fake-pi")
    expect(answer.currentProgram).toBe("fake-pi")
    expect(answer.programs).toEqual([
      { id: "fake-pi", label: "Fake Pi", state: "installed", available: true },
      { id: "ghost", label: "Ghost", state: "missing", available: false, reason: "Ghost is not on the launch PATH." },
      { id: "guided", label: "Guided", state: "installed", available: true },
    ])
    expect(writer.current().revision).toBe(before)
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(existsSync(join(directory, "conversations", "sess-unstarted.launch-files"))).toBe(false)
  })

  test("a record whose program left the catalog names it without inventing a row", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Orphan", program: fakeProgram })
    await host.rest(id, "person")
    const answer = await host.programs(id, [
      { id: "other", label: "Other", effort: { kind: "none" }, transport: fakeProgram.transport, command: () => ({ executable: "sh", args: [] }) },
    ])
    expect(answer.currentProgram).toBe("fake-pi")
    expect(answer.programs.map(row => row.id)).toEqual(["other"])
  })

  test("an adapter shim never stands for a present program; the inherited upstream decides", async () => {
    const upstream = fixtureDirectory("tend-provider-upstream-")
    const { host, directory } = await world({ adapterBin: true, launchPath: `${dirname(process.execPath)}:${upstream}` })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Shim", program: fakeProgram })
    await host.rest(id, "person")
    const shim = join(directory, "adapter-bin")
    mkdirSync(shim, { recursive: true })
    const shimmed = join(shim, "generic-provider")
    writeFileSync(shimmed, "#!/bin/sh\nexit 0\n")
    await chmod(shimmed, 0o755)
    const peer: AgentProgram = {
      id: "generic",
      label: "Generic",
      effort: { kind: "none" },
      transport: fakeProgram.transport,
      command: () => ({ executable: "generic-provider", args: [] }),
    }
    const before = await host.programs(id, [peer])
    expect(before.programs[0]).toMatchObject({ id: "generic", available: false })
    const real = join(upstream, "generic-provider")
    writeFileSync(real, "#!/bin/sh\nexit 0\n")
    await chmod(real, 0o755)
    const after = await host.programs(id, [peer])
    expect(after.programs[0]).toMatchObject({ id: "generic", available: true })
  })

  test("a relative derived PATH is refused by the production policy before presence is judged", async () => {
    const { host } = await world({ adapterBin: true })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Relative", program: fakeProgram })
    await host.rest(id, "person")
    const peer: AgentProgram = {
      id: "relative",
      label: "Relative",
      effort: { kind: "none" },
      transport: fakeProgram.transport,
      command: () => ({ executable: "relative-provider", args: [], env: { PATH: "relative/bin" } }),
    }
    const answer = await host.programs(id, [peer])
    expect(answer.programs[0]).toMatchObject({ id: "relative", available: false })
    expect(answer.programs[0]?.reason).toContain("cannot prepare a safe PATH")
  })
})

describe("an ask the permission gate answers", () => {
  const gatedProgram = (id: string): AgentProgramSpawn => {
    const pi = piTransport()
    return {
      id,
      effort: { kind: "none" },
      transport: {
        ...pi,
        decode: (frame, memo) => {
          const fold = pi.decode(frame, memo)
          return { ...fold, events: fold.events.map((event) => event.kind === "request" ? { ...event, gated: { calls: [{ kind: "shell" as const, tool: "bash", subject: "make clean-all" }], allow: "yes", refuse: "no" } } : event) }
        },
      },
      command: () => ({ executable: PRESENT, args: [] }),
    }
  }

  test("a gated program's ask is answered by the gate, never shown to the person, and a refusal's words reach the agent", async () => {
    const child = controlledPiChild()
    child.release()
    const judged: unknown[] = []
    const { host } = await world({ spawnProcess: () => child.process, gate: {
      gated: (door) => door === "gated-pi",
      judgeCall: async (_sessionId, door, call) => { judged.push({ door, call }); return { verdict: "refused", reason: "Not asked.", text: "PERMISSION_DENIED\nCall: bash make clean-all\nReason: Not asked.", stopsTurn: false } },
    } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gated", program: gatedProgram("gated-pi") })
    child.speak(askFrame("ask-gated"))
    await until(() => child.written.some((frame) => frame.type === "extension_ui_response") && child.written.some((frame) => JSON.stringify(frame).includes("PERMISSION_DENIED")) ? true : undefined, "the gate's answer and words")
    expect(judged).toEqual([{ door: "gated-pi", call: { kind: "shell", tool: "bash", subject: "make clean-all" } }])
    expect(child.written.find((frame) => frame.type === "extension_ui_response")).toMatchObject({ id: "ask-gated", confirmed: false })
    expect(host.transcript(id)?.pendingRequests).toEqual([])
  })

  test("the same ask from a program the policy leaves open stays the person's", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process, gate: { gated: () => false, judgeCall: async () => { throw new Error("never asked") } } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Open", program: gatedProgram("open-pi") })
    child.speak(askFrame("ask-open"))
    await until(() => host.transcript(id)?.pendingRequests.some((ask) => ask.requestId === "ask-open") ? true : undefined, "the person's ask")
  })
})

describe("an answer's acknowledgement", () => {
  const spawnAsk = async (id: string, child: ReturnType<typeof controlledPiChild>, requestId: string) => {
    const { host, writer } = await world({ spawnProcess: () => child.process })
    const { id: sessionId } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: id, program: controlledProgram(id) })
    child.speak(askFrame(requestId))
    await until(() => host.transcript(sessionId)?.pendingRequests.some(ask => ask.requestId === requestId) ? true : undefined, "the pending ask")
    await until(() => runOf(writer, sessionId).summary.pendingRequests === 1 ? true : undefined, "the pending ask recorded")
    return { host, writer, sessionId }
  }

  test("an ask leaves the queue only when the transport accepts the answer", async () => {
    const child = controlledPiChild()
    const { host, writer, sessionId } = await spawnAsk("held-ack", child, "ask-1")
    const answer = host.respond(sessionId, "ask-1", { kind: "choice", value: "yes" })
    await until(() => child.written.some(frame => frame.type === "extension_ui_response") ? true : undefined, "the answer handed to the transport")
    expect(host.transcript(sessionId)?.pendingRequests.map(ask => ask.requestId)).toEqual(["ask-1"])
    expect(runOf(writer, sessionId).summary.pendingRequests).toBe(1)
    child.release()
    await answer
    expect(host.transcript(sessionId)?.pendingRequests).toEqual([])
    expect(runOf(writer, sessionId).summary.pendingRequests).toBe(0)
  })

  test("a refused acknowledgement leaves the ask standing", async () => {
    const child = controlledPiChild()
    const { host, sessionId } = await spawnAsk("refused-ack", child, "ask-1")
    child.refuse()
    await expect(host.respond(sessionId, "ask-1", { kind: "choice", value: "yes" })).rejects.toThrow(/the proof read refused/)
    expect(host.transcript(sessionId)?.pendingRequests.map(ask => ask.requestId)).toEqual(["ask-1"])
  })

  test("a repeated in-flight answer joins the first without a second provider send", async () => {
    const child = controlledPiChild()
    const { host, sessionId } = await spawnAsk("joined-ack", child, "ask-1")
    const first = host.respond(sessionId, "ask-1", { kind: "choice", value: "yes" })
    const second = host.respond(sessionId, "ask-1", { kind: "choice", value: "no" })
    child.release()
    await Promise.all([first, second])
    expect(child.written.filter(frame => frame.type === "extension_ui_response")).toHaveLength(1)
    expect(child.written.filter(frame => typeof frame.id === "string" && frame.id.includes("#respond"))).toHaveLength(1)
    expect(host.transcript(sessionId)?.pendingRequests).toEqual([])
  })

  test("an accepted answer whose incarnation was replaced cannot mutate the new one", async () => {
    const first = controlledPiChild()
    const second = controlledPiChild()
    let spawned = 0
    const { host, writer } = await world({ spawnProcess: () => (spawned += 1) === 1 ? first.process : second.process })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fenced", program: immediateAckProgram("fenced") })
    first.speak(askFrame("ask-1"))
    await until(() => host.transcript(id)?.pendingRequests.some(ask => ask.requestId === "ask-1") ? true : undefined, "the pending ask")
    const lines: ConversationStreamLine[] = []
    host.subscribe(id, line => lines.push(line))
    const rest = host.rest(id, "person")
    const answer = host.respond(id, "ask-1", { kind: "choice", value: "yes" })
    await rest
    await answer
    const snapshots = lines.filter((line): line is Extract<ConversationStreamLine, { type: "snapshot" }> => line.type === "snapshot")
    expect(snapshots.at(-1)).toMatchObject({ state: { status: "exited", exit: null } })
    expect(runOf(writer, id).summary.epoch).toBe(1)
    await host.revive(id, { by: "person", then: "continue", program: immediateAckProgram("fenced") })
    expect(host.transcript(id)?.epoch).toBe(2)
    second.speak(askFrame("ask-2"))
    await until(() => host.transcript(id)?.pendingRequests.some(ask => ask.requestId === "ask-2") ? true : undefined, "the revived ask")
    expect(host.transcript(id)?.pendingRequests.map(ask => ask.requestId)).toEqual(["ask-2"])
  })
})

describe("conversation scope ownership", () => {
  const child = new URL("./test-support/pi-lifecycle-child.ts", import.meta.url).pathname
  const program = (directory: string, ...flags: string[]): AgentProgramSpawn => ({ id: "lifecycle-fixture", effort: { kind: "none" }, transport: piTransport(),
    command: () => ({ executable: process.execPath, args: [child, "--control-directory", directory, ...flags] }) })
  const waitFile = async (path: string) => {
    while (!await Bun.file(path).exists()) await Bun.sleep(5)
    return Bun.file(path).text()
  }
  test.each(["host stop", "root close"] as const)("subscription churn retires cancelled listeners while standing listeners follow revive epochs through %s", async retirement => {
    const { host, runtime, owner } = await world()
    expect(owner.activeChildren).toBeGreaterThan(0)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Subscriptions", program: fakeProgram })
    const cancelled: string[] = []
    for (let iteration = 0; iteration < 20; iteration += 1) {
      const unsubscribe = host.subscribe(id, line => cancelled.push(line.type))
      unsubscribe()
      unsubscribe()
    }
    const greetings = cancelled.length
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, line => lines.push(line))
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(lines.filter(line => line.type === "hello")).toEqual([{ type: "hello", epoch: 1 }, { type: "hello", epoch: 2 }])
    expect(cancelled).toHaveLength(greetings)
    if (retirement === "host stop") await host.stop()
    else await runtime.dispose()
    expect(lines.some(line => line.type === "end")).toBe(false)
    expect(() => host.subscribe(id, () => {})).toThrow(/stopp/i)
    expect(owner.activeChildren).toBe(0)
  })
  test("root shutdown joins an unadopted probe and rolls back its published record", async () => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-conversation-pending-")
    const pending = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pending probe", program: program(control, "--hold-probe") })
    void pending.catch(() => {})
    const pid = Number(await waitFile(join(control, "pid")))
    await waitFile(join(control, "held"))
    expect(writer.current().stations[0]?.sessions).toHaveLength(1)
    await runtime.dispose()
    await expect(pending).rejects.toThrow(/exit|stopp/i)
    expect(() => process.kill(pid, 0)).toThrow()
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
  })

  test("failed child custody drains other children and keeps the uncertain session record", async () => {
    const failure = new Error("fixture exit observation failed")
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, runtime } = await world({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env,
        stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return children.length === 1 ? { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr,
        kill: signal => child.kill(signal), exited: child.exited.then(() => { throw failure }) } : child
    } })
    const first = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Uncertain custody", program: fakeProgram })
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Other child", program: fakeProgram })
    const flatten = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(flatten) : [error]
    expect(flatten(await host.stop().catch(error => error))).toEqual([failure])
    expect(flatten(await runtime.dispose().catch(error => error))).toEqual([failure])
    expect(recordOf(writer, first.id)?.alive).toBe(true)
    for (const child of children) {
      expect(await child.exited).not.toBeNull()
      expect(child.stdout.locked).toBe(false)
      expect(child.stderr.locked).toBe(false)
    }
    worlds.splice(worlds.findIndex(world => world.runtime === runtime), 1)
    await writer.close()
  })

  test("per-session FIFO leaves other sessions and abort outside the held control gate", async () => {
    const { host, writer } = await world()
    const control = fixtureDirectory("tend-conversation-fifo-")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Held control", program: program(control, "--hold-compact") })
    const compact = host.configure(id, { setting: "compact", value: null })
    await waitFile(join(control, "held"))
    const first = host.draft(id, "first"), second = host.draft(id, "second")
    const other = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Independent", program: fakeProgram })
    expect(other.id).not.toBe(id)
    await host.abort(id, "person")
    await Promise.all([compact, first, second])
    expect(await Bun.file(join(control, "release")).text()).toBe("abort")
    expect(runOf(writer, id).draft).toBe("second")
    expect(host.transcript(id)?.status).toBe("idle")
  })

  test.each(["move", "retire activation"] as const)("queued configuration refuses authority lost to %s before sending a model command", async loss => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-configure-authority-")
    const agent = program(control, "--hold-compact")
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: agent.id }),
      agentProgram: () => agent,
      agentPrograms: () => [agent],
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    await writer.write(document => ({ ...document, stations: [...document.stations, {
      ...document.stations[0]!, id: "destination", title: "Destination", sessions: [],
    }] }))
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Queued configuration", program: agent })
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer,
      sessionVerbs: lease => sessions.verbsFor("workers", lease), revoked: () => revoked })
    const compact = host.configure(id, { setting: "compact", value: null })
    await waitFile(join(control, "held"))
    const configured = tend.sessions.configure({ id, setting: "model", value: "fixture/obsolete" }).then(
      () => ({ accepted: true as const }), error => ({ accepted: false as const, error }))
    try {
      if (loss === "move") await sessions.userVerbs().move(id, "destination")
      else revoked = true
    } finally { await Bun.write(join(control, "release"), "authority changed") }
    await compact
    const outcome = await configured
    const requests = (await Bun.file(join(control, "requests")).text()).trim().split("\n")
    expect(requests.filter(request => request === "set_model")).toEqual([])
    expect(outcome.accepted).toBe(false)
    if (!outcome.accepted) expect(String(outcome.error)).toMatch(loss === "move" ? /own sessions|belongs/ : /retired activation/)
    expect(runOf(writer, id).configured).toBeUndefined()
    const currentStationId = loss === "move" ? "destination" : "workers"
    const currentHandle = makeTendHandle({ running: STATION_CLOSURE, stationId: currentStationId, writer,
      sessionVerbs: lease => sessions.verbsFor(currentStationId, lease) })
    await currentHandle.sessions.configure({ id, setting: "model", value: "fixture/current" })
    expect(runOf(writer, id).configured?.model?.modelId).toBe("current")
  })

  test.each(["move", "retire activation"] as const)("an already admitted model command records its actual outcome after %s", async loss => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-configure-admitted-")
    const agent = program(control, "--hold-model")
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: agent.id }),
      agentProgram: () => agent,
      agentPrograms: () => [agent],
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    await writer.write(document => ({ ...document, stations: [...document.stations, {
      ...document.stations[0]!, id: "destination", title: "Destination", sessions: [],
    }] }))
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Admitted configuration", program: agent })
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer,
      sessionVerbs: lease => sessions.verbsFor("workers", lease), revoked: () => revoked })
    const configured = tend.sessions.configure({ id, setting: "model", value: "fixture/accepted" })
    void configured.catch(() => {})
    expect(await waitFile(join(control, "held"))).toBe("set_model")
    try {
      if (loss === "move") await sessions.userVerbs().move(id, "destination")
      else revoked = true
    } finally { await Bun.write(join(control, "release"), "authority changed after dispatch") }
    await configured
    const requests = (await Bun.file(join(control, "requests")).text()).trim().split("\n")
    expect(requests.filter(request => request === "set_model")).toHaveLength(1)
    expect(runOf(writer, id).configured?.model?.modelId).toBe("accepted")
  })

  test("shutdown refuses queued controls and joins the active compaction before resting", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Closing control", program: longCompactProgram })
    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => {})
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "compaction")
    const draft = host.draft(id, "must not commit")
    void draft.catch(() => {})
    await host.stop()
    await expect(compact).rejects.toThrow()
    await expect(draft).rejects.toThrow(/stopp/i)
    const record = recordOf(writer, id)!
    expect(record.alive).toBe(false)
    expect(runOf(writer, id).draft).not.toBe("must not commit")
    expect(runOf(writer, id).rest.kind).toBe("released")
  })

  test("a compaction refresh cannot erase the next turn while its facts are in flight", async () => {
    const { host } = await world()
    const control = fixtureDirectory("tend-compaction-race-")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Compaction race", program: program(control, "--compaction-race") })
    await host.prompt(id, { delivery: "queue", recall: null, message: "compact then send" }, PERSON)
    await until(() => said(host, id).includes("new turn after compaction") ? true : undefined, "new prompt")
    await Bun.write(join(control, "release"), "release")
    await waitFile(join(control, "old-replied"))
    await host.agentInfo(id)
    expect(said(host, id)).toContain("new turn after compaction")
    expect(host.transcript(id)?.status).toBe("running")
  })

  test("a late reconciliation cannot replace the newer whole transcript", async () => {
    const { host } = await world()
    const control = fixtureDirectory("tend-conversation-reconcile-")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Reconcile order", program: program(control, "--ordered-reconcile") })
    await host.prompt(id, { delivery: "queue", recall: null, message: "double-settle" }, PERSON)
    await waitFile(join(control, "held"))
    await until(() => said(host, id).includes("read-4") ? true : undefined, "newer reconcile")
    await Bun.write(join(control, "release"), "release")
    await waitFile(join(control, "old-replied"))
    await host.agentInfo(id)
    expect(said(host, id)).toContain("read-4")
    expect(said(host, id)).not.toContain("read-3")
  })
})

describe("the startup window between a transport's probe and the host's first subscription", () => {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const floodingTransport = (onProbe?: () => void, onFloodEnd?: () => void): ConversationTransport => ({
    kind: "child",
    framing: "ndjson",
    deliveries: [],
    promptLimits: { attachments: 8, images: 4 },
    probe: [{ kind: "describe" }],
    memo0: null,
    encode: (request, { commandId }) => request.kind === "probe" ? [{ do: "who", id: commandId }] : [{ do: "flood", id: commandId }],
    decode: (frame, memo) => {
      const events: ConversationEvent[] = []
      if (isRecord(frame) && typeof frame.n === "number") {
        events.push({ kind: "statusLine", text: String(frame.n) })
        if (frame.n === 0) onFloodEnd?.()
      }
      if (isRecord(frame) && typeof frame.ok === "string") { events.push({ kind: "accepted", commandId: frame.ok }); onProbe?.() }
      return { events, memo }
    },
  })

  const floodingProgram = (id: string, handlers: { onLaunch?: (stateDir: string) => void; onProbe?: () => void; onFloodEnd?: () => void } = {}): AgentProgramSpawn => ({
    id,
    effort: { kind: "none" },
    transport: floodingTransport(handlers.onProbe, handlers.onFloodEnd),
    command: ({ stateDir }) => { handlers.onLaunch?.(stateDir); return { executable: PRESENT, args: ["flood-agent"] } },
  })

  const floodingChild = (options: { frames?: number; delay?: number } = {}) => {
    const encoder = new TextEncoder()
    const flood = Array.from({ length: options.frames ?? 200 }, (_, index) => JSON.stringify({ n: index })).join("\n") + "\n"
    const exit = Promise.withResolvers<number>()
    void exit.promise.catch(() => {})
    let closed = false
    let killed = false
    let emit = (_bytes: Uint8Array): void => {}
    const stdout = new ReadableStream<Uint8Array>({
      start(controller) { emit = (bytes) => { if (!closed) controller.enqueue(bytes) } },
      cancel() { closed = true },
    })
    const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
    const speak = (frame: unknown): void => { if (!closed) emit(encoder.encode(`${JSON.stringify(frame)}\n`)) }
    const scheduleFlood = (): void => {
      const step = (remaining: number): void => {
        if (closed) return
        if (remaining > 0) { queueMicrotask(() => { step(remaining - 1) }); return }
        emit(encoder.encode(flood))
      }
      step(options.delay ?? 3)
    }
    const failExit = (): void => { exit.reject(new Error("fixture exit observation failed")) }
    const write = (chunk: unknown): number => {
      const text = typeof chunk === "string" ? chunk : String(chunk)
      const line = text.endsWith("\n") ? text.slice(0, -1) : text
      if (line === "") return text.length
      const frame = JSON.parse(line) as Record<string, unknown>
      if (frame.do === "who") speak({ ok: String(frame.id) })
      return text.length
    }
    return {
      process: {
        stdout,
        stderr,
        stdin: { write, flush: () => 0, end: () => 0 },
        kill: () => { killed = true; exit.resolve(0) },
        exited: exit.promise,
      },
      scheduleFlood,
      failExit,
      killed: () => killed,
    }
  }

  test("a spawn whose replay overflows before adoption joins the child and rolls back the provisional record", async () => {
    const child = floodingChild()
    const { host, writer, owner, directory } = await world({ replayBudget: { maxBytes: 256 }, spawnProcess: () => child.process })
    let spawnedId: string | undefined
    const program = floodingProgram("flood", {
      onLaunch: (stateDir) => { spawnedId = stateDir.slice(stateDir.lastIndexOf("/") + 1) },
      onProbe: () => child.scheduleFlood(),
    })
    const rejected = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Overflowing", program }).then(() => undefined, (error: unknown) => error)
    expect(rejected).toBeInstanceOf(ReplayRefusal)
    expect((rejected as Error).message).toMatch(/256-byte bound/)
    const id = spawnedId!
    expect(host.transcript(id)).toBeUndefined()
    expect(recordOf(writer, id)).toBeUndefined()
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
    expect(child.killed()).toBe(true)
    await host.stop()
    expect(owner.activeChildren).toBe(0)
  })

  test("a revive whose replay overflows before adoption joins the new incarnation and rests the record whole", async () => {
    const floodChild = floodingChild({ frames: 400 })
    const spawned: ReturnType<typeof floodingChild>[] = []
    const { host, writer, directory } = await world({
      replayBudget: { maxBytes: 8_192 },
      spawnProcess: (input) => {
        if (input.args[0] === "flood-agent") { spawned.push(floodChild); return floodChild.process }
        return Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true })
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resting", program: fakeProgram })
    await host.draft(id, "an unfinished thought")
    await host.rest(id, "person")
    const stateDir = runOf(writer, id).stateDir!
    const artifacts = readdirSync(stateDir)
    const lines: ConversationStreamLine[] = []
    host.subscribe(id, (line) => lines.push(line))
    const program = floodingProgram("fake-pi", { onProbe: () => floodChild.scheduleFlood() })
    const rejected = await host.revive(id, { by: "person", then: "continue", program }).then(() => undefined, (error: unknown) => error)
    expect(rejected).toBeInstanceOf(ReplayRefusal)
    expect((rejected as Error).message).toMatch(/8192-byte bound/)
    expect(recordOf(writer, id)?.alive).toBe(false)
    expect(runOf(writer, id).program).toBe("fake-pi")
    expect(runOf(writer, id).draft).toBe("an unfinished thought")
    expect(runOf(writer, id).stateDir).toBe(stateDir)
    expect(readdirSync(stateDir)).toEqual(artifacts)
    expect(host.transcript(id)).toBeUndefined()
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.killed()).toBe(true)
    expect(lines.some((line) => line.type === "hello")).toBe(false)
  })

  test("a startup failure whose joined cleanup fails keeps both errors and still rolls the record back", async () => {
    const child = floodingChild()
    const { host, writer, runtime, directory } = await world({ replayBudget: { maxBytes: 256 }, spawnProcess: () => child.process })
    const program = floodingProgram("flood", { onProbe: () => child.scheduleFlood(), onFloodEnd: () => child.failExit() })
    const rejected = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Doomed cleanup", program }).then(() => undefined, (error: unknown) => error)
    expect(rejected).toBeInstanceOf(AggregateError)
    const failures = (rejected as AggregateError).errors
    expect(failures.some((error) => error instanceof ReplayRefusal)).toBe(true)
    expect(failures.some((error) => /fixture exit observation failed/.test((error as Error).message))).toBe(true)
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
    await runtime.dispose().catch(() => {})
    worlds.splice(worlds.findIndex((entry) => entry.runtime === runtime), 1)
    await writer.close()
  })
})

describe("a live history read under one overall deadline", () => {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const transcriptRow = (text: string, cursor: string): ConversationRow => ({ item: { role: "user", parts: [{ kind: "text", text }] }, cursor })

  type Page = { readonly items: readonly ConversationRow[]; readonly next?: string }

  const historyTransport = (): ConversationTransport => ({
    kind: "child",
    framing: "ndjson",
    deliveries: [],
    promptLimits: { attachments: 8, images: 4 },
    probe: [{ kind: "describe" }],
    memo0: null,
    encode: (request, { commandId }) => {
      if (request.kind === "probe") return [{ do: "who", id: commandId }]
      if (request.kind === "history") return [{ do: "history", id: commandId, ...(request.cursor === undefined ? {} : { cursor: request.cursor }) }]
      if (request.kind === "describe") return [{ do: "describe", id: commandId }]
      if (request.kind === "prompt") return [{ do: "prompt", id: commandId }]
      return [{ do: "other", id: commandId }]
    },
    decode: (frame, memo) => {
      const events: ConversationEvent[] = []
      if (isRecord(frame)) {
        if (typeof frame.ok === "string") events.push({ kind: "accepted", commandId: frame.ok })
        if (typeof frame.no === "string") events.push({ kind: "refused", commandId: frame.no, message: "the program refused the read" })
        if (frame.settled === true) events.push({ kind: "settled" })
        if (frame.history === true && typeof frame.id === "string") {
          events.push({
            kind: "history",
            commandId: frame.id,
            items: Array.isArray(frame.items) ? frame.items as { item: ConversationItem; cursor: string }[] : [],
            ...(typeof frame.next === "string" ? { next: frame.next } : {}),
          })
        }
      }
      return { events, memo }
    },
  })

  const historyProgram = (id = "history-fixture"): AgentProgramSpawn => ({
    id,
    effort: { kind: "none" },
    transport: historyTransport(),
    command: () => ({ executable: PRESENT, args: [] }),
  })

  const historyChild = (seed: Page, seeds = true) => {
    const encoder = new TextEncoder()
    let emit = (_bytes: Uint8Array): void => {}
    let finish = (): void => {}
    let closed = false
    const stdout = new ReadableStream<Uint8Array>({
      start(controller) {
        emit = (bytes) => { if (!closed) controller.enqueue(bytes) }
        finish = () => { try { controller.close() } catch {  } }
      },
      cancel() { closed = true },
    })
    const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
    const exit = Promise.withResolvers<number>()
    void exit.promise.catch(() => {})
    const speak = (frame: unknown): void => { if (!closed) emit(encoder.encode(`${JSON.stringify(frame)}\n`)) }
    const history: { readonly id: string; readonly cursor?: string }[] = []
    const write = (chunk: unknown): number => {
      const text = typeof chunk === "string" ? chunk : String(chunk)
      const line = text.endsWith("\n") ? text.slice(0, -1) : text
      if (line === "") return text.length
      const frame = JSON.parse(line) as Record<string, unknown>
      const id = String(frame.id)
      if (frame.do === "who") speak({ ok: id })
      else if (frame.do === "describe") speak({ ok: id })
      else if (frame.do === "prompt") { speak({ ok: id }); queueMicrotask(() => speak({ settled: true })) }
      else if (frame.do === "history") {
        history.push({ id, ...(typeof frame.cursor === "string" ? { cursor: frame.cursor } : {}) })
        if (seeds && history.length === 1) {
          speak({ ok: id })
          queueMicrotask(() => speak({ history: true, id, items: seed.items, ...(seed.next === undefined ? {} : { next: seed.next }) }))
        }
      }
      return text.length
    }
    return {
      process: {
        stdout,
        stderr,
        stdin: { write, flush: () => 0, end: () => 0 },
        kill: () => { closed = true; finish(); exit.resolve(0) },
        exited: exit.promise,
      },
      history,
      ack: (id: string) => speak({ ok: id }),
      refuse: (id: string) => speak({ no: id }),
      page: (id: string, page: Page) => speak({ history: true, id, items: page.items, ...(page.next === undefined ? {} : { next: page.next }) }),
      exitNow: () => { closed = true; finish(); exit.resolve(0) },
    }
  }

  const seeded = () => historyChild({ items: [transcriptRow("seeded", "seed-1")] })

  type HostClock = {
    readonly timers: NonNullable<Parameters<typeof createConversationHost>[0]["timers"]>
    readonly now: () => number
  }

  const observedClock = (clock: ReturnType<typeof manualTimers>) => {
    let skew = 0
    return {
      timers: clock.timers,
      now: () => clock.now() + skew,
      pending: () => clock.pending(),
      advance: (ms: number) => clock.advance(ms),
      advanceNow: (ms: number) => { skew += ms },
    }
  }

  const lane = async (child: ReturnType<typeof historyChild>, clock: HostClock, report?: Report) => {
    const { host, runtime, owner, writer } = await world({ spawnProcess: () => child.process, hostTimers: clock.timers, hostClock: clock, ...(report === undefined ? {} : { report }) })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "History", program: historyProgram() })
    return { host, runtime, owner, writer, id }
  }

  const liveRead = async (host: ConversationHost, child: ReturnType<typeof historyChild>, id: string) => {
    await host.prompt(id, { delivery: "queue", recall: null, message: "go" }, PERSON)
    return until(() => child.history.length >= 2 ? child.history[1] : undefined, "the live history request")
  }

  test("an accepted page that never arrives expires on one overall deadline and leaves the timeline intact", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const seen: string[] = []
    const report: Report = (message) => { seen.push(message) }
    const { host, runtime, id } = await lane(child, clock, report)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    expect(clock.pending()).toEqual([30_000])
    await clock.advance(30_000)
    await until(() => seen.some((message) => message.includes("no history page arrived")) ? true : undefined, "the expiry diagnostic")
    expect(said(host, id)).toContain("seeded")
    child.page(live!.id, { items: [transcriptRow("late", "late-1")] })
    await Bun.sleep(20)
    expect(said(host, id)).not.toContain("late")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a page that arrives before the deadline replaces the timeline whole", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await clock.advance(20_000)
    child.page(live!.id, { items: [transcriptRow("live one", "live-1")] })
    await until(() => said(host, id).includes("live one") ? true : undefined, "the replaced timeline")
    expect(said(host, id)).not.toContain("seeded")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a page that lands exactly on a deadline the timer never delivered refuses whole", async () => {
    const clock = observedClock(manualTimers({ startsAt: 0, settle: () => {} }))
    const child = seeded()
    const seen: string[] = []
    const report: Report = (message) => { seen.push(message) }
    const { host, runtime, id } = await lane(child, clock, report)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    expect(clock.pending()).toEqual([30_000])
    clock.advanceNow(30_000)
    child.page(live!.id, { items: [transcriptRow("late", "late-1")] })
    await until(() => seen.some((message) => message.includes("no history page arrived")) ? true : undefined, "the withheld-deadline diagnostic")
    expect(said(host, id)).toContain("seeded")
    expect(said(host, id)).not.toContain("late")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a page that lands past a deadline the timer never delivered refuses whole", async () => {
    const clock = observedClock(manualTimers({ startsAt: 0, settle: () => {} }))
    const child = seeded()
    const seen: string[] = []
    const report: Report = (message) => { seen.push(message) }
    const { host, runtime, id } = await lane(child, clock, report)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    clock.advanceNow(30_001)
    child.page(live!.id, { items: [transcriptRow("late", "late-1")] })
    await until(() => seen.some((message) => message.includes("no history page arrived")) ? true : undefined, "the withheld-deadline diagnostic")
    expect(said(host, id)).toContain("seeded")
    expect(said(host, id)).not.toContain("late")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a page emitted as the parent stops cannot publish a stale complete", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const snapshots: string[] = []
    host.subscribe(id, (line) => { if (line.type === "snapshot") snapshots.push(JSON.stringify(line.state.items)) })
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    child.page(live!.id, { items: [transcriptRow("stale", "stale-1")] })
    void runtime.dispose().catch(() => {})
    await Bun.sleep(50)
    expect(snapshots.some((snapshot) => snapshot.includes("stale"))).toBe(false)
  })

  test("a completed read leaves no timer or request behind", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    child.page(live!.id, { items: [transcriptRow("complete", "complete-1")] })
    await until(() => said(host, id).includes("complete") ? true : undefined, "the completed read")
    expect(clock.pending()).toEqual([])
    const requested = child.history.length
    child.exitNow()
    await Bun.sleep(20)
    expect(child.history.length).toBe(requested)
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("several pages consume one overall budget, never a fresh one", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const first = await liveRead(host, child, id)
    child.ack(first!.id)
    await clock.advance(20_000)
    child.page(first!.id, { items: [transcriptRow("page one", "p1")], next: "p1" })
    const second = await until(() => child.history.length >= 3 ? child.history[2] : undefined, "the second page request")
    expect(second!.cursor).toBe("p1")
    child.ack(second!.id)
    await Bun.sleep(20)
    expect(clock.pending().every(delay => delay <= 10_000)).toBe(true)
    await clock.advance(10_000)
    await Bun.sleep(20)
    expect(said(host, id)).toContain("seeded")
    expect(said(host, id)).not.toContain("page one")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a live read past the row bound keeps its most recent rows, and the card says how many of the oldest it left unread", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const first = await liveRead(host, child, id)
    await pastTheBound(child, first!, 10)
    await until(() => rows(host, id) === TRANSCRIPT_MAX_ROWS + 1 ? true : undefined, "the reconcile that keeps the latest rows")
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "This conversation's transcript is longer than one read admits (50,000 entries or 64 MiB): its oldest 10 entries are not shown; all of it is still in the program's own store.",
    ])
    expect(said(host, id)).not.toContain("row-00009")
    expect(said(host, id)).toContain("row-00010")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  const pastTheBound = async (child: ReturnType<typeof historyChild>, first: { readonly id: string }, extra: number): Promise<void> => {
    const total = TRANSCRIPT_MAX_ROWS + extra
    const name = (index: number): string => `row-${String(index).padStart(5, "0")}`
    let request = first
    for (let start = 0, page = 0; start < total; start += 1_000, page += 1) {
      child.ack(request.id)
      const end = Math.min(start + 1_000, total)
      const items = Array.from({ length: end - start }, (_, offset) => transcriptRow(name(start + offset), `c${String(start + offset)}`))
      child.page(request.id, { items, ...(end < total ? { next: `next-${String(page)}` } : {}) })
      if (end < total) {
        const at = child.history.length
        request = (await until(() => child.history.length > at ? child.history[at] : undefined, "the next page request"))!
      }
    }
  }

  const carryLane = async (child: ReturnType<typeof historyChild>, clock: HostClock, forkChild?: ReturnType<typeof historyChild>) => {
    let launched = 0
    const { host, runtime, owner, writer } = await world({
      hostTimers: clock.timers,
      hostClock: clock,
      spawnProcess: input => {
        launched += 1
        if (launched === 1) return child.process
        if (forkChild !== undefined) return forkChild.process
        return Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Past the bound", program: historyProgram() })
    return { host, runtime, owner, writer, id }
  }

  test("a live source past the row bound switches with its most recent rows, and the note says how many of the oldest were not read and where they are", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, writer, id } = await carryLane(child, clock)
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    const switched = host.switchProgram(id, target)
    const first = await until(() => child.history.length >= 2 ? child.history[1] : undefined, "the carry's live read")
    await pastTheBound(child, first!, 10)
    await switched
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toContain("Switched from history-fixture to fake-b.")
    expect(note).toContain("The source's history is longer than one read admits (50,000 entries or 64 MiB): its oldest 10 entries could not be read and are not carried; all of it is still in the program's own store.")
    const carried = await carriedText(writer, id)
    expect(carried).toContain(`row-${String(TRANSCRIPT_MAX_ROWS + 9).padStart(5, "0")}`)
    expect(carried).not.toContain("row-00009")
    const whole = readFileSync(join(run.stateDir!, "tend-history.md"), "utf8")
    expect(whole).toContain("row-00010")
    expect(whole).toContain(`row-${String(TRANSCRIPT_MAX_ROWS + 9).padStart(5, "0")}`)
    for (let index = 0; index < 10; index += 1) expect(whole).not.toContain(`row-${String(index).padStart(5, "0")}`)
    await host.rest(id, "person")
    await runtime.dispose().catch(() => {})
  })

  test("a live source past the row bound forks with its most recent rows before the selected line, and the note says what was not read", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const branch = seeded()
    const { host, runtime, writer, id } = await carryLane(child, clock, branch)
    const last = TRANSCRIPT_MAX_ROWS + 9
    const forking = host.fork(id, `c${String(last)}`, { program: historyProgram() })
    const first = await until(() => child.history.length >= 2 ? child.history[1] : undefined, "the fork's live read")
    await pastTheBound(child, first!, 10)
    const forked = await forking
    expect(forked.text).toBe(`row-${String(last).padStart(5, "0")}`)
    const created = runOf(writer, forked.id!)
    expect(created.handoff?.prefix.rows).toBe((TRANSCRIPT_MAX_ROWS - 1) + 1)
    const carried = await carriedText(writer, forked.id!)
    expect(carried).toContain("row-00010")
    expect(carried).toContain(`row-${String(last - 1).padStart(5, "0")}`)
    expect(carried).not.toContain("row-00009")
    expect(notesOf(host.transcript(forked.id!)?.items)).toEqual([
      expect.stringContaining("The source's history is longer than one read admits (50,000 entries or 64 MiB): its oldest 10 entries could not be read and are not carried; all of it is still in the program's own store."),
    ])
    await runtime.dispose().catch(() => {})
  })

  test("a read that never reaches exhaustion refuses whole and never replaces the timeline", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const seen: string[] = []
    const report: Report = (message) => { seen.push(message) }
    const { host, runtime, id } = await lane(child, clock, report)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    child.page(live!.id, { items: [], next: "never-advances" })
    await until(() => seen.some((message) => message.includes("incomplete transcript")) ? true : undefined, "the refused reconcile")
    expect(said(host, id)).toContain("seeded")
    expect(rows(host, id)).toBe(1)
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a refused read before its acknowledgement releases the timer and waiter and keeps the timeline", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const seen: string[] = []
    const report: Report = (message) => { seen.push(message) }
    const { host, runtime, id } = await lane(child, clock, report)
    const live = await liveRead(host, child, id)
    child.refuse(live!.id)
    await until(() => seen.some((message) => message.includes("refused the read")) ? true : undefined, "the refusal diagnostic")
    expect(said(host, id)).toContain("seeded")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("a read cancelled by the deadline does not stop a later read from completing", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const first = await liveRead(host, child, id)
    child.ack(first!.id)
    await clock.advance(30_000)
    await Bun.sleep(20)
    await host.prompt(id, { delivery: "queue", recall: null, message: "go again" }, PERSON)
    const second = await until(() => child.history.length >= 3 ? child.history[2] : undefined, "the later read's request")
    child.ack(second!.id)
    child.page(second!.id, { items: [transcriptRow("second attempt", "second-1")] })
    await until(() => said(host, id).includes("second attempt") ? true : undefined, "the later read's timeline")
    expect(said(host, id)).not.toContain("seeded")
    expect(clock.pending()).toEqual([])
    await runtime.dispose().catch(() => {})
  })

  test("the child leaving before its acknowledgement releases the timer and waiter", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    await liveRead(host, child, id)
    expect(clock.pending().length).toBeGreaterThan(0)
    child.exitNow()
    await until(() => clock.pending().length === 0 ? true : undefined, "the read's timers released")
    await runtime.dispose().catch(() => {})
  })

  test("the child leaving after its acknowledgement but before the page releases the read", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, id } = await lane(child, clock)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    expect(clock.pending()).toEqual([30_000])
    child.exitNow()
    await until(() => clock.pending().length === 0 ? true : undefined, "the read's timer released")
    await runtime.dispose().catch(() => {})
  })

  test("daemon shutdown joins a read that is waiting for its page", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = seeded()
    const { host, runtime, owner, id } = await lane(child, clock)
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
    await Bun.sleep(20)
    expect(clock.pending()).toEqual([30_000])
    await runtime.dispose()
    expect(clock.pending()).toEqual([])
    expect(owner.activeChildren).toBe(0)
  })

  test("a seed whose history never arrives rolls the spawn back instead of standing an empty lane", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = historyChild({ items: [] }, false)
    const { host, writer } = await world({ spawnProcess: () => child.process, hostTimers: clock.timers, hostClock: clock })
    const attempt = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "History", program: historyProgram() })
    void attempt.catch(() => {})
    await until(() => child.history.length >= 1 ? true : undefined, "the seed history request")
    await clock.advance(30_000)
    await expect(attempt).rejects.toThrow(/transcript could not be read/)
    expect(writer.current().stations.flatMap(station => station.sessions)).toHaveLength(0)
  })
})

test.each(["success", "fail", "abort"])("extension-triggered compaction publishes its %s lifecycle without a compact RPC", async (outcome) => {
  const { host } = await world()
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Extension compaction", program: fakeProgram, prompt: { message: "prior context", voice: PERSON } })
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "initial settle")
  await host.prompt(id, { delivery: "queue", recall: null, message: `extension compact:${outcome}` }, PERSON)
  await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "extension compaction start")
  const queued = host.prompt(id, { delivery: "queue", recall: null, message: "sent while compacting" }, PERSON)
  void queued.catch(() => undefined)
  await until(() => host.transcript(id)?.busy === null ? true : undefined, "extension compaction end")
  await queued
  await until(() => said(host, id).includes("sent while compacting") ? true : undefined, "the message queued behind the compaction")
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the queued turn settles")
  if (outcome === "success") {
    await until(() => host.transcript(id)?.items.some((row) => row.item.parts[0]?.kind === "note" && row.item.parts[0].note === "compaction") ? true : undefined, "compacted transcript without agent_settled")
  }
  await host.prompt(id, { recall: null, message: "resume after compaction", delivery: "queue" }, PERSON)
  await until(() => said(host, id).includes("resume after compaction") ? true : undefined, "resumed prompt")
})

describe("an agent compacting itself", () => {
  const lingering = async (...flags: string[]) => {
    const { host } = await world()
    const release = join(fixtureDirectory("tend-self-compaction-"), "release")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Self compaction", program: piProgram("fake-pi-linger", "--turn-release", release, ...flags), prompt: { message: "prior context", voice: PERSON } })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "initial settle")
    await host.prompt(id, { delivery: "queue", recall: null, message: "linger" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the lingering turn")
    return { host, id, release }
  }
  const compactionNotes = (host: ConversationHost, id: string): string[] =>
    host.transcript(id)!.items.flatMap(row => row.item.parts.flatMap(part => part.kind === "note" && part.note === "compaction" ? [part.text] : []))

  test("the compaction asked for mid-turn runs when the turn ends, keeps the note, and the agent carries on", async () => {
    const { host, id, release } = await lingering()
    await host.compactAtTurnEnd(id, "THE-1 is committed; next is THE-2")
    expect(host.transcript(id)?.busy).toBeNull()
    expect(compactionNotes(host, id)).toEqual([])
    writeFileSync(release, "go")
    await until(() => compactionNotes(host, id).some(text => text.includes("Kept as asked: THE-1 is committed; next is THE-2")) ? true : undefined, "the kept note in the compaction")
    await until(() => userTexts(host, id).some(text => text.includes("Tend compacted your conversation as you asked.") && text.includes("THE-1 is committed; next is THE-2")) ? true : undefined, "the carry-on turn")
  })

  test("a compaction the program refuses tells the agent so, with its note, and the agent carries on", async () => {
    const { host, id, release } = await lingering("--refuse-compact")
    await host.compactAtTurnEnd(id, "THE-1 is committed")
    writeFileSync(release, "go")
    await until(() => userTexts(host, id).some(text => text.includes("The compaction you asked for did not run: Nothing to compact (session too small)") && text.includes("THE-1 is committed")) ? true : undefined, "told it did not run")
    expect(compactionNotes(host, id)).toEqual([])
  })

  test("a second compaction asked before it runs replaces the note, and only the second keep reaches the carry-on", async () => {
    const { host, id, release } = await lingering()
    await host.compactAtTurnEnd(id, "first")
    await host.compactAtTurnEnd(id, "second")
    writeFileSync(release, "go")
    await until(() => userTexts(host, id).some(text => text.includes("Tend compacted your conversation as you asked.")) ? true : undefined, "the carry-on turn")
    expect(compactionNotes(host, id).filter(text => text.includes("Kept as asked"))).toHaveLength(1)
    expect(compactionNotes(host, id).some(text => text.includes("Kept as asked: second"))).toBe(true)
    const carried = userTexts(host, id).filter(text => text.includes("Tend compacted your conversation as you asked."))
    expect(carried).toHaveLength(1)
    expect(carried[0]).toContain("second")
    expect(carried[0]).not.toContain("first")
  })

  test("a compaction asked while the one it asked for runs is refused", async () => {
    const compacting = join(fixtureDirectory("tend-self-compaction-"), "compacted")
    const { host, id, release } = await lingering("--compact-release", compacting)
    await host.compactAtTurnEnd(id, "first")
    writeFileSync(release, "go")
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "the compaction running")
    await expect(host.compactAtTurnEnd(id, "second")).rejects.toThrow(/compacting now/)
    writeFileSync(compacting, "go")
    await until(() => userTexts(host, id).some(text => text.includes("Tend compacted your conversation as you asked.") && text.includes("first")) ? true : undefined, "the carry-on turn")
  })

  test("mail queued before the turn ends waits for the compaction: it compacts once, the carry-on comes first, and the mail after it", async () => {
    const { host, id, release } = await lingering()
    await host.compactAtTurnEnd(id, "THE-1 is committed")
    const handed = await host.deliverMail(id, "from session called-lead: QUEUED-AT-TURN-END", "queue", "now")
    writeFileSync(release, "go")
    await handed.spoken
    await until(() => userTexts(host, id).some(text => text.includes("Tend compacted your conversation as you asked.")) && userTexts(host, id).some(text => text.includes("QUEUED-AT-TURN-END")) ? true : undefined, "the carry-on and the mail")
    await until(() => host.transcript(id)?.status === "idle" && host.transcript(id)?.queue.length === 0 ? true : undefined, "the conversation rests")
    expect(compactionNotes(host, id).filter(text => text.includes("Kept as asked: THE-1 is committed"))).toHaveLength(1)
    const spoken = userTexts(host, id).join("\n")
    expect(spoken.indexOf("Tend compacted your conversation as you asked.")).toBeLessThan(spoken.indexOf("QUEUED-AT-TURN-END"))
    await host.compactAtTurnEnd(id, "again")
    await until(() => compactionNotes(host, id).some(text => text.includes("Kept as asked: again")) ? true : undefined, "a later compaction runs")
  })

  test("a compaction asked before a daemon restart runs at the conversation's next rest after it is adopted again", async () => {
    const { host, writer, directory } = await world()
    const release = join(fixtureDirectory("tend-self-compaction-"), "release")
    const program = piProgram("fake-pi-linger", "--turn-release", release)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Self compaction", program, prompt: { message: "prior context", voice: PERSON } })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "initial settle")
    await host.prompt(id, { delivery: "queue", recall: null, message: "linger" }, PERSON)
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the lingering turn")
    await host.compactAtTurnEnd(id, "kept across the restart")
    for (const entry of worlds.splice(0)) {
      await entry.host.stop()
      await entry.writer.close()
      await entry.runtime.dispose()
    }
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "automatic", then: "continue", program })
    await until(() => compactionNotes(rebooted.host, id).some(text => text.includes("Kept as asked: kept across the restart")) ? true : undefined, "the compaction after the restart")
    await until(() => userTexts(rebooted.host, id).some(text => text.includes("Tend compacted your conversation as you asked.") && text.includes("kept across the restart")) ? true : undefined, "the carry-on turn")
  })
})

const filesUnder = (root: string): string[] => {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(root, entry.name)) : [join(root, entry.name)],
  )
}

describe("configured agent launch storage", () => {
  test("a derived secret reaches the child in memory but never the document, the session files or the logs", async () => {
    const secret = "canary-provider-key-3f9a2c"
    const launches: ChildSpawn[] = []
    const logs: string[] = []
    const report: Report = (message: string, detail?: unknown) => { logs.push(`${message} ${String(detail)}`) }
    TEST_ENVIRONMENT.TEND_CANARY_INHERITED = secret
    try {
      const base = fakeAgent()
      const program: AgentProgram = {
        ...base,
        command: (input) => {
          const derived = base.command(input)
          const inherited = input.environment?.TEND_CANARY_INHERITED
          if (inherited === undefined) throw new Error("the daemon did not hand the inherited environment")
          return { ...derived, args: [...derived.args, "--provider-token", inherited], env: { PROVIDER_API_KEY: inherited } }
        },
      }
      const { host, writer, directory } = await world({ report, spawnProcess: spawnCapturing((input) => launches.push(input)) })
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Secret keeper", program, env: { SELECTED: "authored" } })

      expect(launches[0]!.env!.PROVIDER_API_KEY).toBe(secret)
      expect(launches[0]!.args).toContain(secret)
      expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "authored" } })
      expect(JSON.stringify(writer.current())).not.toContain(secret)
      expect(readFileSync(join(directory, "state-document.json"), "utf8")).not.toContain(secret)
      for (const path of filesUnder(directory)) {
        expect(readFileSync(path, "utf8")).not.toContain(secret)
      }
      expect(logs.join("\n")).not.toContain(secret)
      await host.rest(id, "person")
    } finally {
      delete TEST_ENVIRONMENT.TEND_CANARY_INHERITED
    }
  })

  test("a launch runs on the launch environment as it was bound, so a later TEST_ENVIRONMENT change cannot reach the child", async () => {
    const launches: ChildSpawn[] = []
    const previous = TEST_ENVIRONMENT.TEND_SNAPSHOT
    TEST_ENVIRONMENT.TEND_SNAPSHOT = "captured"
    const { host, writer } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    try {
      const program: AgentProgram = {
        ...fakeProgram,
        command: (input) => {
          TEST_ENVIRONMENT.TEND_SNAPSHOT = "mutated-in-command"
          return fakeProgram.command(input)
        },
      }
      const pending = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Snapshot", program })
      TEST_ENVIRONMENT.TEND_SNAPSHOT = "mutated-after-call"
      const { id } = await pending
      expect(launches[0]!.env!.TEND_SNAPSHOT).toBe("captured")
      await host.rest(id, "person")
    } finally {
      if (previous === undefined) delete TEST_ENVIRONMENT.TEND_SNAPSHOT
      else TEST_ENVIRONMENT.TEND_SNAPSHOT = previous
    }
  })

  test("the adapter derives its configuration from the captured base, so a caller HOME override is respected", async () => {
    const launches: ChildSpawn[] = []
    const previous = TEST_ENVIRONMENT.HOME
    TEST_ENVIRONMENT.HOME = "/daemon/home"
    const { host } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    try {
      const program: AgentProgram = {
        ...fakeProgram,
        command: (input) => {
          const derived = fakeProgram.command(input)
          return { ...derived, env: { ...derived.env, PROVIDER_CONFIG: `${input.environment!.HOME}/.config/provider` } }
        },
      }
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Caller home", program, env: { HOME: "/caller/home" } })
      expect(launches[0]!.env!.PROVIDER_CONFIG).toBe("/caller/home/.config/provider")
      expect(launches[0]!.env!.HOME).toBe("/caller/home")
      await host.rest(id, "person")
    } finally {
      if (previous === undefined) delete TEST_ENVIRONMENT.HOME
      else TEST_ENVIRONMENT.HOME = previous
    }
  })

  test("the final environment follows one precedence: inherited, derived, authored, PATH policy, then the Tend credential", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer, directory } = await world({ adapterBin: true, spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const program: AgentProgram = {
      ...fakeProgram,
      command: (input) => ({
        ...fakeProgram.command(input),
        env: { PATH: "/program/bin", HOME: "/program/home", TEND_SOCKET: "/spoofed.sock", TEND_SESSION_TOKEN: "spoofed-token" },
      }),
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Precedence", program, env: { PATH: dirname(process.execPath), HOME: "/authored/home" } })
    const env = launches[0]!.env!
    expect(env.PATH).toBe(`${join(directory, "adapter-bin")}:${dirname(process.execPath)}`)
    expect(env.TEND_PI_PARENT_PATH).toBe(dirname(process.execPath))
    expect(env.HOME).toBe("/authored/home")
    expect(env.TEND_SOCKET).toBe(join(directory, "daemon.sock"))
    expect(env.TEND_SESSION_TOKEN).toBe(recordOf(writer, id)!.token)
    await host.rest(id, "person")
  })

  test("a worn account's home reaches the child beneath the author's env, the launch wears the recorded model and effort, and a revive wears all three again", async () => {
    const launches: ChildSpawn[] = []
    const commands: Array<{ wear: unknown; home: string | undefined }> = []
    const accounts = {
      overlayOf: async (program: string, account?: string): Promise<Record<string, string>> =>
        account === undefined ? {} : { ACCOUNT_HOME: `/accounts/${program}/${account}`, SHARED: "account" },
    }
    const policy: ConversationPolicy = {
      accounts: { ...accounts, markExhausted: async () => {}, clearExhausted: async () => {}, exhaustedAt: () => [], availabilityOf: () => [], has: () => true, wornAccountOf: (_program: string, account: string | undefined) => account },
      programOf: () => undefined, modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
      strategies: () => [],
      signedOut: async () => {},
      catalogModelOf: async () => undefined,
    }
    const { host, writer } = await world({ policy, spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const program: AgentProgram = {
      ...fakeProgram,
      command: (input) => {
        commands.push({ wear: input.wear, home: input.environment?.ACCOUNT_HOME })
        return fakeProgram.command(input)
      },
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Work account",
      program,
      account: "work",
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
      env: { SHARED: "authored" },
    })
    expect(launches[0]!.env!.ACCOUNT_HOME).toBe("/accounts/fake-pi/work")
    expect(launches[0]!.env!.SHARED).toBe("authored")
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.configured).toEqual({ model: { provider: "fake", modelId: "fancy" }, thinkingLevel: "low", account: "work" })
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program })
    expect(launches[1]!.env!.ACCOUNT_HOME).toBe("/accounts/fake-pi/work")
    expect(launches[1]!.env!.SHARED).toBe("authored")
    const worn = { wear: { model: "fancy", effort: "low" }, home: "/accounts/fake-pi/work" }
    expect(commands).toEqual([worn, worn])
    await host.rest(id, "person")
  })

  test("a PRs spawn naming pi lands on tend-prs: the ladder serving the station names the key tag, and Pi launches with LITELLM_KEY_TAG=tend-prs", async () => {
    const launches: ChildSpawn[] = []
    const policy: ConversationPolicy = {
      accounts: {
        overlayOf: async (_program: string, account?: string): Promise<Record<string, string>> => account === undefined || account === "own" ? {} : { LITELLM_KEY_TAG: account },
        markExhausted: async () => {}, clearExhausted: async () => {}, exhaustedAt: () => [], availabilityOf: () => [], has: () => true, wornAccountOf: (_program: string, account: string | undefined) => account,
      },
      programOf: (_stationId, programId) => programId === fakeProgram.id ? fakeProgram : undefined, modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
      strategies: () => [],
      signedOut: async () => {},
      catalogModelOf: async () => undefined,
    }
    const { host, writer, runtime, directory } = await world({ policy, spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: fakeProgram.id }),
      agentProgram: () => fakeProgram,
      agentPrograms: () => [fakeProgram],
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    const rules = { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, { ...document.stations[0]!, id: "prs", title: "PRs", sessions: [] }],
      agents: { ladders: {
        workers: { rungs: [{ program: "claude-code", account: "work" }, { program: fakeProgram.id, account: "tend-base" }], rules, stations: ["workers"] },
        prs: { rungs: [{ program: fakeProgram.id, account: "tend-prs" }], rules, stations: ["prs"] },
      } },
    }))
    const { id } = await sessions.userVerbs().spawnInto("prs", { displayName: "Lock keeper", conversation: { keepAlive: false, program: fakeProgram.id } })
    expect(launches[0]!.env!.LITELLM_KEY_TAG).toBe("tend-prs")
    expect(runOf(writer, id).configured).toMatchObject({ account: "tend-prs" })
    await host.rest(id, "person")
  })

  test("configuring effort on a program that wears it on relaunch relaunches the conversation wearing the new effort", async () => {
    const commands: unknown[] = []
    const base = fakeAgent({ executable: process.execPath })
    const program: AgentProgram = {
      ...base,
      effort: { kind: "relaunch", levels: ["low", "high"] },
      command: (input) => {
        commands.push(input.wear)
        return base.command(input)
      },
    }
    const policy: ConversationPolicy = {
      accounts: { overlayOf: async () => ({}), markExhausted: async () => {}, clearExhausted: async () => {}, exhaustedAt: () => [], availabilityOf: () => [], has: () => true, wornAccountOf: (_program: string, account: string | undefined) => account },
      programOf: (_stationId, programId) => programId === program.id ? program : undefined, modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
      strategies: () => [],
      signedOut: async () => {},
      catalogModelOf: async () => undefined,
    }
    const { host, writer } = await world({ policy })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Launch effort", program, thinkingLevel: "low" })
    await until(() => runOf(writer, id).summary.status === "idle" ? true : undefined, "the launch settle")
    expect(commands).toEqual([{ effort: "low" }])
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.configured).toEqual({ thinkingLevel: "low" })
    expect(summarizeConversation(host.transcript(id)!).thinkingLevel).toBe("low")
    await host.configure(id, { setting: "effort", value: "high" })
    expect(commands.at(-1)).toEqual({ effort: "high" })
    expect(runOf(writer, id).configured).toEqual({ thinkingLevel: "high" })
    expect(summarizeConversation(host.transcript(id)!).thinkingLevel).toBe("high")
    await host.rest(id, "person")
  })

  test("configuring effort on a program that names no effort refuses in its own words", async () => {
    const { host } = await world()
    const program: AgentProgram = { ...fakeProgram, effort: { kind: "none" } }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "No effort", program })
    await expect(host.configure(id, { setting: "effort", value: "high" })).rejects.toThrow(/has no effort setting/)
    await host.rest(id, "person")
  })

  test("a daemon without accounts refuses a named account before anything launches", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Nowhere", program: fakeProgram, account: "work" })).rejects.toThrow(/keeps no agent accounts/)
    expect(launches).toEqual([])
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })

  test("a legacy raw record keeps its recorded environment across a revive and never gains a newly derived secret", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer, directory } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const id = "sess-legacy"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true, mode: 0o700 })
    const sessionFile = join(stateDir, "session.jsonl")
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? {
              ...station,
              sessions: [{
                id,
                callsign: `called-${id}`,
                identityRevision: 0,
                displayName: "Legacy",
                alive: false,
                machine: "local",
                terminal: "fake-pi",
                terminalSessionId: null,
                token: "legacy-token",
                launch: { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile], env: { PROGRAM_HOME: "/old/home" } },
                card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
              }],
            }
          : station,
      ),
    }))
    const source = "---\nname: legacy-own\ndescription: Read first.\n---\nFrom the matching program.\n"
    const program: AgentProgram = {
      ...fakeProgram,
      skills: { "legacy-own": source },
      command: (input) => {
        if (!input.skills?.names.includes("legacy-own")) throw new Error("The command did not receive the program skill.")
        return { ...fakeProgram.command(input), env: { PROGRAM_HOME: "/derived/home", NEW_SECRET: "derived-secret" } }
      },
      transport: {
        ...fakeProgram.transport,
        encode: (request, station) => {
          if (!station.skills?.names.includes("legacy-own")) throw new Error("The transport did not receive the program skill.")
          return fakeProgram.transport.encode(request, station)
        },
      },
    }
    await host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(writer, id).skills).toEqual({ "legacy-own": createHash("sha256").update(source).digest("hex") })
    expect(await Bun.file(join(stateDir, "tend-skills", "skills", "legacy-own", "SKILL.md")).text()).toBe(source)
    const record = recordOf(writer, id)!
    expect(record.launch).toEqual({ executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile], env: { PROGRAM_HOME: "/old/home" } })
    expect(JSON.stringify(record)).not.toContain("derived-secret")
    expect(launches.at(-1)!.env!.PROGRAM_HOME).toBe("/old/home")
    expect(launches.at(-1)!.env!.NEW_SECRET).toBe("derived-secret")
    await host.rest(id, "person")
  })

  test("a missing or mismatched adapter refuses before any mutation, and a restored adapter retries the same record", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resumable", program: fakeProgram, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.draft(id, "half a thought")
    await host.rest(id, "person")
    const resting = recordOf(writer, id)!
    const launch = resting.launch
    const run = runOf(writer, id)
    const history = JSON.stringify(await host.readRestingTranscript(run, piTransport()))

    await expect(host.revive(id, { by: "person", then: "continue" })).rejects.toThrow(/configured program unavailable; restore its station\/adapter to resume/)
    const refused = recordOf(writer, id)!
    expect(refused.alive).toBe(false)
    expect(refused.token).toBe(resting.token)
    expect(refused.launch).toEqual(launch)
    expect(runOf(writer, id).summary.epoch).toBe(run.summary.epoch)
    expect(runOf(writer, id).draft).toBe("half a thought")
    expect(runOf(writer, id).resume).toEqual(run.resume)
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), piTransport()))).toBe(history)

    await expect(host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, id: "another-program" } })).rejects.toThrow(/unavailable/)
    expect(recordOf(writer, id)!.alive).toBe(false)

    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(host.transcript(id)?.draft).toBe("half a thought")
    expect(said(host, id)).toContain("You said: remember me")
    await host.rest(id, "person")
  })

  test("a caller's later mutation of the supplied env cannot change what was recorded or what the child got", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const enved: Record<string, string> = { SELECTED: "authored" }
    const program: AgentProgram = {
      ...fakeProgram,
      command: (input) => {
        enved.SELECTED = "mutated-by-command"
        enved.INJECTED = "mutated-by-command"
        const derived = fakeProgram.command(input)
        return { ...derived, args: [...derived.args, `--selected=${input.environment!.SELECTED!}`] }
      },
    }
    const pending = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Frozen env", program, env: enved })
    enved.SELECTED = "mutated-by-caller"
    const { id } = await pending
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "authored" } })
    expect(launches[0]!.args).toContain("--selected=authored")
    expect(launches[0]!.env!.SELECTED).toBe("authored")
    expect(launches[0]!.env!.INJECTED).toBeUndefined()
    await host.rest(id, "person")
  })

  test("a launch runs on the launch environment's PATH, and a derived PATH outranks it", async () => {
    const launches: ChildSpawn[] = []
    const bunDirectory = dirname(process.execPath)
    const { host, writer, directory } = await world({
      adapterBin: true,
      launchPath: `${bunDirectory}:/launch/bin`,
      spawnProcess: spawnCapturing((input) => launches.push(input)),
    })
    const bin = join(directory, "adapter-bin")
    const launched = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Launch path", program: fakeProgram })
    expect(launches[0]!.env!.PATH).toBe(`${bin}:${bunDirectory}:/launch/bin`)
    expect(launches[0]!.env!.TEND_PI_PARENT_PATH).toBe(`${bunDirectory}:/launch/bin`)
    expect(launches[0]!.env!.TEND_SOCKET).toBe(join(directory, "daemon.sock"))
    expect(launches[0]!.env!.TEND_SESSION_TOKEN).toBe(recordOf(writer, launched.id)!.token)
    const derived: AgentProgram = { ...fakeProgram, command: (input) => ({ ...fakeProgram.command(input), env: { PATH: `${bunDirectory}:/derived/bin` } }) }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Derived path", program: derived })
    expect(launches.at(-1)!.env!.PATH).toBe(`${bin}:${bunDirectory}:/derived/bin`)
    expect(launches.at(-1)!.env!.TEND_PI_PARENT_PATH).toBe(`${bunDirectory}:/derived/bin`)
    await host.rest(id, "person")
  })

  test("a configured conversation's derived secret rides neither the archive nor a restored revive", async () => {
    const secret = "canary-archive-key-77b1"
    const launches: ChildSpawn[] = []
    const logs: string[] = []
    const report: Report = (message: string, detail?: unknown) => { logs.push(`${message} ${String(detail)}`) }
    TEST_ENVIRONMENT.TEND_ARCHIVE_CANARY = secret
    try {
      const base = fakeAgent()
      const program: AgentProgram = {
        ...base,
        command: (input) => {
          const derived = base.command(input)
          const inherited = input.environment!.TEND_ARCHIVE_CANARY!
          return { ...derived, args: [...derived.args, "--token", inherited], env: { ARCHIVE_KEY: inherited } }
        },
      }
      const { host, writer, directory } = await world({ report, spawnProcess: spawnCapturing((input) => launches.push(input)) })
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Archive canary", program })
      await host.rest(id, "person")
      await writer.write((document) => {
        const station = document.stations.find((candidate) => candidate.id === "workers")!
        const session = station.sessions.find((candidate) => candidate.id === id)!
        return {
          ...document,
          stations: document.stations.map((candidate) => candidate.id === "workers" ? { ...candidate, sessions: candidate.sessions.filter((candidate) => candidate.id !== id) } : candidate),
          archived: [...document.archived, { stationId: "workers", session }],
        }
      })
      expect(JSON.stringify(writer.current())).not.toContain(secret)
      await writer.write((document) => {
        const entry = document.archived.find((candidate) => candidate.session.id === id)!
        return {
          ...document,
          stations: document.stations.map((candidate) => candidate.id === "workers" ? { ...candidate, sessions: [...candidate.sessions, { ...entry.session, alive: false }] } : candidate),
          archived: document.archived.filter((candidate) => candidate.session.id !== id),
        }
      })
      const restored = recordOf(writer, id)!
      expect(restored.alive).toBe(false)
      expect(restored.launch).toEqual({ kind: "configured-agent", skills: {} })
      await host.revive(id, { by: "person", then: "continue", program })
      expect(launches.at(-1)!.env!.ARCHIVE_KEY).toBe(secret)
      expect(JSON.stringify(writer.current())).not.toContain(secret)
      for (const path of filesUnder(directory)) {
        expect(readFileSync(path, "utf8")).not.toContain(secret)
      }
      expect(logs.join("\n")).not.toContain(secret)
      await host.rest(id, "person")
    } finally {
      delete TEST_ENVIRONMENT.TEND_ARCHIVE_CANARY
    }
  })
})

describe("legacy launch storage", () => {
  test("a legacy revive hands the adapter the recorded environment over the ambient one", async () => {
    const launches: ChildSpawn[] = []
    const logs: string[] = []
    const seen: Readonly<Record<string, string>>[] = []
    const report: Report = (message: string, detail?: unknown) => { logs.push(`${message} ${String(detail)}`) }
    const previousHome = TEST_ENVIRONMENT.HOME
    const previousConfig = TEST_ENVIRONMENT.TEND_LEGACY_CONFIG
    TEST_ENVIRONMENT.HOME = "/ambient/home"
    TEST_ENVIRONMENT.TEND_LEGACY_CONFIG = "/ambient/config"
    try {
      const { host, writer, directory } = await world({ report, spawnProcess: spawnCapturing((input) => launches.push(input)) })
      const id = "sess-legacy-derived-env"
      const stateDir = join(directory, "conversations", id)
      mkdirSync(stateDir, { recursive: true })
      const recorded = {
        executable: "bun",
        args: [FAKE_PI, "--mode", "rpc", "--session", join(stateDir, "session.jsonl")],
        env: { HOME: "/stored/home", TEND_LEGACY_CONFIG: "/stored/config" },
      }
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => station.id === "workers"
          ? {
              ...station,
              sessions: [{
                id,
                callsign: `called-${id}`,
                identityRevision: 0,
                displayName: "Legacy derived env",
                alive: false,
                machine: "local",
                terminal: "fake-pi",
                terminalSessionId: null,
                token: "legacy-token",
                launch: recorded,
                card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
              }],
            }
          : station),
      }))
      const program: AgentProgram = {
        ...fakeProgram,
        command: (input) => {
          const environment = input.environment!
          seen.push(environment)
          const derived = fakeProgram.command(input)
          return {
            ...derived,
            args: [...derived.args, `--home=${environment.HOME}`, `--config=${environment.TEND_LEGACY_CONFIG}`, `--canary=derived-canary:${environment.HOME}:${environment.TEND_LEGACY_CONFIG}`],
            env: {
              DERIVED_HOME: environment.HOME,
              DERIVED_CONFIG: environment.TEND_LEGACY_CONFIG,
              DERIVED_CANARY: `derived-canary:${environment.HOME}:${environment.TEND_LEGACY_CONFIG}`,
            },
          }
        },
      }
      await host.revive(id, { by: "person", then: "continue", program })
      expect(seen[0]!.HOME).toBe("/stored/home")
      expect(seen[0]!.TEND_LEGACY_CONFIG).toBe("/stored/config")
      expect(Object.isFrozen(seen[0])).toBe(true)
      expect(seen[0]).not.toBe(recorded.env)
      expect(seen[0]).not.toBe(TEST_ENVIRONMENT)
      const child = launches.at(-1)!
      expect(child.args).toContain("--home=/stored/home")
      expect(child.args).toContain("--config=/stored/config")
      expect(child.env!.HOME).toBe("/stored/home")
      expect(child.env!.DERIVED_HOME).toBe("/stored/home")
      expect(child.env!.DERIVED_CONFIG).toBe("/stored/config")
      const derivedCanary = child.env!.DERIVED_CANARY!
      expect(derivedCanary).toBe("derived-canary:/stored/home:/stored/config")
      expect(child.args).toContain(`--canary=${derivedCanary}`)
      expect(JSON.stringify(recordOf(writer, id)!.launch)).toBe(JSON.stringify(recorded))
      expect(JSON.stringify(writer.current())).not.toContain(derivedCanary)
      expect(readFileSync(join(directory, "state-document.json"), "utf8")).not.toContain(derivedCanary)
      for (const path of filesUnder(directory)) {
        expect(readFileSync(path, "utf8")).not.toContain(derivedCanary)
      }
      expect(logs.join("\n")).not.toContain(derivedCanary)
      await host.rest(id, "person")
    } finally {
      if (previousHome === undefined) delete TEST_ENVIRONMENT.HOME
      else TEST_ENVIRONMENT.HOME = previousHome
      if (previousConfig === undefined) delete TEST_ENVIRONMENT.TEND_LEGACY_CONFIG
      else TEST_ENVIRONMENT.TEND_LEGACY_CONFIG = previousConfig
    }
  })

  const MAIN_PI_SESSION = [
    { type: "session", version: 3, id: "0f0f0f0f-0000-4000-8000-000000000000", timestamp: "2026-08-19T16:56:28.250Z", cwd: "/work" },
    { type: "model_change", id: "a1a1a1a1", parentId: null, timestamp: "2026-08-19T16:56:29.028Z", provider: "openai-codex", modelId: "gpt-5.6-terra" },
    { type: "message", id: "a1b2c3d4", parentId: "a1a1a1a1", timestamp: "2026-08-19T16:56:29.035Z", message: { role: "user", content: [{ type: "text", text: "imported question about the shelf" }], timestamp: 1787158589032 } },
    { type: "message", id: "b2c3d4e5", parentId: "a1b2c3d4", timestamp: "2026-08-19T16:56:30.794Z", message: { role: "assistant", content: [{ type: "text", text: "imported answer: the shelf holds three books" }], api: "openai-codex-responses", provider: "openai-codex", model: "gpt-5.6-terra", stopReason: "stop", timestamp: 1787158590794 } },
  ].map(line => JSON.stringify(line)).join("\n") + "\n"

  const mainPiRecord = async (directory: string, id: string, cwd: string) => {
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true, mode: 0o700 })
    const source = pi({ executable: FAKE_PI_BIN })
    const legacyFiles = {
      "tend-board.md": "---\nname: tend-board\ndescription: Historical Pi board instructions.\n---\nUse the board tools.\n",
      "tend-pairing.md": "---\nname: tend-pairing\ndescription: Historical Pi pairing instructions.\n---\nFollow the person's lead.\n",
    }
    const prepared = await prepareLaunchFiles(conversations, id, legacyFiles, syncOwnerDirectory)
    const sessionFile = join(conversations, `${id}.jsonl`)
    writeFileSync(sessionFile, MAIN_PI_SESSION)
    const launch = {
      executable: FAKE_PI_BIN,
      args: ["--mode", "rpc", "--session", sessionFile, "--skill", prepared.files!["tend-board.md"]!, "--skill", prepared.files!["tend-pairing.md"]!],
      cwd,
      env: { TEND_PI_GUIDANCE_SUPPLIED: "1", AUTHORED_FLAG: "kept" },
    }
    const record = {
      id,
      callsign: `called-${id}`,
      identityRevision: 0,
      displayName: "Main's pi",
      alive: false,
      machine: "local",
      terminal: "pi",
      terminalSessionId: null,
      token: "legacy-token",
      launch,
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile, files: prepared.manifest, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
    }
    return { source, sessionFile, launch, record }
  }

  test("a raw pi record as main wrote it switches at rest: configured launch with its cwd and authored env only, history carried, its file kept", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer, directory } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const id = "sess-legacy-main-pi"
    const cwd = realpathSync(fixtureDirectory("tend-legacy-cwd-"))
    const { source, sessionFile, record } = await mainPiRecord(directory, id, cwd)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [record] } : station),
    }))
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target, { source })

    const switched = recordOf(writer, id)!
    expect(switched.launch).toEqual({ kind: "configured-agent", skills: {}, cwd, env: { AUTHORED_FLAG: "kept" } })
    expect(switched.alive).toBe(true)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.sessionFile).toBeUndefined()
    expect(dirname(run.stateDir!)).toBe(join(directory, "conversations"))
    expect(await carriedText(writer, id)).toContain("imported question about the shelf")
    expect(notesOf(host.transcript(id)?.items)).toEqual(["Switched from Pi to fake-b. fake-b gets this conversation's earlier history with your next message."])
    expect(readFileSync(sessionFile, "utf8")).toBe(MAIN_PI_SESSION)
    const child = launches.at(-1)!
    expect(child.cwd).toBe(cwd)
    expect(child.env!.AUTHORED_FLAG).toBe("kept")
    expect(child.env!.TEND_PI_GUIDANCE_SUPPLIED).toBeUndefined()
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "continue from main" }, PERSON), "continue from main")
    expect(handedOf(run.stateDir!)).toContain("imported answer: the shelf holds three books")
    await host.rest(id, "person")
  })

  test("a raw record whose program is not at hand switches live with its env kept whole, and the note says so", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-legacy-unmatched"
    const cwd = realpathSync(fixtureDirectory("tend-legacy-cwd-"))
    const { source, record, launch } = await mainPiRecord(directory, id, cwd)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [record] } : station),
    }))
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: source })
    await host.revive(id, { by: "person", then: "continue" })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("imported answer") ? true : undefined, "the verbatim revive")
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd, env: launch.env })
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "Switched from pi to fake-b. fake-b gets this conversation's earlier history with your next message. The source's launch settings could not be told apart from its program's; they were kept.",
    ])
    expect(await carriedText(writer, id)).toContain("imported question about the shelf")
    await host.rest(id, "person")
  })

  test("the recorded raw launch runs verbatim when the adapter is not at hand", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer, directory } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const id = "sess-legacy-fallback"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    const recorded = { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", join(stateDir, "session.jsonl")], env: { PROGRAM_HOME: "/old/home" } }
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Legacy fallback",
              alive: false,
              machine: "local",
              terminal: "fake-pi",
              terminalSessionId: null,
              token: "legacy-token",
              launch: recorded,
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
            }],
          }
        : station),
    }))
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    await host.revive(id, { by: "person", then: "continue" })
    const child = launches.at(-1)!
    expect(child.executable).toBe(recorded.executable)
    expect(child.args).toEqual(recorded.args)
    expect(child.env!.PROGRAM_HOME).toBe("/old/home")
    expect(recordOf(writer, id)!.launch).toEqual(recorded)
    await host.rest(id, "person")
  })

  test("a raw record revived by a program that now declares files writes them and records them", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-legacy-gained-files"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Legacy gained files",
              alive: false,
              machine: "local",
              terminal: "fake-pi",
              terminalSessionId: null,
              token: "legacy-token",
              launch: { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", join(stateDir, "session.jsonl")] },
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
            }],
          }
        : station),
    }))
    const seen: Array<string | undefined> = []
    const declaring = {
      ...fakeProgram,
      files: { "x.ts": "export const x = 1" },
      command: (input: Parameters<AgentProgram["command"]>[0]) => {
        seen.push(input.files?.["x.ts"])
        return fakeProgram.command(input)
      },
    }
    await host.revive(id, { by: "person", then: "continue", program: declaring })
    expect(await Bun.file(seen.at(-1)!).text()).toBe("export const x = 1")
    expect(Object.keys(runOf(writer, id).files ?? {})).toEqual(["x.ts"])
    await host.rest(id, "person")
  })
})

describe("forks through the reserved action", () => {
  test("a fork without the program at hand refuses before any provider request or write, and the record is intact", async () => {
    const encoded: string[] = []
    const { host, writer, directory, faults } = await world({ spawnProcess: spawnCapturing(() => {}) })
    const id = "sess-legacy-fork"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    const recorded = { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", join(stateDir, "session.jsonl")], env: { PROGRAM_HOME: "/old/home" } }
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Legacy fork",
              alive: false,
              machine: "local",
              terminal: "fake-pi",
              terminalSessionId: null,
              token: "legacy-token",
              launch: recorded,
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 }, resume: { sessionFile: "session.jsonl" } },
            }],
          }
        : station),
    }))
    const pi = piTransport()
    const program: AgentProgram = {
      ...fakeProgram,
      transport: { ...pi, encode: (request, station) => { encoded.push(request.kind); return pi.encode(request, station) } },
    }
    await host.revive(id, { by: "person", then: "continue", program })
    const beforeItems = JSON.stringify(host.transcript(id)?.items ?? [])
    const beforeRun = JSON.stringify(runOf(writer, id))
    const beforeLaunch = JSON.stringify(recordOf(writer, id)!.launch)
    const revisionBefore = writer.current().revision
    faults.write = async () => { throw new Error("the refused fork wrote the document") }
    faults.writeIfChanged = async () => { throw new Error("the refused fork wrote the document") }
    encoded.length = 0
    try {
      await expect(host.fork(id, "any-cursor")).rejects.toThrow(/not at hand/)
      expect(encoded).toEqual([])
      expect(writer.current().revision).toBe(revisionBefore)
    } finally {
      delete faults.write
      delete faults.writeIfChanged
    }
    expect(JSON.stringify(host.transcript(id)?.items ?? [])).toBe(beforeItems)
    expect(JSON.stringify(runOf(writer, id))).toBe(beforeRun)
    expect(JSON.stringify(recordOf(writer, id)!.launch)).toBe(beforeLaunch)
    await host.rest(id, "person")
  })
})

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const externalFakeProgram = (id: string, root: string): AgentProgramSpawn => {
  const base = fakeAgent()
  const namedFile = (resume: unknown, base0 = root): string => {
    const named = isPlainRecord(resume) && typeof resume.session === "string" ? resume.session : undefined
    const name = named?.slice(named.lastIndexOf("/") + 1)
    const usable = name !== undefined && name !== "" && name !== "." && name !== ".."
    return join(base0, usable ? name : "fake-agent.jsonl")
  }
  const transport: ConversationTransport = {
    ...base.transport,
    transcript: {
      file: (_stateDir, resume, roots) => namedFile(resume, roots?.[0]),
      select: base.transport.transcript!.select,
    },
  }
  return {
    ...base,
    id,
    transcriptRoots: () => [root],
    transport,
    command: (input) => {
      const derived = base.command(input)
      const args = [...derived.args]
      const at = args.indexOf("--session")
      if (at >= 0) args[at + 1] = namedFile(input.resume)
      return { ...derived, args }
    },
  }
}

const shiftingExternalFakeProgram = (id: string, rootOf: () => string): AgentProgramSpawn => {
  const base = fakeAgent()
  const namedFile = (resume: unknown, at = rootOf()): string => {
    const named = isPlainRecord(resume) && typeof resume.session === "string" ? resume.session : undefined
    const name = named?.slice(named.lastIndexOf("/") + 1)
    const usable = name !== undefined && name !== "" && name !== "." && name !== ".."
    return join(at, usable ? name : "fake-agent.jsonl")
  }
  const transport: ConversationTransport = {
    ...base.transport,
    transcript: {
      file: (_stateDir, resume, roots) => namedFile(resume, roots?.[0]),
      select: base.transport.transcript!.select,
    },
  }
  return {
    ...base,
    id,
    transcriptRoots: () => [rootOf()],
    transport,
    command: (input) => {
      const derived = base.command(input)
      const args = [...derived.args]
      const at = args.indexOf("--session")
      if (at >= 0) args[at + 1] = namedFile(input.resume)
      return { ...derived, args }
    },
  }
}

describe("transcript access", () => {
  test("an external root captured at spawn survives rest, reboot, and a later read", async () => {
    const { host, writer, directory } = await world()
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "External", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    const captured = runOf(writer, id).transcriptAccess
    expect(captured?.roots.some((root) => root.kind === "external")).toBe(true)

    await host.rest(id, "person")
    const resting = await host.readRestingTranscript(runOf(writer, id), program.transport)
    expect(JSON.stringify(resting)).toContain("You said: remember me")

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const after = runOf(rebooted.writer, id)
    expect(after.transcriptAccess).toEqual(captured)
    const rows = await rebooted.host.readRestingTranscript(after, program.transport)
    expect(JSON.stringify(rows)).toContain("You said: remember me")
  })

  test("a mutate of the record's epoch refuses the frozen grant instead of reading it", async () => {
    const { host, writer } = await world()
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Epoch", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.rest(id, "person")
    const run = runOf(writer, id)
    await expect(host.readRestingTranscript({ ...run, summary: { ...run.summary, epoch: run.summary.epoch + 5 } }, program.transport))
      .rejects.toMatchObject({ code: "resource-limit" })
  })

  test("a revive that fails after the durable write restores the prior authority at the resting epoch", async () => {
    const { host, writer } = await world()
    const external = fixtureDirectory("tend-external-")
    const base = externalFakeProgram("fake-agent-ext", external)
    let commands = 0
    const program: AgentProgramSpawn = {
      ...base,
      command: (input) => {
        commands += 1
        if (commands === 1) return base.command(input)
        return { executable: "/bin/sh", args: ["-c", "exit 3"] }
      },
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Revive", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    const prior = runOf(writer, id).transcriptAccess
    expect(prior).toBeDefined()

    await host.rest(id, "person")
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow()
    const after = runOf(writer, id)
    expect(after.summary.epoch).toBe(prior!.epoch + 1)
    expect(after.transcriptAccess).toEqual({ ...prior!, epoch: after.summary.epoch })
    expect(recordOf(writer, id)!.alive).toBe(false)
    const rows = await host.readRestingTranscript(after, program.transport)
    expect(JSON.stringify(rows)).toContain("You said: remember me")
  })

  test("an uncertain authority restoration is surfaced beside the revive failure", async () => {
    const { host, writer, faults } = await world()
    const rootA = fixtureDirectory("tend-external-a-")
    const rootB = fixtureDirectory("tend-external-b-")
    let current = rootA
    const program = shiftingExternalFakeProgram("fake-agent-shift-2", () => current)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Shift", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.rest(id, "person")
    current = rootB
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: station.sessions.map((session) => session.id === id
              ? mapConversationRun(session, (run) => ({
                  ...run,
                  configured: { model: { provider: "fake", modelId: "refused" } },
                }))
              : session),
          }
        : station),
    }))

    const writeIfChanged = writer.writeIfChanged.bind(writer)
    faults.writeIfChanged = async (change) => {
      const produced = change(writer.current())
      const resting = produced !== undefined && produced.stations
        .flatMap((station) => station.sessions)
        .some((session) => session.id === id && session.alive === false)
      if (resting) throw new Error("the authority write failed")
      return writeIfChanged(change)
    }
    let caught: unknown
    try {
      await host.revive(id, { by: "person", then: "continue", program })
    } catch (error) {
      caught = error
    } finally {
      delete faults.writeIfChanged
    }
    expect(caught).toBeInstanceOf(AggregateError)
    const failures = (caught as AggregateError).errors
    expect(String(failures[0])).toMatch(/refused its configuration/)
    expect(String(failures[1])).toContain("the authority write failed")
  })

  test("a revive whose start fails rests the session with why on its record and its board row, and the next revive that stands clears it (fern-lynx, 2026-10-17)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unstartable", program: fakeProgram, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.rest(id, "person")
    const configuredAs = (configured: ConversationRunRecord["configured"]) => writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id ? mapConversationRun(session, (run) => ({ ...run, configured })) : session),
      })),
    }))
    const rowOf = () => projectSnapshot(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!

    await configuredAs({ model: { provider: "fake", modelId: "refused" } })
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/refused its configuration/)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(runOf(writer, id).rest).toEqual({ kind: "failed-start", reason: "The revived conversation refused its configuration: no such model: refused." })
    expect(rowOf().conversation!.statusLine).toBe("Did not start: The revived conversation refused its configuration: no such model: refused.")

    await configuredAs({})
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(runOf(writer, id).rest).toEqual({ kind: "none" })
    expect(rowOf().conversation!.statusLine).toBeUndefined()
    await host.rest(id, "person")
  })

  test("a fork spawns a new session on its own roots, leaving the source grant and epoch unchanged", async () => {
    const { host, writer } = await world()
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Forker", program }, "first attempt")
    const point = await until(
      () => host.transcript(id)?.items.find((row) => row.item.role === "user" && row.cursor !== undefined),
      "the first fork point",
    )
    const before = runOf(writer, id).transcriptAccess
    expect(before).toBeDefined()

    const forked = await host.fork(id, point.cursor!, { program })
    expect(forked.id).toBeTruthy()
    const source = runOf(writer, id)
    expect(source.summary.epoch).toBe(1)
    expect(source.transcriptAccess).toEqual(before)
    const created = runOf(writer, forked.id!)
    expect(created.transcriptAccess).toBeDefined()
    expect(created.transcriptAccess!.epoch).toBe(1)
    expect(created.stateDir).not.toBe(source.stateDir)
    await host.rest(forked.id!, "person")
  })

  test("a malformed, filesystem-root, excessive or duplicate declaration refuses before the record or child", async () => {
    const { host, writer, directory } = await world()
    const external = fixtureDirectory("tend-external-")
    const declarations: readonly (() => readonly string[])[] = [
      () => ["relative/path"],
      () => ["/"],
      () => Array.from({ length: 9 }, (_, index) => `/tmp/tend-root-${String(index)}`),
      () => [external, external],
    ]
    for (const roots of declarations) {
      const program: AgentProgramSpawn = { ...fakeAgent(), transcriptRoots: roots }
      await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refused", program })).rejects.toThrow()
    }
    expect(writer.current().stations.flatMap((station) => station.sessions)).toEqual([])
    const conversations = join(directory, "conversations")
    expect(existsSync(conversations) ? readdirSync(conversations) : []).toEqual([])
  })

  test("the callback sees the exact frozen final environment and no later ambient mutation", async () => {
    const { host } = await world()
    const external = fixtureDirectory("tend-external-")
    const seen: TranscriptRootsInput[] = []
    const probe = fakeAgent()
    const program: AgentProgramSpawn = {
      ...probe,
      transcriptRoots: (input) => {
        TEST_ENVIRONMENT.TEND_ROOTS_PROBE = "from-callback"
        seen.push(input)
        return [external]
      },
      command: (input) => {
        TEST_ENVIRONMENT.TEND_ROOTS_PROBE = "from-command"
        return probe.command(input)
      },
    }
    try {
      await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Environment", program, env: { HOME: "/custom/home" } })
      const input = seen[0]!
      expect(input.environment.HOME).toBe("/custom/home")
      expect(input.environment.TEND_ROOTS_PROBE).toBeUndefined()
      expect(typeof input.environment.TEND_SESSION_TOKEN).toBe("string")
      expect(input.environment.TEND_SOCKET).toBeDefined()
      expect(Object.isFrozen(input.environment)).toBe(true)
    } finally {
      delete TEST_ENVIRONMENT.TEND_ROOTS_PROBE
    }
  })

  test("an external root is never traversed by archive deletion cleanup", async () => {
    const { host, writer } = await world()
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Sentinel", program, prompt: { message: "hello", voice: PERSON } })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the settle")
    const run = runOf(writer, id)
    const stateDir = run.stateDir!
    const sentinel = join(external, "sentinel.jsonl")
    writeFileSync(sentinel, "{}\n")

    await host.deleteArchived(id, run)
    expect(existsSync(sentinel)).toBe(true)
    expect(existsSync(stateDir)).toBe(false)
  })

  test("a legacy revive without its adapter preserves the standing grant and its history", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer, directory } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const external = fixtureDirectory("tend-external-")
    const base = externalFakeProgram("fake-agent-ext", external)
    let rootsCalls = 0
    const program: AgentProgramSpawn = {
      ...base,
      transcriptRoots: (input) => {
        rootsCalls += 1
        return base.transcriptRoots!(input)
      },
    }
    const primer = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, primer.id).includes("You said: remember me") ? true : undefined, "the primer settle")
    expect(rootsCalls).toBe(1)
    await host.rest(primer.id, "person")

    const id = "sess-legacy-grant"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    const access = await captureTranscriptAccess({ stateDir, roots: [external], epoch: 1 })
    const script = join(directory, "fake-agent.mjs")
    writeFileSync(script, fakeAgent().files!["fake-agent.mjs"]!)
    const recorded = { executable: "bun", args: [script, "--session", join(external, "fake-agent.jsonl"), "--incarnation", testIds(0)()] }
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Legacy grant",
              alive: false,
              machine: "local",
              terminal: "fake-agent-ext",
              terminalSessionId: null,
              token: "legacy-token",
              launch: recorded,
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: {
                kind: "conversation" as const,
                keepAlive: false, rest: { kind: "none" as const },
                program: "fake-agent-ext",
                stateDir,
                resume: { session: join(external, "fake-agent.jsonl") },
                transcriptAccess: access,
                summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 },
              },
            }],
          }
        : station),
    }))
    const prior = runOf(writer, id)
    expect(prior.transcriptAccess?.roots.some((root) => root.kind === "external")).toBe(true)

    await host.revive(id, { by: "person", then: "continue" })
    const after = runOf(writer, id)
    expect(rootsCalls).toBe(1)
    expect(recordOf(writer, id)!.launch).toEqual(recorded)
    expect(after.transcriptAccess?.roots).toEqual(prior.transcriptAccess!.roots)
    expect(after.transcriptAccess?.epoch).toBe(prior.transcriptAccess!.epoch + 1)
    expect(after.summary.epoch).toBe(prior.summary.epoch + 1)
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the live revive read")

    await host.rest(id, "person")
    const resting = await host.readRestingTranscript(runOf(writer, id), base.transport)
    expect(JSON.stringify(resting)).toContain("You said: remember me")

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const rebootedRun = runOf(rebooted.writer, id)
    expect(recordOf(rebooted.writer, id)!.launch).toEqual(recorded)
    expect(rebootedRun.transcriptAccess?.roots).toEqual(prior.transcriptAccess!.roots)
    const rebootedRows = await rebooted.host.readRestingTranscript(rebootedRun, base.transport)
    expect(JSON.stringify(rebootedRows)).toContain("You said: remember me")
  })

  test("a legacy revive keeps an absent grant absent and a mismatched adapter contributes nothing", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-legacy-no-grant"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    const recorded = { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", join(stateDir, "session.jsonl")], env: { PROGRAM_HOME: "/old/home" } }
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Legacy no grant",
              alive: false,
              machine: "local",
              terminal: "fake-pi",
              terminalSessionId: null,
              token: "legacy-token",
              launch: recorded,
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
            }],
          }
        : station),
    }))
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    await host.revive(id, { by: "person", then: "continue" })
    expect(runOf(writer, id).transcriptAccess).toBeUndefined()
    expect(recordOf(writer, id)!.launch).toEqual(recorded)
    await host.rest(id, "person")

    let rootsCalls = 0
    let commandCalls = 0
    const other = externalFakeProgram("other-program", fixtureDirectory("tend-external-other-"))
    const mismatched: AgentProgramSpawn = {
      ...other,
      transcriptRoots: (input) => {
        rootsCalls += 1
        return other.transcriptRoots!(input)
      },
      command: (input) => {
        commandCalls += 1
        return other.command(input)
      },
    }
    await host.revive(id, { by: "person", then: "continue", program: mismatched })
    expect(rootsCalls).toBe(0)
    expect(commandCalls).toBe(0)
    expect(runOf(writer, id).transcriptAccess).toBeUndefined()
    expect(recordOf(writer, id)!.launch).toEqual(recorded)
    await host.rest(id, "person")
  })

  test("a stale standing grant refuses the revive before any mutation", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer } = await world({ spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stale", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.rest(id, "person")
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: station.sessions.map((session) => session.id === id
              ? mapConversationRun(session, (run) => ({ ...run, summary: { ...run.summary, epoch: run.summary.epoch + 1 } }))
              : session),
          }
        : station),
    }))
    const stale = runOf(writer, id)
    expect(stale.transcriptAccess?.epoch).toBe(stale.summary.epoch - 1)
    const spawns = launches.length
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/another incarnation/)
    expect(launches.length).toBe(spawns)
    expect(runOf(writer, id)).toEqual(stale)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(host.transcript(id)).toBeUndefined()
    await host.rest(id, "person")
  })

  test("a failed fork leaves the source running and readable and cleans only the provisional session", async () => {
    const { host, writer, owner, faults } = await world()
    const external = fixtureDirectory("tend-external-")
    const program = externalFakeProgram("fake-agent-ext", external)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Fork failure", program }, "remember me")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    await host.configure(id, { setting: "model", value: "fake-2" })
    const second = await until(
      () => host.transcript(id)?.items.filter((row) => row.item.role === "user" && row.cursor !== undefined).at(-1),
      "the fork point",
    )
    const before = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, access: runOf(writer, id).transcriptAccess, launch: recordOf(writer, id)!.launch })
    faults.write = async () => { throw new Error("final fork writer refused") }
    try {
      await expect(host.fork(id, second.cursor!, { program })).rejects.toThrow(/final fork writer refused/)
    } finally {
      delete faults.write
    }
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, access: runOf(writer, id).transcriptAccess, launch: recordOf(writer, id)!.launch })).toBe(before)
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(host.transcript(id)).toBeDefined()
    expect(said(host, id)).toContain("You said: remember me")
    await host.rest(id, "person")
    await host.stop()
    expect(owner.activeChildren).toBe(0)
  })

  test("a failed revive restores the standing locator, resume and roots together", async () => {
    const { host, writer, directory, owner } = await world()
    const rootA = fixtureDirectory("tend-external-a-")
    const rootB = fixtureDirectory("tend-external-b-")
    let current = rootA
    let provisional = false
    const base = shiftingExternalFakeProgram("fake-agent-shift", () => current)
    const program: AgentProgramSpawn = {
      ...base,
      transport: {
        ...base.transport,
        decode: (frame, memo) => {
          const decoded = base.transport.decode(frame, memo)
          if (!provisional || !decoded.events.some((event) => event.kind === "described")) return decoded
          return { ...decoded, events: [...decoded.events, { kind: "resume" as const, resume: { session: join(rootB, "different.jsonl") } }] }
        },
      },
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Shift", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    const prior = runOf(writer, id)
    expect(prior.transcriptAccess?.roots.some((root) => root.kind === "external")).toBe(true)

    await host.rest(id, "person")
    current = rootB
    provisional = true
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: station.sessions.map((session) => session.id === id
              ? mapConversationRun(session, (run) => ({ ...run, configured: { model: { provider: "fake", modelId: "refused" } } }))
              : session),
          }
        : station),
    }))
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/refused its configuration/)
    const after = runOf(writer, id)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(after.summary.epoch).toBe(prior.summary.epoch + 1)
    expect(after.transcriptAccess).toEqual({ ...prior.transcriptAccess!, epoch: after.summary.epoch })
    expect(after.resume).toEqual(prior.resume)
    expect(JSON.stringify(after.transcriptAccess)).not.toContain(rootB)
    expect(host.transcript(id)).toBeUndefined()
    const rows = await host.readRestingTranscript(after, program.transport)
    expect(JSON.stringify(rows)).toContain("You said: remember me")

    await host.stop()
    expect(owner.activeChildren).toBe(0)
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const rebootedRun = runOf(rebooted.writer, id)
    expect(rebootedRun.resume).toEqual(prior.resume)
    const rebootedRows = await rebooted.host.readRestingTranscript(rebootedRun, program.transport)
    expect(JSON.stringify(rebootedRows)).toContain("You said: remember me")
  })

  test("a failed revive that relocated a legacy transcript keeps the moved history readable under the resting epoch", async () => {
    const { host, writer, directory, owner } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Relocated", program: fakeProgram, prompt: { message: "migration sentinel", voice: PERSON } })
    await until(() => said(host, id).includes("You said: migration sentinel") ? true : undefined, "the original settle")
    await host.rest(id, "person")
    const original = runOf(writer, id)
    const legacyFile = join(directory, "legacy-history.jsonl")
    writeFileSync(legacyFile, readFileSync(piSessionFileOf(original.stateDir!, original.resume)))
    const recorded = { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", legacyFile] }
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: station.sessions.map((session) => session.id === id
              ? {
                  ...session,
                  launch: recorded,
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "fake-pi",
                    sessionFile: legacyFile,
                    configured: { model: { provider: "fake", modelId: "refused" } },
                    summary: original.summary,
                  },
                }
              : session),
          }
        : station),
    }))

    const pi = piTransport()
    const program: AgentProgramSpawn = {
      ...fakeProgram,
      transport: {
        ...pi,
        encode: (request, station) => {
          if (request.kind === "configure") throw new Error("the probe refuses its configuration")
          return pi.encode(request, station)
        },
        decode: (frame, memo) => {
          const decoded = pi.decode(frame, memo)
          if (!decoded.events.some((event) => event.kind === "described")) return decoded
          return { ...decoded, events: [...decoded.events, { kind: "resume" as const, resume: { sessionFile: "different.jsonl" } }] }
        },
      },
    }
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/refused its configuration/)

    const after = runOf(writer, id)
    const movedFile = piSessionFileOf(after.stateDir!, undefined)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(after.resume).toBeUndefined()
    expect(existsSync(legacyFile)).toBe(false)
    expect(existsSync(movedFile)).toBe(true)
    expect(JSON.stringify(recordOf(writer, id)!.launch)).toContain(movedFile)
    expect(JSON.stringify(recordOf(writer, id)!.launch)).not.toContain(legacyFile)
    expect(host.transcript(id)).toBeUndefined()
    const resting = await host.readRestingTranscript(after, program.transport)
    expect(JSON.stringify(resting)).toContain("You said: migration sentinel")

    await host.stop()
    expect(owner.activeChildren).toBe(0)
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const rebootedRun = runOf(rebooted.writer, id)
    expect(rebootedRun.resume).toBeUndefined()
    expect(JSON.stringify(recordOf(rebooted.writer, id)!.launch)).toContain(movedFile)
    const rebootedRows = await rebooted.host.readRestingTranscript(rebootedRun, program.transport)
    expect(JSON.stringify(rebootedRows)).toContain("You said: migration sentinel")
  })
})

describe("the fourth program through the same host: Codex", () => {
  const FAKE_CODEX = new URL("../../../../tests/acceptance/agents/fake-codex", import.meta.url).pathname
  const program = codex({ executable: FAKE_CODEX })

  let previousHome: string | undefined
  let home = ""
  beforeEach(() => {
    previousHome = TEST_ENVIRONMENT.CODEX_HOME
    home = fixtureDirectory("tend-codex-home-")
    TEST_ENVIRONMENT.CODEX_HOME = home
  })
  afterEach(() => {
    if (previousHome === undefined) delete TEST_ENVIRONMENT.CODEX_HOME
    else TEST_ENVIRONMENT.CODEX_HOME = previousHome
  })

  const settledOnRecord = (host: ConversationHost, writer: StateWriter, id: string, text: string) =>
    until(() => {
      const summary = runOf(writer, id).summary
      return said(host, id).includes(text) && summary.status === "idle" && summary.revision === host.transcript(id)?.revision ? true : undefined
    }, `the settle saying ${JSON.stringify(text)}`)

  test("Continue resumes one manually stopped turn without a prompt, preserves the draft, and disappears after completion", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Continue", program, prompt: { message: "hello", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello")
    const offered = () => host.transcript(id)?.program.settings.some(setting => setting.id === "continue" && setting.kind === "action")
    expect(offered()).toBe(false)
    await expect(host.configure(id, { setting: "continue", value: null })).rejects.toThrow(/no manually interrupted turn/)
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    expect(offered()).toBe(false)
    await host.abort(id, "person")
    await settledOnRecord(host, writer, id, "Turn interrupted.")
    expect(offered()).toBe(true)
    await host.draft(id, "Unsent instructions")
    const before = host.transcript(id)!
    const attempts = await Promise.allSettled([
      host.configure(id, { setting: "continue", value: null }),
      host.configure(id, { setting: "continue", value: null }),
    ])
    expect(attempts.map(attempt => attempt.status)).toEqual(["fulfilled", "rejected"])
    await settledOnRecord(host, writer, id, "Continued.")
    const after = host.transcript(id)!
    expect(offered()).toBe(false)
    expect(after.epoch).toBe(before.epoch)
    expect(after.draft).toBe("Unsent instructions")
    expect(after.sent).toEqual(before.sent)
    expect(after.items.filter(row => row.item.role === "user")).toEqual(before.items.filter(row => row.item.role === "user"))
    await host.rest(id, "person")
    const resting = await host.readRestingTranscript(runOf(writer, id), program.transport)
    expect(resting.filter(row => row.item.role === "user")).toHaveLength(2)
  })

  test("spawns on the program's own home from the captured environment, names its thread and rollout as its resume, asks, is answered, is configured, rests and revives worn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Codex", program, prompt: { message: "hello codex", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello codex")
    const resume = await until(() => runOf(writer, id).resume as { threadId: string; rollout: string } | undefined, "the program's resume on the record")
    expect(resume).toEqual({ threadId: expect.stringMatching(/^thr_/), rollout: expect.stringMatching(/^sessions\/\d{4}\/\d{2}\/\d{2}\/rollout-.*\.jsonl$/) })
    const run = runOf(writer, id)
    const roots = intendedTranscriptRoots(run.transcriptAccess!, run.stateDir!)
    const file = program.transport.transcript!.file(run.stateDir!, resume, roots)
    expect(file.startsWith(join(await realpath(home), "sessions"))).toBe(true)
    expect(await Bun.file(file).exists()).toBe(true)
    expect(host.transcript(id)?.program.label).toBe("Codex")
    expect(runOf(writer, id).summary.model).toBe("gpt-5.3-codex")

    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the command approval")
    expect(ask).toMatchObject({ kind: "permission", title: "Run a command", message: "echo ask me now\n\nEcho the words" })
    expect(ask.options?.map(option => option.value)).toEqual(["accept", "acceptForSession", "decline"])
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting glance")
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(/takes one of its options/)
    await host.respond(id, ask.requestId, { kind: "choice", value: "accept" })
    await until(() => said(host, id).includes("You accepted it.") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the answered turn")
    const rows = await until(() => {
      const items = host.transcript(id)?.items ?? []
      const result = items.find(row => row.item.role === "tool")
      return result !== undefined ? items : undefined
    }, "the settle re-read from the thread")
    expect(rows.map(row => row.item.role)).toEqual(["user", "agent", "agent", "user", "agent", "tool", "agent"])

    await host.configure(id, { setting: "effort", value: "high" })
    expect(runOf(writer, id).configured).toEqual({ thinkingLevel: "high" })
    await expect(host.configure(id, { setting: "model", value: "no-such-model" })).rejects.toThrow(/Codex lists no model "no-such-model"/)
    await host.configure(id, { setting: "permissionMode", value: "never" })
    const approvals = await until(() => host.transcript(id)?.program.settings.find(setting => setting.id === "permissionMode"), "the reported approvals setting")
    expect(approvals).toMatchObject({ value: "never" })
    const sourceBefore = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })
    const userRows = host.transcript(id)!.items.filter(row => row.item.role === "user")
    const point = userRows[userRows.length - 1]!.cursor!
    const forked = await host.fork(id, point, { program })
    expect(forked.cancelled).toBe(false)
    expect(forked.text).toBe("ask me now")
    expect(forked.id).toBeTruthy()
    expect(forked.id).not.toBe(id)
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })).toBe(sourceBefore)
    const created = runOf(writer, forked.id!)
    expect(created.program).toBe("codex")
    expect(created.draft).toBe("ask me now")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect(created.handoff?.from).toBe("codex")
    expect((await carriedText(writer, forked.id!))).toContain("hello codex")
    expect((await carriedText(writer, forked.id!))).not.toContain("ask me now")
    const branched = await until(() => {
      const current = host.transcript(forked.id!)
      return current !== undefined && current.items.length > 0 ? current : undefined
    }, "the new session")
    expect(JSON.stringify(branched.items)).toContain("hello codex")
    expect(JSON.stringify(branched.items)).not.toContain("ask me now")
    await host.rest(forked.id!, "person")
    expect(runOf(writer, id).configured).toEqual({ thinkingLevel: "high", settings: { permissionMode: "never" } })

    await host.rest(id, "person")
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), program.transport))).toContain("You said: hello codex")
    await host.revive(id, { by: "person", then: "continue", program })
    expect(said(host, id)).toContain("You said: hello codex")
    expect(runOf(writer, id).summary.epoch).toBe(2)
    const wornEffort = await until(() => host.transcript(id)?.program.settings.find(setting => setting.id === "effort"), "the revived description")
    expect(wornEffort).toMatchObject({ value: "high" })
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await until(() => said(host, id).includes("You said: after the revive") ? true : undefined, "the revived turn")
    expect((runOf(writer, id).resume as { threadId: string }).threadId).toBe(resume.threadId)
  })

  test("a build that refuses initialize never stands", async () => {
    const { host } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: codex({ executable: FAKE_CODEX, args: ["--old"] }) }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: Method not found: initialize\)\.$/)
  })

  test("a build that answers the handshake and the models but lacks thread/start never stands: it does not speak the transport", async () => {
    const { host } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Threadless", program: codex({ executable: FAKE_CODEX, args: ["--threadless"] }) }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: Method not found: thread\/start\)\.$/)
  })

  test("a thread the program cannot resume refuses the revive in its words and keeps the thread for a retry", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost thread", program, prompt: { message: "hello", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello")
    const resume = await until(() => runOf(writer, id).resume as { threadId: string; rollout: string } | undefined, "the resume")
    const run = runOf(writer, id)
    const rollout = program.transport.transcript!.file(run.stateDir!, resume, intendedTranscriptRoots(run.transcriptAccess!, run.stateDir!))
    await host.rest(id, "person")
    const aside = `${rollout}-aside`
    renameSync(rollout, aside)
    expect(resume.threadId).toMatch(/^thr_[0-9a-f]+$/)
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(new RegExp(`^Codex could not resume its thread \\(Thread not found: ${resume.threadId}\\); the conversation was not revived and its thread is kept for the next try\\.$`))
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(runOf(writer, id).resume).toEqual(resume)
    renameSync(aside, rollout)
    await host.revive(id, { by: "person", then: "continue", program })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the resumed history")
    expect((runOf(writer, id).resume as { threadId: string }).threadId).toBe(resume.threadId)
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the retry" }, PERSON)
    await settledOnRecord(host, writer, id, "You said: after the retry")
  })

  test("a session runs on the program's own home from the captured environment, and a grouped question is answered leaf by leaf", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Codex home", program, prompt: { message: "hello home", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello home")
    const run = runOf(writer, id)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {} })
    expect(run.stateDir!.startsWith(home)).toBe(false)
    const resume = run.resume as { threadId: string; rollout: string }
    expect(resume.rollout.startsWith("sessions/")).toBe(true)
    const roots = intendedTranscriptRoots(run.transcriptAccess!, run.stateDir!)
    const file = program.transport.transcript!.file(run.stateDir!, resume, roots)
    expect(file.startsWith(join(await realpath(home), "sessions"))).toBe(true)
    expect(await Bun.file(file).exists()).toBe(true)
    expect(JSON.stringify(await host.readRestingTranscript(run, program.transport))).toContain("You said: hello home")

    await host.prompt(id, { delivery: "queue", recall: null, message: "write it down" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the grouped question")
    expect(ask.kind).toBe("questions")
    expect(ask.questions!.map(question => question.id)).toEqual(["words", "title"])
    await host.respond(id, ask.requestId, { kind: "answers", answers: [
      { questionId: "title", answer: { kind: "text", text: "its title" } },
      { questionId: "words", answer: { kind: "text", text: "a reply" } },
    ] })
    await until(() => said(host, id).includes("You wrote: a reply") ? true : undefined, "the answered group")
    await host.rest(id, "person")
  })
})

describe("the third program through the same host: Claude Code", () => {
  const FAKE_CLAUDE = new URL("../../../../tests/acceptance/agents/fake-claude", import.meta.url).pathname
  const program = claudeCode({ executable: FAKE_CLAUDE })
  const CLAUDE_CONFIG = temporary.createSync("tend-claude-config-")
  const priorClaudeConfigDir = TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
  beforeAll(() => { TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = CLAUDE_CONFIG })
  afterAll(() => {
    if (priorClaudeConfigDir === undefined) delete TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
    else TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = priorClaudeConfigDir
  })

  const transcriptFileOf = (writer: StateWriter, id: string): string => {
    const run = runOf(writer, id)
    const intended = run.transcriptAccess === undefined ? undefined : intendedTranscriptRoots(run.transcriptAccess, run.stateDir!)
    return program.transport.transcript!.file(run.stateDir!, run.resume, intended)
  }

  const settledOnRecord = (host: ConversationHost, writer: StateWriter, id: string, text: string) =>
    until(() => {
      const summary = runOf(writer, id).summary
      return said(host, id).includes(text) && summary.status === "idle" && summary.revision === host.transcript(id)?.revision ? true : undefined
    }, `the settle saying ${JSON.stringify(text)}`)

  test("Continue uses the shared fallback for Claude Code", async () => {
    const { host, writer } = await world()
    await assertFallbackContinuation(host, writer, program)
  })

  test("spawns on the captured home, is re-read from its own file at every settle, asks, is answered, is configured, rests and revives worn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    const resume = await until(() => runOf(writer, id).resume as { sessionId: string; cwd: string } | undefined, "the program's resume on the record")
    expect(resume).toEqual({ sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/), cwd: expect.any(String) })
    const file = transcriptFileOf(writer, id)
    expect(file.startsWith(join(await realpath(CLAUDE_CONFIG), "projects"))).toBe(true)
    expect(await Bun.file(file).exists()).toBe(true)
    expect(host.transcript(id)?.program.label).toBe("Claude Code")
    expect(runOf(writer, id).summary.model).toBe("Sonnet")

    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    expect(ask).toMatchObject({ kind: "permission", title: "Bash", message: "Echo the words" })
    expect(ask.options?.map(option => option.value)).toEqual(["allow", "allow-session", "allow-always", "deny"])
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting glance")
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(/takes one of its options/)
    await host.respond(id, ask.requestId, { kind: "choice", value: "allow" })
    await until(() => said(host, id).includes("You allowed it.") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the answered turn")
    const rows = await until(() => {
      const items = host.transcript(id)?.items ?? []
      const call = items.find(row => row.item.role === "agent" && row.item.parts.some(part => part.kind === "tool"))
      const part = call?.item.parts.find(part => part.kind === "tool")
      return part?.kind === "tool" && part.state === "done" ? items : undefined
    }, "the settle re-read from the program's file")
    expect(rows.map(row => row.item.role)).toEqual(["user", "agent", "user", "agent", "tool", "agent"])

    await host.configure(id, { setting: "permissionMode", value: "acceptEdits" })
    expect(runOf(writer, id).configured).toEqual({ settings: { permissionMode: "acceptEdits" } })
    await expect(host.configure(id, { setting: "model", value: "no-such-model" })).rejects.toThrow(/Model 'no-such-model' not found/)
    await host.configure(id, { setting: "permissionMode", value: "bypassPermissions" })
    expect(runOf(writer, id).configured).toEqual({ settings: { permissionMode: "bypassPermissions" } })
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("ask me now"))!.cursor!
    const sourceEpoch = runOf(writer, id).summary.epoch
    const forked = await host.fork(id, point, { program })
    expect(forked.cancelled).toBe(false)
    expect(forked.text).toBe("ask me now")
    expect(forked.id).toBeTruthy()
    expect(forked.id).not.toBe(id)
    expect(runOf(writer, id).summary.epoch).toBe(sourceEpoch)
    expect(runOf(writer, id).configured).toEqual({ settings: { permissionMode: "bypassPermissions" } })
    const created = runOf(writer, forked.id!)
    expect(created.draft).toBe("ask me now")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect((await carriedText(writer, forked.id!))).toContain("hello claude")
    expect((await carriedText(writer, forked.id!))).not.toContain("ask me now")
    const branched = await until(
      () => {
        const current = host.transcript(forked.id!)
        return current !== undefined && current.items.length > 0 ? current : undefined
      },
      "the branch",
    )
    expect(JSON.stringify(branched.items)).toContain("You said: hello claude")
    expect(JSON.stringify(branched.items)).not.toContain("You said: ask me now")
    await host.rest(forked.id!, "person")

    await host.rest(id, "person")
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), program.transport))).toContain("You said: hello claude")
    await host.revive(id, { by: "person", then: "continue", program })
    expect(said(host, id)).toContain("You said: hello claude")
    expect(runOf(writer, id).summary.epoch).toBe(2)
    const wornMode = await until(() => host.transcript(id)?.program.settings.find(setting => setting.id === "permissionMode"), "the revived description")
    expect(wornMode).toMatchObject({ value: "bypassPermissions" })
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await until(() => said(host, id).includes("You said: after the revive") ? true : undefined, "the revived turn")
    expect((runOf(writer, id).resume as { sessionId: string }).sessionId).toBe(resume.sessionId)
  })

  test("a build that refuses initialize never stands", async () => {
    const { host } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: claudeCode({ executable: FAKE_CLAUDE, args: ["--old"] }) }))
      .rejects.toThrow(/does not speak the transport/)
  })

  const glanceOf = (current: StateWriter, id: string) => projectSnapshot(current.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!

  const summariesWritten = (current: StateWriter, of: (sessionId: string) => boolean): { readonly seen: ConversationSummary[]; readonly stop: () => void } => {
    const seen: ConversationSummary[] = []
    const stop = current.subscribe((document) => {
      for (const record of document.stations.flatMap((station) => station.sessions)) {
        if (of(record.id) && record.run?.kind === "conversation" && record.run.summary !== seen[seen.length - 1]) seen.push(record.run.summary)
      }
    })
    return { seen, stop }
  }

  test("the glance wears the launch's effort from the first describe, and after a restart and a revive the facts the record last kept from the moment the child stands — until its first describe, when a launch naming no model shows none until the init (Brian, 2026-09-23)", async () => {
    const { host, writer, directory } = await world()
    const launched = claudeCode({ executable: FAKE_CLAUDE, effort: "high" })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude at high", program: launched, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    expect(runOf(writer, id).summary).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    expect(glanceOf(writer, id)).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    const bare = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude plain", program, prompt: { message: "hello plain", voice: PERSON } })
    await settledOnRecord(host, writer, bare.id, "You said: hello plain")
    expect(Object.hasOwn(runOf(writer, bare.id).summary, "thinkingLevel")).toBe(false)
    await host.rest(bare.id, "person")

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "exited", model: "Sonnet", thinkingLevel: "high" })

    const written = summariesWritten(rebooted.writer, (sessionId) => sessionId === id)
    await rebooted.host.revive(id, { by: "person", then: "continue", program: launched })
    written.stop()
    expect(written.seen[0]).toMatchObject({ status: "idle", epoch: 2, model: "Sonnet", thinkingLevel: "high" })
    const modelSetting = rebooted.host.transcript(id)!.program.settings.find(setting => setting.id === "model")
    expect(modelSetting?.kind === "choice" ? modelSetting.options.length : 0).toBeGreaterThan(0)
    expect(Object.hasOwn(modelSetting!, "value")).toBe(false)
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "idle", epoch: 2, thinkingLevel: "high" })
    expect(Object.hasOwn(runOf(rebooted.writer, id).summary, "model")).toBe(false)
    expect(glanceOf(rebooted.writer, id)).toMatchObject({ thinkingLevel: "high" })
    expect(Object.hasOwn(glanceOf(rebooted.writer, id), "model")).toBe(false)

    await rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await settledOnRecord(rebooted.host, rebooted.writer, id, "You said: after the revive")
    const namedSetting = rebooted.host.transcript(id)!.program.settings.find(setting => setting.id === "model")
    expect(namedSetting).toMatchObject({ kind: "choice", value: "sonnet" })
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    expect(glanceOf(rebooted.writer, id)).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    await rebooted.host.rest(id, "person")
  })

  test("a kept model does not outlive the launch that produced it: a record run on opus, revived by a launch naming no model, shows no model until the init names what runs (Brian, 2026-09-23: never a wrong one)", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude on opus", program: claudeCode({ executable: FAKE_CLAUDE, model: "opus" }), prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    expect(runOf(writer, id).summary).toMatchObject({ model: "Opus" })
    expect(runOf(writer, id).configured).toBeUndefined()
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "exited", model: "Opus" })

    await rebooted.host.revive(id, { by: "person", then: "continue", program })
    const modelSetting = rebooted.host.transcript(id)!.program.settings.find(setting => setting.id === "model")
    expect(modelSetting?.kind === "choice" ? modelSetting.options.length : 0).toBeGreaterThan(0)
    expect(Object.hasOwn(modelSetting!, "value")).toBe(false)
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "idle", epoch: 2 })
    expect(Object.hasOwn(runOf(rebooted.writer, id).summary, "model")).toBe(false)
    expect(Object.hasOwn(glanceOf(rebooted.writer, id), "model")).toBe(false)
    await rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await settledOnRecord(rebooted.host, rebooted.writer, id, "You said: after the revive")
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ model: "Sonnet" })
    expect(glanceOf(rebooted.writer, id)).toMatchObject({ model: "Sonnet" })
    await rebooted.host.rest(id, "person")
  })

  test("a model picked after a revive, before any turn, is never shown as the one the record kept: through a restart and the revive that re-applies the worn model, the glance shows none until the init names it (Brian, 2026-09-23)", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    expect(runOf(writer, id).summary).toMatchObject({ model: "Sonnet" })
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const first = await rebootedWorld(directory)
    await first.host.bootReconcile()
    await first.host.revive(id, { by: "person", then: "continue", program })
    expect(Object.hasOwn(runOf(first.writer, id).summary, "model")).toBe(false)

    await first.host.configure(id, { setting: "model", value: "opus" })
    expect(runOf(first.writer, id).configured).toEqual({ model: { modelId: "opus" } })
    expect(Object.hasOwn(runOf(first.writer, id).summary, "model")).toBe(false)
    expect(Object.hasOwn(glanceOf(first.writer, id), "model")).toBe(false)

    await first.host.stop()
    await first.writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const second = await rebootedWorld(directory)
    await second.host.bootReconcile()
    expect(runOf(second.writer, id).summary).toMatchObject({ status: "exited" })
    expect(Object.hasOwn(runOf(second.writer, id).summary, "model")).toBe(false)

    await second.host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(second.writer, id).configured).toEqual({ model: { modelId: "opus" } })
    expect(Object.hasOwn(runOf(second.writer, id).summary, "model")).toBe(false)
    expect(Object.hasOwn(glanceOf(second.writer, id), "model")).toBe(false)
    await second.host.prompt(id, { delivery: "queue", recall: null, message: "after the second revive" }, PERSON)
    await settledOnRecord(second.host, second.writer, id, "You said: after the second revive")
    expect(runOf(second.writer, id).summary).toMatchObject({ model: "Opus" })
    expect(glanceOf(second.writer, id)).toMatchObject({ model: "Opus" })
    await second.host.rest(id, "person")
  })

  test("a revive whose launch names a model wears it over the kept one from the first describe, and a launch without an effort offers its levels with no value chosen — the kept effort leaves with the child's own word (Brian, 2026-09-23: nothing is guessed)", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude at high", program: claudeCode({ executable: FAKE_CLAUDE, effort: "high" }), prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    expect(runOf(writer, id).summary).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "exited", model: "Sonnet", thinkingLevel: "high" })

    await rebooted.host.revive(id, { by: "person", then: "continue", program: claudeCode({ executable: FAKE_CLAUDE, model: "opus" }) })
    const settings = rebooted.host.transcript(id)!.program.settings
    expect(settings.find(setting => setting.id === "model")).toMatchObject({ kind: "choice", value: "opus" })
    const revivedEffort = settings.find(setting => setting.id === "effort")
    expect(revivedEffort).toMatchObject({ kind: "choice", label: "Effort" })
    expect(Object.hasOwn(revivedEffort!, "value")).toBe(false)
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ status: "idle", epoch: 2, model: "Opus" })
    expect(Object.hasOwn(runOf(rebooted.writer, id).summary, "thinkingLevel")).toBe(false)
    const glance = projectSnapshot(rebooted.writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!
    expect(glance).toMatchObject({ model: "Opus" })
    expect(Object.hasOwn(glance, "thinkingLevel")).toBe(false)
    await rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await settledOnRecord(rebooted.host, rebooted.writer, id, "You said: after the revive")
    expect(runOf(rebooted.writer, id).summary).toMatchObject({ model: "Opus" })
    expect(Object.hasOwn(runOf(rebooted.writer, id).summary, "thinkingLevel")).toBe(false)
    await rebooted.host.rest(id, "person")
  })

  test("a branch of the same program opens on the model and effort the source's glance read — on its record from its first write — and keeps only what its own launch names once it describes itself (Brian, 2026-09-23: on the snapshot from first paint, never a wrong one)", async () => {
    const { host, writer } = await world()
    const launched = claudeCode({ executable: FAKE_CLAUDE, effort: "high" })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Source", program: launched, prompt: { message: "first words", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: first words")
    expect(runOf(writer, id).summary).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    const point = await until(
      () => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("first words")),
      "the fork point",
    )
    const branchWrites = summariesWritten(writer, (sessionId) => sessionId !== id)
    const branch = (await host.fork(id, point.cursor!, { program: launched })).id!
    branchWrites.stop()
    expect(branchWrites.seen[0]).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    const branchModel = host.transcript(branch)!.program.settings.find(setting => setting.id === "model")
    expect(branchModel?.kind === "choice" ? branchModel.options.length : 0).toBeGreaterThan(0)
    expect(Object.hasOwn(branchModel!, "value")).toBe(false)
    expect(runOf(writer, branch).summary).toMatchObject({ status: "idle", thinkingLevel: "high" })
    expect(Object.hasOwn(runOf(writer, branch).summary, "model")).toBe(false)
    const plainWrites = summariesWritten(writer, (sessionId) => sessionId !== id && sessionId !== branch)
    const plain = (await host.fork(id, point.cursor!, { program })).id!
    plainWrites.stop()
    expect(plainWrites.seen[0]).toMatchObject({ model: "Sonnet", thinkingLevel: "high" })
    expect(runOf(writer, plain).summary).toMatchObject({ status: "idle" })
    expect(Object.hasOwn(runOf(writer, plain).summary, "model")).toBe(false)
    expect(Object.hasOwn(runOf(writer, plain).summary, "thinkingLevel")).toBe(false)
    await host.rest(plain, "person")
    await host.rest(branch, "person")
    await host.rest(id, "person")
  })

  test("a legacy record without a captured grant still reads its private-home locator", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Legacy", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    const run = runOf(writer, id)
    const resume = run.resume as { sessionId: string; cwd: string }
    const legacyFile = claudeSessionFileOf(run.stateDir!, resume)
    expect(legacyFile).toBe(join(run.stateDir!, "claude", "projects", claudeProjectSlug(resume.cwd), `${resume.sessionId}.jsonl`))
    expect(await Bun.file(legacyFile).exists()).toBe(false)
    expect(await Bun.file(transcriptFileOf(writer, id)).exists()).toBe(true)
    const { transcriptAccess: _grant, ...rest } = run
    expect(await host.readRestingTranscript(rest, program.transport)).toEqual([])
  })

  const requestDumps = (count: number): string => `${JSON.stringify({ type: "api-request", body: "x".repeat(1024 * 1024) })}\n`.repeat(count)
  const unreadNotes = (host: ConversationHost, id: string) => (host.transcript(id)?.items ?? []).filter(row =>
    row.item.role === "note" && row.item.parts.some(part => part.kind === "note" && part.text.includes("is longer than one read admits")))

  test("a conversation whose transcript outgrew one read's budget with lines the card never shows still revives, on its latest part, saying how much it left unread (fern-lynx, 2026-10-17)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    await until(() => runOf(writer, id).resume, "the program's resume on the record")
    await host.rest(id, "person")
    const file = transcriptFileOf(writer, id)
    appendFileSync(file, requestDumps(65))
    expect(statSync(file).size).toBeGreaterThan(64 * 1024 * 1024)

    await host.revive(id, { by: "person", then: "continue", program })
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(unreadNotes(host, id)).toHaveLength(1)
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the dumps" }, PERSON)
    await settledOnRecord(host, writer, id, "You said: after the dumps")
    expect(unreadNotes(host, id)).toHaveLength(1)
    await host.rest(id, "person")
  })

  test("a resting transcript past one read's budget is served from its latest part, led by a note of what it left unread, instead of refused", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    await until(() => runOf(writer, id).resume, "the program's resume on the record")
    await host.rest(id, "person")
    appendFileSync(transcriptFileOf(writer, id), requestDumps(65))

    const rows = await host.readRestingTranscript(runOf(writer, id), program.transport)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.item.role).toBe("note")
    expect(JSON.stringify(rows[0]!.item)).toContain("is longer than one read admits")
  })

  test("a transcript that outgrows the settle re-read's budget is read from its latest part, said on the card once, in Tend's voice, until a read takes it whole again", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude", program, prompt: { message: "hello claude", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello claude")
    await until(() => runOf(writer, id).resume, "the program's resume on the record")
    const file = transcriptFileOf(writer, id)
    const before = statSync(file).size
    appendFileSync(file, requestDumps(65))
    const notes = () => unreadNotes(host, id)
    await host.prompt(id, { delivery: "queue", recall: null, message: "past the budget" }, PERSON)
    await until(() => said(host, id).includes("You said: past the budget") && notes().length === 1 ? true : undefined, "the unread note")
    await host.prompt(id, { delivery: "queue", recall: null, message: "still past it" }, PERSON)
    await until(() => said(host, id).includes("You said: still past it") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the second settle")
    expect(notes()).toHaveLength(1)
    truncateSync(file, before)
    await host.prompt(id, { delivery: "queue", recall: null, message: "within it" }, PERSON)
    await until(() => {
      const items = host.transcript(id)?.items ?? []
      return JSON.stringify(items).includes("You said: within it") && notes().length === 0 && items.some(row => row.cursor !== undefined) ? true : undefined
    }, "the re-read that succeeds")
  })

  describe("a steer the turn's last read missed opens Claude Code's next turn", () => {
    const steering = claudeCode({ executable: FAKE_CLAUDE, args: ["--steers-open-next-turn"] })
    const steerIntoAsk = async (host: ConversationHost, mail: string) => {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Claude steered", program: steering, prompt: { message: "ask me", voice: PERSON } })
      const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the ask holding the turn open")
      const handed = await host.deliverMail(id, mail, "steer", "now")
      const outcome = handed.spoken.then(() => "spoken", () => "dropped")
      return { id, ask, outcome }
    }

    test("is spoken once the program reads it, never dropped at the first settle", async () => {
      const { host, writer } = await world()
      const { id, ask, outcome } = await steerIntoAsk(host, "mail read in the next turn")
      await host.respond(id, ask.requestId, { kind: "choice", value: "allow" })
      await settledOnRecord(host, writer, id, "You said: mail read in the next turn")
      expect(await outcome).toBe("spoken")
      expect(userTexts(host, id).filter(text => text === "mail read in the next turn")).toHaveLength(1)
    })

    test("is dropped, so the mail goes again, when the program exits before reading it", async () => {
      const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
      const { host } = await world({
        spawnProcess: input => {
          const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
          spawned.push(child)
          return child
        },
      })
      const { outcome } = await steerIntoAsk(host, "mail the program never reads")
      spawned[0]!.kill()
      expect(await outcome).toBe("dropped")
    })
  })
})

describe("Claude live transcript custody", () => {
  const FAKE_CLAUDE = new URL("../../../../tests/acceptance/agents/fake-claude", import.meta.url).pathname
  const program = claudeCode({ executable: FAKE_CLAUDE })
  const CLAUDE_CONFIG = temporary.createSync("tend-claude-custody-")
  const priorClaudeConfigDir = TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
  beforeAll(() => { TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = CLAUDE_CONFIG })
  afterAll(() => {
    if (priorClaudeConfigDir === undefined) delete TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
    else TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = priorClaudeConfigDir
  })
  const INJECTED = JSON.stringify({
    type: "user",
    message: { role: "user", content: "INJECTED-ROW" },
    parentUuid: null,
    uuid: "00000000-0000-4000-8000-00000000cafe",
    sessionId: "00000000-0000-4000-8000-000000000001",
    cwd: "/s",
  })

  const SEED = JSON.stringify({
    parentUuid: null, isSidechain: false, type: "user",
    message: { role: "user", content: "SEEDED-TIMELINE" },
    uuid: "seed-1", sessionId: "00000000-0000-4000-8000-000000000001", cwd: "/s",
  })

  const lateLines = (count: number): string[] => Array.from({ length: count }, (_, index) => JSON.stringify({
    parentUuid: index === 0 ? null : `late-${String(index - 1)}`, isSidechain: false, type: "user",
    message: { role: "user", content: `LATE-ROW-${String(index)}` },
    uuid: `late-${String(index)}`, sessionId: "00000000-0000-4000-8000-000000000001", cwd: "/s",
  }))

  const gatedTranscript = (seed: readonly string[]) => {
    let opens = 0
    let closes = 0
    let fdCloses = 0
    let held: Readable | undefined
    let fdFailure: Error | undefined
    let releaseRequested: { error?: Error } | undefined
    let finishDestroy: ((error?: Error) => void) | undefined
    const destroyEntered = Promise.withResolvers<void>()
    const journal: string[] = []
    const standing = async (): Promise<TranscriptFileStat> => ({ dev: 1, ino: 2, size: 8, isFile: true })
    const releaseDestroy = (error?: Error): void => {
      if (finishDestroy === undefined) {
        releaseRequested = { error }
        return
      }
      finishDestroy(error)
    }
    const ops: TranscriptFileOps = {
      lstat: standing,
      realpath: async (path) => path,
      openNoFollow: async () => {
        opens += 1
        if (opens === 1) {
          const seeded = new Readable({ read() {} })
          seeded.on("close", () => { closes += 1 })
          for (const line of seed) seeded.push(`${line}\n`)
          seeded.push(null)
          return { stat: standing, stream: () => seeded, close: async () => { fdCloses += 1 } }
        }
        const stream = new Readable({
          autoDestroy: false,
          read() {},
          destroy(_error, done) {
            finishDestroy = (error) => { done(error) }
            destroyEntered.resolve()
            if (releaseRequested !== undefined) {
              const requested = releaseRequested
              releaseRequested = undefined
              finishDestroy(requested.error)
            }
          },
        })
        stream.on("close", () => { closes += 1; journal.push("stream-close") })
        held = stream
        return {
          stat: standing,
          stream: () => stream,
          close: async () => { fdCloses += 1; journal.push("fd-close"); if (fdFailure !== undefined) throw fdFailure },
        }
      },
    }
    return {
      ops,
      opens: () => opens,
      closes: () => closes,
      fdCloses: () => fdCloses,
      held: () => held,
      adopted: () => held !== undefined && held.listenerCount("error") >= 2,
      destroyEntered: destroyEntered.promise,
      failFdClose: (error: Error) => { fdFailure = error },
      releaseDestroy,
      inject: (line: string) => { held?.push(`${line}\n`) },
      release: (line: string) => { held?.push(`${line}\n`); held?.push(null) },
      releaseAll: (lines: readonly string[]) => { for (const line of lines) held?.push(`${line}\n`); held?.push(null) },
      journal,
    }
  }

  const observedClock = () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    let skew = 0
    return {
      timers: clock.timers,
      now: () => clock.now() + skew,
      pending: () => clock.pending(),
      advanceNow: (ms: number) => { skew += ms },
    }
  }

  test("an independently exiting child cancels the live on-disk read, joins its teardown, and keeps the last complete timeline", async () => {
    const clock = observedClock()
    const gate = gatedTranscript([SEED])
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, owner } = await world({
      transcriptFileOps: gate.ops,
      hostTimers: clock.timers,
      hostClock: clock,
      spawnProcess: input => {
        const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        spawned.push(child)
        return child
      },
    })
    const snapshots: string[] = []
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
    host.subscribe(id, (line) => { if (line.type === "snapshot") snapshots.push(JSON.stringify(line.state.items)) })
    await until(() => (said(host, id).includes("SEEDED-TIMELINE") ? true : undefined), "the complete transcript")
    await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
    await until(() => (gate.adopted() ? true : undefined), "the adopted read")
    gate.inject(INJECTED)
    expect(spawned).toHaveLength(1)
    spawned[0]!.stdin.end()
    expect(await spawned[0]!.exited).toBe(0)
    await gate.destroyEntered
    gate.releaseDestroy()
    await until(() => (gate.closes() >= 2 && gate.fdCloses() >= 2 ? true : undefined), "the joined teardown")
    expect(gate.closes()).toBe(2)
    expect(gate.fdCloses()).toBe(2)
    expect(gate.held()!.listenerCount("error")).toBe(0)
    expect(snapshots.at(-1)).toContain("SEEDED-TIMELINE")
    expect(snapshots.some((snapshot) => snapshot.includes("INJECTED-ROW"))).toBe(false)
    await until(() => (clock.pending().length === 0 ? true : undefined), "the released read timer")
    await host.stop()
    expect(owner.activeChildren).toBe(0)
  })

  test("a settle read that finds no transcript file keeps the rows the conversation has already shown", async () => {
    let looks = 0
    const absent: TranscriptFileOps = {
      lstat: async () => { looks += 1; throw Object.assign(new Error("no such file"), { code: "ENOENT" }) },
      realpath: async (path) => path,
      openNoFollow: async () => { throw new Error("an absent file is never opened") },
    }
    const reports: string[] = []
    const report: Report = (message: string) => { reports.push(message) }
    const { host, writer } = await world({ report, transcriptFileOps: absent })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Elsewhere", program })
    await until(() => (runOf(writer, id).summary.status === "idle" ? true : undefined), "the seed")
    const seeded = looks
    await host.prompt(id, { delivery: "queue", recall: null, message: "hello" }, PERSON)
    await until(() => (reports.some(message => message.includes("found no transcript file")) ? true : undefined), "the settle reconcile")
    expect(looks).toBeGreaterThan(seeded)
    expect(said(host, id)).toContain("You said: hello")
    await host.rest(id, "person")
  })

  test("a daemon shutdown waits for a held stream finalizer, then closes the stream before the descriptor exactly once", async () => {
    const gate = gatedTranscript([SEED])
    const { host, runtime, owner } = await world({ transcriptFileOps: gate.ops })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
    await until(() => (said(host, id).includes("SEEDED-TIMELINE") ? true : undefined), "the complete transcript")
    const before = said(host, id)
    await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
    await until(() => (gate.adopted() ? true : undefined), "the adopted read")
    gate.inject(INJECTED)
    let disposed = false
    const disposal = runtime.dispose().then(() => { disposed = true })
    await gate.destroyEntered
    expect(disposed).toBe(false)
    expect(gate.fdCloses()).toBe(1)
    expect(gate.held()!.destroyed).toBe(true)
    gate.releaseDestroy()
    await disposal
    expect(gate.journal).toEqual(["stream-close", "fd-close"])
    expect(gate.closes()).toBe(2)
    expect(gate.fdCloses()).toBe(2)
    expect(gate.held()!.listenerCount("error")).toBe(0)
    expect(before).toContain("SEEDED-TIMELINE")
    expect(owner.activeChildren).toBe(0)
  })

  test("a shutdown abort reports the retained transcript read failure with cancellation primary and both cleanup failures in order", async () => {
    const gate = gatedTranscript([SEED])
    const reports: [string, unknown][] = []
    const report: Report = (message: string, detail?: unknown) => { reports.push([message, detail]) }
    const { host, runtime, owner } = await world({ report, transcriptFileOps: gate.ops })
    const snapshots: string[] = []
    const destroyFailure = new Error("DESTROY_SENTINEL")
    const closeFailure = new Error("CLOSE_SENTINEL")
    let released = false
    try {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
      host.subscribe(id, (line) => { if (line.type === "snapshot") snapshots.push(JSON.stringify(line.state.items)) })
      await until(() => (said(host, id).includes("SEEDED-TIMELINE") ? true : undefined), "the complete transcript")
      await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
      await until(() => (gate.adopted() ? true : undefined), "the adopted read")
      gate.inject(INJECTED)
      const disposal = runtime.dispose()
      await gate.destroyEntered
      gate.failFdClose(closeFailure)
      gate.releaseDestroy(destroyFailure)
      released = true
      await disposal
      const reported = reports.find(([message]) => message.includes("could not read the transcript"))
      expect(reported).toBeDefined()
      const retained = reported![1]
      expect(retained).toBeInstanceOf(AggregateError)
      const members = (retained as AggregateError).errors
      expect(members).toHaveLength(3)
      expect(members[0]).toBeInstanceOf(TranscriptReadCancelled)
      expect(members[1]).toBe(destroyFailure)
      expect(members[2]).toBe(closeFailure)
      expect(gate.journal).toEqual(["stream-close", "fd-close"])
      expect(gate.closes()).toBe(2)
      expect(gate.fdCloses()).toBe(2)
      expect(gate.held()!.listenerCount("error")).toBe(0)
      expect(snapshots.some((snapshot) => snapshot.includes("SEEDED-TIMELINE"))).toBe(true)
      expect(snapshots.some((snapshot) => snapshot.includes("INJECTED-ROW"))).toBe(false)
      expect(owner.activeChildren).toBe(0)
    } finally {
      if (!released) gate.releaseDestroy()
      await runtime.dispose().catch(() => {})
    }
  })

  test("a withheld deadline with cleanup failures reports the retained failures and never publishes a late complete", async () => {
    const clock = observedClock()
    const gate = gatedTranscript([SEED])
    const reports: [string, unknown][] = []
    const report: Report = (message: string, detail?: unknown) => { reports.push([message, detail]) }
    const { host, writer, runtime } = await world({ report, transcriptFileOps: gate.ops, hostTimers: clock.timers, hostClock: clock })
    const destroyFailure = new Error("DESTROY_SENTINEL")
    const closeFailure = new Error("CLOSE_SENTINEL")
    let released = false
    try {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
      await until(() => {
        const summary = runOf(writer, id).summary
        return said(host, id).includes("SEEDED-TIMELINE") && summary.status === "idle" ? true : undefined
      }, "the settle")
      await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
      await until(() => (gate.adopted() ? true : undefined), "the adopted read")
      const before = said(host, id)
      clock.advanceNow(30_001)
      gate.release(INJECTED)
      await gate.destroyEntered
      gate.failFdClose(closeFailure)
      gate.releaseDestroy(destroyFailure)
      released = true
      await until(() => (gate.fdCloses() >= 2 ? true : undefined), "the refused read's teardown")
      const reported = reports.find(([message]) => message.includes("could not read the transcript"))
      expect(reported).toBeDefined()
      const members = (reported![1] as AggregateError).errors
      expect(members).toHaveLength(2)
      expect(members[0]).toBe(destroyFailure)
      expect(members[1]).toBe(closeFailure)
      expect(said(host, id)).toBe(before)
      expect(said(host, id)).not.toContain("INJECTED-ROW")
    } finally {
      if (!released) gate.releaseDestroy()
      await runtime.dispose().catch(() => {})
    }
  })

  test("a clean shutdown cancellation reports no teardown failure for the live read", async () => {
    const gate = gatedTranscript([SEED])
    const reports: [string, unknown][] = []
    const report: Report = (message: string, detail?: unknown) => { reports.push([message, detail]) }
    const { host, runtime } = await world({ report, transcriptFileOps: gate.ops })
    let released = false
    try {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
      await until(() => (said(host, id).includes("SEEDED-TIMELINE") ? true : undefined), "the complete transcript")
      await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
      await until(() => (gate.adopted() ? true : undefined), "the adopted read")
      const before = said(host, id)
      gate.inject(INJECTED)
      const disposal = runtime.dispose()
      await gate.destroyEntered
      gate.releaseDestroy()
      released = true
      await disposal
      expect(reports.every(([message]) => !message.includes("could not read the transcript"))).toBe(true)
      expect(gate.journal).toEqual(["stream-close", "fd-close"])
      expect(gate.closes()).toBe(2)
      expect(gate.fdCloses()).toBe(2)
      expect(gate.held()!.listenerCount("error")).toBe(0)
      expect(before).toContain("SEEDED-TIMELINE")
      expect(before).not.toContain("INJECTED-ROW")
    } finally {
      if (!released) gate.releaseDestroy()
      await runtime.dispose().catch(() => {})
    }
  })

  test("a withheld deadline refuses the read without publishing a later page, keeping the last complete history", async () => {
    const clock = observedClock()
    const gate = gatedTranscript([SEED])
    const { host, writer, runtime } = await world({ transcriptFileOps: gate.ops, hostTimers: clock.timers, hostClock: clock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
    await until(() => {
      const summary = runOf(writer, id).summary
      return said(host, id).includes("SEEDED-TIMELINE") && summary.status === "idle" ? true : undefined
    }, "the settle")
    await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
    await until(() => (gate.adopted() ? true : undefined), "the adopted read")
    const before = said(host, id)
    clock.advanceNow(30_001)
    gate.release(INJECTED)
    await gate.destroyEntered
    gate.releaseDestroy()
    await until(() => (gate.fdCloses() >= 2 ? true : undefined), "the refused read's teardown")
    expect(said(host, id)).toBe(before)
    expect(said(host, id)).not.toContain("INJECTED-ROW")
    await runtime.dispose()
  })

  test("a withheld deadline past a page boundary accepts neither the next page nor a late complete", async () => {
    const clock = observedClock()
    const gate = gatedTranscript([SEED])
    const { host, writer, runtime } = await world({ transcriptFileOps: gate.ops, hostTimers: clock.timers, hostClock: clock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Custody", program, prompt: { message: "hello", voice: PERSON } })
    await until(() => {
      const summary = runOf(writer, id).summary
      return said(host, id).includes("SEEDED-TIMELINE") && summary.status === "idle" ? true : undefined
    }, "the settle")
    await until(() => (gate.opens() >= 2 ? true : undefined), "the live re-read")
    await until(() => (gate.adopted() ? true : undefined), "the adopted read")
    const before = said(host, id)
    clock.advanceNow(30_001)
    gate.releaseAll(lateLines(1_001))
    await gate.destroyEntered
    gate.releaseDestroy()
    await until(() => (gate.fdCloses() >= 2 ? true : undefined), "the refused read's teardown")
    expect(said(host, id)).toBe(before)
    expect(said(host, id)).not.toContain("LATE-ROW-")
    await runtime.dispose()
  })
})

const cwdReportingSpawns = () => {
  const calls: ChildSpawn[] = []
  const reports: string[] = []
  const spawn = (input: ChildSpawn) => {
    calls.push(input)
    const report = join(fixtureDirectory("tend-cwd-report-"), `report-${String(reports.length)}`)
    reports.push(report)
    return Bun.spawn(
      ["/bin/sh", "-c", `pwd -P > "$1"; shift; exec "$@"`, "sh", report, input.executable, ...input.args],
      { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" },
    )
  }
  return { calls, reports, spawn }
}

const reportedCwd = (report: string): string => readFileSync(report, "utf8").trim()

const cwdProbeProgram = (id: string, received: string[], onCommand?: () => void): AgentProgramSpawn => {
  const base = fakeAgent()
  return {
    ...base,
    id,
    transcriptRoots: (input: TranscriptRootsInput) => {
      if (input.cwd !== undefined) received.push(input.cwd)
      return []
    },
    command: (input) => {
      if (onCommand !== undefined) onCommand()
      return base.command(input)
    },
  }
}

describe("actual child working directory", () => {
  test("an omitted authored cwd runs the child and the roots callback in the canonical daemon cwd", async () => {
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    const { host, writer } = await world({ spawnProcess: spawns.spawn })
    const program = cwdProbeProgram("cwd-omitted", received)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Omitted", program })
    const expected = await realpath(process.cwd())
    expect(received).toEqual([expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
  })

  test("an absolute authored cwd is canonicalized once, so a symlink alias and its physical target agree", async () => {
    const physical = fixtureDirectory("tend-cwd-physical-")
    const alias = join(fixtureDirectory("tend-cwd-alias-"), "alias")
    symlinkSync(physical, alias)
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    const { host, writer } = await world({ spawnProcess: spawns.spawn })
    const program = cwdProbeProgram("cwd-alias", received)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Alias", program, cwd: alias })
    const expected = await realpath(alias)
    expect(expected).not.toBe(alias)
    expect(received).toEqual([expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd: alias })
    await host.rest(id, "person")
  })

  test("a relative authored cwd resolves against the captured parent cwd", async () => {
    const parent = fixtureDirectory("tend-cwd-parent-")
    mkdirSync(join(parent, "sub"))
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    const cwd = () => parent
    const { host, writer } = await world({ spawnProcess: spawns.spawn, cwd })
    const program = cwdProbeProgram("cwd-relative", received)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Relative", program, cwd: "sub" })
    const expected = await realpath(join(parent, "sub"))
    expect(received).toEqual([expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd: "sub" })
    await host.rest(id, "person")
  })

  test("one synchronous parent snapshot survives the launch's awaits without process.chdir", async () => {
    const first = fixtureDirectory("tend-cwd-first-")
    const second = fixtureDirectory("tend-cwd-second-")
    mkdirSync(join(first, "leaf"))
    mkdirSync(join(second, "leaf"))
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    let daemonCwd = first
    const { host } = await world({ spawnProcess: spawns.spawn, cwd: () => daemonCwd })
    const program = cwdProbeProgram("cwd-snapshot", received)
    const pending = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Snapshot", program, cwd: "leaf" })
    daemonCwd = second
    await pending
    const expected = await realpath(join(first, "leaf"))
    expect(received).toEqual([expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    expect(reportedCwd(spawns.reports[0]!)).not.toBe(await realpath(join(second, "leaf")))
  })

  test("a missing or non-directory authored cwd refuses before any command, root callback, child or record", async () => {
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    let commands = 0
    const { host, writer } = await world({ spawnProcess: spawns.spawn })
    const program = cwdProbeProgram("cwd-refused", received, () => { commands += 1 })
    const missing = join(fixtureDirectory("tend-cwd-gone-"), "not-here")
    const plainFile = join(fixtureDirectory("tend-cwd-file-"), "a-file")
    writeFileSync(plainFile, "not a directory")
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Missing", program, cwd: missing })).rejects.toThrow(/working directory/)
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "File", program, cwd: plainFile })).rejects.toThrow(/working directory/)
    expect(commands).toBe(0)
    expect(received).toEqual([])
    expect(spawns.calls).toEqual([])
    expect(writer.current().stations.flatMap((station) => station.sessions)).toEqual([])
  })

  test("a configured revive keeps the stored authored cwd while the child and roots capture the current canonical directory", async () => {
    const physical = fixtureDirectory("tend-cwd-physical-")
    const alias = join(fixtureDirectory("tend-cwd-alias-"), "alias")
    symlinkSync(physical, alias)
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    const { host, writer } = await world({ spawnProcess: spawns.spawn })
    const program = cwdProbeProgram("cwd-configured-revive", received)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Configured", program, cwd: alias })
    await host.rest(id, "person")
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd: alias })
    await host.revive(id, { by: "person", then: "continue", program })
    const expected = await realpath(alias)
    expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd: alias })
    expect(received).toEqual([expected, expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    expect(reportedCwd(spawns.reports[1]!)).toBe(expected)
    await host.rest(id, "person")
  })

  test("a raw revive keeps the recorded authored cwd while the child and roots capture the current canonical directory", async () => {
    const physical = fixtureDirectory("tend-cwd-physical-")
    const alias = join(fixtureDirectory("tend-cwd-alias-"), "alias")
    symlinkSync(physical, alias)
    const script = join(fixtureDirectory("tend-cwd-script-"), "fake-agent.mjs")
    writeFileSync(script, fakeAgent().files!["fake-agent.mjs"]!)
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    const { host, writer, directory } = await world({ spawnProcess: spawns.spawn })
    const id = "sess-cwd-raw"
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    const program: AgentProgramSpawn = {
      id: "cwd-raw",
      effort: { kind: "none" },
      transport: fakeAgentTransport(),
      transcriptRoots: (input: TranscriptRootsInput) => {
        if (input.cwd !== undefined) received.push(input.cwd)
        return []
      },
      command: ({ stateDir: at, resume, newId }) => ({ executable: "bun", args: [script, "--session", fakeSessionFileOf(at, resume), "--incarnation", newId()] }),
    }
    const recordedLaunch = { executable: "bun", args: [script, "--session", fakeSessionFileOf(stateDir), "--incarnation", testIds(0)()], cwd: alias }
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: [{
              id,
              callsign: `called-${id}`,
              identityRevision: 0,
              displayName: "Raw",
              alive: false,
              machine: "local",
              terminal: "cwd-raw",
              terminalSessionId: null,
              token: "raw-token",
              launch: recordedLaunch,
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: {
                kind: "conversation" as const,
                keepAlive: false, rest: { kind: "none" as const },
                program: "cwd-raw",
                stateDir,
                summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 },
              },
            }],
          }
        : station),
    }))
    await host.revive(id, { by: "person", then: "continue", program })
    const expected = await realpath(alias)
    expect(recordOf(writer, id)!.launch).toEqual(recordedLaunch)
    expect(received).toEqual([expected])
    expect(reportedCwd(spawns.reports[0]!)).toBe(expected)
    await host.rest(id, "person")
  })

  test("a failed cwd resolution at revive leaves the session, epoch, grant and launch unchanged", async () => {
    const physical = fixtureDirectory("tend-cwd-physical-")
    const alias = join(fixtureDirectory("tend-cwd-alias-"), "alias")
    symlinkSync(physical, alias)
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    let commands = 0
    const { host, writer } = await world({ spawnProcess: spawns.spawn })
    const program = cwdProbeProgram("cwd-failed-revive", received, () => { commands += 1 })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Failed", program, cwd: alias })
    await host.rest(id, "person")
    const missing = join(fixtureDirectory("tend-cwd-gone-"), "not-here")
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers"
        ? {
            ...station,
            sessions: station.sessions.map((session) => {
              if (session.id !== id || !isConfiguredAgentSession(session)) return session
              return { ...session, launch: { ...session.launch, cwd: missing } }
            }),
          }
        : station),
    }))
    const beforeRun = runOf(writer, id)
    const beforeLaunch = recordOf(writer, id)!.launch
    const commandsBefore = commands
    const rootsBefore = received.length
    const childrenBefore = spawns.calls.length
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/working directory/)
    expect(commands).toBe(commandsBefore)
    expect(received.length).toBe(rootsBefore)
    expect(spawns.calls.length).toBe(childrenBefore)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(recordOf(writer, id)!.launch).toEqual(beforeLaunch)
    expect(runOf(writer, id).summary.epoch).toBe(beforeRun.summary.epoch)
    expect(runOf(writer, id).transcriptAccess).toEqual(beforeRun.transcriptAccess)
  })

  const restingInGoneCheckout = async (reprovision: (id: string, checkout: string) => Promise<void>) => {
    const checkout = join(fixtureDirectory("tend-cwd-reclaimed-"), "checkout")
    mkdirSync(checkout)
    const spawns = cwdReportingSpawns()
    const asked: string[] = []
    const { host, writer } = await world({
      spawnProcess: spawns.spawn,
      reprovisionLaunch: async (sessionId) => {
        asked.push(sessionId)
        await reprovision(sessionId, checkout)
      },
    })
    const program = cwdProbeProgram("cwd-reclaimed", [])
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Reclaimed", program, cwd: checkout })
    await host.rest(id, "person")
    rmSync(checkout, { recursive: true })
    return { checkout, spawns, asked, host, writer, program, id }
  }

  test("a revive whose working directory is gone asks the session's owner to reprovision it once, then revives there", async () => {
    let draftSettled = false
    let hostRef: ConversationHost | undefined
    const gone = await restingInGoneCheckout(async (sessionId, checkout) => {
      await hostRef!.draft(sessionId, "written while the revive waits").then(() => {}, () => {})
      draftSettled = true
      mkdirSync(checkout)
    })
    hostRef = gone.host
    expect(gone.asked).toEqual([])
    await gone.host.revive(gone.id, { by: "person", then: "continue", program: gone.program })
    expect(gone.asked).toEqual([gone.id])
    expect(draftSettled).toBe(true)
    expect(recordOf(gone.writer, gone.id)!.alive).toBe(true)
    expect(reportedCwd(gone.spawns.reports[1]!)).toBe(await realpath(gone.checkout))
    await gone.host.rest(gone.id, "person")
  })

  test("a revive whose working directory is gone and that nobody reprovisions fails as it always did, after one ask", async () => {
    const gone = await restingInGoneCheckout(async () => {})
    const childrenBefore = gone.spawns.calls.length
    await expect(gone.host.revive(gone.id, { by: "person", then: "continue", program: gone.program }))
      .rejects.toThrow(`The working directory "${gone.checkout}" could not be resolved.`)
    expect(gone.asked).toEqual([gone.id])
    expect(gone.spawns.calls.length).toBe(childrenBefore)
    expect(recordOf(gone.writer, gone.id)!.alive).toBe(false)
  })

  test("a revive whose owner cannot reprovision its working directory fails naming why", async () => {
    const gone = await restingInGoneCheckout(async () => { throw new Error("the clone could not be fetched") })
    await expect(gone.host.revive(gone.id, { by: "person", then: "continue", program: gone.program }))
      .rejects.toThrow(`The working directory "${gone.checkout}" could not be resolved; its station could not reprovision it: the clone could not be fetched`)
    expect(gone.asked).toEqual([gone.id])
    expect(recordOf(gone.writer, gone.id)!.alive).toBe(false)
  })

  test("a working directory that is there but is not a directory is not reprovisioned", async () => {
    const gone = await restingInGoneCheckout(async () => {})
    writeFileSync(gone.checkout, "not a directory")
    await expect(gone.host.revive(gone.id, { by: "person", then: "continue", program: gone.program }))
      .rejects.toThrow(`The working directory "${gone.checkout}" is not a directory.`)
    expect(gone.asked).toEqual([])
  })

  test("a revive captures the inherited environment and parent cwd before its first await", async () => {
    const first = fixtureDirectory("tend-cwd-revive-first-")
    const second = fixtureDirectory("tend-cwd-revive-second-")
    mkdirSync(join(first, "leaf"))
    mkdirSync(join(second, "leaf"))
    const spawns = cwdReportingSpawns()
    const commandEnvironments: (Readonly<Record<string, string>> | undefined)[] = []
    const rootCwds: string[] = []
    const rootEnvironments: (Readonly<Record<string, string>> | undefined)[] = []
    const base = fakeAgent()
    const program: AgentProgramSpawn = {
      ...base,
      id: "cwd-revive-snapshot",
      transcriptRoots: (input: TranscriptRootsInput) => {
        if (input.cwd !== undefined) rootCwds.push(input.cwd)
        rootEnvironments.push(input.environment)
        return []
      },
      command: (input) => {
        commandEnvironments.push(input.environment)
        return base.command(input)
      },
    }
    let daemonCwd = first
    const previous = TEST_ENVIRONMENT.TEND_REVIVE_SNAPSHOT
    try {
      TEST_ENVIRONMENT.TEND_REVIVE_SNAPSHOT = "before-revive"
      const { host, writer } = await world({ spawnProcess: spawns.spawn, cwd: () => daemonCwd })
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Revive snapshot", program, cwd: "leaf" })
      await host.rest(id, "person")
      commandEnvironments.length = 0
      rootCwds.length = 0
      rootEnvironments.length = 0
      spawns.calls.length = 0
      const pending = host.revive(id, { by: "person", then: "continue", program })
      daemonCwd = second
      TEST_ENVIRONMENT.TEND_REVIVE_SNAPSHOT = "after-call"
      await pending
      const expected = await realpath(join(first, "leaf"))
      expect(rootCwds).toEqual([expected])
      expect(reportedCwd(spawns.reports.at(-1)!)).toBe(expected)
      expect(commandEnvironments).toHaveLength(1)
      expect(rootEnvironments).toHaveLength(1)
      expect(commandEnvironments[0]!.TEND_REVIVE_SNAPSHOT).toBe("before-revive")
      expect(rootEnvironments[0]!.TEND_REVIVE_SNAPSHOT).toBe("before-revive")
      expect(spawns.calls).toHaveLength(1)
      expect(spawns.calls[0]!.env!.TEND_REVIVE_SNAPSHOT).toBe("before-revive")
      expect(recordOf(writer, id)!.launch).toEqual({ kind: "configured-agent", skills: {}, cwd: "leaf" })
      expect(JSON.stringify(recordOf(writer, id))).not.toContain("TEND_REVIVE_SNAPSHOT")
      await host.rest(id, "person")
    } finally {
      if (previous === undefined) delete TEST_ENVIRONMENT.TEND_REVIVE_SNAPSHOT
      else TEST_ENVIRONMENT.TEND_REVIVE_SNAPSHOT = previous
    }
  })

  test("an alive revive stays a successful no-op even when the ambient cwd cannot be read", async () => {
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    let commands = 0
    let daemonCwd = () => process.cwd()
    const { host, writer } = await world({ spawnProcess: spawns.spawn, cwd: () => daemonCwd() })
    const program = cwdProbeProgram("cwd-alive", received, () => { commands += 1 })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Alive", program })
    const beforeRun = runOf(writer, id)
    const beforeLaunch = recordOf(writer, id)!.launch
    const commandsBefore = commands
    const rootsBefore = received.length
    const childrenBefore = spawns.calls.length
    daemonCwd = () => {
      throw new Error("the daemon's directory is gone")
    }
    await host.revive(id, { by: "person", then: "continue", program })
    expect(commands).toBe(commandsBefore)
    expect(received.length).toBe(rootsBefore)
    expect(spawns.calls.length).toBe(childrenBefore)
    expect(runOf(writer, id).summary.epoch).toBe(beforeRun.summary.epoch)
    expect(recordOf(writer, id)!.launch).toEqual(beforeLaunch)
    await host.rest(id, "person")
  })

  test("a resting revive surfaces a failed ambient cwd capture without touching the record", async () => {
    const spawns = cwdReportingSpawns()
    const received: string[] = []
    let commands = 0
    let daemonCwd = () => process.cwd()
    const { host, writer } = await world({ spawnProcess: spawns.spawn, cwd: () => daemonCwd() })
    const program = cwdProbeProgram("cwd-rest-throw", received, () => { commands += 1 })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resting", program })
    await host.rest(id, "person")
    const beforeRun = runOf(writer, id)
    const beforeLaunch = recordOf(writer, id)!.launch
    const commandsBefore = commands
    const rootsBefore = received.length
    const childrenBefore = spawns.calls.length
    daemonCwd = () => {
      throw new Error("the daemon's directory is gone")
    }
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow("the daemon's directory is gone")
    expect(commands).toBe(commandsBefore)
    expect(received.length).toBe(rootsBefore)
    expect(spawns.calls.length).toBe(childrenBefore)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(recordOf(writer, id)!.launch).toEqual(beforeLaunch)
    expect(runOf(writer, id).summary.epoch).toBe(beforeRun.summary.epoch)
  })
})

describe("a program this machine does not have (C2)", () => {
  const ABSENT = "tend-absent-program"
  const absent = (id = "absent"): AgentProgramSpawn => ({
    ...fakeAgent({ executable: ABSENT }),
    id,
    label: "Absent",
    install: "install absent from its site",
  })
  const SENTENCE = `Absent is not installed: "${ABSENT}" is not on the launch PATH — install absent from its site.`
  const conversationDirs = (directory: string): string[] =>
    readdirSync(join(directory, "conversations")).filter(name => name.startsWith("sess-")).sort()

  test("a spawn refuses on that session with the install sentence: no record, no state directory, no launch files, no child", async () => {
    let spawns = 0
    const { host, writer, directory } = await world({ spawnProcess: () => { spawns += 1; throw new Error("no child should be spawned") } })
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Missing", program: absent() })).rejects.toThrow(SENTENCE)
    expect(writer.current().stations[0]!.sessions).toEqual([])
    expect(conversationDirs(directory)).toEqual([])
    expect(spawns).toBe(0)
  })

  test("a revive whose program went missing refuses before its incarnation is written, and the record rests as it was", async () => {
    const { host, writer } = await world()
    let present = true
    const base = fakeAgent({ executable: process.execPath })
    const program: AgentProgramSpawn = { ...base, id: "fake-flaky", label: "Absent", install: "install absent from its site", command: (input) => (present ? base.command(input) : { executable: ABSENT, args: [] }) }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resting", program })
    await host.rest(id, "person")
    const before = JSON.stringify(writer.current().stations[0]!.sessions.find(session => session.id === id))
    present = false
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(SENTENCE)
    expect(JSON.stringify(writer.current().stations[0]!.sessions.find(session => session.id === id))).toBe(before)
    expect(host.transcript(id)).toBeUndefined()
  })

  test("a switch to a missing program refuses before the source is read, revived or retired: the record is untouched and no target directory stands", async () => {
    const { host, writer, directory } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Staying", program: { ...fakeAgent({ executable: process.execPath }), id: "fake-a" } }, "first words")
    const before = JSON.stringify(runOf(writer, id))
    const dirs = conversationDirs(directory)
    await expect(host.switchProgram(id, absent("fake-b"))).rejects.toThrow(SENTENCE)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(conversationDirs(directory)).toEqual(dirs)
    expect(host.transcript(id)?.status).toBe("idle")
    await host.rest(id, "person")
    const resting = JSON.stringify(runOf(writer, id))
    await expect(host.switchProgram(id, absent("fake-b"))).rejects.toThrow(SENTENCE)
    expect(JSON.stringify(runOf(writer, id))).toBe(resting)
    expect(host.transcript(id)).toBeUndefined()
  })
})


describe("a conversation moves as it is (Brian 2026-09-23)", () => {
  const recorded = (id: string, label: string, launched: string[]): AgentProgram => {
    const base = fakeAgent({ executable: process.execPath })
    return Object.freeze({
      ...base,
      id,
      label,
      command: (input: Parameters<AgentProgram["command"]>[0]) => {
        launched.push(id)
        return base.command(input)
      },
    })
  }

  const stations = async (destinationOffers: readonly string[]) => {
    const { host, writer, runtime, directory } = await world()
    const launched: string[] = []
    const programs = {
      "fake-a": recorded("fake-a", "Fake A", launched),
      "fake-b": recorded("fake-b", "Fake B", launched),
      "fake-c": recorded("fake-c", "Fake C", launched),
    } as const
    type Named = keyof typeof programs
    const declared: Record<string, Named> = { workers: "fake-a", destination: "fake-c" }
    const offered: Record<string, readonly Named[]> = {
      workers: ["fake-a", "fake-b"],
      destination: destinationOffers as readonly Named[],
    }
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: stationId => ({ machine: "local", terminal: "unused", agent: declared[stationId]! }),
      agentProgram: stationId => programs[declared[stationId]!],
      agentPrograms: stationId => (offered[stationId] ?? []).map(id => programs[id]),
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    await writer.write(document => ({ ...document, stations: [...document.stations, {
      ...document.stations[0]!, id: "destination", title: "Destination", sessions: [],
    }] }))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Travelling", program: programs["fake-a"] }, "first words")
    await sessions.userVerbs().configure({ id, setting: "program", value: "fake-b" })
    return { host, writer, sessions, launched, id }
  }

  const ownerOf = (writer: StateWriter, id: string): string | undefined =>
    writer.current().stations.find(station => station.sessions.some(session => session.id === id))?.id

  const faceOf = (writer: StateWriter, id: string) => {
    const conversation = projectSnapshot(writer.current()).stations
      .flatMap(station => station.sessions)
      .find(session => session.id === id)?.conversation
    return { program: conversation?.program, programLabel: conversation?.programLabel }
  }

  test("a switched conversation moves into a station with a different agent and keeps its program across the move and a revive", async () => {
    const { host, writer, sessions, launched, id } = await stations(["fake-a", "fake-b", "fake-c"])
    expect(faceOf(writer, id)).toEqual({ program: "fake-b", programLabel: "Fake B" })
    await sessions.userVerbs().move(id, "destination")
    expect(ownerOf(writer, id)).toBe("destination")
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(faceOf(writer, id)).toEqual({ program: "fake-b", programLabel: "Fake B" })
    await host.rest(id, "person")
    launched.length = 0
    await sessions.userVerbs().revive(id, { then: "continue" })
    expect(launched).toEqual(["fake-b"])
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(faceOf(writer, id)).toEqual({ program: "fake-b", programLabel: "Fake B" })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "after the move" }, PERSON), "after the move")
    expect((await sessions.userVerbs().programs({ id })).currentProgram).toBe("fake-b")
    await host.rest(id, "person")
  })

  test("the glance wears the face of the program the conversation runs: set at spawn, replaced whole at a switch, refreshed at a revive", async () => {
    const { host, writer } = await world()
    const MARK = "M4 4h16v16H4z"
    const base = fakeAgent({ executable: process.execPath })
    const marked = { ...base, id: "fake-a", label: "House Agent", icon: MARK }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Faces", program: marked }, "first words")
    const glance = () => projectSnapshot(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!
    expect([glance().program, glance().programLabel, glance().programIcon]).toEqual(["fake-a", "House Agent", MARK])
    await host.switchProgram(id, { ...base, id: "fake-b" })
    expect([glance().program, glance().programLabel, Object.hasOwn(glance(), "programIcon")]).toEqual(["fake-b", "fake-b", false])
    const switched = (host.transcript(id)?.items ?? []).flatMap(row => row.item.parts).flatMap(part => part.kind === "note" && part.switched !== undefined ? [part.switched] : [])
    expect(switched).toEqual([{
      from: { program: "fake-a", label: "House Agent", icon: MARK, model: "Fake 1" },
      to: { program: "fake-b", label: "fake-b" },
      caveats: "",
    }])
    expect(Object.hasOwn(runOf(writer, id), "programLabel")).toBe(false)
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: { ...base, id: "fake-b", label: "Renamed B" } })
    expect(glance().programLabel).toBe("Renamed B")
    await host.rest(id, "person")
  })

  test("an unnamed program whose id is no readable line still gets a glance and a switch note their readers accept", async () => {
    const { host, writer } = await world()
    const base = fakeAgent({ executable: process.execPath })
    const longId = "x".repeat(81)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Long id", program: { ...base, id: "fake-a" } }, "first words")
    const refuse = (message: string): never => { throw new Error(message) }
    await host.switchProgram(id, { ...base, id: longId })
    const glance = projectSnapshot(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!
    expect(glance.program).toBe(longId)
    expect(decodeProgramFace(glance as unknown as Record<string, unknown>, "conversation", refuse).programLabel).toBe("x".repeat(80))
    const notes = (host.transcript(id)?.items ?? []).filter(row => row.item.parts.some(part => part.kind === "note" && part.switched !== undefined))
    expect(notes).toHaveLength(1)
    const decoded = decodeConversationItem(JSON.parse(JSON.stringify(notes[0]!.item)), "item", refuse)
    expect(decoded.parts.flatMap(part => part.kind === "note" && part.switched !== undefined ? [part.switched.to] : [])).toEqual([
      { program: longId, label: "x".repeat(80) },
    ])
    await host.rest(id, "person")
  })

  test("a station whose machine offers no program by the conversation's id refuses the move in words, and the conversation stays", async () => {
    const { host, writer, sessions, id } = await stations(["fake-a", "fake-c"])
    const before = JSON.stringify(recordOf(writer, id))
    await expect(sessions.userVerbs().move(id, "destination")).rejects.toThrow(
      `The session "${id}" is a conversation on Fake B; "destination" offers no program "fake-b", so it could not run there. Switch its program first, or move it to a station that offers it.`,
    )
    expect(ownerOf(writer, id)).toBe("workers")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    await host.rest(id, "person")
  })
})

describe("the fourth program through the same host: OpenCode, read from its events alone", () => {
  const FAKE_OPENCODE = new URL("../../../../tests/acceptance/agents/fake-opencode", import.meta.url).pathname

  const programIn = (directory: string, extra: string[] = []) => opencode({ executable: FAKE_OPENCODE, args: ["--home", join(directory, "fake-opencode"), ...extra] })

  const settledOnRecord = (host: ConversationHost, writer: StateWriter, id: string, text: string) =>
    until(() => {
      const summary = runOf(writer, id).summary
      return said(host, id).includes(text) && summary.status === "idle" && summary.revision === host.transcript(id)?.revision ? true : undefined
    }, `the settle saying ${JSON.stringify(text)}`)

  test("Continue uses the shared fallback for OpenCode", async () => {
    const { host, writer, directory } = await world()
    await assertFallbackContinuation(host, writer, programIn(directory))
  })

  test("opens its session in the handshake, puts Tend's own prompt on the transcript, asks, is answered, is configured, rests empty and revives whole from the program's replay", async () => {
    const { host, writer, directory } = await world()
    const program = programIn(directory)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "OpenCode", program, prompt: { message: "hello opencode", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello opencode")
    const resume = await until(() => runOf(writer, id).resume as { sessionId: string } | undefined, "the program's resume on the record")
    expect(resume).toEqual({ sessionId: expect.stringMatching(/^ses_/) })
    expect(program.transport.transcript).toBeUndefined()
    expect(host.transcript(id)?.program.label).toBe("OpenCode")
    const rows = host.transcript(id)!.items
    expect(rows.map(row => `${row.item.role}:${row.item.parts.map(part => (part.kind === "text" ? part.text : part.kind)).join("")}`)).toEqual(["user:hello opencode", "agent:You said: hello opencode"])
    expect(rows[0]!.cursor).toMatch(/^tend-cmd-/)
    expect(rows[1]!.cursor).toMatch(/^msg_/)

    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    const ask = await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    expect(ask).toMatchObject({ kind: "permission", title: "OpenCode wants to run a command", message: "printf ask me now" })
    expect(ask.options?.map(option => option.value)).toEqual(["once", "always", "reject"])
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting glance")
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(/takes one of its options/)
    await expect(host.respond(id, ask.requestId, { kind: "choice", value: "Allow once" })).rejects.toThrow(/takes one of its options/)
    await host.respond(id, ask.requestId, { kind: "choice", value: "once" })
    await settledOnRecord(host, writer, id, "Done: ask me now")
    const call = host.transcript(id)!.items.find(row => row.item.parts.some(part => part.kind === "tool"))!
    expect(call.item.parts.find(part => part.kind === "tool")).toMatchObject({ kind: "tool", name: "bash", state: "done", output: "ask me now" })

    await host.configure(id, { setting: "permissionMode", value: "plan" })
    expect(runOf(writer, id).configured).toEqual({ settings: { permissionMode: "plan" } })
    await expect(host.configure(id, { setting: "model", value: "nope/nope" })).rejects.toThrow(/model not found: nope\/nope/)

    await host.rest(id, "person")
    expect(await host.readRestingTranscript(runOf(writer, id), program.transport)).toEqual([])
    await host.revive(id, { by: "person", then: "continue", program })
    await until(() => said(host, id).includes("You said: hello opencode") && said(host, id).includes("Done: ask me now") ? true : undefined, "the replayed transcript")
    expect(runOf(writer, id).summary.epoch).toBe(2)
    expect((runOf(writer, id).resume as { sessionId: string }).sessionId).toBe(resume.sessionId)
    const replayed = host.transcript(id)!.items
    expect(replayed[0]).toMatchObject({ item: { role: "user", parts: [{ kind: "text", text: "hello opencode" }] }, cursor: expect.stringMatching(/^msg_/) })
    const wornMode = await until(() => host.transcript(id)?.program.settings.find(setting => setting.id === "permissionMode"), "the revived description")
    expect(wornMode).toMatchObject({ value: "plan" })
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the revive" }, PERSON)
    await settledOnRecord(host, writer, id, "You said: after the revive")
  })

  test("a build that refuses initialize never stands, and a session the program cannot load refuses the revive and keeps the session for a retry", async () => {
    const { host, writer, directory } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: programIn(directory, ["--old"]) }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: .*initialize\)\.$/)
    const program = programIn(directory)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost", program, prompt: { message: "hello", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello")
    const resume = await until(() => runOf(writer, id).resume as { sessionId: string } | undefined, "the resume")
    await host.rest(id, "person")
    const store = join(directory, "fake-opencode")
    const aside = `${store}-aside`
    renameSync(store, aside)
    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/^OpenCode could not load its session \(.+\); the conversation was not revived and its session is kept for the next try\.$/)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(runOf(writer, id).resume).toEqual(resume)
    renameSync(aside, store)
    await host.revive(id, { by: "person", then: "continue", program })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the replayed history")
    expect(runOf(writer, id).resume).toEqual(resume)
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the retry" }, PERSON)
    await settledOnRecord(host, writer, id, "You said: after the retry")
  })

  test("a resting conversation read from its events alone revives its source to read the history before switching", async () => {
    const { host, writer, directory } = await world()
    const program = programIn(directory)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "OpenCode switch", program, prompt: { message: "hello opencode", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello opencode")
    await host.rest(id, "person")
    expect(await host.readRestingTranscript(runOf(writer, id), program.transport)).toEqual([])
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target, { source: program })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.summary.epoch).toBe(3)
    expect(recordOf(writer, id)!.alive).toBe(true)
    const carried = await carriedText(writer, id)
    expect(carried).toContain("hello opencode")
    expect(carried).toContain("You said: hello opencode")
    expect(notesOf(host.transcript(id)?.items)).toEqual(["Switched from OpenCode to fake-b. fake-b gets this conversation's earlier history with your next message."])
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on the new program" }, PERSON), "on the new program")
    expect(handedOf(run.stateDir!)).toContain("You said: hello opencode")
    await host.rest(id, "person")
  })

  test("a resting switch whose source program is not at hand carries what Tend holds and says, in the revive's own words, what could not be loaded", async () => {
    const { host, writer, directory } = await world()
    const program = programIn(directory)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "OpenCode unrevivable", program, prompt: { message: "hello opencode", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: hello opencode")
    const resume = await until(() => runOf(writer, id).resume as { sessionId: string } | undefined, "the resume")
    await host.rest(id, "person")
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(recordOf(writer, id)!.alive).toBe(true)
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toStartWith("Switched from opencode to fake-b. fake-b gets this conversation's earlier history with your next message. The earlier history on opencode could not be loaded (")
    expect(note).toContain("configured program unavailable; restore its station/adapter to resume")
    expect(note).toContain(`so only what Tend itself carried is here; all of it is still in opencode's own store, under its session ${JSON.stringify(resume)}.`)
    await host.rest(id, "person")
  })

  test("a lost OpenCode session switches to another program with Tend's own carried rows and a note naming the session, in OpenCode's own words", async () => {
    const { host, writer, directory } = await world()
    const program = programIn(directory)
    const earlier = { ...fakeAgent({ executable: process.execPath }), id: "fake-a" }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Into OpenCode", program: earlier, prompt: { message: "before opencode", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: before opencode")
    await host.switchProgram(id, program, { source: earlier })
    await host.prompt(id, { delivery: "queue", recall: null, message: "on opencode" }, PERSON)
    await settledOnRecord(host, writer, id, "End Tend portable history")
    const resume = await until(() => runOf(writer, id).resume as { sessionId: string } | undefined, "the OpenCode resume")
    await host.rest(id, "person")
    renameSync(join(directory, "fake-opencode"), join(directory, "fake-opencode-aside"))
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target, { source: program })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    const carried = await carriedText(writer, id)
    expect(carried).toContain("before opencode")
    expect(carried).toContain("You said: before opencode")
    expect(carried).not.toContain('"text":"on opencode"')
    const notes = notesOf(host.transcript(id)?.items)
    const note = notes.at(-1)!
    expect(note).toStartWith("Switched from OpenCode to fake-b. fake-b gets this conversation's earlier history with your next message. The earlier history on OpenCode could not be loaded (")
    expect(note).toContain("OpenCode could not load its session (")
    expect(note).toContain("its session is kept for the next try")
    expect(note).toContain("so only what Tend itself carried is here;")
    expect(note).toContain(`all of it is still in OpenCode's own store, under its session ${JSON.stringify(resume)}.`)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on fake-b" }, PERSON), "on fake-b")
    expect(handedOf(run.stateDir!)).toContain("You said: before opencode")
    await host.rest(id, "person")
  })

  test("a fork opens a new lane on the retained history once and its revive keeps the prefix and the next prompt", async () => {
    const { host, writer, directory } = await world()
    const program = programIn(directory)
    const usersOf = (state: ReturnType<ConversationHost["transcript"]>): string[] =>
      (state?.items ?? [])
        .filter(row => row.item.role === "user")
        .map(row => row.item.parts.map(part => part.kind === "text" ? part.text : "").join(""))
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fork source", program, prompt: { message: "first", voice: PERSON } })
    await settledOnRecord(host, writer, id, "You said: first")
    await host.prompt(id, { delivery: "queue", recall: null, message: "second" }, PERSON)
    await settledOnRecord(host, writer, id, "You said: second")
    const sourceHistory = JSON.stringify(host.transcript(id)!.items)
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" &&
      row.item.parts.some(part => part.kind === "text" && part.text === "second"))!.cursor!
    const forked = await host.fork(id, point, { program })
    expect(forked.text).toBe("second")
    expect(forked.id).not.toBe(id)
    expect(JSON.stringify(host.transcript(id)!.items)).toBe(sourceHistory)
    expect(runOf(writer, forked.id!).draft).toBe("second")
    const branch = host.transcript(forked.id!)!
    expect(usersOf(branch)).toEqual(["first"])
    expect(branch.status).toBe("idle")
    await host.prompt(forked.id!, { delivery: "queue", recall: null, message: "third" }, PERSON)
    await settledOnRecord(host, writer, forked.id!, "third")
    expect(usersOf(host.transcript(forked.id!))).toEqual(["first", "third"])
    expect(usersOf(host.transcript(forked.id!)).some(text => text.includes("Tend portable history"))).toBe(false)
    await host.rest(forked.id!, "person")
    await host.revive(forked.id!, { by: "person", then: "continue", program })
    await until(() => host.transcript(forked.id!)?.status === "idle" ? true : undefined, "the revived branch")
    await host.prompt(forked.id!, { delivery: "queue", recall: null, message: "fourth" }, PERSON)
    await settledOnRecord(host, writer, forked.id!, "You said: fourth")
    const revivedUsers = usersOf(host.transcript(forked.id!))
    expect(revivedUsers).toEqual(["first", "third", "fourth"])
    expect(revivedUsers.filter(text => text === "first")).toHaveLength(1)
  })
})


describe("a stop the person asked for wears stopping until the program has stopped", () => {
  const sleeper = () => ({ ...fakeAgent({ executable: process.execPath }), id: "fake-a" })

  const statusesWhile = async (writer: StateWriter, id: string, act: () => Promise<unknown>): Promise<string[]> => {
    const statuses: string[] = []
    let previous = runOf(writer, id).summary.status
    const unsubscribe = writer.subscribe((document) => {
      const run = document.stations.flatMap(station => station.sessions).find(session => session.id === id)?.run
      const status = run?.kind === "conversation" ? run.summary.status : undefined
      if (status !== undefined && previous !== status) {
        statuses.push(status)
        previous = status
      }
    })
    try { await act() } finally { unsubscribe() }
    return statuses
  }

  test("an abort lands stopping on the glance before the turn settles, and the next turn runs as running", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Stops", program: sleeper() }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep forever" }, PERSON)
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the running turn")
    const statuses = await statusesWhile(writer, id, async () => {
      await host.abort(id, "person")
      await until(() => runOf(writer, id).summary.status === "idle" ? true : undefined, "the settle")
    })
    expect(statuses).toEqual(["stopping", "idle"])
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep again" }, PERSON)
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the next turn")
    await host.abort(id, "person")
    await host.rest(id, "person")
  })

  test("an abort of a settled conversation never says stopping", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Idle", program: sleeper() }, "first attempt")
    const statuses = await statusesWhile(writer, id, () => host.abort(id, "person"))
    expect(statuses).not.toContain("stopping")
    expect(runOf(writer, id).summary.status).toBe("idle")
    await host.rest(id, "person")
  })

  test("a rest says stopping while the child is taken, then exited", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Rests", program: sleeper() }, "first attempt")
    const statuses = await statusesWhile(writer, id, () => host.rest(id, "person"))
    expect(statuses).toEqual(["stopping", "exited"])
  })
})

describe("releasing idle conversations", () => {
  const MINUTES = 15
  const IDLE_MS = MINUTES * 60_000
  const releasing = async (minutes: number | null) => {
    const clock = manualTimers({ startsAt: 0 })
    const { host, writer, owner } = await world({ hostTimers: clock.timers, hostClock: clock })
    if (minutes !== null) await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: minutes } } }))
    return { clock, host, writer, owner }
  }

  test("a settled conversation is released after the idle minutes the agents policy names: its program stops, its record stays, marked as the daemon's", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Idle", program: fakeProgram }, "first attempt")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release")
    expect(runOf(writer, id).rest.kind).toBe("released")
    expect(runOf(writer, id).interruptedTurn).toBeUndefined()
    expect(host.transcript(id)).toBeUndefined()
  })

  test("a start that failed, then a program switch that stood, then a release: mail wakes the conversation again (fern-lynx, 2026-10-17)", async () => {
    const { clock, host, writer, owner } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switched", program: fakeProgram }, "first attempt")
    await host.rest(id, "person")
    const configuredAs = (configured: ConversationRunRecord["configured"]) => writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id ? mapConversationRun(session, (run) => ({ ...run, configured })) : session),
      })),
    }))
    await configuredAs({ model: { provider: "fake", modelId: "refused" } })
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/refused its configuration/)
    await configuredAs({})
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release")

    const delivery = createMailDelivery({
      scope: owner,
      writer,
      machineId: recordOf(writer, id)!.machine,
      timers: clock.timers,
      now: clock.now,
      note: () => {},
      warn: () => {},
      port: {
        markBusyStuck: () => {},
        readinessOf: () => MAIL_READY,
        revive: (recipient) => host.revive(recipient, { by: "automatic", then: "continue", program: target }),
        deliverMail: (recipient, message, how, when) => host.deliverMail(recipient, message, how, when),
      },
    })
    delivery.start()
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? { ...session, mail: { revision: 1, bytes: 9, spoken: 0, messages: [{ id: "msg-1", revision: 1, from: { kind: "user" as const }, body: "read this", createdAt: new Date(0).toISOString(), when: "now" as const, meta: { delivery: "queue" as const } }] } }
          : session),
      })),
    }))
    await delivery.settled()
    expect(recordOf(writer, id)?.alive).toBe(true)
    await until(() => said(host, id).includes("read this") ? true : undefined, "the mail spoken")
    await host.rest(id, "person")
  })

  test("a turn that starts before the idle minutes are up keeps the conversation, and its next settle counts afresh", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Busy", program: fakeProgram }, "first attempt")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS - 60_000)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    await clock.advance(60_000)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release after the second settle")
  })

  test("a revived conversation given a later prompted turn is not released at the first timer's deadline but afterIdleMinutes after the later settle", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Revived turn", program: fakeProgram })
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(() => recordOf(writer, id)?.alive === true ? true : undefined, "the revive")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS - 60_000)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "later attempt" }, PERSON), "later attempt")
    await clock.advance(60_000)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release after the later settle")
  })

  test("an idle conversation with its program's own background work open is not released until a background event closes it", async () => {
    const clock = manualTimers({ startsAt: 0 })
    const child = controlledPiChild()
    const { host, writer } = await world({ hostTimers: clock.timers, hostClock: clock, spawnProcess: () => child.process as never })
    await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: MINUTES } } }))
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Background", program: backgroundProgram("fake-pi-background") })
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    child.speak({ type: "background_test", tasks: 1 })
    await until(() => host.transcript(id)?.backgroundTasks === 1 ? true : undefined, "the open task")
    await clock.advance(IDLE_MS)
    expect(recordOf(writer, id)?.alive).toBe(true)
    child.speak({ type: "background_test", tasks: 0 })
    await until(() => host.transcript(id)?.backgroundTasks === 0 ? true : undefined, "the closed task")
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release after the background work ended")
  })

  test("a conversation spawned kept alive stays past the idle minutes while one beside it is released, and no longer kept alive it is released in turn", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const kept = await spawnSettled(host, writer, { displayName: "Kept", program: fakeProgram, keepAlive: true }, "first attempt")
    const idle = await spawnSettled(host, writer, { displayName: "Idle", program: fakeProgram, keepAlive: false }, "first attempt")
    expect(runOf(writer, kept.id).keepAlive).toBe(true)
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, idle.id)?.alive === false ? true : undefined, "the idle one's release")
    await clock.advance(10 * IDLE_MS)
    expect(recordOf(writer, kept.id)?.alive).toBe(true)
    await host.keepAlive(kept.id, false)
    expect(runOf(writer, kept.id).keepAlive).toBe(false)
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, kept.id)?.alive === false ? true : undefined, "the release once no longer kept alive")
  })

  test("a conversation kept alive and let go again partway through its idle minutes waits them out from the moment it was let go", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const toggled = await spawnSettled(host, writer, { displayName: "Toggled", program: fakeProgram, keepAlive: false }, "first attempt")
    const idle = await spawnSettled(host, writer, { displayName: "Untouched", program: fakeProgram, keepAlive: false }, "first attempt")
    await clock.whenPending(pending => pending.filter(delay => delay === IDLE_MS).length >= 2)
    await clock.advance(IDLE_MS / 2)
    await host.keepAlive(toggled.id, true)
    await host.keepAlive(toggled.id, false)
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS / 2)
    await until(() => recordOf(writer, idle.id)?.alive === false ? true : undefined, "the untouched one's release")
    expect(recordOf(writer, toggled.id)?.alive).toBe(true)
    await clock.advance(IDLE_MS / 2)
    await until(() => recordOf(writer, toggled.id)?.alive === false ? true : undefined, "the release a full idle span after it was let go")
  })

  test("keeping a resting conversation alive records it and leaves it resting, and its revive is then never released", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const resting = await spawnSettled(host, writer, { displayName: "Resting", program: fakeProgram, keepAlive: false }, "first attempt")
    await host.rest(resting.id, "person")
    await host.keepAlive(resting.id, true)
    expect(recordOf(writer, resting.id)?.alive).toBe(false)
    expect(runOf(writer, resting.id).keepAlive).toBe(true)
    await host.revive(resting.id, { by: "person", then: "words", program: fakeProgram })
    await until(() => host.transcript(resting.id)?.status === "idle" ? true : undefined, "the revived conversation settling")
    await clock.advance(10 * IDLE_MS)
    expect(recordOf(writer, resting.id)?.alive).toBe(true)
    expect(runOf(writer, resting.id).keepAlive).toBe(true)
    await host.rest(resting.id, "person")
  })

  test("an idle conversation kept alive before its idle minutes are up is not released when they end, while one left idle beside it is", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const kept = await spawnSettled(host, writer, { displayName: "Kept late", program: fakeProgram, keepAlive: false }, "first attempt")
    const idle = await spawnSettled(host, writer, { displayName: "Left idle", program: fakeProgram, keepAlive: false }, "first attempt")
    await clock.whenPending(pending => pending.filter(delay => delay === IDLE_MS).length >= 2)
    await host.keepAlive(kept.id, true)
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, idle.id)?.alive === false ? true : undefined, "the idle one's release")
    expect(recordOf(writer, kept.id)?.alive).toBe(true)
    expect(runOf(writer, kept.id).rest.kind).toBe("none")
    await host.rest(kept.id, "person")
  })

  test("an idle conversation is re-armed when the idle minutes change: written after it settled, it is released that many minutes later", async () => {
    const { clock, host, writer } = await releasing(null)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Already idle", program: fakeProgram }, "first attempt")
    await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: MINUTES } } }))
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release under the new minutes")
  })

  test("shortened idle minutes take effect at once for a conversation already idle, and its older, longer timer releases nothing", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Shortened", program: fakeProgram }, "first attempt")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: 1 } } }))
    await clock.whenPending(pending => pending.includes(60_000))
    await clock.advance(60_000)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release under the shorter minutes")
  })

  test("idle minutes removed leave an idle conversation alive past its old deadline", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Unset", program: fakeProgram }, "first attempt")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await writer.write(({ agents: { release: _removed, ...agents } = {}, ...document }) => ({ ...document, agents }))
    await clock.advance(10 * IDLE_MS)
    for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => setImmediate(resolve))
    await host.rest(id, "person")
    expect(runOf(writer, id).rest.kind).toBe("none")
  })

  test("with no release written, a settled conversation stays", async () => {
    const { clock, host, writer } = await releasing(null)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Stays", program: fakeProgram }, "first attempt")
    await clock.advance(10 * IDLE_MS)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.rest(id, "person")
  })

  test("a subscriber open before the idle timer fires receives a last snapshot with exit null and status exited", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Watched", program: fakeProgram }, "first attempt")
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, line => lines.push(line))
    try {
      await clock.whenPending(pending => pending.includes(IDLE_MS))
      await clock.advance(IDLE_MS)
      await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release")
    } finally {
      unsubscribe()
    }
    const last = lines.filter((line): line is Extract<ConversationStreamLine, { type: "snapshot" }> => line.type === "snapshot").at(-1)
    expect(last?.state).toMatchObject({ status: "exited", exit: null })
  })

  test("no written document ever has a released session alive:false without its rest saying released", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const documents: StateDocument[] = []
    const unsubscribe = writer.subscribe(document => documents.push(document))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Marked", program: fakeProgram }, "first attempt")
    await clock.whenPending(pending => pending.includes(IDLE_MS))
    await clock.advance(IDLE_MS)
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release")
    unsubscribe()
    const unmarked = documents.filter(document => {
      const session = document.stations.flatMap(station => station.sessions).find(candidate => candidate.id === id)
      return session !== undefined && session.alive === false &&
        (session.run?.kind !== "conversation" || session.run.rest.kind !== "released")
    })
    expect(unmarked).toEqual([])
  })

  test("a person's rest() also broadcasts exit null and leaves the rest unreleased", async () => {
    const { host, writer } = await releasing(null)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Manual", program: fakeProgram }, "first attempt")
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, line => lines.push(line))
    try {
      await host.rest(id, "person")
    } finally {
      unsubscribe()
    }
    const last = lines.filter((line): line is Extract<ConversationStreamLine, { type: "snapshot" }> => line.type === "snapshot").at(-1)
    expect(last?.state).toMatchObject({ status: "exited", exit: null })
    expect(runOf(writer, id).rest.kind).toBe("none")
  })

  test("revive after a release sends hello with the next epoch to the still-open subscriber", async () => {
    const { clock, host, writer } = await releasing(MINUTES)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Woken", program: fakeProgram }, "first attempt")
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, line => lines.push(line))
    try {
      await clock.whenPending(pending => pending.includes(IDLE_MS))
      await clock.advance(IDLE_MS)
      await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release")
      await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
      await until(() => recordOf(writer, id)?.alive === true ? true : undefined, "the revive")
    } finally {
      unsubscribe()
    }
    const hellos = lines.filter((line): line is Extract<ConversationStreamLine, { type: "hello" }> => line.type === "hello")
    expect(hellos.at(-1)?.epoch).toBe(2)
  })
})

describe("mail held behind a turn is never lost", () => {
  const mailed = async (options: { spawnProcess?: NonNullable<Parameters<typeof world>[0]>["spawnProcess"]; program?: AgentProgramSpawn; report?: Report; note?: Report } = {}) => {
    const program = options.program ?? fakeProgram
    const { host, writer, runtime, directory } = await world({
      ...(options.spawnProcess === undefined ? {} : { spawnProcess: options.spawnProcess }),
      ...(options.report === undefined ? {} : { report: options.report }),
      ...(options.note === undefined ? {} : { note: options.note }),
    })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"),
      ...(options.report === undefined ? {} : { report: options.report }),
      ...(options.note === undefined ? {} : { note: options.note }),
    })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: program.id }),
      agentProgram: () => program,
      agentPrograms: () => [program],
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Supervisor", program })
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the long turn")
    await sessions.mail.send({ requestId: nextKey(), id, body: "your lane failed", delivery: "queue", when: "now" }, { kind: "user" })
    await until(() => host.transcript(id)?.queue.length === 1 ? true : undefined, "the held mail")
    return { host, writer, sessions, id }
  }

  const spokenOnce = async (host: ConversationHost, id: string): Promise<void> => {
    const mailTurns = () => (host.transcript(id)?.items ?? []).filter(entry => entry.item.role === "user" && JSON.stringify(entry.item.parts).includes("your lane failed"))
    await until(() => mailTurns().length > 0 && said(host, id).includes("You said:") ? true : undefined, "the mail spoken")
    expect(mailTurns()).toHaveLength(1)
  }

  test("a conversation put to rest mid-turn wakes to the mail it was holding", async () => {
    const { host, writer, sessions, id } = await mailed()
    await host.rest(id, "person")
    await spokenOnce(host, id)
    await sessions.mailDelivery.settled()
    expect(recordOf(writer, id)?.mail?.spoken).toBe(1)
    await host.rest(id, "person")
  })

  test("mail held when a conversation is put to rest goes back to its mailbox with an info line, no error and no \"dropped\", and is spoken after it wakes", async () => {
    const reports: string[] = []
    const notes: string[] = []
    const { host, writer, sessions, id } = await mailed({
      report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) },
      note: (...parts: unknown[]) => { notes.push(parts.map(String).join(" ")) },
    })
    await host.rest(id, "person")
    await spokenOnce(host, id)
    await sessions.mailDelivery.settled()
    expect(recordOf(writer, id)?.mail?.spoken).toBe(1)
    expect(reports.filter(line => line.includes(id))).toEqual([])
    expect([...reports, ...notes].filter(line => line.includes("dropped"))).toEqual([])
    expect(notes).toContain(`[tend] 1 held message(s) for "${id}" went back to its mailbox because it was put to rest; they go when it is revived.`)
    await host.rest(id, "person")
  })

  const heldAtRest = async (voice: PromptVoice, words: string) => {
    const reports: string[] = []
    const notes: string[] = []
    const { host } = await world({
      report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) },
      note: (...parts: unknown[]) => { notes.push(parts.map(String).join(" ")) },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Rested", program: fakeProgram })
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the long turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: words }, voice)
    await until(() => host.transcript(id)?.queue.length === 1 ? true : undefined, "the held prompt")
    const snapshots: ConversationState[] = []
    const unsubscribe = host.subscribe(id, line => { if (line.type === "snapshot") snapshots.push(line.state) })
    await host.rest(id, "person")
    unsubscribe()
    expect(snapshots.at(-1)?.status).toBe("exited")
    expect(snapshots.at(-1)?.queue.map(row => row.message)).toEqual([words])
    return { host, id, reports, notes }
  }

  const wokenTo = async (host: ConversationHost, id: string, words: string): Promise<void> => {
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(() => userTexts(host, id).some(text => text.includes(words)) && host.transcript(id)?.status === "idle" ? true : undefined, "the held prompt spoken")
    expect(userTexts(host, id).filter(text => text.includes(words))).toHaveLength(1)
    expect(host.transcript(id)?.queue).toEqual([])
  }

  test("a person's message held behind a turn stays queued when the conversation is put to rest, and is sent after it wakes", async () => {
    const { host, id, reports, notes } = await heldAtRest(PERSON, "my held words")
    await wokenTo(host, id, "my held words")
    expect([...reports, ...notes].filter(line => line.includes("dropped"))).toEqual([])
    expect(notes).toContain(`[tend] 1 held message(s) for "${id}" stay queued because it was put to rest; they go when it is revived (1 from the person).`)
    await host.rest(id, "person")
  })

  test("a station's prompt held behind a turn stays queued when the conversation is put to rest, and is sent after it wakes", async () => {
    const { host, id, reports, notes } = await heldAtRest(spokenByStation("workers"), "station held words")
    await wokenTo(host, id, "station held words")
    expect([...reports, ...notes].filter(line => line.includes("dropped"))).toEqual([])
    expect(notes).toContain(`[tend] 1 held message(s) for "${id}" stay queued because it was put to rest; they go when it is revived (1 from station "workers").`)
    await host.rest(id, "person")
  })

  test("held mail a dying program never read is still reported dropped", async () => {
    const reports: string[] = []
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, id } = await mailed({
      report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) },
      note: () => {},
      spawnProcess: input => {
        const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        spawned.push(child)
        return child
      },
    })
    spawned[0]!.kill()
    await spokenOnce(host, id)
    expect(reports).toContain(`[tend] 1 held message(s) for "${id}" were dropped because its agent program exited (1 mail).`)
    await host.rest(id, "person")
  })

  test("a program that dies mid-turn is revived and hears the mail it was holding", async () => {
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, sessions, id } = await mailed({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      spawned.push(child)
      return child
    } })
    spawned[0]!.kill()
    await spokenOnce(host, id)
    await sessions.mailDelivery.settled()
    expect(recordOf(writer, id)?.mail?.spoken).toBe(1)
    await host.rest(id, "person")
  })
  const heldWhileRunning = async (spawnProcess?: NonNullable<Parameters<typeof world>[0]>["spawnProcess"]) => {
    const { host, writer } = await world(spawnProcess === undefined ? {} : { spawnProcess })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Holder", program: fakeProgram })
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the long turn")
    const { spoken } = await host.deliverMail(id, "held words", "queue", "now")
    const letGo = spoken.then(() => ({ error: undefined, alive: recordOf(writer, id)?.alive }), (error: unknown) => ({ error, alive: recordOf(writer, id)?.alive }))
    return { host, id, letGo }
  }

  test("held mail is let go only once the record says the conversation was put to rest, and says it was put to rest", async () => {
    const { host, id, letGo } = await heldWhileRunning()
    await host.rest(id, "person")
    const { error, alive } = await letGo
    expect(error).toBeInstanceOf(MailPutToRest)
    expect(alive).toBe(false)
  })

  test("held mail is let go only once the record says its program exited, as a failure", async () => {
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { letGo } = await heldWhileRunning(input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      spawned.push(child)
      return child
    })
    spawned[0]!.kill()
    const { error, alive } = await letGo
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(MailPutToRest)
    expect(alive).toBe(false)
  })

  test("held mail whose send is refused at the turn's end goes again", async () => {
    let hasRefused = false
    const refusingOnce: AgentProgramSpawn = {
      ...fakeProgram,
      transport: {
        ...fakeProgram.transport,
        encode: (request, context) => {
          if (!hasRefused && request.kind === "prompt" && request.message.includes("your lane failed")) {
            hasRefused = true
            throw new Error("the program refused this prompt once")
          }
          return fakeProgram.transport.encode(request, context)
        },
      },
    }
    const reports: string[] = []
    const { host, writer, sessions, id } = await mailed({ program: refusingOnce, report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) } })
    await host.abort(id, "tend")
    await spokenOnce(host, id)
    expect(hasRefused).toBe(true)
    await sessions.mailDelivery.settled()
    expect(recordOf(writer, id)?.mail?.spoken).toBe(1)
    await host.rest(id, "person")
  })
})

describe("a conversation's session scope ends with its program", () => {
  test("resting a conversation ends its scope once, only after its program is gone, and a turn in between keeps it", async () => {
    const ends: { pid: number | null; alive: boolean }[] = []
    let pid: number | null = null
    const memory = {
      wait: plentyOfMemory.wait,
      launch: async (_sessionId: string, program: Parameters<typeof plentyOfMemory.launch>[1]) => ({
        ...program,
        running: (running: number | null) => { pid = running },
        ended: () => { ends.push({ pid, alive: pid !== null && isRunning(pid) }) },
      }),
    }
    const { host } = await world({ memory })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Leaves things", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the first turn")
    expect(ends).toEqual([])
    await host.rest(id, "person")
    await until(() => ends.length > 0 ? true : undefined, "the scope ended")
    expect(ends).toEqual([{ pid, alive: false }])
  })
})

const isRunning = (pid: number): boolean => {
  try { process.kill(pid, 0); return true }
  catch { return false }
}

describe("a conversation waits for its machine's memory", () => {
  const scarceMemory = (options: { readonly cpuPercent: number | null } = { cpuPercent: null }) => {
    const runtime = createDaemonRuntime()
    const clock = testClock({ startsAt: 1_000_000_000_000 })
    let availableBytes = options.cpuPercent === null ? 4.5 * GIB : 16 * GIB
    let cpuPercent = options.cpuPercent
    const admission = createMemoryAdmission({
      scope: runtime.scope("services"),
      probe: { read: async () => ({ totalBytes: 32 * GIB, availableBytes }) },
      cpu: { read: async () => cpuPercent },
      cpuLimitSetting: () => 60,
      clock,
      floorSetting: () => 4 * GIB,
      report: () => {},
    })
    const memory = createStartMemory({ scope: runtime.scope("services"), admission, resident: { read: async () => null }, clock, report: () => {} })
    return {
      memory: { wait: memory.wait, launch: plentyOfMemory.launch },
      admission,
      frees: async () => { availableBytes = 16 * GIB; cpuPercent = null; await clock.advance(WAITING_RECHECK_MS) },
      dispose: () => runtime.dispose(),
    }
  }

  test("a new conversation is on the board at once, waiting, and starts when memory frees", async () => {
    const machine = scarceMemory()
    const { host, writer } = await world({ memory: machine.memory })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Waits", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => runOf(writer, id).summary.waitingForMemory !== undefined ? true : undefined, "the conversation waiting for memory")
    expect(recordOf(writer, id)?.alive).toBe(true)
    expect(said(host, id)).not.toContain("You said: hello")
    await machine.frees()
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the first turn after memory freed")
    expect(runOf(writer, id).summary.waitingForMemory).toBeUndefined()
    await machine.dispose()
  })

  test("an automatic start held by CPU pressure is on the board waiting for CPU, and starts when it drops", async () => {
    const machine = scarceMemory({ cpuPercent: 80 })
    const { host, writer } = await world({ memory: machine.memory })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Waits for CPU", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => runOf(writer, id).summary.waitingForMemory !== undefined ? true : undefined, "the conversation waiting for CPU")
    expect(runOf(writer, id).summary.waitingForMemory?.for).toBe("cpu")
    await machine.frees()
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "the first turn after CPU freed")
    expect(runOf(writer, id).summary.waitingForMemory).toBeUndefined()
    await machine.dispose()
  })

  test("a started conversation stops holding its memory in the line once its program is up", async () => {
    const machine = scarceMemory()
    const { host, writer } = await world({ memory: machine.memory })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Settles", program: fakeProgram })
    await until(() => runOf(writer, id).summary.waitingForMemory !== undefined ? true : undefined, "the conversation waiting for memory")
    await machine.frees()
    await until(() => recordOf(writer, id)?.alive === true && runOf(writer, id).summary.waitingForMemory === undefined ? true : undefined, "the conversation started")
    expect((await machine.admission.facts()).reservedBytes).toBe(0)
    await host.rest(id, "person")
    await machine.dispose()
  })

  test("words sent while it waits are heard once it starts", async () => {
    const machine = scarceMemory()
    const { host, writer } = await world({ memory: machine.memory })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Mail", program: fakeProgram })
    await until(() => runOf(writer, id).summary.waitingForMemory !== undefined ? true : undefined, "the conversation waiting for memory")
    const mail = host.deliverMail(id, "the brief", "queue", "now")
    await machine.frees()
    await mail
    await until(() => said(host, id).includes("You said: the brief") ? true : undefined, "the mail after memory freed")
    await machine.dispose()
  })

  test("mail that reaches a conversation a revive is still standing up is heard once it starts, not refused as resting", async () => {
    const admitted = Promise.withResolvers<void>()
    const reports: string[] = []
    let memory: Pick<Parameters<typeof createConversationHost>[0]["memory"], "wait"> = plentyOfMemory
    const { host, writer } = await world({ memory: { wait: (start) => memory.wait(start), launch: plentyOfMemory.launch }, report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stands up", program: fakeProgram })
    await host.rest(id, "person")
    memory = { wait: () => admitted.promise.then(() => ({ running: () => {} })) }
    const revived = host.revive(id, { by: "automatic", program: fakeProgram, then: "continue" })
    await until(() => recordOf(writer, id)?.alive === true ? true : undefined, "the revive standing it up")
    const mail = host.deliverMail(id, "the brief", "queue", "now")
    admitted.resolve()
    await revived
    await mail
    await until(() => said(host, id).includes("You said: the brief") ? true : undefined, "the mail once it started")
    expect(reports).toEqual([])
    await host.rest(id, "person")
  })

  test("a revive answers at once while it waits, and the conversation comes back when memory frees", async () => {
    const machine = scarceMemory()
    let memory: Pick<Parameters<typeof createConversationHost>[0]["memory"], "wait"> = plentyOfMemory
    const { host, writer } = await world({ memory: { wait: (start) => memory.wait(start), launch: plentyOfMemory.launch } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Rests", program: fakeProgram })
    await host.rest(id, "person")
    memory = machine.memory
    await host.revive(id, { by: "automatic", program: fakeProgram, then: "continue" })
    await until(() => runOf(writer, id).summary.waitingForMemory !== undefined ? true : undefined, "the revive waiting for memory")
    expect(recordOf(writer, id)?.alive).toBe(true)
    await machine.frees()
    await until(() => runOf(writer, id).summary.waitingForMemory === undefined && host.transcript(id)?.status === "idle" ? true : undefined, "the revived conversation")
    await machine.dispose()
  })
})

describe("a pi compaction outside a turn", () => {
  test("leaves the conversation idle, so the person's held message and their next one go at once without waiting for mail", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Compacted between turns", program: controlledProgram("pi-compacted-idle") })
    const prompts = () => child.written.filter((frame) => frame.type === "prompt").map((frame) => frame.message)
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "held while it works" }, PERSON)
    child.speak({ type: "agent_settled" })
    await until(() => prompts().includes("held while it works") ? true : undefined, "the held message")
    child.speak({ type: "agent_settled" })
    child.speak({ type: "compaction_start", reason: "threshold" })
    child.speak({ type: "compaction_end", reason: "threshold", aborted: false, willRetry: false })
    await until(() => host.transcript(id)?.busy === null && host.transcript(id)?.status === "idle" ? true : undefined, "the conversation idle after its compaction")
    await host.prompt(id, { delivery: "queue", recall: null, message: "the next words" }, PERSON)
    await until(() => prompts().includes("the next words") ? true : undefined, "the next words reaching pi without mail")
    expect(host.transcript(id)?.queue).toEqual([])
    await host.rest(id, "person")
  })
})

describe("sessions.prompt answers what became of the words", () => {
  const lifecycleChild = new URL("./test-support/pi-lifecycle-child.ts", import.meta.url).pathname
  const handlingProgram = (directory: string): AgentProgramSpawn => ({ id: "lifecycle-fixture", effort: { kind: "none" }, transport: piTransport(),
    command: () => ({ executable: process.execPath, args: [lifecycleChild, "--control-directory", directory, "--handle-prompts"] }) })

  test("a prompt the program takes normally answers that a turn started", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Started", program: fakeProgram })
    expect(await host.prompt(id, { delivery: "queue", recall: null, message: "hello" }, PERSON)).toEqual({ turn: "started" })
  })

  test("a prompt the program takes without starting a turn answers that it was handled", async () => {
    const { host } = await world()
    const control = fixtureDirectory("tend-prompt-answer-handled-")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Handled", program: handlingProgram(control) })
    expect(await host.prompt(id, { delivery: "queue", recall: null, message: "handled words" }, PERSON)).toEqual({ turn: "handled" })
  })

  test("a prompt queued behind a running turn answers that Tend held it", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Held", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the long turn")
    expect(await host.prompt(id, { delivery: "queue", recall: null, message: "held words" }, PERSON)).toEqual({ turn: "held" })
    await host.abort(id, "person")
  })

  test("a retry under a requestId whose words already went answers that it was repeated", async () => {
    const { host, writer, runtime, directory } = await world()
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Repeated", program: fakeProgram })
    expect(await sessions.userVerbs().prompt({ id, message: "say it once", delivery: "queue", recall: null, requestId: "retry-one" })).toEqual({ turn: "started" })
    expect(await sessions.userVerbs().prompt({ id, message: "say it once", delivery: "queue", recall: null, requestId: "retry-one" })).toEqual({ turn: "repeated" })
  })
})

describe("a restart continues every turn it cut off, whoever started it", () => {
  const CONTINUED = "You said: Continue the interrupted work."

  const restart = async (directory: string, memory?: Pick<StartMemory, "wait"> & Pick<SessionMemory, "launch">) => {
    for (const entry of worlds.splice(0)) {
      await entry.host.stop()
      await entry.writer.close()
      await entry.runtime.dispose()
    }
    const rebooted = await rebootedWorld(directory, memory === undefined ? {} : { memory })
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(), stands: standsIn(() => rebooted.writer.current(), "local"), machineId: "local",
      revive: revived => rebooted.host.revive(revived, { by: "automatic", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    return { ...rebooted, swept }
  }

  const cutOff: ReadonlyArray<{ started: string; start: (host: ConversationHost) => Promise<string> }> = [
    {
      started: "the person",
      start: async host => (await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Person", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })).id,
    },
    {
      started: "mail from another agent that woke it",
      start: async host => {
        const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Mailed", program: fakeProgram })
        await host.rest(id, "tend")
        await host.revive(id, { by: "automatic", then: "continue", program: fakeProgram })
        await (await host.deliverMail(id, "from session called-lead: sleep", "queue", "now")).spoken
        return id
      },
    },
    {
      started: "a station relaying the person's words",
      start: async host => {
        const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Relayed", program: fakeProgram })
        await host.prompt(id, { delivery: "queue", recall: "sleep", message: "sleep" }, PERSON)
        return id
      },
    },
    {
      started: "a station",
      start: async host => (await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Station", program: fakeProgram, prompt: { message: "sleep", voice: spokenByStation("workers") } })).id,
    },
  ]

  for (const { started, start } of cutOff) {
    test(`a turn ${started} started that the restart cut off continues`, async () => {
      const { host, writer, directory } = await world()
      const id = await start(host)
      await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
      const rebooted = await restart(directory)
      expect(rebooted.swept).toEqual({ attempted: [id], failed: [] })
      await until(() => said(rebooted.host, id).includes(CONTINUED) ? true : undefined, "the cut-off turn continued")
      await until(() => runOf(rebooted.writer, id).interruptedTurn === undefined ? true : undefined, "the mark cleared")
    })
  }

  test("a turn the person stopped does not continue after a restart", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stopped", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
    await host.abort(id, "person")
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the stopped turn")
    const rebooted = await restart(directory)
    expect(rebooted.swept).toEqual({ attempted: [], failed: [] })
    expect(runOf(rebooted.writer, id).interruptedTurn).toBeUndefined()
  })

  test("a turn the person stopped whose program had not yet settled when the daemon stopped is not marked cut off", async () => {
    const child = controlledPiChild("abort")
    const { host, writer } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stopping", program: fakeProgram })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn running")
    const stopped = host.abort(id, "person")
    await until(() => child.written.some(frame => frame.type === "abort") ? true : undefined, "the stop sent")
    child.release()
    await stopped
    expect(host.transcript(id)?.status).toBe("running")
    await host.stop()
    expect(runOf(writer, id).rest.kind).toBe("released")
    expect(runOf(writer, id).interruptedTurn).toBeUndefined()
  })

  test("a Stop that met no turn does not keep the next turn from continuing after a restart", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stopped idle", program: fakeProgram })
    await host.abort(id, "person")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
    const rebooted = await restart(directory)
    expect(rebooted.swept).toEqual({ attempted: [id], failed: [] })
    await until(() => said(rebooted.host, id).includes(CONTINUED) ? true : undefined, "the cut-off turn continued")
  })

  test("a turn the person put to rest mid-turn does not continue after a restart", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Rested", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
    await host.rest(id, "person")
    const rebooted = await restart(directory)
    expect(rebooted.swept).toEqual({ attempted: [], failed: [] })
    expect(recordOf(rebooted.writer, id)?.alive).toBe(false)
  })

  test("after a restart only the session with work cut off waits for memory; one whose turn had ended starts only when something is sent to it", async () => {
    const { host, writer, directory } = await world()
    const ended = (await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Ended", program: fakeProgram, prompt: { message: "hello", voice: spokenByStation("workers") } })).id
    await until(() => said(host, ended).includes("You said: hello") && runOf(writer, ended).summary.status === "idle" ? true : undefined, "the ended turn")
    expect(host.transcript(ended)?.turnEnd).toEqual({ kind: "ended" })
    const cut = (await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Cut", program: fakeProgram, prompt: { message: "sleep", voice: spokenByStation("workers") } })).id
    await until(() => runOf(writer, cut).summary.status === "running" ? true : undefined, "the turn running")
    const waited: string[] = []
    const rebooted = await restart(directory, { wait: async (start) => { waited.push(start.key); return { running: () => {} } }, launch: plentyOfMemory.launch })
    expect(rebooted.swept).toEqual({ attempted: [cut], failed: [] })
    expect(waited).toEqual([cut])
    expect(recordOf(rebooted.writer, ended)?.alive).toBe(false)
    await rebooted.host.revive(ended, { by: "automatic", then: "words", program: fakeProgram })
    expect(waited).toEqual([cut, ended])
  })

  test("a turn that finished before the restart does not continue", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Finished", program: fakeProgram, prompt: { message: "hello", voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: hello") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the finished turn")
    const rebooted = await restart(directory)
    expect(rebooted.swept).toEqual({ attempted: [], failed: [] })
    expect(runOf(rebooted.writer, id).interruptedTurn).toBeUndefined()
  })
})
