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
import { buildProcedures } from "./procedures"
import { createSessionHost } from "./session-host"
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
  const sessions = createSessionHost({ writer, socketPath })
  const host = startContextHosting({
    contextsRoot,
    stateDirectory,
    writer,
    pollIntervalMs: 0,
    sessions,
  })
  sessions.wireHosting({
    declaredFacts: (contextId) => host.declaredFacts(contextId),
    runArrival: (contextId, session) => host.runArrival(contextId, session),
  })
  const server = await startDaemonServer({
    socketPath,
    writer,
    procedures: buildProcedures({
      sessions,
      reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
        host.reload(contextId, expectedFingerprint, retainedInvocationId),
    }),
    views: host.views,
    resolveProcedure: (name) => {
      const segments = name.split(".")
      if (segments.length !== 3 || segments[0] !== "commands") return undefined
      return (input) => host.invokeCommand(segments[1]!, segments[2]!, input)
    },
  })
  const world = { contextsRoot, writer, host, server, socketPath }
  running.push(world)
  return world
}

const contextSource = (id: string, title: string, mark: string) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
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

describe("a command over the wire — §7's complete integration", () => {
  test("POST /v1/rpc/commands.<contextId>.<command> answers the JSON result", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.context.ts"),
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
        commands: {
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
      "http://tend.local/v1/rpc/commands.workers.hello",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "brian", invocationId: "inv-1" }),
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ greeting: "hi brian" })

    /* The stored answer replays — retries are safe everywhere (§7). */
    const replay = await fetch(
      "http://tend.local/v1/rpc/commands.workers.hello",
      {
        method: "POST",
        unix: world.socketPath,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "someone-else", invocationId: "inv-1" }),
      },
    )
    expect(await replay.json()).toEqual({ greeting: "hi brian" })

    const refused = await fetch(
      "http://tend.local/v1/rpc/commands.workers.hello",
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
})

describe("views over the wire — §8", () => {
  test("a context's view bundles per fingerprint and a view-only edit waits for explicit reload", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "workers")
    await mkdir(directory, { recursive: true })
    const activationKey = `tend-activations-${crypto.randomUUID()}`
    await writeFile(
      join(directory, "tend.context.ts"),
      `
      import { defineContext, local, type Terminal } from "tend"
      const bag = globalThis as Record<string, unknown>
      bag[${JSON.stringify("KEY")}] = ((bag[${JSON.stringify("KEY")}] as number) ?? 0) + 1
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "workers",
        title: "Workers",
        machine: local({ terminal }),
      })
      `.replaceAll(JSON.stringify("KEY"), JSON.stringify(activationKey)),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `
      import { useContextView } from "tend/ui"
      export default function WorkersView() {
        const context = useContextView()
        return <h3>hand-rolled {context.title}</h3>
      }
      `,
    )
    await world.host.tick()

    const bag = globalThis as Record<string, unknown>
    expect(bag[activationKey]).toBe(1)
    const snapshot = await decodeUntil(
      world,
      (candidate) => candidate.contexts[0]?.view !== null,
    )
    const view = snapshot.contexts[0].view!
    expect(view.href).toBe(`/v1/views/workers/${view.fingerprint}`)

    const served = await fetch(`http://tend.local${view.href}`, {
      unix: world.socketPath,
    })
    expect(served.status).toBe(200)
    const source = await served.text()
    /* Browser-built: the externals read the renderer's globals, and the
       author's JSX is compiled in. */
    expect(source).toContain("tend.view.tend/ui")
    expect(source).toContain("hand-rolled")

    /* A view-only edit stands ready: old view and activation stay whole. */
    await writeFile(
      join(directory, "tend.view.tsx"),
      `
      export default function WorkersView() {
        return <h3>rewritten entirely</h3>
      }
      `,
    )
    await world.host.tick()
    const ready = await decodeUntil(
      world,
      (candidate) =>
        candidate.contexts[0]?.pendingVersion !== null,
    )
    expect(bag[activationKey]).toBe(1)
    expect(ready.contexts[0].view).toEqual(view)
    const pendingFingerprint = ready.contexts[0].pendingVersion!.fingerprint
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
        contextId: "workers",
        expectedFingerprint: pendingFingerprint,
      }),
    })
    expect(reloaded.status).toBe(200)
    const after = await decodeUntil(
      world,
      (candidate) =>
        candidate.contexts[0]?.view?.fingerprint === pendingFingerprint &&
        candidate.contexts[0]?.pendingVersion === null,
    )
    expect(after.contexts[0].view?.fingerprint).toBe(pendingFingerprint)
    expect(bag[activationKey]).toBe(1)
  })

  test("a broken view narrates reload-failing while the context keeps running", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("workers", "Workers", "v1"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `import { nothing } from "tend/ui"
export default nothing(`,
    )
    await world.host.tick()
    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        candidate.contexts[0]?.frame?.kind === "reload-failing",
    )
    expect(snapshot.contexts[0].frame?.kind).toBe("reload-failing")
    expect(snapshot.contexts[0].title).toBe("Workers")
    expect(snapshot.contexts[0].view).toBeNull()
  })
})

describe("cards over the wire — §9's slots", () => {
  test("a loop's card draw lands in the context slot on the snapshot", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "workers")
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, "tend.context.ts"),
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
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
    const snapshot = await decodeUntil(
      world,
      (candidate) =>
        (candidate.contexts[0]?.sessions[0]?.card.context ?? null) !== null,
    )
    expect(snapshot.contexts[0].sessions[0].card.context).toEqual({
      title: "TICKET-114",
      chips: ["ready"],
      tone: "active",
    })
    expect(snapshot.contexts[0].sessions[0].card.agent).toBeNull()
  })
})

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
