import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { startDaemonServer, type DaemonServer } from "./daemon-server"
import { openStateWriter, type StateWriter } from "./state-writer"
import { TEND_BUILD_ID } from "./wire-vocabulary"

const running: Array<{ server: DaemonServer; writer: StateWriter }> = []

afterEach(async () => {
  for (const { server, writer } of running.splice(0)) {
    await server.stop()
    await writer.close()
  }
})

const startTestDaemon = async (
  procedures: Record<string, (input: unknown) => Promise<unknown>> = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ stateDirectory: directory })
  const server = await startDaemonServer({ socketPath, writer, procedures })
  running.push({ server, writer })
  return { socketPath, writer }
}

const call = (
  socketPath: string,
  pathname: string,
  init?: RequestInit,
): Promise<Response> =>
  fetch(`http://tend.local${pathname}`, { ...init, unix: socketPath })

const rpc = (
  socketPath: string,
  name: string,
  body: Record<string, unknown> = {},
): Promise<Response> =>
  call(socketPath, `/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

/** Read NDJSON lines off the canvas stream until `count` arrived. */
const readStreamLines = async (
  response: Response,
  count: number,
): Promise<Array<Record<string, unknown>>> => {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  const lines: Array<Record<string, unknown>> = []
  while (lines.length < count) {
    const { value, done } = await reader.read()
    if (done) break
    buffered += decoder.decode(value, { stream: true })
    let newline = buffered.indexOf("\n")
    while (newline !== -1 && lines.length < count) {
      lines.push(JSON.parse(buffered.slice(0, newline)))
      buffered = buffered.slice(newline + 1)
      newline = buffered.indexOf("\n")
    }
  }
  await reader.cancel()
  return lines
}

describe("/v1/health", () => {
  test("answers the probe's four facts", async () => {
    const { socketPath } = await startTestDaemon()
    const response = await call(socketPath, "/v1/health")
    expect(response.status).toBe(200)
    const health = await response.json()
    expect(health.protocolVersion).toBe(1)
    expect(health.buildId).toBe(TEND_BUILD_ID)
    expect(health.status).toBe("ready")
    expect(typeof health.daemonInstanceId).toBe("string")
  })
})

describe("/v1/canvas/stream", () => {
  test("opens with hello and status, then the current snapshot", async () => {
    const { socketPath } = await startTestDaemon()
    const response = await call(socketPath, "/v1/canvas/stream")
    const [hello, status, snapshot] = await readStreamLines(response, 3)
    expect(hello.type).toBe("hello")
    expect(hello.buildId).toBe(TEND_BUILD_ID)
    expect(hello.sequence).toBe(0)
    expect(status).toMatchObject({ type: "status", status: "ready", sequence: 1 })
    expect(snapshot).toMatchObject({
      type: "snapshot",
      sequence: 2,
      snapshot: { revision: 0, contexts: [] },
    })
    const streamIds = new Set([hello.streamId, status.streamId, snapshot.streamId])
    expect(streamIds.size).toBe(1)
  })

  test("a committed write reaches an open stream as the next snapshot", async () => {
    const { socketPath, writer } = await startTestDaemon()
    const response = await call(socketPath, "/v1/canvas/stream")
    const opening = await readStreamLinesKeepOpen(response, 3)
    await writer.write((document) => ({
      ...document,
      contexts: [
        {
          id: "c",
          title: "C",
          draw: { hello: true },
          view: null,
          conditions: [],
          sessions: [],
        },
      ],
    }))
    const [live] = await opening.read(1)
    expect(live).toMatchObject({
      type: "snapshot",
      sequence: 3,
      snapshot: { revision: 1 },
    })
    const snapshot = live.snapshot as { contexts: Array<{ draw: unknown }> }
    expect(snapshot.contexts[0].draw).toEqual({ hello: true })
    await opening.cancel()
  })

  test("the wire snapshot carries no launches or tokens", async () => {
    const { socketPath, writer } = await startTestDaemon()
    await writer.write((document) => ({
      ...document,
      contexts: [
        {
          id: "c",
          title: "C",
          draw: null,
          view: null,
          conditions: [],
          sessions: [
            {
              id: "s",
              displayName: "S",
              alive: true,
              machine: "local",
              terminal: "zellij",
              terminalSessionId: "z-1",
              token: "secret",
              launch: { executable: "/bin/zsh" },
              card: { context: null, agent: null },
            },
          ],
        },
      ],
    }))
    const response = await call(socketPath, "/v1/canvas/stream")
    const [, , snapshotLine] = await readStreamLines(response, 3)
    const text = JSON.stringify(snapshotLine)
    expect(text).not.toContain("secret")
    expect(text).not.toContain("/bin/zsh")
    expect(text).not.toContain("terminalSessionId")
  })
})

/** Like readStreamLines but keeps the reader for later lines. */
const readStreamLinesKeepOpen = async (response: Response, count: number) => {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  const read = async (wanted: number) => {
    const lines: Array<Record<string, unknown>> = []
    while (lines.length < wanted) {
      const newline = buffered.indexOf("\n")
      if (newline !== -1) {
        lines.push(JSON.parse(buffered.slice(0, newline)))
        buffered = buffered.slice(newline + 1)
        continue
      }
      const { value, done } = await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
    }
    return lines
  }
  await read(count)
  return { read, cancel: () => reader.cancel() }
}

describe("POST /v1/rpc/<name>", () => {
  test("a procedure answers its JSON result", async () => {
    const { socketPath } = await startTestDaemon({
      "sessions.spawn": async (input) => ({
        id: `sess-${(input as { displayName: string }).displayName}`,
      }),
    })
    const response = await rpc(socketPath, "sessions.spawn", {
      displayName: "PR 15",
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: "sess-PR 15" })
  })

  test("an unknown procedure is a speakable 400", async () => {
    const { socketPath } = await startTestDaemon()
    const response = await rpc(socketPath, "sessions.frobnicate")
    expect(response.status).toBe(400)
    const answer = await response.json()
    expect(answer.error.message).toMatch(/sessions\.frobnicate/)
  })

  test("a throwing procedure answers its speakable message", async () => {
    const { socketPath } = await startTestDaemon({
      "commands.c.explode": async () => {
        throw new Error("The command could not complete.")
      },
    })
    const response = await rpc(socketPath, "commands.c.explode")
    expect(response.status).toBe(400)
    expect((await response.json()).error).toEqual({
      message: "The command could not complete.",
    })
  })

  test("a body that is not JSON is refused speakably", async () => {
    const { socketPath } = await startTestDaemon({ noop: async () => ({}) })
    const response = await call(socketPath, "/v1/rpc/noop", {
      method: "POST",
      body: "{not json",
    })
    expect(response.status).toBe(400)
    expect((await response.json()).error.message).toMatch(/JSON/)
  })

  test("GET on a procedure route is refused", async () => {
    const { socketPath } = await startTestDaemon({ noop: async () => ({}) })
    const response = await call(socketPath, "/v1/rpc/noop")
    expect(response.status).toBe(404)
  })
})

describe("invocation ids", () => {
  test("a repeated invocation id answers the stored result without re-running", async () => {
    let runs = 0
    const { socketPath } = await startTestDaemon({
      "sessions.spawn": async () => {
        runs += 1
        return { id: `sess-${runs}` }
      },
    })
    const first = await rpc(socketPath, "sessions.spawn", {
      invocationId: "inv-1",
    })
    const second = await rpc(socketPath, "sessions.spawn", {
      invocationId: "inv-1",
    })
    expect(await first.json()).toEqual({ id: "sess-1" })
    expect(await second.json()).toEqual({ id: "sess-1" })
    expect(runs).toBe(1)
  })

  test("errors replay like results", async () => {
    let runs = 0
    const { socketPath } = await startTestDaemon({
      failing: async () => {
        runs += 1
        throw new Error("The PR does not exist.")
      },
    })
    const first = await rpc(socketPath, "failing", { invocationId: "inv-2" })
    const second = await rpc(socketPath, "failing", { invocationId: "inv-2" })
    expect(first.status).toBe(400)
    expect(second.status).toBe(400)
    expect((await second.json()).error.message).toBe("The PR does not exist.")
    expect(runs).toBe(1)
  })

  test("a duplicate arriving mid-run waits for the first answer", async () => {
    let release: (() => void) | undefined
    let runs = 0
    const { socketPath } = await startTestDaemon({
      slow: async () => {
        runs += 1
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return { done: true }
      },
    })
    const first = rpc(socketPath, "slow", { invocationId: "inv-3" })
    // Give the first call time to enter the handler before duplicating it.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const second = rpc(socketPath, "slow", { invocationId: "inv-3" })
    await new Promise((resolve) => setTimeout(resolve, 50))
    release?.()
    const answers = await Promise.all([first, second])
    expect(await answers[0].json()).toEqual({ done: true })
    expect(await answers[1].json()).toEqual({ done: true })
    expect(runs).toBe(1)
  })

  test("stored answers survive into the state document", async () => {
    const { socketPath, writer } = await startTestDaemon({
      remembered: async () => ({ ok: true }),
    })
    await rpc(socketPath, "remembered", { invocationId: "inv-4" })
    expect(writer.current().invocations["inv-4"]).toEqual({
      outcome: "result",
      result: { ok: true },
    })
  })

  test("the invocation id never reaches the procedure's input", async () => {
    let seen: unknown
    const { socketPath } = await startTestDaemon({
      observe: async (input) => {
        seen = input
        return {}
      },
    })
    await rpc(socketPath, "observe", { invocationId: "inv-5", url: "u" })
    expect(seen).toEqual({ url: "u" })
  })
})

describe("when the answer cannot be stored", () => {
  test("the caller hears a speakable 400, never a raw 500", async () => {
    const { socketPath, writer } = await startTestDaemon({
      fine: async () => ({ ok: true }),
    })
    /* A closing writer refuses the answer store the way a full disk would. */
    await writer.close()
    const response = await rpc(socketPath, "fine", { invocationId: "inv-9" })
    expect(response.status).toBe(400)
    const answer = await response.json()
    expect(typeof answer.error.message).toBe("string")
    expect(answer.error.message.length).toBeGreaterThan(0)
  })
})

describe("the invocation store's bound", () => {
  test("the newest answers stay, the oldest go — the document never grows without end", async () => {
    const { socketPath, writer } = await startTestDaemon({
      echo: async (input) => input,
    })
    for (let index = 0; index < 520; index += 1) {
      await rpc(socketPath, "echo", { invocationId: `inv-${index}`, index })
    }
    const stored = Object.keys(writer.current().invocations)
    expect(stored.length).toBe(512)
    expect(stored).not.toContain("inv-0")
    expect(stored).toContain("inv-519")
    /* Within the window, the stored answer still replays. */
    const replay = await rpc(socketPath, "echo", {
      invocationId: "inv-519",
      index: -1,
    })
    expect(await replay.json()).toEqual({ index: 519 })
  }, 30_000)
})

describe("everything else", () => {
  test("an unknown route is 404", async () => {
    const { socketPath } = await startTestDaemon()
    const response = await call(socketPath, "/v1/mystery")
    expect(response.status).toBe(404)
  })
})
