import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_MAX_COMMENTS,
  type BoardComment,
} from "../../../../packages/boards/src/board-comments"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { TEND_BOARD_COMMENTS_HEADER } from "../../../../packages/tend/src/agent-guidance"
import { withoutDraftCommentsInSnapshot } from "../boards/draft-privacy"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type StationRecord, type SessionRecord, type StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { commentBatchMessage, createBoardComments, PERSON_ONLY_COMMENT_MESSAGE, type BoardComments } from "./board-comments"
import { createSessionBoards, type SessionBoards } from "./session-boards"
import { MAIL_MAX_MESSAGES } from "./session-mail"

/**
 * Board comments from the outside: what the person's drafts, sends and
 * deletes do to the document, what every other hand may see and do, and
 * where each bound refuses. The clock and the ids are handed in, so every
 * stamp is a fact the test states.
 */

let runtime: ReturnType<typeof createDaemonRuntime>
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const session = (id: string, run: SessionRecord["run"]): SessionRecord => ({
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

const planner = (): StationRecord => ({
  id: "planner",
  title: "Planner",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [conversation("sess-plan"), conversation("sess-worker"), session("sess-shell", { kind: "terminal" })],
})

const elsewhere = (): StationRecord => ({ ...planner(), id: "elsewhere", title: "Elsewhere", sessions: [conversation("sess-away")] })

const person = { kind: "user" } as const
const phone = { kind: "device", deviceId: "ipad-1", name: "Brian's iPad" } as const
const own = { kind: "agent", sessionId: "sess-plan" } as const
const worker = { kind: "agent", sessionId: "sess-worker" } as const
const plannerCode = { kind: "station", stationId: "planner" } as const

const page = { id: "page", kind: "html" as const, x: 200, y: 100, w: 640, h: 480, html: '<h1 id="title">First</h1><p>Body</p>' }
const note = { id: "note", kind: "rect" as const, x: 0, y: 0, w: 120, h: 40, text: "note" }
const pointer = { id: "pointer", kind: "arrow" as const, from: "note", to: "page" }

type World = {
  directory: string
  writer: StateWriter
  boards: SessionBoards
  comments: BoardComments
  board: (id?: string) => BoardRecord
  mail: (id: string) => readonly { from: unknown; body: string }[]
  tick: () => void
}

const at = (minute: number) => new Date(Date.UTC(2026, 8, 23, 10, minute, 0))

const openWorld = async (directory?: string): Promise<World> => {
  const fresh = directory === undefined
  const home = directory ?? (await mkdtemp(join(tmpdir(), "tend-board-comments-")))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: home })
  let minute = 0
  let minted = 0
  const boards = createSessionBoards({ writer, now: () => new Date() })
  const comments = createBoardComments({
    writer,
    clock: { now: () => at(minute).getTime() },
    mintId: () => `bc-${++minted}`,
    mintMessageId: () => `msg-${minted}`,
  })
  if (fresh) {
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: [planner(), elsewhere()],
      archived: [{ stationId: "planner", session: conversation("sess-old") }],
    }))
    await boards.patch({ session: "sess-plan", board: "review", create: true, ops: [
      { op: "add", shape: note }, { op: "add", shape: page }, { op: "add", shape: pointer },
    ] }, own)
  }
  const find = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === id)
  return {
    directory: home,
    writer,
    boards,
    comments,
    board: (id = "review") => {
      const run = find("sess-plan")?.run
      if (run?.kind !== "conversation" || run.boards?.[id] === undefined) throw new Error(`no board ${id}`)
      return run.boards[id]!
    },
    mail: (id) => find(id)?.mail?.messages ?? [],
    tick: () => { minute += 1 },
  }
}

const onTitle = { shape: "page", element: { selector: "#title", text: "First" }, at: { x: 260, y: 130 } }
const onNote = { shape: "note", at: { x: 100, y: 10 } }
const review = { session: "sess-plan", board: "review" }

/** The session's mailbox at its bound: the next message is refused. */
const fillMailbox = (world: World, id: string) =>
  world.writer.write((document: StateDocument) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((candidate) => candidate.id !== id ? candidate : {
        ...candidate,
        mail: {
          revision: MAIL_MAX_MESSAGES,
          bytes: MAIL_MAX_MESSAGES,
          messages: Array.from({ length: MAIL_MAX_MESSAGES }, (_, index) => ({
            id: `msg-full-${index}`, revision: index + 1, from: { kind: "user" as const }, body: "x", createdAt: "2026-09-23T09:00:00.000Z", meta: { delivery: "queue" as const },
          })),
        },
      }),
    })),
  }))

