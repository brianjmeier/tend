import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"
import type { Launch, Terminal } from "./tend/index"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

/** A scriptable Terminal that records calls and controls liveness. */
const fakeTerminal = (id = "fake") => {
  const spawns: Launch[] = []
  const kills: string[] = []
  const living = new Set<string>()
  let spawnFailure: string | undefined
  let aliveFailure: string | undefined
  let counter = 0
  const terminal: Terminal = {
    id,
    spawn: async (launch) => {
      if (spawnFailure !== undefined) throw new Error(spawnFailure)
      spawns.push(launch)
      counter += 1
      const name = `${id}-${counter}`
      living.add(name)
      return name
    },
    alive: async (sessionId) => {
      if (aliveFailure !== undefined) throw new Error(aliveFailure)
      return living.has(sessionId)
    },
    kill: async (sessionId) => {
      kills.push(sessionId)
      living.delete(sessionId)
    },
    attach: (sessionId) => ({ argv: [id, "attach", sessionId] }),
  }
  return {
    terminal,
    spawns,
    kills,
    living,
    failSpawns: (message?: string) => {
      spawnFailure = message
    },
    failAlive: (message?: string) => {
      aliveFailure = message
    },
  }
}

const openWorld = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-sessions-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [bareContext("workers"), bareContext("planner")],
  }))
  const fake = fakeTerminal()
  const host = createSessionHost({
    writer,
    socketPath: "/tmp/test-tend.sock",
  })
  host.registerAdapter("workers", fake.terminal)
  host.registerAdapter("planner", fake.terminal)
  return { writer, host, fake }
}

const sessionsOf = (writer: StateWriter, contextId: string) =>
  writer.current().contexts.find((context) => context.id === contextId)
    ?.sessions ?? []

const conditionsOf = (writer: StateWriter, contextId: string) =>
  writer.current().contexts.find((context) => context.id === contextId)
    ?.conditions ?? []

describe("spawn", () => {
  test("a spawned session lands in the document with its facts recorded", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "TICKET-114",
      launch: { executable: "/bin/zsh", args: ["-lc", "work"], cwd: "/tmp" },
    })
    const [session] = sessionsOf(writer, "workers")
    expect(session.id).toBe(id)
    expect(session.displayName).toBe("TICKET-114")
    expect(session.alive).toBe(true)
    expect(session.machine).toBe("local")
    expect(session.terminal).toBe("fake")
    expect(session.terminalSessionId).toBe("fake-1")
    expect(session.token.length).toBeGreaterThanOrEqual(16)
    /* The recorded launch is the author's, verbatim — the credential is
       injected at the terminal, never recorded. */
    expect(session.launch).toEqual({
      executable: "/bin/zsh",
      args: ["-lc", "work"],
      cwd: "/tmp",
    })
    expect(session.card).toEqual({ context: null, agent: null })
    const [spawned] = fake.spawns
    expect(spawned.env?.TEND_SOCKET).toBe("/tmp/test-tend.sock")
    expect(spawned.env?.TEND_SESSION_TOKEN).toBe(session.token)
    await writer.close()
  })

  test("sessions append in spawn order", async () => {
    const { writer, host } = await openWorld()
    const verbs = host.verbsFor("workers")
    await verbs.spawn({ displayName: "One", launch: { executable: "sh" } })
    await verbs.spawn({ displayName: "Two", launch: { executable: "sh" } })
    expect(sessionsOf(writer, "workers").map((s) => s.displayName)).toEqual([
      "One",
      "Two",
    ])
    await writer.close()
  })

  test("a spawn into a context that is not on the canvas is refused", async () => {
    const { writer, host } = await openWorld()
    await expect(
      host.verbsFor("gone").spawn({
        displayName: "X",
        launch: { executable: "sh" },
      }),
    ).rejects.toThrow(/gone/)
    await writer.close()
  })

  test("a malformed display name or launch is refused before the terminal hears anything", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    await expect(
      verbs.spawn({ displayName: "  padded  ", launch: { executable: "sh" } }),
    ).rejects.toThrow(/display name/i)
    await expect(
      verbs.spawn({ displayName: "Fine", launch: { executable: "" } }),
    ).rejects.toThrow(/executable/)
    await expect(
      verbs.spawn({
        displayName: "Fine",
        launch: { executable: "sh", env: { OK: 1 as never } },
      }),
    ).rejects.toThrow(/env/)
    expect(fake.spawns.length).toBe(0)
    await writer.close()
  })

  test("a failing adapter wears the frame and speaks; the next success clears it", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    fake.failSpawns("zellij fell over")
    await expect(
      verbs.spawn({ displayName: "X", launch: { executable: "sh" } }),
    ).rejects.toThrow(/zellij fell over/)
    expect(conditionsOf(writer, "workers")).toEqual([
      { kind: "adapter-failing", detail: "zellij fell over" },
    ])
    fake.failSpawns(undefined)
    await verbs.spawn({ displayName: "X", launch: { executable: "sh" } })
    expect(conditionsOf(writer, "workers")).toEqual([])
    await writer.close()
  })
})

