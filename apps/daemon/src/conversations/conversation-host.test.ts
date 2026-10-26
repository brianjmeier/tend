import { uploadTestFile } from "../test-support/machine-file-uploads"
import { plentyOfMemory } from "../test-support/memory"
import { createMemoryAdmission, GIB, WAITING_RECHECK_MS } from "../machines/memory-admission"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { createSessionBoards, unlinkSessionInDocument } from "../sessions/session-boards"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { createMailDelivery, MAIL_READY, MailPutToRest } from "../sessions/mail-delivery"
import { createSessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { buildProcedures } from "../transport/procedures"
import { makeTendHandle } from "../sessions/tend-handle"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { chmod, realpath, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { appendFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { Readable } from "node:stream"

import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createDurableDocument } from "../state/durable-document"
import { OwnerFileCommitUncertainError, syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { isConfiguredAgentSession, mapConversationRun, projectSnapshot, type ConversationRunRecord, type ConversationSummary, type SessionRecord, type StateDocument } from "../state/state-document"
import { createMachineFileStore, type MachineFileStore } from "../machines/machine-files"
import { MAIL_DELIVERY_HEADER, mailDeliveryText, spokenTurnKey } from "../../../../packages/protocol/src/conversation-pages"
import { CONVERSATION_DRAFT_MAX_BYTES, HANDOFF_FROM_SOURCE, HANDOFF_REQUEST, compactOnTarget, SIGNED_OUT_WINDOW, type AgentChoice, type FallbackRules, type HandoffStrategy, type UsageLimit, type AgentProgram, type ChildTransport, type ConversationAskRequest, type ConversationEvent, type ConversationItem, type ConversationTransport, type TranscriptRootsInput } from "../../../../packages/tend/src/index"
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
  type ConversationChild,
  type ConversationHost,
  type ConversationPolicy,
  type SignedOutNotice,
  type ConversationStreamLine,
  type TranscriptFileOps,
  type TranscriptFileStat,
} from "./conversation-host"
import { contextPercentOf, summarizeConversation, textOfItem, type ConversationRow, type ConversationState } from "./conversation-state"
import { captureTranscriptAccess, intendedTranscriptRoots } from "./transcript-access"
import { readHandoffRows, writeHandoffFiles } from "./handoff-file"
import { HANDOFF_HISTORY_FILE, HANDOFF_OPEN, handoffNonce, returnWordsOf } from "./conversation-handoff"
import { openAgentAccounts, type ExhaustionEntry } from "./agent-accounts"
import { bindAccounts } from "../bootstrap/account-bindings"
import { askCountsOf } from "../../../../packages/protocol/src/session-ask"
import { peersOf } from "../sessions/session-peers"
import { ReplayRefusal } from "./fanout"
import { decodeProgramFace } from "../../../../packages/protocol/src/decode"
import { decodeConversationItem } from "../../../../packages/protocol/src/conversation-wire"
import { processGroupLedger } from "./process-groups"
import { prepareLaunchFiles } from "./launch-files"
import { reviveRestedByDaemon } from "../bootstrap/boot-revive"
import type { ChildSpawn } from "./child"
import { alive, spawnDetachedGroup } from "./test-support/detached-group"
import { manualTimers, type ManualTimers } from "./test-support/manual-timers"
import { realClock, realTimers, type Clock, type Timers } from "../runtime/timers"
import { until } from "./test-support/waits"

import { createDaemonRuntime, type DaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { launchEnvironmentOf } from "../runtime/launch-environment"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const PLENTY_OF_FREE_STORAGE = async (): Promise<number> => 1024 ** 4

const temporary = temporaryDirectories()

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname
const FAKE_PI_BIN = new URL("../../../../tests/acceptance/agents/fake-pi", import.meta.url).pathname

const piProgram = (id: string, ...extra: string[]): AgentProgramSpawn => ({
  id,
  effort: { kind: "live", levels: ["off", "minimal", "low", "medium", "high", "xhigh"] },
  transport: piTransport(),
  command: ({ stateDir, resume }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", piSessionFileOf(stateDir, resume), ...extra],
  }),
})

const fakeProgram = piProgram("fake-pi")
const slowCompactProgram = piProgram("fake-pi-slow-compact", "--compact-delay-ms", "200")
const longCompactProgram = piProgram("fake-pi-long-compact", "--compact-delay-ms", "10000")

const handDrivenPiChild = (refuses: (command: string) => boolean = () => false) => {
  const encoder = new TextEncoder()
  let emit = (_bytes: Uint8Array): void => {}
  let finish = (): void => {}
  const stdout = new ReadableStream<Uint8Array>({ start(controller) {
    emit = (bytes) => { controller.enqueue(bytes) }
    finish = () => { try { controller.close() } catch {  } }
  } })
  const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
  const exit = Promise.withResolvers<number>()
  const speak = (frame: unknown): void => { emit(encoder.encode(`${JSON.stringify(frame)}\n`)) }
  const write = (chunk: unknown): number => {
    const text = typeof chunk === "string" ? chunk : String(chunk)
    const line = text.endsWith("\n") ? text.slice(0, -1) : text
    if (line !== "") {
      const frame = JSON.parse(line) as Record<string, unknown>
      if (typeof frame.id === "string") {
        const refused = refuses(String(frame.type))
        speak(refused
          ? { type: "response", id: frame.id, command: frame.type, success: false, error: "the program refused the command" }
          : { type: "response", id: frame.id, command: frame.type, success: true, data: {} })
        if (!refused && frame.type === "prompt") {
          speak({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hello" } })
        }
      }
    }
    return text.length
  }
  return {
    process: {
      stdout,
      stderr,
      stdin: { write, flush: () => 0, end: () => 0 },
      kill: () => { finish(); exit.resolve(0) },
      exited: exit.promise,
    },
    speak,
  }
}

const controlledPiChild = (heldVerb: "respond" | "abort" | "prompt" = "respond") => {
  const encoder = new TextEncoder()
  let emit = (_bytes: Uint8Array): void => {}
  const stdout = new ReadableStream<Uint8Array>({ start(controller) { emit = (bytes) => { controller.enqueue(bytes) } } })
  const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
  const exit = Promise.withResolvers<number>()
  const speak = (frame: unknown): void => { emit(encoder.encode(`${JSON.stringify(frame)}\n`)) }
  const written: Record<string, unknown>[] = []
  const held: { id: string; command: string }[] = []
  let isHolding = true
  let isRefusing = false
  const answer = (id: string, command: string): void => {
    const holds = heldVerb === "abort" ? command === "abort" : heldVerb === "prompt" ? command === "prompt" : id.includes("#respond")
    if (holds && isHolding) { held.push({ id, command }); return }
    if (holds && isRefusing) { speak({ type: "response", id, command, success: false, error: "the proof read refused" }); return }
    speak({ type: "response", id, command, success: true, data: {} })
  }
  const write = (chunk: unknown): number => {
    const text = typeof chunk === "string" ? chunk : String(chunk)
    const line = text.endsWith("\n") ? text.slice(0, -1) : text
    if (line !== "") {
      const frame = JSON.parse(line) as Record<string, unknown>
      written.push(frame)
      if (typeof frame.id === "string") answer(frame.id, String(frame.type))
    }
    return text.length
  }
  return {
    process: {
      stdout,
      stderr,
      stdin: { write, flush: () => 0, end: () => 0 },
      kill: () => { exit.resolve(0) },
      exited: exit.promise,
    },
    speak,
    written,
    release: (): void => { isHolding = false; for (const item of held.splice(0)) answer(item.id, item.command) },
    refuse: (): void => { isRefusing = true; isHolding = false; for (const item of held.splice(0)) answer(item.id, item.command) },
  }
}

const PRESENT = process.execPath

const controlledProgram = (id: string): AgentProgramSpawn => ({
  id,
  effort: { kind: "none" },
  transport: piTransport(),
  command: () => ({ executable: PRESENT, args: [] }),
})

const immediateAckProgram = (id: string): AgentProgramSpawn => {
  const pi = piTransport()
  const transport: ConversationTransport = {
    ...pi,
    encode: (request, station) => request.kind === "respond" ? [] : pi.encode(request, station),
  }
  return { id, effort: { kind: "none" }, transport, command: () => ({ executable: PRESENT, args: [] }) }
}

const backgroundProgram = (id: string): AgentProgramSpawn => {
  const pi = piTransport()
  const transport: ConversationTransport = {
    ...pi,
    decode: (frame, previous, context) => {
      if (typeof frame === "object" && frame !== null) {
        const spoken = frame as { readonly type?: unknown; readonly tasks?: unknown }
        if (spoken.type === "background_test" && typeof spoken.tasks === "number") {
          return { events: [{ kind: "background", tasks: spoken.tasks }], memo: previous }
        }
      }
      return pi.decode(frame, previous, context)
    },
  }
  return { id, effort: { kind: "none" }, transport, command: () => ({ executable: PRESENT, args: [] }) }
}

const FROM_WORKERS = { kind: "station", stationId: "workers", title: "Workers" } as const

const askFrame = (requestId: string): unknown => ({ type: "extension_ui_request", id: requestId, method: "confirm", title: "Run the controlled thing?", message: "one controlled ask" })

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

const heldCompactProgram = (release: string): AgentProgramSpawn =>
  piProgram("fake-pi-held-compact", "--compact-release", release)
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

const TEST_ENVIRONMENT: Record<string, string | undefined> = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }

const fixtureDirectories: string[] = []
const fixtureDirectory = (prefix: string) => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  fixtureDirectories.push(directory)
  return directory
}

const worlds: { host: ConversationHost; writer: StateWriter; runtime: DaemonRuntime; cleanupClock?: ManualTimers }[] = []

const disposeWithClock = async (runtime: DaemonRuntime, clock: ManualTimers): Promise<void> => {
  let stopped = false, settled = false
  const disposed = runtime.dispose().finally(() => { settled = true })
  void disposed.catch(() => {})
  const drive = async () => {
    let at = performance.now()
    while (!settled && !stopped) {
      await Bun.sleep(1)
      const now = performance.now()
      const elapsed = now - at
      at = now
      if (!settled && !stopped && clock.armed() > 0) await clock.advance(Math.min(elapsed, 50))
    }
    await disposed
  }
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([drive(), new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("The manual-clock fixture did not dispose within 5 seconds.")), 5_000)
    })])
  } finally {
    stopped = true
    if (timeout !== undefined) clearTimeout(timeout)
  }
}

type WriterFaults = {
  write?: StateWriter["write"]
  writeIfChanged?: StateWriter["writeIfChanged"]
}
const faultable = (writer: StateWriter, faults: WriterFaults): StateWriter => ({
  files: writer.files,
  current: () => writer.current(),
  change: (update, beforePublish) => writer.change(update, beforePublish),
  write: (update, beforePublish) => (faults.write ?? writer.write)(update, beforePublish),
  writeIfChanged: (update, beforePublish) => (faults.writeIfChanged ?? writer.writeIfChanged)(update, beforePublish),
  subscribe: (listener) => writer.subscribe(listener),
  close: () => writer.close(),
})

const world = async (fileOptions: {
  randomId?: () => string
  now?: () => number
  hostClock?: Pick<Clock, "now">
  hostTimers?: Timers
  cleanupClock?: ManualTimers
  temporaryLeaseMs?: number
  spawnProcess?: Parameters<typeof createConversationHost>[0]["spawnProcess"]
  replayBudget?: Parameters<typeof createConversationHost>[0]["replayBudget"]
  startingAgentLifecycle?: Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]
  transcriptFileOps?: Parameters<typeof createConversationHost>[0]["transcriptFileOps"]
  adapterBin?: boolean
  launchPath?: string
  report?: Report
  cwd?: () => string
  policy?: ConversationPolicy
  memory?: Parameters<typeof createConversationHost>[0]["memory"]
  gate?: { gated: (door: string) => boolean; judgeCall: Parameters<typeof createConversationHost>[0]["judgeCall"] }
  toolsListed?: (child: ConversationChild) => Promise<void>
} = {}): Promise<{
  host: ConversationHost
  writer: StateWriter
  runtime: DaemonRuntime
  owner: DaemonScope
  directory: string
  files: MachineFileStore
  faults: WriterFaults
  turns: string[]
  prompted: { sessionId: string; words: string }[]
}> => {
  const directory = fixtureDirectory("tend-conversation-")
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 0,
        draw: null,
        view: null,
        conditions: [],
        sessions: [],
      },
    ],
  }))
  const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE,
    scope: runtime.scope("services"),
    machineId: "local",
    directory: join(directory, "files"),
    ...fileOptions,
  })
  const owner = runtime.scope("services")
  const faults: WriterFaults = {}
  const turns: string[] = []
  const prompted: { sessionId: string; words: string }[] = []
  const { launchPath } = fileOptions
  const host = createConversationHost({ memory: fileOptions.memory ?? plentyOfMemory, randomId: fileOptions.randomId ?? TEST_IDS,
    launchEnvironment: launchEnvironmentOf(launchPath === undefined ? TEST_ENVIRONMENT : { ...TEST_ENVIRONMENT, PATH: launchPath }),
    scope: owner,
    turnBegan: (id) => { turns.push(id) },
    personPrompted: (sessionId, words) => { prompted.push({ sessionId, words }) },
    toolsListed: fileOptions.toolsListed ?? (async () => {}),
    gated: fileOptions.gate?.gated ?? (() => false),
    judgeCall: fileOptions.gate?.judgeCall ?? (async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false })),
    spawnProcess: fileOptions.spawnProcess,
    replayBudget: fileOptions.replayBudget,
    startingAgentLifecycle: fileOptions.startingAgentLifecycle,
    ...(fileOptions.report === undefined ? {} : { report: fileOptions.report }),
    ...(fileOptions.cwd === undefined ? {} : { cwd: fileOptions.cwd }),
    ...(fileOptions.policy === undefined ? {} : { policy: fileOptions.policy }),
    timers: fileOptions.hostTimers ?? realTimers,
    clock: fileOptions.hostClock ?? realClock,
    boot: HOST_BOOT,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    ...(fileOptions.adapterBin === true ? { programAdapterBinDirectory: join(directory, "adapter-bin") } : {}),
    ...(fileOptions.transcriptFileOps === undefined ? {} : { transcriptFileOps: fileOptions.transcriptFileOps }),
    files,
    writer: faultable(writer, faults),
  })
  worlds.push({ host, writer, runtime, ...(fileOptions.cleanupClock === undefined ? {} : { cleanupClock: fileOptions.cleanupClock }) })
  return { host, writer, runtime, owner, directory, files, faults, turns, prompted }
}

const HOST_BOOT = 1_000_000

const rebootedWorld = async (
  directory: string,
  report?: Report,
): Promise<{ host: ConversationHost; writer: StateWriter }> => {
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE,
    scope: runtime.scope("services"),
    machineId: "local",
    directory: join(directory, "files"),
  })
  const host = createConversationHost({ memory: plentyOfMemory, randomId: TEST_IDS, launchEnvironment: launchEnvironmentOf(TEST_ENVIRONMENT),
    scope: runtime.scope("services"),
    turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }),
    writer,
    timers: realTimers,
    clock: realClock,
    boot: HOST_BOOT,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
    ...(report === undefined ? {} : { report }),
  })
  worlds.push({ host, writer, runtime })
  return { host, writer }
}

const recordOf = (writer: StateWriter, id: string) =>
  writer
    .current()
    .stations.flatMap((station) => station.sessions)
    .find((session) => session.id === id)

const runOf = (writer: StateWriter, id: string) => {
  const record = recordOf(writer, id)
  if (record?.run?.kind !== "conversation") throw new Error("unreachable")
  return record.run
}

const carriedText = async (writer: StateWriter, id: string): Promise<string> => {
  const run = runOf(writer, id)
  if (run.handoff === undefined || run.stateDir === undefined) return ""
  return JSON.stringify(await readHandoffRows(run.stateDir, run.handoff.prefix))
}

const settledTurn = async (host: ConversationHost, writer: StateWriter, id: string, act: () => Promise<unknown>, expected: string): Promise<void> => {
  let isSettled = false
  let seenItems = host.transcript(id)?.items
  let reconciled: ConversationState | undefined
  const unsubscribe = host.subscribe(id, (line) => {
    if (line.type === "progress") {
      seenItems = host.transcript(id)?.items
      if (line.event.kind === "settled") { isSettled = true; reconciled = undefined }
      return
    }
    if (line.type !== "snapshot") return
    if (isSettled && line.state.items !== seenItems && line.state.status === "idle") reconciled = line.state
    seenItems = line.state.items
  })
  try {
    await act()
    await until(() => {
      const standing = reconciled
      if (standing === undefined || !JSON.stringify(standing.items).includes(expected)) return undefined
      return host.transcript(id)?.revision === standing.revision && runOf(writer, id).summary.revision === standing.revision ? true : undefined
    }, `the settle saying ${JSON.stringify(expected)}`)
  } finally { unsubscribe() }
}

const spawnSettled = async (host: ConversationHost, writer: StateWriter, input: Omit<Parameters<ConversationHost["spawnInto"]>[1], "prompt" | "by">, prompt: string): Promise<{ id: string }> => {
  const { id } = await host.spawnInto("workers", { by: "person", ...input })
  await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: prompt }, PERSON), `You said: ${prompt}`)
  return { id }
}

const notesOf = (rows: readonly ConversationRow[] | undefined): string[] =>
  (rows ?? []).flatMap(row => row.item.role === "note" ? row.item.parts.flatMap(part => part.kind === "note" && part.note === "system" ? [part.text] : []) : [])

const handedOf = (stateDir: string): string => readFileSync(fakeSessionFileOf(stateDir), "utf8").trim().split("\n")[0]!

const seedFakeHistory = (stateDir: string, count: number, size: number, imageEvery = 0): void => {
  const lines = Array.from({ length: count }, (_, index) => JSON.stringify({ n: index + 1, who: index % 2 === 0 ? "user" : "agent", parts: [
    { kind: "text", text: `${index % 2 === 0 ? "asked" : "answered"} ${String(index).padStart(5, "0")} ${"x".repeat(size)}` },
    ...(imageEvery > 0 && index % (2 * imageEvery) === 0 ? [{ kind: "image", mimeType: "image/png" }] : []),
  ] }))
  writeFileSync(fakeSessionFileOf(stateDir), `${lines.join("\n")}\n`)
}

const said = (host: ConversationHost, id: string): string => JSON.stringify(host.transcript(id)?.items ?? [])

const HELD_LEAD = "[tend held] Messages that waited for your turn to end, in the order they were sent."
const heldBlock = (author: string, text: string): string => `${author} \u00b7 ${String(text.length)} characters\n${text}`
const userTexts = (host: ConversationHost, id: string): string[] => host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => textOfItem(row.item))

const assertFallbackContinuation = async (host: ConversationHost, writer: StateWriter, program: AgentProgramSpawn): Promise<void> => {
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Continue", program, prompt: { message: "hello continuation", voice: PERSON } })
  const offered = () => host.transcript(id)?.program.settings.some(setting => setting.id === "continue" && setting.kind === "action")
  await until(() => said(host, id).includes("You said: hello continuation") && host.transcript(id)?.status === "idle" ? true : undefined, "normal completion")
  expect(offered()).toBe(false)
  await host.abort(id, "person")
  expect(offered()).toBe(false)
  await expect(host.configure(id, { setting: "continue", value: null })).rejects.toThrow(/no manually interrupted turn/)
  await host.prompt(id, { delivery: "queue", message: "sleep", recall: "sleep" }, PERSON)
  await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn to stop")
  await host.draft(id, "Keep my unsent words")
  await host.abort(id, "person")
  await until(() => offered() === true ? true : undefined, "Continue after a manual stop")
  const before = host.transcript(id)!
  await host.agentInfo(id)
  expect(offered()).toBe(true)
  const attempts = await Promise.allSettled([
    host.configure(id, { setting: "continue", value: null }),
    host.configure(id, { setting: "continue", value: null }),
  ])
  expect(attempts.map(attempt => attempt.status)).toEqual(["fulfilled", "rejected"])
  await until(() => said(host, id).includes("You said: Continue the interrupted work.") && runOf(writer, id).summary.status === "idle" &&
    runOf(writer, id).summary.revision === host.transcript(id)?.revision ? true : undefined, "the continued work")
  const after = host.transcript(id)!
  expect(offered()).toBe(false)
  expect(after.epoch).toBe(before.epoch)
  expect(after.draft).toBe("Keep my unsent words")
  expect(after.sent).toEqual(before.sent)
  expect(after.items.find(row => textOfItem(row.item) === "Continue the interrupted work.")?.said?.letters.map(letter => letter.from)).toEqual([{ kind: "tend" }])
}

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

const rows = (host: ConversationHost, id: string): number => host.transcript(id)?.items.length ?? 0

const sessionFileOf = (writer: StateWriter, id: string): string => {
  const run = runOf(writer, id)
  return piSessionFileOf(run.stateDir!, run.resume)
}

const rawLaunchOf = (writer: StateWriter, id: string) => {
  const launch = recordOf(writer, id)!.launch
  if (!("executable" in launch)) throw new Error("expected a raw launch record")
  return launch
}

