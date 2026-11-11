import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { join } from "node:path"

import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENTS_MAX_BYTES,
  boardCommentBytes,
  type BoardComment,
} from "../../../../packages/boards/src/board-comments"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { TEND_BOARD_COMMENTS_HEADER } from "../../../../packages/tend/src/agent-guidance"
import { withoutDraftCommentsInSnapshot } from "../boards/draft-privacy"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type StationRecord, type SessionRecord, type StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createBoardComments, PERSON_ONLY_COMMENT_MESSAGE, type BoardComments } from "./board-comments"
import { commentBatchMessage } from "../../../../packages/protocol/src/board-comment-letters"
import { createSessionBoards, type SessionBoards } from "./session-boards"
import { MAIL_MAX_MESSAGES } from "./session-mail"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()


let runtime: ReturnType<typeof createDaemonRuntime>
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const session = (id: string, run: SessionRecord["run"]): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  ...(run === undefined ? {} : { run }),
})

const conversation = (id: string): SessionRecord =>
  session(id, {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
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
  daemonComments: BoardComments
  warned: string[]
  board: (id?: string) => BoardRecord
  mail: (id: string) => readonly { from: unknown; body: string }[]
  tick: () => void
}

const at = (minute: number) => new Date(Date.UTC(2026, 8, 23, 10, minute, 0))

const clientChosenId = (input: unknown, mintId: () => string): unknown => {
  const draft = input as Record<string, unknown>
  const isNew = Object.hasOwn(draft, "target") && !Object.hasOwn(draft, "id") && !Object.hasOwn(draft, "comment")
  return isNew ? { ...draft, id: mintId() } : input
}

const openWorld = async (directory?: string): Promise<World> => {
  const fresh = directory === undefined
  const home = directory ?? (await temporary.create("tend-board-comments-"))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: home })
  let minute = 0
  let minted = 0
  const mintId = () => `bc-${++minted}`
  const boards = createSessionBoards({ writer, now: () => at(minute), mintId, capturePages: async () => new Map() })
  const warned: string[] = []
  const daemonComments = createBoardComments({
    writer,
    instant: () => at(minute).toISOString(),
    mintMessageId: () => `msg-${minted}`,
    warn: (message) => { warned.push(message) },
  })
  const comments: typeof daemonComments = {
    ...daemonComments,
    draft: (input, caller, options) => daemonComments.draft(clientChosenId(input, mintId), caller, options),
  }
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
    daemonComments,
    warned,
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
          spoken: MAIL_MAX_MESSAGES,
          messages: Array.from({ length: MAIL_MAX_MESSAGES }, (_, index) => ({
            id: `msg-full-${index}`, revision: index + 1, from: { kind: "user" as const }, body: "x", createdAt: "2026-09-23T09:00:00.000Z", when: "now", meta: { delivery: "queue" as const },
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
  test("a new draft takes the id its client chose, and a retry of that comment answers the same id and keeps one comment", async () => {
    const world = await openWorld()
    expect(await world.comments.draft({ ...review, id: "bc-client-1", target: onTitle, body: "Shorter heading." }, person)).toEqual({ comment: "bc-client-1" })
    expect(await world.comments.draft({ ...review, id: "bc-client-1", target: onTitle, body: "Shorter heading." }, phone)).toEqual({ comment: "bc-client-1" })
    expect(world.board().comments?.map((comment) => [comment.id, comment.body])).toEqual([["bc-client-1", "Shorter heading."]])
    expect(await world.comments.draft({ ...review, id: "bc-client-1", target: onTitle, body: "Shorter, bolder heading." }, person)).toEqual({ comment: "bc-client-1" })
    expect(world.board().comments?.map((comment) => [comment.id, comment.body])).toEqual([["bc-client-1", "Shorter, bolder heading."]])
  })

  test("two clients drafting the same words on the same shape at once keep two comments, each under its own id", async () => {
    const world = await openWorld()
    const [desk, pad] = await Promise.all([
      world.comments.draft({ ...review, id: "bc-desk", target: onNote, body: "Same words." }, person),
      world.comments.draft({ ...review, id: "bc-pad", target: onNote, body: "Same words." }, phone),
    ])
    expect([desk, pad]).toEqual([{ comment: "bc-desk" }, { comment: "bc-pad" }])
    expect(world.board().comments?.map((comment) => comment.id).sort()).toEqual(["bc-desk", "bc-pad"])
  })

  test("a client id that names another comment, a malformed id, or an id beside a rewrite is refused", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, id: "bc-taken", target: onTitle, body: "First." }, person)
    expect(await refusal(world.comments.draft({ ...review, id: "bc-taken", target: onNote, body: "Elsewhere." }, person))).toContain('already names another comment')
    expect(await refusal(world.comments.draft({ ...review, id: "has space", target: onNote, body: "x" }, person))).toContain("comment id")
    expect(await refusal(world.comments.draft({ ...review, id: "x".repeat(65), target: onNote, body: "x" }, person))).toMatch(/\bid\b/)
    expect(await refusal(world.comments.draft({ ...review, id: "bc-other", comment: "bc-taken", body: "x" }, person))).toContain("rewrite")
    expect(world.board().comments?.map((comment) => comment.id)).toEqual(["bc-taken"])
  })

  test("a retry of a draft that was already sent answers its id and changes nothing", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, id: "bc-gone-out", target: onNote, body: "Bigger." }, person)
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    expect(await world.comments.draft({ ...review, id: "bc-gone-out", target: onNote, body: "Bigger." }, person)).toEqual({ comment: "bc-gone-out" })
    expect(world.board().comments?.map((comment) => [comment.id, comment.state, comment.body])).toEqual([["bc-gone-out", "sent", "Bigger."]])
  })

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
    expect(world.board().revision).toBe(revision)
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
    expect(await refusal(world.daemonComments.draft({ ...review, target: onTitle, body: "No id" }, person))).toContain("id its client chose")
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
    const measured = { ...onTitle, element: { ...onTitle.element, box: { x: 24, y: 12, w: 300, h: 40 } } }
    expect(await refusal(world.comments.draft({ ...review, target: { ...measured, element: { ...measured.element, box: { x: 0, y: 0, w: -1, h: 0 } } }, body: "?" }, person))).toContain("element's box")
    const { comment: withBox } = await world.comments.draft({ ...review, target: measured, body: "Keep the pin here." }, person)
    expect(world.board().comments?.find((comment) => comment.id === withBox)?.target.element).toEqual({ selector: "#title", text: "First", box: { x: 24, y: 12, w: 300, h: 40 } })
    await world.comments.delete({ ...review, comment: withBox }, person)
    expect(await refusal(world.comments.draft({ session: "sess-plan", board: "missing", target: onNote, body: "?" }, person))).toBe(
      'The session "sess-plan" holds no board "missing".',
    )
    await world.comments.draft({ ...review, target: { shape: "pointer", at: { x: 150, y: 60 } }, body: "Why this way?" }, person)
    expect(world.board().comments?.[0]?.target).toEqual({ shape: "pointer", at: { x: 150, y: 60 } })
    expect(world.board().comments).toHaveLength(1)
    await world.writer.close()
  })

  test("a draft on a drawing anchored inside the page may carry that element; any other element on a non-page shape is refused", async () => {
    const world = await openWorld()
    await world.boards.patch({ ...review, ops: [
      { op: "set", id: "page", fields: { html: '<h1 id="title">First</h1><p id="flow">Flow</p>' } },
      { op: "add", shape: { id: "flow-note", kind: "rect", x: 24, y: 32, w: 100, h: 40, anchor: { page: "page", element: "flow" } } },
    ] }, own)
    const target = { shape: "flow-note", element: { selector: "#flow", text: "Flow" }, at: { x: 40, y: 40 } }
    expect(await world.comments.draft({ ...review, target, body: "Here." }, person)).toEqual({ comment: "bc-1" })
    expect(world.board().comments?.[0]?.target).toEqual({ shape: "flow-note", element: { selector: "#flow", text: "Flow" }, at: { x: 40, y: 40 }, box: { x: 24, y: 32, w: 100, h: 40 } })
    expect(await refusal(world.comments.draft({ ...review, target: { ...target, element: { selector: "#other", text: "" } }, body: "?" }, person))).toBe(
      'An element is picked inside an HTML shape; "flow-note" is a rect.',
    )
    expect(await refusal(world.comments.draft({ ...review, target: { ...onNote, element: { selector: "#flow", text: "" } }, body: "?" }, person))).toBe(
      'An element is picked inside an HTML shape; "note" is a rect.',
    )
    await world.writer.close()
  })

  test("a point pressed on the shape as the person's hand painted it — a move still in flight — keeps its place on the shape as committed", async () => {
    const world = await openWorld()
    const painted = { shape: "note", at: { x: 330, y: 510 }, box: { x: 300, y: 500, w: 120, h: 40 } }
    await world.comments.draft({ ...review, target: painted, body: "Here." }, person)
    expect(world.board().comments?.[0]?.target).toEqual({ shape: "note", at: { x: 30, y: 10 }, box: { x: 0, y: 0, w: 120, h: 40 } })
    expect(await refusal(world.comments.draft({ ...review, target: { ...painted, box: { x: 300, y: 500, w: 0, h: 40 } }, body: "?" }, person))).toBe(
      "A comment's box is the shape as it was pressed: a positive width and height.",
    )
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

    for (const hand of [own, plannerCode, person]) {
      const read = await world.boards.read({ session: "sess-plan", board: "review" }, hand)
      expect(JSON.stringify(read)).not.toContain("UNSENT WORDS")
      expect("boards" in read && "shapes" in read.boards.review! ? read.boards.review : undefined).not.toHaveProperty("comments")
    }
    for (const hand of [own, plannerCode, person]) {
      const listed = await world.comments.list({ session: "sess-plan", state: "all" }, hand)
      expect(listed.boards.review?.comments.map((comment) => comment.id)).toEqual(["bc-1"])
      expect(JSON.stringify(listed)).not.toContain("UNSENT WORDS")
    }
    const snapshot = projectSnapshot(world.writer.current())
    expect(JSON.stringify(snapshot)).toContain("UNSENT WORDS")
    expect(JSON.stringify(withoutDraftCommentsInSnapshot(snapshot))).not.toContain("UNSENT WORDS")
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
    expect(await world.comments.send({ ...review, to: "sess-plan" }, person)).toEqual({ sent: ["bc-1", "bc-2"], kept: [] })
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
    expect(await world.comments.send({ ...review, to: "sess-plan", comments: ["bc-2"] }, phone)).toEqual({ sent: ["bc-2"], kept: [] })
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
    await world.writer.close()
  })

  test("a batch longer than 16 KiB is sent as one message, nothing cut", async () => {
    const world = await openWorld()
    for (let index = 0; index < 4; index += 1) {
      await world.comments.draft({ ...review, target: onNote, body: "x".repeat(BOARD_COMMENT_MAX_CHARS) }, person)
    }
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    expect(world.board().comments?.every((comment) => comment.state === "sent")).toBe(true)
    expect(world.mail("sess-plan")).toHaveLength(1)
    expect(new TextEncoder().encode(world.mail("sess-plan")[0]!.body).byteLength).toBeGreaterThan(16 * 1024)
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
    expect(await world.comments.send({ ...notes, to: "sess-worker" }, person)).toEqual({ sent: ["bc-1"], kept: [] })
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
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, own)
    await world.boards.patch({ ...review, ops: [{ op: "restore" }] }, own)
    expect(world.board().comments?.map((comment) => comment.state)).toEqual(["sent"])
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

  test("a board's comment history goes with it: a station board made again under its id, or a closed session board deleted, reads none of the old", async () => {
    const world = await openWorld()
    const notes = { station: "planner", board: "notes" }
    const old: BoardComment = {
      id: "bc-gone", target: { shape: "note", at: { x: 1, y: 1 } }, author: "user", body: "from the old board",
      state: "resolved", revision: 0, createdAt: "2026-09-23T09:00:00.000Z", sentAt: "2026-09-23T09:01:00.000Z", to: "sess-plan",
      resolvedAt: "2026-09-23T09:02:00.000Z", resolvedBy: { session: "sess-plan" },
    }
    await world.boards.patch({ ...notes, create: true, ops: [{ op: "add", shape: note }] }, person)
    await world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => station.id !== "planner" ? station : { ...station, boardCommentHistory: { notes: [old] } }),
    }))
    await world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) => candidate.id !== "sess-plan" || candidate.run?.kind !== "conversation"
          ? candidate
          : { ...candidate, run: { ...candidate.run, boardCommentHistory: { review: [old] } } } as SessionRecord),
      })),
    }))
    expect((await world.comments.list({ ...notes, state: "resolved" }, worker)).boards.notes!.comments).toHaveLength(1)
    await world.boards.patch({ ...notes, ops: [{ op: "drop" }] }, worker)
    await world.boards.patch({ ...notes, create: true, ops: [{ op: "add", shape: note }] }, person)
    expect((await world.comments.list({ ...notes, state: "resolved" }, worker)).boards.notes!.comments).toEqual([])

    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, own)
    await world.boards.patch({ ...review, ops: [{ op: "restore" }] }, own)
    expect((await world.comments.list({ ...review, state: "resolved" }, own)).boards.review!.comments.map((comment) => comment.id)).toEqual(["bc-gone"])
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, own)
    await world.boards.deleteClosed({ session: "sess-plan", board: "review" }, person)
    await world.boards.patch({ ...review, create: true, ops: [{ op: "add", shape: note }] }, own)
    expect((await world.comments.list({ ...review, state: "resolved" }, own)).boards.review!.comments).toEqual([])
    await world.writer.close()
  })
})

