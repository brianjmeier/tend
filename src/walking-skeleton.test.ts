import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createCanvasStreamConsumer,
} from "../ui/src/canvas-stream"
import type { TendCanvasSnapshot } from "../ui/src/client"
import { startContextHosting, type ContextHost } from "./context-hosting"
import { startDaemonServer, type DaemonServer } from "./daemon-server"
import { openStateWriter, type StateWriter } from "./state-writer"

/**
 * The walking skeleton, proven end to end: a context file on disk, the real
 * daemon (writer + hosting + wire), a unix socket, and the renderer's own
 * decoder on the other side. What this asserts is the §13 acceptance —
 * "one context file on disk renders on the canvas" — with no fakes between
 * the file and the pixels' input.
 */

type World = {
  contextsRoot: string
  writer: StateWriter
  host: ContextHost
  server: DaemonServer
  socketPath: string
}

const running: World[] = []

afterEach(async () => {
  for (const world of running.splice(0)) {
    await world.server.stop()
    await world.host.stop()
    await world.writer.close()
  }
})

const openWorld = async (): Promise<World> => {
  const root = await mkdtemp(join(tmpdir(), "tend-skeleton-"))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  await mkdir(contextsRoot, { recursive: true })
  const writer = await openStateWriter({ stateDirectory })
  const host = startContextHosting({
    contextsRoot,
    stateDirectory,
    writer,
    pollIntervalMs: 0,
  })
  const server = await startDaemonServer({ socketPath, writer, procedures: {} })
  const world = { contextsRoot, writer, host, server, socketPath }
  running.push(world)
  return world
}

const contextSource = (id: string, title: string, mark: string) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: async () => "t-1",
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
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

/** Read the stream through the RENDERER's decoder until `accept` says done. */
const decodeUntil = async (
  world: World,
  accept: (snapshot: TendCanvasSnapshot) => boolean,
): Promise<TendCanvasSnapshot> => {
  const response = await fetch("http://tend.local/v1/canvas/stream", {
    unix: world.socketPath,
  })
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  let answer: TendCanvasSnapshot | undefined
  const failures: string[] = []
  const consumer = createCanvasStreamConsumer({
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
  const deadline = Date.now() + 5_000
  while (answer === undefined && failures.length === 0) {
    if (Date.now() > deadline) throw new Error("the canvas never arrived")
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

describe("the walking skeleton, end to end", () => {
  test("a context file on disk reaches the renderer's decoder with its draw", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "babysitters")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await world.host.tick()

    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.contexts.length === 1 && candidate.contexts[0].draw !== null,
    )
    expect(snapshot.contexts[0].id).toBe("pr-babysitters")
    expect(snapshot.contexts[0].title).toBe("PR Babysitters")
    expect(snapshot.contexts[0].draw).toEqual({ mark: "v1" })
    expect(snapshot.contexts[0].frame).toBeNull()
  })

  test("a broken edit reaches the renderer as a reload-failing frame on the running region", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "babysitters")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await world.host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("busted edit")\nexport default {}`,
    )
    await world.host.tick()

    const snapshot = await decodeUntil(
      world,
      (candidate) => candidate.contexts[0]?.frame !== null,
    )
    expect(snapshot.contexts[0].title).toBe("PR Babysitters")
    expect(snapshot.contexts[0].frame?.kind).toBe("reload-failing")
    expect(snapshot.contexts[0].frame?.detail).toContain("busted edit")
  })
})