describe("kill", () => {
  test("kill removes the session from the canvas and stops it in the terminal", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await verbs.kill(id)
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(fake.kills).toEqual(["fake-1"])
    await writer.close()
  })

  test("a context cannot kill another context's session; the user can", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("planner").kill(id)).rejects.toThrow(/workers/)
    await host.userVerbs().kill(id)
    expect(sessionsOf(writer, "workers")).toEqual([])
    await writer.close()
  })

  test("killing an unknown session is refused speakably", async () => {
    const { writer, host } = await openWorld()
    await expect(host.userVerbs().kill("sess-nope")).rejects.toThrow(
      /sess-nope/,
    )
    await writer.close()
  })
})

describe("revive", () => {
  test("revive clears the remnant, re-runs the recorded launch, and re-mints the token", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "/bin/zsh", args: ["-lc", "work"] },
    })
    const before = sessionsOf(writer, "workers")[0]
    /* The process dies on its own; the poll notices. */
    fake.living.clear()
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(false)

    await verbs.revive(id)
    const after = sessionsOf(writer, "workers")[0]
    expect(after.id).toBe(id)
    expect(after.alive).toBe(true)
    expect(after.terminalSessionId).toBe("fake-2")
    expect(after.token).not.toBe(before.token)
    expect(fake.kills).toEqual(["fake-1"])
    expect(fake.spawns[1].executable).toBe("/bin/zsh")
    expect(fake.spawns[1].env?.TEND_SESSION_TOKEN).toBe(after.token)
    await writer.close()
  })

  test("reviving an alive session is a successful no-op", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await verbs.revive(id)
    expect(fake.spawns.length).toBe(1)
    expect(fake.kills.length).toBe(0)
    await writer.close()
  })
})

describe("the alive poll", () => {
  test("a death flips the fact; a healthy pass writes nothing", async () => {
    const { writer, host, fake } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await host.pollOnce()
    const settled = writer.current().revision
    await host.pollOnce()
    expect(writer.current().revision).toBe(settled)
    fake.living.clear()
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(false)
    expect(writer.current().revision).toBe(settled + 1)
    await writer.close()
  })

  test("an adapter that cannot answer wears the frame until it can", async () => {
    const { writer, host, fake } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    fake.failAlive("zellij state is unreadable")
    await host.pollOnce()
    expect(conditionsOf(writer, "workers")).toEqual([
      { kind: "adapter-failing", detail: "zellij state is unreadable" },
    ])
    fake.failAlive(undefined)
    await host.pollOnce()
    expect(conditionsOf(writer, "workers")).toEqual([])
    await writer.close()
  })

  test("a session whose adapter is gone keeps its last-known fact, quietly", async () => {
    const { writer, host } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    host.unregisterAdapter("workers")
    const before = writer.current().revision
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    expect(writer.current().revision).toBe(before)
    await writer.close()
  })
})