const detachedGroups: { end(): void }[] = []
afterEach(async () => {
  for (const group of detachedGroups.splice(0)) group.end()
  for (const { runtime, writer, cleanupClock } of worlds.splice(0)) {
    if (cleanupClock === undefined) await runtime.dispose()
    else await disposeWithClock(runtime, cleanupClock)
    await writer.close()
  }
  for (const directory of fixtureDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe("the conversation host", () => {
  test("a new conversation's identity comes from its injected id source", async () => {
    const { host } = await world({ randomId: testIds(700) })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Controlled identity", program: fakeProgram })
    expect(id).toBe("sess-000002bd-0000")
    expect(host.transcript(id)?.status).toBe("idle")
  })

  test("planned update admits an alive idle conversation and fences new provider work until released", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    expect(host.transcript(id)?.status).toBe("idle")
    const release = await host.prepareUpdate(new AbortController().signal, 0)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "New", program: fakeProgram })).rejects.toThrow(/waiting to install an update/)
    expect(release.close()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)
  })

  test("planned update waits for an active turn and releases the fence on refusal", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    await expect(host.prepareUpdate(new AbortController().signal, 0)).rejects.toThrow(/active conversation has not settled/)
    await host.prompt(id, { recall: null, message: "queued after refusal", delivery: "queue" }, PERSON)
    const waiting = host.prepareUpdate(new AbortController().signal, 5_000)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const release = await waiting
    expect(host.transcript(id)?.status).toBe("idle")
    expect(release.close()).toBe(false)
  })

  test("a committed update keeps admission closed until daemon shutdown", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareUpdate(new AbortController().signal, 0)
    host.commitUpdate(hold.lease)
    expect(hold.close()).toBe(true)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after package replacement" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.stop()
  })

  test("a forced update fences new starts during a turn and records only that turn as interrupted", async () => {
    const { host, writer, directory } = await world()
    const { id: idle } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const { id: active } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, active).summary.status === "running" ? true : undefined, "active turn")

    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    await expect(host.prompt(idle, { delivery: "queue", recall: null, message: "must not start" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Must not start", program: fakeProgram })).rejects.toThrow(/waiting to install an update/)
    expect(host.transcript(active)?.status).toBe("running")
    await host.stop()
    expect(runOf(writer, idle).interruptedTurn).toBeUndefined()
    expect(runOf(writer, active).interruptedTurn).toMatchObject({ kind: "shutdown", epoch: 1 })
    expect(hold.close()).toBe(false)

    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await reviveRestedByDaemon({
      document: rebooted.writer.current(), machineId: "local",
      revive: id => rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    await until(() => said(rebooted.host, active).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    expect(runOf(rebooted.writer, active).interruptedTurn).toBeUndefined()
  })

  test("releasing a forced update after failed stop resumes admission", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "fenced" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    expect(hold.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "after failed stop" }, PERSON)
  })

  test("a committed forced update keeps admission closed so its close drains the daemon", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    host.commitUpdate(hold.lease)
    expect(hold.close()).toBe(true)
    expect(host.leaseOpen()).toBe(true)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after the switch" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.stop()
  })

  test("an update that waits for idle takes no lease while a turn runs and takes it the moment the turn ends", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    expect(host.activeForUpdate()).toBe(1)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(host.leaseOpen()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "sent while the update waits" }, PERSON)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(host.leaseOpen()).toBe(false)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const hold = await until(() => host.holdIfIdle(), "the idle lease")
    expect(host.activeForUpdate()).toBe(0)
    expect(host.leaseOpen()).toBe(true)
    expect(said(host, id)).toContain("sent while the update waits")
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after the lease" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    expect(hold.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
  })

  test("an ask the program times out wears its deadline and closes when the deadline passes", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host } = await world({ hostTimers: clock.timers, hostClock: clock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Asked", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    expect(request).toMatchObject({ timeoutMs: 30_000, expiresAt: new Date(clock.now() + 30_000).toISOString() })
    await clock.advance(29_999)
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)
    await clock.advance(1)
    await until(() => host.transcript(id)?.pendingRequests.length === 0 || undefined, "the ask closed")
  })

  test("an update that waits for idle takes no lease while another hold stands and takes it once that hold is released", async () => {
    const { host } = await world()
    const forced = await host.prepareForcedUpdate(new AbortController().signal)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(forced.close()).toBe(false)
    const hold = host.holdIfIdle()
    expect(hold).toBeDefined()
    expect(host.leaseOpen()).toBe(true)
    expect(hold!.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
  })

  test("a caller that leaves during the wait releases prompt admission", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    const caller = new AbortController()
    const waiting = host.prepareUpdate(caller.signal, 5_000)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "fenced" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    caller.abort()
    await expect(waiting).rejects.toThrow(/request ended/)
    await host.prompt(id, { recall: null, message: "accepted", delivery: "queue" }, PERSON)
  })

  test("spawn records an optional subtitle and leaves omission absent", async () => {
    const { host, writer } = await world()
    const named = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Named", subtitle: "Quieter line", program: fakeProgram })
    const plain = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ displayName: "Named", subtitle: "Quieter line" })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("subtitle")
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bad", subtitle: null as never, program: fakeProgram })).rejects.toThrow(/subtitle/)
  })

  test("a conversation spawned on a subject records its refs; omission is absent", async () => {
    const { host, writer } = await world()
    const onTicket = { kind: "ticket", id: "TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    const named = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Builder", refs: [onTicket], program: fakeProgram })
    const plain = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ refs: [onTicket] })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("refs")
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bad", refs: "TEN-12" as never, program: fakeProgram })).rejects.toThrow(/refs/)
  })

  test("a program without a transport cannot host a conversation, and says so before anything is written", async () => {
    const { host, writer, directory } = await world()
    const { transport: _none, ...bare } = fakeProgram
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Wordless", program: bare as never })).rejects.toThrow(/ChildTransport/)
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(existsSync(join(directory, "conversations"))).toBe(false)
  })

  test("shutdown has one joined drain and refuses writes to a resting conversation", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Closed owner", program: fakeProgram })
    await host.rest(id, "person")
    const first = host.stop(), second = host.stop()
    await Promise.all([first, second])
    expect(second).toBe(first)
    const revision = writer.current().revision
    await expect(host.draft(id, "too late")).rejects.toThrow(/stopping|closed/i)
    expect(writer.current().revision).toBe(revision)
  })

  test("follow-up mode queues during a held turn and starts normally once idle", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Atomic queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: null, message: "queued answer", delivery: "queue" }, PERSON)
    expect(said(host, id)).not.toContain("You said: queued answer")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "queued answer" }])
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: queued answer") ? true : undefined, "queued execution")
    await host.prompt(id, { recall: null, message: "idle follow-up", delivery: "queue" }, PERSON)
    await until(() => said(host, id).includes("You said: idle follow-up") ? true : undefined, "idle execution")
  })

  test("pi's prompt declaration is no row, live or reconciled; a loadout change is one note", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Retooled", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "first turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "retool and go" }, PERSON)
    const notes = await until(() => {
      const transcript = host.transcript(id)
      if (transcript?.status !== "idle" || !said(host, id).includes("You said: retool and go")) return undefined
      return transcript.items.filter(row => row.item.role === "note").map(row => row.item.parts)
    }, "retooled turn")
    expect(notes).toEqual([[{ kind: "note", note: "system", text: "Tools changed: added grep; removed write. Prompt changed: updated skills." }]])
    expect(said(host, id)).not.toContain("You are fake-pi")
  })

  test("a picture rides a follow-up queued during a held turn (CH-08)", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Picture queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: null, message: "queued with a picture", delivery: "queue", attachments: [picture] }, PERSON)
    expect(said(host, id)).not.toContain("queued with a picture")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const played = await until(() => {
      const text = said(host, id)
      return text.includes("You said: queued with a picture") ? text : undefined
    }, "queued execution")
    expect(played).toContain('"mimeType":"image/png"')
  })

  test("the turn's end delivers every queued message together as one turn, files and all", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Together", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: null, message: "first", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "second", delivery: "queue", attachments: [picture] }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("second") ? true : undefined, "the joined turn")
    const users = host.transcript(id)!.items.filter(row => row.item.role === "user")
    expect(users.map(row => textOfItem(row.item))).toEqual(["ask me", [HELD_LEAD, heldBlock("from the user", "first"), heldBlock("from the user", "second")].join("\n\n")])
    expect(JSON.stringify(users[1]!.item)).toContain('"mimeType":"image/png"')
    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("queued words too long together to stay inline split at a message boundary, and only one long message becomes an attachment", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long together", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const first = "a".repeat(10_000), second = "b".repeat(10_000), third = "c".repeat(20_000)
    await host.prompt(id, { recall: null, message: first, delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: second, delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: third, delivery: "queue" }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const turns = await until(() => {
      const texts = userTexts(host, id)
      return texts.length === 4 && host.transcript(id)?.status === "idle" ? texts : undefined
    }, "the split turns")
    expect(turns.slice(0, 3)).toEqual(["ask me", first, second])
    const path = /is saved at: (\S+)\]/.exec(turns[3]!)?.[1]
    expect(turns[3]).toStartWith("My message is attached as message-")
    expect(readFileSync(path!, "utf8")).toBe(third)
    expect(said(host, id)).not.toContain(third)
  })

  test("queued messages carrying more files than one prompt takes go in as few turns as fit, in order, none dropped", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Split", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const three = async (tag: string) => Promise.all([1, 2, 3].map(n => uploadTestFile(files, { machine: "local", name: `${tag}-${String(n)}.txt`, mimeType: "text/plain", sizeBytes: 2, data: "aGk=", note: null })))
    for (const tag of ["first", "second", "third"]) await host.prompt(id, { recall: null, message: tag, delivery: "queue", attachments: await three(tag) }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const users = await until(() => {
      const texts = host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => textOfItem(row.item).split("\n\n[tend attachments]")[0])
      return texts.includes("third") && host.transcript(id)?.status === "idle" ? texts : undefined
    }, "both turns")
    expect(users).toEqual(["ask me", [HELD_LEAD, heldBlock("from the user", "first"), heldBlock("from the user", "second")].join("\n\n"), "third"])
    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("withdraw takes every queued message back, in order, with its typed words and files, and none of it is said", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Withdrawn", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: "steer typed", message: "steer spoken", delivery: "steer" }, PERSON)
    await host.prompt(id, { recall: "first typed", message: "first spoken", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "second spoken", delivery: "queue", attachments: [picture] }, PERSON)
    await until(() => host.transcript(id)?.queue.length === 3 ? true : undefined, "the queue")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [
      { message: "steer spoken", recall: null, attachments: [] },
      { message: "first spoken", recall: "first typed", attachments: [] },
      { message: "second spoken", recall: null, attachments: [picture] },
    ] })
    await until(() => host.transcript(id)?.queue.length === 0 ? true : undefined, "the empty queue")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("You said yes.") ? true : undefined, "the settle")
    expect(said(host, id)).not.toContain("spoken")
  })

  test("withdraw takes back only the person's own messages; an agent's mail stays queued and is delivered after", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail stays", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: "mine typed", message: "mine", delivery: "queue" }, PERSON)
    await host.deliverMail(id, "from an agent", "queue", "now")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: "mine typed", attachments: [] }] })
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "from an agent" }])
    await expect(host.withdraw(id, "from an agent")).rejects.toThrow(/only your own/i)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: from an agent") ? true : undefined, "the mail after the turn")
    expect(said(host, id)).not.toContain("You said: mine")
  })

  test("withdraw never hands Tend's mail from the program's own queue to the composer: it stays queued and is delivered after", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Program queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const framed = `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom station prs · message 4\nPR #12 is green.`
    await host.prompt(id, { recall: null, message: "mine", delivery: "steer" }, PERSON)
    await host.deliverMail(id, framed, "steer", "now")
    await until(() => host.transcript(id)?.queue.length === 2 ? true : undefined, "the program's queue")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: null, attachments: [] }] })
    await until(() => host.transcript(id)?.queue.map(row => row.message).join() === framed ? true : undefined, "the mail still queued")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("PR #12 is green.") ? true : undefined, "the mail after the turn")
    expect(said(host, id)).not.toContain("You said: mine")
  })

  test("withdraw of one queued message takes that one alone and leaves the rest to run", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "One back", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: null, message: "stays", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: "typed", message: "goes back", delivery: "queue" }, PERSON)
    expect(await host.withdraw(id, "goes back")).toEqual({ withdrawn: [{ message: "goes back", recall: "typed", attachments: [] }] })
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "stays" }])
    await expect(host.withdraw(id, "goes back")).rejects.toThrow(/no longer queued/)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: stays") ? true : undefined, "the one that stayed")
    expect(said(host, id)).not.toContain("goes back")
  })

  test("withdraw answers at once while a prompt waits on the conversation's gate", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gated", program: longCompactProgram })
    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => {})
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "compaction")
    const waiting = host.prompt(id, { recall: null, message: "behind the compaction", delivery: "queue" }, PERSON)
    void waiting.catch(() => {})
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [] })
  })

  test("an uncertain state replacement keeps source files that the next writer restores", async () => {
    const { writer, directory, files, runtime } = await world()
    const durable = createDurableDocument({ scope: runtime.scope("writer"),
      initial: writer.current(),
      save: (next: StateDocument) => writeOwnerFile(join(directory, "state-document.json"), JSON.stringify(next), 0o600,
        async () => { throw new Error("directory sync failed") }),
    })
    const uncertainWriter: StateWriter = { ...writer, current: durable.current, write: durable.update, writeIfChanged: durable.update, close: durable.close }
    const host = createConversationHost({ memory: plentyOfMemory, randomId: TEST_IDS, launchEnvironment: launchEnvironmentOf(TEST_ENVIRONMENT), scope: runtime.scope("services"), turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), writer: uncertainWriter, timers: realTimers, clock: realClock, boot: HOST_BOOT, files, socketPath: join(directory, "uncertain.sock"), conversationsDirectory: join(directory, "conversations") })
    let source = ""
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Uncertain source",
      program: { ...fakeProgram, files: { "source.md": "preserved" }, command: input => {
        source = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
    expect(uncertainWriter.current().stations[0]?.sessions).toEqual([])
    expect(await Bun.file(source).text()).toBe("preserved")
    const restored = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    expect(restored.current().stations[0]?.sessions[0]?.run).toMatchObject({ files: { "source.md": expect.any(String) } })
    await restored.close()
    const stopFailure = await host.stop().catch(error => error)
    expect(stopFailure).toBeInstanceOf(OwnerFileCommitUncertainError)
    const rootFailure = await runtime.dispose().catch(error => error)
    const failures = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(failures) : [error]
    expect(rootFailure).toBeInstanceOf(AggregateError)
    expect(failures(rootFailure)).toEqual([stopFailure])
    worlds.splice(worlds.findIndex(entry => entry.runtime === runtime), 1)
    await writer.close()
    await durable.close()
  })

  test("source reconciliation removes only abandoned source directories and preserves active sources", async () => {
    const { host, writer, directory } = await world()
    let active = ""
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Retained source", program: {
      ...fakeProgram, files: { "guide.md": "keep" }, command: input => { active = input.files!["guide.md"]!; return fakeProgram.command(input) },
    } })
    const orphan = join(directory, "conversations", "sess-orphan.launch-files")
    await import("node:fs/promises").then(fs => fs.mkdir(orphan, { mode: 0o700 }))
    await Bun.write(join(orphan, "leftover.md"), "orphan")
    await host.bootReconcile()
    expect(await Bun.file(join(orphan, "leftover.md")).exists()).toBe(false)
    expect(await Bun.file(active).text()).toBe("keep")
    await host.rest(id, "person")
    const record = recordOf(writer, id)!
    await writer.write(document => ({ ...document,
      stations: document.stations.map(station => ({ ...station, sessions: station.sessions.filter(session => session.id !== id) })),
      archived: [{ stationId: "workers", session: record }],
    }))
    await host.bootReconcile()
    expect(await Bun.file(active).text()).toBe("keep")
    await writer.write(document => ({ ...document, archived: [] }))
    await host.bootReconcile()
    expect(await Bun.file(active).exists()).toBe(false)
  })

  test("a spawned conversation notes its process group beside its launch files; rest ends the group and forgets the note", async () => {
    const { host, directory } = await world()
    const conversations = join(directory, "conversations")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Noted group", program: fakeProgram })
    const notes = readdirSync(conversations).filter(name => name.endsWith(".process-group"))
    expect(notes).toHaveLength(1)
    expect(notes[0]!.startsWith(`${id}-1-`)).toBe(true)
    const note = JSON.parse(await Bun.file(join(conversations, notes[0]!)).text())
    expect(note.pgid).toBeGreaterThan(1)
    expect(alive(note.pgid)).toBe(true)
    await host.rest(id, "person")
    expect(alive(note.pgid)).toBe(false)
    expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
  })

  test("boot reaps the group a dead daemon noted, busy loop included", async () => {
    const { directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const group = await spawnDetachedGroup()
    detachedGroups.push(group)
    await processGroupLedger(conversations, "sess-dead-daemon", HOST_BOOT).record(group.leader)
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(alive(group.leader)).toBe(false)
    expect(alive(group.loop)).toBe(false)
    expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
  })

  test("a refused program command leaves no prepared sources, no state directory and no session", async () => {
    const { host, writer, directory } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Refused program",
      program: { id: "refused", effort: { kind: "none" }, files: { "source.md": "authored" }, transport: piTransport(), command: () => { throw new Error("command refused") } },
    })).rejects.toThrow("command refused")
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })

  test("a revive expecting an input revision is admitted only while that revision stands, so a revive by anyone else in between refuses it", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Guarded", program: fakeProgram })
    await host.rest(id, "person")
    const resting = recordOf(writer, id)?.inputRevision ?? 0
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram, expectedInputRevision: resting })
    expect(recordOf(writer, id)?.inputRevision).toBe(resting + 1)
    await host.revive(id, { by: "person", then: "continue", expectedInputRevision: resting + 1 })
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await expect(host.revive(id, { by: "person", then: "continue", expectedInputRevision: resting + 1 })).rejects.toThrow(
      `The session "${id}" input revision changed; expected ${resting + 1}, current ${resting + 2}.`)
    await host.rest(id, "person")
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, expectedInputRevision: resting + 1 })).rejects.toThrow(
      `The session "${id}" input revision changed; expected ${resting + 1}, current ${resting + 2}.`)
    expect(recordOf(writer, id)?.alive).toBe(false)
    expect(recordOf(writer, id)?.inputRevision).toBe(resting + 2)
  })

  test("an explicit refresh replaces only a settled live incarnation behind its input revision", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refresh", program: fakeProgram })
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true })).rejects.toThrow("requires its current input revision")
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true, expectedInputRevision: (before.inputRevision ?? 0) + 1 }))
      .rejects.toThrow("input revision changed")
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    const after = recordOf(writer, id)!
    expect(after.alive).toBe(true)
    expect(after.run?.kind).toBe("conversation")
    if (after.run?.kind === "conversation") expect(after.run.summary.epoch).toBe(before.run?.kind === "conversation" ? before.run.summary.epoch + 1 : -1)
    expect(after.inputRevision).toBeGreaterThan(before.inputRevision ?? 0)
    await host.rest(id, "person")
  })

  test.each(["active turn", "pending ask", "queued work"] as const)("guarded refresh refuses %s without stopping its child", async condition => {
    const child = controlledPiChild()
    let stopped = false
    const { host, writer } = await world({ spawnProcess: () => ({ ...child.process, kill: () => { stopped = true; child.process.kill() } }) })
    const program = controlledProgram("refresh-admission")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy refresh", program })
    if (condition === "active turn") child.speak({ type: "agent_start" })
    if (condition === "pending ask") child.speak({ type: "extension_ui_request", id: "ask-refresh", method: "confirm", title: "Continue?", message: "Keep this ask." })
    if (condition === "queued work") child.speak({ type: "queue_update", steeringMessages: [], followUpMessages: ["keep queued work"] })
    await until(() => {
      const state = host.transcript(id)
      return (condition === "active turn" ? state?.status === "running" : condition === "pending ask" ? state?.pendingRequests.length === 1 : state?.queue.length === 1) ? true : undefined
    }, condition)
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })).rejects.toThrow("busy")
    expect(stopped).toBe(false)
    expect(recordOf(writer, id)).toMatchObject({ alive: true, token: before.token })
    expect(recordOf(writer, id)?.inputRevision ?? 0).toBe(before.inputRevision ?? 0)
    expect(runOf(writer, id).summary.epoch).toBe(before.run?.kind === "conversation" ? before.run.summary.epoch : -1)
    if (condition === "pending ask") expect(host.transcript(id)?.pendingRequests[0]?.requestId).toBe("ask-refresh")
    if (condition === "queued work") expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "keep queued work" }])
    await host.rest(id, "person")
  })

  test("guarded refresh stops its child even when the reserved session's summary cannot save", async () => {
    const child = controlledPiChild()
    let stopped = false
    const { host, writer, faults } = await world({ spawnProcess: () => ({ ...child.process, kill: () => { stopped = true; child.process.kill() } }) })
    const program = controlledProgram("refresh-summary-failure")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Failed summary", program })
    const before = recordOf(writer, id)!
    faults.writeIfChanged = async () => { throw new Error("summary storage refused") }
    try {
      await expect(host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })).rejects.toThrow("refresh could not finish stopping")
      expect(stopped).toBe(true)
      expect(recordOf(writer, id)?.alive).toBe(false)
      expect(host.transcript(id)).toBeUndefined()
      await child.process.exited
    } finally { delete faults.writeIfChanged }
  })

  test("a conversations directory an older build left readable is made private, so a launch with skills is not refused", async () => {
    const { host, writer, directory } = await world()
    mkdirSync(join(directory, "conversations"), { mode: 0o755 })
    await chmod(join(directory, "conversations"), 0o755)
    const source = "---\nname: own\ndescription: Pinned.\n---\nA rule.\n"
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Skilled", program: { ...fakeProgram, skills: { own: source } } }, "hello")
    expect(statSync(join(directory, "conversations")).mode & 0o777).toBe(0o700)
    expect(Object.keys(runOf(writer, id).skills ?? {})).toEqual(["own"])
    await host.rest(id, "person")
  })

  test("guarded refresh preserves role refs, pinned sources and completed history", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Pinned.\n---\nOriginal rule.\n"
    const program = { ...fakeProgram, files: { "presence.md": "original presence" }, skills: { own: source } }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Day checker", refs: [{ kind: "double-review", id: "owner" }], program }, "remember the evidence")
    const before = recordOf(writer, id)!
    const run = runOf(writer, id)
    const history = host.transcript(id)!.items.map(row => row.item)
    await host.revive(id, { by: "person", then: "continue", program: { ...program, files: { "presence.md": "new defaults" }, skills: { own: source.replace("Original", "New") } }, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    expect(recordOf(writer, id)?.id).toBe(id)
    expect(recordOf(writer, id)?.refs).toEqual(before.refs)
    expect(recordOf(writer, id)?.launch).toEqual(before.launch)
    expect(runOf(writer, id).files).toEqual(run.files)
    expect(runOf(writer, id).skills).toEqual(run.skills)
    expect(host.transcript(id)!.items.map(row => row.item)).toEqual(history)
    await host.rest(id, "person")
  })

  test("guarded refresh publishes the new credential and full granted catalogue before replacement startup", async () => {
    const children = [controlledPiChild(), controlledPiChild()]
    const observed: { token: string | undefined; published: string | undefined; alive: boolean | undefined }[] = []
    let writerAtStart: StateWriter | undefined
    let starts = 0
    const catalogues: Promise<unknown>[] = []
    let discover: ((token: string) => Promise<unknown>) | undefined
    const { host, writer, runtime, directory } = await world({ spawnProcess: input => {
      const token = input.env?.TEND_SESSION_TOKEN
      const record = writerAtStart?.current().stations.flatMap(station => station.sessions).find(session => session.token === token)
      observed.push({ token, published: record?.token, alive: record?.alive })
      if (token !== undefined && discover !== undefined) catalogues.push(discover(token))
      return children[starts++]!.process
    } })
    writerAtStart = writer
    const grantStore = await openSessionGrantStore({ path: join(directory, "refresh-grants.json"), id: TEST_IDS })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"), grantStore })
    sessions.wireConversations(host)
    const procedures = buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      drawStation: async () => {},
      actionTools: () => [{ name: "actions.workers.readPeer", description: "Read the granted peer.", grantFor: "user", grantResource: "peer", input: { type: "object", properties: { peer: { type: "string" } }, required: ["peer"] } }],
      releaseMachinePin: async () => {}, restartStation: async () => {},
      reloadStation: async () => ({ fingerprint: "unchanged", revision: 0 }),
    })
    discover = async token => {
      const identity = sessions.resolveAgent(token)
      if (identity === undefined) throw new Error("The child started before its credential was published.")
      return procedures.tools!({}, { caller: { kind: "agent", token, ...identity } })
    }
    const program = controlledProgram("refresh-credential")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Published token", program })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "user", resources: ["peer-1"], operations: ["actions.workers.readPeer"], epoch: "kept-role" })
    const oldToken = recordOf(writer, id)!.token
    await host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: recordOf(writer, id)!.inputRevision ?? 0 })
    expect(observed).toHaveLength(2)
    expect(observed[1]?.token).not.toBe(oldToken)
    expect(observed[1]).toEqual({ token: recordOf(writer, id)!.token, published: recordOf(writer, id)!.token, alive: true })
    const answers = await Promise.all(catalogues)
    expect(answers[1]).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({
      name: "actions.workers.readPeer",
      input: expect.objectContaining({ properties: expect.objectContaining({ peer: expect.objectContaining({ enum: ["peer-1"] }) }) }),
    })]) })
    expect(await sessions.agentGrants(id, "workers")).toEqual(expect.arrayContaining([expect.objectContaining({ epoch: "kept-role", state: "active", resources: ["peer-1"] })]))
    await host.rest(id, "person")
  })

  test("guarded refresh hands a prompt admitted after reservation to the replacement", async () => {
    const children = [controlledPiChild(), controlledPiChild()]
    let starts = 0
    const { host, writer, faults } = await world({ spawnProcess: () => children[starts++]!.process })
    const program = controlledProgram("refresh-queued-prompt")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Queued after reserve", program })
    const before = recordOf(writer, id)!
    const reserved = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const write = writer.write.bind(writer)
    faults.write = async (update, beforePublish) => {
      const result = await write(update, beforePublish)
      if (recordOf(writer, id)?.alive === false) { reserved.resolve(); await release.promise }
      return result
    }
    const refreshing = host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    void refreshing.catch(() => {})
    try {
      await reserved.promise
      const prompted = host.prompt(id, { delivery: "queue", message: "newer words", recall: null }, PERSON)
      void prompted.catch(() => {})
      release.resolve()
      await Promise.all([refreshing, prompted])
      expect(children[0]!.written.filter(frame => frame.type === "prompt")).toEqual([])
      expect(children[1]!.written.find(frame => frame.type === "prompt")).toMatchObject({ message: "newer words" })
      expect(recordOf(writer, id)?.alive).toBe(true)
    } finally { release.resolve(); delete faults.write; await host.rest(id, "person") }
  })

  test.each([["mail", "before"], ["mail", "after"], ["prompt", "before"], ["prompt", "after"]] as const)("guarded refresh arbitrates %s committed %s its reservation", async (kind, when) => {
    const children = [controlledPiChild(), controlledPiChild()]
    let starts = 0
    const program = controlledProgram("refresh-mail-race")
    const { host, writer, faults, runtime, directory } = await world({ spawnProcess: () => children[starts++]!.process })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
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
      mailRelations: () => [],
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail racing refresh", program })
    const before = recordOf(writer, id)!
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const write = writer.write.bind(writer)
    let armed = true
    faults.write = async (update, beforePublish) => {
      const next = update(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)
      const reservation = armed && next?.alive === false && recordOf(writer, id)?.alive === true
      if (reservation) {
        armed = false
        if (when === "before") { entered.resolve(); await release.promise }
      }
      const result = await write(update, beforePublish)
      if (reservation && when === "after") { entered.resolve(); await release.promise }
      return result
    }
    const refreshing = host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    void refreshing.catch(() => {})
    try {
      await entered.promise
      const message = `human ${kind} during refresh`
      const input = kind === "mail"
        ? sessions.mail.send({ requestId: nextKey(), id, body: message, delivery: "queue", when: "now" }, { kind: "user" })
        : sessions.userVerbs().prompt({ id, message, delivery: "queue", recall: null })
      void input.catch(() => {})
      await until(() => (recordOf(writer, id)?.inputRevision ?? 0) > (before.inputRevision ?? 0) + (when === "after" ? 1 : 0) ? true : undefined, "the input admission")
      release.resolve()
      if (when === "before") {
        await expect(refreshing).rejects.toThrow("input revision changed")
        expect(recordOf(writer, id)?.token).toBe(before.token)
      } else {
        await refreshing
        expect(recordOf(writer, id)?.token).not.toBe(before.token)
      }
      await input
      await sessions.mailDelivery.settled()
      const recipient = children[when === "before" ? 0 : 1]!
      expect(recipient.written.find(frame => frame.type === "prompt" && String(frame.message).includes(message))).toBeDefined()
      expect(recordOf(writer, id)?.alive).toBe(true)
      expect(recordOf(writer, id)?.inputRevision).toBe((before.inputRevision ?? 0) + (when === "after" ? 2 : 1))
    } finally { release.resolve(); delete faults.write; await host.rest(id, "person") }
  })

  test("a failed refresh start leaves the conversation resting and an ordinary revive can recover it", async () => {
    const { host, writer } = await world()
    let starts = 0
    const flakyProgram = {
      ...fakeProgram,
      command: (input: Parameters<typeof fakeProgram.command>[0]) => {
        starts += 1
        if (starts === 2) throw new Error("refresh startup failed")
        return fakeProgram.command(input)
      },
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Recover refresh", program: flakyProgram })
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue",
      program: flakyProgram,
      refresh: true,
      expectedInputRevision: before.inputRevision ?? 0,
    })).rejects.toThrow("refresh startup failed")
    const resting = recordOf(writer, id)!
    expect(resting.alive).toBe(false)
    expect(resting.inputRevision).toBe((before.inputRevision ?? 0) + 1)
    await host.revive(id, { by: "person", then: "continue", program: flakyProgram })
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.rest(id, "person")
  })

  test("missing or changed prepared source refuses revive instead of silently losing instructions", async () => {
    const { host } = await world()
    let path = ""
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Source custody",
      program: { ...fakeProgram, files: { "source.md": "original" }, command: input => {
        path = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })
    await host.rest(id, "person")
    await Bun.write(path, "changed")
    await expect(host.revive(id, { by: "person", then: "continue" })).rejects.toThrow("changed")
    await host.rest(id, "person")
  })

  test("program source files and environment are pinned to a session across restart and revive", async () => {
    const { host, writer, directory } = await world()
    const sources = { "instructions.md": "the original instructions" }
    let supplied: string | undefined
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Configured program",
      program: {
        ...fakeProgram,
        files: sources,
        command: ({ stateDir, files, resume }) => {
          supplied = files?.["instructions.md"]
          return { ...fakeProgram.command({ newId: testIds(0), stateDir, resume }), env: { PROGRAM_SOURCE: supplied!, SELECTED: "program" } }
        },
      },
      env: { SELECTED: "spawn" },
    })
    expect(supplied).toBeString()
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "spawn" } })
    expect(JSON.stringify(recordOf(writer, id))).not.toContain("PROGRAM_SOURCE")
    sources["instructions.md"] = "later station edit"
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const restarted = await rebootedWorld(directory)
    await restarted.host.bootReconcile()
    await restarted.host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, files: sources, command: ({ stateDir, files, resume }) =>
      ({ ...fakeProgram.command({ newId: testIds(0), stateDir, resume }), env: { PROGRAM_SOURCE: files!["instructions.md"]!, SELECTED: "program" } }) } })
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    expect(recordOf(restarted.writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "spawn" } })
    await restarted.host.rest(id, "person")
    await restarted.host.deleteArchived(id, runOf(restarted.writer, id))
    expect(await Bun.file(supplied!).exists()).toBe(false)
  })

  test("revive writes the files a program now declares and keeps them for the next revive", async () => {
    const { host, writer } = await world()
    const seen: Array<string | undefined> = []
    const withFiles = (files: Record<string, string>) => ({
      ...fakeProgram,
      files,
      command: ({ stateDir, files: staged, resume }: Parameters<AgentProgram["command"]>[0]) => {
        seen.push(staged?.["x.ts"])
        return fakeProgram.command({ newId: testIds(0), stateDir, resume })
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gained extension", program: withFiles({}) })
    expect(seen).toEqual([undefined])
    expect(runOf(writer, id)?.files).toBeUndefined()
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: withFiles({ "x.ts": "export const x = 1" }) })
    expect(seen[1]).toBeString()
    expect(await Bun.file(seen[1]!).text()).toBe("export const x = 1")
    expect(Object.keys(runOf(writer, id)?.files ?? {})).toEqual(["x.ts"])
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: withFiles({ "x.ts": "export const x = 2" }) })
    expect(seen[2]).toBe(seen[1])
    expect(await Bun.file(seen[2]!).text()).toBe("export const x = 1")
    await host.rest(id, "person")
  })

  test("a staged file can be the whole prompt and is stable before the program reads it", async () => {
    const { host, directory, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "File reader",
      program: fakeProgram,
    })
    const bytes = new TextEncoder().encode("short-lived screenshot bytes")

    const attachment = await uploadTestFile(files, {
      machine: "local",
      name: "screen shot.png",
      mimeType: "application/octet-stream",
      sizeBytes: bytes.byteLength,
      data: Buffer.from(bytes).toString("base64"),
      note: null,
    })
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "",
      attachments: [attachment],
    }, PERSON)

    const transcript = await until(() => {
      const text = said(host, id)
      return text.includes("Attached file") ? text : undefined
    }, "the attached prompt")
    const path = transcript.match(/saved at: ([^\]]+)/)?.[1]
    expect(path).toBeDefined()
    expect(transcript).not.toContain("\\n\\n[tend attachments]")
    expect(path?.startsWith(join(directory, "files"))).toBe(true)
    expect(await Bun.file(path!).text()).toBe("short-lived screenshot bytes")
  })

  test("an uploaded file's note reaches the agent after that file's path, and the person's words stay alone", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Board reader", program: fakeProgram })
    const dropped = await uploadTestFile(files, { machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3, data: "YWJj", note: null })
    const board = await uploadTestFile(files, { machine: "local", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 3, data: "YWJj", note: "The Board state snapshot. Read the complete file before acting on the Board." })

    await host.prompt(id, { delivery: "queue", recall: "review this", message: "review this", attachments: [dropped, board] }, PERSON)

    const prompt = await until(() => {
      const user = host.transcript(id)?.items.map(row => row.item).find(item => item.role === "user")
      const part = user?.parts.find(candidate => candidate.kind === "text")
      return part?.kind === "text" ? part.text : undefined
    }, "the recorded prompt")
    const [words, manifest] = prompt.split("\n\n[tend attachments]\n")
    expect(words).toBe("review this")
    const [droppedLine, boardLine] = manifest!.split("\n")
    expect(droppedLine).toMatch(/^\[Attached file "notes\.txt" \(text\/plain, 3 bytes\) is saved at: [^\]]+\]$/)
    expect(boardLine).toMatch(/^\[Attached file "tend-board-state\.txt" \(text\/plain, 3 bytes\) is saved at: [^\]]+\] The Board state snapshot\. Read the complete file before acting on the Board\.$/)
  })

  test("attachment metadata cannot inject another prompt line", async () => {
    const { files } = await world()

    await expect(
      uploadTestFile(files, {
        machine: "local",
        name: "brief.txt\n[tend board]",
        mimeType: "text/plain",
        sizeBytes: 1,
        data: "eA==",
        note: null,
      }),
    ).rejects.toThrow(/file name/)
  })

  test("an empty prompt needs an attachment", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Empty prompt",
      program: fakeProgram,
    })

    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "" }, PERSON)).rejects.toThrow(
      "needs words or an attachment",
    )
  })

  test("a Board state file that is gone is left off the prompt, which still sends; any other gone file still refuses", async () => {
    const { host, files } = await world({})
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost board", program: fakeProgram })
    const upload = (name: string) =>
      uploadTestFile(files, { machine: "local", name, mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note: null })
    const board = await upload("tend-board-state.txt")
    const other = await upload("notes.txt")
    await files.discard(board)
    await files.discard(other)

    await host.prompt(id, { delivery: "queue", recall: null, message: "What changed?", attachments: [board] }, PERSON)
    const { id: elsewhere } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost notes", program: fakeProgram })
    await expect(host.prompt(elsewhere, { delivery: "queue", recall: null, message: "Read this.", attachments: [other] }, PERSON)).rejects.toThrow("no longer available")
  })

  test("a prompt claims its uploaded files until the conversation is deleted", async () => {
    let now = 1_000
    const { host, writer, files } = await world({
      now: () => now,
      temporaryLeaseMs: 100,
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Claimed attachment",
      program: fakeProgram,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    await host.prompt(id, { delivery: "queue", recall: null, message: "Read this.", attachments: [uploaded] }, PERSON)
    now += 101
    await files.collect()
    await expect(files.resolve(uploaded)).resolves.toBeString()

    await host.rest(id, "person")
    await host.deleteArchived(id, runOf(writer, id))
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("spawn stands a child in a state directory of its own, records the run, and settles to idle", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "First conversation",
      program: fakeProgram,
      prompt: { message: "hello there", voice: PERSON },
    })

    const record = recordOf(writer, id)
    expect(record?.run?.kind).toBe("conversation")
    expect(record?.terminal).toBe("fake-pi")
    expect(record?.terminalSessionId).toBeNull()
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.stateDir).toBe(join(directory, "conversations", id))
    expect(record.run).not.toHaveProperty("sessionFile")
    expect(record.launch).toEqual({ kind: "configured-agent", skills: {} })
    expect(JSON.stringify(record.launch)).not.toContain(record.token)

    await until(
      () =>
        recordOf(writer, id)?.run?.kind === "conversation" &&
        runOf(writer, id).summary.status === "idle" &&
        rows(host, id) >= 2
          ? true
          : undefined,
      "the settle reconcile",
    )
    expect(said(host, id)).toContain("You said: hello there")
    expect(await Bun.file(join(record.run.stateDir!, "session.jsonl")).exists()).toBe(true)
    expect(summarizeConversation(host.transcript(id)!)).toMatchObject({ model: "Fake Pi", thinkingLevel: "high", contextPercent: 3 })
  })

  test("a conversation still standing up reads as its empty self, and a prompt waits for it instead of being refused as resting", async () => {
    const { host, writer, directory } = await world()
    const release = join(directory, "start-release")
    const spawning = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Early", program: piProgram("fake-pi-held-start", "--start-release", release) })
    const id = await until(() => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.displayName === "Early")?.id, "the record")
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))
    expect(lines.slice(0, 2)).toMatchObject([{ type: "hello", epoch: 1 }, { type: "snapshot", state: { epoch: 1, items: [] } }])
    const early = host.prompt(id, { delivery: "queue", recall: null, message: "hello early" }, PERSON)
    writeFileSync(release, "")
    await spawning
    await early
    await until(() => (said(host, id).includes("You said: hello early") ? true : undefined), "the early word answered")
    unsubscribe()
  })

  test("a codemode script's nested tool calls paint inside its one row, live and on the record", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Scripted", program: fakeProgram })
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "run a codemode script" }, PERSON)
    const toolNames = () => host.transcript(id)!.items.flatMap(row => row.item.parts.flatMap(part => part.kind === "tool" ? [part.name] : []))
    await until(() => said(host, id).includes("call_fake_cm") && host.transcript(id)!.status === "idle" && toolNames().length === 2 ? true : undefined, "the scripted turn")
    unsubscribe()
    const painted = JSON.stringify(lines)
    expect(painted).toContain("\"callId\":\"call_fake_cm\"")
    expect(painted).not.toContain("call_fake_cm/")
    expect(toolNames()).toEqual(["codemode", "codemode"])
  })

  test("every settle re-reads the program's facts: the context percentage on the glance and the wire moves turn by turn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Growing station",
      program: fakeProgram,
      prompt: { message: "first", voice: PERSON },
    })
    await until(() => runOf(writer, id).summary.contextPercent === 3 ? true : undefined, "the first reading on the record")
    expect(host.transcript(id)!.chips).toContainEqual({ id: "context", label: "context", value: "210 / 100k (3%)" })
    await host.prompt(id, { delivery: "queue", recall: null, message: "second" }, PERSON)
    await until(() => runOf(writer, id).summary.contextPercent === 5 ? true : undefined, "the second reading on the record")
    expect(summarizeConversation(host.transcript(id)!).contextPercent).toBe(5)
    expect(contextPercentOf(host.transcript(id)!.chips)).toBe(5)
  })

  test("a conversation spawned with a first prompt reads running from its first write, and a refused first prompt still refuses the spawn", async () => {
    const child = controlledPiChild("prompt")
    const { host, writer } = await world({ spawnProcess: () => child.process as never })
    const documents: StateDocument[] = []
    const unsubscribe = writer.subscribe(document => documents.push(document))
    try {
      const spawning = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Prompted", program: fakeProgram, prompt: { message: "first words", voice: PERSON } })
      const id = await until(() => writer.current().stations.flatMap(station => station.sessions).find(session => session.displayName === "Prompted")?.id, "the record")
      await until(() => child.written.some(frame => frame.type === "prompt") ? true : undefined, "the held first prompt")
      expect(host.transcript(id)?.status).toBe("running")
      const summaries = documents.flatMap(document => {
        const session = document.stations.flatMap(station => station.sessions).find(candidate => candidate.id === id)
        return session?.run?.kind === "conversation" ? [session.run.summary] : []
      })
      const firstWritten = summaries.filter(summary => summary.revision > 0).sort((a, b) => a.revision - b.revision)[0]
      expect(firstWritten?.status).toBe("running")
      child.refuse()
      await expect(spawning).rejects.toThrow(/refused its first prompt/)
      expect(recordOf(writer, id)).toBeUndefined()
    } finally { unsubscribe() }
  })

  test("a resting read without the program at hand shapes the record through a transport this daemon has seen, and reads empty before one", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resting", program: fakeProgram, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const run = runOf(rebooted.writer, id)
    expect(await rebooted.host.readRestingTranscript(run, undefined)).toEqual([])
    expect(JSON.stringify(await rebooted.host.readRestingTranscript(run, piTransport()))).toContain("You said: remember me")
    await rebooted.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    expect(JSON.stringify(await rebooted.host.readRestingTranscript(run, undefined))).toContain("You said: remember me")
    expect(await rebooted.host.readRestingTranscript({ ...run, program: "never-seen" }, undefined)).toEqual([])
  })

  test("a prompt's recall joins the sent list on the record and the snapshot, and survives a restart and a revive", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Recall", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed\n\n[tend selection]\nshape 1", recall: "typed" }, PERSON), "You said: typed")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "automation" }, PERSON), "You said: automation")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed", recall: "typed" }, PERSON), "You said: typed")
    expect(runOf(writer, id).sent).toEqual(["typed"])
    expect(host.transcript(id)?.sent).toEqual(["typed"])

    await host.rest(id, "person")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).sent).toEqual(["typed"])
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(rebooted.host.transcript(id)?.sent).toEqual(["typed"])
  })

  test("a turn the person sent reads back from its stored parts on its row, live and after a restart; an automation prompt carries none", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Turns", program: fakeProgram })
    const typed = "what does\n\n[tend note]\nmean?"
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: `${typed}\n\n[tend selection]\nshape 1`, recall: typed }, PERSON), "You said: what does")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "automation" }, PERSON), "You said: automation")
    const sent = { words: typed, blocks: [{ name: "selection", text: "[tend selection]\nshape 1" }], board: null, files: [] }
    const turnsOf = (rows: readonly ConversationRow[] | undefined) =>
      (rows ?? []).filter(row => row.item.role === "user").map(row => row.turn ?? null)
    expect(turnsOf(host.transcript(id)?.items)).toEqual([sent, null])

    await host.rest(id, "person")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(() => turnsOf(rebooted.host.transcript(id)?.items).length === 2 ? true : undefined, "the revived history")
    expect(turnsOf(rebooted.host.transcript(id)?.items)).toEqual([sent, null])
  })

  test("a newly empty run stays empty at revive even when its program gains defaults", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Empty", program: fakeProgram })
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: Added later.\n---\nNew defaults.\n"
    const program: AgentProgram = {
      ...fakeProgram,
      skills: { later },
      command: (input) => {
        if (input.skills !== undefined) throw new Error("An empty run acquired new defaults.")
        return fakeProgram.command(input)
      },
    }
    await host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("name-only records migrate both pins from their original files, not later declarations", async () => {
    const { host, writer } = await world()
    const own = "---\nname: own\ndescription: Program rule.\n---\nOriginal program.\n"
    const carried = "---\nname: carried\ndescription: Conversation rule.\n---\nOriginal conversation.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Older names", program: { ...fakeProgram, skills: { own } }, skills: { carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => session.id === id && isConfiguredAgentSession(session)
        ? { ...session, launch: { ...session.launch, skills: ["carried"] }, run: { ...session.run, skills: ["own"] } }
        : session),
    })) }))
    const changed = "---\nname: own\ndescription: Program rule.\n---\nChanged program.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { own: changed } } })
    expect(runOf(writer, id).skills).toEqual({ own: createHash("sha256").update(own).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { carried: createHash("sha256").update(carried).digest("hex") } })
    await host.rest(id, "person")
  })

  test("a first legacy revive refuses a new program default that takes a carried name before writing it", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: shared\ndescription: Conversation rule.\n---\nKeep this.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old carry", program: fakeProgram, skills: { shared: carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        return { ...session, launch: { ...session.launch, skills: ["shared"] }, run: oldRun }
      }),
    })) }))
    const own = "---\nname: shared\ndescription: Program rule.\n---\nDo not overwrite.\n"
    await expect(host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { shared: own } } })).rejects.toThrow(/program's own/)
    expect(recordOf(writer, id)?.alive).toBe(false)
    expect(runOf(writer, id).skills).toBeUndefined()
    expect(await Bun.file(join(runOf(writer, id).stateDir!, "tend-skills", "skills", "shared", "SKILL.md")).text()).toBe(carried)
  })

  test("a target program cannot overwrite a carried skill during a switch", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: shared\ndescription: Conversation rule.\n---\nKeep this.\n"
    const other = "---\nname: shared\ndescription: Program rule.\n---\nA different skill.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Keep", program: fakeProgram, skills: { shared: carried } })
    const before = runOf(writer, id)
    await expect(host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b", skills: { shared: other } })).rejects.toThrow(/program's own/)
    expect(runOf(writer, id)).toEqual(before)
    expect(recordOf(writer, id)?.alive).toBe(true)
    expect(await Bun.file(join(before.stateDir!, "tend-skills", "skills", "shared", "SKILL.md")).text()).toBe(carried)
    await host.rest(id, "person")
  })

  test("a switched run records empty defaults rather than adopting later ones", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switch empty", program: fakeProgram })
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target)
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: New default.\n---\nAdded later.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...target, skills: { later }, command: input => {
      if (input.skills !== undefined) throw new Error("The switched run acquired new defaults.")
      return target.command(input)
    } } })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("a run carries its program's skills and the conversation's own: pinned at spawn, kept at revive, the target's own after a switch", async () => {
    const { host, writer } = await world()
    const skill = (name: string, words: string) => `---\nname: ${name}\ndescription: Read first.\n---\n${words}\n`
    const handed: { program: string; skills: unknown }[] = []
    const watching = (program: AgentProgram): AgentProgram => ({
      ...program,
      command: (input) => {
        handed.push({ program: program.id, skills: input.skills })
        return program.command(input)
      },
    })
    const first = watching({ ...fakeProgram, skills: { "first-own": skill("first-own", "The first program's.") } })
    const second = watching({ ...fakeAgent({ executable: process.execPath }), id: "fake-b", skills: { "second-own": skill("second-own", "The second program's.") } })
    const assistant = skill("day-assistant", "You are the assistant.")
    const digest = (source: string) => createHash("sha256").update(source).digest("hex")
    const firstSource = skill("first-own", "The first program's.")
    const secondSource = skill("second-own", "The second program's.")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Assistant", program: first, skills: { "day-assistant": assistant } })
    const fileOf = (root: string, name: string) => Bun.file(join(root, "skills", name, "SKILL.md")).text()
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { "day-assistant": digest(assistant) } })
    expect(runOf(writer, id).skills).toEqual({ "first-own": digest(firstSource) })
    const spawned = handed.at(-1)!.skills as { root: string; names: string[] }
    expect(spawned).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["first-own", "day-assistant"] })
    expect(await fileOf(spawned.root, "day-assistant")).toBe(assistant)
    expect(await fileOf(spawned.root, "first-own")).toBe(skill("first-own", "The first program's."))
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: watching({ ...first, skills: { "first-own": skill("first-own", "Edited since.") } }) })
    expect(handed.at(-1)).toEqual({ program: fakeProgram.id, skills: spawned })
    expect(await fileOf(spawned.root, "first-own")).toBe(skill("first-own", "The first program's."))
    await host.switchProgram(id, second)
    const switched = handed.at(-1)!.skills as { root: string; names: string[] }
    expect(handed.at(-1)!.program).toBe("fake-b")
    expect(switched).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["second-own", "day-assistant"] })
    expect(await fileOf(switched.root, "day-assistant")).toBe(assistant)
    expect(runOf(writer, id).skills).toEqual({ "second-own": digest(secondSource) })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { "day-assistant": digest(assistant) } })
    await host.rest(id, "person")
  })

  test("a run pinned before programs carried skills takes its program's at its first revive", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Older", program: fakeProgram })
    await host.rest(id, "person")
    await writer.write((document) => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        const { skills: _ownPin, ...oldLaunch } = session.launch
        return { ...session, launch: oldLaunch, run: oldRun }
      }),
    })) }))
    expect(runOf(writer, id).skills).toBeUndefined()
    let handed: unknown
    const source = "---\nname: later-own\ndescription: Read first.\n---\nLater.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { "later-own": source }, command: (input) => { handed = input.skills; return fakeProgram.command(input) } } })
    expect(handed).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["later-own"] })
    expect(runOf(writer, id).skills).toEqual({ "later-own": createHash("sha256").update(source).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
  })

  test("a failed first legacy revive can replace its unpinned default without touching carried pins", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: carried\ndescription: Conversation rule.\n---\nPinned conversation.\n"
    const older = "---\nname: own\ndescription: Program rule.\n---\nFirst attempt.\n"
    const corrected = "---\nname: own\ndescription: Program rule.\n---\nCorrected default.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Legacy retry", program: fakeProgram, skills: { carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        return { ...session, run: oldRun }
      }),
    })) }))
    const recordedLaunch = recordOf(writer, id)!.launch
    await expect(host.revive(id, { by: "person", then: "continue", program: {
      ...fakeProgram, skills: { own: older }, command: () => { throw new Error("the old default prevented launch") },
    } })).rejects.toThrow(/old default prevented launch/)
    expect(runOf(writer, id).skills).toBeUndefined()
    expect(recordOf(writer, id)?.launch).toEqual(recordedLaunch)
    const folder = join(runOf(writer, id).stateDir!, "tend-skills", "skills")
    expect(await Bun.file(join(folder, "own", "SKILL.md")).text()).toBe(older)
    expect(await Bun.file(join(folder, "carried", "SKILL.md")).text()).toBe(carried)

    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { own: corrected } } })
    expect(runOf(writer, id).skills).toEqual({ own: createHash("sha256").update(corrected).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual(recordedLaunch)
    expect(await Bun.file(join(folder, "own", "SKILL.md")).text()).toBe(corrected)
    expect(await Bun.file(join(folder, "carried", "SKILL.md")).text()).toBe(carried)
    await host.rest(id, "person")
  })

  test("a first legacy revive pins empty even when later program declarations gain skills", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old empty", program: fakeProgram })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _program, ...oldRun } = session.run
        const { skills: _conversation, ...oldLaunch } = session.launch
        return { ...session, launch: oldLaunch, run: oldRun }
      }),
    })) }))
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: New default.\n---\nAdded after migration.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { later }, command: input => {
      if (input.skills !== undefined) throw new Error("A migrated empty run acquired new defaults.")
      return fakeProgram.command(input)
    } } })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("a conversation's skill may not take its program's name", async () => {
    const { host } = await world()
    const source = "---\nname: shared\ndescription: Read first.\n---\nMine.\n"
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Clash", program: { ...fakeProgram, skills: { shared: source } }, skills: { shared: source } }))
      .rejects.toThrow(/the program's own/)
  })

  test("the program chooser supplies a custom adapter its pinned and carried skills without rewriting sources", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program instructions.\n---\nOriginal.\n"
    const carried = "---\nname: notes\ndescription: Conversation instructions.\n---\nKeep notes.\n"
    const program: AgentProgram = { ...fakeProgram, skills: { own: source }, command: (input) => {
      if (input.skills === undefined || !input.skills.names.includes("own") || !input.skills.names.includes("notes")) throw new Error("Missing instructions.")
      return fakeProgram.command(input)
    } }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Skill-dependent", program, skills: { notes: carried } })
    const before = recordOf(writer, id)
    const choices = await host.programs(id, [program])
    expect(choices.programs[0]?.available).toBe(true)
    expect(recordOf(writer, id)).toEqual(before)
    await host.rest(id, "person")
  })

  test("changed, missing, linked or exposed pinned sources refuse revive without changing the resting record", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program rule.\n---\nKeep this unchanged.\n"
    for (const condition of ["changed", "missing", "symlink", "hardlink", "exposed-directory", "linked-directory"] as const) {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: condition, program: { ...fakeProgram, skills: { own: source } } })
      await host.rest(id, "person")
      const before = recordOf(writer, id)!
      const file = join(runOf(writer, id).stateDir!, "tend-skills", "skills", "own", "SKILL.md")
      if (condition === "changed") writeFileSync(file, source.replace("unchanged", "modified"))
      if (condition === "missing") rmSync(file)
      if (condition === "symlink" || condition === "hardlink") {
        const outside = join(fixtureDirectory("tend-skill-external-"), "SKILL.md")
        writeFileSync(outside, source)
        rmSync(file)
        if (condition === "symlink") symlinkSync(outside, file)
        else linkSync(outside, file)
      }
      if (condition === "exposed-directory") await chmod(dirname(file), 0o755)
      if (condition === "linked-directory") {
        const external = fixtureDirectory("tend-skill-folder-outer-")
        writeFileSync(join(external, "SKILL.md"), source)
        renameSync(dirname(file), `${dirname(file)}-aside`)
        symlinkSync(external, dirname(file))
      }
      await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/skill|directory/)
      expect(recordOf(writer, id)).toEqual(before)
    }
  })

  test("a recorded skill directory outside the conversation store is never read on revive", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program rule.\n---\nOriginal.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bounded", program: { ...fakeProgram, skills: { own: source } } })
    await host.rest(id, "person")
    const external = fixtureDirectory("tend-skill-untrusted-")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => session.id === id && isConfiguredAgentSession(session)
        ? { ...session, run: { ...session.run, stateDir: external } }
        : session),
    })) }))
    const before = recordOf(writer, id)
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/outside Tend's conversation store/)
    expect(recordOf(writer, id)).toEqual(before)
  })

  test("fork and switch refuse an altered carried source without changing the source run", async () => {
    const { host, writer } = await world()
    const source = "---\nname: carried\ndescription: Conversation rule.\n---\nOriginal.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Source", program: fakeProgram, skills: { carried: source } })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "fork here" }, PERSON), "You said: fork here")
    const point = await until(() => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined), "the fork point")
    const before = runOf(writer, id)
    writeFileSync(join(before.stateDir!, "tend-skills", "skills", "carried", "SKILL.md"), source.replace("Original", "Changed"))
    await expect(host.fork(id, point.cursor!, { program: fakeProgram })).rejects.toThrow(/skill/)
    await expect(host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })).rejects.toThrow(/skill/)
    expect(runOf(writer, id)).toEqual(before)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.rest(id, "person")
  })

  test("program and conversation share one 32-skill limit at spawn", async () => {
    const { host, writer } = await world()
    const skills = Object.fromEntries(Array.from({ length: 32 }, (_, index) => {
      const name = `own-${index}`
      return [name, `---\nname: ${name}\ndescription: Program rule.\n---\nRule.\n`]
    }))
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Too many", program: { ...fakeProgram, skills },
      skills: { carried: "---\nname: carried\ndescription: Conversation rule.\n---\nRule.\n" },
    })).rejects.toThrow(/at most 32/)
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })

  test("a fork carries the source's skills into its own state", async () => {
    const { host, writer } = await world()
    const source = "---\nname: notes\ndescription: Read first.\n---\nKeep notes.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Source", program: fakeProgram, skills: { notes: source } })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "fork here" }, PERSON), "You said: fork here")
    const point = await until(() => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined), "the fork point")
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const forkId = forked.id!
    expect(recordOf(writer, forkId)?.launch).toEqual({ kind: "configured-agent", skills: { notes: createHash("sha256").update(source).digest("hex") } })
    expect(await Bun.file(join(runOf(writer, forkId).stateDir!, "tend-skills", "skills", "notes", "SKILL.md")).text()).toBe(source)
    await host.rest(forkId, "person")
    await host.rest(id, "person")
  })

  test("a conversation that names no skills hands its program none", async () => {
    const { host, writer } = await world()
    let handed: unknown = "unset"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: { ...fakeProgram, command: (input) => { handed = input.skills; return fakeProgram.command(input) } } })
    expect(handed).toBeUndefined()
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
  })

  test("the sent list belongs to the session: a program switch keeps it", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switcher", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed before", recall: "typed before" }, PERSON), "You said: typed before")
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(runOf(writer, id).sent).toEqual(["typed before"])
    expect(host.transcript(id)?.sent).toEqual(["typed before"])
    await host.rest(id, "person")
  })

  test("an accepted prompt reads running before its program says a word, and settles with the turn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Silent start", program: fakeProgram })
    await host.prompt(id, { delivery: "queue", message: "stall-silently", recall: null }, PERSON)
    expect(host.transcript(id)?.status).toBe("running")
    await host.abort(id, "person")
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the stopped turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "after", recall: null }, PERSON), "You said: after")
    await host.rest(id, "person")
  })

  test("an accepted prompt is stamped with the clock's instant; a refused prompt is not", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const accepted = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const { id } = await accepted.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stamped", program: fakeProgram })
    await accepted.host.prompt(id, { delivery: "queue", message: "stamp me", recall: null }, PERSON)
    await until(() => recordOf(accepted.writer, id)?.lastPromptAt === new Date(stampClock.now()).toISOString() ? true : undefined, "the prompt stamp")

    const refuseClock = testClock({ startsAt: 1_700_000_000_000 })
    const refusing = handDrivenPiChild(command => command === "prompt")
    const denied = await world({ spawnProcess: () => refusing.process as never, hostTimers: refuseClock.timers, hostClock: refuseClock })
    const { id: refusedId } = await denied.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refused", program: fakeProgram })
    await expect(denied.host.prompt(refusedId, { delivery: "queue", message: "do not stamp", recall: null }, PERSON)).rejects.toThrow(/refused the command/)
    expect(recordOf(denied.writer, refusedId)?.lastPromptAt).toBeUndefined()
  })

  test("the person's accepted prompt is heard with its words; a station's prompt, mail and a refused prompt are not", async () => {
    const { host, writer, prompted } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Heard", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    await settledTurn(host, writer, id, () => host.deliverMail(id, `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom the user · message 1\nreview the PR`, "queue", "now"), "review the PR")
    expect(prompted).toEqual([])
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Fix the flaky test", recall: "Fix the flaky test" }, PERSON), "You said: Fix the flaky test")
    expect(prompted).toEqual([{ sessionId: id, words: "Fix the flaky test" }])
    await host.rest(id, "person")

    const refusing = handDrivenPiChild(command => command === "prompt")
    const denied = await world({ spawnProcess: () => refusing.process as never })
    const { id: refusedId } = await denied.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refused", program: fakeProgram })
    await expect(denied.host.prompt(refusedId, { delivery: "queue", message: "unheard", recall: null }, PERSON)).rejects.toThrow(/refused the command/)
    expect(denied.prompted).toEqual([])
  })

  test("mail spoken into a conversation is not the person's prompt: no prompt stamp, no recall history", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const { host, writer } = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mailed", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.deliverMail(id, `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom the user · message 1\nreview the PR`, "queue", "now"), "review the PR")
    expect(recordOf(writer, id)?.lastPromptAt).toBeUndefined()
    expect(host.transcript(id)?.sent).toEqual([])
    const mailRow = host.transcript(id)!.items.find(row => row.item.role === "user")
    expect(mailRow?.said).toEqual({ letters: [{ from: { kind: "user" }, mail: { via: null, tags: [], revision: 1 }, content: { kind: "words", body: "review the PR" } }] })
    expect(mailRow?.turn).toBeUndefined()
    await host.rest(id, "person")
  })

  test("framed mail waiting for a turn to end carries its letters in the queue", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    const framed = `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom station workers · message 4\nPR #12 is green.`
    await host.deliverMail(id, framed, "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{
      delivery: "queue",
      message: framed,
      said: { letters: [{ from: FROM_WORKERS, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words", body: "PR #12 is green." } }] },
    }])
    await host.rest(id, "person")
  })

  test("a prompt a station speaks is the station's row, named by the station's title: no prompt stamp, no recall history, and kept by its turn for the transcript at rest", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const { host, writer } = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const brief = "Fix PR #12 at head 4f3a.\nUse the pr-fix-agent skill."
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fixer", program: fakeProgram, prompt: { message: brief, voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: Fix PR #12") && host.transcript(id)?.status === "idle" ? true : undefined, "the brief's turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    const rows = host.transcript(id)!.items.filter(row => row.item.role === "user")
    expect(rows.map(row => row.said?.letters.map(letter => letter.from))).toEqual([[FROM_WORKERS], [FROM_WORKERS]])
    expect(rows.map(row => row.turn)).toEqual([undefined, undefined])
    expect(recordOf(writer, id)?.lastPromptAt).toBeUndefined()
    expect(host.transcript(id)?.sent).toEqual([])
    const kept = await writer.files.sentTurns(id)
    expect(Object.fromEntries(kept)).toEqual({
      [spokenTurnKey("", brief, 0)]: { by: { kind: "station", stationId: "workers" } },
      [spokenTurnKey("", "Push it.", 0)]: { by: { kind: "station", stationId: "workers" } },
    })
    await host.rest(id, "person")
  })

  test("the same words from a station and from the person are each their own turn, live and read again", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pusher", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: "Push it." }, PERSON), "Push it.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "Push it.")
    const speakers = () => host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => row.said?.letters.map(letter => letter.from) ?? "person")
    await until(() => speakers().length === 3 ? true : undefined, "three turns")
    expect(speakers()).toEqual([[FROM_WORKERS], "person", [FROM_WORKERS]])
    expect(recordOf(writer, id)?.lastPromptAt).toBeDefined()
    await host.rest(id, "person")
  })

  test("a fork carries who said each row it copies", async () => {
    const { host, writer } = await world()
    const brief = "Fix PR #12 at head 4f3a."
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Brancher", program: fakeProgram, prompt: { message: brief, voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: Fix PR #12") && host.transcript(id)?.status === "idle" ? true : undefined, "the brief's turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: "second attempt", message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const carried = host.transcript(forked.id!)!.items.filter(row => row.item.role === "user")
    expect(carried.map(row => row.said?.letters.map(letter => letter.from) ?? "person")).toEqual([[FROM_WORKERS]])
    expect(await carriedText(writer, forked.id!)).toContain('"said"')
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a conversation kept alive stays so across a program switch, a restart and a revive, and a fork of it is a new conversation the idle release may stop", async () => {
    const { host, writer } = await world()
    const id = (await spawnSettled(host, writer, { displayName: "Kept", program: fakeProgram, keepAlive: true }, "first attempt")).id
    const switched = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, switched)
    expect(runOf(writer, id).keepAlive).toBe(true)
    await host.restart(id, switched, "person")
    expect(runOf(writer, id).keepAlive).toBe(true)
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "words", program: switched })
    expect(runOf(writer, id).keepAlive).toBe(true)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: "second attempt", message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: switched })
    expect(runOf(writer, forked.id!).keepAlive).toBe(false)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a station's prompt waiting for the turn to end is the station's, and withdraw leaves it queued", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Station waits", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: "mine typed", message: "mine", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "Rebase onto main.", delivery: "queue" }, spokenByStation("prs"))
    await until(() => host.transcript(id)?.queue.length === 2 ? true : undefined, "the queue")
    expect(host.transcript(id)?.queue.map(row => row.said?.letters.map(letter => letter.from) ?? "person")).toEqual(["person", [{ kind: "station", stationId: "prs", title: "prs" }]])
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: "mine typed", attachments: [] }] })
    expect(host.transcript(id)?.queue.map(row => row.message)).toEqual(["Rebase onto main."])
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: Rebase onto main.") ? true : undefined, "the station's prompt after the turn")
  })

  test("mail to a switched conversation carries its retained history instead of waiting for the composer", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switched reviewer", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed before", recall: "typed before" }, PERSON), "You said: typed before")
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    await settledTurn(host, writer, id, () => host.deliverMail(id, "review the PR", "queue", "now"), "review the PR")
    const heard = host.transcript(id)!.items.map(row => textOfItem(row.item)).join("\n")
    expect(heard).toContain("typed before")
    await settledTurn(host, writer, id, () => host.deliverMail(id, "and the second brief", "queue", "now"), "You said: and the second brief")
    await host.rest(id, "person")
  })

  test("a resting draft survives daemon restart and clears without a tombstone", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-draft"
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? {
              ...station,
              sessions: [
                {
                  id,
                  callsign: `called-${id}`,
                  identityRevision: 0,
                  displayName: "Draft keeper",
                  alive: false,
                  machine: "local",
                  terminal: "fake-pi",
                  terminalSessionId: null,
                  token: "draft-token",
                  launch: { executable: "bun" },
                  card: { station: null, agent: null }, asks: [],
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "fake-pi",
                    stateDir: join(directory, "conversations", id),
                    summary: {
                      status: "exited" as const,
                      revision: 0,
                      epoch: 1,
                      pendingRequests: 0,
                    },
                  },
                },
              ],
            }
          : station,
      ),
    }))

    await host.draft(id, "keep this thought")

    const standing = recordOf(writer, id)?.run
    if (standing?.kind !== "conversation") throw new Error("unreachable")
    expect(standing.draft).toBe("keep this thought")
    await expect(
      host.draft(
        id,
        "🙂".repeat(Math.floor(CONVERSATION_DRAFT_MAX_BYTES / 4) + 1),
      ),
    ).rejects.toThrow(/UTF-8 bytes/)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)?.run
    if (resting?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.draft).toBe("keep this thought")

    await rebooted.host.draft(id, "")
    const cleared = recordOf(rebooted.writer, id)?.run
    if (cleared?.kind !== "conversation") throw new Error("unreachable")
    expect(Object.hasOwn(cleared, "draft")).toBe(false)
  })

  test("fork spawns a new session before the selected message, leaving the source and its history untouched", async () => {
    const { host, writer } = await world()
    const program = fakeAgent({ executable: process.execPath })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Branching conversation", program }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const point = await until(
      () => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt")),
      "the fork point",
    )
    const sourceBefore = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, (line) => lines.push(line))

    await expect(host.fork(id, "nope", { program })).rejects.toThrow(/not a message/)
    const forked = await host.fork(id, point.cursor!, { program })

    expect(forked.cancelled).toBe(false)
    expect(forked.text).toBe("second attempt")
    expect(forked.id).toBeTruthy()
    expect(forked.id).not.toBe(id)
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })).toBe(sourceBefore)
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("You said: second attempt")
    expect(runOf(writer, id).summary.epoch).toBe(1)
    expect(lines.some((line) => line.type === "hello" && line.epoch === 2)).toBe(false)

    const created = runOf(writer, forked.id!)
    expect(created.program).toBe("fake-agent")
    expect(created.draft).toBe("second attempt")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect(created.handoff?.from).toBe("fake-agent")
    expect((await carriedText(writer, forked.id!))).toContain("first attempt")
    expect((await carriedText(writer, forked.id!))).not.toContain("second attempt")
    expect(existsSync(fakeSessionFileOf(created.stateDir!))).toBe(false)
    const newTranscript = await until(
      () => {
        const current = host.transcript(forked.id!)
        return current !== undefined && current.items.length > 0 ? current : undefined
      },
      "the new session",
    )
    expect(JSON.stringify(newTranscript.items)).toContain("first attempt")
    expect(JSON.stringify(newTranscript.items)).not.toContain("second attempt")
    await host.rest(forked.id!, "person")
  })

  test("a dialog is waiting on the board; the answer takes it back", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Asker",
      program: fakeProgram,
      prompt: { message: "ask me something", voice: PERSON },
    })

    await until(
      () => {
        const run = recordOf(writer, id)?.run
        return run?.kind === "conversation" && run.summary.status === "waiting"
          ? host.transcript(id)?.pendingRequests[0] : undefined
      },
      "the durable confirm dialog",
    )
    const waiting = runOf(writer, id)
    expect(waiting.summary.status).toBe("waiting")
    expect(waiting.summary.pendingRequests).toBe(1)
    expect(waiting.summary.question).toBe("Run the scripted thing?")
    expect(waiting.summary.ask).toEqual({ requestId: expect.any(String), kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] })

    const request = host.transcript(id)!.pendingRequests[0]!
    expect(request.detail as object).toMatchObject({ method: "confirm", id: request.requestId })
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    expect(host.transcript(id)?.pendingRequests).toEqual([])
    await until(
      () => runOf(writer, id).summary.status === "idle" ? true : undefined,
      "the answered settle",
    )
    expect(said(host, id)).toContain("You said yes.")
    await expect(host.respond(id, request.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(
      /not pending/,
    )
  })

  test("a setStatus line rides the summary as the agent's hand (S9)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Narrator",
      program: fakeProgram,
      prompt: { message: "narrate your work", voice: PERSON },
    })
    await until(() => {
      const record = recordOf(writer, id)
      return record?.run?.kind === "conversation" &&
        record.run.summary.statusLine === "tending the garden"
        ? true
        : undefined
    }, "the status line on the record")
    expect(host.transcript(id)?.statusLine).toBe("tending the garden")
    expect(host.transcript(id)?.widgets).toEqual([])
  })

  test("a spawn's link lands in the record's own commit, and leaves with a child that never stood", async () => {
    const { host, writer } = await world()
    const { id: planner } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Planner",
      program: fakeProgram,
    })
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === planner && session.run?.kind === "conversation"
            ? mapConversationRun(session, (run) => ({
                ...run,
                boards: {
                  plan: {
                    revision: 1,
                    shapes: [{ id: "w", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40 }],
                  },
                },
              }))
            : session,
        ),
      })),
    }))
    const boardOf = () => {
      const run = recordOf(writer, planner)?.run
      if (run?.kind !== "conversation") throw new Error("unreachable")
      return run.boards?.plan
    }
    const before = writer.current().revision
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Worker",
      program: fakeProgram,
      link: { session: planner, board: "plan", shape: "w" },
    })
    const accepted = writer.current()
    expect(recordOf(writer, id)).toBeDefined()
    expect(boardOf()?.shapes[0]?.link).toEqual({ session: id })
    expect(accepted.revision).toBeGreaterThan(before)
    await host.rest(id, "person")
    await writer.write((document: StateDocument) => unlinkSessionInDocument(document, id))
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)

    await expect(
      host.spawnInto("workers", { keepAlive: false, by: "person",
        displayName: "Stillborn",
        program: { id: "nope", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "/nonexistent/tend-no-such-agent", args: [] }) },
        link: { session: planner, board: "plan", shape: "w" },
      }),
    ).rejects.toThrow()
    expect(
      writer.current().stations[0]!.sessions.map((session) => session.displayName),
    ).toEqual(["Planner", "Worker"])
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)
  })

  test("permanent archived deletion removes the state directory and uploaded attachments", async () => {
    const { host, writer, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Erase fully",
      program: fakeProgram,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "erase.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "Keep this only until deletion.",
      attachments: [uploaded],
    }, PERSON)
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const run = runOf(writer, id)
    expect(existsSync(run.stateDir!)).toBe(true)
    await expect(files.resolve(uploaded)).resolves.toBeString()
    const lines: string[] = []
    host.subscribe(id, (line) => lines.push(line.type))

    await host.rest(id, "person")
    lines.length = 0
    await host.deleteArchived(id, run)

    expect(lines).toEqual(["end"])
    expect(existsSync(run.stateDir!)).toBe(false)
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("permanent deletion refuses a home outside the store, or a name standing on a link", async () => {
    const { host, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const elsewhere = fixtureDirectory("tend-delete-outside-")
    await expect(host.deleteArchived("sess-x", { stateDir: join(elsewhere, "sess-x") })).rejects.toThrow(/outside Tend's conversation store/)
    await expect(host.deleteArchived("sess-x", { sessionFile: join(elsewhere, "sess-x.jsonl") })).rejects.toThrow(/outside Tend's conversation store/)
    symlinkSync(elsewhere, join(conversations, "sess-link"))
    await expect(host.deleteArchived("sess-link", { stateDir: join(conversations, "sess-link") })).rejects.toThrow(/not a directory/)
    expect(existsSync(elsewhere)).toBe(true)
    await expect(host.deleteArchived("sess-gone", { stateDir: join(conversations, "sess-gone") })).resolves.toBeUndefined()
    await Bun.write(join(conversations, "sess-old.jsonl"), "")
    await expect(host.deleteArchived("sess-old", { sessionFile: join(conversations, "sess-old.jsonl") })).resolves.toBeUndefined()
    expect(existsSync(join(conversations, "sess-old.jsonl"))).toBe(false)
  })

  test("a daemon upgrade drains its child rather than orphaning it, and the next boot reports the session gone", async () => {
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, directory } = await world({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env,
        stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return child
    } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Upgraded",
      program: fakeProgram,
      prompt: { message: "still here?", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const child = children[0]!
    expect(child.exitCode).toBeNull()
    expect(recordOf(writer, id)?.alive).toBe(true)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    expect(await child.exited).not.toBeNull()
    expect(() => process.kill(child.pid, 0)).toThrow()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.rest.kind).toBe("released")
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(
      () => (recordOf(rebooted.writer, id)?.alive === true ? true : undefined),
      "the revive",
    )
    expect(children).toHaveLength(1)
    const revivedRun = recordOf(rebooted.writer, id)?.run
    if (revivedRun?.kind !== "conversation") throw new Error("unreachable")
    expect(revivedRun.rest.kind).toBe("none")
  })

  test("a daemon restart rests every conversation; revive resumes it whole", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Survivor",
      program: fakeProgram,
      prompt: { message: "remember this line", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const before = recordOf(writer, id)!
    expect(before.alive).toBe(true)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.summary.pendingRequests).toBe(0)
    expect(resting.run.rest.kind).toBe("released")
    await expect(
      rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "anyone home?" }, PERSON),
    ).rejects.toThrow(/resting/)

    const restingRows = await rebooted.host.readRestingTranscript(resting.run, piTransport())
    expect(JSON.stringify(restingRows)).toContain("You said: remember this line")
    expect(restingRows.some((row) => row.cursor !== undefined)).toBe(true)
    expect(restingRows.find((row) => row.item.role === "user")?.item.parts).toEqual([{ kind: "text", text: "remember this line" }])

    await expect(rebooted.host.revive(id, { by: "person", then: "continue" })).rejects.toThrow(/unavailable; restore its station\/adapter to resume/)
    expect(recordOf(rebooted.writer, id)?.alive).toBe(false)
    expect(recordOf(rebooted.writer, id)?.inputRevision ?? 0).toBe(resting.inputRevision ?? 0)
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    const revived = recordOf(rebooted.writer, id)
    expect(revived?.alive).toBe(true)
    expect(revived?.inputRevision).toBe((resting.inputRevision ?? 0) + 1)
    expect(revived?.token).not.toBe(before.token)
    if (revived?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(revived.run.summary.epoch).toBe(2)
    expect(said(rebooted.host, id)).toContain("You said: remember this line")

    await rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "again" }, PERSON)
    await until(
      () => said(rebooted.host, id).includes("You said: again") ? true : undefined,
      "the second settle",
    )
  })

  test("an older record is read from its file at rest, and moves into a state directory at its first revive with the program at hand", async () => {
    const { host, writer, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const id = "sess-older"
    const sessionFile = join(conversations, `${id}.jsonl`)
    await Bun.write(sessionFile, `${JSON.stringify({ type: "message", id: "a1", parentId: null, message: { role: "user", content: "written by the old daemon" } })}\n`)
    const older: SessionRecord = {
      id, callsign: `called-${id}`, identityRevision: 0, displayName: "Older", alive: false, machine: "local", terminal: "fake-pi", terminalSessionId: null, token: "old-token",
      launch: { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile] },
      card: { station: null, agent: null }, asks: [],
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", sessionFile, summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 } },
    }
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [older] } : station) }))

    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), piTransport()))).toContain("written by the old daemon")

    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    await host.revive(id, { by: "person", then: "continue" })
    expect(runOf(writer, id).sessionFile).toBe(sessionFile)
    expect(runOf(writer, id).stateDir).toBeUndefined()
    expect(said(host, id)).toContain("written by the old daemon")
    await host.rest(id, "person")

    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    const migrated = runOf(writer, id)
    expect(migrated.stateDir).toBe(join(conversations, id))
    expect(migrated).not.toHaveProperty("sessionFile")
    expect(existsSync(sessionFile)).toBe(false)
    expect(existsSync(join(conversations, id, "session.jsonl"))).toBe(true)
    expect(rawLaunchOf(writer, id).args).toContain(join(conversations, id, "session.jsonl"))
    expect(said(host, id)).toContain("written by the old daemon")
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the move" }, PERSON)
    await until(() => said(host, id).includes("You said: after the move") ? true : undefined, "the settle after the move")
    await host.rest(id, "person")
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), piTransport()))).toContain("You said: after the move")
  })

  test("a cache-migrated raw Pi launch refuses without its station but revives saved history through authored Pi without a prompt", async () => {
    const { host, writer, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const id = "sess-cache-migrated"
    const sessionFile = join(conversations, `${id}.jsonl`)
    await Bun.write(sessionFile, `${JSON.stringify({ type: "message", id: "a1", parentId: null, message: { role: "user", content: "saved earlier turn" } })}\n`)
    const old: SessionRecord = {
      id, callsign: `called-${id}`, identityRevision: 0, displayName: "Saved Pi worker", alive: false, machine: "local", terminal: "pi", terminalSessionId: null, token: "old-token",
      launch: { executable: "/dev/null/tend-pi-station-required", args: [] }, card: { station: null, agent: null }, asks: [],
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile, summary: { status: "exited", revision: 0, epoch: 7, pendingRequests: 0 } },
    }
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [old] } : station) }))
    const program = piProgram("pi")
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Transport primer", program })
    await expect(host.revive(id, { by: "person", then: "continue" })).rejects.toThrow(/not installed|not found|requires/)
    expect(runOf(writer, id).summary.epoch).toBe(7)
    expect(recordOf(writer, id)?.alive).toBe(false)
    await host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(writer, id).summary.epoch).toBe(8)
    expect(recordOf(writer, id)?.alive).toBe(true)
    expect(said(host, id)).toContain("saved earlier turn")
    expect((host.transcript(id)?.items ?? []).filter((row) => row.item.role === "user" && row.cursor === "a1" &&
      row.item.parts.some((part) => part.kind === "text" && part.text === "saved earlier turn"))).toHaveLength(1)
    expect((host.transcript(id)?.items ?? []).filter((row) => row.item.role === "user")).toHaveLength(1)
    await host.rest(id, "person")
  })

  test("a spawn wears its model and thinking level, and every revive re-wears them", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Dressed",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.configured).toEqual({
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    expect(summarizeConversation(host.transcript(id)!)).toMatchObject({ model: "fancy", thinkingLevel: "low" })
    expect(record.run.summary).toMatchObject({ model: "fancy", thinkingLevel: "low" })

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(summarizeConversation(rebooted.host.transcript(id)!)).toMatchObject({ model: "fancy", thinkingLevel: "low" })
  })

  test("the daemon's mark: stamped when the daemon rests a child, left off an already-resting record, cleared by the attempt to revive", async () => {
    const { host, writer, directory } = await world()
    const { id: survivor } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Survivor",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    const { id: sleeper } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Sleeper",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    await host.rest(sleeper, "person")
    expect(runOf(writer, sleeper).rest.kind).toBe("none")

    await host.stop()
    expect(runOf(writer, survivor).rest.kind).toBe("released")
    expect(runOf(writer, sleeper).rest.kind).toBe("none")
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, survivor).rest.kind).toBe("released")
    expect(runOf(rebooted.writer, sleeper).rest.kind).toBe("none")

    await rebooted.host.revive(survivor, { by: "person", then: "continue", program: fakeProgram })
    expect(runOf(rebooted.writer, survivor).rest.kind).toBe("none")
    expect(recordOf(rebooted.writer, survivor)?.alive).toBe(true)
    await rebooted.host.rest(survivor, "person")
    expect(runOf(rebooted.writer, survivor).rest.kind).toBe("none")
  })

  test("a graceful restart brings idle agents back released, waking none of them, and leaves a person's rest alone", async () => {
    const { host, writer, directory } = await world()
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, {
        id: "prs", title: "PRs", updatedRevision: 0, draw: null, view: null,
        conditions: [], sessions: [],
      }],
    }))
    const { id: worker } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Worker", program: fakeProgram })
    const { id: reviewer } = await host.spawnInto("prs", { keepAlive: false, by: "person", displayName: "Reviewer", program: fakeProgram })
    const { id: resting } = await host.spawnInto("prs", { keepAlive: false, by: "person", displayName: "Resting", program: fakeProgram })
    await host.rest(resting, "person")
    await host.stop()
    expect(runOf(writer, worker).rest.kind).toBe("released")
    expect(runOf(writer, reviewer).rest.kind).toBe("released")
    expect(runOf(writer, resting).rest.kind).toBe("none")
    expect(runOf(writer, worker).interruptedTurn).toBeUndefined()
    expect(runOf(writer, reviewer).interruptedTurn).toBeUndefined()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(), machineId: "local",
      revive: id => rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [], failed: [] })
    expect(recordOf(rebooted.writer, worker)?.alive).toBe(false)
    expect(recordOf(rebooted.writer, reviewer)?.alive).toBe(false)
    expect(runOf(rebooted.writer, worker).rest.kind).toBe("released")
    expect(runOf(rebooted.writer, reviewer).rest.kind).toBe("released")
    expect(recordOf(rebooted.writer, resting)?.alive).toBe(false)
    expect(runOf(rebooted.writer, resting).rest.kind).toBe("none")
  })

  test("an active turn is recorded as interrupted and continues at boot, while an idle agent stays released", async () => {
    const { host, writer, directory } = await world()
    const { id: idle } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const { id: active } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, active).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    expect(runOf(writer, idle).interruptedTurn).toBeUndefined()
    expect(runOf(writer, active).interruptedTurn).toMatchObject({ kind: "shutdown", epoch: 1 })
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await reviveRestedByDaemon({
      document: rebooted.writer.current(), machineId: "local",
      revive: id => rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    expect(runOf(rebooted.writer, idle).interruptedTurn).toBeUndefined()
    expect(recordOf(rebooted.writer, idle)?.alive).toBe(false)
    expect(runOf(rebooted.writer, idle).rest.kind).toBe("released")
    await until(() => said(rebooted.host, active).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    expect(runOf(rebooted.writer, active).interruptedTurn).toBeUndefined()
  })

  test("the person's words wake an interrupted conversation as its next turn, never the continue instruction", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    expect(runOf(writer, id).interruptedTurn).toMatchObject({ kind: "shutdown", epoch: 1 })
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "words", program: fakeProgram })
    expect(runOf(rebooted.writer, id).interruptedTurn).toMatchObject({ kind: "shutdown" })
    await rebooted.host.prompt(id, { delivery: "queue", recall: "look at the failing test instead", message: "look at the failing test instead" }, PERSON)
    await until(() => said(rebooted.host, id).includes("You said: look at the failing test instead") ? true : undefined, "his words answered")
    expect(said(rebooted.host, id)).not.toContain("Continue the interrupted work.")
    expect(runOf(rebooted.writer, id).interruptedTurn).toBeUndefined()
  })

  test("an interrupted turn whose revive a second stop cut short still continues at the next boot", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const unrunnable: AgentProgramSpawn = { ...fakeProgram, command: () => ({ executable: "/bin/sh", args: ["-c", "exit 127"] }) }
    const first = await rebootedWorld(directory)
    await first.host.bootReconcile()
    const cut = await reviveRestedByDaemon({
      document: first.writer.current(), machineId: "local",
      revive: revived => first.host.revive(revived, { by: "person", then: "continue", program: unrunnable }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
      report: () => {},
    })
    expect(cut.failed).toEqual([id])
    await first.host.stop()
    await first.writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const second = await rebootedWorld(directory)
    await second.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: second.writer.current(), machineId: "local",
      revive: revived => second.host.revive(revived, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [id], failed: [] })
    await until(() => said(second.host, id).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    expect(runOf(second.writer, id).interruptedTurn).toBeUndefined()
  })

  test("an interrupted turn woken without words compacts first, then continues the interrupted work", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const next = await rebootedWorld(directory)
    await next.host.bootReconcile()
    await next.host.revive(id, { by: "person", then: "words", program: fakeProgram })
    expect(said(next.host, id)).not.toContain("Continue the interrupted work.")
    await next.host.configure(id, { setting: "compact", value: null })
    await next.host.continueInterruptedTurn(id)
    await until(() => said(next.host, id).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    const items = next.host.transcript(id)?.items ?? []
    const compaction = items.findIndex((row) => row.item.role === "note" && row.item.parts[0]?.kind === "note" && row.item.parts[0].note === "compaction")
    const continued = items.findIndex((row) => row.item.role === "user" && JSON.stringify(row.item).includes("Continue the interrupted work."))
    expect(compaction).toBeGreaterThanOrEqual(0)
    expect(continued).toBeGreaterThan(compaction)
    await until(() => runOf(next.writer, id).interruptedTurn === undefined ? true : undefined, "the mark cleared")
  })

  test("continuing an interrupted turn does nothing for a conversation that carries none", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Quiet", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => (rows(host, id) >= 2 ? true : undefined), "the settle")
    const before = said(host, id)
    await host.continueInterruptedTurn(id)
    expect(said(host, id)).toBe(before)
  })

  test("local boot reconciliation leaves a remote machine's live record for its own daemon", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Local", program: fakeProgram })
    const local = recordOf(writer, id)!
    await writer.write(document => ({
      ...document,
      stations: document.stations.map(station => ({
        ...station,
        sessions: [...station.sessions, { ...local, id: "remote-session", machine: "devbox" }],
      })),
    }))
    await host.bootReconcile()
    const remote = recordOf(writer, "remote-session")!
    expect(remote.alive).toBe(true)
    expect(remote.run?.kind === "conversation" ? remote.run.rest : undefined).toEqual({ kind: "none" })
  })

  test("configuring a resting conversation dresses the next revive", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Redressed",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    await host.rest(id, "person")
    await host.configure(id, { setting: "model", value: "fake/later" })
    expect(runOf(writer, id).configured).toEqual({
      model: { provider: "fake", modelId: "later" },
    })
    await expect(host.configure(id, { setting: "compact", value: null })).rejects.toThrow(
      /resting/,
    )

    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(summarizeConversation(host.transcript(id)!).model).toBe("later")
  })

  test("compaction is the program's own busy word until the program finishes it", async () => {
    const { host, writer } = await world()
    const release = join(fixtureDirectory("tend-compact-release-"), "release")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Long station",
      program: heldCompactProgram(release),
      prompt: { message: "hello", voice: PERSON },
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))

    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => undefined)
    let waiting: Promise<unknown> = Promise.resolve()
    try {
      await until(
        () => (host.transcript(id)?.busy === "compacting" ? true : undefined),
        "the compacting state",
      )
      await until(() => {
        const during = recordOf(writer, id)
        return during?.run?.kind === "conversation" && during.run.summary.status === "compacting" ? true : undefined
      }, "the durable compacting state")
      expect(
        lines.some(
          (line) =>
            line.type === "snapshot" && line.state.busy === "compacting",
        ),
      ).toBe(true)
      waiting = host.prompt(id, { delivery: "queue", recall: null, message: "sent while compacting" }, PERSON)
      void waiting.catch(() => undefined)
    } finally {
      await writeFile(release, "")
    }

    await compact
    await waiting
    const queuedRow = (): number => (host.transcript(id)?.items ?? []).findIndex((row) => row.item.role === "user" && JSON.stringify(row.item).includes("sent while compacting"))
    await until(() => host.transcript(id)?.busy === null && host.transcript(id)?.status === "idle" && said(host, id).includes("The earlier conversation established: hello") && queuedRow() >= 0 ? true : undefined, "the compacted transcript and the queued message after it")
    const items = host.transcript(id)?.items ?? []
    const compaction = items.findIndex((row) => row.item.role === "note" && row.item.parts[0]?.kind === "note" && row.item.parts[0].note === "compaction")
    const queued = queuedRow()
    expect(compaction).toBeGreaterThanOrEqual(0)
    expect(queued).toBeGreaterThan(compaction)
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "first after compaction",
    }, PERSON)
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "second after compaction",
    }, PERSON)
    await until(
      () => {
        const transcript = said(host, id)
        return transcript.includes("first after compaction") && transcript.includes("second after compaction")
          ? true
          : undefined
      },
      "the prompt and queued follow-up after compaction",
    )
    await until(() => {
      const after = recordOf(writer, id)
      return after?.run?.kind === "conversation" && after.run.summary.status === "idle" ? true : undefined
    }, "the durable idle state after the follow-up")
    unsubscribe()
  })

  test("daemon stop cancels compaction instead of waiting for its model timeout", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Long station",
      program: longCompactProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const compact = host.configure(id, { setting: "compact", value: null }).catch((error) => error)
    await until(
      () => (host.transcript(id)?.busy === "compacting" ? true : undefined),
      "the busy word",
    )

    await host.stop()
    expect(await compact).toBeInstanceOf(Error)
  })

  test("a spawn whose model the agent refuses did not happen", async () => {
    const { host, writer } = await world()
    await expect(
      host.spawnInto("workers", { keepAlive: false, by: "person",
        displayName: "Refused",
        program: fakeProgram,
        prompt: { message: "hello", voice: PERSON },
        model: { provider: "fake", modelId: "refused" },
      }),
    ).rejects.toThrow(/refused its configuration: no such model: refused/)
    expect(
      writer.current().stations.flatMap((station) => station.sessions),
    ).toHaveLength(0)
  })

  test("a child dying on its own rests the record with its exit note", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Doomed",
      program: fakeProgram,
    })
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "die now" }, PERSON)
    await until(
      () => (recordOf(writer, id)?.alive === false ? true : undefined),
      "the crash to land on the record",
    )
    expect(runOf(writer, id).summary.status).toBe("exited")
    const last = [...lines].reverse().find((line) => line.type === "snapshot")
    expect(last?.type === "snapshot" ? last.state.exit : undefined).toMatchObject({ code: 3, reason: expect.stringContaining("dying on request") })
    expect(host.transcript(id)).toBeUndefined()
  })

  test("subscribers get hello, snapshot, then Tend's events as progress; the settle re-snapshots", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Watched",
      program: fakeProgram,
    })
    const lines: string[] = []
    let settledSnapshots = 0
    const frames: unknown[] = []
    const unsubscribe = host.subscribe(id, (line) => {
      lines.push(line.type)
      if (line.type === "progress") frames.push(line.event)
      if (line.type === "snapshot" && line.state.items.length >= 2) {
        settledSnapshots += 1
      }
    })
    expect(lines.slice(0, 2)).toEqual(["hello", "snapshot"])

    await host.prompt(id, { delivery: "queue", recall: null, message: "paint me" }, PERSON)
    await until(
      () => (settledSnapshots > 0 ? true : undefined),
      "the reconcile snapshot",
    )
    expect(lines).toContain("progress")
    expect(frames.some((frame) => (frame as { kind?: string }).kind === "delta")).toBe(true)
    expect(frames.every((frame) => typeof (frame as { kind?: string }).kind === "string" && !("type" in (frame as object)))).toBe(true)
    unsubscribe()
  })

  test("pi's first text delta paints open and append at consecutive revisions", async () => {
    const pi = handDrivenPiChild()
    const { host } = await world({ spawnProcess: () => pi.process })
    const program: AgentProgramSpawn = {
      id: "hand-driven-pi",
      effort: { kind: "none" },
      transport: piTransport(),
      command: () => ({ executable: PRESENT, args: [] }),
    }
    const lines: ConversationStreamLine[] = []
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Painting", program })
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "say hello" }, PERSON)

    const progress = (): Array<Extract<ConversationStreamLine, { type: "progress" }>> =>
      lines.filter((line): line is Extract<ConversationStreamLine, { type: "progress" }> => line.type === "progress")
    const deltas = await until(() => {
      const painted = progress().flatMap(line => line.event.kind === "delta" ? [{ revision: line.revision, event: line.event }] : [])
      return painted.length >= 2 ? painted : undefined
    }, "the open and append deltas")
    expect(deltas[0]!.event.delta).toEqual({ part: 0, op: "open", body: { kind: "text", text: "" } })
    expect(deltas[1]!.event.delta).toEqual({ part: 0, op: "append", text: "Hello" })
    expect(deltas[1]!.revision).toBe(deltas[0]!.revision + 1)
    const painted = deltas.flatMap(({ event }) => {
      if (event.delta.op === "append") return [event.delta.text]
      if (event.delta.op === "open" && event.delta.body.kind === "text") return [event.delta.body.text]
      return []
    })
    expect(painted.join("")).toBe("Hello")

    pi.speak({ type: "agent_start" })
    pi.speak({ type: "agent_settled" })
    const mixed = await until(() => {
      const idle = progress().flatMap(line => line.event.kind === "status" && line.event.status === "idle" ? [line] : [])
      const settles = progress().flatMap(line => line.event.kind === "settled" ? [line] : [])
      return idle.length > 0 && settles.length > 0 ? { idle: idle[idle.length - 1]!, settle: settles[settles.length - 1]! } : undefined
    }, "the mixed coarse-and-paint frame")
    expect(mixed.settle.revision).toBe(mixed.idle.revision + 1)
    const settleAt = lines.findIndex(line => line.type === "progress" && line.event.kind === "settled")
    expect(lines[settleAt + 1]).toMatchObject({ type: "snapshot", state: { status: "idle" } })
  })

  test("an exit paints once at the final revision before the exit snapshot, and delta revisions stay consecutive", async () => {
    const pi = handDrivenPiChild()
    const { host, writer } = await world({ spawnProcess: () => pi.process })
    const program: AgentProgramSpawn = {
      id: "hand-driven-exit",
      effort: { kind: "none" },
      transport: piTransport(),
      command: () => ({ executable: PRESENT, args: [] }),
    }
    const lines: ConversationStreamLine[] = []
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Exiting", program })
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "say hello" }, PERSON)
    const progress = (): Array<Extract<ConversationStreamLine, { type: "progress" }>> =>
      lines.filter((line): line is Extract<ConversationStreamLine, { type: "progress" }> => line.type === "progress")
    const deltas = await until(() => {
      const painted = progress().filter(line => line.event.kind === "delta")
      return painted.length >= 2 ? painted : undefined
    }, "the open and append deltas")
    expect(deltas[1]!.revision).toBe(deltas[0]!.revision + 1)
    const finalRevision = host.transcript(id)!.revision
    pi.process.kill()
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the exit")
    const exits = progress().filter(line => line.event.kind === "exited")
    expect(exits).toHaveLength(1)
    expect(exits[0]!.revision).toBe(finalRevision)
    const exitAt = lines.findIndex(line => line.type === "progress" && line.event.kind === "exited")
    expect(lines[exitAt + 1]).toMatchObject({ type: "snapshot", state: { exit: { code: 0 } } })
  })

  test("mail lands as a turn when the agent has settled, and through the program's own queue mid-turn", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mailbox", program: fakeProgram })
    await host.deliverMail(id, "a settled word", "queue", "now")
    await until(() => said(host, id).includes("You said: a settled word") ? true : undefined, "mail as a turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the blocking ask")
    await host.deliverMail(id, "a word mid-turn", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "a word mid-turn" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: a word mid-turn") ? true : undefined, "the queued mail's turn")
  })

  test("mail asked to steer lands in the running turn through the program's own steer", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Steered", program: fakeProgram })
    expect(host.canSteer(id)).toBe(true)
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the blocking ask")
    await host.deliverMail(id, "change course", "steer", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "steer", message: "change course" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: change course") ? true : undefined, "the steered mail's turn")
  })

  test("mail that may reach only a running turn is refused between turns, writing nothing to the program, and steered in once a turn runs", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Only while running", program: fakeProgram })
    const carriesNote = () => child.written.filter(frame => String(frame.message ?? "").includes("a note"))

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })
    expect(carriesNote()).toEqual([])
    expect(host.transcript(id)?.queue).toEqual([])

    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await host.deliverMail(id, "a note", "steer", "running")

    await until(() => carriesNote().length === 1 ? true : undefined, "the steered note")
  })

  test("mail that may reach only a running turn is refused, never held, when it would wait for the turn to end", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Queued while running", program: fakeProgram })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")

    await expect(host.deliverMail(id, "a queued note", "queue", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    expect(child.written.filter(frame => String(frame.message ?? "").includes("a queued note"))).toEqual([])
  })

  test("mail that may reach only a running turn is refused, never held, by a program that cannot be steered", async () => {
    const child = controlledPiChild()
    const unsteerable: AgentProgramSpawn = { ...controlledProgram("unsteerable"), transport: { ...piTransport(), deliveries: [] } }
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unsteerable", program: unsteerable })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("mail that may reach only a running turn is refused, never held, while another send holds the conversation's gate", async () => {
    const child = controlledPiChild("prompt")
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gated", program: fakeProgram })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    const steering = host.prompt(id, { delivery: "steer", recall: null, message: "the person steers" }, PERSON)
    await until(() => child.written.some(frame => String(frame.message ?? "").includes("the person steers")) ? true : undefined, "the person's steer in flight")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    child.release()
    await steering
    expect(child.written.filter(frame => String(frame.message ?? "").includes("a note"))).toEqual([])
  })

  test("a fork whose source moves before its record commits refuses and leaves only the moved source", async () => {
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, faults } = await world({
      spawnProcess: input => {
        const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        spawned.push(child)
        return child
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Brancher", program: fakeProgram, prompt: { message: "first attempt", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "idle" && said(host, id).includes("You said: first attempt") ? true : undefined, "the first settle")
    const point = await until(
      () => said(host, id).includes("You said: first attempt")
        ? host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined)
        : undefined,
      "the fork point",
    )
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, { id: "planner", title: "Planner", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }],
    }))
    const sourceBefore = JSON.stringify(runOf(writer, id))
    const original = writer.write.bind(writer)
    let hasMoved = false
    faults.write = async (build) => {
      const candidate = build(writer.current())
      const standsFork = candidate.stations.some(station => station.sessions.some(session => session.displayName.endsWith("(fork)")))
      if (standsFork && !hasMoved) {
        hasMoved = true
        const record = recordOf(writer, id)!
        await original(document => ({
          ...document,
          stations: document.stations.map(station => {
            if (station.id === "workers") return { ...station, sessions: station.sessions.filter(session => session.id !== id) }
            if (station.id === "planner") return { ...station, sessions: [...station.sessions, record] }
            return station
          }),
        }))
      }
      return original(build)
    }
    await expect(host.fork(id, point.cursor!, { program: fakeProgram })).rejects.toThrow(/changed while it was being forked/)
    delete faults.write
    const sessions = writer.current().stations.flatMap(station => station.sessions)
    expect(sessions.map(session => session.id)).toEqual([id])
    expect(sessions.some(session => session.displayName.endsWith("(fork)"))).toBe(false)
    expect(writer.current().stations.find(station => station.sessions.some(session => session.id === id))?.id).toBe("planner")
    expect(JSON.stringify(runOf(writer, id))).toBe(sourceBefore)
    expect(spawned).toHaveLength(1)
    expect(host.transcript(id)).toBeDefined()
    await host.rest(id, "person")
  })

  test("a pi from before get_entries describes itself and then refuses the history probe: it does not speak the transport, and never stands", async () => {
    const { host, writer } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: piProgram("fake-pi-old", "--old") }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("history" refused: unknown command: get_entries\)\.$/)
    expect(writer.current().stations.flatMap(station => station.sessions)).toEqual([])
  })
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

  test("a steered mail the program reads is spoken", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Reads it", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const read = await host.deliverMail(id, "mail steered into a turn that reads it", "steer", "now")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await read.spoken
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

  test("prompts held for a turn that never ends go when the conversation rests", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Rested", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the endless turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "never heard" }, PERSON)
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "never heard" }])
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the revived conversation")
    expect(host.transcript(id)?.queue).toEqual([])
    expect(said(host, id)).not.toContain("You said: never heard")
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
    const { host, directory } = await world()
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
      mailRelations: () => [],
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
      mailRelations: () => [],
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
    const live = await liveRead(host, child, id)
    child.ack(live!.id)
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

