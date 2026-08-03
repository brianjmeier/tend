import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { startContextHosting, type ContextHost } from "./context-hosting"
import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"

const running: Array<{ host: ContextHost; writer: StateWriter }> = []

afterEach(async () => {
  for (const { host, writer } of running.splice(0)) {
    await host.stop()
    await writer.close()
  }
})

const openWorld = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-hosting-"))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  await mkdir(contextsRoot, { recursive: true })
  const writer = await openStateWriter({ stateDirectory })
  const sessions = createSessionHost({
    writer,
    socketPath: join(root, "tend.sock"),
  })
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
  running.push({ host, writer })
  return { contextsRoot, writer, host, sessions }
}

/** A working context whose loop draws a mark every pass. */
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

const writeContextDirectory = async (
  contextsRoot: string,
  name: string,
  source: string,
) => {
  const directory = join(contextsRoot, name)
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.context.ts"), source)
  return directory
}

const contextsOf = (writer: StateWriter): ContextRecord[] =>
  writer.current().contexts

const eventually = async (check: () => void): Promise<void> => {
  const deadline = Date.now() + 3_000
  for (;;) {
    try {
      check()
      return
    } catch (error) {
      if (Date.now() > deadline) throw error
      await Bun.sleep(15)
    }
  }
}

describe("the walking skeleton", () => {
  test("one context file on disk renders on the canvas, loop running", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("pr-babysitters")
    expect(context.title).toBe("PR Babysitters")
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
  })

  test("an edit hot-reloads: new title, restarted loop", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "The Babysitters", "v2"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("The Babysitters")
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2" })
    })
  })

  test("a broken edit keeps the last working version, wearing reload-failing", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("busted edit")\nexport default {}`,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.title).toBe("PR Babysitters")
    expect(context.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
    expect(context.conditions[0].detail).toContain("busted edit")

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "Fixed", "v3"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("Fixed")
    expect(contextsOf(writer)[0].conditions).toEqual([])
  })

  test("a failed entry-graph activation keeps the previous code and view together", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      import { title } from "./context-helper"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({ id: "workers", title, machine: local({ terminal }) })
      `,
    )
    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title = "Old"`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>old view</p> }`,
    )
    await host.tick()
    const first = contextsOf(writer)[0]
    const firstView = first.view!
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )

    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title =`,
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>new view</p> }`,
    )
    await host.tick()
    const failed = contextsOf(writer)[0]
    expect(failed.title).toBe("Old")
    expect(failed.view).toEqual(firstView)
    expect(host.views.get("workers", firstView.fingerprint)).toContain(
      "old view",
    )
    expect(failed.conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])

    await writeFile(
      join(directory, "context-helper.ts"),
      `export const title = "New"`,
    )
    await host.tick()
    const fixed = contextsOf(writer)[0]
    expect(fixed.title).toBe("New")
    expect(fixed.view?.fingerprint).not.toBe(firstView.fingerprint)
    expect(host.views.get("workers", fixed.view!.fingerprint)).toContain(
      "new view",
    )
  })

  test("successful view history is bounded while the newest immutable href stays served", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers", "v1"),
    )
    const fingerprints: string[] = []
    for (let version = 0; version < 18; version += 1) {
      await writeFile(
        join(directory, "tend.view.tsx"),
        `export default function View() { return <p>view ${version}</p> }`,
      )
      await host.tick()
      fingerprints.push(contextsOf(writer)[0].view!.fingerprint)
    }

    expect(host.views.get("workers", fingerprints[0]!)).toBeUndefined()
    expect(host.views.get("workers", fingerprints.at(-1)!)).toContain("view 17")
  })

  test("a non-ENOENT view stat failure keeps the last view and narrates reload-failing", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "workers",
      contextSource("workers", "Workers", "v1"),
    )
    const viewPath = join(directory, "tend.view.tsx")
    await writeFile(
      viewPath,
      `export default function View() { return <p>standing</p> }`,
    )
    await host.tick()
    const standing = contextsOf(writer)[0].view
    await unlink(viewPath)
    await symlink("tend.view.tsx", viewPath)

    await host.tick()

    expect(contextsOf(writer)[0].view).toEqual(standing)
    expect(contextsOf(writer)[0].conditions).toEqual([
      expect.objectContaining({ kind: "reload-failing" }),
    ])
  })

  test("a directory that has never built shows as a directory-titled region", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "fresh-typo",
      `import { nope } from "tend"\nexport default nope`,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("dir:fresh-typo")
    expect(context.title).toBe("fresh-typo")
    expect(context.conditions[0].kind).toBe("reload-failing")

    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("real-now", "Real Now", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual(["real-now"])
  })

  test("two directories declaring one id: neither activates, the frame names both", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(contextsOf(writer).length).toBe(1)
    expect(context.id).toBe("shared")
    expect(context.title).toBe("shared")
    expect(context.conditions[0].kind).toBe("duplicate-id")
    expect(context.conditions[0].detail).toContain("alpha")
    expect(context.conditions[0].detail).toContain("beta")
    /* Neither activated: no loop, no draw — give a would-be loop a moment. */
    await Bun.sleep(50)
    expect(context.draw).toBeNull()
  })

  test("a running context outlives a late duplicate, frozen at its version", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "a" })
    })
    const betaDirectory = await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.title).toBe("Alpha")
    expect(context.conditions[0].kind).toBe("duplicate-id")

    await rm(betaDirectory, { recursive: true })
    await host.tick()
    expect(contextsOf(writer)[0].conditions).toEqual([])
    expect(contextsOf(writer)[0].title).toBe("Alpha")
  })

  test("a running context outlives a late duplicate that sorts FIRST", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "zzz",
      contextSource("shared", "The Real One", "real"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "real" })
    })
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: [
          {
            id: "sess-1",
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { context: null, agent: null },
          },
        ],
      })),
    }))
    await writeContextDirectory(
      contextsRoot,
      "aaa",
      contextSource("shared", "The Impostor", "impostor"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(contextsOf(writer).length).toBe(1)
    expect(context.title).toBe("The Real One")
    expect(context.draw).toEqual({ mark: "real" })
    expect(context.sessions.length).toBe(1)
    expect(context.conditions[0].kind).toBe("duplicate-id")
  })

  test("a superseded activation's straggler draw never lands", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "V1",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run(tend) {
            await Bun.sleep(150)
            await tend.draw({ from: "v1-stale" })
          },
        },
      })
      `,
    )
    await host.tick()
    /* v1's first run is now mid-sleep. Reload to v2 before it wakes. */
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("pr-babysitters", "V2", "v2-live"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    })
    /* Let v1's straggler wake, try to draw, and be refused. */
    await Bun.sleep(250)
    expect(contextsOf(writer)[0].draw).toEqual({ mark: "v2-live" })
    expect(contextsOf(writer)[0].title).toBe("V2")
  })

  test("a reload to a loop-less config takes loop-failing off the frame", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "Failing",
        machine: local({ terminal }),
        loop: {
          every: "30s",
          async run() {
            throw new Error("boom")
          },
        },
      })
      `,
    )
    await host.tick()
    await eventually(() => {
      expect(
        contextsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "loop-failing",
        ),
      ).toBe(true)
    })
    await writeFile(
      join(directory, "tend.context.ts"),
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "pr-babysitters",
        title: "Loopless",
        machine: local({ terminal }),
      })
      `,
    )
    await host.tick()
    expect(contextsOf(writer)[0].title).toBe("Loopless")
    expect(contextsOf(writer)[0].conditions).toEqual([])
  })

  test("a removed directory with no sessions leaves the canvas", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer).length).toBe(1)
    await rm(directory, { recursive: true })
    await host.tick()
    expect(contextsOf(writer)).toEqual([])
  })

  test("a removed directory with sessions keeps its region under context-unavailable", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await writeFile(
      join(directory, "tend.view.tsx"),
      `export default function View() { return <p>custom</p> }`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].view).not.toBeNull()
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: [
          {
            id: "sess-1",
            displayName: "PR #15",
            alive: true,
            machine: "local",
            terminal: "fake",
            terminalSessionId: "t-1",
            token: "tok",
            launch: { executable: "sh" },
            card: { context: null, agent: null },
          },
        ],
      })),
    }))
    await rm(directory, { recursive: true })
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("pr-babysitters")
    expect(context.sessions.length).toBe(1)
    expect(context.conditions).toEqual([
      expect.objectContaining({ kind: "context-unavailable" }),
    ])
    expect(context.view).toBeNull()
  })

  test("a changed id removes one context and adds another", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("old-name", "Old", "v1"),
    )
    await host.tick()
    expect(contextsOf(writer)[0].id).toBe("old-name")
    await writeFile(
      join(directory, "tend.context.ts"),
      contextSource("new-name", "New", "v2"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual(["new-name"])
  })

  test("an ssh context is refused until machines land, with the reason named", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "remote",
      `
      import { defineContext, ssh, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "remote",
        title: "Remote",
        machine: ssh({ host: "dev-brian", terminal }),
      })
      `,
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("dir:remote")
    expect(context.conditions[0].detail).toContain("ssh")
  })

  test("a context's loop spawns into itself through the wired session host", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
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
              await tend.sessions.spawn({
                displayName: "Worker 1",
                launch: { executable: "sh" },
              })
            }
          },
        },
      })
      `,
    )
    await host.tick()
    await eventually(() => {
      const [context] = contextsOf(writer)
      expect(context.sessions.length).toBe(1)
    })
    const [session] = contextsOf(writer)[0].sessions
    expect(session.displayName).toBe("Worker 1")
    expect(session.terminal).toBe("fake")
    expect(session.machine).toBe("local")
    expect(session.alive).toBe(true)
    expect(session.token.length).toBeGreaterThan(0)
  })

  test("a command runs with validated input, the handle, and fresh props", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "workers",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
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
            description: "Say hello and paint it.",
            input: { name: "string", shout: { type: "boolean", optional: true } },
            async run(tend, input: { name: string; shout?: boolean }, ctx) {
              await tend.draw({ greeted: input.name })
              return {
                greeting: input.shout ? input.name.toUpperCase() : input.name,
                sessions: ctx.sessions.length,
              }
            },
          },
        },
      })
      `,
    )
    await host.tick()
    const result = await host.invokeCommand("workers", "hello", {
      name: "brian",
      shout: true,
    })
    expect(result).toEqual({ greeting: "BRIAN", sessions: 0 })
    expect(contextsOf(writer)[0].draw).toEqual({ greeted: "brian" })

    await expect(
      host.invokeCommand("workers", "hello", { shout: true }),
    ).rejects.toThrow(/name/)
    await expect(
      host.invokeCommand("workers", "hello", { name: "x", extra: 1 }),
    ).rejects.toThrow(/extra/)
    await expect(
      host.invokeCommand("workers", "nope", {}),
    ).rejects.toThrow(/nope/)
    await expect(host.invokeCommand("ghost", "hello", {})).rejects.toThrow(
      /ghost/,
    )
  })

  test("a real move greets its arrival; a throwing arrival wears the frame", async () => {
    const { contextsRoot, writer, host, sessions } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "source",
      contextSource("source", "Source", "s"),
    )
    await writeContextDirectory(
      contextsRoot,
      "greeting",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-9",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "greeting",
        title: "Greeting",
        machine: local({ terminal }),
        arrival: {
          async run(tend, session) {
            if (session.displayName.includes("bad")) {
              throw new Error("this one is refused at the door")
            }
            await tend.draw({ greeted: session.displayName })
          },
        },
      })
      `,
    )
    await host.tick()
    const spawn = await sessions
      .verbsFor("source")
      .spawn({ displayName: "Welcome", launch: { executable: "sh" } })
    await sessions.verbsFor("source").move(spawn.id, "greeting")
    await eventually(() => {
      const greeting = contextsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.sessions.length).toBe(1)
      expect(greeting.draw).toEqual({ greeted: "Welcome" })
    })

    const bad = await sessions
      .verbsFor("source")
      .spawn({ displayName: "bad apple", launch: { executable: "sh" } })
    await sessions.verbsFor("source").move(bad.id, "greeting")
    await eventually(() => {
      const greeting = contextsOf(writer).find((c) => c.id === "greeting")!
      expect(greeting.conditions).toEqual([
        { kind: "arrival-failing", detail: "this one is refused at the door" },
      ])
    })
  })

  test("an arrival finishing after replacement cannot narrate on the new activation", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const gateSymbol = Symbol.for("tend.test.replaced-arrival")
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    Reflect.set(globalThis, gateSymbol, () => {
      entered()
      return gate
    })
    const directory = await writeContextDirectory(
      contextsRoot,
      "greeting",
      `
      import { defineContext, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: async () => "t-1",
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineContext({
        id: "greeting",
        title: "Old greeting",
        machine: local({ terminal }),
        arrival: {
          async run() {
            await (globalThis as any)[Symbol.for("tend.test.replaced-arrival")]()
            throw new Error("obsolete arrival failure")
          },
        },
      })
      `,
    )
    try {
      await host.tick()
      const pending = host.runArrival("greeting", {
        id: "sess-1",
        displayName: "Hello",
        alive: true,
      })
      await started
      await writeFile(
        join(directory, "tend.context.ts"),
        contextSource("greeting", "New greeting", "new"),
      )
      await host.tick()
      release()
      await pending

      expect(contextsOf(writer)[0].title).toBe("New greeting")
      expect(
        contextsOf(writer)[0].conditions.some(
          (condition) => condition.kind === "arrival-failing",
        ),
      ).toBe(false)
    } finally {
      Reflect.deleteProperty(globalThis, gateSymbol)
    }
  })

  test("a duplicate standoff over a dormant record keeps its sessions (§11)", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    /* A record with sessions whose directory is gone — the daemon knows it
       only from the document (a restart, or a removed dir). */
    await writer.write((document) => ({
      ...document,
      contexts: [
        {
          id: "shared",
          title: "The Real Title",
          draw: { standing: true },
          view: {
            href: "/v1/views/shared/stale",
            fingerprint: "stale",
          },
          conditions: [],
          sessions: [
            {
              id: "sess-1",
              displayName: "Survivor",
              alive: true,
              machine: "local",
              terminal: "fake",
              terminalSessionId: "t-1",
              token: "tok",
              launch: { executable: "sh" },
              card: { context: null, agent: null },
            },
          ],
        },
      ],
    }))
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("shared", "Alpha", "a"),
    )
    await writeContextDirectory(
      contextsRoot,
      "beta",
      contextSource("shared", "Beta", "b"),
    )
    await host.tick()
    const [context] = contextsOf(writer)
    expect(context.id).toBe("shared")
    expect(context.title).toBe("The Real Title")
    expect(context.draw).toEqual({ standing: true })
    expect(context.sessions.length).toBe(1)
    expect(context.conditions[0].kind).toBe("duplicate-id")
    expect(context.view).toBeNull()
  })

  test("the canvas order is the sorted discovery order", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    await writeContextDirectory(
      contextsRoot,
      "zulu",
      contextSource("zulu-context", "Z", "z"),
    )
    await writeContextDirectory(
      contextsRoot,
      "alpha",
      contextSource("alpha-context", "A", "a"),
    )
    await host.tick()
    expect(contextsOf(writer).map((entry) => entry.id)).toEqual([
      "alpha-context",
      "zulu-context",
    ])
  })

  test("draws persist across a reload — the region is not blanked", async () => {
    const { contextsRoot, writer, host } = await openWorld()
    const directory = await writeContextDirectory(
      contextsRoot,
      "babysitters",
      contextSource("pr-babysitters", "PR Babysitters", "v1"),
    )
    await host.tick()
    await eventually(() => {
      expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
    })
    /* The broken edit must not blank what the working version drew. */
    await writeFile(
      join(directory, "tend.context.ts"),
      `throw new Error("busted")\nexport default {}`,
    )
    await host.tick()
    expect(contextsOf(writer)[0].draw).toEqual({ mark: "v1" })
  })
})
