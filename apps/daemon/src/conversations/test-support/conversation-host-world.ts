import { plentyOfMemory } from "../../test-support/memory"
import { testIds } from "../../test-support/ids"
import { expect } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { openStateWriter, type StateWriter } from "../../state/state-writer"
import { type StateDocument } from "../../state/state-document"
import { createMachineFileStore, type MachineFileStore } from "../../machines/machine-files"
import { type ConversationTransport } from "../../../../../packages/tend/src/index"
import { pi, piSessionFileOf, piTransport } from "../../../../../packages/tend/src/agents"
import { fakeSessionFileOf } from "../../../../../packages/tend/src/testing"
import type { Report } from "../../runtime/report"
import {
  PERSON,
  createConversationHost,
  type AgentProgramSpawn,
  type ConversationChild,
  type ConversationHost,
  type ConversationPolicy,
} from "../conversation-host"
import { textOfItem, type ConversationRow, type ConversationState } from "../conversation-state"
import { readHandoffRows } from "../handoff-file"
import type { ChildSpawn } from "../child"
import { type ManualTimers } from "./manual-timers"
import { realClock, realTimers, type Clock, type Timers } from "../../runtime/timers"
import { until } from "./waits"
import { createDaemonRuntime, type DaemonRuntime, type DaemonScope } from "../../runtime/daemon-runtime"
import { temporaryDirectories } from "../../test-support/temporary-directories"
import { testClock } from "../../../../../packages/protocol/src/test-clock"
import { launchEnvironmentOf } from "../../runtime/launch-environment"

export const TEST_IDS = testIds(0)

let sentKeys = 0
export const nextKey = (): string => `send-${++sentKeys}`

export const PLENTY_OF_FREE_STORAGE = async (): Promise<number> => 1024 ** 4

export const temporary = temporaryDirectories()

export const FAKE_PI = new URL("../../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname
export const FAKE_PI_BIN = new URL("../../../../../tests/acceptance/agents/fake-pi", import.meta.url).pathname

export const piProgram = (id: string, ...extra: string[]): AgentProgramSpawn => ({
  id,
  effort: { kind: "live", levels: ["off", "minimal", "low", "medium", "high", "xhigh"] },
  transport: piTransport(),
  command: ({ stateDir, resume }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", piSessionFileOf(stateDir, resume), ...extra],
  }),
})

export const fakeProgram = piProgram("fake-pi")
export const slowCompactProgram = piProgram("fake-pi-slow-compact", "--compact-delay-ms", "200")
export const longCompactProgram = piProgram("fake-pi-long-compact", "--compact-delay-ms", "10000")

