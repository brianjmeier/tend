import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { createBoardPresence, type BoardPresence } from "./board-presence"
import {
  decodeBoardViewers,
  withBoardViewers,
  type BoardViewerKind,
} from "../../../../packages/boards/src/board-hands"
import type { Timers } from "../runtime/timers"
import {
  mapConversationRun,
  projectSnapshot,
  type StationRecord,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

/**
 * Presence, from the outside: a heartbeat joins once and then only keeps
 * the daemon's memory warm; a goodbye, an expiry, or a board that left
 * changes the document — and nothing else does.
 */

const conversation = (id: string, boards?: BoardsRecord): SessionRecord => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null },
  run: {
    kind: "conversation",
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
    ...(boards === undefined ? {} : { boards }),
  },
})

const plan = { plan: { revision: 1, shapes: [] } }

const fakeTimers = () => {
  const pending: Array<() => void> = []
  const timers: Timers = {
    setTimeout: (callback) => {
      pending.push(callback)
      return pending.length
    },
    clearTimeout: () => {},
  }
  return { timers, pending }
}

const world = async (options?: { seedViewers?: boolean }) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-presence-"))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const station: StationRecord = {
    id: "planner",
    title: "Planner",
    updatedRevision: 0,
    draw: null,
    view: null,
    pendingVersion: null,
    conditions: [],
    sessions: [conversation("sess-plan", plan), conversation("sess-bare")],
  }
  if (options?.seedViewers === true) {
    const run = station.sessions[0]!.run
    if (run?.kind === "conversation") {
      run.boardViewers = withBoardViewers(undefined, "plan", [
        { kind: "phone", name: "Old phone", since: "2026-08-28T00:00:00.000Z" },
      ])
    }
  }
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [station],
  }))
  let clock = 1_000_000
  const { timers, pending } = fakeTimers()
  const presence = createBoardPresence({ scope: runtime.scope("sessions"),
    hostname: "brians-mac",
    writer,
    clock: { timers, now: () => clock },
    ttlMs: 30_000,
    sweepMs: 5_000,
  })
  const viewersOf = (id: string) => {
    for (const held of writer.current().stations) {
      const found = held.sessions.find((candidate) => candidate.id === id)
      if (found?.run?.kind === "conversation") return found.run.boardViewers
    }
    return undefined
  }
  /** Resolves once a committed document shows no hands on `id` — now, or
   *  at the commit that takes them off. The presence's own background
   *  writes (a sweep fired by its timer, the birth cleanup) have no caller
   *  to await; the writer's commit is the event. */
  const handsGone = (id: string) => new Promise<void>((resolve) => {
    if (viewersOf(id) === undefined) { resolve(); return }
    const unsubscribe = writer.subscribe(() => {
      if (viewersOf(id) !== undefined) return
      unsubscribe()
      resolve()
    })
  })
  return {
    directory,
    writer,
    presence,
    pending,
    viewersOf,
    handsGone,
    advance: (ms: number) => {
      clock += ms
    },
    revision: () => writer.current().revision,
  }
}

const user = { kind: "user" as const }
const phone: { kind: BoardViewerKind; name: string } = { kind: "phone", name: "Brian's phone" }
const look = (viewer: { kind: BoardViewerKind; name: string } = phone) => ({
  session: "sess-plan",
  board: "plan",
  viewer,
})

describe("a heartbeat joins once", () => {
  test("the first present writes the hand; the next only refreshes memory", async () => {
    const w = await world()
    const before = w.revision()
    await w.presence.present(look(), user)
    expect(w.viewersOf("sess-plan")).toEqual({
      plan: [{ kind: "phone", name: "Brian's phone", since: new Date(1_000_000).toISOString() }],
    })
    const joined = w.revision()
    expect(joined).toBe(before + 1)
    w.advance(10_000)
    await w.presence.present(look(), user)
    await w.presence.present(look(), user)
    expect(w.revision()).toBe(joined)
    expect(w.viewersOf("sess-plan")!.plan![0]!.since).toBe(new Date(1_000_000).toISOString())
  })

  test("two hands stand in arrival order; the same hand never twice", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    await w.presence.present(look({ kind: "desktop", name: "mac" }), user)
    await w.presence.present(look(), user)
    expect(w.viewersOf("sess-plan")!.plan!.map((viewer) => viewer.name)).toEqual([
      "Brian's phone",
      "mac",
    ])
  })

  test("the snapshot carries the hands beside the drawing", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    const snapshot = projectSnapshot(w.writer.current())
    const session = snapshot.stations[0]!.sessions.find((held) => held.id === "sess-plan")!
    expect(session.conversation?.boardViewers?.plan?.[0]).toMatchObject({
      kind: "phone",
      name: "Brian's phone",
    })
    expect(session.conversation?.boards?.plan?.revision).toBe(1)
  })
})