const refusal = async (attempt: Promise<unknown>): Promise<string> => {
  try {
    await attempt
  } catch (error) {
    return (error as Error).message
  }
  throw new Error("expected a refusal")
}

describe("the person's drafts", () => {
  test("a draft is kept with the board: pinned where it was made, at the drawing's revision, on every device, across a restart", async () => {
    const world = await openWorld()
    const revision = world.board().revision
    expect(await world.comments.draft({ ...review, target: onTitle, body: "  Shorter heading.  " }, phone)).toEqual({ comment: "bc-1" })
    const draft: BoardComment = {
      id: "bc-1",
      target: { shape: "page", element: { selector: "#title", text: "First" }, at: { x: 260, y: 130 }, box: { x: 200, y: 100, w: 640, h: 480 } },
      author: "user",
      body: "Shorter heading.",
      state: "draft",
      revision,
      createdAt: "2026-09-23T10:00:00.000Z",
    }
    expect(world.board().comments).toEqual([draft])
    /* A comment is not a stroke: the drawing's revision stands. */
    expect(world.board().revision).toBe(revision)
    /* The snapshot every device streams carries it — the iPad's draft is on the desk. */
    const snapshot = projectSnapshot(world.writer.current())
    const streamed = snapshot.stations[0]!.sessions[0]!.conversation!.boards!.review!
    expect(streamed.comments).toEqual([draft])
    await world.writer.close()
    const reopened = await openWorld(world.directory)
    expect(reopened.board().comments).toEqual([draft])
    await reopened.writer.close()
  })

  test("the person rewrites a draft's words; its target stays where it was made", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onNote, body: "Rename" }, person)
    await world.comments.draft({ ...review, comment: "bc-1", body: "Rename it to Parse." }, person)
    expect(world.board().comments?.map(({ body, target }) => ({ body, target }))).toEqual([
      { body: "Rename it to Parse.", target: { shape: "note", at: { x: 100, y: 10 }, box: { x: 0, y: 0, w: 120, h: 40 } } },
    ])
    expect(await refusal(world.comments.draft({ ...review, comment: "bc-1", target: onTitle, body: "Move" }, person))).toContain("keeps the target")
    expect(await refusal(world.comments.draft({ ...review, body: "Nowhere" }, person))).toContain("needs its target")
    await world.writer.close()
  })

  test("a draft names a shape the board holds, and an element only inside an HTML shape", async () => {
    const world = await openWorld()
    expect(await refusal(world.comments.draft({ ...review, target: { shape: "ghost", at: { x: 0, y: 0 } }, body: "?" }, person))).toBe(
      'The board "review" holds no shape "ghost".',
    )
    expect(await refusal(world.comments.draft({ ...review, target: { ...onNote, element: { selector: "#x", text: "" } }, body: "?" }, person))).toBe(
      'An element is picked inside an HTML shape; "note" is a rect.',
    )
    expect(await refusal(world.comments.draft({ ...review, target: onNote, body: "   " }, person))).toBe("A comment needs words.")
    /* The element's box at the press rides the draft, whole; a box that
       is no box is refused. */
    const measured = { ...onTitle, element: { ...onTitle.element, box: { x: 24, y: 12, w: 300, h: 40 } } }
    expect(await refusal(world.comments.draft({ ...review, target: { ...measured, element: { ...measured.element, box: { x: 0, y: 0, w: -1, h: 0 } } }, body: "?" }, person))).toContain("element's box")
    const { comment: withBox } = await world.comments.draft({ ...review, target: measured, body: "Keep the pin here." }, person)
    expect(world.board().comments?.find((comment) => comment.id === withBox)?.target.element).toEqual({ selector: "#title", text: "First", box: { x: 24, y: 12, w: 300, h: 40 } })
    await world.comments.delete({ ...review, comment: withBox }, person)
    expect(await refusal(world.comments.draft({ session: "sess-plan", board: "missing", target: onNote, body: "?" }, person))).toBe(
      'The session "sess-plan" holds no board "missing".',
    )
    /* A shape with no box — an arrow — pins at the point alone. */
    await world.comments.draft({ ...review, target: { shape: "pointer", at: { x: 150, y: 60 } }, body: "Why this way?" }, person)
    expect(world.board().comments?.[0]?.target).toEqual({ shape: "pointer", at: { x: 150, y: 60 } })
    expect(world.board().comments).toHaveLength(1)
    await world.writer.close()
  })

  test("a point pressed on the shape as the person's hand painted it — a move still in flight — keeps its place on the shape as committed", async () => {
    const world = await openWorld()
    /* The desk painted "note" at (300, 500) while its move was in flight;
       the committed note still stands at (0, 0). The press is a quarter
       along and a quarter down the painted box, and the pin keeps exactly
       that place on the note wherever it stands. */
    const painted = { shape: "note", at: { x: 330, y: 510 }, box: { x: 300, y: 500, w: 120, h: 40 } }
    await world.comments.draft({ ...review, target: painted, body: "Here." }, person)
    expect(world.board().comments?.[0]?.target).toEqual({ shape: "note", at: { x: 30, y: 10 }, box: { x: 0, y: 0, w: 120, h: 40 } })
    /* A box the point cannot be placed in is refused, and nothing is kept. */
    expect(await refusal(world.comments.draft({ ...review, target: { ...painted, box: { x: 300, y: 500, w: 0, h: 40 } }, body: "?" }, person))).toBe(
      "A comment's box is the shape as it was pressed: a positive width and height.",
    )
    /* A shape with no box keeps the point alone, whatever box was sent. */
    await world.comments.draft({ ...review, target: { shape: "pointer", at: { x: 150, y: 60 }, box: { x: 0, y: 0, w: 10, h: 10 } }, body: "Why?" }, person)
    expect(world.board().comments?.[1]?.target).toEqual({ shape: "pointer", at: { x: 150, y: 60 } })
    expect(world.board().comments).toHaveLength(2)
    await world.writer.close()
  })

  test("only the person drafts, sends and deletes — an agent and a station code are refused", async () => {
    const world = await openWorld()
    for (const hand of [own, plannerCode]) {
      expect(await refusal(world.comments.draft({ ...review, target: onNote, body: "mine" }, hand))).toBe(PERSON_ONLY_COMMENT_MESSAGE)
      expect(await refusal(world.comments.send({ ...review, to: "sess-plan" }, hand))).toBe(PERSON_ONLY_COMMENT_MESSAGE)
      expect(await refusal(world.comments.delete({ ...review, comment: "bc-1" }, hand))).toBe(PERSON_ONLY_COMMENT_MESSAGE)
    }
    expect(world.board().comments).toBeUndefined()
    await world.writer.close()
  })
})

