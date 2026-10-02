import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { boardToImage } from "../boards/board-image"
import { boardToSvg } from "../../../../packages/boards/src/board-svg"
import { readPng } from "../test-support/png"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  BOARD_MAX_BYTES,
  BOARD_MAX_MERMAID_CHARS,
  BOARD_MAX_SHAPES,
  BOARDS_MAX_PER_STATION,
  BOARDS_MAX_CLOSED_PER_SESSION,
  BOARDS_MAX_PER_SESSION,
  type BoardShape,
  type BoardsRecord,
  type ClosedBoardsRecord,
} from "../../../../packages/boards/src/board-geometry"
import {
  createSessionBoards,
  linkShapeInDocument,
  unlinkSessionInDocument,
  validateSpawnLink,
  type SessionBoards,
} from "./session-boards"
import {
  projectSnapshot,
  withConversationRun,
  type StationRecord,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"

/**
 * Boards, from the outside: what a patch does to the document, who may
 * draw on whose board, and where each bound refuses. No canvas here — the
 * geometry is data, and this is the data's contract.
 */

const session = (
  id: string,
  run: SessionRecord["run"],
): SessionRecord => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null },
  ...(run === undefined ? {} : { run }),
})

const conversation = (id: string): SessionRecord =>
  session(id, {
    kind: "conversation",
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  })

const world = async (): Promise<{
  writer: StateWriter
  boards: SessionBoards
  boardsOf: (id: string) => BoardsRecord | undefined
  directory: string
}> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-boards-"))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const station: StationRecord = {
    id: "planner",
    title: "Planner",
    updatedRevision: 0,
    draw: null,
    view: null,
    pendingVersion: null,
    conditions: [],
    sessions: [
      conversation("sess-plan"),
      conversation("sess-worker"),
      session("sess-shell", { kind: "terminal" }),
    ],
  }
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [station],
    archived: [{ stationId: "planner", session: conversation("sess-old") }],
  }))
  const boardsOf = (id: string) => {
    for (const held of writer.current().stations) {
      const found = held.sessions.find((candidate) => candidate.id === id)
      if (found?.run?.kind === "conversation") return found.run.boards
    }
    return undefined
  }
  return { writer, boards: createSessionBoards({ writer, now: ticking() }), boardsOf, directory }
}

/** A clock one second further on at every reading, so each close is later
 *  than the one before. */
const ticking = (): (() => Date) => {
  let at = Date.parse("2026-10-01T09:00:00.000Z")
  return () => {
    at += 1_000
    return new Date(at)
  }
}

const closedOf = (writer: StateWriter, id: string): ClosedBoardsRecord | undefined => {
  const held = writer.current().stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === id)
  return held?.run?.kind === "conversation" ? held.run.archivedBoards : undefined
}

const closedIdsOf = (writer: StateWriter, id: string): string[] => Object.keys(closedOf(writer, id) ?? {}).sort()

const rect = (id: string, x = 0) => ({ id, kind: "rect" as const, x, y: 0, w: 100, h: 40, text: id })
const user = { kind: "user" } as const
const own = { kind: "agent", sessionId: "sess-plan" } as const
const worker = { kind: "agent", sessionId: "sess-worker" } as const