describe("move", () => {
  const wireWorld = async () => {
    const world = await openWorld()
    const arrivals: Array<{ contextId: string; sessionId: string }> = []
    world.host.wireHosting({
      declaredFacts: (contextId) =>
        contextId === "workers" || contextId === "planner"
          ? { machine: "local", terminal: "fake" }
          : contextId === "elsewhere"
            ? { machine: "local", terminal: "other" }
            : undefined,
      runArrival: async (contextId, session) => {
        arrivals.push({ contextId, sessionId: session.id })
      },
    })
    return { ...world, arrivals }
  }

  test("a move changes ownership only: appended to the destination, context slot cleared, agent slot riding", async () => {
    const { writer, host, arrivals } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          card: { context: { note: "from workers" }, agent: { hand: "mine" } },
        })),
      })),
    }))
    await host.verbsFor("workers").move(id, "planner")
    expect(sessionsOf(writer, "workers")).toEqual([])
    const [moved] = sessionsOf(writer, "planner")
    expect(moved.id).toBe(id)
    expect(moved.card.context).toBeNull()
    expect(moved.card.agent).toEqual({ hand: "mine" })
    /* Only a move triggers arrival — and this one did. */
    expect(arrivals).toEqual([{ contextId: "planner", sessionId: id }])
    await writer.close()
  })

  test("a spawn is not an arrival", async () => {
    const { writer, host, arrivals } = await wireWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    expect(arrivals).toEqual([])
    await writer.close()
  })

  test("unlike homes are a labeled error", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(
      host.verbsFor("workers").move(id, "elsewhere"),
    ).rejects.toThrow(/terminal|machine/)
    expect(sessionsOf(writer, "workers").length).toBe(1)
    await writer.close()
  })

  test("move belongs to the current owner — and to the user", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("planner").move(id, "planner")).rejects.toThrow(
      /workers/,
    )
    await host.userVerbs().move(id, "planner")
    expect(sessionsOf(writer, "planner").length).toBe(1)
    /* The new owner moves it back. */
    await host.verbsFor("planner").move(id, "workers")
    expect(sessionsOf(writer, "workers").length).toBe(1)
    await writer.close()
  })

  test("a destination that is not running is refused speakably", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("workers").move(id, "ghost")).rejects.toThrow(
      /ghost/,
    )
    await writer.close()
  })
})

describe("attach", () => {
  test("the attach command comes from the session's own recorded terminal", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    expect(host.attachCommandFor(id)).toEqual({
      argv: ["fake", "attach", "fake-1"],
    })
    await writer.close()
  })

  test("an unknown session or a gone adapter refuses speakably", async () => {
    const { writer, host } = await openWorld()
    expect(() => host.attachCommandFor("sess-nope")).toThrow(/sess-nope/)
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    host.unregisterAdapter("workers")
    /* Still reachable: the instance is remembered by Terminal.id. */
    expect(host.attachCommandFor(id).argv[0]).toBe("fake")
    await writer.close()
  })
})

describe("archive, restore, rename — amendment 01", () => {
  test("archive shelves the record whole and kills the terminal's session", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(fake.kills).toEqual(["fake-1"])
    const [entry] = writer.current().archived
    expect(entry.contextId).toBe("workers")
    expect(entry.session.id).toBe(id)
    expect(entry.session.alive).toBe(false)
    expect(entry.session.launch).toEqual({ executable: "sh" })
    await writer.close()
  })

  test("restore returns it to its owner, alive false, revivable", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    await host.userVerbs().restore(id)
    expect(writer.current().archived).toEqual([])
    const [session] = sessionsOf(writer, "workers")
    expect(session.id).toBe(id)
    expect(session.alive).toBe(false)
    await host.verbsFor("workers").revive(id)
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    expect(fake.spawns.length).toBe(2)
    await writer.close()
  })

  test("restore into a missing owner is refused speakably", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.filter((context) => context.id !== "workers"),
    }))
    await expect(host.userVerbs().restore(id)).rejects.toThrow(/workers/)
    await writer.close()
  })

  test("rename validates like spawn and respects the walls", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Old name",
      launch: { executable: "sh" },
    })
    await expect(
      host.verbsFor("workers").rename(id, "  padded  "),
    ).rejects.toThrow(/display name/i)
    await expect(
      host.verbsFor("planner").rename(id, "Stolen"),
    ).rejects.toThrow(/workers/)
    await host.verbsFor("workers").rename(id, "New name")
    expect(sessionsOf(writer, "workers")[0].displayName).toBe("New name")
    await writer.close()
  })

  test("the archived read answers the drawer's list", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelved one",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(id)
    expect(host.userVerbs().archived()).toEqual([
      { contextId: "workers", id, displayName: "Shelved one" },
    ])
    await writer.close()
  })
})

describe("the user's procedures", () => {
  test("spawnInto reaches any context; the input is validated strictly", async () => {
    const { writer, host } = await openWorld()
    const user = host.userVerbs()
    const { id } = await user.spawnInto("planner", {
      displayName: "From the app",
      launch: { executable: "sh" },
    })
    expect(sessionsOf(writer, "planner")[0].id).toBe(id)
    await expect(
      user.spawnInto("planner", {
        displayName: "X",
        launch: { executable: "sh", extra: true } as never,
      }),
    ).rejects.toThrow(/extra/)
    await writer.close()
  })

  test("revive works for the user on any context's session", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    await host.userVerbs().revive(id)
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    await writer.close()
  })
})
