import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"
import { sameBuild } from "../../../../packages/protocol/src/build-version"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import "../../../../packages/renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "../../../../packages/renderer/test-support/render"
import { mkdir, mkdtemp as createTemporaryDirectory, writeFile } from "node:fs/promises"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createElement } from "react"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { runTendMcp, type McpIo } from "../../../cli/src/mcp"

import {
  createBoardStreamConsumer,
} from "../../../../packages/renderer/src/boards/board-stream"
import type { TendBoardSnapshot } from "../../../../packages/protocol/src/client"
import type { StationHost } from "../stations/station-hosting"
import type { DaemonServer } from "../transport/daemon-server"
import {
  createTendPiExtension,
  TEND_TOOL_NAME,
  type PiExtensionApi,
} from "../agents/pi-extension"
import type { SessionHost } from "../sessions/session-host"
import { projectSnapshot } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { bootTestHosting, serveTestDaemon, testFingerprinter } from "./test-daemon"


const AGENT_DIRECT_REACH = [
  "gardens.board.read",
  "gardens.board.propose",
  "gardens.board.drop",
  "sessions.draw",
  "sessions.reveal",
  "sessions.ask",
  "sessions.withdrawAsk",
  "sessions.archive",
  "sessions.compact",
  "sessions.send",
  "sessions.transcript",
  "sessions.peers",
  "sessions.mailAmong",
  "sessions.messages",
  "sessions.await",
  "stations.models",
  "stations.ladder",
  "stations.types",
  "updates.status",
  "reports.file",
  "files.give",
  "code.save",
  "code.list",
  "code.get",
  "code.remove",
  "code.run",
] as const

type World = {
  clock: TestClock
  stationsRoot: string
  writer: StateWriter
  host: StationHost
  sessions: SessionHost
  server: DaemonServer
  socketPath: string
}

const running: World[] = []

afterEach(async () => {
  cleanup()
  for (const world of running.splice(0)) {
    await world.server.stop()
    await world.host.stop()
    await world.writer.close()
  }
})

type RawHttpResponse = {
  readonly status: number
  readonly body: unknown
}

const rawRpcRequest = (
  token: string,
  name: string,
  input: Record<string, unknown>,
): Buffer => {
  const body = Buffer.from(JSON.stringify(input))
  return Buffer.concat([
    Buffer.from(
      [
        `POST /v1/rpc/${name} HTTP/1.1`,
        "Host: tend.local",
        `Authorization: Bearer ${token}`,
        "Content-Type: application/json",
        `Content-Length: ${body.length}`,
        "Connection: close",
        "",
        "",
      ].join("\r\n"),
    ),
    body,
  ])
}

const decodeChunkedBody = (source: Buffer): Buffer => {
  const chunks: Buffer[] = []
  let cursor = 0
  while (cursor < source.length) {
    const lineEnd = source.indexOf("\r\n", cursor)
    if (lineEnd === -1) throw new Error("the raw response lost a chunk size")
    const size = Number.parseInt(source.subarray(cursor, lineEnd).toString(), 16)
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error("the raw response carried a malformed chunk size")
    }
    cursor = lineEnd + 2
    if (size === 0) return Buffer.concat(chunks)
    const end = cursor + size
    if (end + 2 > source.length) {
      throw new Error("the raw response ended inside a chunk")
    }
    chunks.push(source.subarray(cursor, end))
    if (source.subarray(end, end + 2).toString() !== "\r\n") {
      throw new Error("the raw response lost a chunk boundary")
    }
    cursor = end + 2
  }
  throw new Error("the raw response never ended its chunks")
}

const rawRpc = async (
  socketPath: string,
  token: string,
  name: string,
  input: Record<string, unknown>,
): Promise<RawHttpResponse> => {
  const request = rawRpcRequest(token, name, input)
  const response = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let finished = false
    const socket = createConnection({ path: socketPath }, () =>
      socket.write(request),
    )
    const finish = () => {
      if (finished) return
      finished = true
      const received = Buffer.concat(chunks)
      socket.destroy()
      resolve(received)
    }
    socket.on("data", (chunk: Buffer) => {
      chunks.push(chunk)
      const received = Buffer.concat(chunks)
      const boundary = received.indexOf("\r\n\r\n")
      if (boundary === -1) return
      const header = received.subarray(0, boundary).toString()
      const contentLength = header.match(/\r\ncontent-length:\s*(\d+)/i)?.[1]
      if (
        contentLength !== undefined &&
        received.length >= boundary + 4 + Number(contentLength)
      ) {
        finish()
      } else if (
        /\r\ntransfer-encoding:\s*chunked/i.test(header) &&
        received.subarray(boundary + 4).includes("\r\n0\r\n\r\n")
      ) {
        finish()
      }
    })
    socket.on("error", reject)
    socket.on("end", finish)
  })
  const headerEnd = response.indexOf("\r\n\r\n")
  if (headerEnd === -1) {
    throw new Error("the raw response has no header boundary")
  }
  const headerLines = response.subarray(0, headerEnd).toString().split("\r\n")
  const status = Number(headerLines[0]?.split(" ")[1])
  const headers = new Map(
    headerLines.slice(1).map((line) => {
      const colon = line.indexOf(":")
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()]
    }),
  )
  const framedBody = response.subarray(headerEnd + 4)
  const decoded =
    headers.get("transfer-encoding")?.toLowerCase() === "chunked"
      ? decodeChunkedBody(framedBody)
      : framedBody.subarray(
          0,
          Number(headers.get("content-length") ?? framedBody.length),
        )
  return { status, body: JSON.parse(decoded.toString()) }
}

const abandonRawRpc = async (
  socketPath: string,
  token: string,
  name: string,
  input: Record<string, unknown>,
): Promise<void> => {
  const request = rawRpcRequest(token, name, input)
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ path: socketPath }, () => {
      socket.write(request, () => {
        socket.destroy()
        resolve()
      })
    })
    socket.on("error", reject)
  })
}

const openWorld = async (): Promise<World> => {
  const root = await mkdtemp(join(tmpdir(), "tend-skeleton-"))
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  await mkdir(stationsRoot, { recursive: true })
  const clock = testClock({ startsAt: 0 })
  const hosting = await bootTestHosting({ runtime, stationsRoot, stateDirectory, socketPath, hosting: { timers: clock.timers } })
  const { writer, sessions, host } = hosting
  const server = await serveTestDaemon(runtime, hosting, socketPath)
  const world = { clock, stationsRoot, writer, host, sessions, server, socketPath }
  running.push(world)
  return world
}