const filesUnder = (root: string): string[] => {
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(root, entry.name)) : [join(root, entry.name)],
  )
}

const spawnCapturing =
  (onSpawn: (input: ChildSpawn) => void) =>
  (input: ChildSpawn) => {
    onSpawn(input)
    return Bun.spawn([input.executable, ...input.args], {
      cwd: input.cwd,
      env: input.env,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    })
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
      overlayOf: (program: string, account?: string): Record<string, string> =>
        account === undefined ? {} : { ACCOUNT_HOME: `/accounts/${program}/${account}`, SHARED: "account" },
    }
    const policy: ConversationPolicy = {
      accounts: { ...accounts, markExhausted: async () => {}, clearExhausted: async () => {}, exhaustedAt: () => [] },
      programOf: () => undefined, modelGate: () => undefined,
      strategies: () => [],
      signedOut: async () => {},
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
      accounts: { overlayOf: () => ({}), markExhausted: async () => {}, clearExhausted: async () => {}, exhaustedAt: () => [] },
      programOf: (_stationId, programId) => programId === program.id ? program : undefined, modelGate: () => undefined,
      strategies: () => [],
      signedOut: async () => {},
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
                card: { station: null, agent: null }, asks: [],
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
                card: { station: null, agent: null }, asks: [],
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
            args: [...derived.args, `--home=${environment.HOME}`, `--config=${environment.TEND_LEGACY_CONFIG}`],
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

  test("a derived legacy secret reaches the child but never the durable record, generated files or logs", async () => {
    const secret = "canary-legacy-key-91cd"
    const launches: ChildSpawn[] = []
    const logs: string[] = []
    const report: Report = (message: string, detail?: unknown) => { logs.push(`${message} ${String(detail)}`) }
    const { host, writer, directory } = await world({ report, spawnProcess: spawnCapturing((input) => launches.push(input)) })
    const id = "sess-legacy-canary"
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
              displayName: "Legacy canary",
              alive: false,
              machine: "local",
              terminal: "fake-pi",
              terminalSessionId: null,
              token: "legacy-token",
              launch: recorded,
              card: { station: null, agent: null }, asks: [],
              run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", stateDir, summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
            }],
          }
        : station),
    }))
    const program: AgentProgram = {
      ...fakeProgram,
      command: (input) => {
        const derived = fakeProgram.command(input)
        return { ...derived, args: [...derived.args, "--provider-secret", secret], env: { PROGRAM_HOME: "/derived/home", LEGACY_SECRET: secret } }
      },
    }
    await host.revive(id, { by: "person", then: "continue", program })
    const child = launches.at(-1)!
    expect(child.args).toContain(secret)
    expect(child.env!.LEGACY_SECRET).toBe(secret)
    expect(child.env!.PROGRAM_HOME).toBe("/old/home")
    expect(recordOf(writer, id)!.launch).toEqual(recorded)
    expect(JSON.stringify(writer.current())).not.toContain(secret)
    expect(readFileSync(join(directory, "state-document.json"), "utf8")).not.toContain(secret)
    for (const path of filesUnder(directory)) {
      expect(readFileSync(path, "utf8")).not.toContain(secret)
    }
    expect(logs.join("\n")).not.toContain(secret)
    await host.rest(id, "person")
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
      card: { station: null, agent: null }, asks: [],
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
              card: { station: null, agent: null }, asks: [],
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
              card: { station: null, agent: null }, asks: [],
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
              card: { station: null, agent: null }, asks: [],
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

  test("a revive that fails after adoption returns the standing roots, not the provisional capture", async () => {
    const { host, writer, owner } = await world()
    const rootA = fixtureDirectory("tend-external-a-")
    const rootB = fixtureDirectory("tend-external-b-")
    let current = rootA
    const program = shiftingExternalFakeProgram("fake-agent-shift", () => current)
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Shift", program, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    const prior = runOf(writer, id).transcriptAccess
    expect(prior?.roots.some((root) => root.kind === "external")).toBe(true)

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

    await expect(host.revive(id, { by: "person", then: "continue", program })).rejects.toThrow(/refused its configuration/)
    const after = runOf(writer, id)
    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(after.summary.epoch).toBe(prior!.epoch + 1)
    expect(after.transcriptAccess).toEqual({ ...prior!, epoch: after.summary.epoch })
    expect(host.transcript(id)).toBeUndefined()
    const rows = await host.readRestingTranscript(after, program.transport)
    expect(JSON.stringify(rows)).toContain("You said: remember me")
    await host.stop()
    expect(owner.activeChildren).toBe(0)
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
              card: { station: null, agent: null }, asks: [],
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
              card: { station: null, agent: null }, asks: [],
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

describe("live transcript custody", () => {
  const program: AgentProgramSpawn = {
    ...fakeAgent(),
    id: "fake-agent-transcript",
    transport: { ...fakeAgentTransport(), liveHistory: "transcript" },
  }
  const INJECTED = JSON.stringify({
    n: 2,
    who: "user",
    parts: [{ kind: "text", text: "INJECTED-ROW" }],
  })

  const SEED = JSON.stringify({
    n: 1,
    who: "user",
    parts: [{ kind: "text", text: "SEEDED-TIMELINE" }],
  })

  const lateLines = (count: number): string[] => Array.from({ length: count }, (_, index) => JSON.stringify({
    n: index + 1,
    who: "user",
    parts: [{ kind: "text", text: `LATE-ROW-${String(index)}` }],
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
              card: { station: null, agent: null }, asks: [],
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

describe("a program switch", () => {
  const namedFakeAgent = (id: string) => ({ ...fakeAgent({ executable: process.execPath }), id })

  test.each(["fake", "pi"] as const)("rewinding %s restores the selected message in the same session without changing workspace files", async kind => {
    const program = kind === "pi" ? fakeProgram : namedFakeAgent("without-native-fork")
    const workspace = fixtureDirectory("tend-edit-workspace-")
    const changedFile = join(workspace, "work.txt")
    writeFileSync(changedFile, "Keep the code changes made after the message.")
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program, cwd: workspace }, "first")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edit this", recall: null }, PERSON), "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.item.parts.some(part => part.kind === "text" && part.text === "edit this"))!
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "future words", recall: null }, PERSON), "future words")
    const before = recordOf(writer, id)!
    const epoch = runOf(writer, id).summary.epoch
    await host.relaunch(id, program, { source: program, rewind: point.cursor! })
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.displayName).toBe("Editor")
    expect(recordOf(writer, id)!.launch).toEqual(before.launch)
    expect(runOf(writer, id).summary.epoch).toBe(epoch + 1)
    expect(host.transcript(id)?.draft).toBe("edit this")
    expect(JSON.stringify(host.transcript(id)?.items)).not.toContain("future words")
    expect(readFileSync(changedFile, "utf8")).toBe("Keep the code changes made after the message.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edited version", recall: null }, PERSON), "edited version")
    expect(JSON.stringify(host.transcript(id)?.items)).not.toContain("future words")
  })


  test.each(["fake", "pi"] as const)("on %s, an edit and a send in the same tick show only the edited history, then the send, then its reply, and the program hears the send after the edit", async kind => {
    const { createChatController } = await import("../../../../packages/renderer/src/chat/chat-session")
    const { createConversationPager } = await import("./conversation-pages")
    const program = kind === "pi" ? fakeProgram : namedFakeAgent("without-native-fork")
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program }, "first")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edit this", recall: "edit this" }, PERSON), "edit this")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "future words", recall: "future words" }, PERSON), "future words")
    const pager = createConversationPager({ incarnation: "edit-and-send" })
    const port = {
      subscribe: (session: string, handlers: { onLine: (line: unknown) => void }) => host.subscribe(session, line => {
        if (line.type === "snapshot") handlers.onLine({ kind: "snapshot", state: pager.snapshot(session, line.state) })
        else if (line.type === "hello") handlers.onLine({ kind: "hello", epoch: line.epoch })
        else if (line.type === "progress") handlers.onLine({ kind: "progress", revision: line.revision, event: pager.progress(line.event) })
        else handlers.onLine({ kind: "end" })
      }),
      transcript: async (session: string, query: never) => {
        const answer = pager.read(session, host.transcript(session)!, query)
        return "kind" in answer ? answer : { ...answer, held: true }
      },
      prompt: async (session: string, input: { message: string; delivery: "queue"; recall: string | null }) => {
        await host.prompt(session, { message: input.message, delivery: input.delivery, recall: input.recall }, PERSON)
      },
      configure: async (session: string, change: { value: string }) => { await host.relaunch(session, program, { source: program, rewind: change.value }) },
      draft: async () => {}, abort: async () => {}, withdraw: async () => ({ withdrawn: [] }), respond: async () => {},
      fork: async () => { throw new Error("A message edit never forks a session.") },
      programs: async () => ({ currentProgram: "", programs: [] }),
    }
    let invocations = 0
    const controller = createChatController(port as never, id, { schedule: run => run(), timers: realClock, mintId: () => `edit-and-send-${++invocations}` })
    try {
      await until(() => controller.getModel().hasSynced ? true : undefined, "the first snapshot")
      const point = controller.getModel().entries.find(entry => entry.kind === "user" && entry.text === "edit this")
      if (point?.kind !== "user" || point.entryId === null) throw new Error("the edit point has no entry id")
      const shapes: string[][] = []
      controller.subscribe(() => {
        const model = controller.getModel()
        if (model.epoch === 2 && model.synced) shapes.push(model.entries.map(entry => entry.kind === "user" ? entry.text : entry.kind))
      })
      const editing = controller.configure({ setting: "fork", value: point.entryId })
      const sending = controller.prompt("edited version", "edited version")
      expect(await editing).toBe(true)
      await sending
      const userTexts = () => controller.getModel().entries.flatMap(entry => entry.kind === "user" && !entry.local ? [entry.text] : [])
      await until(() => controller.getModel().status === "idle" && userTexts().includes("edited version") &&
        controller.getModel().entries.at(-1)?.kind === "assistant" ? true : undefined, "the reply to the edited version")
      expect(shapes.length).toBeGreaterThan(0)
      for (const shape of shapes) {
        expect(shape).not.toContain("future words")
        const sent = shape.indexOf("edited version")
        expect(sent).toBeGreaterThan(-1)
        expect(shape.slice(0, sent).filter(kind => kind === "assistant")).toHaveLength(1)
      }
      expect(userTexts()).toEqual(["first", "edited version"])
      const heard = host.transcript(id)!.items.flatMap(row => row.item.role === "user" ? [textOfItem(row.item)] : [])
      expect(heard.at(-1)).toContain("edited version")
      expect(JSON.stringify(host.transcript(id)!.items)).not.toContain("future words")
      expect(runOf(writer, id).summary.epoch).toBe(2)
    } finally {
      controller.stop()
      pager.close()
    }
  })

  test("an invalid edit point refuses before changing the source or standing a target", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer } = await world({ spawnProcess: spawnCapturing(input => launches.push(input)) })
    const program = namedFakeAgent("without-native-fork")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program }, "before")
    const before = JSON.stringify(recordOf(writer, id))
    const launched = launches.length
    await expect(host.relaunch(id, program, { source: program, rewind: "unknown-message" })).rejects.toThrow("not a message of this conversation to edit")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(launches).toHaveLength(launched)
  })

  test("a resting message edit keeps the session identity, model and effort while preparing its input", async () => {
    const { host, writer } = await world()
    const program = fakeProgram
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting editor", program, model: { provider: "fake", modelId: "fake-pi" }, thinkingLevel: "low" }, "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined)!
    await host.rest(id, "person")
    const configured = runOf(writer, id).configured
    await host.relaunch(id, program, { source: program, rewind: point.cursor! })
    expect(runOf(writer, id).configured).toEqual(configured)
    expect(host.transcript(id)?.draft).toBe("edit this")
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.alive).toBe(true)
  })

  test("an edit cannot silently change programs when an earlier program choice overtakes it", async () => {
    const { host, writer } = await world()
    const first = namedFakeAgent("fake-a")
    const second = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program: first }, "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined)!
    await host.switchProgram(id, second, { source: first })
    const before = JSON.stringify(recordOf(writer, id))
    await expect(host.relaunch(id, first, { source: first, rewind: point.cursor! })).rejects.toThrow("program changed")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(runOf(writer, id).program).toBe("fake-b")
  })

  test("the committed target accepts work while source cleanup runs, and shutdown joins that cleanup", async () => {
    const cleanup = Promise.withResolvers<void>()
    const sourceExited = Promise.withResolvers<void>()
    let spawned = 0
    const launch = spawnCapturing(() => {})
    const { host, writer } = await world({ spawnProcess: input => {
      const child = launch(input)
      if (++spawned !== 1) return child
      const exited = child.exited.then(async code => {
        sourceExited.resolve()
        await cleanup.promise
        return code
      })
      return new Proxy(child, { get(target, key) {
        if (key === "exited") return exited
        const value = Reflect.get(target, key, target)
        return typeof value === "function" ? value.bind(target) : value
      } })
    } })
    let stopped = false
    try {
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Background cleanup", program: namedFakeAgent("fake-a") }, "before")
      let answered = false
      const switching = host.switchProgram(id, namedFakeAgent("fake-b")).then(() => { answered = true })
      await sourceExited.promise
      await until(() => answered ? true : undefined, "switch answer before source cleanup", 500)
      await switching
      expect(runOf(writer, id).program).toBe("fake-b")
      await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "while old cleanup waits", recall: null }, PERSON), "while old cleanup waits")
      const stopping = host.stop().then(() => { stopped = true })
      await new Promise(resolve => setTimeout(resolve, 25))
      expect(stopped).toBe(false)
      cleanup.resolve()
      await stopping
      expect(stopped).toBe(true)
    } finally {
      cleanup.resolve()
      await host.stop()
    }
  })

  const isRecordValue = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const resumedFakeAgent = (id: string): AgentProgram => {
    const base = fakeAgent({ executable: process.execPath })
    return Object.freeze({
      ...base,
      id,
      command: ({ stateDir, files, resume, newId }: Parameters<AgentProgram["command"]>[0]) => {
        const named = isRecordValue(resume) && typeof resume.session === "string" ? resume.session : undefined
        const session = named ?? `${stateDir}/session-${newId()}.jsonl`
        return { executable: process.execPath, args: [files!["fake-agent.mjs"]!, "--session", session, "--incarnation", newId()] }
      },
    })
  }

  const picturedFakeAgent = (id: string): AgentProgram => {
    const base = fakeAgent({ executable: process.execPath })
    const transport = base.transport
    const picturing = (item: ConversationItem): ConversationItem => ({
      ...item,
      parts: [...item.parts, { kind: "image" as const, mimeType: "image/png" }],
    })
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = transport.decode(frame, memo)
      return {
        ...fold,
        events: fold.events.map(event => {
          if (event.kind !== "history" || event.items.length === 0) return event
          return { ...event, items: event.items.map((row, index) => index === 0 ? { ...row, item: picturing(row.item) } : row) }
        }),
      }
    }
    return Object.freeze({
      ...base,
      id,
      transport: {
        ...transport,
        decode,
      },
    })
  }

  const ledgerNotes = (directory: string): string[] => {
    try { return readdirSync(join(directory, "conversations")).filter(name => name.endsWith(".process-group")) }
    catch { return [] }
  }

  const switchTargets = (directory: string, id: string): string[] => {
    try {
      return readdirSync(join(directory, "conversations"))
        .filter(name => name.startsWith(`${id}-`) && !name.endsWith(".process-group"))
    } catch { return [] }
  }

  test("one program and model choice dresses the hidden target before commit, refuses an unknown route whole, and replays after restart", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Combined choice", program: a }, "first attempt")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, b, { targetModel: { value: "unknown" } })).rejects.toThrow('does not offer model "unknown"')
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    await host.switchProgram(id, b, { targetModel: { value: "fake-2" } })
    expect(runOf(writer, id)).toMatchObject({ program: "fake-b", configured: { model: { modelId: "fake-2" } } })
    expect(host.transcript(id)?.program.settings.find(setting => setting.id === "model")).toMatchObject({ value: "fake-2" })
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id)).toMatchObject({ program: "fake-b", configured: { model: { modelId: "fake-2" } } })
    expect(rebooted.host.transcript(id)?.program.settings.find(setting => setting.id === "model")).toMatchObject({ value: "fake-2" })
    await rebooted.host.rest(id, "person")
  }, 20_000)

  test("a resting file-backed source stays resting at the same epoch when the target refuses its model", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting source", program: a }, "first attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, b, { targetModel: { value: "unknown" } })).rejects.toThrow('does not offer model "unknown"')
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    expect(recordOf(writer, id)?.alive).toBe(false)
  })

  test("a resting source whose history needs a revive refuses the combined choice before waking or changing epoch", async () => {
    const { host, writer, directory } = await world()
    const base = namedFakeAgent("fake-inside")
    const source: AgentProgram = { ...base, transport: { ...base.transport, liveHistory: "events", transcript: undefined } }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Inside source", program: source }, "first attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, namedFakeAgent("fake-b"), { targetModel: { value: "unknown" } })).rejects.toThrow(/Revive this conversation before choosing a model/)
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    expect(recordOf(writer, id)?.alive).toBe(false)
  })

  test("a switch retires its source's directory, and every earlier place is kept while the conversation stands (A16)", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Twice", program: a }, "first attempt")
    const first = runOf(writer, id).stateDir!
    await host.switchProgram(id, b)
    const second = runOf(writer, id).stateDir!
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on b" }, PERSON), "on b")
    await host.switchProgram(id, a)
    const third = runOf(writer, id).stateDir!
    expect(runOf(writer, id).retired).toEqual([first, second])
    expect([first, second, third].map(path => existsSync(path))).toEqual([true, true, true])
    await host.rest(id, "person")
  })

  test("an archived delete removes the retired directories with the rest", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Archived", program: namedFakeAgent("fake-a") }, "first attempt")
    const first = runOf(writer, id).stateDir!
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const run = runOf(writer, id)
    await host.rest(id, "person")
    await host.deleteArchived(id, { stateDir: run.stateDir!, retired: run.retired! })
    expect(existsSync(first)).toBe(false)
    expect(existsSync(run.stateDir!)).toBe(false)
  })

  test("a retired place outside Tend's store is never removed; the refusal is the delete's", async () => {
    const { host } = await world()
    const outside = fixtureDirectory("tend-outside-")
    await expect(host.deleteArchived("sess-outside-0000", { stateDir: join(outside, "gone"), retired: [outside] })).rejects.toThrow("outside Tend's conversation store")
    expect(existsSync(outside)).toBe(true)
  })

  test("a boot removes a switch directory its conversation never named, and keeps the ones it does", async () => {
    const { host, writer, directory } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Booted", program: namedFakeAgent("fake-a") }, "first attempt")
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const run = runOf(writer, id)
    await host.rest(id, "person")
    const abandoned = join(directory, "conversations", `${id}-0123456789ab`)
    mkdirSync(abandoned)
    writeFileSync(join(abandoned, "left.txt"), "a crash between the stand and the record")
    const goneOwner = join(directory, "conversations", "sess-gone0000-0000-fedcba987654")
    mkdirSync(goneOwner)
    await host.bootReconcile()
    expect(existsSync(abandoned)).toBe(false)
    expect(existsSync(run.stateDir!)).toBe(true)
    expect(run.retired!.every(path => existsSync(path))).toBe(true)
    expect(existsSync(goneOwner)).toBe(true)
  })

  test("every program directory a switch retires is kept, however many switches there are", async () => {
    const { host, writer } = await world()
    const programs = [namedFakeAgent("fake-a"), namedFakeAgent("fake-b")]
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Many", program: programs[0]! }, "first attempt")
    const dirs = [runOf(writer, id).stateDir!]
    for (let index = 1; index <= 17; index += 1) {
      await host.switchProgram(id, programs[index % 2]!)
      dirs.push(runOf(writer, id).stateDir!)
    }
    const run = runOf(writer, id)
    expect(run.retired).toEqual(dirs.slice(0, -1))
    expect(dirs.every(path => existsSync(path))).toBe(true)
    await host.rest(id, "person")
  }, 60_000)