describe("board.patch", () => {
  test("an exact revision guards the whole patch, including a board's first creation", async () => {
    const { writer, boards, boardsOf } = await world()
    const add = (id: string) => ({ op: "add" as const, shape: rect(id) })

    await boards.patch({ session: "sess-plan", board: "plan", create: true, expectedRevision: 0, ops: [add("first")] }, user)
    expect(boardsOf("sess-plan")?.plan?.revision).toBe(1)
    await boards.patch({ session: "sess-plan", board: "plan", expectedRevision: 1, ops: [add("second")] }, user)
    const before = writer.current()

    await expect(boards.patch({ session: "sess-plan", board: "plan", expectedRevision: 1, ops: [
      add("would-be-partial"), { op: "remove", id: "first" },
    ] }, user)).rejects.toThrow('The board "plan" is at revision 2, not expected revision 1.')
    expect(writer.current()).toBe(before)
    expect(boardsOf("sess-plan")?.plan?.shapes.map((shape) => shape.id)).toEqual(["first", "second"])

    await boards.patch({ session: "sess-plan", board: "plan", ops: [add("unguarded")] }, user)
    expect(boardsOf("sess-plan")?.plan?.revision).toBe(3)
    await writer.close()
  })

  test("a missing board still requires create when guarded at revision zero", async () => {
    const { writer, boards, boardsOf } = await world()
    const before = writer.current()
    await expect(boards.patch({ session: "sess-plan", board: "new", create: true, expectedRevision: 1, ops: [
      { op: "add", shape: rect("a") },
    ] }, user)).rejects.toThrow('The board "new" is at revision 0, not expected revision 1.')
    expect(writer.current()).toBe(before)
    expect(boardsOf("sess-plan")).toBeUndefined()

    await expect(boards.patch({ session: "sess-plan", board: "new", expectedRevision: 0, ops: [
      { op: "add", shape: rect("a") },
    ] }, user)).rejects.toThrow(/send "create": true to start one/)
    expect(writer.current()).toBe(before)

    await boards.patch({ session: "sess-plan", board: "new", create: true, expectedRevision: 0, ops: [
      { op: "add", shape: rect("a") },
    ] }, user)
    await expect(boards.patch({ session: "sess-plan", board: "new", create: true, expectedRevision: 0, ops: [
      { op: "add", shape: rect("b") },
    ] }, user)).rejects.toThrow('The board "new" is at revision 1, not expected revision 0.')
    expect(boardsOf("sess-plan")?.new?.shapes.map((shape) => shape.id)).toEqual(["a"])
    await writer.close()
  })

  test("two queued patches with one expected revision commit at most one", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch({ session: "sess-plan", board: "plan", create: true, ops: [{ op: "clear" }] }, user)
    const before = writer.current().revision
    const patch = (id: string) => boards.patch({ session: "sess-plan", board: "plan", expectedRevision: 1, ops: [
      { op: "add", shape: rect(id) },
    ] }, user)
    const outcomes = await Promise.allSettled([patch("one"), patch("two")])
    expect(outcomes.map((outcome) => outcome.status)).toEqual(["fulfilled", "rejected"])
    expect((outcomes[1] as PromiseRejectedResult).reason.message).toContain('The board "plan" is at revision 2, not expected revision 1.')
    expect(writer.current().revision).toBe(before + 1)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ revision: 2, shapes: [{ id: "one" }] })
    await writer.close()
  })

  test("the same guard covers station boards and refuses invalid revisions", async () => {
    const { writer, boards } = await world()
    const add = { op: "add" as const, shape: rect("a") }
    for (const expectedRevision of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) {
      await expect(boards.patch({ station: "planner", board: "notes", create: true, expectedRevision, ops: [add] }, user))
        .rejects.toThrow(/expectedRevision must be a nonnegative safe integer/)
    }
    await boards.patch({ station: "planner", board: "notes", create: true, expectedRevision: 0, ops: [add] }, user)
    const before = writer.current()
    await expect(boards.patch({ station: "planner", board: "notes", expectedRevision: 0, ops: [
      { op: "remove", id: "a" },
    ] }, user)).rejects.toThrow('The board "notes" is at revision 1, not expected revision 0.')
    expect(writer.current()).toBe(before)
    await boards.patch({ station: "planner", board: "notes", expectedRevision: 1, ops: [{ op: "remove", id: "a" }] }, user)
    expect(writer.current().stations[0]?.boards?.notes).toMatchObject({ revision: 2, shapes: [] })
    await writer.close()
  })

  test("inherited object names are ordinary board ids, not phantom boards", async () => {
    const { boards, boardsOf } = await world()
    for (const id of ["__proto__", "constructor"]) {
      await expect(boards.patch({ session: "sess-plan", board: id, ops: [{ op: "clear" }] }, user)).rejects.toThrow(
        `holds no board "${id}"`,
      )
      await expect(boards.read({ session: "sess-plan", board: id }, user)).rejects.toThrow(
        `holds no board "${id}"`,
      )
      await boards.patch({ session: "sess-plan", board: id, create: true, ops: [{ op: "add", shape: rect(`on-${id}`) }] }, user)
      expect(Object.hasOwn(boardsOf("sess-plan") ?? {}, id)).toBe(true)
      const read = await boards.read({ session: "sess-plan", board: id }, user)
      expect("boards" in read ? read.boards[id] : undefined).toMatchObject({ shapes: [{ id: `on-${id}`, kind: "rect" }] })
      await boards.patch({ session: "sess-plan", board: id, ops: [{ op: "rename", name: id }] }, user)
      expect(boardsOf("sess-plan")?.[id]?.name).toBe(id)
    }
  })
  test("an agent can author HTML, revise it and connect it to ordinary shapes", async () => {
    const { boards, boardsOf } = await world()
    const html = { id: "page", kind: "html" as const, x: 200, y: 0, w: 640, h: 480, html: '<h1 id="title">First</h1>' }
    await boards.patch({ session: "sess-plan", board: "review", create: true, ops: [
      { op: "add", shape: rect("note") }, { op: "add", shape: html },
      { op: "add", shape: { id: "pointer", kind: "arrow", from: "note", to: "page" } },
    ] }, own)
    expect(boardsOf("sess-plan")?.review?.shapes.find((shape) => shape.id === "page")).toEqual(html)
    await boards.patch({ session: "sess-plan", board: "review", ops: [
      { op: "set", id: "page", fields: { html: '<h1 id="title">Revised</h1>', w: 800 } },
    ] }, own)
    expect(boardsOf("sess-plan")?.review?.shapes.find((shape) => shape.id === "page")).toEqual({ ...html, html: '<h1 id="title">Revised</h1>', w: 800 })
  })
  test("create starts a board; ops apply in order; the revision counts patches", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: rect("b", 200) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b" } },
          { op: "set", id: "a", fields: { text: "parser", w: 140 } },
          { op: "select", ids: ["a"] },
          { op: "rename", name: "the plan" },
        ],
      },
      user,
    )
    expect(boardsOf("sess-plan")).toEqual({
      plan: {
        name: "the plan",
        revision: 1,
        shapes: [
          { id: "a", kind: "rect", x: 0, y: 0, w: 140, h: 40, text: "parser" },
          rect("b", 200),
          { id: "ab", kind: "arrow", from: "a", to: "b", route: "auto" },
        ],
        selection: ["a"],
        selectedBy: "user",
      },
    })
    /* Removing a shape drops it from the selection; an empty selection is
       absent, never []. Clear keeps the name. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "remove", id: "a" }] },
      user,
    )
    const afterRemove = boardsOf("sess-plan")?.plan
    expect(afterRemove?.revision).toBe(2)
    expect("selection" in (afterRemove ?? {})).toBe(false)
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }] }, user)
    expect(boardsOf("sess-plan")).toEqual({ plan: { name: "the plan", revision: 3, shapes: [] } })

    /* The wire carries the boards whole, as a copy. */
    const projected = projectSnapshot(writer.current()).stations[0]!.sessions[0]!
    expect(projected.conversation?.boards).toEqual(boardsOf("sess-plan"))
    expect(projected.conversation?.boards).not.toBe(boardsOf("sess-plan"))
    await writer.close()
  })

  test("a patch naming a board the conversation does not hold refuses whole, listing its boards by id and name", async () => {
    const { writer, boards, boardsOf } = await world()
    /* The person's board: minted id, drawn name — what the WB-10 agent saw
       as "Board 1" and passed back as if it were the id. */
    await boards.patch(
      { session: "sess-plan", board: "b-pgx7v8", create: true, ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] },
      user,
    )
    await boards.patch({ session: "sess-plan", board: "b-pgx7v8", ops: [{ op: "add", shape: rect("s-569vm8") }] }, user)
    await boards.patch({ session: "sess-plan", board: "scratch", create: true, ops: [{ op: "clear" }] }, user)
    const before = boardsOf("sess-plan")
    await expect(
      boards.patch(
        { board: "Board 1", ops: [{ op: "add", shape: { id: "s-next", kind: "rect", x: 432, y: 170, w: 180, h: 70, text: "Next" } }] },
        own,
      ),
    ).rejects.toThrow(
      'This conversation holds no board "Board 1". Its boards: b-pgx7v8 ("Board 1"), scratch. Pass one of those ids as "board", or send "create": true to start a new board.',
    )
    expect(boardsOf("sess-plan")).toEqual(before)
    /* Reading by the name refuses the same way, so the next call can use the id. */
    await expect(boards.read({ board: "Board 1" }, own)).rejects.toThrow(
      'The session "sess-plan" holds no board "Board 1". Its boards: b-pgx7v8 ("Board 1"), scratch. Pass one of those ids as "board".',
    )
    /* A conversation with no board yet says so, and how to start one. */
    await expect(
      boards.patch({ board: "plan", ops: [{ op: "add", shape: rect("a") }] }, worker),
    ).rejects.toThrow('This conversation holds no board "plan" and no boards yet; send "create": true to start one.')
    expect(boardsOf("sess-worker")).toBeUndefined()
    await writer.close()
  })

  test("create starts a board and only a new one; a restore names a closed board and takes no create", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch({ board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }] }, own)
    expect(boardsOf("sess-plan")).toEqual({ plan: { revision: 1, shapes: [rect("a")] } })
    await expect(
      boards.patch({ board: "plan", create: true, ops: [{ op: "add", shape: rect("b") }] }, own),
    ).rejects.toThrow('This conversation already holds a board "plan"; leave out "create" to draw on it, or choose a new id.')
    expect(boardsOf("sess-plan")).toEqual({ plan: { revision: 1, shapes: [rect("a")] } })
    await boards.patch({ board: "plan", ops: [{ op: "drop" }] }, own)
    await expect(
      boards.patch({ board: "plan", create: true, ops: [{ op: "clear" }] }, own),
    ).rejects.toThrow(/closed in history; restore it or use another id/)
    await expect(
      boards.patch({ board: "plan", create: true, ops: [{ op: "restore" }] }, own),
    ).rejects.toThrow('A restore brings back a closed board; it does not take "create".')
    await boards.patch({ board: "plan", ops: [{ op: "restore" }] }, own)
    expect(boardsOf("sess-plan")).toEqual({ plan: { revision: 2, shapes: [rect("a")] } })
    await writer.close()
  })

  test("a patch is whole: one bad op refuses all of it, by name", async () => {
    const { writer, boards, boardsOf } = await world()
    const attempt = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: true, ops }, user)
    await expect(attempt([])).rejects.toThrow(/at least one op/)
    await expect(attempt([{ op: "add", shape: rect("a") }, { op: "remove", id: "zz" }])).rejects.toThrow(
      /ops\[1\] \(remove\): the board holds no shape "zz"/,
    )
    expect(boardsOf("sess-plan")).toBeUndefined()
    await expect(attempt([{ op: "add", shape: rect("a") }, { op: "add", shape: rect("a") }])).rejects.toThrow(
      /already holds a shape "a"/,
    )
    await expect(attempt([{ op: "add", shape: { id: "a", kind: "rect", x: 0 } }])).rejects.toThrow(
      /shape is missing "y"/,
    )
    await expect(attempt([{ op: "paint", id: "a" }])).rejects.toThrow(/op must be one of/)
    /* The catalogue's schema refuses keys it does not carry; a carried key
       on the wrong op is this module's refusal. */
    await expect(attempt([{ op: "remove", id: "a", extra: 1 }])).rejects.toThrow(/does not know the key "extra"/)
    await expect(attempt([{ op: "remove", id: "a", name: "x" }])).rejects.toThrow(/\(remove\) does not take "name"/)
    await expect(attempt([{ op: "select" }])).rejects.toThrow(/needs "ids"/)
    await expect(attempt([{ op: "drop" }])).rejects.toThrow(/no board "plan" to drop/)
    await writer.close()
  })

  test("set merges fields and re-reads the shape whole; id, kind, and link have their own ops", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }] },
      user,
    )
    const attempt = (fields: unknown) =>
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "a", fields }] }, user)
    await expect(attempt({ kind: "ellipse" })).rejects.toThrow(/cannot change "kind"/)
    await expect(attempt({ id: "b" })).rejects.toThrow(/cannot change "id"/)
    await expect(attempt({ link: { session: "sess-worker" } })).rejects.toThrow(/use link\/unlink/)
    await expect(attempt({ stroke: "red" })).rejects.toThrow(/unknown key "stroke"/)
    await expect(attempt({ w: "wide" })).rejects.toThrow(/w must be a finite number/)
    await attempt({ x: 50, text: "moved" })
    expect(boardsOf("sess-plan")?.plan?.shapes).toEqual([
      { id: "a", kind: "rect", x: 50, y: 0, w: 100, h: 40, text: "moved" },
    ])
    await writer.close()
  })

  test("link names a session on the board; unlink forgets it; a linked session may then draw here", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch(
      { board: "plan", create: true, ops: [{ op: "add", shape: rect("w") }] },
      own,
    )
    /* Another session's credential, not yet linked: refused. */
    await expect(
      boards.patch(
        { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("child") }] },
        worker,
      ),
    ).rejects.toThrow(/"sess-worker" is neither for "plan"/)
    await expect(
      boards.patch(
        { session: "sess-plan", board: "plan", ops: [{ op: "link", id: "w", session: "sess-nobody" }] },
        own,
      ),
    ).rejects.toThrow(/no session "sess-nobody" is on the board to link/)
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "link", id: "w", session: "sess-worker" }] },
      own,
    )
    /* Linked now — the worker draws its child where it was drawn. */
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        ops: [
          { op: "add", shape: rect("child", 300) },
          { op: "add", shape: { id: "wc", kind: "arrow", from: "w", to: "child" } },
        ],
      },
      worker,
    )
    const held = boardsOf("sess-plan")?.plan
    expect(held?.revision).toBe(3)
    expect(held?.shapes.map((shape) => shape.id)).toEqual(["w", "child", "wc"])
    expect(held?.shapes[0]?.link).toEqual({ session: "sess-worker" })
    /* The link is on a different board of the same session: no reach. */
    await expect(
      boards.patch({ session: "sess-plan", board: "other", ops: [{ op: "add", shape: rect("x") }] }, worker),
    ).rejects.toThrow(/neither for "other"/)
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "unlink", id: "w" }] },
      user,
    )
    expect("link" in (boardsOf("sess-plan")?.plan?.shapes[0] ?? {})).toBe(false)
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }] }, worker),
    ).rejects.toThrow(/neither/)
    await writer.close()
  })

  /* Ledger 171 (#12), the daemon's half: 'only boxes link' was the island's
     rule alone, so any hand that skipped the island could stand a session on
     an arrow, a line, a path or a text. The daemon says no. */
  test("only a box stands for a session: add, link and replace refuse any other kind", async () => {
    const { writer, boards, boardsOf } = await world()
    const attempt = (ops: unknown[], caller = user) =>
      boards.patch({ session: "sess-plan", board: "plan", ops }, caller)
    const start = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: true, ops }, user)
    await expect(
      start([
        {
          op: "add",
          shape: { id: "t", kind: "text", x: 0, y: 0, text: "worker", link: { session: "sess-worker" } },
        },
      ]),
    ).rejects.toThrow(
      /ops\[0\] \(add\): only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "t" is a text\./,
    )
    await expect(
      start([
        { op: "add", shape: rect("a") },
        { op: "add", shape: rect("b", 200) },
        { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b", link: { session: "sess-worker" } } },
      ]),
    ).rejects.toThrow(/"ab" is a arrow\./)
    expect(boardsOf("sess-plan")).toBeUndefined()

    await start([
      { op: "add", shape: rect("a") },
      { op: "add", shape: rect("b", 200) },
      { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b" } },
      { op: "add", shape: { id: "p", kind: "path", points: [{ x: 0, y: 0 }, { x: 3, y: 3 }] } },
    ])
    await expect(attempt([{ op: "link", id: "ab", session: "sess-worker" }])).rejects.toThrow(
      /ops\[0\] \(link\): only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "ab" is a arrow\./,
    )
    await expect(attempt([{ op: "link", id: "p", session: "sess-worker" }])).rejects.toThrow(
      /"p" is a path\./,
    )
    /* A replace carries the link through unchanged — including through a
       change of kind, which is where the invariant used to slip. */
    await attempt([{ op: "link", id: "a", session: "sess-worker" }])
    await expect(
      attempt([
        {
          op: "replace",
          shape: { id: "a", kind: "text", x: 0, y: 0, text: "a", link: { session: "sess-worker" } },
        },
      ]),
    ).rejects.toThrow(/"a" is a text\./)
    expect(boardsOf("sess-plan")?.plan?.shapes[0]?.kind).toBe("rect")
    /* An ellipse and a diamond are boxes too. */
    await attempt([
      { op: "add", shape: { id: "e", kind: "ellipse", x: 400, y: 0, w: 90, h: 40, link: { session: "sess-worker" } } },
      { op: "add", shape: { id: "d", kind: "diamond", x: 500, y: 0, w: 90, h: 40 } },
      { op: "link", id: "d", session: "sess-worker" },
    ])
    expect(boardsOf("sess-plan")?.plan?.shapes.at(-1)?.link).toEqual({ session: "sess-worker" })
    await writer.close()
  })

  test("a session credential implies its own conversation; the user and station code name one", async () => {
    const { writer, boards, boardsOf } = await world()
    await expect(boards.patch({ board: "plan", ops: [{ op: "clear" }] }, user)).rejects.toThrow(
      /needs the session whose board/,
    )
    await boards.patch({ board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }] }, own)
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "rename", name: "by station" }] },
      { kind: "station", stationId: "planner" },
    )
    expect(boardsOf("sess-plan")?.plan?.name).toBe("by station")
    await writer.close()
  })

  test("a board belongs to a conversation on the board: terminals, archived, and unknown sessions refuse", async () => {
    const { writer, boards } = await world()
    const ops = [{ op: "clear" }]
    await expect(boards.patch({ session: "sess-shell", board: "b", ops }, user)).rejects.toThrow(
      /"sess-shell" is a terminal; boards belong to conversations/,
    )
    await expect(boards.patch({ session: "sess-old", board: "b", ops }, user)).rejects.toThrow(
      /"sess-old" is archived/,
    )
    await expect(boards.patch({ session: "sess-none", board: "b", ops }, user)).rejects.toThrow(
      /"sess-none" does not exist/,
    )
    await expect(boards.patch({ session: "sess-plan", board: "b", ops, extra: 1 }, user)).rejects.toThrow(
      /does not know the key "extra"/,
    )
    await writer.close()
  })

  test("drop archives a board whole; restore returns it, and nothing follows a drop", async () => {
    const { writer, boards, boardsOf } = await world()
    for (const board of ["one", "two"]) {
      await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    }
    expect(Object.keys(boardsOf("sess-plan") as object)).toEqual(["one", "two"])
    await expect(
      boards.patch({ session: "sess-plan", board: "one", ops: [{ op: "drop" }, { op: "clear" }] }, user),
    ).rejects.toThrow(/was dropped by an earlier op/)
    await boards.patch({
      session: "sess-plan",
      board: "one",
      ops: [{ op: "rename", name: "Closed plan" }, { op: "drop" }],
    }, user)
    expect(Object.keys(boardsOf("sess-plan") as object)).toEqual(["two"])
    expect(closedOf(writer, "sess-plan")).toEqual({
      one: { board: { revision: 1, name: "Closed plan", shapes: [rect("a")] }, closedAt: expect.any(String) },
    })
    expect(await boards.archived({ session: "sess-plan" }, user)).toEqual({
      boards: [
        { sessionId: "sess-plan", boardId: "one", name: "Closed plan" },
      ],
    })
    await expect(
      boards.archived({ session: "sess-plan" }, worker),
    ).rejects.toThrow(/only its own closed boards/)

    await boards.patch({
      session: "sess-plan",
      board: "one",
      ops: [{ op: "restore" }],
    }, user)
    expect(Object.keys(boardsOf("sess-plan") as object)).toEqual(["two", "one"])
    expect(boardsOf("sess-plan")?.one).toEqual({
      revision: 2,
      name: "Closed plan",
      shapes: [rect("a")],
    })
    const restored = writer.current().stations[0]!.sessions[0]!.run
    if (restored?.kind !== "conversation") throw new Error("unreachable")
    expect(Object.hasOwn(restored, "archivedBoards")).toBe(false)
    expect(await boards.archived({ session: "sess-plan" }, user)).toEqual({
      boards: [],
    })

    await boards.patch({ session: "sess-plan", board: "two", ops: [{ op: "drop" }] }, user)
    expect(Object.keys(boardsOf("sess-plan") as object)).toEqual(["one"])
    expect(closedOf(writer, "sess-plan")).toEqual({
      two: { board: { revision: 1, shapes: [rect("a")] }, closedAt: expect.any(String) },
    })
    await writer.close()
  })

  test("a conversation keeps its most recently closed boards; closing one more forgets the oldest", async () => {
    const { writer, boards, directory } = await world()
    const closed = Array.from({ length: BOARDS_MAX_CLOSED_PER_SESSION + 2 }, (_, index) => `plan-${index}`)
    for (const board of closed) {
      await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "clear" }] }, user)
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "drop" }] }, user)
    }
    await writer.close()
    const reopened = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const plan = reopened.current().stations[0]?.sessions.find((candidate) => candidate.id === "sess-plan")
    expect(Object.keys(plan?.run?.kind === "conversation" ? (plan.run.archivedBoards ?? {}) : {}).sort()).toEqual(
      closed.slice(2).sort(),
    )
    const again = createSessionBoards({ writer: reopened, now: ticking() })
    await expect(again.patch({ session: "sess-plan", board: "plan-0", ops: [{ op: "restore" }] }, user)).rejects.toThrow(
      /There is no closed board "plan-0" to restore/,
    )
    await again.patch({ session: "sess-plan", board: "plan-0", create: true, ops: [{ op: "clear" }] }, user)
    await reopened.close()
  })

  test("closed boards are forgotten oldest first, whatever their ids", async () => {
    const { writer, boards } = await world()
    const close = async (board: string) => {
      await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "clear" }] }, user)
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "drop" }] }, user)
    }
    const order = ["42", "7", ...Array.from({ length: BOARDS_MAX_CLOSED_PER_SESSION - 1 }, (_, index) => `plan-${index}`)]
    for (const board of order) await close(board)
    expect(closedIdsOf(writer, "sess-plan")).toEqual(order.slice(1).sort())
    await close("plan-next")
    expect(closedIdsOf(writer, "sess-plan")).toEqual([...order.slice(2), "plan-next"].sort())
    await writer.close()
  })

  test("closing a restored board again makes it the newest", async () => {
    const { writer, boards } = await world()
    const close = async (board: string, create = true) => {
      if (create) await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "clear" }] }, user)
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "drop" }] }, user)
    }
    const order = Array.from({ length: BOARDS_MAX_CLOSED_PER_SESSION }, (_, index) => `${index + 1}`)
    for (const board of order) await close(board)
    await boards.patch({ session: "sess-plan", board: "1", ops: [{ op: "restore" }] }, user)
    await close("1", false)
    await close("plan-next")
    expect(closedIdsOf(writer, "sess-plan")).toEqual([...order.slice(2), "1", "plan-next"].sort())
    await writer.close()
  })

  test("a closed board with a number for an id restores like any other", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch({ session: "sess-plan", board: "7", create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    await boards.patch({ session: "sess-plan", board: "7", ops: [{ op: "drop" }] }, user)
    expect(await boards.archived({ session: "sess-plan" }, user)).toEqual({
      boards: [{ sessionId: "sess-plan", boardId: "7" }],
    })
    await boards.patch({ session: "sess-plan", board: "7", ops: [{ op: "restore" }] }, user)
    expect(boardsOf("sess-plan")?.["7"]).toEqual({ revision: 2, shapes: [rect("a")] })
    expect(closedOf(writer, "sess-plan")).toBeUndefined()
    await writer.close()
  })

  test("the Archive lists closed boards oldest first by when they closed", async () => {
    const { writer, boards } = await world()
    for (const board of ["plan", "9", "notes", "3"]) {
      await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "clear" }] }, user)
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "drop" }] }, user)
    }
    const listed = await boards.archived({ session: "sess-plan" }, user)
    expect(listed.boards.map((board) => board.boardId)).toEqual(["plan", "9", "notes", "3"])
    await writer.close()
  })

  test("the person deletes a closed board by id, numbers too, and the last one takes the history with it", async () => {
    const { writer, boards } = await world()
    for (const board of ["plan", "7"]) {
      await boards.patch({ session: "sess-plan", board, create: true, ops: [{ op: "clear" }] }, user)
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "drop" }] }, user)
    }
    const planClosedAt = closedOf(writer, "sess-plan")?.plan?.closedAt
    await boards.deleteClosed({ session: "sess-plan", board: "7" }, user)
    expect(closedOf(writer, "sess-plan")).toEqual({
      plan: { board: { revision: 1, shapes: [] }, closedAt: planClosedAt! },
    })
    await boards.deleteClosed({ session: "sess-plan", board: "plan" }, user)
    const run = writer.current().stations[0]!.sessions[0]!.run
    if (run?.kind !== "conversation") throw new Error("unreachable")
    expect(Object.hasOwn(run, "archivedBoards")).toBe(false)
    await writer.close()
  })

  test("a longer history an older build wrote still boots, and the next close trims it", async () => {
    const { writer, directory } = await world()
    const history = Object.fromEntries(
      Array.from({ length: BOARDS_MAX_CLOSED_PER_SESSION + 3 }, (_, index) => [
        `old-${index}`,
        { board: { revision: 1, shapes: [] }, closedAt: new Date(Date.parse("2026-09-01T00:00:00.000Z") + index * 1_000).toISOString() },
      ]),
    )
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) =>
          candidate.id === "sess-plan"
            ? session("sess-plan", {
                kind: "conversation",
                program: "pi",
                sessionFile: "/state/sess-plan.jsonl",
                summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
                archivedBoards: history,
              })
            : candidate,
        ),
      })),
    }))
    await writer.close()
    const reopened = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const archiveOf = () => {
      const plan = reopened.current().stations[0]?.sessions.find((candidate) => candidate.id === "sess-plan")
      return Object.keys(plan?.run?.kind === "conversation" ? (plan.run.archivedBoards ?? {}) : {})
    }
    expect(archiveOf()).toHaveLength(BOARDS_MAX_CLOSED_PER_SESSION + 3)
    const again = createSessionBoards({ writer: reopened, now: ticking() })
    await again.patch({ session: "sess-plan", board: "fresh", create: true, ops: [{ op: "clear" }] }, user)
    await again.patch({ session: "sess-plan", board: "fresh", ops: [{ op: "drop" }] }, user)
    expect(archiveOf()).toEqual([
      ...Object.keys(history).slice(-(BOARDS_MAX_CLOSED_PER_SESSION - 1)),
      "fresh",
    ])
    await reopened.close()
  })

  test("the bounds refuse whole rather than trimming", async () => {
    const { writer, boards } = await world()
    for (let index = 0; index < BOARDS_MAX_PER_SESSION; index += 1) {
      await boards.patch({ session: "sess-plan", board: `b${index}`, create: true, ops: [{ op: "clear" }] }, user)
    }
    await expect(
      boards.patch({ session: "sess-plan", board: "one-more", create: true, ops: [{ op: "clear" }] }, user),
    ).rejects.toThrow(new RegExp(`already holds ${BOARDS_MAX_PER_SESSION} boards`))
    const many = Array.from({ length: BOARD_MAX_SHAPES }, (_, index) => ({
      op: "add",
      shape: { id: `s${index}`, kind: "text", x: index, y: 0, text: "." },
    }))
    const chunk = 200
    for (let at = 0; at < many.length; at += chunk) {
      await boards.patch({ session: "sess-plan", board: "b0", ops: many.slice(at, at + chunk) }, user)
    }
    await expect(
      boards.patch(
        { session: "sess-plan", board: "b0", ops: [{ op: "add", shape: rect("over") }] },
        user,
      ),
    ).rejects.toThrow(new RegExp(`at most ${BOARD_MAX_SHAPES} shapes`))
    await expect(
      boards.patch({ session: "sess-plan", board: "b0", ops: Array.from({ length: 201 }, () => ({ op: "clear" })) }, user),
    ).rejects.toThrow(/at most 200 ops/)
    const heavy = Array.from({ length: 140 }, (_, index) => ({
      op: "add",
      shape: { id: `h${index}`, kind: "text", x: 0, y: 0, text: "x".repeat(2_000) },
    }))
    await expect(
      boards.patch({ session: "sess-plan", board: "b1", ops: heavy }, user),
    ).rejects.toThrow(new RegExp(`at most ${BOARD_MAX_BYTES} bytes`))
    await writer.close()
  })

  test("replace rewrites a shape whole in place; add with `at` returns to the stack", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: { ...rect("w", 200), link: { session: "sess-worker" } } },
          { op: "add", shape: rect("c", 400) },
        ],
      },
      user,
    )
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        ops: [{ op: "replace", shape: { id: "a", kind: "ellipse", x: 5, y: 5, w: 50, h: 50 } }],
      },
      user,
    )
    expect(boardsOf("sess-plan")?.plan?.shapes.map((shape) => shape.id)).toEqual(["a", "w", "c"])
    expect(boardsOf("sess-plan")?.plan?.shapes[0]).toEqual({ id: "a", kind: "ellipse", x: 5, y: 5, w: 50, h: 50 })
    /* The link rides through unchanged, or the replace is refused. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "replace", shape: { ...rect("w", 210), link: { session: "sess-worker" } } }] },
      user,
    )
    expect(boardsOf("sess-plan")?.plan?.shapes[1]).toEqual({ ...rect("w", 210), h: 52.6, link: { session: "sess-worker" } })
    for (const shape of [rect("w", 220), { ...rect("w", 220), link: { session: "sess-plan" } }, { ...rect("a"), link: { session: "sess-worker" } }]) {
      await expect(
        boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "replace", shape }] }, user),
      ).rejects.toThrow(/carries the shape's link through unchanged/)
    }
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "replace", shape: rect("zz") }] }, user),
    ).rejects.toThrow(/holds no shape "zz"/)
    /* Remove the middle, add it back at its index — or at an index past the end, clamped. */
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "remove", id: "w" }] }, user)
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("w", 210), at: 1 }] },
      user,
    )
    expect(boardsOf("sess-plan")?.plan?.shapes.map((shape) => shape.id)).toEqual(["a", "w", "c"])
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("z"), at: 99 }] }, user)
    expect(boardsOf("sess-plan")?.plan?.shapes.map((shape) => shape.id)).toEqual(["a", "w", "c", "z"])
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("q"), at: -1 }] }, user),
    ).rejects.toThrow(/at must be a non-negative integer/)
    await writer.close()
  })

  test("a create with a rename alone starts a named board, and with a clear alone an unnamed one", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch({ session: "sess-plan", board: "named", create: true, ops: [{ op: "rename", name: "the plan" }] }, user)
    await boards.patch({ session: "sess-plan", board: "b-abc123", create: true, ops: [{ op: "clear" }] }, user)
    expect(boardsOf("sess-plan")).toEqual({
      named: { name: "the plan", revision: 1, shapes: [] },
      "b-abc123": { revision: 1, shapes: [] },
    })
    await writer.close()
  })

  test("a spawn link is judged whole: the board, the shape, the caller's reach, and a free shape", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("free") },
          { op: "add", shape: { ...rect("taken", 200), link: { session: "sess-worker" } } },
          { op: "add", shape: { id: "note", kind: "text", x: 400, y: 0, text: "a note" } },
        ],
      },
      user,
    )
    const document = writer.current()
    const link = { session: "sess-plan", board: "plan", shape: "free" }
    expect(validateSpawnLink(document, link, user)).toBe("sess-plan")
    expect(validateSpawnLink(document, { board: "plan", shape: "free" }, own)).toBe("sess-plan")
    expect(() => validateSpawnLink(document, { board: "plan", shape: "free" }, user)).toThrow(
      /needs the session whose board holds the shape/,
    )
    expect(() => validateSpawnLink(document, { ...link, board: "nope" }, user)).toThrow(/holds no board "nope"/)
    expect(() => validateSpawnLink(document, { ...link, shape: "nope" }, user)).toThrow(/holds no shape "nope"/)
    expect(() => validateSpawnLink(document, { ...link, shape: "taken" }, user)).toThrow(
      /already stands for "sess-worker"; unlink it first/,
    )
    expect(() => validateSpawnLink(document, { ...link, session: "sess-shell" }, user)).toThrow(/is a terminal/)
    /* Ledger 171 (#12): a spawn stands its session on a box, never on the
       arrow that points at one. */
    expect(() => validateSpawnLink(document, { ...link, shape: "note" }, user)).toThrow(
      /only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "note" is a text\./,
    )
    /* A session not linked on the board has no reach; the linked one does. */
    expect(() => validateSpawnLink(document, link, { kind: "agent", sessionId: "sess-nobody" })).toThrow(/neither/)
    expect(validateSpawnLink(document, link, worker)).toBe("sess-plan")

    const linked = linkShapeInDocument(document, link, user, "sess-new")
    const board = linked.stations[0]!.sessions[0]!.run
    if (board?.kind !== "conversation") throw new Error("unreachable")
    expect(board.boards?.plan?.revision).toBe(2)
    expect(board.boards?.plan?.shapes[0]?.link).toEqual({ session: "sess-new" })
    /* The link is judged again against the document it lands in. */
    expect(() => linkShapeInDocument(linked, link, user, "sess-other")).toThrow(/already stands for "sess-new"/)
    /* A session that never stood takes its link back, including from a board
       closed before the session left; untouched boards stay untouched. */
    const standing = linked.stations[0]!.sessions[0]!.run
    if (standing?.kind !== "conversation") throw new Error("unreachable")
    const withArchived: StateDocument = {
      ...linked,
      stations: linked.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) =>
          candidate.id === "sess-plan"
            ? withConversationRun(
                { ...candidate },
                {
                  ...standing,
                  archivedBoards: {
                    closed: { board: { ...standing.boards!.plan!, revision: 10 }, closedAt: "2026-10-01T09:00:00.000Z" },
                  },
                },
              )
            : candidate,
        ),
      })),
    }
    const unlinked = unlinkSessionInDocument(withArchived, "sess-new")
      .stations[0]!.sessions[0]!.run
    if (unlinked?.kind !== "conversation") throw new Error("unreachable")
    expect(unlinked.boards?.plan?.revision).toBe(3)
    expect("link" in (unlinked.boards?.plan?.shapes[0] ?? {})).toBe(false)
    expect(unlinked.boards?.plan?.shapes[1]?.link).toEqual({ session: "sess-worker" })
    expect(unlinked.archivedBoards?.closed?.board.revision).toBe(11)
    expect(unlinked.archivedBoards?.closed?.closedAt).toBe("2026-10-01T09:00:00.000Z")
    expect(
      "link" in (unlinked.archivedBoards?.closed?.board.shapes[0] ?? {}),
    ).toBe(false)
    expect(unlinkSessionInDocument(withArchived, "sess-unknown")).toEqual(
      withArchived,
    )
    await writer.close()
  })

  test("a retired activation's lease is checked inside the write", async () => {
    const { writer, boards, boardsOf } = await world()
    await expect(
      boards.patch(
        { session: "sess-plan", board: "plan", ops: [{ op: "clear" }] },
        { kind: "station", stationId: "planner" },
        {
          assertLive: () => {
            throw new Error("retired")
          },
        },
      ),
    ).rejects.toThrow(/retired/)
    expect(boardsOf("sess-plan")).toBeUndefined()
    await writer.close()
  })
})