const stationSource = (id: string, title: string, mark: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
  loop: {
    every: "30s",
    async run(tend) {
      await tend.draw({ mark: ${JSON.stringify(mark)} })
    },
  },
})
`

const installStation = async (
  world: World,
  id = "workers",
  title = "Workers",
) => {
  const directory = join(world.stationsRoot, id)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, "tend.station.ts"),
    stationSource(id, title, "ready"),
  )
  await world.host.tick()
}

const installMovePair = async (world: World) => {
  for (const [id, action] of [
    ["workers", "work"],
    ["reviewers", "review"],
  ] as const) {
    const directory = join(world.stationsRoot, id)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("terminal-session"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: ${JSON.stringify(id)},
        title: ${JSON.stringify(id)},
        machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: [${JSON.stringify(`actions.${id}.${action}`)}] }] } },
        actions: {
          ${JSON.stringify(action)}: {
            description: ${JSON.stringify(`${action} here.`)},
            input: { note: "string" },
            async run(_tend, input: { note: string }, ctx) {
              return { stationId: ctx.id, note: input.note }
            },
          },
        },
      })
      `,
    )
  }
  await world.host.tick()
}

const spawnAgent = async (
  world: World,
  displayName: string,
  stationId = "workers",
): Promise<{ id: string; token: string; callsign: string }> => {
  const response = await fetch("http://tend.local/v1/rpc/sessions.spawn", {
    method: "POST",
    unix: world.socketPath,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      stationId,
      displayName,
      launch: { executable: "pi" },
    }),
  })
  expect(response.status).toBe(200)
  const { id } = (await response.json()) as { id: string }
  const { token, callsign } = world.writer.current().stations
    .flatMap((station) => station.sessions)
    .find((session) => session.id === id)!
  return { id, token, callsign }
}

const decodeUntil = async (
  world: World,
  accept: (snapshot: TendBoardSnapshot) => boolean,
): Promise<TendBoardSnapshot> => {
  const response = await fetch("http://tend.local/v1/board/stream", {
    unix: world.socketPath,
  })
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  let answer: TendBoardSnapshot | undefined
  const failures: string[] = []
  const consumer = createBoardStreamConsumer({
    buildRule: sameBuild,
    onSnapshot: (snapshot) => {
      if (answer === undefined && accept(snapshot)) answer = snapshot
    },
    onProtocolFailure: (detail) => {
      failures.push(detail)
    },
    onBuildSkew: (buildId) => {
      failures.push(`build skew: ${buildId}`)
    },
    onClosed: () => {},
  })
  while (answer === undefined && failures.length === 0) {
    const { value, done } = await reader.read()
    if (done) break
    buffered += decoder.decode(value, { stream: true })
    let newline = buffered.indexOf("\n")
    while (newline !== -1) {
      consumer.receive(JSON.parse(buffered.slice(0, newline)))
      buffered = buffered.slice(newline + 1)
      newline = buffered.indexOf("\n")
    }
  }
  await reader.cancel()
  if (failures.length > 0) {
    throw new Error(`the renderer refused the stream: ${failures.join("; ")}`)
  }
  if (answer === undefined) throw new Error("the stream ended early")
  return answer
}

