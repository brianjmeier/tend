import { testClock } from "../../../packages/protocol/src/test-clock"
import { STREAM_RECORD_MAX_BYTES } from "../../../packages/protocol/src/stream-objects"
import { isTransientFailure } from "../../../packages/protocol/src/connection-state"

import { describe, expect, test } from "bun:test"

import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { encodeFiniteObject } from "../../daemon/src/transport/encoded-events"
import type { TendAttachmentEvent, TendChatStreamLine, TendClientState, TendSettings } from "../../../packages/protocol/src/client"
import {
  callProcedure,
  createTauriTendClient,
  LOCAL_BUILD_SKEW_ISSUE,
  type NativeAttachmentChannel,
  type NativeBoardChannel,
  type NativeInvoke,
} from "./tauri-client"


const settings: TendSettings = {
  appearance: "light",
  stationsDirectory: "/Users/sample/.config/tend/stations",
}

const bootstrapPayload = (overrides: Record<string, unknown> = {}) => ({
  protocolVersion: 1,
  socketPath: "/Users/sample/.local/state/tend/daemon.sock",
  settings,
  loginAutostartEnabled: false,
  daemon: { status: "joined" },
  ...overrides,
})

const initialSources = {
  available: [],
  outcome: { status: "complete" as const },
  preparation: {
    script: "/Applications/Tend.app/Contents/Resources/station-sources/prepare-source.ts",
    sourceDirectory: "/Applications/Tend.app/Contents/Resources/station-sources",
  },
}

const envelope = (streamId: string, sequence: number) => ({
  protocolVersion: 1,
  daemonInstanceId: "d-1",
  streamId,
  sequence,
})

const helloLine = (buildId: string = TEND_BUILD_ID, streamId = "s-1") => ({
  ...envelope(streamId, 0),
  type: "hello",
  buildId,
})

const statusLine = (streamId = "s-1") => ({
  ...envelope(streamId, 1),
  type: "status",
  status: "ready",
})

const snapshotLine = (snapshot: unknown, sequence = 2, streamId = "s-1") => ({
  ...envelope(streamId, sequence),
  type: "snapshot",
  snapshot,
})

const wireStation = (overrides: Record<string, unknown> = {}) => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 1,
  draw: { anything: ["opaque"] },
  view: null,
  sessions: [
    {
      id: "sess-15",
      callsign: "called-sess-15",
      identityRevision: 0,
      displayName: "PR #15",
      alive: true,
      machine: "local",
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      card: { station: { title: "PR #15" }, agent: null },
    },
  ],
  frame: null,
  ...overrides,
})

const board = (revision: number, stations: unknown[] = [wireStation()]) => ({
  revision,
  stations,
})

const transportBytes = (bytes: Iterable<number>) => ({
  kind: "chunk",
  bytes: Array.from(bytes),
})

const transportChunk = (text: string) =>
  transportBytes(new TextEncoder().encode(text))


interface FakeStream {
  readonly channel: NativeBoardChannel
  readonly settled: Promise<unknown>
  readonly emit: (line: unknown) => void
  readonly close: () => void
  readonly fail: () => void
}

interface HarnessOptions {
  readonly bootstrap?: () => unknown
  readonly settingsUpdate?: (settings: unknown) => unknown
  readonly attach?: () => void
  readonly waitBeforeConnectionRecovery?: () => Promise<void>
  readonly daemonRequest?: (request: {
    method?: string
    path: string
    body?: number[]
  }) =>
    | { status: number; body?: unknown; rawBody?: string }
    | Promise<{ status: number; body?: unknown; rawBody?: string }>
}

const createHarness = (options: HarnessOptions = {}) => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const streams: FakeStream[] = []
  const attachmentChannels: NativeAttachmentChannel[] = []
  const streamRetries: number[] = []
  const recoveryWaits: number[] = []
  const states: TendClientState[] = []
  let clock = 0

  const createChannel = (): NativeBoardChannel => {
    const channel: NativeBoardChannel = { onmessage: () => undefined }
    let close!: () => void
    let fail!: () => void
    const settled = new Promise<unknown>((resolve, reject) => {
      close = () => {
        channel.onmessage({ kind: "closed" })
        resolve(null)
      }
      fail = () => reject(new Error("the shell's board stream ended"))
    })
    void settled.catch(() => undefined)
    streams.push({
      channel,
      settled,
      emit: (line) =>
        channel.onmessage(transportChunk(`${JSON.stringify(line)}\n`)),
      close,
      fail,
    })
    return channel
  }

  let invokeBootstrap: () => unknown = options.bootstrap ?? bootstrapPayload
  const invoke: NativeInvoke = async (command, args) => {
    calls.push({ command, ...(args === undefined ? {} : { args }) })
    if (command === "native_bootstrap") {
      return invokeBootstrap()
    }
    if (command === "native_board_stream") {
      const { channel } = args as { channel: NativeBoardChannel }
      const stream = streams.find((candidate) => candidate.channel === channel)
      if (stream === undefined) {
        throw new Error("the board stream was handed a channel nobody made")
      }
      return stream.settled
    }
    if (command === "native_conversation_stream") {
      const { channel } = args as { channel: NativeBoardChannel }
      const stream = streams.find((candidate) => candidate.channel === channel)
      if (stream === undefined) {
        throw new Error("the conversation stream was handed a channel nobody made")
      }
      return stream.settled
    }
    if (command === "native_settings_update") {
      return (options.settingsUpdate ?? (() => settings))(
        (args as { settings: unknown }).settings,
      )
    }
    if (command === "native_settings_get") return settings
    if (command === "native_daemon_request") {
      const request = (
        args as {
          request: { method?: string; path: string; body?: number[] }
        }
      ).request
      const answered: { status: number; body?: unknown; rawBody?: string } = await (
        options.daemonRequest ??
        (() => ({ status: 200, body: { argv: ["fake", "attach", "sess-15"] } }))
      )(request)
      return {
        status: answered.status,
        contentType:
          answered.rawBody === undefined ? "application/json" : "text/javascript",
        body: Array.from(
          new TextEncoder().encode(
            answered.rawBody ?? JSON.stringify(answered.body),
          ),
        ),
      }
    }
    if (command === "native_attachment_attach") options.attach?.()
    return undefined
  }

  let minted = 0
  const client = createTauriTendClient(invoke, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => `inv-${++minted}`,
    createChannel,
    createAttachmentChannel: () => {
      const channel: NativeAttachmentChannel = { onmessage: () => undefined }
      attachmentChannels.push(channel)
      return channel
    },
    now: () => (clock += 500),
    waitBeforeStreamRetry: (retryNumber) => {
      streamRetries.push(retryNumber)
      return Promise.resolve()
    },
    waitBeforeConnectionRecovery: (attemptNumber) => {
      recoveryWaits.push(attemptNumber)
      return (options.waitBeforeConnectionRecovery ?? (() => Promise.resolve()))()
    },
  })
  client.subscribe(() => states.push(client.getState()))

  return {
    client,
    invoke,
    calls,
    set invokeBootstrap(next: () => unknown) {
      invokeBootstrap = next
    },
    streams,
    attachmentChannels,
    streamRetries,
    recoveryWaits,
    commands: () => calls.map((call) => call.command),
    bootstraps: () =>
      calls.filter((call) => call.command === "native_bootstrap").length,
    statuses: () => states.map((state) => state.status),
  }
}

const settle = async () => {
  for (let turn = 0; turn < 24; turn += 1) await Promise.resolve()
}

const issueOf = (state: TendClientState) => {
  if (state.status !== "unavailable") {
    throw new Error(`the client is ${state.status}, not unavailable`)
  }
  return state.issue
}

const settingsOf = (state: TendClientState): TendSettings => {
  if (state.settings === undefined) {
    throw new Error("the client carries no settings")
  }
  return state.settings
}

const failingFirst = (failures: number, failure: () => unknown) => {
  let calls = 0
  return () => {
    calls += 1
    return calls <= failures ? failure() : bootstrapPayload()
  }
}

const shellRefusal = () => {
  throw new Error("the shell could not spawn a daemon")
}