describe("the bounds", () => {
  const seed = (world: World, comments: (board: BoardRecord) => BoardComment[]) =>
    world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) => {
          if (candidate.id !== "sess-plan" || candidate.run?.kind !== "conversation") return candidate
          const board = candidate.run.boards!.review!
          return { ...candidate, run: { ...candidate.run, boards: { review: { ...board, comments: comments(board) } } } } as SessionRecord
        }),
      })),
    }))
  const long = "y".repeat(1_300)
  const resolvedOne = (board: BoardRecord, index: number): BoardComment => ({
    id: `bc-old-${index}`, target: { shape: "note", at: { x: 1, y: 1 } }, author: "user", body: long,
    state: "resolved", revision: board.revision, createdAt: "2026-09-23T09:00:00.000Z",
    sentAt: "2026-09-23T09:01:00.000Z", to: "sess-plan",
    resolvedAt: `2026-09-23T09:${String(10 + Math.floor(index / 10)).padStart(2, "0")}:${String(index % 10).padStart(2, "0")}.000Z`, resolvedBy: { session: "sess-plan" },
  })
  const openOne = (board: BoardRecord, index: number): BoardComment => ({
    id: `bc-open-${index}`, target: { shape: "note", at: { x: 1, y: 1 } }, author: "user", body: long,
    state: "sent", revision: board.revision, createdAt: "2026-09-23T09:00:00.000Z", sentAt: "2026-09-23T09:01:00.000Z", to: "sess-plan",
  })

  test("a board holding 200 comments, most resolved, takes one more; the oldest resolved move to its history and are still read", async () => {
    const world = await openWorld()
    await seed(world, (board) => [
      ...Array.from({ length: 190 }, (_, index) => resolvedOne(board, index)),
      ...Array.from({ length: 10 }, (_, index) => openOne(board, index)),
    ])
    expect(await world.comments.draft({ ...review, target: onNote, body: "one more" }, person)).toEqual({ comment: "bc-1" })
    const live = world.board().comments!
    expect(live.map((comment) => comment.body)).toContain("one more")
    expect(live.map((comment) => comment.id)).not.toContain("bc-old-0")
    expect(live.filter((comment) => comment.state === "sent")).toHaveLength(10)
    expect(boardCommentBytes(live)).toBeLessThanOrEqual(BOARD_COMMENTS_MAX_BYTES)
    const resolved = (await world.comments.list({ ...review, state: "resolved" }, own)).boards.review!.comments
    expect(resolved.map((comment) => comment.id)).toEqual(Array.from({ length: 190 }, (_, index) => `bc-old-${index}`))
    expect(world.warned).toEqual([])
    await world.writer.close()
    const reopened = await openWorld(world.directory)
    const kept = (await reopened.comments.list({ ...review, state: "all" }, own)).boards.review!.comments
    expect(kept).toHaveLength(200)
    expect(kept.slice(0, 190).map((comment) => comment.id)).toEqual(resolved.map((comment) => comment.id))
    await reopened.writer.close()
  })

  test("open comments never move to history", async () => {
    const world = await openWorld()
    await seed(world, (board) => [
      ...Array.from({ length: 100 }, (_, index) => openOne(board, index)),
      ...Array.from({ length: 100 }, (_, index) => resolvedOne(board, index)),
    ])
    await world.comments.draft({ ...review, target: onNote, body: "one more" }, person)
    const open = (await world.comments.list({ ...review, state: "open" }, own)).boards.review!.comments
    expect(open.map((comment) => comment.id)).toEqual(Array.from({ length: 100 }, (_, index) => `bc-open-${index}`))
    expect(world.board().comments!.filter((comment) => comment.state === "sent")).toHaveLength(100)
    await world.writer.close()
  })

  test("a board whose open comments alone pass the budget still takes the person's comment, and the daemon log says so", async () => {
    const world = await openWorld()
    await seed(world, (board) => Array.from({ length: 220 }, (_, index) => openOne(board, index)))
    expect(await world.comments.draft({ ...review, target: onNote, body: "still lands" }, person)).toEqual({ comment: "bc-1" })
    expect(world.board().comments).toHaveLength(221)
    expect(world.board().comments!.at(-1)!.body).toBe("still lands")
    expect(world.warned).toHaveLength(1)
    expect(world.warned[0]).toMatch(/^The comments still open on the board "review" of The session "sess-plan" are \d+ bytes, past the 262144-byte budget; every one is kept\.$/)
    await world.writer.close()
  })

  test("past the budget, a session's reply is refused, and the person's own reply still lands", async () => {
    const world = await openWorld()
    await seed(world, (board) => Array.from({ length: 220 }, (_, index) => openOne(board, index)))
    const thread = { ...review, comment: "bc-open-0" }
    expect(await refusal(world.comments.reply({ ...thread, body: "z".repeat(BOARD_COMMENT_MAX_CHARS) }, own))).toMatch(
      /^The comments still open on the board "review" would be \d+ bytes, past their 262144-byte budget; resolve some before replying\.$/,
    )
    expect(world.board().comments!.find((comment) => comment.id === "bc-open-0")!.replies).toBeUndefined()
    await world.comments.reply({ ...thread, body: "mine" }, person)
    expect(world.board().comments!.find((comment) => comment.id === "bc-open-0")!.replies!.map((reply) => reply.body)).toEqual(["mine"])
    await world.comments.resolve(thread, own)
    expect(world.board().comments!.find((comment) => comment.id === "bc-open-0")).toBeUndefined()
    await world.writer.close()
  })

  test("drafts far past the comments' budget all land; nothing refuses the person", async () => {
    const world = await openWorld()
    for (let index = 0; index < 80; index += 1) {
      await world.comments.draft({ ...review, target: onNote, body: "y".repeat(BOARD_COMMENT_MAX_CHARS) }, person)
    }
    expect(world.board().comments).toHaveLength(80)
    await world.boards.patch({ ...review, ops: [{ op: "add", shape: { ...note, id: "more", x: 400 } }] }, own)
    expect(world.board().shapes.map((shape) => shape.id)).toContain("more")
    await world.writer.close()
  })

  test("comments go where the board goes: through every stroke, cleared shapes, history and restore", async () => {
    const world = await openWorld()
    await world.comments.draft({ ...review, target: onNote, body: "keep me" }, person)
    await world.boards.patch({ ...review, ops: [{ op: "set", id: "note", fields: { x: 40 } }] }, own)
    await world.boards.patch({ ...review, ops: [{ op: "clear" }] }, person)
    expect(world.board().shapes).toEqual([])
    expect(world.board().comments?.map((comment) => comment.body)).toEqual(["keep me"])
    await world.boards.patch({ ...review, ops: [{ op: "drop" }] }, person)
    await world.boards.patch({ ...review, ops: [{ op: "restore" }] }, person)
    expect(world.board().comments?.map((comment) => comment.body)).toEqual(["keep me"])
    await world.writer.close()
  })

  test("a full comment list still lets an anchored drawing move, and the person's mark lands", async () => {
    const world = await openWorld()
    await world.boards.patch({ ...review, ops: [{ op: "add", shape: { id: "ink", kind: "path", points: [{ x: 4, y: 5 }, { x: 40, y: 5 }], anchor: { page: "page", element: "title" }, placement: { x: 24, y: 12, scale: 1 } } }] }, person)
    await world.writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((candidate) => {
          if (candidate.id !== "sess-plan" || candidate.run?.kind !== "conversation") return candidate
          const board = candidate.run.boards!.review!
          const comments = Array.from({ length: 70 }, (_, index): BoardComment => ({
            id: `bc-full-${index}`, target: { shape: "note", at: { x: 1, y: 1 } }, author: "user", body: "y".repeat(BOARD_COMMENT_MAX_CHARS),
            state: "draft", revision: board.revision, createdAt: "2026-09-23T09:00:00.000Z",
          }))
          return { ...candidate, run: { ...candidate.run, boards: { review: { ...board, comments } } } } as SessionRecord
        }),
      })),
    }))
    const held = world.board().comments!.length
    await world.boards.patch({ ...review, ops: [
      { op: "set", id: "ink", fields: { points: [{ x: 8, y: 5 }, { x: 44, y: 5 }] } },
      { op: "mark", id: "ink", part: "shape", quote: { selector: "#title", text: "First" } },
    ] }, person)
    expect(world.board().shapes.find((shape) => shape.id === "ink")).toMatchObject({ points: [{ x: 8, y: 5 }, { x: 44, y: 5 }] })
    expect(world.board().comments).toHaveLength(held + 1)
    expect(world.board().comments!.at(-1)!.marked).toEqual({ shape: "ink", selector: "#title", text: "First" })
    await world.writer.close()
  })

  test("what the schema admits in code points the writer still bounds in the decoder's own measure", async () => {
    const world = await openWorld()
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

test("the comment batch carries exact label edits and anchored mark selectors with quoted words", () => {
  const base = { id: "bc-edit", target: { shape: "doc", element: { selector: "#row", text: "Row 3806" }, at: { x: 20, y: 30 } }, author: "user" as const, state: "draft" as const, body: "Changed", revision: 2, createdAt: "2026-10-10T12:00:00.000Z" }
  const comments: BoardComment[] = [
    { ...base, edited: { selector: "#row", before: "Before", after: "After" } },
    { ...base, id: "bc-mark", marked: { shape: "circle", selector: "#row", text: "Row 3806" } },
  ]
  const message = commentBatchMessage({ owner: { session: "sess-plan" }, boardId: "review", board: { revision: 3, shapes: [] }, comments })
  expect(message).toContain('[tend board comments]')
  expect(message).toContain('edited: {"selector":"#row","before":"Before","after":"After"}')
  expect(message).toContain('marked: {"shape":"circle","selector":"#row","text":"Row 3806"}')
  expect(message).toContain('text: "Row 3806"')
})

test("label edits and anchored ink stay private drafts until one send delivers both and survives reopening", async () => {
  const world = await openWorld()
  await world.boards.patch({ ...review, ops: [{ op: "add", shape: { id: "ink", kind: "path", points: [{ x: 4, y: 5 }, { x: 40, y: 5 }], anchor: { page: "page", element: "title" }, placement: { x: 24, y: 12, scale: 1 } } }, { op: "mark", id: "ink", part: "shape", quote: { selector: "#title", text: "First" } }] }, person)
  await world.boards.patch({ ...review, expectedRevision: world.board().revision, ops: [{ op: "edit", id: "page", element: "title", before: "First", after: "The finding" }] }, person)
  expect((await world.comments.list(review, own)).boards.review!.comments).toEqual([])
  expect(world.mail("sess-plan")).toHaveLength(0)
  await world.comments.send({ ...review, to: "sess-plan" }, person)
  const message = world.mail("sess-plan")[0]!.body
  expect(message).toContain('[tend board comments] 2 comments')
  expect(message).toContain('edited: {"selector":"#title","before":"First","after":"The finding"}')
  expect(message).toContain('marked: {"shape":"ink","selector":"#title","text":"First"}')
  const source = world.board().shapes.find(shape => shape.id === "page")
  expect(source).toMatchObject({ html: '<h1 id="title">The finding</h1><p>Body</p>' })
  const directory = world.directory
  await world.writer.close()
  const again = await openWorld(directory)
  expect(again.board().comments?.map(comment => comment.state)).toEqual(["sent", "sent"])
  expect(again.mail("sess-plan")[0]!.body).toBe(message)
  expect(again.board().shapes.find(shape => shape.id === "page")).toEqual(source)
  await again.writer.close()
})

describe("clearing a board's resolved comments", () => {
  test("every resolved comment moves to the board's history at once; open comments and drafts stay; a second clear changes nothing", async () => {
    const world = await openWorld()
    for (const body of ["one", "two", "three"]) await world.comments.draft({ ...review, target: onNote, body }, person)
    await world.comments.send({ ...review, to: "sess-plan" }, person)
    await world.comments.draft({ ...review, target: onNote, body: "unsent" }, person)
    world.tick()
    await world.comments.resolve({ ...review, comment: "bc-3" }, own)
    world.tick()
    await world.comments.resolve({ ...review, comment: "bc-1" }, person)
    expect(await refusal(world.comments.clearResolved({ ...review }, worker))).toContain('"sess-worker" is neither for "review"')

    await world.comments.clearResolved({ ...review }, own)

    expect(world.board().comments?.map((comment) => [comment.id, comment.state])).toEqual([["bc-2", "sent"], ["bc-4", "draft"]])
    const all = (await world.comments.list({ ...review, state: "all" }, own)).boards.review!.comments
    expect(all.map((comment) => comment.id)).toEqual(["bc-3", "bc-1", "bc-2"])
    const revision = world.writer.current().revision
    await world.comments.clearResolved({ ...review }, person)
    expect(world.writer.current().revision).toBe(revision)
    await world.writer.close()
  })
})