describe("an action over the wire — §7's complete integration", () => {
  test("POST /v1/rpc/actions.<stationId>.<action> answers the JSON result", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          "hello": {
            description: "Say hello.",
            input: { name: "string" },
            async run(_tend, input: { name: string }) {
              return { greeting: "hi " + input.name }
            },
          },
        },
      })
      `,
    )
    await world.host.tick()
    const response = await fetch(
      "http://tend.local/v1/rpc/actions.workers.hello",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "brian", invocationId: "inv-1" }),
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ greeting: "hi brian" })

    const replay = await fetch(
      "http://tend.local/v1/rpc/actions.workers.hello",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "someone-else", invocationId: "inv-1" }),
      },
    )
    expect(await replay.json()).toEqual({ greeting: "hi brian" })

    const refused = await fetch(
      "http://tend.local/v1/rpc/actions.workers.hello",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    )
    expect(refused.status).toBe(400)
    expect((await refused.json()).error.message).toContain("name")
  })

  test("a real hosted action carries key-sensitive toJSON results exactly", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          keys: {
            description: "Return key-sensitive JSON.",
            input: {},
            run() {
              const calls: string[][] = []
              return {
                toJSON(rootKey: string) {
                  calls.push(["root", rootKey])
                  return {
                    rootKey,
                    nested: {
                      toJSON(propertyKey: string) {
                        calls.push(["nested", propertyKey])
                        return { key: propertyKey }
                      },
                    },
                    list: [{
                      toJSON(indexKey: string) {
                        calls.push(["array", indexKey])
                        return { key: indexKey }
                      },
                    }],
                    calls,
                    toJSON(replacementKey: string) {
                      calls.push(["replacement", replacementKey])
                      return { wrong: replacementKey }
                    },
                  }
                },
              }
            },
          },
        },
      })
      `,
    )
    await world.host.tick()

    const response = await fetch(
      "http://tend.local/v1/rpc/actions.workers.keys",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      rootKey: "",
      nested: { key: "nested" },
      list: [{ key: "0" }],
      calls: [
        ["root", ""],
        ["nested", "nested"],
        ["array", "0"],
      ],
    })
  })

  test("a real UDS action carries boxed primitives without array hooks", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          boxed: {
            description: "Return boxed JSON.",
            input: {},
            run() {
              const list = [new Number(3), new Boolean(true), new String("x")]
              Object.defineProperty(list, "map", {
                get() { throw new Error("array map was read") },
              })
              return {
                number: new Number(7),
                boolean: new Boolean(false),
                string: new String("ab"),
                list,
              }
            },
          },
          "boxed-bigint": {
            description: "Refuse boxed BigInt.",
            input: {},
            run() { return { value: Object(1n) } },
          },
        },
      })
      `,
    )
    await world.host.tick()

    const boxed = await fetch(
      "http://tend.local/v1/rpc/actions.workers.boxed",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    )
    expect(boxed.status).toBe(200)
    expect(await boxed.json()).toEqual({
      number: 7,
      boolean: false,
      string: "ab",
      list: [3, true, "x"],
    })

    const boxedBigInt = await fetch(
      "http://tend.local/v1/rpc/actions.workers.boxed-bigint",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    )
    expect(boxedBigInt.status).toBe(400)
    expect(await boxedBigInt.json()).toEqual({
      error: {
        message:
          "the action result.value is a bigint, which JSON cannot carry.",
      },
    })
  })

  test("tools serves the verbs, the reads, and each active station action from its declared input", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        actions: {
          plan: {
            description: "Plan the named work.",
            input: { title: "string", urgency: { type: "number", optional: true } },
            async run() { return {} },
          },
        },
      })
      `,
    )
    await world.host.tick()

    const response = await fetch("http://tend.local/v1/rpc/tools", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: "{}",
    })

    expect(response.status).toBe(200)
    const answer = (await response.json()) as {
      tools: Array<{ name: string; description: string; input: unknown }>
    }
    expect(answer.tools.map(({ name }) => name)).toEqual([
      "draw",
      "sessions.spawn",
      "sessions.revive",
      "sessions.move",
      "sessions.adopt",
      "gardens.home.set",
      "gardens.board.read",
      "gardens.board.propose",
      "gardens.board.drop",
      "gardens.board.discard",
      "gardens.board.lock",
      "sessions.draw",
      "sessions.reveal",
      "sessions.ask",
      "sessions.withdrawAsk",
      "sessions.answerAsk",
      "sessions.askOpen",
      "sessions.archive",
      "sessions.compact",
      "sessions.restore",
      "sessions.delete",
      "sessions.deleteArchived",
      "sessions.rename",
      "sessions.rest",
      "sessions.show",
      "sessions.keepAlive",
      "sessions.pin",
      "sessions.unpin",
      "sessions.send",
      "sessions.prompt",
      "sessions.draft",
      "sessions.restart",
      "sessions.fork",
      "sessions.abort",
      "sessions.withdraw",
      "sessions.recall",
      "sessions.steer",
      "sessions.respond",
      "sessions.configure",
      "board.patch",
      "board.read",
      "board.comments.list",
      "board.comments.reply",
      "board.comments.resolve",
      "board.comments.clearResolved",
      "board.comments.draft",
      "board.comments.send",
      "board.comments.delete",
      "sessions.transcript",
      "sessions.agentInfo",
      "sessions.programs",
      "sessions.landing",
      "sessions.messages",
      "sessions.await",
      "stations.models",
      "stations.ladder",
      "stations.source",
      "stations.history",
      "stations.health",
      "stations.load",
      "requests.open",
      "requests.progress",
      "requests.settle",
      "requests.forget",
      "requests.list",
      "permissions.checks",
      "permissions.allowOnce",
      "stations.types",
      "updates.status",
      "updates.install",
      "updates.switch",
      "reports.list",
      "logs.groups",
      "memory.machines",
      "actions.workers.plan",
    ])
    expect(answer.tools.at(-1)).toEqual({
      name: "actions.workers.plan",
      description: "Plan the named work.",
      input: {
        type: "object",
        additionalProperties: false,
        required: ["title"],
        properties: {
          title: { type: "string" },
          urgency: { type: "number" },
        },
      },
    })
  })

  test("an authenticated session sees only its direct reach and its tools follow a move", async () => {
    const world = await openWorld()
    await installMovePair(world)
    const { id, token } = await spawnAgent(world, "Agent")
    const readTools = async () => {
      const response = await fetch("http://tend.local/v1/rpc/tools", {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: "{}",
      })
      expect(response.status).toBe(200)
      return (await response.json()) as {
        tools: Array<{ name: string; input: unknown }>
      }
    }

    const before = await readTools()
    expect(before.tools.map(({ name }) => name)).toEqual([
      ...AGENT_DIRECT_REACH,
      "actions.workers.work",
    ])
    expect(
      before.tools.find(({ name }) => name === "sessions.archive")!.input,
    ).toEqual({
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {},
    })

    const moved = await fetch("http://tend.local/v1/rpc/sessions.move", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, stationId: "reviewers" }),
    })
    expect(moved.status).toBe(200)
    expect((await readTools()).tools.map(({ name }) => name)).toEqual([
      ...AGENT_DIRECT_REACH,
      "actions.reviewers.review",
    ])
  })

  test("an authenticated session invokes one exported action through the same wire as the UI", async () => {
    const world = await openWorld()
    const actionStation = (id: string, actions: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("terminal-session"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: ${JSON.stringify(id)},
        title: ${JSON.stringify(id)},
        machine: local({ terminal }),
        ${id === "reviewers" ? "sessionLifecycle: { remove() {} }," : ""}
        ${id === "workers" ? `sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.workers.work", "actions.reviewers.watch"] }] } },` : ""}
        actions: { ${actions} },
      })
    `
    for (const [id, actions] of [
      [
        "workers",
        `work: {
          description: "Work here.",
          input: {},
          async run() { return { worked: true } },
        }`,
      ],
      [
        "reviewers",
        `watch: {
            description: "Watch a pull request.",
            input: { pr: "number" },
            access: "all",
            async run(tend, input, ctx) {
              const session = await tend.sessions.spawn({
                displayName: "Watch PR #" + input.pr,
                launch: { executable: "pi" },
              })
              return {
                stationId: ctx.id,
                caller: ctx.caller,
                pr: input.pr,
                sessionId: session.id,
              }
            },
          },
          report: {
            description: "Report from a review lane.",
            input: {},
            async run() { return { reported: true } },
          }`,
      ],
    ] as const) {
      const directory = join(world.stationsRoot, id)
      await mkdir(directory, { recursive: true })
      await writeFile(
        join(directory, "tend.station.ts"),
        actionStation(id, actions),
      )
    }
    await world.host.tick()
    const source = await spawnAgent(world, "Worker")

    const tools = await rawRpc(world.socketPath, source.token, "tools", {})
    expect(
      (tools.body as { tools: Array<{ name: string }> }).tools.map(
        ({ name }) => name,
      ),
    ).toContain("actions.reviewers.watch")
    const watched = await rawRpc(
      world.socketPath,
      source.token,
      "actions.reviewers.watch",
      { pr: 3129 },
    )
    expect(watched.status).toBe(200)
    const watchedBody = watched.body as {
      stationId: string
      caller: { kind: "agent"; sessionId: string }
      pr: number
      sessionId: string
    }
    expect(watchedBody).toMatchObject({
      stationId: "reviewers",
      caller: { kind: "agent", sessionId: source.id },
      pr: 3129,
    })
    const watchedSession = world.writer
      .current()
      .stations.find(({ id }) => id === "reviewers")!
      .sessions.find(({ id }) => id === watchedBody.sessionId)!
    expect(watchedSession.lifecycleOwner).toEqual({ stationId: "reviewers" })
    const privateAction = await rawRpc(
      world.socketPath,
      source.token,
      "actions.reviewers.report",
      {},
    )
    expect(privateAction.status).toBe(400)
    expect(privateAction.body).toEqual({
      error: {
        message: "The Tend session credential cannot reach that procedure.",
      },
    })
  })

  test("raw credential bytes draw the agent slot and the default card wears the hand", async () => {
    const world = await openWorld()
    await installStation(world)
    const { id, token } = await spawnAgent(world, "Agent")

    const tools = await rawRpc(world.socketPath, token, "tools", {})
    expect(tools.status).toBe(200)
    expect(
      (tools.body as { tools: Array<{ name: string }> }).tools.map(
        ({ name }) => name,
      ),
    ).toEqual([...AGENT_DIRECT_REACH])
    const draw = await rawRpc(world.socketPath, token, "sessions.draw", {
      card: { title: "agent wrote", chips: ["authenticated"] },
    })

    expect(draw).toEqual({ status: 200, body: {} })
    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations[0]?.sessions[0]?.card.agent !== null,
    )
    const session = snapshot.stations[0]!.sessions[0]!
    expect(session.id).toBe(id)
    expect(session.card.station).toBeNull()
    expect(session.card.agent).toEqual({
      title: "agent wrote",
      chips: ["authenticated"],
    })
    const station = snapshot.stations[0]!
    const kit = await import(`../../../../packages/kit/src/${"index"}.ts`)
    const { DefaultStationView } = await import(`../../../../packages/renderer/src/shell/${"DefaultStationView"}.tsx`)
    const view = render(
      createElement(
        kit.TendViewProvider,
        { runtime: { station: { ...station, sessions: [session] }, titleId: "workers-title" } },
        createElement(DefaultStationView, {}),
      ),
    )
    const title = view.getByText("agent wrote")
    expect(title.className).toContain("text-ui")
    expect(title.className).not.toContain("font-hand")
    expect(view.getByText("authenticated")).toBeDefined()
  })

  test("credential framing fails closed while an absent header remains the user", async () => {
    const world = await openWorld()
    await installStation(world)

    const userDraw = await fetch("http://tend.local/v1/rpc/draw", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stationId: "workers", view: { from: "user" } }),
    })
    expect(userDraw.status).toBe(200)
    expect(world.writer.current().stations[0]!.draw).toEqual({ from: "user" })

    const invalidHeaders = [
      "Bearer",
      "Basic not-a-token",
      `Bearer ${"0".repeat(32)}`,
    ]
    for (const authorization of invalidHeaders) {
      const response = await fetch("http://tend.local/v1/rpc/tools", {
        method: "POST",
        unix: world.socketPath,
        headers: { authorization, "content-type": "application/json" },
        body: "{}",
      })
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({
        error: { message: "The Tend session credential is invalid." },
      })
    }

    const { token } = await spawnAgent(world, "Agent")
    const outsideReach = await fetch("http://tend.local/v1/rpc/draw", {
      method: "POST",
      unix: world.socketPath,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ stationId: "workers", view: { stolen: true } }),
    })
    expect(outsideReach.status).toBe(400)
    const refusal = JSON.stringify(await outsideReach.json())
    expect(refusal).toContain("cannot reach")
    expect(refusal).not.toContain(token)
  })

  test("globally open reads ignore bearer validity while scoped reads and writes fail closed", async () => {
    const world = await openWorld()
    await installMovePair(world)
    const attachable = await spawnAgent(world, "Attachable")
    const archived = await spawnAgent(world, "Archived")
    const archivedResponse = await fetch(
      "http://tend.local/v1/rpc/sessions.archive",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: archived.id }),
      },
    )
    expect(archivedResponse.status).toBe(200)

    const knownTokens = new Set([attachable.token, archived.token])
    const unknownToken = ["0", "1", "2"]
      .map((digit) => digit.repeat(32))
      .find((candidate) => !knownTokens.has(candidate))!

    const bearerCases = [
      ["absent", undefined],
      ["valid", `Bearer ${attachable.token}`],
      ["malformed", "Bearer"],
      ["wrong scheme", "Basic not-a-token"],
      ["unknown", `Bearer ${unknownToken}`],
      ["stale", `Bearer ${archived.token}`],
    ] as const
    const post = async (
      name: string,
      input: Record<string, unknown>,
      authorization: string | undefined,
    ): Promise<RawHttpResponse> => {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      }
      if (authorization !== undefined) headers.authorization = authorization
      const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
        method: "POST",
        unix: world.socketPath,
        headers,
        body: JSON.stringify(input),
      })
      return { status: response.status, body: await response.json() }
    }

    const archivedAnswers: RawHttpResponse[] = []
    const attachAnswers: RawHttpResponse[] = []
    const attachRefusals: RawHttpResponse[] = []
    for (const [, authorization] of bearerCases) {
      archivedAnswers.push(await post("sessions.archived", {}, authorization))
      attachAnswers.push(
        await post(
          "sessions.attach",
          { id: attachable.id },
          authorization,
        ),
      )
      attachRefusals.push(
        await post("sessions.attach", { id: "missing" }, authorization),
      )
    }
    expect(archivedAnswers).toEqual(
      bearerCases.map(() => ({
        status: 200,
        body: {
          revision: expect.any(String),
          sessions: [
            expect.objectContaining({
              stationId: "workers",
              id: archived.id,
              callsign: expect.stringMatching(/^[a-z]+-[a-z]+$/),
              displayName: "Archived",
            }),
          ],
        },
      })),
    )
    expect(attachAnswers).toEqual(
      bearerCases.map(() => ({ status: 200, body: { argv: ["fake"] } })),
    )
    expect(attachRefusals).toEqual(
      bearerCases.map(() => attachRefusals[0]),
    )
    expect(attachRefusals[0]!.status).toBe(400)
    expect(JSON.stringify(attachRefusals[0]!.body)).toContain("missing")

    for (const name of ["sessions.archived", "sessions.attach"] as const) {
      const input =
        name === "sessions.archived" ? {} : { id: attachable.id }
      const invocationId = `open-read-${name}`
      const replays: RawHttpResponse[] = []
      for (const [, authorization] of bearerCases) {
        replays.push(
          await post(name, { ...input, invocationId }, authorization),
        )
      }
      expect(replays).toEqual(bearerCases.map(() => replays[0]))
      expect(
        Object.hasOwn(
          world.writer.current().invocations,
          JSON.stringify(["user", invocationId]),
        ),
      ).toBe(true)
    }
    expect(Object.keys(world.writer.current().invocations)).toEqual([
      JSON.stringify(["user", "open-read-sessions.archived"]),
      JSON.stringify(["user", "open-read-sessions.attach"]),
    ])

    const invalidBearers = bearerCases.slice(2)
    for (const [, authorization] of invalidBearers) {
      for (const [name, input] of [
        ["tools", {}],
        ["sessions.draw", { card: { refused: true } }],
        ["actions.workers.work", { note: "refused" }],
        [
          "host.reload",
          { stationId: "workers", expectedFingerprint: "refused" },
        ],
      ] as const) {
        expect(await post(name, input, authorization)).toEqual({
          status: 400,
          body: {
            error: { message: "The Tend session credential is invalid." },
          },
        })
      }
    }
    const evidence = JSON.stringify({
      archivedAnswers,
      attachAnswers,
      attachRefusals,
      invocationKeys: Object.keys(world.writer.current().invocations),
    })
    expect(evidence).not.toContain(attachable.token)
    expect(evidence).not.toContain(archived.token)
  })

  test("revive isolates credential epochs while preserving exact old replay", async () => {
    const world = await openWorld()
    await installStation(world)
    const { id, token: oldToken } = await spawnAgent(world, "Agent")
    const drawAs = (
      token: string,
      title: string,
      invocationId = "same-call",
    ) =>
      fetch("http://tend.local/v1/rpc/sessions.draw", {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ card: { title }, invocationId }),
      })

    expect((await drawAs(oldToken, "old epoch")).status).toBe(200)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === id ? { ...session, alive: false } : session,
        ),
      })),
    }))
    const revive = await fetch("http://tend.local/v1/rpc/sessions.revive", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, then: "continue" }),
    })
    expect(revive.status).toBe(200)
    const newToken = world.writer.current().stations[0]!.sessions[0]!.token
    expect(newToken).not.toBe(oldToken)

    const staleReplay = await drawAs(oldToken, "stale replay")
    expect(staleReplay.status).toBe(200)
    expect(await staleReplay.json()).toEqual({})
    expect(
      world.writer.current().stations[0]!.sessions[0]!.card.agent,
    ).toEqual({ title: "old epoch" })
    const staleNewWork = await drawAs(oldToken, "must not run", "new-call")
    expect(staleNewWork.status).toBe(400)
    expect(JSON.stringify(await staleNewWork.json())).not.toContain(oldToken)
    expect((await drawAs(newToken, "new epoch")).status).toBe(200)
    expect(
      world.writer.current().stations[0]!.sessions[0]!.card.agent,
    ).toEqual({ title: "new epoch" })
    const invocationKeys = Object.keys(world.writer.current().invocations)
    expect(invocationKeys).toHaveLength(2)
    expect(invocationKeys.join("\n")).not.toContain(oldToken)
    expect(invocationKeys.join("\n")).not.toContain(newToken)
    expect(
      JSON.stringify(projectSnapshot(world.writer.current())),
    ).not.toContain("token")
  })

  test("an authenticated sessions.archive preserves only its own session off-board", async () => {
    const world = await openWorld()
    await installStation(world)
    const own = await spawnAgent(world, "Own")
    const other = await spawnAgent(world, "Other")
    const token = own.token
    const callArchive = (body: Record<string, unknown>) =>
      fetch("http://tend.local/v1/rpc/sessions.archive", {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      })

    const obsoleteKill = await fetch(
      "http://tend.local/v1/rpc/sessions.kill",
      {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: other.id }),
      },
    )
    expect(obsoleteKill.status).toBe(400)

    const stolen = await callArchive({ id: other.id })
    expect(stolen.status).toBe(400)
    expect(await stolen.json()).toEqual({
      error: {
        message:
          "sessions.archive archives this session and takes no input; call it with {}. To wake another resting session, send it a coordination message with sessions.send. This tool now takes {}. Your tool list may be older than this daemon; re-read it.",
        code: "input-shape",
      },
    })
    expect(
      world.writer.current().stations[0]!.sessions.map(({ id }) => id),
    ).toEqual([own.id, other.id])
    expect((await callArchive({})).status).toBe(200)
    expect(
      world.writer.current().stations[0]!.sessions.map(({ id }) => id),
    ).toEqual([other.id])
    expect(
      world.writer.current().archived.map(({ session }) => session.id),
    ).toEqual([own.id])
  })

  test("a lost authenticated self-archive response replays exactly without reviving stale authority", async () => {
    const world = await openWorld()
    await installStation(world)
    const { id, token } = await spawnAgent(world, "Ephemeral")
    const invocationId = "lost-self-archive"

    await abandonRawRpc(
      world.socketPath,
      token,
      "sessions.archive",
      { invocationId },
    )
    while (
      world.writer.current().stations[0]!.sessions.some(
        (session) => session.id === id,
      )
    ) {
      await Bun.sleep(5)
    }
    expect(
      world.writer.current().stations[0]!.sessions.some(
        (session) => session.id === id,
      ),
    ).toBe(false)
    expect(world.writer.current().archived[0]!.session.id).toBe(id)

    const callAs = (
      credential: string,
      procedure: string,
      body: Record<string, unknown>,
    ) =>
      fetch(`http://tend.local/v1/rpc/${procedure}`, {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${credential}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      })
    const replay = await callAs(token, "sessions.archive", { invocationId })
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({})
    expect(Object.keys(world.writer.current().invocations)).toHaveLength(1)

    const beforeRefusals = world.writer.current()
    const staleNew = await callAs(token, "sessions.archive", {
      invocationId: "new-archive",
    })
    const staleOtherProcedure = await callAs(token, "sessions.draw", {
      card: { title: "must not draw" },
      invocationId,
    })
    const unknown = await callAs(
      "f".repeat(32),
      "sessions.archive",
      { invocationId },
    )
    expect([
      staleNew.status,
      staleOtherProcedure.status,
      unknown.status,
    ]).toEqual([400, 400, 400])
    expect(world.writer.current()).toBe(beforeRefusals)
    expect(Object.keys(world.writer.current().invocations)[0]).not.toContain(
      token,
    )
  })

  test("authenticated action reach follows the session's current owner", async () => {
    const world = await openWorld()
    await installMovePair(world)
    const { id, token } = await spawnAgent(world, "Agent")
    const action = (name: string, note: string, invocationId?: string) =>
      fetch(`http://tend.local/v1/rpc/${name}`, {
        method: "POST",
        unix: world.socketPath,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          note,
          ...(invocationId === undefined ? {} : { invocationId }),
        }),
      })

    expect(
      await (
        await action("actions.workers.work", "first", "same-call")
      ).json(),
    ).toEqual({ stationId: "workers", note: "first" })
    await fetch("http://tend.local/v1/rpc/sessions.move", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, stationId: "reviewers" }),
    })
    await expect(
      world.host.invokeAction("workers", "work", { note: "raced" }, token),
    ).rejects.toThrow("cannot reach")
    const oldOwner = await action("actions.workers.work", "stale")
    expect(oldOwner.status).toBe(400)
    expect(JSON.stringify(await oldOwner.json())).toContain("cannot reach")
    expect(
      await (
        await action("actions.reviewers.review", "second", "same-call")
      ).json(),
    ).toEqual({ stationId: "reviewers", note: "second" })
  })

  test("a user-only action is served to the user alone and refuses a session credential", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.workers.work"] }] } },
        actions: {
          work: {
            description: "Work here.",
            input: {},
            run(_tend, _input, ctx) {
              return { caller: ctx.caller }
            },
          },
          "shut-down": {
            description: "Only the user shuts the shop.",
            input: {},
            access: "user",
            run() {
              return { closed: true }
            },
          },
        },
      })
      `,
    )
    await world.host.tick()
    const { id, token, callsign } = await spawnAgent(world, "Agent")
    const call = (name: string, credential?: string) =>
      fetch(`http://tend.local/v1/rpc/${name}`, {
        method: "POST",
        unix: world.socketPath,
        headers: {
          "content-type": "application/json",
          ...(credential === undefined
            ? {}
            : { authorization: `Bearer ${credential}` }),
        },
        body: "{}",
      })
    const toolNames = async (credential?: string) =>
      ((await (await call("tools", credential)).json()) as {
        tools: Array<{ name: string }>
      }).tools.map((tool) => tool.name)

    const forAgent = await toolNames(token)
    expect(forAgent).toContain("actions.workers.work")
    expect(forAgent).not.toContain("actions.workers.shut-down")
    const forUser = await toolNames()
    expect(forUser).toContain("actions.workers.work")
    expect(forUser).toContain("actions.workers.shut-down")

    const refused = await call("actions.workers.shut-down", token)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: {
        message:
          'The action "shut-down" is the user\'s; the Tend session credential cannot reach it.',
      },
    })
    expect(await (await call("actions.workers.work", token)).json()).toEqual({
      caller: { kind: "agent", sessionId: id, callsign, stationId: "workers", refs: [] },
    })
    const allowed = await call("actions.workers.shut-down")
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({ closed: true })
  })

  test("Pi's registered MCP server follows a real move and calls the new station action", async () => {
    const world = await openWorld()
    await installMovePair(world)
    const { id, token } = await spawnAgent(world, "Pi")
    let start: (() => void | Promise<void>) | undefined
    let serverConfig: unknown
    const api = {
      registerMcpServer: (_name: string, config: unknown) => { serverConfig = config },
      registerCommand: () => {},
      on: ((event: string, handler: () => void | Promise<void>) => { if (event === "session_start") start = handler }) as PiExtensionApi["on"],
    } satisfies PiExtensionApi
    createTendPiExtension({
      now: () => 0,
      marks: {},
      judge: async () => ({}),
      startTimer: () => () => {},
      readFile: async () => "{}",
      environment: { TEND_SOCKET: world.socketPath, TEND_SESSION_TOKEN: token },
      tendExecutable: "/fixture/tend",
    })(api)
    await start?.()
    expect(serverConfig).toMatchObject({ command: "/fixture/tend", args: ["mcp"], exposure: "codemode" })

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const serverErrors: string[] = []
    const io: McpIo = {
      env: { TEND_SOCKET: world.socketPath, TEND_SESSION_TOKEN: token },
      socketPath: world.socketPath,
      fetch: fetch as McpIo["fetch"],
      stderr: (line) => serverErrors.push(line),
      transport: serverTransport,
      startTimer: () => () => {},
      invocationId: () => crypto.randomUUID(),
      now: () => Date.now(),
    }
    const serverExited = runTendMcp(io)
    let nextId = 0
    const pending = new Map<number, (message: { result?: any; error?: any }) => void>()
    clientTransport.onmessage = (message) => {
      if ("id" in message && typeof message.id === "number") pending.get(message.id)?.(message as never)
    }
    const request = async (method: string, params: Record<string, unknown>) => {
      const id = ++nextId
      const response = new Promise<{ result?: any; error?: any }>((resolve) => pending.set(id, resolve))
      await clientTransport.send({ jsonrpc: "2.0", id, method, params })
      const message = await response
      pending.delete(id)
      if (message.error) throw new Error(message.error.message)
      return message.result
    }
    try {
      await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "pi-probe", version: "1" } })
      await clientTransport.send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })
      const namesOf = async () => (await request("tools/list", {})).tools.map((tool: { name: string }) => tool.name)
      expect(await namesOf()).toContain("actions.workers.work")
      const moved = await fetch("http://tend.local/v1/rpc/sessions.move", {
        method: "POST", unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, stationId: "reviewers" }),
      })
      expect(moved.status).toBe(200)
      let names = await namesOf()
      for (let attempt = 0; attempt < 100 && !names.includes("actions.reviewers.review"); attempt += 1) {
        await Bun.sleep(10)
        names = await namesOf()
      }
      expect(names).not.toContain("actions.workers.work")
      expect(names).toContain("actions.reviewers.review")
      const result = await request("tools/call", { name: "actions.reviewers.review", arguments: { note: "looked" } })
      expect(result.content).toEqual([{ type: "text", text: JSON.stringify({ stationId: "reviewers", note: "looked" }) }])
      expect(serverErrors.join("\n")).not.toContain(token)
    } finally {
      await clientTransport.close()
      await serverExited
    }
  })

  test("a station reload that adds an action tells a running Pi's MCP client, whose next listing has it", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "prs")
    await mkdir(directory, { recursive: true })
    const prsStation = (actions: readonly string[]) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("terminal-session"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "prs",
        title: "Pull Requests",
        machine: local({ terminal }),
        sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.prs.view", "actions.prs.report"] }] } },
        actions: { ${actions.map((action) => `${action}: { description: "${action} a PR.", input: {}, async run() { return { ${action}: true } } }`).join(", ")} },
      })
    `
    await writeFile(join(directory, "tend.station.ts"), prsStation(["view"]))
    await world.host.tick()
    const { token } = await spawnAgent(world, "tidy-gecko", "prs")
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const io: McpIo = {
      env: { TEND_SOCKET: world.socketPath, TEND_SESSION_TOKEN: token },
      socketPath: world.socketPath,
      fetch: fetch as McpIo["fetch"],
      stderr: () => {},
      transport: serverTransport,
      startTimer: (ms, onDue) => {
        const timer = setTimeout(onDue, ms)
        return () => clearTimeout(timer)
      },
      invocationId: () => crypto.randomUUID(),
      now: () => Date.now(),
    }
    const serverExited = runTendMcp(io)
    let nextId = 0
    let listChanged = 0
    const pending = new Map<number, (message: { result?: any; error?: any }) => void>()
    clientTransport.onmessage = (message) => {
      if ("id" in message && typeof message.id === "number") pending.get(message.id)?.(message as never)
      else if ("method" in message && message.method === "notifications/tools/list_changed") listChanged += 1
    }
    const request = async (method: string, params: Record<string, unknown>) => {
      const id = ++nextId
      const response = new Promise<{ result?: any; error?: any }>((resolve) => pending.set(id, resolve))
      await clientTransport.send({ jsonrpc: "2.0", id, method, params })
      const message = await response
      pending.delete(id)
      if (message.error) throw new Error(message.error.message)
      return message.result
    }
    try {
      await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "pi", version: "1" } })
      await clientTransport.send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })
      const actionsListed = async () => (await request("tools/list", {})).tools.map((tool: { name: string }) => tool.name).filter((name: string) => name.startsWith("actions."))
      expect(await actionsListed()).toEqual(["actions.prs.view"])
      await writeFile(join(directory, "tend.station.ts"), prsStation(["view", "report"]))
      await world.host.reload("prs")
      for (let attempt = 0; attempt < 200 && listChanged === 0; attempt += 1) await Bun.sleep(10)
      expect(listChanged).toBeGreaterThan(0)
      expect(await actionsListed()).toEqual(["actions.prs.view", "actions.prs.report"])
    } finally {
      await clientTransport.close()
      await serverExited
    }
  })
})

describe("views over the wire — §8", () => {
  test("a station's view bundles per fingerprint and a view-only edit waits for explicit reload", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    const activationKey = `tend-activations-${crypto.randomUUID()}`
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const bag = globalThis as Record<string, unknown>
      bag[${JSON.stringify("KEY")}] = ((bag[${JSON.stringify("KEY")}] as number) ?? 0) + 1
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
      })
      `.replaceAll(JSON.stringify("KEY"), JSON.stringify(activationKey)),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `
      import { useStationView } from "tend/kit"
      export default function WorkersView() {
        const station = useStationView()
        return <h3>hand-rolled {station.title}</h3>
      }
      `,
    )
    await world.host.tick()

    const bag = globalThis as Record<string, unknown>
    expect(bag[activationKey]).toBe(1)
    const snapshot = await decodeUntil(
      world,
      (candidate) => candidate.stations[0]?.view !== null,
    )
    const view = snapshot.stations[0].view!
    expect(view.href).toBe(`/v1/views/workers/${view.fingerprint}`)

    const served = await fetch(`http://tend.local${view.href}`, {
      unix: world.socketPath,
    })
    expect(served.status).toBe(200)
    const source = await served.text()
    expect(source).toContain("tend.view.tend/kit")
    expect(source).toContain("hand-rolled")

    await writeFile(
      join(directory, "tend.view.tsx"),
      `
      export default function WorkersView() {
        return <h3>rewritten entirely</h3>
      }
      `,
    )
    await world.host.tick()
    const pendingFingerprint = (await testFingerprinter(runtime)(directory)).whole
    const ready = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations[0] !== undefined,
    )
    expect(bag[activationKey]).toBe(1)
    expect(ready.stations[0].view).toEqual(view)
    const rebuilt = await fetch(
      `http://tend.local/v1/views/workers/${pendingFingerprint}`,
      { unix: world.socketPath },
    )
    expect(await rebuilt.text()).toContain("rewritten entirely")

    const reloaded = await fetch("http://tend.local/v1/rpc/host.reload", {
      method: "POST",
      unix: world.socketPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stationId: "workers",
        expectedFingerprint: pendingFingerprint,
      }),
    })
    expect(reloaded.status).toBe(200)
    const after = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations[0]?.view?.fingerprint === pendingFingerprint,
    )
    expect(after.stations[0].view?.fingerprint).toBe(pendingFingerprint)
    expect(bag[activationKey]).toBe(1)
  })

  test("a broken view narrates reload-failing while the station keeps running", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("workers", "Workers", "v1"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { nothing } from "tend/kit"
export default nothing(`,
    )
    await world.host.tick()
    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations[0]?.frame?.kind === "reload-failing",
    )
    expect(snapshot.stations[0].frame?.kind).toBe("reload-failing")
    expect(snapshot.stations[0].title).toBe("Workers")
    expect(snapshot.stations[0].view).toBeNull()
  })
})

describe("cards over the wire — §9's slots", () => {
  test("a loop's card draw lands in the station slot on the snapshot", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run(tend, ctx) {
            if (ctx.sessions.length === 0) {
              const spawned = await tend.sessions.spawn({
                displayName: "Worker 1",
                launch: { executable: "sh" },
              })
              await tend.sessions.draw(spawned.id, {
                title: "TICKET-114",
                chips: ["ready"],
                tone: "active",
              })
            }
          },
        },
      })
      `,
    )
    await world.host.tick()
    expect(world.clock.pending()).toEqual([0])
    await world.clock.advance(0)
    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        (candidate.stations[0]?.sessions[0]?.card.station ?? null) !== null,
    )
    expect(snapshot.stations[0].sessions[0].card.station).toEqual({
      title: "TICKET-114",
      chips: ["ready"],
      tone: "active",
    })
    expect(snapshot.stations[0].sessions[0].card.agent).toBeNull()
  })
})