const reconnecting = {
  code: "daemon-unavailable",
  message: "Tend lost its local service connection. Reconnecting…",
} as const

const connected = async (options: HarnessOptions = {}) => {
  const world = createHarness(options)
  await world.client.start()
  await settle()
  return world
}

const started = async (options: HarnessOptions = {}) => {
  const world = await connected(options)
  world.streams[0].emit(helloLine())
  world.streams[0].emit(statusLine())
  world.streams[0].emit(snapshotLine(board(3)))
  return world
}

describe("createTauriTendClient", () => {
  test("decodes multiple NDJSON records split across native transport chunks", async () => {
    const world = await connected()
    const hello = JSON.stringify(helloLine())
    const status = JSON.stringify(statusLine())
    const snapshot = JSON.stringify(snapshotLine(board(3)))
    const statusSplit = Math.floor(status.length / 2)

    world.streams[0].channel.onmessage(
      transportChunk(`${hello}\n${status.slice(0, statusSplit)}`),
    )
    world.streams[0].channel.onmessage(
      transportChunk(`${status.slice(statusSplit)}\n${snapshot}\n`),
    )

    const state = world.client.getState()
    expect(state.status).toBe("ready")
    expect(state.snapshot?.revision).toBe(3)
  })

  test("preserves a UTF-8 code point split across native transport chunks", async () => {
    const world = await connected()
    const title = "Shells 🐚"
    const payload = `${[
      helloLine(),
      statusLine(),
      snapshotLine(board(3, [wireStation({ title })])),
    ]
      .map((line) => JSON.stringify(line))
      .join("\n")}\n`
    const bytes = new TextEncoder().encode(payload)
    const codePointStart = bytes.indexOf(0xf0)

    world.streams[0].channel.onmessage(
      transportBytes(bytes.slice(0, codePointStart + 2)),
    )
    world.streams[0].channel.onmessage(
      transportBytes(bytes.slice(codePointStart + 2)),
    )

    expect(world.client.getState().snapshot?.stations[0].title).toBe(title)
  })

  test("an interrupted final NDJSON record closes as a transient disconnect", async () => {
    const world = await connected()
    world.streams[0].channel.onmessage(
      transportChunk(JSON.stringify(helloLine())),
    )
    world.streams[0].close()

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("daemon-unavailable")
    expect(issue.message).toBeTruthy()
  })

  test("blank transport heartbeats do not advance the logical sequence", async () => {
    const world = await connected()
    world.streams[0].channel.onmessage(transportChunk("\n"))
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].channel.onmessage(transportChunk("\n"))
    world.streams[0].emit(snapshotLine(board(3)))
    expect(world.client.getState().snapshot?.revision).toBe(3)
  })

  test("bounds a pending outer record at 128 KiB", async () => {
    const world = await connected()
    const chunk = transportChunk(" ".repeat(64 * 1024))
    for (let index = 0; index < 3; index += 1) {
      world.streams[0].channel.onmessage(chunk)
    }

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toContain("resource-limit")
  })

  test("drains a maximum-sized complete record before bounding the residual fragment", async () => {
    const world = await connected()
    const maxLineLength = STREAM_RECORD_MAX_BYTES - 1
    const blockLength = 64 * 1024
    const block = transportChunk(" ".repeat(blockLength))
    for (let index = 0; index < 1; index += 1) {
      world.streams[0].channel.onmessage(block)
    }
    world.streams[0].channel.onmessage(
      transportChunk(
        `${" ".repeat(maxLineLength - 4 - blockLength)}null\n`,
      ),
    )

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toContain("a stream line must be an object")
    expect(issue.message).not.toContain("NDJSON buffer limit")
  })

  test("a native close is terminal and duplicate closes are ignored", async () => {
    const world = await connected()
    world.streams[0].channel.onmessage({ kind: "closed" })
    world.streams[0].channel.onmessage({ kind: "closed" })
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))

    expect(issueOf(world.client.getState()).code).toBe("daemon-unavailable")
    expect(world.statuses()).toEqual(["connecting", "unavailable"])
  })

  test("malformed native transport input is terminal", async () => {
    const cases: Array<{ event: unknown; detail: string }> = [
      {
        event: { kind: "surprise" },
        detail: "sent a malformed event",
      },
      {
        event: { kind: "chunk", bytes: [256] },
        detail: "sent a malformed event",
      },
      {
        event: { kind: "chunk", bytes: [0xc3, 0x28] },
        detail: "malformed-transfer",
      },
      {
        event: transportChunk("not JSON\n"),
        detail: "malformed-transfer",
      },
    ]

    for (const { event, detail } of cases) {
      const world = await connected()
      world.streams[0].channel.onmessage(event)
      world.streams[0].emit(helloLine())
      world.streams[0].emit(statusLine())
      world.streams[0].emit(snapshotLine(board(3)))

      const issue = issueOf(world.client.getState())
      expect(issue.code).toBe("protocol-unavailable")
      expect(issue.message).toContain(detail)
    }
  })

  test("a refused wire line condemns the stream before later valid lines", async () => {
    const world = await connected()
    world.streams[0].emit({ ...helloLine(), surprise: true })
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toContain("surprise")
  })

  test("bootstraps, opens the board stream, and lands on the first snapshot", async () => {
    const world = await connected()

    expect(world.commands()).toEqual(["native_bootstrap", "native_board_stream"])
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))

    const state = world.client.getState()
    expect(state.status).toBe("ready")
    expect(state.snapshot?.revision).toBe(3)
    expect(state.snapshot?.stations[0].title).toBe("PR Babysitters")
    expect(state.snapshot?.stations[0].draw).toEqual({ anything: ["opaque"] })
    expect(settingsOf(state)).toEqual(settings)
    expect(world.statuses()).toEqual(["connecting", "ready"])
  })

  test("accepts an older bootstrap with no initial-source metadata", async () => {
    const world = await started()
    expect(world.client.getState().initialSources).toBeUndefined()
  })

  test("carries initial-source metadata through boot, ready, and settings changes", async () => {
    const chosen: TendSettings = { ...settings, appearance: "dark" }
    const world = await connected({
      bootstrap: () => bootstrapPayload({ initialSources }),
      settingsUpdate: () => chosen,
    })
    expect(world.client.getState()).toMatchObject({ status: "connecting", initialSources })

    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))
    expect(world.client.getState()).toMatchObject({ status: "ready", initialSources })

    await world.client.updateSettings(chosen)
    expect(world.client.getState()).toMatchObject({ status: "ready", initialSources, settings: chosen })
  })

  test("incomplete initial-source metadata does not prevent daemon readiness", async () => {
    const incomplete = {
      ...initialSources,
      outcome: { status: "incomplete", detail: "One bundled source could not be copied." },
    }
    const world = await started({ bootstrap: () => bootstrapPayload({ initialSources: incomplete }) })
    expect(world.client.getState()).toMatchObject({ status: "ready", initialSources: incomplete })
  })

  test("a later bootstrap without initial-source metadata clears it", async () => {
    const world = await started({ bootstrap: () => bootstrapPayload({ initialSources }) })
    world.invokeBootstrap = bootstrapPayload
    world.streams[0].close()
    await settle()
    expect(world.client.getState().initialSources).toBeUndefined()
  })

  test.each([
    null,
    undefined,
    { available: [], outcome: { status: "unknown" } },
    { available: [{ name: "", directory: "/safe" }], outcome: { status: "complete" } },
    { available: [{ name: "Unsafe\nname", directory: "/safe" }], outcome: { status: "complete" } },
    { available: [{ name: "Source", directory: "relative/source" }], outcome: { status: "complete" } },
    { available: [{ name: "Source", directory: "/safe/../escape" }], outcome: { status: "complete" } },
    { available: [], outcome: { status: "incomplete", detail: "bad\u0000detail" } },
    { available: [], outcome: { status: "incomplete", detail: undefined } },
    { available: [], outcome: { status: "complete", extra: true } },
    { available: [], outcome: { status: "complete" }, extra: true },
    { available: [], outcome: { status: "complete" }, preparation: undefined },
    { available: [], outcome: { status: "complete" }, preparation: { script: "relative.ts", sourceDirectory: "/safe" } },
    { available: [], outcome: { status: "complete" }, preparation: { script: "/safe/../escape.ts", sourceDirectory: "/safe" } },
    { available: [], outcome: { status: "complete" }, preparation: { script: "/safe/prepare.ts", sourceDirectory: "relative" } },
    { available: [], outcome: { status: "complete" }, preparation: { script: "/safe/prepare.ts", sourceDirectory: "/safe", extra: true } },
  ])("refuses malformed present initial-source metadata %#", async malformed => {
    const world = await connected({ bootstrap: () => bootstrapPayload({ initialSources: malformed }) })
    expect(issueOf(world.client.getState()).code).toBe("protocol-unavailable")
    expect(world.streams).toEqual([])
  })

  test("a first bootstrap the shell refuses is named as the local service and recovers on its own", async () => {
    const world = await connected({ bootstrap: failingFirst(1, shellRefusal) })

    expect(issueOf(world.client.getState())).toEqual({
      code: "daemon-unavailable",
      message: "Tend could not start its local service. Reconnecting…",
    })
    expect(world.recoveryWaits).toEqual([1])
    expect(world.bootstraps()).toBe(2)
    expect(world.streams.length).toBe(1)

    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))
    expect(world.client.getState().status).toBe("ready")
  })

  test("a bootstrap payload carrying an unpromised key is protocol failure, not a daemon fault", async () => {
    const world = await connected({
      bootstrap: () => bootstrapPayload({ surprise: true }),
    })

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toBe(
      "Tend received an invalid response from its native service.",
    )
    expect(world.commands()).toEqual(["native_bootstrap"])
  })

  test("a bootstrap reporting an unavailable daemon publishes its issue and its settings, then keeps reconnecting", async () => {
    const world = await connected({
      bootstrap: failingFirst(3, () =>
        bootstrapPayload({
          daemon: {
            status: "unavailable",
            issue: {
              code: "daemon-unavailable",
              message: "The Tend daemon is unavailable.",
            },
          },
        })),
    })

    const state = world.client.getState()
    expect(issueOf(state)).toEqual({
      code: "daemon-unavailable",
      message: "Tend’s local service could not be reached. Reconnecting…",
    })
    expect(settingsOf(state)).toEqual(settings)
    expect(world.recoveryWaits).toEqual([1, 2, 3])
    expect(world.commands()).toEqual([
      "native_bootstrap",
      "native_bootstrap",
      "native_bootstrap",
      "native_bootstrap",
      "native_board_stream",
    ])
  })

  test("after build skew, the stream's later lines are not heard", async () => {
    const harness = createHarness()
    await harness.client.start()
    await settle()
    const [stream] = harness.streams
    stream.emit(helloLine("9.9.9"))
    await settle()
    const verdict = harness.client.getState()
    expect(verdict.status).toBe("unavailable")
    stream.emit(statusLine())
    stream.emit(snapshotLine(board(1), 2))
    await settle()
    const after = harness.client.getState()
    expect(after.status).toBe("unavailable")
    if (after.status === "unavailable") {
      expect(after.issue.code).toBe("daemon-build-skew")
    }
  })

  test("a hello from a different build is named as skew, and retry bootstraps again", async () => {
    const world = await connected()
    world.streams[0].emit(helloLine("9.9.9"))

    const state = world.client.getState()
    expect(issueOf(state)).toEqual(LOCAL_BUILD_SKEW_ISSUE)
    expect(state.snapshot).toBeUndefined()
    expect(settingsOf(state)).toEqual(settings)

    await world.client.retry()
    await settle()
    expect(world.bootstraps()).toBe(2)
    expect(world.streams.length).toBe(2)
  })

  test("a stream that never opens is retried twice more, then admitted", async () => {
    const world = await connected()

    world.streams[0].fail()
    await settle()
    world.streams[1].fail()
    await settle()
    world.streams[2].fail()
    await settle()

    expect(world.streamRetries).toEqual([1, 2])
    expect(issueOf(world.client.getState())).toEqual(reconnecting)
    expect(world.recoveryWaits).toEqual([1])
    expect(world.streams.length).toBe(4)
  })

  test("a close before any board recovers on its own", async () => {
    const world = await connected()

    world.streams[0].close()
    await settle()

    expect(issueOf(world.client.getState())).toEqual(reconnecting)
    expect(world.recoveryWaits).toEqual([1])
    expect(world.bootstraps()).toBe(2)

    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(4), 2, "s-2"))
    expect(world.client.getState().status).toBe("ready")
  })

  test("a daemon Tend just spawned keeps its readiness grace past the three-start cap", async () => {
    const world = await connected({
      bootstrap: () => bootstrapPayload({ daemon: { status: "spawned" } }),
    })

    let attempt = 0
    while (world.client.getState().status !== "unavailable") {
      if (attempt > 20) throw new Error("the readiness grace never expired")
      world.streams[attempt].fail()
      attempt += 1
      await settle()
    }

    expect(world.streams.length).toBeGreaterThan(3)
    expect(world.streamRetries).toContain(3)
    expect(issueOf(world.client.getState()).code).toBe("daemon-unavailable")
  })

  test("a stream that dies after a board recovers silently, and a new board resets the count", async () => {
    const world = await started()
    expect(world.client.getState().status).toBe("ready")

    world.streams[0].close()
    await settle()

    expect(world.recoveryWaits).toEqual([1])
    expect(world.bootstraps()).toBe(2)
    expect(world.streams.length).toBe(2)
    expect(world.statuses()).toEqual(["connecting", "ready"])
    expect(world.client.getState().status).toBe("ready")

    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(4), 2, "s-2"))
    expect(world.client.getState().snapshot?.revision).toBe(4)

    world.streams[1].close()
    await settle()
    expect(world.recoveryWaits).toEqual([1, 1])
  })

  test("a stream cut mid-record after a board uses automatic recovery", async () => {
    const world = await started()
    world.streams[0].channel.onmessage(transportChunk('{"protocolVersion":1'))
    world.streams[0].close()
    await settle()
    expect(world.recoveryWaits).toEqual([1])
    expect(world.client.getState().snapshot?.revision).toBe(3)
    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(4), 2, "s-2"))
    expect(world.client.getState().status).toBe("ready")
    expect(world.client.getState().snapshot?.revision).toBe(4)
  })

  test("a stream that dies over and over says it is reconnecting after two silent recoveries", async () => {
    const world = await started()

    world.streams[0].close()
    await settle()
    expect(world.client.getState().status).toBe("ready")

    world.streams[1].close()
    await settle()
    expect(world.client.getState().status).toBe("ready")

    world.streams[2].close()
    await settle()

    expect(world.recoveryWaits).toEqual([1, 2, 3])
    expect(world.bootstraps()).toBe(4)
    const state = world.client.getState()
    expect(issueOf(state)).toEqual(reconnecting)
    expect(state.snapshot?.revision).toBe(3)
  })

  test("recovery keeps going past two failed attempts and reaches ready", async () => {
    const world = await started()
    world.invokeBootstrap = failingFirst(3, shellRefusal)

    world.streams[0].close()
    await settle()

    expect(world.recoveryWaits).toEqual([1, 2, 3, 4])
    expect(world.bootstraps()).toBe(5)
    expect(issueOf(world.client.getState())).toEqual(reconnecting)

    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(4), 2, "s-2"))
    expect(world.client.getState().status).toBe("ready")
    expect(world.client.getState().snapshot?.revision).toBe(4)
  })

  test("retry during a recovery wait bootstraps now instead of waiting out the backoff", async () => {
    let endWait = () => {}
    const world = await connected({
      bootstrap: failingFirst(1, shellRefusal),
      waitBeforeConnectionRecovery: () =>
        new Promise<void>((resolve) => {
          endWait = resolve
        }),
    })
    expect(world.recoveryWaits).toEqual([1])
    expect(world.bootstraps()).toBe(1)

    await world.client.retry()
    await settle()
    expect(world.calls.filter((call) => call.command === "native_bootstrap").map((call) => call.args)).toEqual([
      undefined,
      { retry: true },
    ])
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(3)))
    expect(world.client.getState().status).toBe("ready")

    endWait()
    await settle()
    expect(world.bootstraps()).toBe(2)
    expect(world.client.getState().status).toBe("ready")
  })

  test("a refused line mid-stream names the detail and keeps the last board", async () => {
    const world = await started()
    world.streams[0].emit(
      snapshotLine(board(4, [wireStation({ surprise: true })]), 3),
    )

    const state = world.client.getState()
    const issue = issueOf(state)
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toContain("surprise")
    expect(issue.message).toContain("Retry to reconnect")
    expect(state.snapshot?.revision).toBe(3)
    expect(settingsOf(state)).toEqual(settings)
  })

  test("a sequence gap is a protocol failure", async () => {
    const world = await connected()
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(snapshotLine(board(1), 5))

    const issue = issueOf(world.client.getState())
    expect(issue.code).toBe("protocol-unavailable")
    expect(issue.message).toContain("skipped from 2 to 5")
  })

  test.each(["light", "dark", "system"] as const)("updating %s settings saves them through the shell and publishes what came back", async appearance => {
    const saved: TendSettings = {
      ...settings,
      appearance,
    }
    const world = await started({ settingsUpdate: () => saved })

    await world.client.updateSettings(saved)

    expect(world.calls.at(-1)).toEqual({
      command: "native_settings_update",
      args: { settings: saved },
    })
    const state = world.client.getState()
    expect(state.status).toBe("ready")
    expect(settingsOf(state)).toEqual(saved)
    expect(state.snapshot?.revision).toBe(3)
  })

  test.each(["auto", "System", null, true])("native settings refuse an invalid appearance %s", async appearance => {
    const world = await started({ settingsUpdate: () => ({ ...settings, appearance }) })
    await expect(world.client.updateSettings(settings)).rejects.toThrow(
      "Tend received an invalid response from its native settings service.",
    )
    expect(settingsOf(world.client.getState())).toEqual(settings)
  })

  test.each(["dark", "system"] as const)("the next board tick keeps the chosen %s preference", async appearance => {
    const chosen: TendSettings = { ...settings, appearance }
    const world = await started({ settingsUpdate: () => chosen })

    await world.client.updateSettings(chosen)
    expect(settingsOf(world.client.getState()).appearance).toBe(appearance)

    world.streams[0].emit(snapshotLine(board(4), 3))
    await settle()

    const state = world.client.getState()
    expect(state.snapshot?.revision).toBe(4)
    expect(settingsOf(state)).toEqual(chosen)
  })

  test("a stream that dies after a settings change reports it against the new settings", async () => {
    const chosen: TendSettings = { ...settings, appearance: "dark" }
    const world = await started({ settingsUpdate: () => chosen })

    await world.client.updateSettings(chosen)
    world.streams[0].close()
    await settle()

    expect(settingsOf(world.client.getState()).appearance).toBe("dark")
  })

  test("a legacy station order key from the shell is tolerated and dropped", async () => {
    const world = await started({
      settingsUpdate: () => ({ ...settings, stationOrder: "directory" }),
    })

    await world.client.updateSettings(settings)

    expect(settingsOf(world.client.getState())).toEqual(settings)
  })

  test("a heartbeat set by hand in the shell's file is tolerated and dropped from the form", async () => {
    const world = await started({
      settingsUpdate: () => ({ ...settings, heartbeat: { intervalMs: 10_000, missesBeforeDead: 5 } }),
    })

    await world.client.updateSettings(settings)

    expect(settingsOf(world.client.getState())).toEqual(settings)
  })

  test("carry roots set by hand in the shell's file are tolerated and dropped from the form", async () => {
    const world = await started({
      settingsUpdate: () => ({ ...settings, carryRoots: ["/Users/me/setup"] }),
    })

    await world.client.updateSettings(settings)

    expect(settingsOf(world.client.getState())).toEqual(settings)
  })

  test("refreshing settings reads them from the shell and publishes them", async () => {
    const world = createHarness()

    expect(await world.client.refreshSettings()).toEqual(settings)
    expect(world.commands()).toEqual(["native_settings_get"])
    expect(settingsOf(world.client.getState())).toEqual(settings)
  })
})

