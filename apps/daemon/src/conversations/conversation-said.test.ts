import { describe, expect, test } from "bun:test"

import { withQueuedSaid, withSaid, withSaidRows, type KeptTurns } from "./conversation-state"
import { mailDeliveryMessage } from "../sessions/mail-delivery"
import { commentBatchMessage, commentReplyMessage } from "../sessions/board-comments"
import { saidPreviewOf } from "./conversation-pages"
import { sentTurnKey, type Said, type SentTurn, type Speaker } from "../../../../packages/protocol/src/conversation-pages"
import { claudeCodeTransport } from "../../../../packages/tend/src/claude-code-transport"
import { codexTransport } from "../../../../packages/tend/src/codex-transport"
import { piTransport } from "../../../../packages/tend/src/pi-transport"
import type { BoardComment } from "../../../../packages/boards/src/board-comments"
import type { ConversationItem, SessionMessage } from "../../../../packages/tend/src/index"

const letter = (revision: number, from: SessionMessage["from"], body: string, meta: SessionMessage["meta"] = { delivery: "queue" }): SessionMessage =>
  ({ id: `msg-${revision}`, from, body, createdAt: "2026-10-14T00:00:00.000Z", meta, revision })

const CALLSIGNS: Readonly<Record<string, string>> = { "sess-lead": "brisk-heron" }
const callsignOf = (sessionId: string): string => CALLSIGNS[sessionId] ?? sessionId

const MAIL = mailDeliveryMessage([
  letter(2, { kind: "agent", sessionId: "sess-lead" }, "Rebase onto main.\n\nThen run the gates.", {
    delivery: "steer", via: { stationId: "workers", action: "reply" }, tags: ["brief"],
  }),
  letter(3, { kind: "station", stationId: "prs" }, "PR #12 is green."),
], callsignOf)

const DELIVERED: Said = {
  letters: [
    {
      from: { kind: "session", name: "brisk-heron" },
      mail: { via: "workers/reply", tags: ["workers/brief"], revision: 2 },
      content: { kind: "words", body: "Rebase onto main.\n\nThen run the gates." },
    },
    { from: { kind: "station", stationId: "prs" }, mail: { via: null, tags: [], revision: 3 }, content: { kind: "words", body: "PR #12 is green." } },
  ],
}

const BRIEF = "Fix PR #12 (Let admins change roles) at head 4f3a.\nUse the `pr-fix-agent` skill."

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const NO_TURNS: KeptTurns = new Map()
const SPOKEN: KeptTurns = new Map([
  [sentTurnKey(BRIEF), { by: { kind: "station", stationId: "prs" } }],
  [sentTurnKey("Continue the interrupted work."), { by: { kind: "tend" } }],
])

