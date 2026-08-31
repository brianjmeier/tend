import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  BOARD_MAX_BYTES,
  BOARD_MAX_SHAPES,
  BOARDS_MAX_PER_SESSION,
  type BoardsRecord,
} from "./board-geometry"
import {
  createSessionBoards,
  linkShapeInDocument,
  unlinkSessionInDocument,
  validateSpawnLink,
  type SessionBoards,
} from "./session-boards"
import {
  projectSnapshot,
  type ContextRecord,
  type SessionRecord,
  type StateDocument,
} from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"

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
  card: { context: null, agent: null },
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
}> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-boards-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  const context: ContextRecord = {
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
    contexts: [context],
    archived: [{ contextId: "planner", session: conversation("sess-old") }],
  }))
  const boardsOf = (id: string) => {
    for (const held of writer.current().contexts) {
      const found = held.sessions.find((candidate) => candidate.id === id)
      if (found?.run?.kind === "conversation") return found.run.boards
    }
    return undefined
  }
  return { writer, boards: createSessionBoards({ writer }), boardsOf }
}

const rect = (id: string, x = 0) => ({ id, kind: "rect" as const, x, y: 0, w: 100, h: 40, text: id })
const user = { kind: "user" } as const
const own = { kind: "agent", sessionId: "sess-plan" } as const
const worker = { kind: "agent", sessionId: "sess-worker" } as const