describe("the native conversation bridge", () => {
  test("delivers a bounded conversation page across framed native chunks", async () => {
    const world = createHarness()
    const lines: TendChatStreamLine[] = []
    let closed = 0
    const stop = world.client.chat.subscribe("sess-large", {
      onLine: (line) => lines.push(line),
      onClosed: () => { closed += 1 },
    })
    await settle()
    const stream = world.streams[0]!
    stream.emit({ ...helloLine(), epoch: 1 })
    const state = { messages: [{ role: "assistant", content: [{ type: "text", text: "x".repeat(192 * 1024) }] }] }
    const bytes = await encodeFiniteObject({ ...envelope("s-1", 1), type: "snapshot", state }, { transferId: () => "native-transfer" })
    for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
      stream.channel.onmessage(transportBytes(bytes.subarray(offset, offset + 64 * 1024)))
    }
    await settle()
    expect(closed).toBe(0)
    expect(lines).toEqual([{ kind: "hello", epoch: 1 }, { kind: "snapshot", state }])
    stop()
    await settle()
  })

  test("registration completes before an immediate stop may overtake stream start", async () => {
    const world = createHarness()
    const stop = world.client.chat.subscribe("sess-left", {
      onLine: () => {},
      onClosed: () => {},
    })

    stop()
    await settle()

    expect(
      world.calls
        .filter((call) => call.command.startsWith("native_conversation_stream"))
        .map((call) => call.command),
    ).toEqual([
      "native_conversation_stream_register",
      "native_conversation_stream",
      "native_conversation_stream_stop",
    ])
  })

  test("two subscriptions own distinct native slots and stop only themselves", async () => {
    const world = createHarness()
    const stopLeft = world.client.chat.subscribe("sess-left", {
      onLine: () => {},
      onClosed: () => {},
    })
    const stopRight = world.client.chat.subscribe("sess-right", {
      onLine: () => {},
      onClosed: () => {},
    })
    await settle()

    const starts = world.calls.filter(
      (call) => call.command === "native_conversation_stream",
    )
    expect(starts).toHaveLength(2)
    const leftId = starts[0]!.args?.streamId
    const rightId = starts[1]!.args?.streamId
    expect(leftId).toEqual(expect.any(String))
    expect(rightId).toEqual(expect.any(String))
    expect(leftId).not.toBe(rightId)

    stopLeft()
    stopRight()
    await settle()
    expect(
      world.calls
        .filter((call) => call.command === "native_conversation_stream_stop")
        .map((call) => call.args),
    ).toEqual([{ streamId: leftId }, { streamId: rightId }])
  })
})