describe("the walking skeleton, end to end", () => {
  test("a station file on disk reaches the renderer's decoder with its draw", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "babysitters")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await world.host.tick()
    expect(world.clock.pending()).toEqual([0])
    await world.clock.advance(0)

    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations.length === 1 && candidate.stations[0].draw !== null,
    )
    expect(snapshot.stations[0].id).toBe("pr-babysitters")
    expect(snapshot.stations[0].title).toBe("PR Babysitters")
    expect(snapshot.stations[0].draw).toEqual({ mark: "v1" })
    expect(snapshot.stations[0].frame).toBeNull()
  })

  test("a broken edit reaches the renderer as a reload-failing frame on the running region", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "babysitters")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.station.ts"),
      stationSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await world.host.tick()
    await writeFile(
      join(directory, "tend.station.ts"),
      `throw new Error("busted edit")\nexport default {}`,
    )
    await world.host.tick()

    const snapshot = await decodeUntil(
      world,
      (candidate) => candidate.stations[0]?.frame !== null,
    )
    expect(snapshot.stations[0].title).toBe("PR Babysitters")
    expect(snapshot.stations[0].frame?.kind).toBe("reload-failing")
    expect(snapshot.stations[0].frame?.detail).toContain("busted edit")
  })
})

describe("mail over the wire — two agents, one socket (§5)", () => {
  test("a send revives a resting recipient after delivery commits", async () => {
    const world = await openWorld()
    await installStation(world, "workers", "Workers")
    const speaker = await spawnAgent(world, "Speaker")
    const listener = await spawnAgent(world, "Listener")
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === listener.id ? { ...session, alive: false } : session,
        ),
      })),
    }))

    const sent = await rawRpc(world.socketPath, speaker.token, "sessions.send", { requestId: nextKey(),
      id: listener.id,
      delivery: "queue", when: "now", body: "back to work",
    })

    expect(sent).toEqual({ status: 200, body: { delivery: "queue" } })
    await world.sessions.mailDelivery.settled()
    const revived = world.writer.current().stations[0]!.sessions.find(
      (session) => session.id === listener.id,
    )!
    expect(revived.alive).toBe(true)
    expect(revived.token).not.toBe(listener.token)
    expect(revived.mail!.messages.map(({ body }) => body)).toEqual([
      "back to work",
    ])
  })

  test("one session speaks to another, reads only its own inbox, and wakes on the next word", async () => {
    const world = await openWorld()
    await installStation(world, "workers", "Workers")
    const speaker = await spawnAgent(world, "Speaker")
    const listener = await spawnAgent(world, "Listener")

    const sent = await rawRpc(world.socketPath, speaker.token, "sessions.send", { requestId: nextKey(),
      id: listener.id,
      delivery: "queue", when: "now", body: "take PR #15",
    })
    expect(sent).toEqual({ status: 200, body: { delivery: "queue" } })

    const inbox = await rawRpc(
      world.socketPath,
      listener.token,
      "sessions.messages",
      {},
    )
    expect(inbox.status).toBe(200)
    expect(inbox.body).toEqual({
      messages: [
        {
          id: expect.stringMatching(/^msg-/),
          revision: 1,
          from: { kind: "agent", sessionId: speaker.id },
          body: "take PR #15",
          createdAt: expect.any(String),
          when: "now", meta: { delivery: "queue" },
          requestId: expect.any(String),
          spoken: false,
        },
      ],
      nextRevision: 1,
    })
    const trespass = await rawRpc(
      world.socketPath,
      listener.token,
      "sessions.messages",
      { id: speaker.id },
    )
    expect(trespass).toEqual({
      status: 400,
      body: { error: { message: "The Tend session credential has no current grant for that procedure." } },
    })

    const parked = rawRpc(world.socketPath, listener.token, "sessions.await", {
      message: { afterRevision: 1 },
    })
    await rawRpc(world.socketPath, speaker.token, "sessions.send", { requestId: nextKey(),
      id: listener.id,
      delivery: "queue", when: "now", body: "and #16",
    })
    expect(await parked).toEqual({
      status: 200,
      body: { kind: "message", revision: 2 },
    })

    const retried = { id: listener.id, body: "once", delivery: "queue", when: "now", requestId: "once-1", invocationId: "inv-mail" }
    const first = await rawRpc(
      world.socketPath,
      speaker.token,
      "sessions.send",
      retried,
    )
    const again = await rawRpc(
      world.socketPath,
      speaker.token,
      "sessions.send",
      retried,
    )
    expect([first.status, again.status]).toEqual([200, 200])

    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.stations[0]?.sessions.some(
          (session) => session.id === listener.id && session.mail.count === 3,
        ) === true,
    )
    const carried = snapshot.stations[0]!.sessions.find(
      (session) => session.id === listener.id,
    )!
    expect(carried.mail).toEqual({ revision: 3, count: 3 })
    expect(
      snapshot.stations[0]!.sessions.find(
        (session) => session.id === speaker.id,
      )!.mail,
    ).toEqual({ revision: 0, count: 0 })
  })
})