describe("board.patch", () => {
  test("an unknown board id creates it; ops apply in order; the revision counts patches", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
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
          { id: "ab", kind: "arrow", from: "a", to: "b" },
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
    const projected = projectSnapshot(writer.current()).contexts[0]!.sessions[0]!
    expect(projected.conversation?.boards).toEqual(boardsOf("sess-plan"))
    expect(projected.conversation?.boards).not.toBe(boardsOf("sess-plan"))
    await writer.close()
  })

  test("a patch is whole: one bad op refuses all of it, by name", async () => {
    const { writer, boards, boardsOf } = await world()
    const attempt = (ops: unknown[]) =>
      boards.patch({ session: "sess-plan", board: "plan", ops }, user)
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
      { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("a") }] },
      user,
    )
    const attempt = (fields: unknown) =>
      boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "set", id: "a", fields }] }, user)
    await expect(attempt({ kind: "ellipse" })).rejects.toThrow(/cannot change "kind"/)
    await expect(attempt({ id: "b" })).rejects.toThrow(/cannot change "id"/)
    await expect(attempt({ link: { session: "sess-worker" } })).rejects.toThrow(/use link\/unlink/)
    await expect(attempt({ fill: "red" })).rejects.toThrow(/unknown key "fill"/)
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
      { board: "plan", ops: [{ op: "add", shape: rect("w") }] },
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

  test("a session credential implies its own conversation; the user and context code name one", async () => {
    const { writer, boards, boardsOf } = await world()
    await expect(boards.patch({ board: "plan", ops: [{ op: "clear" }] }, user)).rejects.toThrow(
      /needs the session whose board/,
    )
    await boards.patch({ board: "plan", ops: [{ op: "add", shape: rect("a") }] }, own)
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "rename", name: "by context" }] },
      { kind: "context", contextId: "planner" },
    )
    expect(boardsOf("sess-plan")?.plan?.name).toBe("by context")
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
      await boards.patch({ session: "sess-plan", board, ops: [{ op: "add", shape: rect("a") }] }, user)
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
    const archived = writer.current().contexts[0]!.sessions[0]!.run
    if (archived?.kind !== "conversation") throw new Error("unreachable")
    expect(
      (archived as typeof archived & { archivedBoards?: BoardsRecord }).archivedBoards,
    ).toEqual({
      one: { revision: 1, name: "Closed plan", shapes: [rect("a")] },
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
    const restored = writer.current().contexts[0]!.sessions[0]!.run
    if (restored?.kind !== "conversation") throw new Error("unreachable")
    expect(
      (restored as typeof restored & { archivedBoards?: BoardsRecord })
        .archivedBoards,
    ).toBeUndefined()
    expect(await boards.archived({ session: "sess-plan" }, user)).toEqual({
      boards: [],
    })

    await boards.patch({ session: "sess-plan", board: "two", ops: [{ op: "drop" }] }, user)
    expect(Object.keys(boardsOf("sess-plan") as object)).toEqual(["one"])
    const record = writer.current().contexts[0]!.sessions[0]!.run
    if (record?.kind !== "conversation") throw new Error("unreachable")
    expect(
      (record as typeof record & { archivedBoards?: BoardsRecord }).archivedBoards,
    ).toEqual({
      two: { revision: 1, shapes: [rect("a")] },
    })
    await writer.close()
  })

  test("the bounds refuse whole rather than trimming", async () => {
    const { writer, boards } = await world()
    for (let index = 0; index < BOARDS_MAX_PER_SESSION; index += 1) {
      await boards.patch({ session: "sess-plan", board: `b${index}`, ops: [{ op: "clear" }] }, user)
    }
    await expect(
      boards.patch({ session: "sess-plan", board: "one-more", ops: [{ op: "clear" }] }, user),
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
    expect(boardsOf("sess-plan")?.plan?.shapes[1]).toEqual({ ...rect("w", 210), link: { session: "sess-worker" } })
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

  test("rename alone creates a board, and clear alone creates an unnamed one", async () => {
    const { writer, boards, boardsOf } = await world()
    await boards.patch({ session: "sess-plan", board: "named", ops: [{ op: "rename", name: "the plan" }] }, user)
    await boards.patch({ session: "sess-plan", board: "b-abc123", ops: [{ op: "clear" }] }, user)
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
        ops: [
          { op: "add", shape: rect("free") },
          { op: "add", shape: { ...rect("taken", 200), link: { session: "sess-worker" } } },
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
    /* A session not linked on the board has no reach; the linked one does. */
    expect(() => validateSpawnLink(document, link, { kind: "agent", sessionId: "sess-nobody" })).toThrow(/neither/)
    expect(validateSpawnLink(document, link, worker)).toBe("sess-plan")

    const linked = linkShapeInDocument(document, link, user, "sess-new")
    const board = linked.contexts[0]!.sessions[0]!.run
    if (board?.kind !== "conversation") throw new Error("unreachable")
    expect(board.boards?.plan?.revision).toBe(2)
    expect(board.boards?.plan?.shapes[0]?.link).toEqual({ session: "sess-new" })
    /* The link is judged again against the document it lands in. */
    expect(() => linkShapeInDocument(linked, link, user, "sess-other")).toThrow(/already stands for "sess-new"/)
    /* A session that never stood takes its link back, including from a board
       closed before the session left; untouched boards stay untouched. */
    const standing = linked.contexts[0]!.sessions[0]!.run
    if (standing?.kind !== "conversation") throw new Error("unreachable")
    const withArchived: StateDocument = {
      ...linked,
      contexts: linked.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((candidate) =>
          candidate.id === "sess-plan"
            ? {
                ...candidate,
                run: {
                  ...standing,
                  archivedBoards: {
                    closed: { ...standing.boards!.plan!, revision: 10 },
                  },
                },
              }
            : candidate,
        ),
      })),
    }
    const unlinked = unlinkSessionInDocument(withArchived, "sess-new")
      .contexts[0]!.sessions[0]!.run
    if (unlinked?.kind !== "conversation") throw new Error("unreachable")
    expect(unlinked.boards?.plan?.revision).toBe(3)
    expect("link" in (unlinked.boards?.plan?.shapes[0] ?? {})).toBe(false)
    expect(unlinked.boards?.plan?.shapes[1]?.link).toEqual({ session: "sess-worker" })
    expect(unlinked.archivedBoards?.closed?.revision).toBe(11)
    expect(
      "link" in (unlinked.archivedBoards?.closed?.shapes[0] ?? {}),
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
        { kind: "context", contextId: "planner" },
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
      { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("a") }, { op: "add", shape: rect("b", 200) }] },
      user,
    )
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["a"] }] }, user)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["a"], selectedBy: "user" })
    await boards.patch({ board: "plan", ops: [{ op: "select", ids: ["b"] }] }, own)
    expect(boardsOf("sess-plan")?.plan).toMatchObject({ selection: ["b"], selectedBy: { session: "sess-plan" } })
    /* Context code holds the socket, not a conversation: it selects as the user. */
    await boards.patch(
      { session: "sess-plan", board: "plan", ops: [{ op: "select", ids: ["a", "b"] }] },
      { kind: "context", contextId: "planner" },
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
      { session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("a") }, { op: "add", shape: rect("b", 200) }] },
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
})