describe("a draft is the person's alone", () => {
  test("no read an agent or a station can reach shows a draft: board.read, comments.list, a credentialed snapshot, an id", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "sent one" }, person)
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    await world.comments.draft({ ...review, target: onNote, body: "UNSENT WORDS" }, person)
    expect(world.board().comments?.map((comment) => comment.state)).toEqual(["sent", "draft"])

    /* The drawing read carries no comment at all, for any hand. */
    for (const hand of [own, plannerCode, person]) {
      const read = await world.boards.read({ session: "sess-plan", board: "review" }, hand)
      expect(JSON.stringify(read)).not.toContain("UNSENT WORDS")
      expect("boards" in read && "shapes" in read.boards.review! ? read.boards.review : undefined).not.toHaveProperty("comments")
    }
    /* The comment read answers sent comments only — whoever asks. */
    for (const hand of [own, plannerCode, person]) {
      const listed = await world.comments.list({ session: "sess-plan", state: "all" }, hand)
      expect(listed.boards.review?.comments.map((comment) => comment.id)).toEqual(["bc-1"])
      expect(JSON.stringify(listed)).not.toContain("UNSENT WORDS")
    }
    /* A credentialed stream reads the snapshot without it. */
    const snapshot = projectSnapshot(world.writer.current())
    expect(JSON.stringify(snapshot)).toContain("UNSENT WORDS")
    expect(JSON.stringify(withoutDraftCommentsInSnapshot(snapshot))).not.toContain("UNSENT WORDS")
    /* A draft's id answers an agent exactly as an id nobody wrote. */
    const drafted = await refusal(world.comments.reply({ ...review, comment: "bc-2", body: "?" }, own))
    const nobody = await refusal(world.comments.reply({ ...review, comment: "bc-99", body: "?" }, own))
    expect(drafted).toBe('The board "review" holds no comment "bc-2".')
    expect(nobody.replace("bc-99", "bc-2")).toBe(drafted)
    expect(await refusal(world.comments.resolve({ ...review, comment: "bc-2" }, own))).toBe(drafted)
    await world.writer.close()
  })
})