test("an idle switch retains the whole history and hands it to the next explicit prompt exactly once", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switcher", program: a }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")

    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.handoff?.lifecycle).toBe("pending")
    expect(run.handoff?.from).toBe("fake-a")
    expect((await carriedText(writer, id))).toContain("first attempt")
    expect((await carriedText(writer, id))).toContain("second attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("You said: second attempt")
    expect(existsSync(fakeSessionFileOf(run.stateDir!))).toBe(false)

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "third attempt" }, PERSON), "third attempt")
    const handed = readFileSync(fakeSessionFileOf(run.stateDir!), "utf8").trim().split("\n")[0]!
    expect(handed).toContain("first attempt")
    expect(handed).toContain("second attempt")
    expect(handed).toContain("third attempt")
    expect(handed.match(/You said: first attempt/g)?.length).toBe(1)
    expect(handed.match(/You said: second attempt/g)?.length).toBe(1)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    const firstRow = JSON.stringify({ role: "user", parts: [{ kind: "text", text: "first attempt" }] })
    expect(host.transcript(id)!.items.filter(row => JSON.stringify(row.item) === firstRow)).toHaveLength(1)
    await host.rest(id, "person")
})

describe("starting over", () => {
  const namedFakeAgent = (id: string) => ({ ...fakeAgent({ executable: process.execPath }), id })
  const restartNotes = (host: ConversationHost, id: string) =>
    (host.transcript(id)?.items ?? []).filter(row => row.item.parts.some(part => part.kind === "note" && part.note === "restart"))

  test("keeps the session, shows its history above a Started over note, and the program starts with nothing carried", async () => {
    const { host, writer } = await world()
    const program = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Starter", program }, "first attempt")
    let minted = 0
    const boards = createSessionBoards({ writer, now: () => new Date(1_000_000_000_000), mintId: () => `bc-${String(++minted)}`, capturePages: async () => new Map() })
    await boards.patch({ session: id, board: "plan", create: true, ops: [{ op: "add", shape: { id: "kept", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "Kept" } }] }, { kind: "user" })
    const before = runOf(writer, id)
    expect(Object.keys(before.boards ?? {})).toEqual(["plan"])
    const launch = recordOf(writer, id)!.launch

    await host.restart(id, program, "person")

    const run = runOf(writer, id)
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.launch).toEqual(launch)
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(run.program).toBe("fake-a")
    expect(run.configured?.model).toEqual({ modelId: "fake-1" })
    expect(run.summary.epoch).toBe(before.summary.epoch + 1)
    expect(run.resume).not.toEqual(before.resume)
    expect(run.stateDir).not.toBe(before.stateDir)
    expect(run.retired).toContain(before.stateDir!)
    expect(run.boards).toEqual(before.boards)
    expect(run.handoff?.lifecycle).toBe("sent")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(restartNotes(host, id).map(row => row.item.parts)).toEqual([[{ kind: "note", text: "Started over", note: "restart" }]])

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const handed = handedOf(run.stateDir!)
    expect(handed).toContain("second attempt")
    expect(handed).not.toContain("first attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a later switch hands the next program only what was said since the conversation started over", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Starter", program: a }, "before the restart")
    await host.restart(id, a, "person")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "after the restart" }, PERSON), "You said: after the restart")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on the new program" }, PERSON), "on the new program")
    const handed = handedOf(runOf(writer, id).stateDir!)
    expect(handed).toContain("after the restart")
    expect(handed).not.toContain("before the restart")
    expect(said(host, id)).toContain("You said: before the restart")
    await host.rest(id, "person")
  })

  test("a running turn is stopped and a resting conversation stands again, each started over", async () => {
    const { host, writer } = await world()
    const program = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Busy", program }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep forever" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await host.restart(id, program, "person")
    expect(host.transcript(id)?.status).toBe("idle")
    expect(restartNotes(host, id)).toHaveLength(1)

    await host.rest(id, "person")
    expect(recordOf(writer, id)!.alive).toBe(false)
    await host.restart(id, program, "person")
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(restartNotes(host, id)).toHaveLength(2)
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })
})