describe("a hand leaves", () => {
  test("absent drops the hand and the key when nobody is left", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    const joined = w.revision()
    await w.presence.absent(look(), user)
    expect(w.viewersOf("sess-plan")).toBeUndefined()
    expect(w.revision()).toBe(joined + 1)
    /* A goodbye from a hand already gone changes nothing. */
    await w.presence.absent(look(), user)
    expect(w.revision()).toBe(joined + 1)
  })

  test("a hand that stops beating is swept after the ttl, in one write", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    await w.presence.present(look({ kind: "desktop", name: "mac" }), user)
    const joined = w.revision()
    w.advance(20_000)
    await w.presence.sweep()
    expect(w.revision()).toBe(joined)
    w.advance(11_000)
    await w.presence.sweep()
    expect(w.viewersOf("sess-plan")).toBeUndefined()
    expect(w.revision()).toBe(joined + 1)
  })

  test("the sweep timer runs only while hands are on", async () => {
    const w = await world()
    expect(w.pending.length).toBe(0)
    await w.presence.present(look(), user)
    expect(w.pending.length).toBe(1)
    w.advance(31_000)
    w.pending.shift()!()
    await w.handsGone("sess-plan")
    expect(w.viewersOf("sess-plan")).toBeUndefined()
  })

  test("a restored document's hands, never heard from, leave at birth", async () => {
    const w = await world({ seedViewers: true })
    await w.handsGone("sess-plan")
    expect(w.viewersOf("sess-plan")).toBeUndefined()
  })

  test("a board that was dropped sheds its hands", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    await w.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => {
          if (session.id !== "sess-plan" || session.run?.kind !== "conversation") return session
          return mapConversationRun(session, (run) => {
            const { boards: _gone, ...rest } = run
            return rest
          })
        }),
      })),
    }))
    await w.presence.sweep()
    expect(w.viewersOf("sess-plan")).toBeUndefined()
  })

  test("stop forgets every hand and lets the timer go", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    await w.presence.stop()
    await expect(w.presence.present(look(), user)).rejects.toThrow("closed")
  })
})

describe("who may look, and at what", () => {
  test("an agent's credential is refused; a person's is not", async () => {
    const w = await world()
    await expect(
      w.presence.present(look(), { kind: "agent", sessionId: "sess-plan" }),
    ).rejects.toThrow(/a person's/)
    await expect(
      w.presence.present(look(), { kind: "station", stationId: "planner" }),
    ).resolves.toEqual({ viewer: phone })
  })

  test("a phone wears the name it was paired under, whatever the wire says", async () => {
    const w = await world()
    const device = { kind: "device" as const, deviceId: "dev-1", name: "Brian's phone" }
    const answered = await w.presence.present(
      { ...look({ kind: "phone", name: "Whatever" }), viewer: { kind: "phone", id: "page-1" } },
      device,
    )
    expect(answered).toEqual({ viewer: { kind: "phone", name: "Brian's phone" } })
    expect(w.viewersOf("sess-plan")?.plan.map((hand) => hand.name)).toEqual(["Brian's phone"])
    /* A second page of the same phone is a second hand in memory, one face
       in the document; its goodbye alone does not unseat the face. */
    await w.presence.present(look({ kind: "phone", name: "x" }), { ...device })
    await w.presence.absent({ session: "sess-plan", board: "plan", viewer: { kind: "phone", id: "page-1" } }, device)
    expect(w.viewersOf("sess-plan")?.plan.map((hand) => hand.name)).toEqual(["Brian's phone"])
  })

  test("the desktop wears the machine's name; a forwarded hand keeps the name it was given", async () => {
    const w = await world()
    const desk = await w.presence.present(
      { session: "sess-plan", board: "plan", viewer: { kind: "desktop", id: "stage" } },
      user,
    )
    expect(desk).toEqual({ viewer: { kind: "desktop", name: "brians-mac" } })
    const forwarded = await w.presence.present(
      { session: "sess-plan", board: "plan", viewer: { kind: "tablet", name: "iPad", id: "far" } },
      user,
    )
    expect(forwarded).toEqual({ viewer: { kind: "tablet", name: "iPad" } })
    expect(w.viewersOf("sess-plan")?.plan.map((hand) => `${hand.kind} ${hand.name}`)).toEqual([
      "desktop brians-mac",
      "tablet iPad",
    ])
  })

  test("a board that does not stand, a terminal, a stranger — each refuses speakably", async () => {
    const w = await world()
    await expect(
      w.presence.present({ ...look(), board: "nope" }, user),
    ).rejects.toThrow('holds no board "nope"')
    await expect(
      w.presence.present({ ...look(), session: "sess-bare" }, user),
    ).rejects.toThrow('holds no board "plan"')
    await expect(
      w.presence.present({ ...look(), session: "ghost" }, user),
    ).rejects.toThrow("does not exist")
  })

  test("the input is read whole", async () => {
    const w = await world()
    await expect(w.presence.present("x", user)).rejects.toThrow("takes an object")
    await expect(w.presence.present({ ...look(), extra: 1 }, user)).rejects.toThrow(
      'does not take "extra"',
    )
    await expect(
      w.presence.present(look({ kind: "watch" as never, name: "w" }), user),
    ).rejects.toThrow("kind must be")
    await expect(w.presence.present(look({ kind: "phone", name: "  " }), user)).rejects.toThrow(
      "non-empty",
    )
  })
})

describe("the document remembers, exactly", () => {
  test("a reopened writer restores the hands it wrote", async () => {
    const w = await world()
    await w.presence.present(look(), user)
    const reopened: StateWriter = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: w.directory })
    const session = reopened.current().stations[0]!.sessions[0]!
    expect(session.run?.kind === "conversation" ? session.run.boardViewers : undefined).toEqual(
      w.viewersOf("sess-plan"),
    )
  })

  test("the decoder refuses what absence should spell", () => {
    const refuse = (detail: string): never => {
      throw new Error(detail)
    }
    expect(() => decodeBoardViewers({}, "v", refuse)).toThrow("must not be empty")
    expect(() => decodeBoardViewers({ plan: [] }, "v", refuse)).toThrow("non-empty list")
    expect(() =>
      decodeBoardViewers(
        { plan: [{ kind: "phone", name: "a", since: "2026-08-29T00:00:00Z" }, { kind: "phone", name: "a", since: "2026-08-29T00:00:00Z" }] },
        "v",
        refuse,
      ),
    ).toThrow('names "a" twice')
    expect(() =>
      decodeBoardViewers({ plan: [{ kind: "phone", name: "a", since: "yesterday" }] }, "v", refuse),
    ).toThrow("ISO 8601")
    expect(
      decodeBoardViewers({ plan: [{ kind: "tablet", name: "iPad", since: "2026-08-29T00:00:00.000Z" }] }, "v", refuse),
    ).toEqual({ plan: [{ kind: "tablet", name: "iPad", since: "2026-08-29T00:00:00.000Z" }] })
  })
})