describe("the hand behind a selection", () => {
  test("a select records whose hand made it — the user's, or the session's whose credential sent it", async () => {
    const { boards, boardsOf } = await world()
    await boards.patch(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }, { op: "add", shape: rect("b", 200) }] },
      user,
    )
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["a"] }] }, user)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["a"], selectedBy: "user" })
    await boards.patch({ board: "plan", ops: [{ op: "select", ids: ["b"] }] }, own)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["b"], selectedBy: { session: "sess-plan" } })
    /* Station code holds the socket, not a conversation: it selects as the user. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["a", "b"] }] },
      { kind: "station", stationId: "planner" },
    )
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["a", "b"], selectedBy: "user" })
    expect(await boards.read({ session: "sess-plan", board: "plan" }, user)).toMatchObject({
      boards: { plan: { selection: ["a", "b"], selectedBy: "user" } },
    })
  })

  test("the hand leaves with the selection: an empty select, the last selected shape removed, or a clear", async () => {
    const { boards, boardsOf } = await world()
    const select = async (ids: string[]) =>
      boards.patch({ board: "plan", ops: [{ op: "select", ids }] }, own)
    await boards.patch(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }, { op: "add", shape: rect("b", 200) }] },
      user,
    )
    await select(["a"])
    await select([])
    expect("selectedBy" in (boardsOf("sess-plan")?.plan ?? {})).toBe(false)
    await select(["a", "b"])
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "remove", id: "a" }] }, user)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["b"], selectedBy: { session: "sess-plan" } })
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "remove", id: "b" }] }, user)
    expect("selectedBy" in (boardsOf("sess-plan")?.plan ?? {})).toBe(false)
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("c") }] }, user)
    await select(["c"])
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }] }, user)
    expect("selectedBy" in (boardsOf("sess-plan")?.plan ?? {})).toBe(false)
  })

  test("colour, text size and bold ride add and set, and a wrong value is refused by name", async () => {
    const { boards, boardsOf } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: { ...rect("a"), color: "accent" } },
          { op: "add", shape: { id: "t", kind: "text", x: 0, y: 80, text: "title", size: "l", bold: true } },
        ],
      },
      user,
    )
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "set", id: "t", fields: { size: "m", color: "muted" } }] },
      user,
    )
    expect(boardsOf("sess-plan")?.plan.shapes).toEqual([
      { ...rect("a"), color: "accent" },
      { id: "t", kind: "text", x: 0, y: 80, text: "title", size: "m", bold: true, color: "muted" },
    ])
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "a", fields: { color: "red" } }] }, user),
    ).rejects.toThrow(/color must be one of ink, accent, green, amber, brick, muted/)
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "t", fields: { size: "xl" } }] }, user),
    ).rejects.toThrow(/size must be one of s, m, l/)
    await expect(
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "a", fields: { size: "m" } }] }, user),
    ).rejects.toThrow(/unknown key "size"/)
  })

  test("the ends (BD-58): every head and the dash ride add, replace and set on arrows and lines, board.read answers them exactly, a set back to the default removes them, and a wrong value refuses by name", async () => {
    const { writer, boards, boardsOf } = await world()
    const patch = (ops: unknown[]) => boards.patch({ session: "sess-plan", board: "plan", ops: ops as never }, user)
    const shapes = () => boardsOf("sess-plan")?.plan.shapes
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: rect("b", 300) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b", fromHead: "diamond", toHead: "triangle", dash: true } },
          { op: "add", shape: { id: "l", kind: "line", from: { x: 0, y: 100 }, to: { x: 100, y: 100 }, toHead: "filled-diamond" } },
        ],
      },
      user,
    )
    /* Stored and read back exactly, the arrow routed like any. */
    expect(shapes()?.[2]).toEqual({ id: "ab", kind: "arrow", from: "a", to: "b", fromHead: "diamond", toHead: "triangle", dash: true, route: "auto" })
    expect(shapes()?.[3]).toEqual({ id: "l", kind: "line", from: { x: 0, y: 100 }, to: { x: 100, y: 100 }, toHead: "filled-diamond" })
    const read = await boards.read({ session: "sess-plan", board: "plan" }, user)
    const answered = "boards" in read ? read.boards.plan : undefined
    if (answered === undefined || !("shapes" in answered)) throw new Error("a full board read, not an image or an unchanged stub")
    expect(answered.shapes[2]).toMatchObject({ fromHead: "diamond", toHead: "triangle", dash: true })
    expect(answered.shapes[3]).toMatchObject({ toHead: "filled-diamond" })
    /* A set changes the ends alone; back to the default, the field is gone. */
    await patch([{ op: "set", id: "ab", fields: { fromHead: "arrow", toHead: "none" } }])
    expect(shapes()?.[2]).toMatchObject({ fromHead: "arrow", toHead: "none", dash: true })
    await patch([{ op: "set", id: "ab", fields: { fromHead: "none", toHead: "arrow", dash: false } }])
    expect(shapes()?.[2]).toEqual({ id: "ab", kind: "arrow", from: "a", to: "b", route: "auto" })
    await patch([{ op: "set", id: "l", fields: { toHead: "none", dash: true } }])
    expect(shapes()?.[3]).toEqual({ id: "l", kind: "line", from: { x: 0, y: 100 }, to: { x: 100, y: 100 }, dash: true })
    /* A replace carries them whole. */
    await patch([{ op: "replace", shape: { id: "l", kind: "line", from: { x: 0, y: 100 }, to: { x: 100, y: 100 }, fromHead: "triangle" } }])
    expect(shapes()?.[3]).toEqual({ id: "l", kind: "line", from: { x: 0, y: 100 }, to: { x: 100, y: 100 }, fromHead: "triangle" })
    /* The image draws the heads the canvas draws. */
    const image = boardToSvg(boardsOf("sess-plan")!.plan)
    expect(image.svg).toMatch(/<polygon data-arrowtail="l" data-head="triangle"/)
    /* Refused by name: an unknown head, a dash that is not true, the fields on a box. */
    await expect(patch([{ op: "set", id: "ab", fields: { toHead: "circle" } }])).rejects.toThrow(/toHead must be one of none, arrow, triangle, diamond, filled-diamond/)
    await expect(patch([{ op: "set", id: "ab", fields: { dash: "6 4" } }])).rejects.toThrow(/dash must be true, or absent for a solid stroke/)
    await expect(patch([{ op: "add", shape: { id: "x", kind: "line", from: "a", to: "b", dash: false } }])).rejects.toThrow(/dash must be true/)
    await expect(patch([{ op: "set", id: "a", fields: { toHead: "arrow" } }])).rejects.toThrow(/unknown key "toHead"/)
    await writer.close()
  })

  test("a group (BD-22) rides add and set, groups and ungroups in one patch, reads back, draws as the ungrouped shapes do, and a non-string or empty one refuses the whole patch", async () => {
    const { writer, boards, boardsOf } = await world()
    const patch = (ops: unknown[]) => boards.patch({ session: "sess-plan", board: "plan", ops: ops as never }, user)
    const shapes = () => boardsOf("sess-plan")?.plan.shapes
    await boards.patch(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: { ...rect("a"), group: "g1" } }, { op: "add", shape: rect("b", 300) }] },
      user,
    )
    expect(shapes()?.[0]).toEqual({ ...rect("a"), group: "g1" })
    const ungrouped = boardToSvg(boardsOf("sess-plan")!.plan).svg
    await patch([
      { op: "set", id: "a", fields: { group: "g2" } },
      { op: "set", id: "b", fields: { group: "g2" } },
    ])
    expect(shapes()?.map((shape) => shape.group)).toEqual(["g2", "g2"])
    expect(boardsOf("sess-plan")?.plan.revision).toBe(2)
    const read = await boards.read({ session: "sess-plan", board: "plan" }, own)
    const answered = "boards" in read ? read.boards.plan : undefined
    if (answered === undefined || !("shapes" in answered)) throw new Error("a full board read, not an image or an unchanged stub")
    expect(answered.shapes.map((shape) => shape.group)).toEqual(["g2", "g2"])
    expect(boardToSvg(boardsOf("sess-plan")!.plan).svg).toBe(ungrouped)
    await patch([
      { op: "set", id: "a", fields: { group: null } },
      { op: "set", id: "b", fields: { group: null } },
    ])
    expect(shapes()).toEqual([rect("a"), rect("b", 300)])
    await expect(patch([{ op: "set", id: "a", fields: { group: 3 } }])).rejects.toThrow(/group must be a non-empty string/)
    await expect(patch([{ op: "add", shape: { ...rect("c"), group: "" } }, { op: "remove", id: "a" }])).rejects.toThrow(/group must be a non-empty string/)
    expect(shapes()).toEqual([rect("a"), rect("b", 300)])
    await writer.close()
  })
})