describe("the tauri attachment port", () => {
  const failed: TendAttachmentEvent = {
    kind: "failed",
    issue: {
      code: "attachment-unavailable",
      message: "The Tend session attachment is unavailable.",
    },
  }

  const attachTo = async (world: ReturnType<typeof createHarness>) => {
    const events: TendAttachmentEvent[] = []
    await world.client.attachment.attach({
      attachmentId: "sess-15",
      rows: 30,
      cols: 100,
      onEvent: (event) => events.push(event),
    })
    return events
  }

  test("attach asks the daemon for the command, then hands exactly that argv to the PTY", async () => {
    const world = createHarness()
    const events = await attachTo(world)

    const rpcCall = world.calls.find(
      (call) => call.command === "native_daemon_request",
    )
    expect(
      (rpcCall?.args as { request: { path: string } }).request.path,
    ).toBe("/v1/rpc/sessions.attach")
    expect(world.calls.at(-1)?.command).toBe("native_attachment_attach")
    expect(world.calls.at(-1)?.args).toMatchObject({
      attachmentId: "sess-15",
      argv: ["fake", "attach", "sess-15"],
      rows: 30,
      cols: 100,
    })

    world.attachmentChannels[0].onmessage({ kind: "chunk", bytes: [104, 105] })
    world.attachmentChannels[0].onmessage({ kind: "closed" })

    expect(events).toEqual([
      { kind: "chunk", bytes: [104, 105] },
      { kind: "closed" },
    ])
  })

  test("anything else off the channel is one failure sentence, never native detail", async () => {
    const world = createHarness()
    const events = await attachTo(world)

    world.attachmentChannels[0].onmessage("EPIPE: broken pipe")
    world.attachmentChannels[0].onmessage({ kind: "chunk", bytes: [-1] })
    world.attachmentChannels[0].onmessage({ kind: "closed", extra: true })

    expect(events).toEqual([failed, failed, failed])
  })

  test("a daemon that refuses the attach command speaks its own refusal", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 400,
        body: { error: { message: "The session does not exist." } },
      }),
    })
    const events = await attachTo(world)
    expect(events).toEqual([
      {
        kind: "failed",
        issue: {
          code: "attachment-unavailable",
          message: "The session does not exist.",
        },
      },
    ])
  })

  test("an attach the shell refuses surfaces as the same failure, not a rejection", async () => {
    const world = createHarness({
      attach: () => {
        throw new Error("no pty for that session")
      },
    })

    const events = await attachTo(world)

    expect(events).toEqual([failed])
  })

  test("write, resize, and detach pass their arguments through", async () => {
    const world = createHarness()

    await world.client.attachment.write("sess-15", [104, 105])
    await world.client.attachment.resize("sess-15", 32, 112)
    await world.client.attachment.detach("sess-15")

    expect(world.commands()).toEqual([
      "native_attachment_write",
      "native_attachment_resize",
      "native_attachment_detach",
    ])
    expect(world.calls.map((call) => call.args)).toEqual([
      { attachmentId: "sess-15", bytes: [104, 105] },
      { attachmentId: "sess-15", rows: 32, cols: 112 },
      { attachmentId: "sess-15" },
    ])
  })
})

