import { describe, expect, spyOn, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"
import { makeTendHandle } from "./tend-handle"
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

describe("the arc-B review pins", () => {
  test("a context reloaded onto a different terminal cannot answer its old sessions (F2)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Old universe",
      launch: { executable: "sh" },
    })
    /* The reload declares a DIFFERENT terminal for the context. */
    const other = fakeTerminal("other")
    host.registerAdapter("workers", other.terminal)
    /* The old session's verbs still resolve its recorded universe. */
    expect(host.attachCommandFor(id).argv[0]).toBe("fake")
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    await host.userVerbs().kill(id)
    expect(fake.kills).toEqual(["fake-1"])
    expect(other.kills).toEqual([])
    await writer.close()
  })

  test("a second restore refuses instead of duplicating (F3)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Once only",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(id)
    const [first, second] = await Promise.allSettled([
      host.userVerbs().restore(id),
      host.userVerbs().restore(id),
    ])
    expect([first.status, second.status].sort()).toEqual([
      "fulfilled",
      "rejected",
    ])
    expect(sessionsOf(writer, "workers").length).toBe(1)
    expect(writer.current().archived).toEqual([])
    await writer.close()
  })

  test("a kill winning the archive's adapter window makes the archive refuse (F3a)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested",
      launch: { executable: "sh" },
    })
    /* Hold the archive's adapter kill open while a user kill commits. */
    let release: (() => void) | undefined
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    const original = fake.terminal.kill.bind(fake.terminal)
    let firstKill = true
    ;(fake.terminal as { kill: (id: string) => Promise<void> }).kill = async (
      terminalId,
    ) => {
      if (firstKill) {
        firstKill = false
        await gated
      }
      return original(terminalId)
    }
    const archive = host.verbsFor("workers").archive(id)
    await Bun.sleep(10)
    await host.userVerbs().kill(id)
    release?.()
    await expect(archive).rejects.toThrow(/mid-archive/)
    expect(writer.current().archived).toEqual([])
    expect(sessionsOf(writer, "workers")).toEqual([])
    await writer.close()
  })

  test("move authority is the owner at commit, not at precheck (F4)", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting({
      declaredFacts: (contextId) =>
        contextId === "workers" || contextId === "planner"
          ? { machine: "local", terminal: "fake" }
          : undefined,
      runArrival: async () => {},
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested",
      launch: { executable: "sh" },
    })
    const results = await Promise.allSettled([
      host.userVerbs().move(id, "planner"),
      host.verbsFor("workers").move(id, "workers"),
    ])
    expect(results[0].status).toBe("fulfilled")
    expect(results[1].status).toBe("rejected")
    expect(sessionsOf(writer, "planner").length).toBe(1)
    await writer.close()
  })

  test("a context card draw rechecks ownership behind a queued move", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting({
      declaredFacts: (contextId) =>
        contextId === "workers" || contextId === "planner"
          ? { machine: "local", terminal: "fake" }
          : undefined,
      runArrival: async () => {},
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested card",
      launch: { executable: "sh" },
    })

    const move = host.userVerbs().move(id, "planner")
    const staleDraw = host.verbsFor("workers").draw(id, { title: "old owner" })
    const [moveResult, drawResult] = await Promise.allSettled([move, staleDraw])

    expect(moveResult.status).toBe("fulfilled")
    expect(drawResult.status).toBe("rejected")
    expect(sessionsOf(writer, "planner")[0].card.context).toBeNull()
    await writer.close()
  })

  test("a move rechecks the destination's current terminal facts at commit", async () => {
    const { writer, host } = await openWorld()
    let plannerTerminal = "fake"
    host.wireHosting({
      declaredFacts: (contextId) =>
        contextId === "workers"
          ? { machine: "local", terminal: "fake" }
          : contextId === "planner"
            ? { machine: "local", terminal: plannerTerminal }
            : undefined,
      runArrival: async () => {},
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Destination lease",
      launch: { executable: "sh" },
    })

    const moving = host.verbsFor("workers").move(id, "planner")
    plannerTerminal = "other"

    await expect(moving).rejects.toThrow(/same machine and terminal/)
    expect(sessionsOf(writer, "workers")).toHaveLength(1)
    expect(sessionsOf(writer, "planner")).toHaveLength(0)
    await writer.close()
  })

  test("two concurrent revives commit exactly one terminal incarnation", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "One incarnation",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    let entered = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalSpawn = fake.terminal.spawn.bind(fake.terminal)
    let bothEntered!: () => void
    const started = new Promise<void>((resolve) => {
      bothEntered = resolve
    })
    ;(fake.terminal as { spawn: (launch: Launch) => Promise<string> }).spawn =
      async (launch) => {
        entered += 1
        if (entered === 2) bothEntered()
        await gate
        return originalSpawn(launch)
      }

    const first = host.verbsFor("workers").revive(id)
    const second = host.verbsFor("workers").revive(id)
    await started
    release()
    const results = await Promise.allSettled([first, second])

    expect(results.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ])
    const recorded = sessionsOf(writer, "workers")[0]
    expect(recorded.alive).toBe(true)
    expect([...fake.living]).toEqual([recorded.terminalSessionId!])
    await writer.close()
  })

  test.each(["kill", "archive"] as const)(
    "a delayed %s of an old terminal incarnation cannot remove a revived one",
    async (verb) => {
      const { writer, host, fake } = await openWorld()
      const { id } = await host.verbsFor("workers").spawn({
        displayName: "Incarnation race",
        launch: { executable: "sh" },
      })
      fake.living.clear()
      await host.pollOnce()
      let release!: () => void
      let entered!: () => void
      const started = new Promise<void>((resolve) => {
        entered = resolve
      })
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const originalKill = fake.terminal.kill.bind(fake.terminal)
      let firstKill = true
      ;(fake.terminal as { kill: (id: string) => Promise<void> }).kill = async (
        terminalId,
      ) => {
        if (firstKill) {
          firstKill = false
          entered()
          await gate
        }
        await originalKill(terminalId)
      }

      const losing = host.verbsFor("workers")[verb](id)
      await started
      await host.verbsFor("workers").revive(id)
      const revived = sessionsOf(writer, "workers")[0]
      release()

      /* The genuine trigger of the mid-kill/mid-archive sentence: a revive
         mid-verb changed the terminalSessionId, a world this commit never
         judged — the sentence is honest here, and only here. */
      await expect(losing).rejects.toThrow(`left the canvas mid-${verb}`)
      expect(sessionsOf(writer, "workers")).toEqual([revived])
      expect(revived.alive).toBe(true)
      expect(fake.living.has(revived.terminalSessionId!)).toBe(true)
      await writer.close()
    },
  )

  test("a revoked activation cannot remove a session after its adapter kill returns", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Lease",
      launch: { executable: "sh" },
    })
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    ;(fake.terminal as { kill: (id: string) => Promise<void> }).kill = async (
      terminalId,
    ) => {
      entered()
      await gate
      await originalKill(terminalId)
    }
    let revoked = false
    const tend = makeTendHandle({
      contextId: "workers",
      writer,
      sessionVerbs: (lease) => host.verbsFor("workers", lease),
      revoked: () => revoked,
    })

    const killing = tend.sessions.kill(id)
    await started
    revoked = true
    release()

    await expect(killing).rejects.toThrow(/retired activation/)
    expect(sessionsOf(writer, "workers")).toEqual([
      expect.objectContaining({ id, alive: false }),
    ])
    await writer.close()
  })

  test("a revive whose session was killed mid-spawn cleans its orphan (F5)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Fragile",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    /* Hold the revive's spawn open while a kill commits. */
    let release: (() => void) | undefined
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    const original = fake.terminal.spawn.bind(fake.terminal)
    ;(fake.terminal as { spawn: (launch: Launch) => Promise<string> }).spawn =
      async (launch) => {
        await gated
        return original(launch)
      }
    const revive = host.verbsFor("workers").revive(id)
    await Bun.sleep(10)
    await host.userVerbs().kill(id)
    release?.()
    await expect(revive).rejects.toThrow(/mid-revive/)
    /* The freshly spawned terminal session did not leak. */
    expect(fake.kills).toContain("fake-2")
    expect(sessionsOf(writer, "workers")).toEqual([])
    await writer.close()
  })

  test("attaching a dead session says to revive it first (F9)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dead",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    expect(() => host.attachCommandFor(id)).toThrow(/revive it first/)
    await writer.close()
  })
})