export type { BoardPresence }

describe("two hands wearing one face", () => {
  test("each renderer's id is its own heartbeat; the document shows the face once until the last hand leaves", async () => {
    const w = await world()
    const one = { ...phone, id: "hand-1" }
    const two = { ...phone, id: "hand-2" }
    await w.presence.present(look(one), user)
    await w.presence.present(look(two), user)
    expect(w.viewersOf("sess-plan")?.plan?.map((v) => v.name)).toEqual(["Brian's phone"])
    const before = w.revision()
    await w.presence.absent(look(one), user)
    expect(w.viewersOf("sess-plan")?.plan?.length).toBe(1)
    expect(w.revision()).toBe(before)
    await w.presence.absent(look(two), user)
    expect(w.viewersOf("sess-plan")?.plan).toBeUndefined()
  })

  test("a sweep keeps the face while one id'd hand still beats", async () => {
    const w = await world()
    const one = { ...phone, id: "hand-1" }
    const two = { ...phone, id: "hand-2" }
    await w.presence.present(look(one), user)
    await w.presence.present(look(two), user)
    w.advance(20_000)
    await w.presence.present(look(two), user)
    w.advance(15_000)
    await w.presence.sweep()
    expect(w.viewersOf("sess-plan")?.plan?.length).toBe(1)
    w.advance(31_000)
    await w.presence.sweep()
    expect(w.viewersOf("sess-plan")?.plan).toBeUndefined()
  })

  test("an id must be a short string", async () => {
    const w = await world()
    await expect(
      w.presence.present({ ...look(), viewer: { ...phone, id: "" } }, user),
    ).rejects.toThrow("viewer.id")
  })
})

for (const retirement of ["explicit", "root"] as const) {
test(`stop joins an accepted heartbeat and refuses later publication without rearming (${retirement})`, async () => {
  const { presence, writer, viewersOf, pending } = await world()
  const input = { session: "sess-plan", board: "plan", viewer: { kind: "desktop" } }
  const heartbeat = presence.present(input, { kind: "user" })
  await (retirement === "root" ? runtime.dispose() : presence.stop())
  const publishedAtStop = viewersOf("sess-plan")?.plan?.length
  await heartbeat
  expect(publishedAtStop).toBe(1)
  expect(pending).toHaveLength(0)
  await expect(presence.present(input, { kind: "user" })).rejects.toThrow("closed")
  await writer.close()
})
}

test("a stale presence timer cannot publish or rearm after root retirement", async () => {
  const { presence, writer, pending, viewersOf } = await world()
  await presence.present({ session: "sess-plan", board: "plan", viewer: { kind: "desktop" } }, { kind: "user" })
  const timer = pending.shift()!
  await runtime.dispose()
  const revision = writer.current().revision
  timer()
  await Promise.resolve()
  expect(writer.current().revision).toBe(revision)
  expect(viewersOf("sess-plan")?.plan).toHaveLength(1)
  expect(pending).toHaveLength(0)
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