const pinnedWorld = async (options: HarnessOptions) => {
  const world = await connected(options)
  world.streams[0].emit(helloLine())
  world.streams[0].emit(statusLine())
  world.streams[0].emit(snapshotLine({
    ...board(3, [wireStation(), wireStation({ id: "workers", title: "Workers", sessions: [] }), wireStation({ id: "prs", title: "PRs", sessions: [] }), wireStation({ id: "spoof", title: "Spoof", sessions: [] }), wireStation({ id: "twin", title: "Twin", sessions: [] })]),
    machinePins: [
      { stationId: "pr-babysitters", machineId: "local", isThisMachine: true, pinned: "local", declared: null },
      { stationId: "workers", machineId: "brian@dev-brian", isThisMachine: false, pinned: "dev-brian", declared: null },
      { stationId: "prs", machineId: "brian@dev-brian", isThisMachine: false, pinned: "dev-brian", declared: null },
      { stationId: "spoof", machineId: "brian@local.internal", isThisMachine: false, pinned: "local", declared: null },
      { stationId: "twin", machineId: "root@dev-brian", isThisMachine: false, pinned: "dev-brian", declared: null },
    ],
  }))
  await settle()
  return world
}

describe("the view bundle read", () => {
  test("fetches the snapshot's href as a bodiless GET and answers the source", async () => {
    const world = await pinnedWorld({
      daemonRequest: () => ({ status: 200, rawBody: "export default 1" }),
    })

    const source = await world.client.fetchViewBundle(
      "/v1/views/pr-babysitters/abc123",
    )

    expect(source).toBe("export default 1")
    expect(world.calls.find(call => call.command === "native_daemon_request")?.args).toEqual({
      request: { method: "GET", path: "/v1/views/pr-babysitters/abc123" },
    })
  })

  test("a bundle the daemon no longer serves is named as stale, not as a dead daemon", async () => {
    const world = await pinnedWorld({
      daemonRequest: () => ({ status: 404, rawBody: "" }),
    })

    expect(
      world.client.fetchViewBundle("/v1/views/pr-babysitters/gone"),
    ).rejects.toThrow(
      "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
    )
  })

  test("a bridge that cannot be reached keeps the retry sentence", async () => {
    const world = createHarness()
    const invoke: NativeInvoke = () =>
      Promise.reject(new Error("connection refused"))
    const client = createTauriTendClient(invoke, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => "inv" })
    void world

    expect(client.isolatedViews!.fetchBundle("/v1/views/a/b")).rejects.toThrow(
      "Tend’s local service could not be reached. Retry to reconnect.",
    )
  })

  test("a peer's view is never imported into the desktop webview; it runs only in the isolated frame", async () => {
    const world = await pinnedWorld({
      daemonRequest: () => ({ status: 200, rawBody: "export default 1" }),
    })
    const isolated = world.client.isolatedViews!
    expect(isolated.frameUrl).toBe("/isolated-view.html")
    expect(isolated.runsIsolated("pr-babysitters")).toBe(false)
    expect(isolated.runsIsolated("workers")).toBe(true)
    expect(isolated.runsIsolated("prs")).toBe(true)
    expect(isolated.runsIsolated("unknown")).toBe(true)
    await expect(world.client.fetchViewBundle("/v1/views/workers/abc123")).rejects.toThrow("A view from another machine runs only in an isolated frame.")
    await expect(world.client.fetchViewBundle("/v1/views/unknown/abc123")).rejects.toThrow("A view from another machine runs only in an isolated frame.")
    expect(await isolated.fetchBundle("/v1/views/workers/abc123")).toBe("export default 1")
    expect(isolated.sharesMachine("workers", "prs")).toBe(true)
    expect(isolated.sharesMachine("workers", "pr-babysitters")).toBe(false)
    expect(isolated.sharesMachine("workers", "unknown")).toBe(false)
  })

  test("which machine holds a station is read from its machine id and own-machine mark, never from a display label", async () => {
    const world = await pinnedWorld({ daemonRequest: () => ({ status: 200, rawBody: "export default 1" }) })
    const isolated = world.client.isolatedViews!
    expect(isolated.runsIsolated("spoof")).toBe(true)
    await expect(world.client.fetchViewBundle("/v1/views/spoof/abc123")).rejects.toThrow("A view from another machine runs only in an isolated frame.")
    expect(isolated.sharesMachine("workers", "twin")).toBe(false)
    expect(isolated.sharesMachine("spoof", "pr-babysitters")).toBe(false)
  })
})

describe("the action dispatcher", () => {
  test("dispatch rides the station's own action route and answers the JSON", async () => {
    const world = createHarness({
      daemonRequest: () => ({ status: 200, body: { sessionId: "sess-9" } }),
    })

    const answer = await world.client.dispatchAction(
      "pr-babysitters",
      "babysit-pr",
      { url: "https://example.test/pr/15" },
    )

    expect(answer).toEqual({ sessionId: "sess-9" })
    const request = (
      world.calls[0]?.args as { request: { path: string; body: number[] } }
    ).request
    expect(request.path).toBe("/v1/rpc/actions.pr-babysitters.babysit-pr")
    expect(JSON.parse(new TextDecoder().decode(Uint8Array.from(request.body)))).toEqual({
      url: "https://example.test/pr/15",
      invocationId: "inv-1",
    })
  })

  test("a refusal rejects with the daemon's own sentence", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 400,
        body: { error: { message: "The action needs its url." } },
      }),
    })

    expect(
      world.client.dispatchAction("pr-babysitters", "babysit-pr", {}),
    ).rejects.toThrow("The action needs its url.")
  })

  test("a rename another rename moved past rejects with the identity that stands", async () => {
    const { isIdentityRevisionMoved } = await import("../../../packages/tend/src/identity-revision")
    const current = { identityRevision: 3, displayName: "Theirs", subtitle: null, refs: [] }
    const world = createHarness({
      daemonRequest: () => ({ status: 400, body: { error: { code: "identity-revision-moved", message: "moved", moved: { sessionId: "s1", expected: 2, current } } } }),
    })
    const refusal = await world.client.sessions.rename("s1", { displayName: "Mine", expectedIdentityRevision: 2 }).then(() => undefined, (failure: unknown) => failure)
    expect(isIdentityRevisionMoved(refusal) ? refusal.current : refusal).toEqual(current)
  })

  test("a read finds a machine away transient, under its code or as a 500; a plain refusal is not", async () => {
    const away = 'The machine "dev-brian" is unreachable.'
    const failureOf = (status: number, error: object) =>
      createHarness({ daemonRequest: () => ({ status, body: { error } }) })
        .client.stationHistory("pr-babysitters")
        .then(() => undefined, (failure: unknown) => failure)
    const coded = await failureOf(400, { code: "machine-unavailable", message: away })
    expect(isTransientFailure(coded)).toBe(true)
    expect((coded as Error).message).toBe(away)
    expect(isTransientFailure(await failureOf(500, { message: away }))).toBe(true)
    expect(isTransientFailure(await failureOf(400, { message: "The action needs its url." }))).toBe(false)
  })
})