export const handDrivenPiChild = (refuses: (command: string) => boolean = () => false) => {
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

export const controlledPiChild = (heldVerb: "respond" | "abort" | "prompt" | "clear_queue" | "get_entries" = "respond") => {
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
    const holds = heldVerb === "respond" ? id.includes("#respond") : command === heldVerb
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

export const PRESENT = process.execPath

export const controlledProgram = (id: string): AgentProgramSpawn => ({
  id,
  effort: { kind: "none" },
  transport: piTransport(),
  command: () => ({ executable: PRESENT, args: [] }),
})

export const immediateAckProgram = (id: string): AgentProgramSpawn => {
  const pi = piTransport()
  const transport: ConversationTransport = {
    ...pi,
    encode: (request, station) => request.kind === "respond" ? [] : pi.encode(request, station),
  }
  return { id, effort: { kind: "none" }, transport, command: () => ({ executable: PRESENT, args: [] }) }
}

export const backgroundProgram = (id: string): AgentProgramSpawn => {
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

export const FROM_WORKERS = { kind: "station", stationId: "workers", title: "Workers" } as const

export const askFrame = (requestId: string): unknown => ({ type: "extension_ui_request", id: requestId, method: "confirm", title: "Run the controlled thing?", message: "one controlled ask" })

export const heldCompactProgram = (release: string): AgentProgramSpawn =>
  piProgram("fake-pi-held-compact", "--compact-release", release)

export const TEST_ENVIRONMENT: Record<string, string | undefined> = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }

export const fixtureDirectories: string[] = []
export const fixtureDirectory = (prefix: string) => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  fixtureDirectories.push(directory)
  return directory
}

export const worlds: { host: ConversationHost; writer: StateWriter; runtime: DaemonRuntime; cleanupClock?: ManualTimers }[] = []

export const disposeWithClock = async (runtime: DaemonRuntime, clock: ManualTimers): Promise<void> => {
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

export type WriterFaults = {
  write?: StateWriter["write"]
  writeIfChanged?: StateWriter["writeIfChanged"]
}
export const faultable = (writer: StateWriter, faults: WriterFaults): StateWriter => ({
  files: writer.files,
  current: () => writer.current(),
  change: (update, beforePublish) => writer.change(update, beforePublish),
  write: (update, beforePublish) => (faults.write ?? writer.write)(update, beforePublish),
  writeIfChanged: (update, beforePublish) => (faults.writeIfChanged ?? writer.writeIfChanged)(update, beforePublish),
  subscribe: (listener) => writer.subscribe(listener),
  close: () => writer.close(),
})

export const world = async (fileOptions: {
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
  note?: Report
  cwd?: () => string
  policy?: ConversationPolicy
  memory?: Parameters<typeof createConversationHost>[0]["memory"]
  gate?: { gated: (door: string) => boolean; judgeCall: Parameters<typeof createConversationHost>[0]["judgeCall"] }
  toolsListed?: (child: ConversationChild) => Promise<void>
  reprovisionLaunch?: Parameters<typeof createConversationHost>[0]["reprovisionLaunch"]
  startFailed?: Parameters<typeof createConversationHost>[0]["startFailed"]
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
  const host = createConversationHost({ gardenRoleOf: () => ({ starterBoard: "blank", childRoles: [] }), memory: fileOptions.memory ?? plentyOfMemory, randomId: fileOptions.randomId ?? TEST_IDS,
    launchEnvironment: launchEnvironmentOf(launchPath === undefined ? TEST_ENVIRONMENT : { ...TEST_ENVIRONMENT, PATH: launchPath }),
    scope: owner,
    turnBegan: (id) => { turns.push(id) },
    personPrompted: (sessionId, words) => { prompted.push({ sessionId, words }) },
    toolsListed: fileOptions.toolsListed ?? (async () => {}),
    reprovisionLaunch: fileOptions.reprovisionLaunch ?? (async () => {}),
    startFailed: fileOptions.startFailed ?? (async () => {}),
    gated: fileOptions.gate?.gated ?? (() => false),
    judgeCall: fileOptions.gate?.judgeCall ?? (async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false })),
    spawnProcess: fileOptions.spawnProcess,
    replayBudget: fileOptions.replayBudget,
    startingAgentLifecycle: fileOptions.startingAgentLifecycle,
    ...(fileOptions.report === undefined ? {} : { report: fileOptions.report }),
    ...(fileOptions.note === undefined ? {} : { note: fileOptions.note }),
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

export const HOST_BOOT = 1_000_000

export const rebootedWorld = async (
  directory: string,
  options: { report?: Report; policy?: ConversationPolicy; hostClock?: Pick<Clock, "now">; memory?: Parameters<typeof createConversationHost>[0]["memory"] } = {},
): Promise<{ host: ConversationHost; writer: StateWriter }> => {
  const { report, policy } = options
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const files = createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: PLENTY_OF_FREE_STORAGE,
    scope: runtime.scope("services"),
    machineId: "local",
    directory: join(directory, "files"),
  })
  const host = createConversationHost({ gardenRoleOf: () => ({ starterBoard: "blank", childRoles: [] }), memory: options.memory ?? plentyOfMemory, randomId: TEST_IDS, launchEnvironment: launchEnvironmentOf(TEST_ENVIRONMENT),
    scope: runtime.scope("services"),
    turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: async () => {}, startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }),
    writer,
    timers: realTimers,
    clock: options.hostClock ?? realClock,
    boot: HOST_BOOT,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
    ...(report === undefined ? {} : { report }),
    ...(policy === undefined ? {} : { policy }),
  })
  worlds.push({ host, writer, runtime })
  return { host, writer }
}