describe("sending a batch", () => {
  test("the drafts turn sent and ONE message lands in the recipient's mailbox, in the same commit", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "Shorter heading." }, person)
    await world.boards.patch({ ...review, ops: [{ op: "set", id: "note", fields: { text: "note two" } }] }, own)
    await world.comments.draft({ ...review, target: onNote, body: "Rename it\nto Parse." }, person)
    world.tick()
    const before = world.writer.current().revision
    expect(await world.comments.send({ ...review, to: "sess-plan" }, person)).toEqual({ sent: ["bc-1", "bc-2"] })
    expect(world.writer.current().revision).toBe(before + 1)
    expect(world.board().comments?.map(({ id, state, sentAt, to }) => ({ id, state, sentAt, to }))).toEqual([
      { id: "bc-1", state: "sent", sentAt: "2026-09-23T10:01:00.000Z", to: "sess-plan" },
      { id: "bc-2", state: "sent", sentAt: "2026-09-23T10:01:00.000Z", to: "sess-plan" },
    ])
    const mail = world.mail("sess-plan")
    expect(mail).toHaveLength(1)
    expect(mail[0]!.from).toEqual({ kind: "user" })
    const revision = world.board().revision
    expect(mail[0]!.body).toBe(
      [
        `${TEND_BOARD_COMMENTS_HEADER} 2 comments on board "review" of session sess-plan; the drawing is at revision ${revision}.`,
        'Reply or resolve each by its id: board.comments.reply / board.comments.resolve with {"session":"sess-plan","board":"review","comment":"<id>"}.',
        `1. bc-1 · shape "page" (html) · made at revision ${revision - 1}\n   element: #title\n   text: "First"\n   Shorter heading.`,
        `2. bc-2 · shape "note" (rect) · made at revision ${revision}\n   Rename it\n   to Parse.`,
      ].join("\n\n"),
    )
    await world.writer.close()
  })

  test("naming drafts sends those alone; the rest stay drafts", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "one" }, person)
    await world.comments.draft({ ...review, target: onNote, body: "two" }, person)
    expect(await world.comments.send({ ...review, to: "sess-plan", comments: ["bc-2"] }, phone)).toEqual({ sent: ["bc-2"] })
    expect(world.board().comments?.map((comment) => comment.state)).toEqual(["draft", "sent"])
    expect(await refusal(world.comments.send({ ...review, to: "sess-plan", comments: ["bc-2"] }, person))).toBe('The comment "bc-2" was already sent.')
    await world.writer.close()
  })

  test("a batch that cannot be delivered is refused whole: every draft stays a draft and no mail is written", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "one" }, person)
    const standing = () => ({ comments: world.board().comments, plan: world.mail("sess-plan").length, worker: world.mail("sess-worker").length })
    const held = standing()
    const refused = [
      [{ ...review, to: "sess-ghost" }, 'The session "sess-ghost" does not exist here; your drafts are kept.'],
      [{ ...review, to: "sess-old" }, 'The session "sess-old" is archived; comments are sent to a session on the board. Your drafts are kept.'],
      [{ ...review, to: "sess-worker" }, '"sess-worker" is none of those. Your drafts are kept.'],
      [{ ...review, to: "sess-plan", comments: ["bc-7"] }, 'The board "review" holds no comment "bc-7".'],
    ] as const
    for (const [input, message] of refused) {
      expect(await refusal(world.comments.send(input, person))).toContain(message)
      expect(standing()).toEqual(held)
    }
    /* Over the one-message bound: the words stay the person's to trim. */
    for (let index = 0; index < 4; index += 1) {
      await world.comments.draft({ ...review, target: onNote, body: "x".repeat(BOARD_COMMENT_MAX_CHARS) }, person)
    }
    expect(await refusal(world.comments.send({ ...review, to: "sess-plan" }, person))).toMatch(/one message is at most 16384 bytes\. Send fewer at once — your drafts are kept\./)
    expect(world.board().comments?.every((comment) => comment.state === "draft")).toBe(true)
    expect(world.mail("sess-plan")).toHaveLength(0)
    await world.writer.close()
  })

  test("a full mailbox refuses the batch and keeps the drafts", async () => {
    const world = await openWorld()
    await fillMailbox(world, "sess-plan")
    await world.comments.draft({ ...review, target: onTitle, body: "one" }, person)
    expect(await refusal(world.comments.send({ ...review, to: "sess-plan" }, person))).toContain("is full")
    expect(world.board().comments?.[0]?.state).toBe("draft")
    await world.writer.close()
  })

  test("with no draft on the board there is nothing to send", async () => {
    const world = await openWorld()
    expect(await refusal(world.comments.send({ ...review, to: "sess-plan" }, person))).toBe('The board "review" holds no draft to send.')
    await world.writer.close()
  })
})