describe("the mail routes", () => {
  test("send rides sessions.send with the id, the body, the delivery and when now, and nothing else", async () => {
    const world = createHarness({ daemonRequest: () => ({ status: 200, body: {} }) })

    await world.client.sessions.send("sess-15", "use the 3px ring", "queue")

    const request = (
      world.calls[0]?.args as { request: { path: string; body: number[] } }
    ).request
    expect(request.path).toBe("/v1/rpc/sessions.send")
    expect(
      JSON.parse(new TextDecoder().decode(Uint8Array.from(request.body))),
    ).toEqual({ id: "sess-15", body: "use the 3px ring", delivery: "queue", when: "now", invocationId: "inv-1", requestId: "inv-1" })
  })

  test("messages rides the read with its cursor and decodes the page", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 200,
        body: {
          messages: [
            {
              id: "msg-2",
              revision: 2,
              from: { kind: "agent", sessionId: "sess-15" },
              body: "on it",
              createdAt: "2026-08-12T09:00:00.000Z",
              meta: { delivery: "queue" },
            },
          ],
          nextRevision: 2,
        },
      }),
    })

    const page = await world.client.sessions.messages("sess-15", 1)

    const request = (
      world.calls[0]?.args as { request: { path: string; body: number[] } }
    ).request
    expect(request.path).toBe("/v1/rpc/sessions.messages")
    expect(
      JSON.parse(new TextDecoder().decode(Uint8Array.from(request.body))),
    ).toEqual({ id: "sess-15", afterRevision: 1 })
    expect(page).toEqual({
      messages: [
        {
          id: "msg-2",
          revision: 2,
          from: { kind: "agent", sessionId: "sess-15" },
          body: "on it",
          createdAt: "2026-08-12T09:00:00.000Z",
          meta: { delivery: "queue" },
        },
      ],
      nextRevision: 2,
    })
  })

  test("an author nobody can name is a malformed page, not a rendered guess", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 200,
        body: {
          messages: [
            {
              id: "msg-2",
              revision: 2,
              from: { kind: "agent" },
              body: "on it",
              createdAt: "2026-08-12T09:00:00.000Z",
            },
          ],
          nextRevision: 2,
        },
      }),
    })

    expect(world.client.sessions.messages("sess-15", 0)).rejects.toThrow(
      "The daemon answered a malformed mailbox page.",
    )
  })

  test("a refusal rejects with the daemon's own sentence", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 400,
        body: { error: { message: "A message needs a body." } },
      }),
    })

    expect(world.client.sessions.send("sess-15", "", "queue")).rejects.toThrow(
      "A message needs a body.",
    )
  })
})

describe("explicit reload", () => {
  test("abort releases a hung native reload call without starting a replay", async () => {
    let calls = 0
    const world = await started({
      daemonRequest: async () => {
        calls += 1
        return new Promise(() => {})
      },
    })
    const controller = new AbortController()
    const reloading = world.client.reloadStation(
      "pr-babysitters",
      controller.signal,
    )
    await settle()

    controller.abort()

    await expect(reloading).rejects.toEqual(
      expect.objectContaining({ name: "AbortError" }),
    )
    expect(calls).toBe(1)
    expect(world.streams).toHaveLength(1)
  })

  test("an ambiguous post-write outcome reconnects and replays one stable invocation id", async () => {
    const bodies: Array<Record<string, unknown>> = []
    const world = await started({
      daemonRequest: (request) => {
        const body = JSON.parse(
          new TextDecoder().decode(Uint8Array.from(request.body ?? [])),
        ) as Record<string, unknown>
        bodies.push(body)
        if (bodies.filter((body) => body.retainAnswer === true).length === 1) {
          throw new Error("the committed response was lost")
        }
        return {
          status: 200,
          body: { fingerprint: "ready-replayed", revision: 5 },
        }
      },
    })

    const reloading = world.client.reloadStation(
      "pr-babysitters",
    )
    await settle()
    expect(bodies).toHaveLength(1)
    expect(world.statuses()).toContain("unavailable")
    expect(world.streams).toHaveLength(2)

    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(2), 2, "s-2"))

    await expect(reloading).resolves.toEqual({
      fingerprint: "ready-replayed",
      revision: 5,
    })
    expect(bodies).toHaveLength(3)
    expect(bodies[0]).toEqual(bodies[1])
    expect(bodies[0]?.stationId).toBe("pr-babysitters")
    expect(Object.keys(bodies[0]!)).not.toContain("expectedFingerprint")
    expect(bodies[0]?.retainAnswer).toBe(true)
    expect(typeof bodies[0]?.invocationId).toBe("string")
    expect(bodies[2]).toEqual({
      stationId: "pr-babysitters",
      invocationId: bodies[0]?.invocationId,
      acknowledgeAnswer: true,
    })
  })

  test("a malformed success remains ambiguous and abort cleans up its replay wait", async () => {
    const bodies: Array<Record<string, unknown>> = []
    const world = await started({
      daemonRequest: (request) => {
        bodies.push(
          JSON.parse(
            new TextDecoder().decode(Uint8Array.from(request.body ?? [])),
          ) as Record<string, unknown>,
        )
        return { status: 200, rawBody: "{" }
      },
    })
    const controller = new AbortController()
    const reloading = world.client.reloadStation(
      "pr-babysitters",
      controller.signal,
    )
    await settle()
    expect(world.streams).toHaveLength(2)

    controller.abort()
    await expect(reloading).rejects.toEqual(
      expect.objectContaining({ name: "AbortError" }),
    )
    world.streams[1].emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams[1].emit(statusLine("s-2"))
    world.streams[1].emit(snapshotLine(board(5), 2, "s-2"))
    await settle()
    expect(bodies).toHaveLength(1)
  })

  test("a definitive reload refusal does not reconnect or replay", async () => {
    const bodies: Array<Record<string, unknown>> = []
    const world = await started({
      daemonRequest: (request) => {
        bodies.push(
          JSON.parse(
            new TextDecoder().decode(Uint8Array.from(request.body ?? [])),
          ) as Record<string, unknown>,
        )
        return {
          status: 400,
          body: { error: { message: "There is no passing version ready." } },
        }
      },
    })

    await expect(
      world.client.reloadStation("pr-babysitters"),
    ).rejects.toThrow("There is no passing version ready.")
    await settle()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toEqual({
      stationId: "pr-babysitters",
      invocationId: bodies[0]?.invocationId,
      acknowledgeAnswer: true,
    })
    expect(world.streams).toHaveLength(1)
  })

  test("each logical reload starts with a fresh invocation id", async () => {
    const ids: string[] = []
    const world = await started({
      daemonRequest: (request) => {
        const body = JSON.parse(
          new TextDecoder().decode(Uint8Array.from(request.body ?? [])),
        ) as Record<string, unknown>
        ids.push(body.invocationId as string)
        return {
          status: 200,
          body: { fingerprint: "ready-current", revision: 3 },
        }
      },
    })

    await world.client.reloadStation("pr-babysitters")
    await world.client.reloadStation("pr-babysitters")
    await settle()

    expect(ids).toHaveLength(4)
    expect(ids[0]).toBe(ids[1])
    expect(ids[2]).toBe(ids[3])
    expect(ids[0]).not.toBe(ids[2])
  })

  test("a committed reload is complete before a later ordinary stream loss", async () => {
    const world = await started({
      daemonRequest: () => ({
        status: 200,
        body: { fingerprint: "ready-reconnect", revision: 5 },
      }),
    })
    await expect(
      world.client.reloadStation("pr-babysitters"),
    ).resolves.toEqual({
      fingerprint: "ready-reconnect",
      revision: 5,
    })

    world.streams[0].close()
    await settle()
    world.streams[1].close()
    await settle()
    world.streams[2].close()
    await settle()

    expect(issueOf(world.client.getState())).toEqual(reconnecting)
  })

  test("host.reload returns its committed receipt without comparing source and board revisions", async () => {
    const world = await connected({
      daemonRequest: () => ({
        status: 200,
        body: { fingerprint: "ready456", revision: 40 },
      }),
    })
    world.streams[0].emit(helloLine())
    world.streams[0].emit(statusLine())
    world.streams[0].emit(
      snapshotLine(
        board(3, [
          wireStation(),
        ]),
      ),
    )

    let receipt: unknown
    const reloading = world.client.reloadStation(
      "pr-babysitters",
    )
    void reloading.then((result) => {
      receipt = result
    })
    await settle()
    expect(receipt).toEqual({
      fingerprint: "ready456",
      revision: 40,
    })
    const requests = world.calls
      .filter((call) => call.command === "native_daemon_request")
      .map((call) => call.args as { request: { path: string; body: number[] } })
    expect(requests).toHaveLength(2)
    expect(requests[0]!.request.path).toBe("/v1/rpc/host.reload")
    expect(
      JSON.parse(
        new TextDecoder().decode(Uint8Array.from(requests[0]!.request.body)),
      ),
    ).toEqual({
      stationId: "pr-babysitters",
      invocationId: expect.any(String),
      retainAnswer: true,
    })
    expect(
      JSON.parse(
        new TextDecoder().decode(Uint8Array.from(requests[1]!.request.body)),
      ),
    ).toEqual({
      stationId: "pr-babysitters",
      invocationId: expect.any(String),
      acknowledgeAnswer: true,
    })

    await expect(reloading).resolves.toEqual({
      fingerprint: "ready456",
      revision: 40,
    })
  })
})