describe("session lifecycle hooks over the wire — §6's one dispatch", () => {
  const keepersSource = (log: string) => `
import { defineStation, local, type Terminal } from "tend"
import { appendFile } from "node:fs/promises"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
const note = (line: string) => appendFile(${JSON.stringify(log)}, line + "\\n")
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "keepers",
  title: "Keepers",
  machine: local({ terminal }),
  sessionCapabilities: { forSession() { return [{ resources: ["@action"], operations: ["actions.keepers.retire"] }] } },
  actions: {
    retire: {
      description: "Archive one of this station's sessions.",
      input: { id: "string" },
      async run(tend, input: { id: string }, ctx) {
        await tend.sessions.archive(input.id)
        return { retired: input.id, by: ctx.caller.kind }
      },
    },
  },
  sessionLifecycle: {
    async remove(_tend, event, ctx) {
      await note(\`remove:\${event.reason}:\${event.session.displayName}:\${ctx.id}\`)
    },
    async restore(_tend, session, ctx) {
      await note(\`restore:\${session.displayName}:\${ctx.id}\`)
    },
  },
})
`

  const installKeepers = async (world: World, log: string) => {
    const directory = join(world.stationsRoot, "keepers")
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "tend.station.ts"), keepersSource(log))
    await world.host.tick()
  }

  const logLines = async (log: string): Promise<string[]> => {
    const file = Bun.file(log)
    if (!(await file.exists())) return []
    return (await file.text()).split("\n").filter((line) => line.length > 0)
  }

  const post = async (
    world: World,
    name: string,
    input: Record<string, unknown>,
    token?: string,
  ): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      method: "POST",
      unix: world.socketPath,
      headers: {
        "content-type": "application/json",
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(input),
    })
    return { status: response.status, body: await response.json() }
  }

  test("one remove hook answers the user's wire call, the station's own closure, and an agent's action alike", async () => {
    const world = await openWorld()
    const log = join(await mkdtemp(join(tmpdir(), "tend-lifecycle-")), "hooks")
    await installKeepers(world, log)
    const alpha = await spawnAgent(world, "Alpha", "keepers")
    const beta = await spawnAgent(world, "Beta", "keepers")
    const gamma = await spawnAgent(world, "Gamma", "keepers")
    const delta = await spawnAgent(world, "Delta", "keepers")

    expect(
      world.writer
        .current()
        .stations.flatMap((station) => station.sessions)
        .map((session) => session.lifecycleOwner?.stationId),
    ).toEqual(["keepers", "keepers", "keepers", "keepers"])

    expect(await post(world, "sessions.archive", { id: alpha.id })).toEqual({
      status: 200,
      body: {},
    })
    expect(
      await post(world, "actions.keepers.retire", { id: beta.id }),
    ).toEqual({ status: 200, body: { retired: beta.id, by: "user" } })
    expect(
      await post(world, "actions.keepers.retire", { id: delta.id }, gamma.token),
    ).toEqual({ status: 200, body: { retired: delta.id, by: "agent" } })

    expect(await logLines(log)).toEqual([
      "remove:archive:Alpha:keepers",
      "remove:archive:Beta:keepers",
      "remove:archive:Delta:keepers",
    ])
    expect(
      world.writer.current().archived.map((entry) => entry.session.displayName),
    ).toEqual(["Alpha", "Beta", "Delta"])

    expect(await post(world, "sessions.restore", { id: alpha.id })).toEqual({
      status: 200,
      body: {},
    })
    expect(await logLines(log)).toEqual([
      "remove:archive:Alpha:keepers",
      "remove:archive:Beta:keepers",
      "remove:archive:Delta:keepers",
      "restore:Alpha:keepers",
    ])
    expect(
      world.writer
        .current()
        .stations.flatMap((station) => station.sessions)
        .map((session) => session.displayName)
        .sort(),
    ).toEqual(["Alpha", "Gamma"])

    expect(await post(world, "sessions.delete", { id: beta.id })).toEqual({
      status: 200,
      body: {},
    })
    expect(
      world.writer.current().archived.map((entry) => entry.session.displayName),
    ).toEqual(["Delta"])

    expect(await post(world, "sessions.archive", {}, gamma.token)).toEqual({
      status: 200,
      body: {},
    })
    expect((await logLines(log)).at(-1)).toBe("remove:archive:Gamma:keepers")
  })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