describe("the thread", () => {
  const sentWorld = async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "Shorter heading." }, person)
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    return world
  }

  test("replies thread under a sent comment, each stamped with its own hand and time", async () => {
    const world = await sentWorld()
    world.tick()
    await world.comments.reply({ ...review, comment: "bc-1", body: "Done at revision 3." }, own)
    await world.comments.reply({ ...review, comment: "bc-1", body: "Better." }, phone)
    await world.comments.reply({ ...review, comment: "bc-1", body: "Logged." }, plannerCode)
    expect(world.board().comments?.[0]?.replies).toEqual([
      { author: { session: "sess-plan" }, body: "Done at revision 3.", at: "2026-09-23T10:01:00.000Z" },
      { author: "user", body: "Better.", at: "2026-09-23T10:01:00.000Z" },
      { author: { station: "planner" }, body: "Logged.", at: "2026-09-23T10:01:00.000Z" },
    ])
    /* The stream carries the thread as it lands. */
    const streamed = projectSnapshot(world.writer.current()).stations[0]!.sessions[0]!.conversation!.boards!.review!
    expect(streamed.comments?.[0]?.replies).toHaveLength(3)
    await world.writer.close()
  })

  test("the person's reply in a thread reaches the session the comment was sent to as ONE message, in the same commit; an agent's reply mails nobody", async () => {
    const world = await sentWorld()
    expect(world.mail("sess-plan")).toHaveLength(1)
    await world.comments.reply({ ...review, comment: "bc-1", body: "Which heading — the page's or the section's?" }, own)
    expect(world.mail("sess-plan")).toHaveLength(1)
    world.tick()
    const before = world.writer.current().revision
    await world.comments.reply({ ...review, comment: "bc-1", body: "The page's.\nThe h1." }, phone)
    expect(world.writer.current().revision).toBe(before + 1)
    expect(world.board().comments?.[0]?.replies?.map((reply) => reply.author)).toEqual([{ session: "sess-plan" }, "user"])
    const mail = world.mail("sess-plan")
    expect(mail).toHaveLength(2)
    expect(mail[1]!.from).toEqual({ kind: "user" })
    expect(mail[1]!.body).toBe(
      [
        `${TEND_BOARD_COMMENTS_HEADER} The person replied under comment bc-1 on board "review" of session sess-plan; the drawing is at revision ${world.board().revision}.`,
        'Reply or resolve it by its id: board.comments.reply / board.comments.resolve with {"session":"sess-plan","board":"review","comment":"bc-1"}.',
        'bc-1 · shape "page" (html) · element: #title · their comment: "Shorter heading."\n   The page\'s.\n   The h1.',
      ].join("\n\n"),
    )
    await world.writer.close()
  })

  test("the person's reply is refused whole when the recipient's mailbox is full, and kept on the board without mail once the recipient is gone", async () => {
    const world = await sentWorld()
    await fillMailbox(world, "sess-plan")
    expect(await refusal(world.comments.reply({ ...review, comment: "bc-1", body: "Any news?" }, person))).toContain("is full")
    expect(world.board().comments?.[0]).not.toHaveProperty("replies")
    /* A station board's comment sent to a session since archived: the
       thread is the person's still, and there is nobody to tell. */
    const notes = { station: "planner", board: "notes" }
    await world.boards.patch({ ...notes, create: true, ops: [{ op: "add", shape: note }] }, person)
    await world.comments.draft({ ...notes, target: onNote, body: "Who owns this?" }, person)
    await world.comments.send({ ...notes, to: "sess-worker" }, person)
    await world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.filter((held) => held.id !== "sess-worker") })),
      archived: [...document.archived, { stationId: "planner", session: conversation("sess-worker") }],
    }))
    await world.comments.reply({ ...notes, comment: "bc-2", body: "Never mind." }, person)
    const held = world.writer.current().stations.find((station) => station.id === "planner")!.boards!.notes!
    expect(held.comments?.[0]?.replies?.map((reply) => reply.body)).toEqual(["Never mind."])
    await world.writer.close()
  })

  test("a draft has no thread; a hand that may not draw on the board may not reply; a thread is bounded", async () => {
    const world = await sentWorld()
    await world.comments.draft({ ...review, target: onNote, body: "later" }, person)
    expect(await refusal(world.comments.reply({ ...review, comment: "bc-2", body: "?" }, person))).toBe(
      'The comment "bc-2" is still a draft; send it before replying under it.',
    )
    expect(await refusal(world.comments.reply({ ...review, comment: "bc-1", body: "me too" }, worker))).toContain(
      '"sess-worker" is neither for "review"',
    )
    expect(await refusal(world.comments.reply({ ...review, comment: "bc-1", body: " " }, own))).toBe("A reply needs words.")
    for (let index = 0; index < BOARD_COMMENT_MAX_REPLIES; index += 1) {
      await world.comments.reply({ ...review, comment: "bc-1", body: `reply ${index}` }, own)
    }
    expect(await refusal(world.comments.reply({ ...review, comment: "bc-1", body: "one more" }, own))).toBe(
      `The comment "bc-1" already holds ${BOARD_COMMENT_MAX_REPLIES} replies; resolve it and start a new comment to go on.`,
    )
    await world.writer.close()
  })

  test("either hand resolves; resolving twice changes nothing; the person opens it again", async () => {
    const world = await sentWorld()
    world.tick()
    await world.comments.resolve({ ...review, comment: "bc-1" }, own)
    const resolved = world.board().comments?.[0]
    expect(resolved).toMatchObject({ state: "resolved", resolvedAt: "2026-09-23T10:01:00.000Z", resolvedBy: { session: "sess-plan" } })
    const revision = world.writer.current().revision
    world.tick()
    await world.comments.resolve({ ...review, comment: "bc-1" }, person)
    expect(world.writer.current().revision).toBe(revision)
    expect(world.board().comments?.[0]).toEqual(resolved!)
    expect((await world.comments.list({ ...review }, own)).boards.review?.comments).toEqual([])
    expect((await world.comments.list({ ...review, state: "resolved" }, own)).boards.review?.comments.map((comment) => comment.id)).toEqual(["bc-1"])
    await world.comments.resolve({ ...review, comment: "bc-1", resolved: false }, phone)
    const reopened = world.board().comments?.[0]
    expect(reopened?.state).toBe("sent")
    expect(reopened).not.toHaveProperty("resolvedAt")
    expect(reopened).not.toHaveProperty("resolvedBy")
    expect((await world.comments.list({}, own)).boards.review?.comments.map((comment) => comment.id)).toEqual(["bc-1"])
    await world.writer.close()
  })

  test("the person deletes a comment of any state; the last one gone spells none", async () => {
    const world = await sentWorld()
    await world.comments.draft({ ...review, target: onNote, body: "later" }, person)
    await world.comments.delete({ ...review, comment: "bc-2" }, person)
    expect(world.board().comments?.map((comment) => comment.id)).toEqual(["bc-1"])
    await world.comments.delete({ ...review, comment: "bc-1" }, phone)
    expect(world.board()).not.toHaveProperty("comments")
    expect(await refusal(world.comments.delete({ ...review, comment: "bc-1" }, person))).toBe('The board "review" holds no comment "bc-1".')
    await world.writer.close()
  })
})