describe("the explicit diagnostic carrier", () => {
  const PARENT_A = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
  const PARENT_B = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00"
  const parentOf = (traceparent: string) => ({ schemaVersion: 1, traceparent })
  const body = { id: "sess-15", displayName: "PR #15 — rebased", subtitle: null }
  const answered = { ok: true }

  interface BridgeRequest {
    readonly method?: string
    readonly path: string
    readonly body?: number[]
    readonly diagnostics?: unknown
  }

  const bridgeRequests = (world: ReturnType<typeof createHarness>) =>
    world.calls
      .filter((call) => call.command === "native_daemon_request")
      .map((call) => (call.args as { request: BridgeRequest }).request)

  const bodyOf = (request: BridgeRequest): unknown =>
    JSON.parse(new TextDecoder().decode(Uint8Array.from(request.body ?? [])))

  test("a 500 that carries the daemon's sentence rejects with it; a bodyless 500 stays the native-service shrug", async () => {
    const spoken = createHarness({
      daemonRequest: () => ({ status: 500, body: { error: { message: 'The machine "brian@dev.internal" is unreachable.' } } }),
    })
    await expect(callProcedure(spoken.invoke, "sessions.prompt", body, testClock({ startsAt: 0 }).timers)).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
    const mute = createHarness({ daemonRequest: () => ({ status: 500, rawBody: "" }) })
    await expect(callProcedure(mute.invoke, "sessions.prompt", body, testClock({ startsAt: 0 }).timers)).rejects.toThrow("Tend received an invalid response from its native service.")
  })

  test("a supplied parent rides as the outer request's own member, and the body is byte-identical without one", async () => {
    const world = createHarness({
      daemonRequest: () => ({ status: 200, body: answered }),
    })

    await expect(
      callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A)),
    ).resolves.toEqual(answered)
    await expect(
      callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers),
    ).resolves.toEqual(answered)

    const [carried, bare] = bridgeRequests(world)
    expect(Object.keys(carried!)).toEqual(["method", "path", "body", "diagnostics"])
    expect(carried!.method).toBe("POST")
    expect(carried!.path).toBe("/v1/rpc/sessions.rename")
    expect(carried!.diagnostics).toEqual({ schemaVersion: 1, traceparent: PARENT_A })
    expect(bodyOf(carried!)).toEqual(body)
    expect(Object.keys(bare!)).toEqual(["method", "path", "body"])
    expect(bare!.body).toEqual(carried!.body)
  })

  test("absent, malformed, unsupported and oversized parents are omitted, never refused", async () => {
    const cases: Array<{ label: string; diagnostics: unknown }> = [
      { label: "no parent at all", diagnostics: undefined },
      { label: "a bare traceparent string", diagnostics: PARENT_A },
      { label: "a missing schema version", diagnostics: { traceparent: PARENT_A } },
      {
        label: "an unpromised key",
        diagnostics: { ...parentOf(PARENT_A), sampled: true },
      },
      {
        label: "an unsupported schema version",
        diagnostics: { schemaVersion: 2, traceparent: PARENT_A },
      },
      {
        label: "an all-zero trace id",
        diagnostics: parentOf(`00-${"0".repeat(32)}-00f067aa0ba902b7-01`),
      },
      {
        label: "an over-budget parent",
        diagnostics: parentOf(`${PARENT_A}${"0".repeat(256)}`),
      },
    ]
    const world = createHarness({
      daemonRequest: () => ({ status: 200, body: answered }),
    })

    for (const { diagnostics } of cases) {
      await expect(
        callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, diagnostics),
      ).resolves.toEqual(answered)
    }

    const requests = bridgeRequests(world)
    expect(requests).toHaveLength(cases.length)
    for (const [index, request] of requests.entries()) {
      expect({ label: cases[index]!.label, keys: Object.keys(request) }).toEqual({
        label: cases[index]!.label,
        keys: ["method", "path", "body"],
      })
      expect(bodyOf(request)).toEqual(body)
    }
  })

  test("a parent whose accessor or proxy throws is isolated: the call proceeds without it", async () => {
    const world = createHarness({
      daemonRequest: () => ({ status: 200, body: answered }),
    })
    const throwingAccessor = {
      schemaVersion: 1,
      get traceparent(): string {
        throw new Error("the parent could not be read")
      },
    }
    const throwingProxy = new Proxy(parentOf(PARENT_A), {
      ownKeys: () => {
        throw new Error("the parent refused enumeration")
      },
    })

    await expect(
      callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, throwingAccessor),
    ).resolves.toEqual(answered)
    await expect(
      callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, throwingProxy),
    ).resolves.toEqual(answered)

    const requests = bridgeRequests(world)
    expect(requests).toHaveLength(2)
    for (const request of requests) {
      expect(Object.keys(request)).toEqual(["method", "path", "body"])
      expect(bodyOf(request)).toEqual(body)
    }
  })

  test("what rides is a fresh closed copy: the caller's object is neither kept nor changed", async () => {
    const world = createHarness({
      daemonRequest: () => ({ status: 200, body: answered }),
    })
    const supplied: { schemaVersion: number; traceparent: string } =
      parentOf(PARENT_A)

    await callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, supplied)

    const carried = bridgeRequests(world)[0]!.diagnostics as Record<string, unknown>
    expect(carried).not.toBe(supplied)
    expect(Object.keys(carried)).toEqual(["schemaVersion", "traceparent"])
    expect(supplied).toEqual({ schemaVersion: 1, traceparent: PARENT_A })
    supplied.traceparent = PARENT_B
    expect(carried).toEqual({ schemaVersion: 1, traceparent: PARENT_A })
  })

  test("two parents in flight at once each stay with their own request and answer", async () => {
    const pending: Array<(answer: { status: number; body?: unknown }) => void> = []
    const world = createHarness({
      daemonRequest: () =>
        new Promise<{ status: number; body?: unknown }>((resolve) => {
          pending.push(resolve)
        }),
    })

    const left = callProcedure(
      world.invoke,
      "sessions.rename",
      { id: "sess-left" }, testClock({ startsAt: 0 }).timers,
      parentOf(PARENT_A),
    )
    const right = callProcedure(
      world.invoke,
      "sessions.rename",
      { id: "sess-right" }, testClock({ startsAt: 0 }).timers,
      parentOf(PARENT_B),
    )
    await settle()
    expect(pending).toHaveLength(2)
    pending[1]!({ status: 200, body: { renamed: "sess-right" } })
    pending[0]!({ status: 200, body: { renamed: "sess-left" } })

    await expect(right).resolves.toEqual({ renamed: "sess-right" })
    await expect(left).resolves.toEqual({ renamed: "sess-left" })
    const [first, second] = bridgeRequests(world)
    expect(bodyOf(first!)).toEqual({ id: "sess-left" })
    expect(first!.diagnostics).toEqual(parentOf(PARENT_A))
    expect(bodyOf(second!)).toEqual({ id: "sess-right" })
    expect(second!.diagnostics).toEqual(parentOf(PARENT_B))
  })

  test("a later call without a parent, ordinary client verbs, reload and non-unary commands carry none", async () => {
    const world = await started({
      daemonRequest: (request) =>
        request.path === "/v1/rpc/host.reload"
          ? { status: 200, body: { fingerprint: "ready456", revision: 4 } }
          : { status: 200, body: {} },
    })

    await callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A))
    await callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers)
    await world.client.sessions.send("sess-15", "use the 3px ring", "queue")
    await world.client.reloadStation("pr-babysitters")
    await settle()

    const requests = bridgeRequests(world)
    expect(requests.map((request) => request.path)).toEqual([
      "/v1/rpc/sessions.rename",
      "/v1/rpc/sessions.rename",
      "/v1/rpc/sessions.send",
      "/v1/rpc/host.reload",
      "/v1/rpc/host.reload",
    ])
    expect(requests.map((request) => "diagnostics" in request)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
    const otherCommands = world.calls.filter(
      (call) => call.command !== "native_daemon_request",
    )
    expect(otherCommands.map((call) => call.command)).toEqual([
      "native_bootstrap",
      "native_board_stream",
    ])
    for (const call of otherCommands) {
      expect(Object.keys(call.args ?? {})).not.toContain("diagnostics")
    }
  })

  test("a body that cannot be serialized fails as before and never reaches the bridge", async () => {
    const world = createHarness()
    const unreadable = {
      get id(): string {
        throw new Error("the body could not be read")
      },
    }

    await expect(
      callProcedure(world.invoke, "sessions.rename", unreadable, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A)),
    ).rejects.toThrow("the body could not be read")
    expect(world.calls).toEqual([])
  })

  test("a refusal keeps the daemon's own sentence and is not retried without the parent", async () => {
    const world = createHarness({
      daemonRequest: () => ({
        status: 400,
        body: { error: { message: "The session does not exist." } },
      }),
    })

    await expect(
      callProcedure(world.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A)),
    ).rejects.toThrow("The session does not exist.")

    const requests = bridgeRequests(world)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.diagnostics).toEqual(parentOf(PARENT_A))
  })

  test("native ambiguity keeps its sentences and is not retried without the parent", async () => {
    const malformed = createHarness({
      daemonRequest: () => ({ status: 200, rawBody: "{" }),
    })
    await expect(
      callProcedure(malformed.invoke, "sessions.rename", body, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A)),
    ).rejects.toThrow("Tend received an invalid response from its native service.")
    expect(bridgeRequests(malformed)).toHaveLength(1)

    const unreachableCalls: Array<Record<string, unknown> | undefined> = []
    const unreachable: NativeInvoke = (_command, args) => {
      unreachableCalls.push(args)
      return Promise.reject(new Error("connection refused"))
    }
    await expect(
      callProcedure(unreachable, "sessions.rename", body, testClock({ startsAt: 0 }).timers, parentOf(PARENT_A)),
    ).rejects.toThrow("Tend’s local service could not be reached. Retry to reconnect.")
    expect(unreachableCalls).toHaveLength(1)
    expect(
      (unreachableCalls[0] as { request: BridgeRequest }).request.diagnostics,
    ).toEqual(parentOf(PARENT_A))
  })
})