test("a switch keeps its new credential provisional through target history and durable publication", async () => {
  const events: string[] = []
  let pending: { readonly token: string; readonly sessionId: string; readonly stationId: string } | undefined
  let targetToken: string | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => { events.push("begin"); targetToken = token; pending = { token, ...identity } },
    beginCommit: (token) => { expect(pending?.token).toBe(token); events.push("commit") },
    settle: (token) => { expect(pending?.token).toBe(token); events.push("settle"); pending = undefined },
  }
  const { host, writer, faults } = await world({ startingAgentLifecycle })
  const from = namedFakeAgent("fake-a")
  const to = namedFakeAgent("fake-b")
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Provisional switch", program: from }, "remember this")
  const refs = [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { station: "prs", desk: "15" } }]
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => session.id === id ? { ...session, refs } : session),
    })),
  }))
  const old = recordOf(writer, id)!
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const backingWrite = writer.write.bind(writer)
  faults.write = async (update, beforePublish) => {
    const projected = update(writer.current())
    const next = projected?.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    if (next?.run?.kind === "conversation" && next.run.program === to.id && next.token !== old.token) {
      entered.resolve()
      await release.promise
    }
    return backingWrite(update, beforePublish)
  }
  try {
    const switching = host.switchProgram(id, to)
    await entered.promise
    expect(events).toEqual(["begin", "commit"])
    expect(pending).toMatchObject({ sessionId: id, stationId: "workers" })
    expect(recordOf(writer, id)).toMatchObject({ token: old.token, alive: true, run: { program: from.id } })
    release.resolve()
    await switching
    expect(events).toEqual(["begin", "commit", "settle"])
    expect(recordOf(writer, id)).toMatchObject({ token: targetToken, alive: true, refs, run: { program: to.id } })
    expect(recordOf(writer, id)!.token).not.toBe(old.token)
  } finally {
    release.resolve()
    delete faults.write
    await host.rest(id, "person")
  }
})