describe("who reads the comments", () => {
  test("the owner, a session linked on the board, and the person list them; another session is refused or simply sees nothing", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onTitle, body: "one" }, person)
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    expect(await refusal(world.comments.list({ ...review }, worker))).toContain('"sess-worker" is neither for "review"')
    expect(await world.comments.list({ session: "sess-plan" }, worker)).toEqual({ owner: { session: "sess-plan" }, boards: {} })
    await world.boards.patch({ ...review, ops: [{ op: "link", id: "note", session: "sess-worker" }] }, person)
    expect((await world.comments.list({ ...review }, worker)).boards.review?.comments.map((comment) => comment.id)).toEqual(["bc-1"])
    expect((await world.comments.list({}, own)).owner).toEqual({ session: "sess-plan" })
    expect(await refusal(world.comments.list({ board: "review" }, person))).toBe("board.comments.list needs the session whose board it is.")
    await world.writer.close()
  })

  test("a station's board: the person comments, a session hosted there receives and resolves; one hosted elsewhere is not a recipient", async () => {
    const world = await openWorld()
    const notes = { station: "planner", board: "notes" }
    await world.boards.patch({ ...notes, create: true, ops: [{ op: "add", shape: note }] }, person)
    await world.comments.draft({ ...notes, target: onNote, body: "Who owns this?" }, person)
    expect(await refusal(world.comments.send({ ...notes, to: "sess-away" }, person))).toContain('"sess-away" is none of those')
    expect(await world.comments.send({ ...notes, to: "sess-worker" }, person)).toEqual({ sent: ["bc-1"] })
    expect(world.mail("sess-worker")[0]?.body).toContain('{"station":"planner","board":"notes","comment":"<id>"}')
    await world.comments.resolve({ ...notes, comment: "bc-1" }, worker)
    const held = world.writer.current().stations.find((station) => station.id === "planner")!.boards!.notes!
    expect(held.comments?.[0]).toMatchObject({ state: "resolved", resolvedBy: { session: "sess-worker" } })
    await world.writer.close()
  })
})