test("transcript cancellation registers before dispatch and joins native stop", async () => {
  const calls: string[] = []; let finish!: () => void
  const invoke: NativeInvoke = async (command) => {
    calls.push(command)
    if (command === "native_daemon_request") return new Promise(resolve => { finish = () => resolve({ status: 200, body: [123,125] }) })
    if (command === "native_daemon_request_cancel") finish()
  }
  const abort = new AbortController()
  const answer = callProcedure(invoke, "sessions.transcript", { id: "s" }, testClock({ startsAt: 0 }).timers, undefined, abort.signal).catch(error => error)
  await Promise.resolve(); abort.abort()
  expect((await answer as Error).name).toBe("AbortError")
  expect(calls).toEqual(["native_daemon_request_register", "native_daemon_request", "native_daemon_request_cancel"])
})

test("cancellation during native registration prevents unary dispatch", async () => {
  const calls: string[] = []; let registered!: () => void
  const invoke: NativeInvoke = async command => {
    calls.push(command)
    if (command === "native_daemon_request_register") await new Promise<void>(resolve => { registered = resolve })
  }
  const abort = new AbortController()
  const answer = callProcedure(invoke, "sessions.transcript", { id: "s" }, testClock({ startsAt: 0 }).timers, undefined, abort.signal).catch(error => error)
  abort.abort(); registered()
  expect((await answer as Error).name).toBe("AbortError")
  expect(calls).toEqual(["native_daemon_request_register", "native_daemon_request_cancel"])
})

describe("the shell's respawn verdicts", () => {
  test("a restarted daemon is announced in the connection status until the next board", async () => {
    const world = await started()
    world.invokeBootstrap = () => bootstrapPayload({ daemon: { status: "restarted" } })

    world.streams[0].close()
    await settle()

    const connecting = world.client.getState()
    expect(connecting).toMatchObject({ status: "connecting", recovery: "daemon-restarted" })
    expect(connecting.snapshot).toBeDefined()
    world.streams[1].fail()
    await settle()
    world.streams[2].fail()
    await settle()
    world.streams[3].fail()
    await settle()
    expect(world.streams.length).toBeGreaterThan(4)
    world.streams.at(-1)!.emit(helloLine(TEND_BUILD_ID, "s-2"))
    world.streams.at(-1)!.emit(statusLine("s-2"))
    world.streams.at(-1)!.emit({ ...envelope("s-2", 2), type: "snapshot", snapshot: board(4) })
    const ready = world.client.getState()
    expect(ready.status).toBe("ready")
    expect("recovery" in ready).toBe(false)
  })

  test("a daemon the shell gave up on ends the silent recovery with the shell's own sentence, and Retry forgives it", async () => {
    const world = await started()
    const crashed = {
      status: "unavailable",
      issue: { code: "daemon-crashed", message: "The Tend daemon stopped twice within a minute and was not restarted. Read daemon.log." },
    }
    world.invokeBootstrap = () => bootstrapPayload({ daemon: crashed })

    world.streams[0].close()
    await settle()

    expect(issueOf(world.client.getState())).toEqual({
      code: "daemon-crashed",
      message: crashed.issue.message,
    })
    expect(world.recoveryWaits).toEqual([1])
    expect(world.calls.filter((call) => call.command === "native_bootstrap").map((call) => call.args)).toEqual([
      undefined,
      undefined,
    ])

    world.invokeBootstrap = () => bootstrapPayload({ daemon: { status: "spawned" } })
    await world.client.retry()
    await settle()
    expect(world.calls.filter((call) => call.command === "native_bootstrap").map((call) => call.args)).toEqual([
      undefined,
      undefined,
      { retry: true },
    ])
    expect(world.client.getState().status).toBe("connecting")
  })

  test("an unknown daemon status or issue code is still refused as an invalid native response", async () => {
    for (const daemon of [
      { status: "rebooted" },
      { status: "restarted", extra: true },
      { status: "unavailable", issue: { code: "daemon-exploded", message: "boom" } },
    ]) {
      const world = createHarness({ bootstrap: () => bootstrapPayload({ daemon }) })
      await world.client.start()
      expect(issueOf(world.client.getState()).code).toBe("protocol-unavailable")
    }
  })
})