test("a program switch starts the new program on a credential its Tend MCP can use, serves the full catalogue once it lands, and retires the old one", async () => {
  let sessions: ReturnType<typeof createSessionHost> | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => sessions!.conversationStartingAgentLifecycle.begin(token, identity),
    beginCommit: (token) => sessions!.conversationStartingAgentLifecycle.beginCommit(token),
    settle: (token) => sessions!.conversationStartingAgentLifecycle.settle(token),
  }
  const started: { token: string | undefined; isAccepted: boolean }[] = []
  const { host, writer, runtime, directory } = await world({ startingAgentLifecycle, spawnProcess: spawnCapturing((input) => {
    const token = input.env?.TEND_SESSION_TOKEN
    started.push({ token, isAccepted: token !== undefined && (sessions!.resolveAgent(token) ?? sessions!.resolveStartingAgent(token)) !== undefined })
  }) })
  const grantStore = await openSessionGrantStore({ path: join(directory, "switch-grants.json"), id: TEST_IDS })
  sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"), grantStore })
  sessions.wireConversations(host)
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
    drawStation: async () => {},
    actionTools: () => [{ name: "actions.workers.readPeer", description: "Read the granted peer.", grantFor: "user", grantResource: "peer", input: { type: "object", properties: { peer: { type: "string" } }, required: ["peer"] } }],
    releaseMachinePin: async () => {}, restartStation: async () => {},
    reloadStation: async () => ({ fingerprint: "unchanged", revision: 0 }),
  })
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switching program", program: namedFakeAgent("fake-a") }, "remember this")
  await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "user", resources: ["peer-1"], operations: ["actions.workers.readPeer"], epoch: "kept-across-switch" })
  const oldToken = recordOf(writer, id)!.token
  try {
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const newToken = recordOf(writer, id)!.token
    expect(newToken).not.toBe(oldToken)
    expect(started.at(-1)).toEqual({ token: newToken, isAccepted: true })
    expect(sessions.resolveAgent(oldToken)).toBeUndefined()
    const identity = sessions.resolveAgent(newToken)
    expect(identity).toEqual({ sessionId: id, stationId: "workers", callsign: recordOf(writer, id)!.callsign })
    expect(await procedures.tools!({}, { caller: { kind: "agent", token: newToken, ...identity! } })).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({
      name: "actions.workers.readPeer",
      input: expect.objectContaining({ properties: expect.objectContaining({ peer: expect.objectContaining({ enum: ["peer-1"] }) }) }),
    })]) })
  } finally {
    await host.rest(id, "person")
  }
})

test("a failed target publication settles its token after cleanup and preserves the old live conversation", async () => {
  const events: string[] = []
  let pending: { readonly token: string; readonly sessionId: string; readonly stationId: string } | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => { events.push("begin"); pending = { token, ...identity } },
    beginCommit: (token) => { expect(pending?.token).toBe(token); events.push("commit") },
    settle: (token) => { expect(pending?.token).toBe(token); events.push("settle"); pending = undefined },
  }
  const { host, writer, faults } = await world({ startingAgentLifecycle })
  const from = namedFakeAgent("fake-a")
  const to = namedFakeAgent("fake-b")
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Rejected switch", program: from }, "keep me")
  const refs = [{ kind: "pr", id: "22", target: { station: "prs", desk: "22" } }]
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => session.id === id ? { ...session, refs } : session),
    })),
  }))
  const old = recordOf(writer, id)!
  const backingWrite = writer.write.bind(writer)
  faults.write = async (update, beforePublish) => {
    const projected = update(writer.current())
    const next = projected?.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    if (next?.run?.kind === "conversation" && next.run.program === to.id && next.token !== old.token) throw new Error("target publication refused")
    return backingWrite(update, beforePublish)
  }
  try {
    await expect(host.switchProgram(id, to)).rejects.toThrow("target publication refused")
    expect(events).toEqual(["begin", "commit", "settle"])
    expect(pending).toBeUndefined()
    expect(recordOf(writer, id)).toMatchObject({ token: old.token, alive: true, refs, run: { program: from.id } })
    expect(host.transcript(id)).toBeDefined()
    expect(said(host, id)).toContain("You said: keep me")
  } finally {
    delete faults.write
    await host.rest(id, "person")
  }
})

test("a switch refuses a running or waiting conversation without cancelling anything", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy", program: a, prompt: { message: "ask me now", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting")
    await expect(host.switchProgram(id, b)).rejects.toThrow(/settle/)
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)

    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "cancelled" })
    await until(() => runOf(writer, id).summary.status === "idle" ? true : undefined, "the settle")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep forever" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await expect(host.switchProgram(id, b)).rejects.toThrow(/settle/)
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.abort(id, "person")
    await host.rest(id, "person")
  })

  test("a target that never stands leaves the source record, child and history whole", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const broken = { ...fakeAgent({ executable: process.execPath }), id: "fake-broken", command: () => ({ executable: process.execPath, args: ["-e", "process.exit(1)"] }) }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Preserved", program: a }, "first attempt")
    const before = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, launch: recordOf(writer, id)!.launch })
    await expect(host.switchProgram(id, broken)).rejects.toThrow()
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, launch: recordOf(writer, id)!.launch })).toBe(before)
    expect(runOf(writer, id).handoff).toBeUndefined()
    expect(host.transcript(id)).toBeDefined()
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a pending handoff survives a reboot and is delivered once by the next prompt", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Reboot", program: a }, "first attempt")
    await host.switchProgram(id, b)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("pending")
    expect(said(rebooted.host, id)).toContain("You said: first attempt")
    await settledTurn(rebooted.host, rebooted.writer, id, () => rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sent")
    const handed = readFileSync(fakeSessionFileOf(runOf(rebooted.writer, id).stateDir!), "utf8").trim().split("\n")[0]!
    expect(handed.match(/You said: first attempt/g)?.length).toBe(1)
    await rebooted.host.rest(id, "person")
  })

  test("an unconfirmed receipt keeps the lane closed rather than replaying the prefix", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Uncertain", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.writer.writeIfChanged((document) => {
      let touched = false
      const next = { ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => {
        if (session.id !== id || session.run?.kind !== "conversation" || session.run.handoff === undefined) return session
        touched = true
        const handoff = { ...session.run.handoff, lifecycle: "sending" as const }
        return mapConversationRun(session, (run) => ({ ...run, handoff }))
      }) })) }
      return touched ? next : undefined
    })
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sending")
    await expect(rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON)).rejects.toThrow(/not confirmed/)
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sending")
    expect(existsSync(fakeSessionFileOf(runOf(rebooted.writer, id).stateDir!))).toBe(false)
    await rebooted.host.rest(id, "person")
  })

  test("a first message its program refuses before a byte is written leaves the history to carry with the next one", async () => {
    const { host, writer, files } = await world()
    const a = namedFakeAgent("fake-a")
    const base = namedFakeAgent("fake-b")
    const b: AgentProgram = {
      ...base,
      transport: {
        ...base.transport,
        encode: (request, station) => {
          if (request.kind === "prompt" && (request.attachments ?? []).filter(file => file.mimeType.startsWith("image/")).length > 4) {
            throw new Error("A prompt can carry at most four images of at most 8 MiB each.")
          }
          return base.transport.encode(request, station)
        },
      },
    }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Five pictures", program: a }, "first attempt")
    await host.switchProgram(id, b)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    const pictures = await Promise.all(Array.from({ length: 5 }, (_, index) =>
      uploadTestFile(files, { machine: "local", name: `shot-${String(index)}.png`, mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })))
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "look at these", attachments: pictures }, PERSON)).rejects.toThrow(/refused its retained history: .*at most four images/)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "just words" }, PERSON), "just words")
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    await host.rest(id, "person")
  })

  test("a history past the transcript's bounds switches whole: the oldest rows the lane cannot show are in the history file, and the note says so", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Long lane", program: a }, "first attempt")
    await host.rest(id, "person")
    const stateDir = runOf(writer, id).stateDir!
    const earlier = Array.from({ length: TRANSCRIPT_MAX_ROWS - 1 }, (_, index) => ({ item: { role: "user" as const, parts: [{ kind: "text" as const, text: `old row ${String(index).padStart(5, "0")}` }] } }))
    const prefix = await writeHandoffFiles(stateDir, earlier)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? mapConversationRun(session, (run) => ({ ...run, handoff: { lifecycle: "sent" as const, from: "fake-z", nonce: handoffNonce(TEST_IDS()), prefix } }))
          : session),
      })),
    }))
    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    const shown = said(host, id)
    expect(shown).not.toContain("old row 00000")
    expect(shown).toContain("You said: first attempt")
    const note = await until(() => host.transcript(id)?.items.map((row) => row.item).find((item) => item.role === "note" && JSON.stringify(item).includes("beyond what this transcript shows")), "the switch note")
    const history = join(run.stateDir!, HANDOFF_HISTORY_FILE)
    expect(JSON.stringify(note)).toMatch(/The oldest \d+ entries are beyond what this transcript shows/)
    expect(JSON.stringify(note)).toContain(history)
    const text = readFileSync(history, "utf8")
    expect(text).toContain("old row 00000")
    expect(text).toContain(`old row ${String(TRANSCRIPT_MAX_ROWS - 2).padStart(5, "0")}`)
    expect(text).toContain("first attempt")
    await host.rest(id, "person")
  })

  test("switching back carries the whole display forward under the new source program", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switchback", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    await host.switchProgram(id, a)
    const back = runOf(writer, id)
    expect(back.program).toBe("fake-a")
    expect(back.handoff?.from).toBe("fake-b")
    expect((await carriedText(writer, id))).toContain("first attempt")
    expect((await carriedText(writer, id))).toContain("second attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("second attempt")
    await host.rest(id, "person")
  })

  test("a same program switch is a no-op", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Noop", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    await host.switchProgram(id, a)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    await host.rest(id, "person")
  })

  test("the target's live echo of the first message shows the person's words alone, before the turn settles", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Live echo", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.prompt(id, { delivery: "queue", recall: null, message: "carry this, then sleep" }, PERSON)
    const users = (): string[] => (host.transcript(id)?.items ?? [])
      .filter(row => row.item.role === "user")
      .map(row => row.item.parts.map(part => part.kind === "text" ? part.text : "").join(""))
    await until(() => users().some(text => text.includes("carry this, then sleep")) ? true : undefined, "the live echo")
    expect(host.transcript(id)?.status).toBe("running")
    expect(users()).toEqual(["first attempt", "carry this, then sleep"])
    await host.rest(id, "person")
  })

  test("a switched target's handshake resume is durable across a reboot and returns its history on revive", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = resumedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Durable", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    const switched = runOf(writer, id)
    const resume = switched.resume as { session?: unknown }
    expect(typeof resume.session).toBe("string")
    const session = resume.session
    if (typeof session !== "string") throw new Error("unreachable")
    expect(fakeSessionFileOf(switched.stateDir!, switched.resume)).toBe(session)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    await until(() => said(rebooted.host, id).includes("second attempt") ? true : undefined, "the revived target history")
    expect(runOf(rebooted.writer, id).resume).toEqual(switched.resume)
    await rebooted.host.rest(id, "person")
  })

  test("each stood-up incarnation notes its own process group, so the target's note outlives the source's", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Ledger", program: a }, "first attempt")
    await until(() => ledgerNotes(directory).some(name => name.startsWith(`${id}-1-`)) ? true : undefined, "the source's note")
    await host.switchProgram(id, b)
    await until(() => ledgerNotes(directory).filter(name => name.startsWith(id)).length === 1 ? true : undefined, "the source note's background retirement")
    const after = ledgerNotes(directory).filter(name => name.startsWith(id))
    expect(after).toHaveLength(1)
    expect(after[0]!.startsWith(`${id}-2-`)).toBe(true)
    await host.rest(id, "person")
    await until(() => ledgerNotes(directory).some(name => name.startsWith(id)) ? undefined : true, "the target note's retirement")
  })

  test("a target that never stands leaves the source's process-group note for the next boot", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const broken = { ...fakeAgent({ executable: process.execPath }), id: "fake-broken", command: () => ({ executable: process.execPath, args: ["-e", "process.exit(1)"] }) }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Kept", program: a }, "first attempt")
    await expect(host.switchProgram(id, broken)).rejects.toThrow()
    const notes = ledgerNotes(directory).filter(name => name.startsWith(id))
    expect(notes).toHaveLength(1)
    expect(notes[0]!.startsWith(`${id}-1-`)).toBe(true)
    await host.rest(id, "person")
  })

  test("a resting switched program reads its retained prefix exactly once across a reboot", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const textsOf = (rows: readonly ConversationRow[]): string[] =>
      rows.flatMap(row => row.item.parts.flatMap(part => part.kind === "text" ? [part.text] : []))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    await host.switchProgram(id, a)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "third attempt" }, PERSON), "third attempt")
    await host.rest(id, "person")
    const resting = await host.readRestingTranscript(runOf(writer, id), a.transport)
    expect(textsOf(resting).filter(text => text === "first attempt")).toHaveLength(1)
    expect(textsOf(resting).filter(text => text === "second attempt")).toHaveLength(1)
    expect(textsOf(resting).filter(text => text === "third attempt")).toHaveLength(1)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const restored = await rebooted.host.readRestingTranscript(runOf(rebooted.writer, id), a.transport)
    expect(textsOf(restored).filter(text => text === "first attempt")).toHaveLength(1)
    expect(textsOf(restored).filter(text => text === "second attempt")).toHaveLength(1)
    expect(textsOf(restored).filter(text => text === "third attempt")).toHaveLength(1)
  })

  test("a switch with malformed or oversized target program files refuses before any target launch or source change", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Wordy", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    const launchFiles = join(directory, "conversations", `${id}.launch-files`)
    const preparedBefore = readdirSync(launchFiles).sort()
    const malformedName = { ...namedFakeAgent("fake-b"), files: { "bad name!.mjs": "program" } }
    await expect(host.switchProgram(id, malformedName)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    const tooMany = { ...namedFakeAgent("fake-c"), files: Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`file-${String(index)}.mjs`, "program"])) }
    await expect(host.switchProgram(id, tooMany)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    const tooBig = { ...namedFakeAgent("fake-d"), files: { "big.mjs": "x".repeat(256 * 1024 + 1) } }
    await expect(host.switchProgram(id, tooBig)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(readdirSync(launchFiles).sort()).toEqual(preparedBefore)
    expect(switchTargets(directory, id)).toEqual([])
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  const receivingFakeAgent = (id: string) => {
    const base = fakeAgent({ executable: process.execPath })
    const received: Extract<Parameters<ChildTransport["encode"]>[0], { kind: "prompt" }>[] = []
    const transport = base.transport as ChildTransport
    const encode: ChildTransport["encode"] = (request, station) => {
      if (request.kind === "prompt") received.push(request)
      return transport.encode(request, station)
    }
    return { program: Object.freeze({ ...base, id, transport: { ...transport, encode } }), received }
  }

  test("a switch hands the images the person attached to the next program: the newest as images within one message's room, every one named by the file Tend keeps", async () => {
    const { host, writer, files } = await world()
    const a = picturedFakeAgent("fake-a")
    const { program: b, received } = receivingFakeAgent("fake-b")
    const upload = (name: string) => uploadTestFile(files, { machine: "local", name, mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pictured", program: a })
    const earlier = [await upload("one.png"), await upload("two.png"), await upload("three.png")]
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "look at these", attachments: earlier }, PERSON), "You said: look at these")
    const later = [await upload("four.png"), await upload("five.png")]
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "and these", attachments: later }, PERSON), "You said: and these")
    const paths = await Promise.all([...earlier, ...later].map(file => files.resolve(file)))
    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message. " +
        "The 5 images you attached go with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.",
    ])
    const own = await upload("mine.png")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "what changed?", attachments: [own] }, PERSON), "what changed?")
    const [first] = received.filter(request => request.message.includes("what changed?"))
    expect(first!.attachments!.map(attachment => attachment.name)).toEqual(["three.png", "four.png", "five.png", "mine.png"])
    for (const attachment of first!.attachments!) expect(attachment.base64).toBe("UE5HIQ==")
    expect(first!.attachments!.slice(0, 3).map(attachment => attachment.path)).toEqual(paths.slice(2))
    expect(first!.message).toContain(`- one.png (image/png, 4 bytes): ${paths[0]!}\n`)
    expect(first!.message).toContain(`- two.png (image/png, 4 bytes): ${paths[1]!}\n`)
    expect(first!.message).toContain(`- five.png (image/png, 4 bytes): ${paths[4]!} (attached to this message)`)
    expect(first!.message).not.toContain("mine.png")
    expect(first!.message).toContain("Attached to this message ahead of the person's own attachments: 3 of these images")
    expect(first!.message).toContain("[image image/png]")
    await host.rest(id, "person")
  })

  test("a plain switch's note says what moved and nothing else", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: namedFakeAgent("fake-a") }, "first attempt")
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message.",
    ])
    await host.rest(id, "person")
  })

  test("a switch carries a history past 4000 rows and 8 MiB whole: the document stays small, the next prompt is handed all of it, and a reboot reads every row once", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long", program: a })
    await host.rest(id, "person")
    seedFakeHistory(runOf(writer, id).stateDir!, 5_000, 1_800)
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.handoff?.prefix.rows).toBe(5_001)
    expect(run.handoff!.prefix.bytes).toBeGreaterThan(8 * 1024 * 1024)
    expect(statSync(join(directory, "state-document.json")).size).toBeLessThan(256 * 1024)
    const historyFile = join(run.stateDir!, "tend-history.md")
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toBe(`Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message. The earlier history is long: the most recent part rides inline and all of it is in ${historyFile}, which fake-b can read.`)

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "after the long switch" }, PERSON), "after the long switch")
    const handed = handedOf(run.stateDir!)
    expect(handed).toContain(historyFile)
    expect(handed).toContain("answered 04999")
    expect(handed).not.toContain("asked 00000")
    const whole = readFileSync(historyFile, "utf8")
    expect(whole).toContain("asked 00000")
    expect(whole).toContain("answered 04999")

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const restored = await rebooted.host.readRestingTranscript(runOf(rebooted.writer, id), b.transport)
    const texts = restored.flatMap(row => row.item.parts.flatMap(part => part.kind === "text" ? [part.text] : []))
    expect(texts.filter(text => text.startsWith("asked 00000 "))).toHaveLength(1)
    expect(texts.filter(text => text.startsWith("answered 04999 "))).toHaveLength(1)
    expect(texts.filter(text => text === "after the long switch")).toHaveLength(1)
  })

  test("a switched conversation whose resting transcript outgrew one read keeps its carried rows first and puts the unread note after them", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Carried", program: a })
    await host.rest(id, "person")
    seedFakeHistory(runOf(writer, id).stateDir!, 4, 4)
    await host.switchProgram(id, b, { source: a })
    await host.rest(id, "person")
    const run = runOf(writer, id)
    const carried = run.handoff!.prefix.rows
    seedFakeHistory(run.stateDir!, 70, 1_000_000)

    const rows = await host.readRestingTranscript(run, b.transport)
    const texts = (index: number) => rows[index]!.item.parts.flatMap(part => part.kind === "text" ? [part.text] : [])
    expect(rows[carried]!.item.role).toBe("note")
    expect(JSON.stringify(rows[carried]!.item)).toContain("is longer than one read admits")
    expect(rows.slice(0, carried).some(row => row.item.role === "note" && JSON.stringify(row.item).includes("is longer than one read admits"))).toBe(false)
    expect(texts(carried + 1)[0]).toContain("answered")
  }, 60_000)

  test("a source transcript past the 50,000-row read bound switches with its most recent rows and a note naming what was not read and the file that holds it", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Past the bound", program: a })
    await host.rest(id, "person")
    const sourceDir = runOf(writer, id).stateDir!
    seedFakeHistory(sourceDir, TRANSCRIPT_MAX_ROWS + 10, 4)
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    const historyFile = join(run.stateDir!, "tend-history.md")
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toContain("Switched from fake-a to fake-b.")
    expect(note).toContain(`The source's history is longer than one read admits (50,000 entries or 64 MiB): its oldest 10 entries could not be read and are not carried; all of it is still in ${resolve(fakeSessionFileOf(sourceDir))}.`)
    expect(note).toContain(`The oldest 1 entry is beyond what this transcript shows`)
    const whole = readFileSync(historyFile, "utf8")
    expect(whole).not.toContain("asked 00000 ")
    expect(whole).toContain("asked 00010 ")
    expect(whole).toContain(`answered ${String(TRANSCRIPT_MAX_ROWS + 9).padStart(5, "0")} `)
    await host.rest(id, "person")
  })

  test("a resting conversation switches: its history is carried, the target stands, and the record is alive on the new program", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting switch", program: a }, "first attempt")
    await host.rest(id, "person")
    expect(recordOf(writer, id)!.alive).toBe(false)
    const epoch = runOf(writer, id).summary.epoch
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(run.program).toBe("fake-b")
    expect(run.summary.epoch).toBe(epoch + 1)
    expect(run.rest.kind).toBe("none")
    expect(await carriedText(writer, id)).toContain("first attempt")
    expect(host.transcript(id)?.status).toBe("idle")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    expect(handedOf(run.stateDir!)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a graceful stop stamps a switched conversation; the next boot leaves it released, and waking it lands on the target with its handoff still pending (C6)", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Graceful", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.stop()
    expect(runOf(writer, id).rest.kind).toBe("released")
    expect(recordOf(writer, id)!.alive).toBe(false)
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(),
      machineId: "local",
      revive: (session) => rebooted.host.revive(session, { by: "person", then: "continue", program: b }),
      stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [], failed: [] })
    expect(runOf(rebooted.writer, id).rest.kind).toBe("released")
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    const revived = runOf(rebooted.writer, id)
    expect(revived.program).toBe("fake-b")
    expect(revived.handoff?.lifecycle).toBe("pending")
    expect(revived.rest.kind).toBe("none")
    await settledTurn(rebooted.host, rebooted.writer, id, () => rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "after the boot" }, PERSON), "after the boot")
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sent")
    expect(handedOf(revived.stateDir!).match(/You said: first attempt/g)?.length).toBe(1)
    await rebooted.host.rest(id, "person")
  })

  test("a target whose command or root capture throws is abandoned without touching the source", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Cleanup", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    const throwing = { ...fakeAgent({ executable: process.execPath }), id: "fake-throw", command: () => { throw new Error("command refused") } }
    await expect(host.switchProgram(id, throwing)).rejects.toThrow(/command refused/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(host.transcript(id)).toBeDefined()
    expect(switchTargets(directory, id)).toEqual([])
    const badRoots = { ...fakeAgent({ executable: process.execPath }), id: "fake-roots", transcriptRoots: () => { throw new Error("root capture refused") } }
    await expect(host.switchProgram(id, badRoots)).rejects.toThrow(/root capture refused/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual([])
    await host.rest(id, "person")
  })

  test("an opaque program id with a path separator cannot name the target directory or escape the store", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const target = namedFakeAgent("custom/provider")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Opaque", program: a }, "first attempt")
    const sourceDir = runOf(writer, id).stateDir!
    const conversations = join(directory, "conversations")

    await host.switchProgram(id, target)

    const run = runOf(writer, id)
    expect(run.program).toBe("custom/provider")
    expect(run.stateDir).toBeDefined()
    expect(dirname(run.stateDir!)).toBe(conversations)
    expect(run.stateDir).not.toBe(sourceDir)
    expect(existsSync(join(conversations, "custom"))).toBe(false)
    expect(existsSync(sourceDir)).toBe(true)
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("an uncertain commit fences the session, closes both children and preserves both directories", async () => {
    const { host, writer, directory, faults } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Uncertain", program: a }, "first attempt")
    const original = writer.write.bind(writer)
    faults.write = async (build) => {
      const candidate = build(writer.current())
      const isSwitchingToTarget = candidate.stations.some(station => station.sessions.some(session => session.id === id && session.run?.kind === "conversation" && session.run.program === "fake-b"))
      if (isSwitchingToTarget) throw new OwnerFileCommitUncertainError("/state/conversations", new Error("fsync refused"))
      return original(build)
    }
    await expect(host.switchProgram(id, b)).rejects.toThrow(/not be confirmed/)
    delete faults.write
    expect(host.transcript(id)).toBeUndefined()
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after" }, PERSON)).rejects.toThrow(/resting/)
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(existsSync(runOf(writer, id).stateDir!)).toBe(true)
    expect(switchTargets(directory, id).length).toBeGreaterThan(0)
  })

  test("a switch refuses when the record moved to another station while the target stood", async () => {
    const { host, writer, faults } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moved", program: a }, "first attempt")
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, { id: "planner", title: "Planner", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }],
    }))
    const original = writer.write.bind(writer)
    let hasMoved = false
    faults.write = async (build) => {
      if (!hasMoved) {
        hasMoved = true
        const record = recordOf(writer, id)!
        await original(document => ({
          ...document,
          stations: document.stations.map(station => {
            if (station.id === "workers") return { ...station, sessions: station.sessions.filter(session => session.id !== id) }
            if (station.id === "planner") return { ...station, sessions: [...station.sessions, record] }
            return station
          }),
        }))
      }
      return original(build)
    }
    await expect(host.switchProgram(id, b)).rejects.toThrow(/another station|changed mid-switch/)
    delete faults.write
    const owner = writer.current().stations.find(station => station.sessions.some(session => session.id === id))
    expect(owner?.id).toBe("planner")
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(host.transcript(id)).toBeDefined()
    await host.rest(id, "person")
  })

  test("a fork transfers the complete pre-selection history, drafts the selected line and waits for a prompt", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Brancher", program: fakeProgram }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt"))!
    const before = JSON.stringify(runOf(writer, id))
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const created = runOf(writer, forked.id!)
    expect(created.draft).toBe("second attempt")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect((await carriedText(writer, forked.id!))).toContain("first attempt")
    expect((await carriedText(writer, forked.id!))).not.toContain("second attempt")
    expect(said(host, forked.id!)).not.toContain("second attempt")
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a fork keeps the images the person attached for the branch, and hands them to its first message", async () => {
    const { host, writer, files } = await world()
    const a = picturedFakeAgent("fake-a")
    const { program: branchProgram, received } = receivingFakeAgent("fake-a")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pictured branch", program: a })
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "look", attachments: [picture] }, PERSON), "You said: look")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const path = await files.resolve(picture)
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: branchProgram })
    expect(notesOf(host.transcript(forked.id!)?.items)).toEqual([
      "fake-a gets this branch's earlier history with your next message. The 1 image you attached goes with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.",
    ])
    await host.rest(id, "person")
    expect((await files.claimedBy(forked.id!)).map(entry => entry.path)).toEqual([path])
    await settledTurn(host, writer, forked.id!, () => host.prompt(forked.id!, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    const [first] = received.filter(request => request.message.includes("second attempt"))
    expect(first!.attachments!.map(attachment => [attachment.name, attachment.path, attachment.base64])).toEqual([["shot.png", path, "UE5HIQ=="]])
    await host.rest(forked.id!, "person")
  })

  test("a fork of a history with images and past 8 MiB opens the new lane with the stand-ins and the note", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long branch", program: a })
    await host.rest(id, "person")
    const sourceDir = runOf(writer, id).stateDir!
    seedFakeHistory(sourceDir, 5_000, 1_800, 1_000)
    const forked = await host.fork(id, "4999", { program: a })
    expect(forked.text.startsWith("asked 04998 ")).toBe(true)
    const branch = runOf(writer, forked.id!)
    expect(branch.handoff?.prefix.rows).toBe(4_999)
    expect(branch.handoff!.prefix.bytes).toBeGreaterThan(8 * 1024 * 1024)
    const historyFile = join(branch.stateDir!, "tend-history.md")
    expect(notesOf(host.transcript(forked.id!)?.items)).toEqual([
      `fake-a gets this branch's earlier history with your next message. 3 earlier images you attached are no longer kept by Tend and are carried by type only. The earlier history is long: the most recent part rides inline and all of it is in ${historyFile}, which fake-a can read.`,
    ])
    const whole = readFileSync(historyFile, "utf8")
    expect(whole.match(/\[image image\/png\]/g)?.length).toBe(3)
    expect(whole).toContain("answered 04997 ")
    expect(whole).not.toContain("asked 04998 ")
    await settledTurn(host, writer, forked.id!, () => host.prompt(forked.id!, { delivery: "queue", recall: null, message: "branch here" }, PERSON), "branch here")
    expect(handedOf(branch.stateDir!)).toContain(historyFile)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a resting source forks from its resting read and stays resting", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting branch", program: a }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const rows = await host.readRestingTranscript(runOf(writer, id), a.transport)
    const point = rows.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: a })
    expect(forked.text).toBe("second attempt")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(host.transcript(id)).toBeUndefined()
    const carried = await carriedText(writer, forked.id!)
    expect(carried).toContain("You said: first attempt")
    expect(carried).not.toContain("second attempt")
    expect(runOf(writer, forked.id!).draft).toBe("second attempt")
    expect(host.transcript(forked.id!)?.status).toBe("idle")
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("mail that arrives while a compaction runs waits for it, then is spoken", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail gate", program: slowCompactProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the initial settle")
    const compact = host.configure(id, { setting: "compact", value: null })
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "the busy word")
    const { spoken } = await host.deliverMail(id, "queued mail", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "queued mail" }])
    expect(said(host, id)).not.toContain("You said: queued mail")
    await compact
    await spoken
    await until(() => said(host, id).includes("You said: queued mail") ? true : undefined, "the held mail's turn")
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
      mailRelations: () => [],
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