export const recordOf = (writer: StateWriter, id: string) =>
  writer
    .current()
    .stations.flatMap((station) => station.sessions)
    .find((session) => session.id === id)

export const runOf = (writer: StateWriter, id: string) => {
  const record = recordOf(writer, id)
  if (record?.run?.kind !== "conversation") throw new Error("unreachable")
  return record.run
}

export const carriedText = async (writer: StateWriter, id: string): Promise<string> => {
  const run = runOf(writer, id)
  if (run.handoff === undefined || run.stateDir === undefined) return ""
  return JSON.stringify(await readHandoffRows(run.stateDir, run.handoff.prefix))
}

export const settledTurn = async (host: ConversationHost, writer: StateWriter, id: string, act: () => Promise<unknown>, expected: string): Promise<void> => {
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

export const spawnSettled = async (host: ConversationHost, writer: StateWriter, input: Omit<Parameters<ConversationHost["spawnInto"]>[1], "prompt" | "by">, prompt: string): Promise<{ id: string }> => {
  const { id } = await host.spawnInto("workers", { by: "person", ...input })
  await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: prompt }, PERSON), `You said: ${prompt}`)
  return { id }
}

export const notesOf = (rows: readonly ConversationRow[] | undefined): string[] =>
  (rows ?? []).flatMap(row => row.item.role === "note" ? row.item.parts.flatMap(part => part.kind === "note" && part.note === "system" ? [part.text] : []) : [])

export const handedOf = (stateDir: string): string => readFileSync(fakeSessionFileOf(stateDir), "utf8").trim().split("\n")[0]!

export const seedFakeHistory = (stateDir: string, count: number, size: number, imageEvery = 0): void => {
  const lines = Array.from({ length: count }, (_, index) => JSON.stringify({ n: index + 1, who: index % 2 === 0 ? "user" : "agent", parts: [
    { kind: "text", text: `${index % 2 === 0 ? "asked" : "answered"} ${String(index).padStart(5, "0")} ${"x".repeat(size)}` },
    ...(imageEvery > 0 && index % (2 * imageEvery) === 0 ? [{ kind: "image", mimeType: "image/png" }] : []),
  ] }))
  writeFileSync(fakeSessionFileOf(stateDir), `${lines.join("\n")}\n`)
}

export const said = (host: ConversationHost, id: string): string => JSON.stringify(host.transcript(id)?.items ?? [])

export const HELD_LEAD = "[tend held] Messages that waited for your turn to end, in the order they were sent."
export const heldBlock = (author: string, text: string): string => `${author} \u00b7 ${String(text.length)} characters\n${text}`
export const userTexts = (host: ConversationHost, id: string): string[] => host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => textOfItem(row.item))

export const assertFallbackContinuation = async (host: ConversationHost, writer: StateWriter, program: AgentProgramSpawn): Promise<void> => {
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

export const rows = (host: ConversationHost, id: string): number => host.transcript(id)?.items.length ?? 0

export const sessionFileOf = (writer: StateWriter, id: string): string => {
  const run = runOf(writer, id)
  return piSessionFileOf(run.stateDir!, run.resume)
}

export const rawLaunchOf = (writer: StateWriter, id: string) => {
  const launch = recordOf(writer, id)!.launch
  if (!("executable" in launch)) throw new Error("expected a raw launch record")
  return launch
}

export const spawnCapturing =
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

export const detachedGroups: { end(): void }[] = []

export const cleanUpConversationWorlds = async (): Promise<void> => {
  for (const group of detachedGroups.splice(0)) group.end()
  for (const { runtime, writer, cleanupClock } of worlds.splice(0)) {
    if (cleanupClock === undefined) await runtime.dispose()
    else await disposeWithClock(runtime, cleanupClock)
    await writer.close()
  }
  for (const directory of fixtureDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
}