describe("board.read", () => {
  test("reads the boards whole, one by name, or just the revision when nothing moved since", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [{ op: "add", shape: rect("a") }, { op: "select", ids: ["a"] }, { op: "rename", name: "the plan" }],
      },
      user,
    )
    await boards.patch({ session: "sess-plan", board: "notes", create: true, ops: [{ op: "clear" }] }, user)
    const plan = {
      name: "the plan",
      revision: 1,
      shapes: [rect("a")],
      selection: ["a"],
      selectedBy: "user" as const,
    }
    const owner = { session: "sess-plan" }
    expect(await boards.read({ session: "sess-plan" }, user)).toEqual({
      boards: { plan, notes: { revision: 1, shapes: [] } },
      owner,
    })
    /* The agent's own conversation is implied; the answer names it anyway. */
    expect(await boards.read({}, own)).toEqual({ boards: { plan, notes: { revision: 1, shapes: [] } }, owner })
    expect(await boards.read({ board: "plan" }, own)).toEqual({ boards: { plan }, owner })
    /* `since` is whole-or-nothing per board: at or below, the revision alone. */
    expect(await boards.read({ since: 1 }, own)).toEqual({
      boards: { plan: { revision: 1, unchanged: true }, notes: { revision: 1, unchanged: true } },
      owner,
    })
    await boards.patch({ board: "plan", ops: [{ op: "add", shape: rect("b", 200) }] }, own)
    expect(await boards.read({ since: 1 }, own)).toEqual({
      boards: {
        plan: {
          name: "the plan",
          revision: 2,
          shapes: [rect("a"), rect("b", 200)],
          selection: ["a"],
          selectedBy: "user",
        },
        notes: { revision: 1, unchanged: true },
      },
      owner,
    })
    /* The answer is a copy, never the document's own value. */
    const answer = await boards.read({ board: "plan" }, own)
    const held = writer.current().stations[0]!.sessions[0]!.run
    expect("boards" in answer ? answer.boards.plan : undefined).not.toBe(
      held?.kind === "conversation" ? held.boards?.plan : undefined,
    )
    await writer.close()
  })

  test("a linked session reads the board it is linked on and nothing else; the user and station code read all", async () => {
    const { writer, boards } = await world()
    await boards.patch({ session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    await boards.patch({ session: "sess-plan", board: "private", create: true, ops: [{ op: "add", shape: rect("z") }] }, user)
    const idsOf = (answer: Awaited<ReturnType<SessionBoards["read"]>>) =>
      "boards" in answer ? Object.keys(answer.boards) : []
    /* Not linked anywhere: the page is empty, a named board refuses. */
    expect(idsOf(await boards.read({ session: "sess-plan" }, worker))).toEqual([])
    await expect(boards.read({ session: "sess-plan", board: "plan" }, worker)).rejects.toThrow(/neither for "plan"/)
    await boards.patch({ board: "plan", ops: [{ op: "link", id: "a", session: "sess-worker" }] }, own)
    expect(idsOf(await boards.read({ session: "sess-plan" }, worker))).toEqual(["plan"])
    expect(idsOf(await boards.read({ session: "sess-plan", board: "plan" }, worker))).toEqual(["plan"])
    expect(idsOf(await boards.read({ session: "sess-plan" }, { kind: "station", stationId: "planner" }))).toEqual([
      "plan",
      "private",
    ])
    /* The user and station code name the session; a terminal or unknown one refuses. */
    await expect(boards.read({}, user)).rejects.toThrow(/needs the session/)
    await expect(boards.read({ session: "sess-shell" }, user)).rejects.toThrow(/is a terminal/)
    await expect(boards.read({ session: "sess-plan", board: "nope" }, user)).rejects.toThrow(/holds no board "nope"/)
    await writer.close()
  })

  test("as image answers one named board as a PNG drawing", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: rect("b", 200) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b", text: "then" } },
        ],
      },
      user,
    )
    const image = await boards.read({ board: "plan", as: "image" }, own)
    expect("data" in image).toBe(true)
    if ("data" in image) {
      expect(image.board).toBe("plan")
      expect(image.revision).toBe(1)
      expect(image.mimeType).toBe("image/png")
      expect(readPng(image.data).width).toBe(image.width)
      expect(image.width).toBeGreaterThan(300)
      expect(image.height).toBeGreaterThan(40)
    }
    await expect(boards.read({ as: "image" }, own)).rejects.toThrow(/needs the board/)
    await writer.close()
  })
})