describe("a turn somebody else said is marked on its row, never the person's turn", () => {
  test("a user row carrying Tend's mail framing carries its letters, each with its sender and stamp", () => {
    expect(withSaid(NO_TURNS, { item: user(MAIL), cursor: "c1" })).toEqual({ item: user(MAIL), cursor: "c1", said: DELIVERED })
  })

  test("a prompt a station spoke reads back as one letter from that station, Tend's own as one from Tend", () => {
    expect(withSaid(SPOKEN, { item: user(BRIEF), cursor: "c1" })).toEqual({
      item: user(BRIEF),
      cursor: "c1",
      said: { letters: [{ from: { kind: "station", stationId: "prs" }, mail: null, content: { kind: "words", body: BRIEF } }] },
    })
    expect(withSaid(SPOKEN, { item: user("Continue the interrupted work.") }).said?.letters[0]?.from).toEqual({ kind: "tend" })
  })

  test("the person's own words carry nothing said, and keep the turn Tend kept for them", () => {
    const turn: SentTurn = { words: "ship it", blocks: [], board: null, files: [] }
    const row = withSaid(new Map([[sentTurnKey("ship it"), turn]]), { item: user("ship it") })
    expect(row).toEqual({ item: user("ship it"), turn })
    expect(withSaid(NO_TURNS, { item: user("a note about [tend mail] in passing") })).toEqual({ item: user("a note about [tend mail] in passing") })
  })

  test("the later keep of the same words wins: the person typing a station's words makes them the person's", () => {
    const turn: SentTurn = { words: BRIEF, blocks: [], board: null, files: [] }
    expect(withSaid(new Map([[sentTurnKey(BRIEF), turn]]), { item: user(BRIEF) })).toEqual({ item: user(BRIEF), turn })
  })

  test("a program cannot claim a row was said by somebody else: only Tend's framing and records mark it", () => {
    expect(withSaid(NO_TURNS, { item: user("plain words"), said: DELIVERED })).toEqual({ item: user("plain words") })
    expect(withSaid(SPOKEN, { item: { role: "agent", parts: [{ kind: "text", text: BRIEF }] }, said: DELIVERED }))
      .toEqual({ item: { role: "agent", parts: [{ kind: "text", text: BRIEF }] } })
  })

  test("two deliveries held and joined into one turn read back as every letter, in order", () => {
    const later = mailDeliveryMessage([letter(4, { kind: "user" }, "Stop after the gates.")], callsignOf)
    const row = withSaid(NO_TURNS, { item: user(`${MAIL}\n\n${later}`) })
    expect(row.said?.letters.map(each => each.mail?.revision)).toEqual([2, 3, 4])
    expect(row.said?.letters[2]).toEqual({ from: { kind: "user" }, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words", body: "Stop after the gates." } })
  })

  test("waiting mail and a waiting station prompt carry what was said in the queue; the person's queued words do not", () => {
    expect(withQueuedSaid(NO_TURNS, { delivery: "queue", message: MAIL })).toEqual({ delivery: "queue", message: MAIL, said: DELIVERED })
    expect(withQueuedSaid(SPOKEN, { delivery: "queue", message: BRIEF }).said?.letters[0]?.from).toEqual({ kind: "station", stationId: "prs" })
    expect(withQueuedSaid(SPOKEN, { delivery: "steer", message: "also the tests" })).toEqual({ delivery: "steer", message: "also the tests" })
  })

  test("an oversized row ships its letters under the preview budget, senders and stamps whole", () => {
    const cut = saidPreviewOf(DELIVERED, 10)
    expect(cut.letters.map(each => each.content)).toEqual([{ kind: "words", body: "Rebase ont" }, { kind: "words", body: "" }])
    expect(cut.letters.map(each => [each.from, each.mail])).toEqual(DELIVERED.letters.map(each => [each.from, each.mail]))
  })
})

describe("board comments the person sent read back as the board and its comments", () => {
  const board = { name: "Roles page", revision: 9, shapes: [{ id: "doc", kind: "html", x: 0, y: 0, w: 10, h: 10, html: "" }] } as never
  const comments: BoardComment[] = [
    {
      id: "bc-1", target: { shape: "doc", element: { selector: "#save", text: "Save" }, at: { x: 1, y: 1 } }, author: "user",
      body: "Make this the primary action.\n\nIt is easy to miss.", state: "draft", revision: 7, createdAt: "2026-10-14T00:00:00.000Z",
      edited: { selector: "#save", before: "Save", after: "Save role" },
    },
    { id: "bc-2", target: { shape: "doc", at: { x: 2, y: 2 } }, author: "user", body: "Too much padding.", state: "draft", revision: 8, createdAt: "2026-10-14T00:00:00.000Z" },
  ]
  const ON_BOARD = { id: "review", name: "Roles page", holder: { kind: "session" as const, id: "sess-plan" }, revision: 9 }

  test("a batch is one letter naming the board and each comment's place and words", () => {
    const body = commentBatchMessage({ owner: { session: "sess-plan" }, boardId: "review", board, comments })
    const said = withSaid(NO_TURNS, { item: user(mailDeliveryMessage([letter(5, { kind: "user" }, body)], callsignOf)) }).said
    expect(said?.letters).toEqual([{
      from: { kind: "user" },
      mail: { via: null, tags: [], revision: 5 },
      content: {
        kind: "board-comments",
        board: ON_BOARD,
        comments: [
          { id: "bc-1", shape: "doc", element: { selector: "#save", text: "Save" }, body: "Make this the primary action.\n\nIt is easy to miss." },
          { id: "bc-2", shape: "doc", element: null, body: "Too much padding." },
        ],
      },
    }])
  })

  test("a reply under a comment is one letter naming the comment it answers", () => {
    const body = commentReplyMessage({ owner: { session: "sess-plan" }, boardId: "review", board, comment: comments[0]!, body: "Keep it green." })
    const said = withSaid(NO_TURNS, { item: user(mailDeliveryMessage([letter(6, { kind: "user" }, body)], callsignOf)) }).said
    expect(said?.letters[0]?.content).toEqual({
      kind: "board-reply",
      board: { ...ON_BOARD, name: null },
      comment: { id: "bc-1", shape: "doc", element: { selector: "#save", text: "" }, body: "Make this the primary action. It is easy to miss." },
      body: "Keep it green.",
    })
  })

  test("words that only open like a comment batch stay words", () => {
    const said = withSaid(NO_TURNS, { item: user(mailDeliveryMessage([letter(7, { kind: "user" }, "[tend board comments] none of this is Tend's")], callsignOf)) }).said
    expect(said?.letters[0]?.content).toEqual({ kind: "words", body: "[tend board comments] none of this is Tend's" })
  })
})

describe("the mark survives each program's own record of the turn", () => {
  const stamped = (rows: readonly { item: ConversationItem; cursor?: string }[]) =>
    withSaidRows(SPOKEN, rows).filter(row => row.item.role === "user").map(row => row.said?.letters.map(each => each.from))
  const expected: Speaker[][] = [DELIVERED.letters.map(each => each.from), [{ kind: "station", stationId: "prs" }]]

  test("Claude Code", () => {
    const lines = [MAIL, BRIEF].map((content, at) => ({ type: "user", uuid: `u${at}`, parentUuid: at === 0 ? null : `u${at - 1}`, message: { role: "user", content } }))
    expect(stamped(claudeCodeTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual(expected)
  })

  test("Codex", () => {
    const lines = [MAIL, BRIEF].map(text => ({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } }))
    expect(stamped(codexTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual(expected)
  })

  test("Pi", () => {
    const lines = [MAIL, BRIEF].map((content, at) => ({ type: "message", id: `u${at}`, parentId: at === 0 ? null : `u${at - 1}`, message: { role: "user", content } }))
    expect(stamped(piTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual(expected)
  })
})