describe("the arc-C review pins — CAS width", () => {
  /** The poll's death-write, queued but uncommitted when a verb prechecks —
   *  the F2 window, deterministically: the writer applies in arrival order. */
  const queueDeathOf = (writer: StateWriter, id: string) =>
    writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) =>
          session.id === id ? { ...session, alive: false } : session,
        ),
      })),
    }))

  test.each(["kill", "archive"] as const)(
    "a %s racing its own adapter kill against the alive-poll commits the converged death (F1)",
    async (verb) => {
      const { writer, host, fake } = await openWorld()
      const { id } = await host.verbsFor("workers").spawn({
        displayName: "Converged",
        launch: { executable: "sh" },
      })
      /* The review's repro: the poll's alive() is in flight when the verb's
         own adapter.kill lands, and the poll's death-write commits before
         the verb's commit. The record then wears the SAME terminalSessionId,
         freshly dead — the verb's own fact converged, never a refusal. */
      let releaseAlive!: () => void
      const aliveGate = new Promise<void>((resolve) => {
        releaseAlive = resolve
      })
      const originalAlive = fake.terminal.alive.bind(fake.terminal)
      ;(fake.terminal as {
        alive: (id: string) => Promise<boolean>
      }).alive = async (terminalId) => {
        await aliveGate
        return originalAlive(terminalId)
      }
      const poll = host.pollOnce()
      const originalKill = fake.terminal.kill.bind(fake.terminal)
      ;(fake.terminal as { kill: (id: string) => Promise<void> }).kill =
        async (terminalId) => {
          await originalKill(terminalId)
          releaseAlive()
          await poll
        }

      await host.verbsFor("workers")[verb](id)

      expect(sessionsOf(writer, "workers")).toEqual([])
      if (verb === "archive") {
        const [entry] = writer.current().archived
        expect(entry.contextId).toBe("workers")
        expect(entry.session.id).toBe(id)
        expect(entry.session.alive).toBe(false)
      } else {
        expect(writer.current().archived).toEqual([])
      }
      await writer.close()
    },
  )

  test("a death queued behind its precheck does not refuse a rename (F2)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const renamed = host.verbsFor("workers").rename(id, "Renamed dead")
    await Promise.all([death, renamed])
    const [session] = sessionsOf(writer, "workers")
    expect(session.displayName).toBe("Renamed dead")
    expect(session.alive).toBe(false)
    await writer.close()
  })

  test("a death queued behind its precheck does not refuse a card draw (F2)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const drawn = host.verbsFor("workers").draw(id, { title: "last words" })
    await Promise.all([death, drawn])
    const [session] = sessionsOf(writer, "workers")
    expect(session.card.context).toEqual({ title: "last words" })
    expect(session.alive).toBe(false)
    await writer.close()
  })

  test("a death queued behind its precheck does not refuse a move — a dead session stays owned and movable (F2)", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting({
      declaredFacts: (contextId) =>
        contextId === "workers" || contextId === "planner"
          ? { machine: "local", terminal: "fake" }
          : undefined,
      runArrival: async () => {},
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying mover",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const moved = host.verbsFor("workers").move(id, "planner")
    await Promise.all([death, moved])
    expect(sessionsOf(writer, "workers")).toEqual([])
    const [session] = sessionsOf(writer, "planner")
    expect(session.id).toBe(id)
    expect(session.alive).toBe(false)
    await writer.close()
  })

  test("a failing adapter call under a dead lease still logs the adapter's complaint (F3)", async () => {
    const { writer, host, fake } = await openWorld()
    let revoked = false
    const tend = makeTendHandle({
      contextId: "workers",
      writer,
      sessionVerbs: (lease) => host.verbsFor("workers", lease),
      revoked: () => revoked,
    })
    ;(fake.terminal as { spawn: (launch: Launch) => Promise<string> }).spawn =
      async () => {
        /* The reload lands while the spawn is failing: the lease dies with
           the adapter's complaint in flight. */
        revoked = true
        throw new Error("zellij 0.39 is too old for this layout")
      }
    const complaints = spyOn(console, "error").mockImplementation(() => {})
    try {
      await expect(
        tend.sessions.spawn({ displayName: "X", launch: { executable: "sh" } }),
      ).rejects.toThrow(/retired activation/)
      expect(
        complaints.mock.calls.some((call) =>
          call.join(" ").includes("zellij 0.39 is too old for this layout"),
        ),
      ).toBe(true)
    } finally {
      complaints.mockRestore()
    }
    await writer.close()
  })
})

describe("the user's procedures", () => {
  test("an unreferenced historical adapter leaves the registry", async () => {
    const { writer, host } = await openWorld()
    const old = fakeTerminal("old")
    host.registerAdapter("workers", old.terminal)
    host.unregisterAdapter("workers")
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) =>
        context.id === "workers"
          ? {
              ...context,
              sessions: [
                {
                  id: "orphan",
                  displayName: "Orphan",
                  alive: false,
                  machine: "local",
                  terminal: "old",
                  terminalSessionId: "old-1",
                  token: "token",
                  launch: { executable: "sh" },
                  card: { context: null, agent: null },
                },
              ],
            }
          : context,
      ),
    }))

    await host.userVerbs().kill("orphan")

    expect(old.kills).toEqual([])
    await writer.close()
  })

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