/* WB-04: a file range pinned as evidence. To the patch it is one more
   shape — placed, connected, moved, selected, removed, put back — and its
   bytes never ride on the board: the card names them by reference, the
   daemon stores the name and reads none of the provenance. */
describe("file cards", () => {
  const card = (id: string, x = 0) => ({
    id,
    kind: "file" as const,
    x,
    y: 0,
    w: 320,
    h: 120,
    source: { machine: "devbox", root: "tend", path: "apps/daemon/src/state/state-writer.ts" },
    range: { from: 12, to: 40 },
  })

  test("a card is placed, connected, moved, selected, removed and put back like any shape", async () => {
    const { writer, boards, boardsOf } = await world()
    /* The first stroke starts the board, as the canvas's first stroke on a wanted board does. */
    const patch = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: boardsOf("sess-plan")?.plan === undefined, ops }, user)
    const held = () => boardsOf("sess-plan")?.plan
    await patch([
      { op: "add", shape: rect("a") },
      { op: "add", shape: card("ev", 400) },
      { op: "add", shape: { id: "a-ev", kind: "arrow", from: "a", to: "ev" } },
      { op: "select", ids: ["ev"] },
    ])
    /* Stored exactly: no fit grows it, no route touches it. The arrow
       between a box and the card is the daemon's to route, like any. */
    expect(held()?.shapes[1]).toEqual(card("ev", 400))
    expect(held()?.shapes[2]).toEqual({ id: "a-ev", kind: "arrow", from: "a", to: "ev", route: "auto" })
    expect(held()?.selection).toEqual(["ev"])
    expect(held()?.selectedBy).toEqual("user")
    /* A move is a set of its corner; the provenance and the card's own
       revision ride through untouched. */
    await patch([{ op: "set", id: "ev", fields: { x: 600, y: 80, color: "amber" } }])
    expect(held()?.shapes[1]).toEqual({ ...card("ev", 600), y: 80, color: "amber" })
    /* Undo, as the hand's history spells it: the prior shape back whole. */
    await patch([{ op: "replace", shape: card("ev", 400) }])
    expect(held()?.shapes[1]).toEqual(card("ev", 400))
    /* A refresh is a replace carrying the lines and the revision they now
       read at; its undo puts the earlier pair back. */
    const refreshed = {
      ...card("ev", 400),
      range: { from: 14, to: 42 },
      revision: "d".repeat(64),
    }
    await patch([{ op: "replace", shape: refreshed }])
    expect(held()?.shapes[1]).toEqual(refreshed)
    await patch([{ op: "replace", shape: card("ev", 400) }])
    expect(held()?.shapes[1]).toEqual(card("ev", 400))
    /* Removed: gone from the drawing and the selection; put back at its
       index, as an undo does, the stack order returns. */
    await patch([{ op: "remove", id: "ev" }])
    expect(held()?.shapes.map((shape) => shape.id)).toEqual(["a", "a-ev"])
    expect("selection" in (held() ?? {})).toBe(false)
    await patch([{ op: "add", shape: card("ev", 400), at: 1 }])
    expect(held()?.shapes.map((shape) => shape.id)).toEqual(["a", "ev", "a-ev"])
    expect(held()?.revision).toBe(7)
    await writer.close()
  })

  /* DK-12: a card may name a file that is not reachable from here, and that
     is allowed — pointing at a file on another branch or another box is a
     reasonable thing for a conversation to hold. What must not happen is
     that nobody is told. The patch applies either way; it just answers. */
  test("the patch answers which file cards name this conversation's machine", async () => {
    const { writer, boards, boardsOf } = await world()
    /* The first stroke starts the board, as the canvas's first stroke on a wanted board does. */
    const patch = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: boardsOf("sess-plan")?.plan === undefined, ops }, user)

    /* `sess-plan` is on "local"; this card names "devbox". The person
       cannot open it from here whatever is on disk over there, because a
       station may only read its own machine. */
    const away = await patch([{ op: "add", shape: card("ev") }])
    expect(away).toEqual({ cards: [{ id: "ev", machine: "devbox", onThisMachine: false }] })
    /* And it still landed: this reports, it does not refuse. */
    expect(boardsOf("sess-plan")?.plan?.shapes.map((shape) => shape.id)).toEqual(["ev"])

    const here = await patch([
      { op: "add", shape: { ...card("home", 400), source: { machine: "local", root: "tend", path: "a.ts" } } },
    ])
    expect(here).toEqual({ cards: [{ id: "home", machine: "local", onThisMachine: true }] })

    /* A replace is the other way a card's machine arrives whole. */
    const moved = await patch([
      { op: "replace", shape: { ...card("home", 400), source: { machine: "elsewhere", root: "tend", path: "a.ts" } } },
    ])
    expect(moved).toEqual({ cards: [{ id: "home", machine: "elsewhere", onThisMachine: false }] })

    /* Nothing to say about a patch that drew no cards. `set` is not read:
       it merges plain fields and cannot carry a source. */
    expect(await patch([{ op: "add", shape: rect("a") }])).toEqual({})
    expect(await patch([{ op: "set", id: "a", fields: { x: 10 } }])).toEqual({})
    await writer.close()
  })

  test("malformed provenance refuses the whole patch by name; a card never stands for a session", async () => {
    const { writer, boards, boardsOf } = await world()
    const attempt = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: boardsOf("sess-plan")?.plan === undefined, ops }, user)
    await expect(attempt([{ op: "add", shape: { ...card("ev"), range: { from: 9, to: 4 } } }])).rejects.toThrow(
      /ops\[0\] \(add\)\.shape\.range\.to must be at least ops\[0\] \(add\)\.shape\.range\.from\./,
    )
    await expect(
      attempt([{ op: "add", shape: { ...card("ev"), source: { machine: "devbox", root: "tend" } } }]),
    ).rejects.toThrow(/shape\.source is missing "path"\./)
    /* A card carries no bytes at all: the field that once named them is
       refused, not ignored (DK-04). */
    await expect(attempt([{ op: "add", shape: { ...card("ev"), retained: "blob:sha256-9f86" } }])).rejects.toThrow(
      /shape carries an unknown key "retained"\./,
    )
    await expect(attempt([{ op: "add", shape: { ...card("ev"), text: "const x = 1" } }])).rejects.toThrow(
      /shape carries an unknown key "text"\./,
    )
    await expect(
      attempt([{ op: "add", shape: { ...card("ev"), link: { session: "sess-worker" } } }]),
    ).rejects.toThrow(/shape carries an unknown key "link"\./)
    expect(boardsOf("sess-plan")).toBeUndefined()
    await attempt([{ op: "add", shape: card("ev") }])
    await expect(attempt([{ op: "set", id: "ev", fields: { excerpt: "const x = 1" } }])).rejects.toThrow(
      /unknown key "excerpt"/,
    )
    /* The revision is the file's own hash, and it needs the lines it
       speaks for: a card naming a whole file has nothing for it to say. */
    await expect(attempt([{ op: "set", id: "ev", fields: { retained: "blob:sha256-9f86" } }])).rejects.toThrow(
      /unknown key "retained"/,
    )
    await expect(attempt([{ op: "link", id: "ev", session: "sess-worker" }])).rejects.toThrow(
      /only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "ev" is a file\./,
    )
    expect(boardsOf("sess-plan")?.plan?.shapes).toEqual([card("ev")])
    await writer.close()
  })

  test("a read carries the card's reference and never its bytes; the image draws its provenance; a reopen keeps it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-evidence-"))
    const open = () => openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    let writer = await open()
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: [
        {
          id: "planner",
          title: "Planner",
          updatedRevision: 0,
          draw: null,
          view: null,
          pendingVersion: null,
          conditions: [],
          sessions: [conversation("sess-plan")],
        },
      ],
    }))
    let boards = createSessionBoards({ writer, now: () => new Date() })
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: card("ev", 400) },
          { op: "add", shape: { id: "a-ev", kind: "arrow", from: "a", to: "ev" } },
        ],
      },
      user,
    )
    const answer = await boards.read({ board: "plan" }, own)
    const page = "boards" in answer ? answer.boards.plan : undefined
    expect(page !== undefined && "shapes" in page ? page.shapes[1] : undefined).toEqual(card("ev", 400))
    /* The card on the wire is where it points and nothing more: no key of
       it is a byte of the file — on the read, and on the snapshot every
       viewer streams. */
    const wire = JSON.stringify(page !== undefined && "shapes" in page ? page.shapes[1] : undefined)
    expect(wire).toContain("state-writer.ts")
    for (const key of ["bytes", "excerpt", "content", "text", "retained"]) expect(wire).not.toContain(`"${key}"`)
    const projected = projectSnapshot(writer.current()).stations[0]!.sessions[0]!.conversation?.boards?.plan
    const snapshot = JSON.stringify(projected?.shapes[1])
    expect(snapshot).toContain("state-writer.ts")
    for (const key of ["bytes", "excerpt", "content", "text", "retained"]) expect(snapshot).not.toContain(`"${key}"`)
    /* The image the daemon serves is a PNG rendered from the drawing; the
       drawing of the page it read names the provenance and never the
       reference (the boards package proves the SVG's text itself). */
    const image = await boards.read({ board: "plan", as: "image" }, own)
    expect("data" in image && image.mimeType === "image/png").toBe(true)
    const drawn = boardToSvg(page as Parameters<typeof boardToSvg>[0]).svg
    expect(drawn).toContain(">state-writer.ts  lines 12–40</text>")
    expect(drawn).toContain(">devbox · tend/apps/daemon/src/state</text>")
    expect(drawn).not.toContain("blob:sha256")
    /* The document on disk decodes with the card in it. */
    await writer.close()
    writer = await open()
    boards = createSessionBoards({ writer, now: () => new Date() })
    const reopened = await boards.read({ board: "plan" }, own)
    const kept = "boards" in reopened ? reopened.boards.plan : undefined
    expect(kept !== undefined && "shapes" in kept ? kept.shapes.map((shape) => shape.id) : []).toEqual([
      "a",
      "ev",
      "a-ev",
    ])
    expect(kept !== undefined && "shapes" in kept ? kept.shapes[1] : undefined).toEqual(card("ev", 400))
    await writer.close()
  })
})