describe("closing a board the person is commenting on", () => {
  test("no hand but the person's closes a board over the person's unsent drafts; the person may", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onNote, body: "UNSENT WORDS" }, person)
    const refused = 'The person is writing comments on the board "review" and has not sent them; only the person closes it until they are sent or deleted.'
    for (const hand of [own, plannerCode]) {
      expect(await refusal(world.boards.patch({ ...review, ops: [{ op: "drop" }] }, hand))).toBe(refused)
      expect(world.board().comments?.map((comment) => comment.body)).toEqual(["UNSENT WORDS"])
    }
    /* Sent, the comment goes where the board goes: into its history. */
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, own)
    await world.boards.patch({ ...review, ops: [{ op: "restore" }] }, own)
    expect(world.board().comments?.map((comment) => comment.state)).toEqual(["sent"])
    /* The person's own close is the person's choice. */
    await world.comments.draft({ ...review, target: onNote, body: "later" }, person)
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, phone)
    expect(() => world.board()).toThrow("no board review")
    await world.writer.close()
  })

  test("a station board keeps no history: a hosted session closes it only once every comment on it is resolved", async () => {
    const world = await openWorld()
    const notes = { station: "planner", board: "notes" }
    const standing = () => world.writer.current().stations.find((station) => station.id === "planner")!.boards?.notes
    await world.boards.patch({ ...notes, create: true, ops: [{ op: "add", shape: note }] }, person)
    await world.comments.draft({ ...notes, target: onNote, body: "Who owns this?" }, person)
    for (const hand of [worker, plannerCode]) {
      expect(await refusal(world.boards.patch({ ...notes, ops: [{ op: "drop" }] }, hand))).toContain("has not sent them")
    }
    await world.comments.send({ ...notes, to: "sess-worker" }, person)
    expect(await refusal(world.boards.patch({ ...notes, ops: [{ op: "drop" }] }, worker))).toBe(
      'The board "notes" holds 1 open comment of the person\'s, and a station board keeps no history; resolve it before closing the board.',
    )
    expect(standing()?.comments).toHaveLength(1)
    await world.comments.resolve({ ...notes, comment: "bc-1" }, worker)
    await world.boards.patch({ ...notes, ops: [{ op: "drop" }] }, worker)
    expect(standing()).toBeUndefined()
    await world.writer.close()
  })
})