describe("board.read", () => {
  test("reads the boards whole, one by name, or just the revision when nothing moved since", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        ops: [{ op: "add", shape: rect("a") }, { op: "select", ids: ["a"] }, { op: "rename", name: "the plan" }],
      },
      user,
    )
    await boards.patch({ session: "sess-plan", board: "notes", ops: [{ op: "clear" }] }, user)
    const plan = {
      name: "the plan",
      revision: 1,
      shapes: [rect("a")],
      selection: ["a"],
      selectedBy: "user" as const,
    }
    expect(await boards.read({ session: "sess-plan" }, user)).toEqual({
      boards: { plan, notes: { revision: 1, shapes: [] } },
    })
    /* The agent's own conversation is implied. */
    expect(await boards.read({}, own)).toEqual({ boards: { plan, notes: { revision: 1, shapes: [] } } })
    expect(await boards.read({ board: "plan" }, own)).toEqual({ boards: { plan } })
    /* `since` is whole-or-nothing per board: at or below, the revision alone. */
    expect(await boards.read({ since: 1 }, own)).toEqual({
      boards: { plan: { revision: 1, unchanged: true }, notes: { revision: 1, unchanged: true } },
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
    })
    /* The answer is a copy, never the document's own value. */
    const answer = await boards.read({ board: "plan" }, own)
    const held = writer.current().contexts[0]!.sessions[0]!.run
    expect("boards" in answer ? answer.boards.plan : undefined).not.toBe(
      held?.kind === "conversation" ? held.boards?.plan : undefined,
    )
    await writer.close()
  })

  test("a linked session reads the board it is linked on and nothing else; the user and context code read all", async () => {
    const { writer, boards } = await world()
    await boards.patch({ session: "sess-plan", board: "plan", ops: [{ op: "add", shape: rect("a") }] }, user)
    await boards.patch({ session: "sess-plan", board: "private", ops: [{ op: "add", shape: rect("z") }] }, user)
    const idsOf = (answer: Awaited<ReturnType<SessionBoards["read"]>>) =>
      "boards" in answer ? Object.keys(answer.boards) : []
    /* Not linked anywhere: the page is empty, a named board refuses. */
    expect(idsOf(await boards.read({ session: "sess-plan" }, worker))).toEqual([])
    await expect(boards.read({ session: "sess-plan", board: "plan" }, worker)).rejects.toThrow(/neither for "plan"/)
    await boards.patch({ board: "plan", ops: [{ op: "link", id: "a", session: "sess-worker" }] }, own)
    expect(idsOf(await boards.read({ session: "sess-plan" }, worker))).toEqual(["plan"])
    expect(idsOf(await boards.read({ session: "sess-plan", board: "plan" }, worker))).toEqual(["plan"])
    expect(idsOf(await boards.read({ session: "sess-plan" }, { kind: "context", contextId: "planner" }))).toEqual([
      "plan",
      "private",
    ])
    /* The user and context code name the session; a terminal or unknown one refuses. */
    await expect(boards.read({}, user)).rejects.toThrow(/needs the session/)
    await expect(boards.read({ session: "sess-shell" }, user)).rejects.toThrow(/is a terminal/)
    await expect(boards.read({ session: "sess-plan", board: "nope" }, user)).rejects.toThrow(/holds no board "nope"/)
    await writer.close()
  })

  test("as image answers one named board as an SVG drawing", async () => {
    const { writer, boards } = await world()
    await boards.patch(
      {
        session: "sess-plan",
        board: "plan",
        ops: [
          { op: "add", shape: rect("a") },
          { op: "add", shape: rect("b", 200) },
          { op: "add", shape: { id: "ab", kind: "arrow", from: "a", to: "b", text: "then" } },
        ],
      },
      user,
    )
    const image = await boards.read({ board: "plan", as: "image" }, own)
    expect("svg" in image).toBe(true)
    if ("svg" in image) {
      expect(image.board).toBe("plan")
      expect(image.revision).toBe(1)
      expect(image.svg.startsWith("<svg ")).toBe(true)
      expect(image.svg).toContain(">then</text>")
      expect(image.width).toBeGreaterThan(300)
      expect(image.height).toBeGreaterThan(40)
    }
    await expect(boards.read({ as: "image" }, own)).rejects.toThrow(/needs the board/)
    await writer.close()
  })
})