/* BD-53: a Mermaid diagram is one shape whose source the board keeps as
   bounded text, byte for byte, and never reads. Every fixture of the type
   table goes in through add, set and replace and comes back from
   board.read exactly as sent — through the document on disk as well. */
describe("Mermaid diagrams", () => {
  type TypeRow = { id: string; fixture: string }
  const fixtures = join(import.meta.dir, "../../../../packages/boards/src/board-mermaid-fixtures")
  const rows: TypeRow[] = JSON.parse(readFileSync(join(fixtures, "types.json"), "utf8"))
  const sources = rows.map((row) => ({ id: row.id.replace(/[^A-Za-z0-9]/g, "_"), source: readFileSync(join(fixtures, row.fixture), "utf8") }))
  const diagram = (id: string, source: string, x = 0) => ({ id, kind: "mermaid" as const, x, y: 0, w: 640, h: 400, source })
  const seedLegacy = (writer: StateWriter, shapes: BoardShape[]) => writer.write((document: StateDocument) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session): SessionRecord => session.id === "sess-plan" && session.run?.kind === "conversation"
        ? { ...session, run: { ...session.run, boards: { ...(session.run.boards ?? {}), plan: { revision: 1, shapes } } } } as SessionRecord
        : session),
    })),
  }))
  /* The variants a source may arrive in, none of them trimmed or normalised. */
  const crlf = (source: string) => source.replace(/\r?\n/g, "\r\n")
  const decorated = (source: string) =>
    `---\r\ntitle: kept\t\r\n---\r\n%%{init: {"theme": "dark"}}%%\n%% a comment  \n\t${source.replace(/\n/g, "  \n")}\t \n\n`

  const shapesOf = async (boards: SessionBoards) => {
    const answer = await boards.read({ board: "plan" }, own)
    const page = "boards" in answer ? answer.boards.plan : undefined
    if (page === undefined || !("shapes" in page)) throw new Error("expected full geometry")
    return page.shapes
  }
  const sourcesOf = (shapes: readonly BoardShape[]) =>
    shapes.flatMap((shape) => (shape.kind === "mermaid" ? [[shape.id, shape.source] as const] : []))

  test("every type's source comes back from board.read byte for byte after add, set and replace, and after a reopen", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-mermaid-"))
    const open = () => openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    let writer = await open()
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: [{ id: "planner", title: "Planner", updatedRevision: 0, draw: null, view: null, pendingVersion: null, conditions: [], sessions: [conversation("sess-plan")] }],
    }))
    let boards = createSessionBoards({ writer, now: () => new Date() })
    expect(sources).toHaveLength(38)
    await seedLegacy(writer, sources.map(({ id, source }, index) => diagram(id, source, index * 700)))
    expect(sourcesOf(await shapesOf(boards))).toEqual(sources.map(({ id, source }) => [id, source]))

    await boards.patch({ board: "plan", ops: sources.map(({ id, source }) => ({ op: "set", id, fields: { source: crlf(source) } })) }, own)
    const afterSet = await shapesOf(boards)
    expect(sourcesOf(afterSet)).toEqual(sources.map(({ id, source }) => [id, crlf(source)]))
    /* A source set moves nothing else. */
    expect(afterSet.map((shape) => (shape.kind === "mermaid" ? [shape.x, shape.y, shape.w, shape.h] : []))).toEqual(
      sources.map((_, index) => [index * 700, 0, 640, 400]),
    )

    await boards.patch({ board: "plan", ops: sources.map(({ id, source }, index) => ({ op: "replace", shape: diagram(id, decorated(source), index * 700) })) }, own)
    const replaced = sourcesOf(await shapesOf(boards))
    expect(replaced).toEqual(sources.map(({ id, source }) => [id, decorated(source)]))

    await writer.close()
    writer = await open()
    boards = createSessionBoards({ writer, now: () => new Date() })
    expect(sourcesOf(await shapesOf(boards))).toEqual(replaced)
    await writer.close()
  })

  test("a colour, an empty or oversized source, a non-positive size or an unknown key refuses the whole patch by name", async () => {
    const { writer, boards, boardsOf } = await world()
    const attempt = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: boardsOf("sess-plan")?.plan === undefined, ops }, user)
    const refusals: [Record<string, unknown>, RegExp][] = [
      [{ color: "accent" }, /shape carries an unknown key "color"\./],
      [{ source: "" }, /shape\.source must not be empty\./],
      [{ source: "x".repeat(BOARD_MAX_MERMAID_CHARS + 1) }, /shape\.source must be at most 50000 characters\./],
      [{ w: 0 }, /shape\.w must be above 0\./],
      [{ h: -1 }, /shape\.h must be above 0\./],
      [{ text: "a label" }, /shape carries an unknown key "text"\./],
      [{ rendition: "<svg/>" }, /shape carries an unknown key "rendition"\./],
    ]
    for (const [extra, refusal] of refusals) {
      await expect(attempt([{ op: "add", shape: rect("a") }, { op: "add", shape: { ...diagram("d", "pie"), ...extra } }])).rejects.toThrow(refusal)
    }
    expect(boardsOf("sess-plan")).toBeUndefined()
    await seedLegacy(writer, [diagram("d", "pie\n")])
    await expect(attempt([{ op: "set", id: "d", fields: { color: "brick" } }])).rejects.toThrow(/unknown key "color"/)
    await expect(attempt([{ op: "set", id: "d", fields: { source: "" } }])).rejects.toThrow(/source must not be empty/)
    await expect(attempt([{ op: "set", id: "d", fields: { w: 0 } }])).rejects.toThrow(/w must be above 0/)
    expect(boardsOf("sess-plan")?.plan?.shapes).toEqual([diagram("d", "pie\n")])
    await writer.close()
  })

  test("a diagram may stand for a session, and an arrow binds to it as to a box", async () => {
    const { writer, boards, boardsOf } = await world()
    await seedLegacy(writer, [diagram("d", "sequenceDiagram\n  A->>B: hi\n"), rect("r", 900), { id: "r-d", kind: "arrow", from: "r", to: "d" }])
    await boards.patch({ board: "plan", ops: [{ op: "link", id: "d", session: "sess-worker" }] }, own)
    const shapes = boardsOf("sess-plan")?.plan?.shapes ?? []
    expect(shapes[0]).toEqual({ ...diagram("d", "sequenceDiagram\n  A->>B: hi\n"), link: { session: "sess-worker" } })
    expect(shapes[2]).toMatchObject({ from: "r", to: "d" })
    await writer.close()
  })

  test("the image draws each diagram as its labelled placeholder, whatever the source", async () => {
    const { writer, boards } = await world()
    const pick = (id: string) => sources.find((entry) => entry.id === id)!.source
    await seedLegacy(writer, [diagram("seq", pick("sequence")), diagram("pie", pick("pie"), 700), diagram("broken", "gantt\n  title Broken plan\n  this is not ::: gantt\n", 1400)])
    const image = await boards.read({ board: "plan", as: "image" }, own)
    if (!("data" in image)) throw new Error("expected the image answer")
    expect(image.mimeType).toBe("image/png")
    const stored = await shapesOf(boards)
    const drawn = boardToSvg({ revision: 3, shapes: stored }).svg
    expect(drawn).toContain(">Mermaid sequenceDiagram</text>")
    expect(drawn).toContain(">Mermaid pie</text>")
    expect(drawn).toContain(">Pets adopted by volunteers</text>")
    expect(drawn).toContain(">Mermaid gantt</text>")
    expect(drawn).toContain(">Broken plan</text>")
    expect(drawn.match(/>read its source with board\.read<\/text>/g)).toHaveLength(3)
    expect(image.data).toBe((await boardToImage({ revision: 1, shapes: stored })).data)
    await writer.close()
  })

  test("new Mermaid blocks refuse through every writer path; a mixed patch is atomic", async () => {
    const { writer, boards, boardsOf } = await world()
    const legacy = diagram("old", "pie\n  \"A\" : 1\n")
    await seedLegacy(writer, [legacy, rect("r", 900)])
    const before = boardsOf("sess-plan")?.plan
    const attempt = (ops: unknown[]) => boards.patch({ board: "plan", ops }, own)
    await expect(attempt([{ op: "add", shape: rect("fresh") }, { op: "add", shape: diagram("new", "pie\n") }])).rejects.toThrow(/new Mermaid blocks are unavailable/)
    await expect(attempt([{ op: "replace", shape: diagram("r", "pie\n") }])).rejects.toThrow(/new Mermaid blocks are unavailable/)
    await expect(attempt([{ op: "set", id: "r", fields: { kind: "mermaid", source: "pie\n", w: 640, h: 400 } }])).rejects.toThrow(/cannot change "kind"/)
    await expect(attempt([{ op: "remove", id: "old" }, { op: "add", shape: legacy }])).rejects.toThrow(/new Mermaid blocks are unavailable/)
    expect(boardsOf("sess-plan")?.plan).toEqual(before)
    await boards.patch({ board: "plan", ops: [{ op: "set", id: "old", fields: { source: "pie\n  \"B\" : 2\n" } }] }, own)
    await boards.patch({ board: "plan", ops: [{ op: "replace", shape: diagram("old", "sequenceDiagram\n A->>B: hi\n") }] }, own)
    expect(sourcesOf(await shapesOf(boards))).toEqual([["old", "sequenceDiagram\n A->>B: hi\n"]])
    await writer.close()
  })

  test("an archived board restores its previously saved Mermaid block without creating a new one", async () => {
    const { writer, boards } = await world()
    const legacy = diagram("old", "sequenceDiagram\n A->>B: hi\n")
    await seedLegacy(writer, [legacy])
    await boards.patch({ board: "plan", ops: [{ op: "drop" }] }, own)
    await boards.patch({ board: "plan", ops: [{ op: "restore" }] }, own)
    expect(sourcesOf(await shapesOf(boards))).toEqual([["old", legacy.source]])
    await writer.close()
  })
})