describe("the bounds", () => {
  test("a board holds at most so many comments; the next is refused and nothing moves", async () => {
    const world = await openWorld()
    await world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) => {
          if (candidate.id !== "sess-plan" || candidate.run?.kind !== "conversation") return candidate
          const board = candidate.run.boards!.review!
          const comments = Array.from({ length: BOARD_MAX_COMMENTS }, (_, index): BoardComment => ({
            id: `bc-full-${index}`, target: { shape: "note", at: { x: 1, y: 1 } }, author: "user", body: "n",
            state: "draft", revision: board.revision, createdAt: "2026-09-23T09:00:00.000Z",
          }))
          return { ...candidate, run: { ...candidate.run, boards: { review: { ...board, comments } } } } as SessionRecord
        }),
      })),
    }))
    expect(await refusal(world.comments.draft({ ...review, target: onNote, body: "one more" }, person))).toBe(
      `The board "review" already holds ${BOARD_MAX_COMMENTS} comments; delete resolved ones before adding another.`,
    )
    expect(world.board().comments).toHaveLength(BOARD_MAX_COMMENTS)
    await world.writer.close()
  })

  test("a board's comments have their own byte budget, apart from the drawing's", async () => {
    const world = await openWorld()
    let refused: string | undefined
    for (let index = 0; index < 80 && refused === undefined; index += 1) {
      try {
        await world.comments.draft({ ...review, target: onNote, body: "y".repeat(BOARD_COMMENT_MAX_CHARS) }, person)
      } catch (error) {
        refused = (error as Error).message
      }
    }
    expect(refused).toMatch(/^The comments on the board "review" would be \d+ bytes; a board's comments are at most 262144 bytes — delete resolved comments to make room\.$/)
    /* The drawing is still drawn: comments never count against it. */
    await world.boards.patch({ ...review, ops: [{ op: "add", shape: { ...note, id: "more", x: 400 } }] }, own)
    expect(world.board().shapes.map((shape) => shape.id)).toContain("more")
    await world.writer.close()
  })

  test("comments go where the board goes: through every stroke, cleared shapes, history and restore", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onNote, body: "keep me" }, person)
    await world.boards.patch({ ...review, ops: [{ op: "set", id: "note", fields: { x: 40 } }] }, own)
    await world.boards.patch({ ...review, ops: [{ op: "clear" }] }, person)
    /* A comment on a shape that is gone still stands at its point. */
    expect(world.board().shapes).toEqual([])
    expect(world.board().comments?.map((comment) => comment.body)).toEqual(["keep me"])
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, person)
    await world.boards.patch({ ...review, ops: [{ op: "restore" }] }, person)
    expect(world.board().comments?.map((comment) => comment.body)).toEqual(["keep me"])
    await world.writer.close()
  })

  test("what the schema admits in code points the writer still bounds in the decoder's own measure", async () => {
    const world = await openWorld()
    /* 300 emoji are 300 code points and 600 UTF-16 units: the tool schema
       admits them, the board decoder would not — so the write refuses rather
       than leaving a document the next boot cannot read. */
    const quote = "😀".repeat(300)
    const element = { selector: "#title", text: quote }
    expect(await refusal(world.comments.draft({ ...review, target: { ...onTitle, element }, body: "wide" }, person))).toContain("text must be at most 300 characters")
    expect(world.board().comments).toBeUndefined()
    await world.writer.close()
  })
})

test("the batch message names a removed shape as removed and a named board by its name", () => {
  const board: BoardRecord = { name: "Landing page", revision: 9, shapes: [] }
  const comment: BoardComment = {
    id: "bc-1", target: { shape: "gone", at: { x: 0, y: 0 } }, author: "user", body: "Where did it go?",
    state: "draft", revision: 4, createdAt: "2026-09-23T10:00:00.000Z",
  }
  expect(commentBatchMessage({ owner: { session: "sess-plan" }, boardId: "review", board, comments: [comment] })).toBe(
    [
      `${TEND_BOARD_COMMENTS_HEADER} 1 comment on board "review" ("Landing page") of session sess-plan; the drawing is at revision 9.`,
      'Reply or resolve each by its id: board.comments.reply / board.comments.resolve with {"session":"sess-plan","board":"review","comment":"<id>"}.',
      '1. bc-1 · shape "gone" (removed) · made at revision 4\n   Where did it go?',
    ].join("\n\n"),
  )
})