describe("a usage limit", () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000
  const STARTED = Date.parse("2026-10-01T13:10:00.000Z")
  const RESETS = new Date(STARTED + WEEK).toISOString()
  const SPENT: UsageLimit = { window: "seven_day", resetsAt: RESETS, exhausted: true, detail: "rejected" }
  const WARNED: UsageLimit = { window: "seven_day", resetsAt: RESETS, utilization: 0.92, exhausted: false, detail: "allowed_warning" }
  const CUE = "spend it all"
  const TAKEOVER_END = "Acknowledge in one line, then continue."
  const RETURN_END = "ended with it."

  const plainAgent = (id: string, args: string[] = []): AgentProgram => ({ ...fakeAgent({ executable: process.execPath, args }), id })

  const limitedAgent = (id: string, limit: UsageLimit, isTurnRefused = limit.exhausted, contextPercent = 40, cues: readonly string[] = [CUE]): AgentProgram => {
    const base = plainAgent(id)
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = base.transport.decode(frame, memo)
      const isCued = fold.events.some(event => event.kind === "item" && event.item.role === "user" &&
        event.item.parts.some(part => part.kind === "text" && cues.some(cue => part.text.endsWith(cue))))
      const fill: ConversationEvent = { kind: "chips", chips: [{ id: "context", label: "context", value: `${String(contextPercent)}%` }] }
      const heard: ConversationEvent = { kind: "limit", limit, ...(isTurnRefused ? { isTurnRefused } : {}) }
      return isCued ? { ...fold, events: [...fold.events, fill, heard] } : fold
    }
    return Object.freeze({ ...base, transport: { ...base.transport, decode } })
  }

  const idleOnlyAgent = (id: string): AgentProgram => {
    const base = plainAgent(id)
    const decode: ChildTransport["decode"] = (frame, memo, state) => {
      const fold = base.transport.decode(frame, memo, state)
      return { ...fold, events: fold.events.filter(event => event.kind !== "settled") }
    }
    return Object.freeze({ ...base, transport: { ...base.transport, decode } })
  }

  const policyOf = (programs: readonly AgentProgram[], strategies: readonly HandoffStrategy[] = []) => {
    const marks: ExhaustionEntry[] = []
    const notices: SignedOutNotice[] = []
    const policy: ConversationPolicy = {
      accounts: {
        markExhausted: async (program, account, exhaustion) => { marks.push({ program, account: account ?? "own", ...exhaustion }) },
        clearExhausted: async (program, account) => {
          const cleared = marks.findIndex(mark => mark.program === program && mark.account === (account ?? "own"))
          if (cleared !== -1) marks.splice(cleared, 1)
        },
        exhaustedAt: () => marks,
        overlayOf: (_program, account) => ({ TEND_TEST_ACCOUNT: account ?? "own" }),
      },
      programOf: (_stationId, programId) => programs.find(program => program.id === programId), modelGate: () => undefined,
      strategies: () => strategies,
      signedOut: async (notice) => { notices.push(notice) },
    }
    return { policy, marks, notices }
  }

  const turnedBy = (clock: ManualTimers, startsAt: number) =>
    ({ hostTimers: clock.timers, hostClock: { now: () => startsAt + clock.now() }, cleanupClock: clock })

  const STAYING: FallbackRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }

  const governedBy = async (writer: StateWriter, fallback: AgentChoice[], handoff?: string): Promise<void> => {
    await writer.write(document => ({ ...document, agents: { fallback: { rungs: fallback, rules: STAYING }, ...(handoff === undefined ? {} : { handoff }) } }))
  }

  const settledAfterMove = async (host: ConversationHost, writer: StateWriter, id: string, message: string): Promise<void> => {
    const deadline = Date.now() + 8_000
    for (;;) {
      const refusal = await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message }, PERSON), `You said: ${message}`).then(() => undefined, (error: Error) => error)
      if (refusal === undefined) return
      if (!refusal.message.includes("moving to another agent") || Date.now() > deadline) throw refusal
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }

  const sessionLinesOf = (writer: StateWriter, id: string, program: string, count: number) =>
    until(() => {
      const run = runOf(writer, id)
      if (run.program !== program || run.stateDir === undefined) return undefined
      const file = fakeSessionFileOf(run.stateDir, run.resume)
      if (!existsSync(file)) return undefined
      const text = readFileSync(file, "utf8")
      const entries = text.slice(0, text.lastIndexOf("\n") + 1).trim().split("\n").filter(line => line !== "").map(line => JSON.parse(line) as { who: string; parts: { text?: string }[] })
      const lines = entries.map(entry => ({ who: entry.who, text: entry.parts.map(part => part.text ?? "").join("") }))
      return lines.length >= count ? lines : undefined
    }, `${String(count)} lines on ${program}`)

  test("a rung whose model is over the station's price cap is skipped for the next one within it", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b"), plainAgent("fake-c")])
    const rows = [{ value: "fake-1", name: "Pricey", cost: { input: 10, output: 50 } }, { value: "fake-2", name: "Cheap", cost: { input: 0.1, output: 0.3 } }]
    const capped: ConversationPolicy = { ...policy, modelGate: () => ({ title: "Safety", maxInputPerMillion: 0.5, defaults: [], catalogOf: () => ({ rows }) }) }
    const { host, writer } = await world({ policy: capped, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b", model: { modelId: "fake-1" } }, { program: "fake-c", model: { modelId: "fake-2" } }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Limited", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    let refusal = ""
    await until(() => {
      host.steer(id, "held during the move").catch((error: Error) => { if (error.message.includes("moving to another agent")) refusal = error.message })
      return refusal === "" ? undefined : refusal
    }, "a steer refused during the move")
    await sessionLinesOf(writer, id, "fake-c", 5)
    expect(runOf(writer, id)).toMatchObject({ program: "fake-c", configured: { model: { modelId: "fake-2" } } })
  })

  test("a spent limit marks the ledger, moves to the next rung, and hands over with compactOnTarget: history and acknowledgement, compaction, then the failed prompt again", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b")
    const { policy, marks } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Limited", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    let refusal = ""
    await until(() => {
      host.steer(id, "held during the move").catch((error: Error) => { if (error.message.includes("moving to another agent")) refusal = error.message })
      return refusal === "" ? undefined : refusal
    }, "a steer refused during the move")
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note", "user", "agent"])
    expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
    expect(lines[0]!.text).toContain("first attempt")
    expect(lines[0]!.text).toContain(`taking over this conversation from ${source.label ?? source.id}, which hit its seven-day usage limit until ${RESETS.slice(0, 10)} ${RESETS.slice(11, 16)} UTC. That limit is not yours`)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    expect(lines[2]!.text).toBe("compacted")
    expect(lines[3]!.text).toBe(CUE)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("seven_day limit is reached until") && note.endsWith("switched to fake-b."))).toBe(true)
    await settledAfterMove(host, writer, id, "after the move")
    await host.rest(id, "person")
  }, 20_000)

  test("a spent limit on a provider-routed model marks that provider's account, not the whole program", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b")
    const { policy, marks } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Provider limited", program: source }, "first attempt")
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? mapConversationRun(session, (run) => ({ ...run, configured: { model: { provider: "fireworks", modelId: "deepseek-v4-1-flash" } } }))
          : session),
      })),
    }))
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => marks.length > 0 ? true : undefined, "the spent mark")
    expect(marks).toEqual([{ program: "fake-a", account: "fireworks", window: "seven_day", until: RESETS }])
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the move")
    await host.rest(id, "person")
  }, 20_000)

  test("a fallback move that reports idle without settled does not leave later prompts fenced", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = idleOnlyAgent("fake-b")
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Idle-only handoff", program: source }, "first attempt")

    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => {
      const run = runOf(writer, id)
      return run.handoff?.lifecycle === "sent" && run.summary.status === "idle" ? true : undefined
    }, "the idle handoff without a settled event")

    await host.prompt(id, { delivery: "queue", recall: null, message: "after idle handoff" }, PERSON)
    await until(() => said(host, id).includes("You said: after idle handoff") ? true : undefined, "the prompt after the idle handoff")
    await host.rest(id, "person")
  }, 20_000)

  test("a target that refuses to compact still takes the failed prompt, and the lane says compaction was skipped", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b", ["--refuse-compact"])
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Small", program: source }, "first attempt")
    const noted = new Set<string>()
    host.subscribe(id, (line) => { if (line.type === "snapshot") notesOf(line.state.items).forEach(note => noted.add(note)) })
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "user", "agent"])
    expect(lines[2]!.text).toBe(CUE)
    expect([...noted].some(note => note.includes("compaction was skipped: Nothing to compact (session too small)"))).toBe(true)
    expect([...noted].some(note => note.includes("did not finish"))).toBe(false)
    await host.rest(id, "person")
  }, 20_000)

  test("a conversation under the compaction floor hands over and takes the failed prompt again without compacting, and the lane says why", async () => {
    const source = limitedAgent("fake-a", SPENT, true, 5)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Barely started", program: source }, "first attempt")
    const noted = new Set<string>()
    host.subscribe(id, (line) => { if (line.type === "snapshot") notesOf(line.state.items).forEach(note => noted.add(note)) })
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "user", "agent"])
    expect(lines[2]!.text).toBe(CUE)
    expect([...noted].some(note => note.includes("fills 5% of its window, under the 20% floor, so compaction was skipped"))).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a target that acknowledges compaction as it starts takes the failed prompt only once the compaction has settled", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b", ["--compact-later"])
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Slow compaction", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note", "user", "agent"])
    expect(lines[3]!.text).toBe(CUE)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("did not finish"))).toBe(false)
    await host.rest(id, "person")
  }, 20_000)

  test("mail a running pi answered as queued is not the turn its limit refused: the failed prompt is the one that started it", async () => {
    const pi = piProgram("fake-pi-limited")
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = pi.transport.decode(frame, memo)
      const isAsking = fold.events.some(event => event.kind === "request")
      const refusal: ConversationEvent[] = [{ kind: "chips", chips: [{ id: "context", label: "context", value: "40%" }] }, { kind: "limit", limit: SPENT, isTurnRefused: true }]
      return isAsking ? { ...fold, events: [...fold.events, ...refusal] } : fold
    }
    const source: AgentProgram = { ...plainAgent(pi.id), command: pi.command, transport: { ...pi.transport, decode } }
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Queued mail", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "the held turn")
    await host.deliverMail(id, "mail that waits", "queue", "now")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const replayed = await until(() => host.transcript(id)?.pendingRequests.find(ask => ask.requestId !== request.requestId), "the failed prompt asking again on fake-b")
    await host.respond(id, replayed.requestId, { kind: "choice", value: "permit" })
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.filter(line => line.who === "user").map(line => line.text)[1]).toBe("ask me first")
    await host.rest(id, "person")
  }, 20_000)

  test("a snapshot that crosses the limit after a turn completed moves the conversation without running that turn again", async () => {
    const source = limitedAgent("fake-a", SPENT, false)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Crossed", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 3)
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" && host.transcript(id)?.status === "idle" ? true : undefined, "the settled move")
    expect(marks).toHaveLength(1)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note"])
    expect(lines[0]!.text).toContain(CUE)
    await settledAfterMove(host, writer, id, "after the move")
    const after = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(after.filter(line => line.who === "user" && line.text === CUE)).toEqual([])
    await host.rest(id, "person")
  }, 20_000)

  test("mail held mid-turn never takes the place of the prompt the limit refused", async () => {
    const limited = limitedAgent("fake-a", SPENT)
    const source: AgentProgram = Object.freeze({ ...limited, transport: { ...limited.transport, deliveries: [] } })
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Mail", program: source }, "first attempt")
    const refused = `sleep, ${CUE}`
    await host.prompt(id, { delivery: "queue", recall: null, message: refused }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn the limit refuses")
    await host.deliverMail(id, "a word from a peer", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "a word from a peer" }])
    await host.abort(id, "person")
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines[3]!.who).toBe("user")
    expect(lines[3]!.text).toBe(refused)
    await host.rest(id, "person")
  }, 20_000)

  test("a spent named account falls back to the same program's own account by relaunching onto it", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a", account: "work" }, { program: "fake-a" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Own account", program: source }, "first attempt")
    await host.relaunch(id, source, { account: "work" })
    const onWork = runOf(writer, id).stateDir
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runOf(writer, id).stateDir !== onWork ? true : undefined, "the move onto the own account")
    expect(marks[0]).toMatchObject({ program: "fake-a", account: "work" })
    expect(runOf(writer, id).configured?.account).toBeUndefined()
    const lines = await sessionLinesOf(writer, id, "fake-a", 4)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a spent limit that names no reset holds its program and account for the window's length", async () => {
    const source = limitedAgent("fake-a", { window: "seven_day", exhausted: true, detail: "rejected" })
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "No reset", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    await host.rest(id, "person")
  }, 20_000)

  test("a handoff strategy no running station supplies falls back to compactOnTarget and names the missing id on the lane", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "gone-strategy")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Missing strategy", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes('"gone-strategy"') && note.includes("compactOnTarget"))).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a warning runs its strategy once per window, and again once the limit has cleared", async () => {
    const runs: string[] = []
    const counted: HandoffStrategy = {
      id: "counted",
      handOff: async (input) => { runs.push(input.limit.window); return "stayed" },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [counted])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "counted")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Warned twice", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runs.length > 0 ? true : undefined, "the first warning's strategy")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON), `You said: ${CUE}`)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "the limit clears" }, PERSON), "You said: the limit clears")
    expect(runs).toEqual(["seven_day"])
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runs.length > 1 ? true : undefined, "the warning after the limit cleared")
    expect(runs).toEqual(["seven_day", "seven_day"])
    await host.rest(id, "person")
  }, 20_000)

  test("a strategy that moves on a warning moves a conversation once, never back on the warning of the program it moved to", async () => {
    const runs: string[] = []
    const movesOnWarning: HandoffStrategy = {
      id: "moves-on-warning",
      handOff: async (input, operations) => {
        runs.push(`${input.source.program}->${input.target.program}`)
        await operations.handOverToTarget({ message: "Carry on." })
        return "moved"
      },
    }
    const { policy } = policyOf([limitedAgent("fake-a", WARNED), limitedAgent("fake-b", WARNED)], [movesOnWarning])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }], "moves-on-warning")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Ping-pong", program: limitedAgent("fake-a", WARNED) }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 2)
    await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
    await settledAfterMove(host, writer, id, CUE)
    await settledAfterMove(host, writer, id, "after the warning")
    expect(runs).toEqual(["fake-a->fake-b"])
    expect(runOf(writer, id).program).toBe("fake-b")
    await host.rest(id, "person")
  }, 20_000)

  test("a warning under compactOnTarget stays on the source and marks nothing", async () => {
    const outcomes: string[] = []
    const observed: HandoffStrategy = {
      id: "observed",
      handOff: async (input, operations) => {
        const outcome = await compactOnTarget.handOff(input, operations)
        outcomes.push(outcome)
        return outcome
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")], [observed])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "observed")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Warned", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => outcomes.length > 0 ? true : undefined, "the strategy's outcome")
    expect(outcomes).toEqual(["stayed"])
    expect(marks).toEqual([])
    expect(runOf(writer, id).program).toBe("fake-a")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "still here" }, PERSON), "You said: still here")
    await host.rest(id, "person")
  })

  test("a strategy of the station's own asks the source to write what matters while it can, and hands the target that file", async () => {
    const heard: { source: unknown; target: unknown; read: string; path: string }[] = []
    const writeAFile: HandoffStrategy = {
      id: "write-a-file",
      handOff: async (input, operations) => {
        const summary = await operations.promptSource({ message: "What matters?" })
        const path = await operations.writeFile("important.md", summary)
        const read = await operations.readFile("important.md")
        await operations.handOverToTarget({ message: `Continue from ${path}` })
        heard.push({ source: input.source, target: input.target, read, path })
        return "moved"
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [writeAFile])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b", effort: "high" }], "write-a-file")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Summarised", program: source }, "first attempt")
    const sourceDir = runOf(writer, id).stateDir!
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 2)
    await until(() => heard.length > 0 ? true : undefined, "the strategy's finish")
    const [finished] = heard
    expect(finished!.source).toEqual({ program: "fake-a", isExhausted: false })
    expect(finished!.target).toEqual({ program: "fake-b", effort: "high" })
    expect(finished!.read).toBe("You said: What matters?")
    expect(finished!.path).toBe(join(sourceDir, "important.md"))
    expect(readFileSync(fakeSessionFileOf(sourceDir), "utf8")).toContain("What matters?")
    expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
    expect(lines[0]!.text.endsWith(`Continue from ${finished!.path}`)).toBe(true)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("seven_day limit is nearly reached (92% used)") && note.endsWith("switched to fake-b."))).toBe(true)
    expect(runOf(writer, id).configured?.thinkingLevel).toBeUndefined()
    await host.rest(id, "person")
  }, 20_000)

  test("a spent source refuses a strategy's prompt, and the conversation stays where the strategy leaves it", async () => {
    const refusals: string[] = []
    const probe: HandoffStrategy = {
      id: "probe-source",
      handOff: async (_input, operations) => {
        refusals.push(await operations.promptSource({ message: "one more" }).then(() => "answered", (error: Error) => error.message))
        return "stayed"
      },
    }
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")], [probe])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "probe-source")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => refusals.length > 0 ? true : undefined, "the strategy's probe")
    expect(refusals[0]).toContain("cannot take a prompt")
    expect(refusals[0]).toContain("seven_day limit is reached")
    expect(marks).toHaveLength(1)
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.rest(id, "person")
  })

  test("mail sent while a usage limit's strategy runs waits for the move to finish, then is spoken", async () => {
    const released = Promise.withResolvers<void>()
    let isRunning = false
    const slow: HandoffStrategy = {
      id: "slow",
      handOff: async () => { isRunning = true; await released.promise; return "stayed" },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [slow])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "slow")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moving", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => isRunning ? true : undefined, "the strategy under way")
    const handed = await host.deliverMail(id, "mail during the move", "queue", "now")
    expect(host.transcript(id)?.queue.map(entry => entry.message)).toEqual(["mail during the move"])
    await settledTurn(host, writer, id, async () => { released.resolve(); await handed.spoken }, "You said: mail during the move")
    await host.rest(id, "person")
  })

  test("mail that may reach only a running turn is refused, never held, while a usage limit's strategy governs the conversation", async () => {
    let isGoverning = false
    const slow: HandoffStrategy = {
      id: "slow",
      handOff: async (_input, operations) => {
        isGoverning = true
        await operations.promptSource({ message: "sleep" }).catch(() => undefined)
        return "stayed"
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [slow])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "slow")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moving", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => isGoverning && host.transcript(id)?.status === "running" ? true : undefined, "the strategy's own turn")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    await host.rest(id, "person")
  })

  test("a spent limit with nothing left on the ladder says the conversation waits for an agent and switches nothing", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-gone" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Stranded", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const note = await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("no agent on the ladder is free")), "the held note")
    expect(note.endsWith("so this conversation waits for one to come back.")).toBe(true)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.rest(id, "person")
  })

  test("with no ladder written there is no fallback, and a ladder written in Settings later takes effect at the next limit", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Unladdered", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("no fallback agent is left")), "the stranded note")
    expect(runOf(writer, id).program).toBe("fake-a")

    await governedBy(writer, [{ program: "fake-b" }])
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    expect(runOf(writer, id).program).toBe("fake-b")
    await settledAfterMove(host, writer, id, "after the move")
    await host.rest(id, "person")
  }, 20_000)

  test("a warning under rules that move waits for its turn to end, has the same agent write the handoff, starts the next rung from that alone, and records the way back", async () => {
    const source = limitedAgent("fake-a", WARNED)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-b" }], rules: { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true, probes: [] } } } }))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Handed", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const [handed] = await sessionLinesOf(writer, id, "fake-b", 1)
    expect(handed!.who).toBe("user")
    expect(handed!.text).toEndWith(`which nearly reached its seven-day usage limit until ${RESETS.slice(0, 10)} ${RESETS.slice(11, 16)} UTC. ${HANDOFF_FROM_SOURCE}\n\nYou said: ${HANDOFF_REQUEST}`)
    expect(handed!.text).not.toContain("first attempt")
    expect(said(host, id)).toContain(`You said: ${CUE}`)
    expect(marks).toEqual([])
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the handoff counted as handed over")
    expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
    await settledAfterMove(host, writer, id, "after the move")
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines[2]!.text).toBe("after the move")
    await host.rest(id, "person")
  }, 20_000)

  describe("once the limit resets", () => {
    const HOUR = 60 * 60 * 1000
    const RESET_AT = Date.parse(RESETS)

    const movedBeforeReset = async (source: AgentProgram = limitedAgent("fake-a", SPENT), lead = HOUR) => {
      const clock = manualTimers({ startsAt: 0 })
      const target = plainAgent("fake-b")
      const programs = [source, target]
      const { policy, marks } = policyOf(programs)
      const childExits: Promise<number>[] = []
      const reports: [string, unknown][] = []
      const { host, writer, runtime } = await world({ policy, ...turnedBy(clock, RESET_AT - lead),
        report: (message, detail) => { reports.push([message, detail]) },
        spawnProcess: input => {
          const child = Bun.spawn([input.executable, ...input.args], {
            cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true,
          })
          childExits.push(child.exited)
          return child
        },
      })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Back again", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
      await clock.whenPending(pending => pending.includes(lead))
      const passReset = async () => {
        await Promise.all(childExits.slice(0, -1))
        await clock.advance(lead + 1_000)
      }
      return { host, writer, runtime, id, target, marks, passReset, clock, reports, childExits, programs }
    }

    const notesSaying = (host: ConversationHost, id: string, words: string) =>
      notesOf(host.transcript(id)?.items).filter(note => note.includes(words))

    test("a conversation a spent limit moved remembers where it came from, and goes back once that limit resets, through the handoff strategy, saying why", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
      expect(lines[0]!.text).toContain("You are fake-a again; its limit reset.")
      expect(lines[0]!.text.endsWith(RETURN_END)).toBe(true)
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await until(() => notesSaying(host, id, "seven_day limit has reset; switched to fake-a.").length > 0 ? true : undefined, "the note saying why")
      await settledAfterMove(host, writer, id, "home again")
      await host.rest(id, "person")
    }, 20_000)

    test("rules that do not go back keep a moved conversation on the fallback after the reset", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await writer.write(document => ({ ...document, agents: { ...document.agents, fallback: { ...document.agents!.fallback!, rules: { ...STAYING, returnOnReset: false, probes: [] } } } }))
      await passReset()
      await settledAfterMove(host, writer, id, "still here")
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation mid-turn when the limit resets goes back only once that turn settles", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn on fake-b")
      await passReset()
      await host.abort(id, "person")
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back after the turn")
      const onB = readFileSync(fakeSessionFileOf(runOf(writer, id).retired!.at(-1)!), "utf8")
      expect(onB).toContain("(stopped)")
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation the person moved after a fallback still goes back once the limit resets: the ladder governs, not the touch", async () => {
      const { host, writer, runtime, id, target, passReset, reports, clock } = await movedBeforeReset()
      await host.relaunch(id, target, { account: "work" })
      expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).configured?.account).toBeUndefined()
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await host.rest(id, "person")
      await runtime.dispose()
      expect(reports).toEqual([])
      expect(clock.pending()).toEqual([])
    }, 20_000)

    test("a conversation the person moves back onto the agent it came from is home: nothing is left to return to", async () => {
      const { host, writer, id } = await movedBeforeReset()
      await host.relaunch(id, limitedAgent("fake-a", SPENT))
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("an agent that is still spent when the conversation goes back keeps it on the fallback, and is not tried again until its next reset", async () => {
      const source = limitedAgent("fake-a", SPENT, true, 40, [CUE, RETURN_END])
      const { host, writer, id, passReset } = await movedBeforeReset(source)
      await passReset()
      await until(() => notesSaying(host, id, "seven_day limit has reset").length > 0 ? true : undefined, "the try")
      await until(() => runOf(writer, id).program === "fake-b" && host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the conversation back on fake-b")
      expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await settledAfterMove(host, writer, id, "still on b")
      await settledAfterMove(host, writer, id, "and again")
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(notesSaying(host, id, "seven_day limit has reset")).toHaveLength(1)
      await host.rest(id, "person")
    }, 30_000)

    test("a return that does not stand is tried again on a growing wait, and stands once the agent it came from can take it", async () => {
      const MINUTE = 60_000
      const { host, writer, id, passReset, clock, programs } = await movedBeforeReset()
      const home = programs[0]!
      programs[0] = { ...fakeAgent({ executable: "/nonexistent/tend-fake-a" }), id: "fake-a" }
      await passReset()
      await until(() => notesSaying(host, id, "did not finish").length > 0 ? true : undefined, "the failed return")
      expect(runOf(writer, id).program).toBe("fake-b")
      await clock.whenPending(pending => pending.includes(MINUTE))
      await clock.advance(MINUTE)
      await clock.whenPending(pending => pending.includes(2 * MINUTE))
      expect(clock.pending()).toEqual([2 * MINUTE])
      expect(runOf(writer, id).program).toBe("fake-b")
      programs[0] = home
      await clock.advance(2 * MINUTE)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the return that stood")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation that rests between failed returns starts its waits over from the first when it is revived", async () => {
      const MINUTE = 60_000
      const { host, writer, id, passReset, clock, programs } = await movedBeforeReset()
      programs[0] = { ...fakeAgent({ executable: "/nonexistent/tend-fake-a" }), id: "fake-a" }
      await passReset()
      await clock.whenPending(pending => pending.includes(MINUTE))
      await clock.advance(MINUTE)
      await clock.whenPending(pending => pending.includes(2 * MINUTE))
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: programs[1]! })
      expect(runOf(writer, id).program).toBe("fake-b")
      await clock.advance(0)
      await clock.whenPending(pending => pending.some(delay => delay >= MINUTE))
      expect(clock.pending().filter(delay => delay >= MINUTE)).toEqual([MINUTE])
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation revived after the reset comes back on the agent it came from, once, and its first prompt runs there", async () => {
      const { host, writer, id, target, passReset, childExits } = await movedBeforeReset()
      await host.rest(id, "person")
      await passReset()
      const launched = childExits.length
      const resting = recordOf(writer, id)?.inputRevision ?? 0
      await host.revive(id, { by: "person", then: "continue", program: target, expectedInputRevision: resting })
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      expect(recordOf(writer, id)?.inputRevision).toBe(resting + 1)
      expect(childExits).toHaveLength(launched + 1)
      await host.prompt(id, { delivery: "queue", recall: null, message: "home first" }, PERSON)
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines.map(line => line.who)).toEqual(["user", "agent"])
      expect(lines[0]!.text.endsWith("home first")).toBe(true)
      expect(lines[0]!.text).toContain("first attempt")
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(childExits).toHaveLength(launched + 1)
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation revived before the reset comes back on the fallback", async () => {
      const { host, writer, id, target } = await movedBeforeReset()
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: target })
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await host.rest(id, "person")
    }, 20_000)

    test("a moved conversation says so wherever peers look until it goes home: its summary, the sessions list and sessions.peers carry movedFor, and the glance says where it is and when it goes back", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      const ref = { kind: "ticket", id: "R-92" }
      await writer.write((document: StateDocument) => ({
        ...document,
        stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === id ? { ...session, refs: [ref] } : session) })),
      }))
      const glances = () => {
        const listed = projectSnapshot(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!
        const peers = peersOf(writer.current(), ref, { kind: "station", stationId: "workers", own: [recordOf(writer, id)!] }).sessions.find(peer => peer.id === id)!.glance!
        return { listed, peers }
      }
      const moved = { from: "fake-a", until: RESETS }
      const line = "on fake-b until 13:10, then back to fake-a"
      const { listed, peers } = glances()
      expect(listed.movedFor).toEqual(moved)
      expect(listed.statusLine).toBe(line)
      expect(peers.movedFor).toEqual(moved)
      expect(peers.statusLine).toBe(line)
      const homeGlances: ReturnType<typeof glances>[] = []
      const unsubscribe = writer.subscribe(() => {
        if (runOf(writer, id).program === "fake-a") homeGlances.push(glances())
      })
      await passReset()
      await until(() => homeGlances.some(home => home.peers.statusLine === "thinking") ? true : undefined, "the run home at work")
      await settledAfterMove(host, writer, id, "home again")
      unsubscribe()
      for (const home of homeGlances) {
        expect(home.listed.movedFor).toBeUndefined()
        expect(home.peers.movedFor).toBeUndefined()
        expect(home.listed.statusLine).not.toBe(line)
        expect(home.peers.statusLine).not.toBe(line)
      }
      await host.rest(id, "person")
    }, 20_000)

    test("a moved conversation's last row is the move note: where it went, until when, and that it carries on", async () => {
      const { host, id } = await movedBeforeReset()
      const note = "Moved to fake-b (Fake 1) until 13:10 UTC; carrying on."
      await until(() => notesSaying(host, id, note).length > 0 ? true : undefined, "the move note")
      expect(notesOf([host.transcript(id)!.items.at(-1)!])).toEqual([note])
      await host.rest(id, "person")
    }, 20_000)

    const IDLE_MINUTES = 10

    const releasedOnFallback = async (lead: number) => {
      const moved = await movedBeforeReset(limitedAgent("fake-a", SPENT), lead)
      const { writer, clock, id } = moved
      await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: IDLE_MINUTES } } }))
      await clock.whenPending(pending => pending.includes(IDLE_MINUTES * 60_000))
      await clock.advance(IDLE_MINUTES * 60_000)
      await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release on the fallback")
      expect(runOf(writer, id).rest.kind).toBe("released")
      expect(runOf(writer, id).program).toBe("fake-b")
      return moved
    }

    test("a conversation released on the fallback within the hour before the reset is revived at the reset, goes home, and is told once to resume", async () => {
      const { host, writer, id, passReset } = await releasedOnFallback(HOUR)
      await passReset()
      await until(() => recordOf(writer, id)?.alive === true && runOf(writer, id).program === "fake-a" ? true : undefined, "the revival at home")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines.filter(line => line.who === "user" && line.text.endsWith(returnWordsOf("fake-a")))).toHaveLength(1)
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation last at work more than an hour before the reset left nothing pending: it stays released until its next revive", async () => {
      const { host, writer, id, passReset, target } = await releasedOnFallback(3 * HOUR)
      await passReset()
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(recordOf(writer, id)?.alive).toBe(false)
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.revive(id, { by: "person", then: "words", program: target })
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(said(host, id)).not.toContain(returnWordsOf("fake-a"))
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation a fallback moved still goes back after it is revived", async () => {
      const { host, writer, id, target, passReset, clock } = await movedBeforeReset()
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: target })
      await clock.whenPending(pending => pending.includes(HOUR))
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back after the revive")
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a spent limit with no reset", () => {
    const MINUTE = 60_000
    const UNTIMED: UsageLimit = { window: "usage", exhausted: true, detail: "fake-a's usage limit is reached." }
    const PROBING: FallbackRules = { ...STAYING, probes: [{ program: "fake-a", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 15 }] }

    test("holds a probed account until its probe answers on the probe's model, and the conversation it moved goes back then", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const source = limitedAgent("fake-a", UNTIMED)
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      const launches: ChildSpawn[] = []
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED), spawnProcess: spawnCapturing((input) => launches.push(input)) })
      await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: PROBING } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Probed", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: "usage", until: null }])
      expect(runOf(writer, id).fallbackFrom).toMatchObject({ choice: { program: "fake-a" }, window: "usage" })
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      const spawnedBefore = launches.length
      await clock.advance(15 * MINUTE)
      await until(() => marks.length === 0 ? true : undefined, "the probe's answer clearing the mark")
      expect(launches.length).toBeGreaterThan(spawnedBefore)
      expect(launches[spawnedBefore]!.cwd).toContain("sess-probe-")
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a probe the agent still refuses keeps the account spent and the conversation where it is", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const source = limitedAgent("fake-a", UNTIMED, true, 40, [CUE, "Reply with one word."])
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: PROBING } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Still spent", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      await clock.advance(15 * MINUTE)
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: "usage", until: null }])
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a conversation no agent on the ladder can take", () => {
    const HOUR = 60 * 60 * 1000
    const MINUTE = 60_000

    const heldWith = async (marked: ExhaustionEntry[], rules: FallbackRules = STAYING, source: AgentProgram = limitedAgent("fake-a", SPENT)) => {
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push(...marked)
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("waits for one to come back")), "the held note")
      return { host, writer, id, clock, marks }
    }

    test("wakes when the earliest mark resets, moves to the first free rung and asks it the failed prompt again", async () => {
      const { host, writer, id, clock } = await heldWith([{ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 2 * HOUR).toISOString() }])
      expect(runOf(writer, id).program).toBe("fake-a")
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: new Date(STARTED + 2 * HOUR).toISOString() })
      await clock.whenPending(pending => pending.includes(2 * HOUR))
      await clock.advance(2 * HOUR)
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").at(-1)!.text).toBe(CUE)
      expect(runOf(writer, id).fallbackFrom).toMatchObject({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      expect(notesOf(host.transcript(id)?.items).some(note => note.includes("fake-b is free again"))).toBe(true)
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("an agent a probe brings back wakes it the same way", async () => {
      const probing: FallbackRules = { ...STAYING, probes: [{ program: "fake-a", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 60 }, { program: "fake-b", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 15 }] }
      const { host, writer, id, clock, marks } = await heldWith([{ program: "fake-b", account: "own", window: "usage", until: null }], probing, limitedAgent("fake-a", { window: "usage", exhausted: true, detail: "spent" }))
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null })
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      await clock.advance(15 * MINUTE)
      await until(() => marks.every(mark => mark.program !== "fake-b") ? true : undefined, "the probe clearing fake-b")
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").at(-1)!.text).toBe(CUE)
      await host.rest(id, "person")
    }, 20_000)

    test("ladder order decides: when its own agent comes back first it stays and asks it again", async () => {
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const source = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Home first", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("waits for one to come back")), "the held note")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      const lines = await sessionLinesOf(writer, id, "fake-a", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).program).toBe("fake-a")
      await host.rest(id, "person")
    }, 20_000)

    test("a woken conversation's glance stops waiting before its failed prompt is sent again", async () => {
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const limited = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
      const waitingAtSend: unknown[] = []
      let glance = (): unknown => undefined
      const source: AgentProgram = Object.freeze({
        ...limited,
        transport: {
          ...limited.transport,
          encode: ((request, context) => {
            if (request.kind === "prompt" && request.message === "the first cue") waitingAtSend.push(glance())
            return limited.transport.encode(request, context)
          }) satisfies ChildTransport["encode"],
        },
      })
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { fallback: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Glance first", program: source }, "first attempt")
      glance = () => runOf(writer, id).summary.waitingForAgent
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await sessionLinesOf(writer, id, "fake-a", 5)
      expect(waitingAtSend).toEqual([undefined, undefined])
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a conversation whose agent is signed out", () => {
    const SIGNED_OUT: UsageLimit = { window: SIGNED_OUT_WINDOW, exhausted: true, detail: "Claude Code is signed out" }

    test("moves to the next rung, leaves a mark that lasts until a sign-in, and says it is signed out", async () => {
      const source = limitedAgent("fake-a", SIGNED_OUT)
      const { policy, marks, notices } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: SIGNED_OUT_WINDOW, until: null }])
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(notesOf(host.transcript(id)?.items).some(note => note.includes("is signed out"))).toBe(true)
      expect(notices).toEqual([])
      await host.rest(id, "person")
    }, 20_000)

    test("Claude Code signed out with a free rung moves on and raises a sign-in question that does not wait, naming the rung it went on with", async () => {
      const source = limitedAgent("claude-code", SIGNED_OUT)
      const { policy, notices } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => notices.length === 1 ? true : undefined, "the raised question")
      expect(notices).toEqual([{ sessionId: id, program: "claude-code", account: "own", accountWords: "your own account", wait: { waits: false, assumption: expect.stringMatching(/^Work goes on with .+ \(your own account\)\.$/) } }])
      await host.rest(id, "person")
    }, 20_000)

    test("with no free rung it waits with the signed-out note, only a real sign-in wakes it, and it asks its failed prompt again once", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const directory = fixtureDirectory("tend-signed-out-")
      const bin = join(directory, "bin")
      mkdirSync(bin, { recursive: true })
      mkdirSync(join(directory, "accounts-state"), { recursive: true })
      const signedInFile = join(directory, "signed-in")
      const script = join(bin, "claude")
      writeFileSync(script, `#!/bin/sh\nprintf 'https://claude.ai/oauth/authorize?code=true&state=abc\\n\\nPaste code here if prompted > '\nIFS= read -r code\necho '{}' > "$SIGNED_IN_FILE"\n`)
      await chmod(script, 0o755)
      const base = limitedAgent("claude-code", SIGNED_OUT, true, 40, ["first cue"])
      const source: AgentProgram = Object.freeze({
        ...base,
        transport: { ...base.transport, decode: ((frame, memo, state) => existsSync(signedInFile) ? plainAgent("claude-code").transport.decode(frame, memo, state) : base.transport.decode(frame, memo, state)) satisfies ChildTransport["decode"] },
      })
      const accountsRuntime = createDaemonRuntime()
      const accounts = await openAgentAccounts({
        spawn: (argv, options) => Bun.spawn(argv, options),
        randomId: testIds(0),
        stateDirectory: join(directory, "accounts-state"),
        scope: accountsRuntime.scope("services"),
        launchEnvironment: launchEnvironmentOf({ PATH: `${bin}:/bin:/usr/bin`, HOME: join(directory, "home"), SIGNED_IN_FILE: signedInFile }),
        timers: realTimers,
        clock: realClock,
      })
      const notices: SignedOutNotice[] = []
      const policy: ConversationPolicy = { accounts, programOf: (_stationId, programId) => programId === "claude-code" ? source : undefined, modelGate: () => undefined, strategies: () => [], signedOut: async (notice) => { notices.push(notice) } }
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      accounts.onSignedIn((program, account) => { host.accountSignedIn(program, account) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-gone" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      const note = await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("is signed out")), "the held note")
      expect(note).toBe("Claude Code (your own account) is signed out; sign in to it from Settings › Agents › Accounts and this conversation resumes.")
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null })
      expect(notices).toEqual([{ sessionId: id, program: "claude-code", account: "own", accountWords: "your own account", wait: { waits: true } }])

      await clock.advance(1000 * 60 * 60 * 1000)
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null })
      const held = await sessionLinesOf(writer, id, "claude-code", 4)
      expect(held.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue"])
      expect(accounts.isExhausted("claude-code", undefined)).toBe(true)

      const started = await accounts.beginSignIn("claude-code", "own")
      expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
      expect(accounts.isExhausted("claude-code", undefined)).toBe(false)
      const lines = await sessionLinesOf(writer, id, "claude-code", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("the sign-in question end to end", () => {
    const SIGNED_OUT: UsageLimit = { window: SIGNED_OUT_WINDOW, exhausted: true, detail: "Claude Code is signed out" }
    const signInRuntimes: DaemonRuntime[] = []
    afterEach(async () => {
      for (const accountsRuntime of signInRuntimes.splice(0)) await accountsRuntime.dispose()
    })

    const signInWorld = async (program: (signedIn: () => boolean) => AgentProgram) => {
      const clock = manualTimers({ startsAt: 0 })
      const directory = fixtureDirectory("tend-sign-in-ask-")
      const bin = join(directory, "bin")
      mkdirSync(bin, { recursive: true })
      mkdirSync(join(directory, "accounts-state"), { recursive: true })
      const signedInFile = join(directory, "signed-in")
      const runsFile = join(directory, "runs")
      const script = join(bin, "claude")
      writeFileSync(script, `#!/bin/sh\necho run >> "$RUNS_FILE"\nprintf 'https://claude.ai/oauth/authorize?code=true&state=abc\\n\\nPaste code here if prompted > '\nIFS= read -r code\nif [ "$code" = "good-code" ]; then echo '{}' > "$SIGNED_IN_FILE"; else echo "invalid code" >&2; exit 1; fi\n`)
      await chmod(script, 0o755)
      const accountsRuntime = createDaemonRuntime()
      signInRuntimes.push(accountsRuntime)
      const accounts = await openAgentAccounts({
        spawn: (argv, options) => Bun.spawn(argv, options),
        randomId: testIds(0),
        stateDirectory: join(directory, "accounts-state"),
        scope: accountsRuntime.scope("services"),
        launchEnvironment: launchEnvironmentOf({ PATH: `${bin}:/bin:/usr/bin`, HOME: join(directory, "home"), SIGNED_IN_FILE: signedInFile, RUNS_FILE: runsFile }),
        timers: realTimers,
        clock: realClock,
      })
      const source = program(() => existsSync(signedInFile))
      let sessions: ReturnType<typeof createSessionHost> | undefined
      const policy: ConversationPolicy = {
        accounts,
        programOf: (_stationId, programId) => programId === "claude-code" ? source : undefined, modelGate: () => undefined,
        strategies: () => [],
        signedOut: (notice) => sessions!.signedOut(notice),
      }
      const { host, writer, runtime } = await world({ policy, ...turnedBy(clock, STARTED) })
      sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: { now: realClock.now, ...realTimers }, scope: runtime.scope("services"), writer, socketPath: join(directory, "sessions.sock") })
      sessions.wireConversations(host)
      const unbound = bindAccounts({ accounts, sessions, conversations: host, report: () => {} })
      const runs = (): number => (existsSync(runsFile) ? readFileSync(runsFile, "utf8").split("\n").filter((line) => line !== "").length : 0)
      const asksOf = (id: string) => recordOf(writer, id)!.asks
      return { host, writer, sessions, accounts, clock, runs, asksOf, source, unbound }
    }

    const signedOutProgram = (signedIn: () => boolean): AgentProgram => {
      const base = limitedAgent("claude-code", SIGNED_OUT, true, 40, ["first cue"])
      return Object.freeze({
        ...base,
        transport: { ...base.transport, decode: ((frame, memo, state) => signedIn() ? plainAgent("claude-code").transport.decode(frame, memo, state) : base.transport.decode(frame, memo, state)) satisfies ChildTransport["decode"] },
      })
    }

    test("a held worker gets a waiting question; a good code answered from the questions page clears the mark, re-sends the failed prompt and closes the question", async () => {
      const { host, writer, sessions, accounts, asksOf, source, unbound } = await signInWorld(signedOutProgram)
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-gone" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      const ask = await until(() => asksOf(id)[0], "the sign-in question")
      expect(ask.wait).toEqual({ waits: true })
      expect(askCountsOf(asksOf(id))).toEqual({ waiting: 1, open: 1 })
      expect(accounts.isExhausted("claude-code", undefined)).toBe(true)
      const [board, held] = await until(() => Object.entries(runOf(writer, id).boards ?? {}).find(([, candidate]) => candidate.shapes.some((shape) => shape.id === "tend-asks")), "the questions widget")
      await sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "widget", board, revision: held.revision } })
      expect(asksOf(id)[0]!.answer!.values).toEqual(["Signed in"])
      expect(JSON.stringify(recordOf(writer, id))).not.toContain("good-code")
      expect(accounts.isExhausted("claude-code", undefined)).toBe(false)
      const lines = await sessionLinesOf(writer, id, "claude-code", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      expect(recordOf(writer, id)!.mail?.messages ?? []).toEqual([])
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a sign-in Settings started is the one the question reuses; a later Settings press replaces it, and the question's next open shows the new address", async () => {
      const { host, writer, sessions, accounts, runs, asksOf, unbound } = await signInWorld(() => plainAgent("claude-code"))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: plainAgent("claude-code") }, "first attempt")
      const started = await accounts.beginSignIn("claude-code", "own")
      await sessions.signedOut({ sessionId: id, program: "claude-code", account: "own", accountWords: "your own account", wait: { waits: true } })
      const ask = asksOf(id)[0]!
      expect(await sessions.userVerbs().askOpen(id, ask.id)).toEqual({ url: started.url })
      expect(runs()).toBe(1)
      const pressed = await accounts.beginSignIn("claude-code", "own")
      await expect(sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "verb" } })).rejects.toThrow("That sign-in ended; open the sign-in page again.")
      expect(await sessions.userVerbs().askOpen(id, ask.id)).toEqual({ url: pressed.url })
      expect(runs()).toBe(2)
      expect(await accounts.completeSignIn(pressed.key, "good-code")).toEqual({ state: "signed-in" })
      await until(() => asksOf(id)[0]!.answer ?? undefined, "the question closing")
      expect(asksOf(id)[0]!.answer!.values).toEqual(["Signed in"])
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a code pasted into the question completes the sign-in Settings started", async () => {
      const { host, writer, sessions, accounts, runs, asksOf, unbound } = await signInWorld(() => plainAgent("claude-code"))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: plainAgent("claude-code") }, "first attempt")
      const started = await accounts.beginSignIn("claude-code", "own")
      await sessions.signedOut({ sessionId: id, program: "claude-code", account: "own", accountWords: "your own account", wait: { waits: true } })
      const ask = asksOf(id)[0]!
      await sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "verb" } })
      await until(() => asksOf(id)[0]!.answer ?? undefined, "the question closing")
      expect(runs()).toBe(1)
      expect(accounts.signInStatus(started.key)).toEqual({ state: "signed-in" })
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a sign-in process that never offers an address does not hold back the worker that moved on", async () => {
      const source = limitedAgent("claude-code", SIGNED_OUT)
      const { policy, notices } = policyOf([source, plainAgent("fake-b")])
      const movedOn = Promise.withResolvers<void>()
      const gate = Promise.withResolvers<void>()
      const slow: ConversationPolicy = { ...policy, signedOut: async (notice) => { await movedOn.promise; notices.push(notice); await gate.promise } }
      const { host, writer } = await world({ policy: slow, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toContain(CUE)
      movedOn.resolve()
      expect(await until(() => notices.length === 1 ? notices : undefined, "the sign-in notice")).toHaveLength(1)
      await host.prompt(id, { delivery: "queue", recall: null, message: "a second prompt" }, PERSON)
      const later = await until(() => {
        const run = runOf(writer, id)
        const file = fakeSessionFileOf(run.stateDir!, run.resume)
        const text = existsSync(file) ? readFileSync(file, "utf8") : ""
        return text.includes("a second prompt") ? text : undefined
      }, "the second prompt reaching the moved-on worker")
      expect(later).toContain("a second prompt")
      gate.resolve()
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a spawn while its agent is spent", () => {
    const HOUR = 60 * 60 * 1000
    const RESET_AT = Date.parse(RESETS)

    const spentWorld = async (clock: ManualTimers) => {
      const source = plainAgent("fake-a")
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(clock, RESET_AT - HOUR) })
      return { host, writer, source }
    }

    test("starts on the ladder's next live rung and records where it came from", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).fallbackFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await host.rest(id, "person")
    }, 20_000)

    test("says so in its first prompt and in its answer when it starts on a fallback", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Spent with words", program: source, prompt: { message: "go", voice: PERSON } })
      expect(spawned.fallbackFrom).toEqual({ program: "fake-a", window: "seven_day", resetsAt: RESETS })
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a; you run on fake-b instead, because that account is spent until ${RESETS} (seven_day).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("answers where a spawn would land without starting anything", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      expect(host.landing("workers", { program: source })).toEqual({ program: "fake-a" })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      expect(host.landing("workers", { program: source })).toEqual({ program: "fake-b", fallbackFrom: { program: "fake-a", window: "seven_day", resetsAt: RESETS } })
      expect(writer.current().stations.flatMap(station => station.sessions)).toEqual([])
    })

    test("keeps the thinking level it was asked for when the landing program offers it, else wears the rung's", async () => {
      const source = { ...plainAgent("fake-a"), effort: { kind: "live", levels: ["medium", "high"] } } as const
      const offering = { ...plainAgent("fake-b"), effort: { kind: "live", levels: ["medium", "high"] } } as const
      const lacking = { ...plainAgent("fake-c"), effort: { kind: "live", levels: ["medium"] } } as const
      const { policy, marks } = policyOf([source, offering, lacking])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-b", effort: "medium" }])
      expect(host.landing("workers", { program: source, thinkingLevel: "high" })).toMatchObject({ program: "fake-b", thinkingLevel: "high" })
      await governedBy(writer, [{ program: "fake-c", effort: "medium" }])
      expect(host.landing("workers", { program: source, thinkingLevel: "high" })).toMatchObject({ program: "fake-c", thinkingLevel: "medium" })
    })

    test("names what was asked for and what it runs on, model and thinking included", async () => {
      const source = plainAgent("fake-a")
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "fireworks", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-b", model: { modelId: "fake-2" } }])
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Asked for DeepSeek", program: source, model: { provider: "fireworks", modelId: "deepseek" }, thinkingLevel: "high", prompt: { message: "go", voice: PERSON } })
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a · fireworks/deepseek · high; you run on fake-b · fake-2 instead, because that account is spent until ${RESETS} (seven_day).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("goes back to the agent it was meant for once that limit resets and it is idle", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const { host, writer, source } = await spentWorld(clock)
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR + 1_000)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await settledAfterMove(host, writer, id, "home again")
      await host.rest(id, "person")
    }, 20_000)

    test("with no ladder written starts on the agent it was meant for", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).fallbackFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)
  })

  test("a relaunch onto another account of the same program stands a fresh child and records the account; the same choice again is a no-op", async () => {
    const program = plainAgent("fake-a")
    const { policy } = policyOf([program])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Accounts", program }, "first attempt")
    const before = runOf(writer, id).stateDir
    await host.relaunch(id, program, { account: "work" })
    const moved = runOf(writer, id)
    expect(moved.program).toBe("fake-a")
    expect(moved.configured?.account).toBe("work")
    expect(moved.stateDir).not.toBe(before)
    expect(moved.handoff?.lifecycle).toBe("pending")
    expect(recordOf(writer, id)?.launch.env?.TEND_TEST_ACCOUNT).toBeUndefined()
    const record = JSON.stringify(recordOf(writer, id))
    await host.switchProgram(id, program)
    expect(JSON.stringify(recordOf(writer, id))).toBe(record)
    await host.rest(id, "person")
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
      port: {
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
  const mailed = async (options: { spawnProcess?: NonNullable<Parameters<typeof world>[0]>["spawnProcess"]; program?: AgentProgramSpawn; report?: Report } = {}) => {
    const program = options.program ?? fakeProgram
    const { host, writer, runtime, directory } = await world({
      ...(options.spawnProcess === undefined ? {} : { spawnProcess: options.spawnProcess }),
      ...(options.report === undefined ? {} : { report: options.report }),
    })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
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
      mailRelations: () => [],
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
    await host.abort(id, "person")
    await spokenOnce(host, id)
    expect(hasRefused).toBe(true)
    await sessions.mailDelivery.settled()
    expect(recordOf(writer, id)?.mail?.spoken).toBe(1)
    await host.rest(id, "person")
  })
})