/* A station's own boards: the second owner. prs keys one per PR, so the
   drawing outlives every lane that drew on it; the scope follows hosting. */
describe("station boards", () => {
  const twoStations = async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-station-boards-"))
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const station = (id: string, sessions: SessionRecord[]): StationRecord => ({
      id,
      title: id,
      updatedRevision: 0,
      draw: null,
      view: null,
      pendingVersion: null,
      conditions: [],
      sessions,
    })
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: [
        station("prs", [conversation("sess-review"), conversation("sess-fix")]),
        station("workers", [conversation("sess-worker-1")]),
      ],
    }))
    const held = () => writer.current().stations.find((c) => c.id === "prs")?.boards
    return { writer, boards: createSessionBoards({ writer, now: () => new Date() }), held, directory }
  }
  const review = { kind: "agent", sessionId: "sess-review" } as const
  const fixer = { kind: "agent", sessionId: "sess-fix" } as const
  const foreign = { kind: "agent", sessionId: "sess-worker-1" } as const
  const prsCode = { kind: "station", stationId: "prs" } as const
  const workersCode = { kind: "station", stationId: "workers" } as const
  const pr = { station: "prs", board: "pr:3075" }

  test("the user, the owning station, and any session hosted in it draw; a foreign station or session is refused by name", async () => {
    const { writer, boards, held } = await twoStations()
    await boards.patch({ ...pr, create: true, ops: [{ op: "add", shape: rect("registry") }] }, user)
    await boards.patch({ ...pr, ops: [{ op: "add", shape: rect("rls", 200) }] }, prsCode)
    await boards.patch({ ...pr, ops: [{ op: "add", shape: rect("importer", 400) }] }, review)
    await boards.patch({ ...pr, ops: [{ op: "select", ids: ["importer"] }] }, fixer)
    expect(held()?.["pr:3075"]).toEqual({
      revision: 4,
      shapes: [rect("registry"), rect("rls", 200), rect("importer", 400)],
      selection: ["importer"],
      selectedBy: { session: "sess-fix" },
    })
    await expect(
      boards.patch({ ...pr, ops: [{ op: "add", shape: rect("x") }] }, foreign),
    ).rejects.toThrow(/on its station's boards; "sess-worker-1" is none of those for "prs\/pr:3075"/)
    await expect(
      boards.patch({ ...pr, ops: [{ op: "add", shape: rect("x") }] }, workersCode),
    ).rejects.toThrow(/"workers" does not hold "prs\/pr:3075"/)
    /* Linked on the board, a foreign session may draw where it was drawn. */
    await boards.patch({ ...pr, ops: [{ op: "link", id: "importer", session: "sess-worker-1" }] }, user)
    await boards.patch({ ...pr, ops: [{ op: "add", shape: rect("backfill", 600) }] }, foreign)
    expect(held()?.["pr:3075"]?.shapes.map((shape) => shape.id)).toEqual([
      "registry",
      "rls",
      "importer",
      "backfill",
    ])
    /* The station's boards never touch a conversation's. */
    for (const station of writer.current().stations) {
      for (const session of station.sessions) {
        expect(session.run?.kind === "conversation" ? session.run.boards : undefined).toBeUndefined()
      }
    }
    await writer.close()
  })

  test("a holder is a session or a station, never both, and a station must be on the board", async () => {
    const { writer, boards } = await twoStations()
    await expect(
      boards.patch({ session: "sess-review", station: "prs", board: "x", ops: [{ op: "clear" }] }, user),
    ).rejects.toThrow(/name one, not both/)
    await expect(
      boards.patch({ station: "nope", board: "x", ops: [{ op: "clear" }] }, user),
    ).rejects.toThrow(/The station "nope" is not on the board/)
    await writer.close()
  })

  test("reads name the owner; a hosted session sees every board, a foreign one only what it is linked on", async () => {
    const { writer, boards } = await twoStations()
    await boards.patch({ ...pr, create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    await boards.patch({ station: "prs", board: "pr:3078", create: true, ops: [{ op: "add", shape: rect("b") }] }, user)
    const owner = { station: "prs" }
    expect(await boards.read({ station: "prs" }, review)).toEqual({
      boards: {
        "pr:3075": { revision: 1, shapes: [rect("a")] },
        "pr:3078": { revision: 1, shapes: [rect("b")] },
      },
      owner,
    })
    expect(await boards.read({ station: "prs", board: "pr:3078", since: 1 }, prsCode)).toEqual({
      boards: { "pr:3078": { revision: 1, unchanged: true } },
      owner,
    })
    expect(await boards.read({ station: "prs" }, foreign)).toEqual({ boards: {}, owner })
    await expect(boards.read({ station: "prs", board: "pr:3075" }, foreign)).rejects.toThrow(
      /none of those for "prs\/pr:3075"/,
    )
    await expect(boards.read({ station: "prs", board: "pr:9" }, user)).rejects.toThrow(
      /The station "prs" holds no board "pr:9"/,
    )
    const image = await boards.read({ station: "prs", board: "pr:3075", as: "image" }, fixer)
    expect("data" in image && image.board).toBe("pr:3075")
    await writer.close()
  })

  test("a station board keeps no history: drop deletes it, restore and the archive read refuse", async () => {
    const { writer, boards, held } = await twoStations()
    await boards.patch({ ...pr, create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    await boards.patch({ ...pr, ops: [{ op: "drop" }] }, prsCode)
    expect(held()).toBeUndefined()
    expect(Object.hasOwn(writer.current().stations[0]!, "boards")).toBe(false)
    await expect(boards.patch({ ...pr, ops: [{ op: "restore" }] }, user)).rejects.toThrow(
      /keep no history; there is nothing to restore/,
    )
    await expect(boards.archived({ station: "prs" }, user)).rejects.toThrow(/keep no history/)
    /* The id is free again: a new board, from revision one. */
    await boards.patch({ ...pr, create: true, ops: [{ op: "add", shape: rect("b") }] }, review)
    expect(held()?.["pr:3075"]?.revision).toBe(1)
    await writer.close()
  })

  test("the shelf is wider than a conversation's, and refuses whole past it", async () => {
    const { writer, boards } = await twoStations()
    for (let index = 0; index < BOARDS_MAX_PER_STATION; index += 1) {
      await boards.patch({ station: "prs", board: `pr:${index}`, create: true, ops: [{ op: "clear" }] }, user)
    }
    await expect(
      boards.patch({ station: "prs", board: "pr:one-more", create: true, ops: [{ op: "clear" }] }, user),
    ).rejects.toThrow(new RegExp(`The station "prs" already holds ${BOARDS_MAX_PER_STATION} boards`))
    await writer.close()
  })

  test("a full shelf survives the next boot", async () => {
    const { writer, boards, directory } = await twoStations()
    for (let index = 0; index < BOARDS_MAX_PER_STATION; index += 1) {
      await boards.patch({ station: "prs", board: `pr:${index}`, create: true, ops: [{ op: "clear" }] }, user)
    }
    await writer.close()
    const reopened = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const prs = reopened.current().stations.find((station) => station.id === "prs")
    expect(Object.keys(prs?.boards ?? {})).toHaveLength(BOARDS_MAX_PER_STATION)
    await reopened.close()
  })

  test("station boards ride the snapshot whole, beside the station's sessions", async () => {
    const { writer, boards } = await twoStations()
    await boards.patch({ ...pr, create: true, ops: [{ op: "add", shape: rect("a") }] }, user)
    const snapshot = projectSnapshot(writer.current())
    const prs = snapshot.stations.find((station) => station.id === "prs")
    expect(prs?.boards).toEqual({ "pr:3075": { revision: 1, shapes: [rect("a")] } })
    expect(prs?.boards).not.toBe(writer.current().stations[0]!.boards)
    expect(snapshot.stations.find((station) => station.id === "workers")?.boards).toBeUndefined()
    await writer.close()
  })
})

/* The patch-time law: a box grows to hold its words, an arrow between two
   shapes is handed to the daemon, and the whole board is re-routed whenever
   anything on it moves — once, in the daemon, so the canvas, the image and
   the agent's read-back never disagree. */
describe("fit and routing at patch time", () => {
  const box = (id: string, x: number, y: number, text?: string) => ({
    id,
    kind: "rect" as const,
    x,
    y,
    w: 160,
    h: 60,
    ...(text === undefined ? {} : { text }),
  })
  const prose =
    "the daemon fits the box to the words the author wrote so a long label is never a refusal"

  /* The read answers geometry or an image; these tests ask for one at a
     time and say which. */
  const readBoard = async (boards: SessionBoards, board = "plan") => {
    const answer = await boards.read({ session: "sess-plan", board }, user)
    if (!("boards" in answer)) throw new Error("expected the geometry answer")
    return answer.boards[board]!
  }
  const shapesOf = async (boards: SessionBoards, board = "plan"): Promise<BoardShape[]> => {
    const held = await readBoard(boards, board)
    if (!("shapes" in held)) throw new Error("expected a board that moved")
    return held.shapes
  }

  test("a box added with prose lands already tall enough, and a longer text grows it again", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: box("why", 0, 0, prose) }] },
      user,
    )
    const added = (await shapesOf(boards))[0]!
    expect(added.kind === "rect" && added.h).toBe(86)
    expect(added.kind === "rect" && added.w).toBe(160)

    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "set", id: "why", fields: { text: `${prose} and then some more of it` } }] },
      user,
    )
    const grown = (await shapesOf(boards))[0]!
    expect(grown.kind === "rect" && grown.h).toBeGreaterThan(86)

    /* A box nobody touched keeps the size it was given. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: box("small", 400, 0, "go") }] },
      user,
    )
    const untouched = (await shapesOf(boards))[0]!
    expect(untouched.kind === "rect" && untouched.h).toBe(grown.kind === "rect" ? grown.h : 0)
    await writer.close()
  })

  test("an arrow between two shapes is routed around what stands between them, and re-routed when it moves", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: box("a", 0, 0) },
          { op: "add", shape: box("b", 500, 0) },
          { op: "add", shape: box("c", 240, -20) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b" } },
        ],
      },
      user,
    )
    const drawn = async () => {
      const shape = (await shapesOf(boards)).find((held: BoardShape) => held.id === "ab")!
      if (shape.kind !== "arrow") throw new Error("not an arrow")
      return shape
    }
    const routed = await drawn()
    expect(routed.route).toBe("auto")
    expect(routed.points?.length).toBeGreaterThan(0)
    /* No waypoint sits inside c, margin included. */
    for (const point of routed.points ?? []) {
      expect(point.x > 224 && point.x < 416 && point.y > -36 && point.y < 96).toBe(false)
    }

    /* The user nudges c down: the arrow finds its new way in that patch,
       at that revision — no second patch, no stale drawing. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "set", id: "c", fields: { y: 10 } }] },
      user,
    )
    const nudged = await drawn()
    expect(nudged.route).toBe("auto")
    expect(nudged.points).not.toEqual(routed.points!)
    expect(nudged.points?.length).toBeGreaterThan(0)
    expect((await readBoard(boards)).revision).toBe(2)

    /* Dragged out of the way entirely, the arrow goes straight again. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "set", id: "c", fields: { y: 400 } }] },
      user,
    )
    const clear = await drawn()
    expect(clear.points).toBeUndefined()
    expect(clear.route).toBe("auto")
    await writer.close()
  })

  test("a user-authored auto arrow takes the clear upper corridor instead of crossing another user's line", async () => {
    const { writer, boards } = await world()
    await boards.patch({ session: "sess-plan", board: "plan", create: true, ops: [
      { op: "add", shape: { id: "a", kind: "rect", x: 0, y: 0, w: 60, h: 60 } },
      { op: "add", shape: { id: "b", kind: "rect", x: 400, y: 0, w: 60, h: 60 } },
      { op: "add", shape: { id: "high", kind: "rect", x: 200, y: -45, w: 60, h: 120 } },
      { op: "add", shape: { id: "cut", kind: "line", from: { x: 230, y: 60 }, to: { x: 230, y: 300 } } },
      { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b", route: "auto" } },
    ] }, user)
    const arrow = (await shapesOf(boards)).find((shape) => shape.id === "ab")
    expect(arrow?.kind).toBe("arrow")
    if (arrow?.kind !== "arrow") throw new Error("expected an arrow")
    expect(arrow.points?.length).toBeGreaterThan(0)
    expect(arrow.points?.every((point) => point.y <= 30)).toBe(true)
    await writer.close()
  })

  test("setting points takes an automatic arrow into the author's hand until explicitly released", async () => {
    const { writer, boards, boardsOf } = await world()
    const patch = (ops: object[]) =>
      boards.patch({ session: "sess-plan", board: "plan", create: boardsOf("sess-plan")?.plan === undefined, ops }, user)
    await patch([
      { op: "add", shape: box("a", 0, 0) },
      { op: "add", shape: box("b", 500, 0) },
      { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b" } },
    ])
    const arrow = async () => (await shapesOf(boards)).find((shape: BoardShape) => shape.id === "ab")!
    const points = [{ x: 200, y: 300 }, { x: 450, y: 300 }]
    await patch([{ op: "set", id: "ab", fields: { points } }])
    expect(await arrow()).toMatchObject({ route: "hand", points })
    await patch([{ op: "set", id: "b", fields: { y: 80 } }])
    expect(await arrow()).toMatchObject({ route: "hand", points })
    await patch([{ op: "set", id: "ab", fields: { points: [] } }])
    expect(await arrow()).toMatchObject({ route: "hand", points: [] })
    await patch([{ op: "set", id: "ab", fields: { route: "auto" } }])
    expect(await arrow()).toMatchObject({ route: "auto" })
    await writer.close()
  })

  test("points, a hand, and a free point are all the author's own", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: box("a", 0, 0) },
          { op: "add", shape: box("b", 500, 0) },
          { op: "add", shape: box("c", 240, -20) },
          { op: "add", shape: { id: "own", kind: "arrow", from: "a", to: "b", points: [{ x: 250, y: 300 }] } },
          { op: "add", shape: { id: "held", kind: "arrow", from: "a", to: "b", route: "hand" } },
          { op: "add", shape: { id: "loose", kind: "arrow", from: "a", to: { x: 700, y: 300 } } },
        ],
      },
      user,
    )
    const shapes = await shapesOf(boards)
    const held = (id: string) => shapes.find((shape: BoardShape) => shape.id === id)!
    expect(held("own")).toEqual({ id: "own", kind: "arrow", from: "a", to: "b", points: [{ x: 250, y: 300 }] })
    expect(held("held")).toEqual({ id: "held", kind: "arrow", from: "a", to: "b", route: "hand" })
    expect(held("loose")).toEqual({ id: "loose", kind: "arrow", from: "a", to: { x: 700, y: 300 } })
    await writer.close()
  })

  test("the image draws the routed polyline the read answers", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        create: true,
        ops: [
          { op: "add", shape: box("a", 0, 0) },
          { op: "add", shape: box("b", 500, 0) },
          { op: "add", shape: box("c", 240, -20) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b" } },
        ],
      },
      user,
    )
    const image = await boards.read({ session: "sess-plan", board: "plan", as: "image" }, user)
    if (!("data" in image)) throw new Error("expected the image answer")
    const stored = await readBoard(boards)
    if (!("shapes" in stored)) throw new Error("expected full geometry")
    expect(image.data).toBe((await boardToImage(stored)).data)
    const straight = { ...stored, shapes: stored.shapes.map((shape) => {
      if (shape.kind !== "arrow") return shape
      const { points: _points, route: _route, ...rest } = shape
      return rest
    }) }
    expect(image.data).not.toBe((await boardToImage(straight)).data)
    await writer.close()
  })
})

let runtime: ReturnType<typeof createDaemonRuntime>
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