describe("a conversation waits for its machine's memory", () => {
  const scarceMemory = () => {
    const runtime = createDaemonRuntime()
    const clock = testClock({ startsAt: 1_000_000_000_000 })
    let availableBytes = 4.5 * GIB
    const memory = createMemoryAdmission({
      scope: runtime.scope("services"),
      probe: { read: async () => ({ totalBytes: 32 * GIB, availableBytes }) },
      clock,
      floorSetting: () => 4 * GIB,
      report: () => {},
    })
    return {
      memory,
      frees: async () => { availableBytes = 16 * GIB; await clock.advance(WAITING_RECHECK_MS) },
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
    let memory: Parameters<typeof createConversationHost>[0]["memory"] = plentyOfMemory
    const { host, writer } = await world({ memory: { wait: (start) => memory.wait(start) }, report: (...parts: unknown[]) => { reports.push(parts.map(String).join(" ")) } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stands up", program: fakeProgram })
    await host.rest(id, "person")
    memory = { wait: () => admitted.promise }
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
    let memory: Parameters<typeof createConversationHost>[0]["memory"] = plentyOfMemory
    const { host, writer } = await world({ memory: { wait: (start) => memory.wait(start) } })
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

  const restart = async (directory: string) => {
    for (const entry of worlds.splice(0)) {
      await entry.host.stop()
      await entry.writer.close()
      await entry.runtime.dispose()
    }
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(), machineId: "local",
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

  test("a turn that finished before the restart does not continue", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: "Finished", program: fakeProgram, prompt: { message: "hello", voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: hello") && runOf(writer, id).summary.status === "idle" ? true : undefined, "the finished turn")
    const rebooted = await restart(directory)
    expect(rebooted.swept).toEqual({ attempted: [], failed: [] })
    expect(runOf(rebooted.writer, id).interruptedTurn).toBeUndefined()
  })
})
