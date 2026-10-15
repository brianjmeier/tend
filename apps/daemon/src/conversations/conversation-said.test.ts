import { describe, expect, test } from "bun:test"

import { withQueuedSaid, withSaidAfter, withSaidRows, type ConversationRow, type KeptTurns, type SaidReading } from "./conversation-state"
import { mailDeliveryMessage } from "../sessions/mail-delivery"
import { commentBatchMessage, commentReplyMessage } from "../../../../packages/protocol/src/board-comment-letters"
import { saidPreviewOf } from "./conversation-pages"
import { sentTurnKey, spokenTurnKey, type Said, type SentTurn, type Speaker } from "../../../../packages/protocol/src/conversation-pages"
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
    delivery: "steer", via: { stationId: "workers", action: "reply", pressedBy: { kind: "agent", sessionId: "sess-lead" } }, tags: ["brief"],
  }),
  letter(3, { kind: "station", stationId: "prs" }, "PR #12 is green."),
], callsignOf)

const DELIVERED: Said = {
  letters: [
    {
      from: { kind: "session", name: "brisk-heron" },
      mail: { via: "workers/reply", press: { action: "reply", by: { kind: "session", name: "brisk-heron" } }, tags: ["workers/brief"], revision: 2 },
      content: { kind: "words", body: "Rebase onto main.\n\nThen run the gates." },
    },
    { from: { kind: "station", stationId: "prs", title: "Pull Requests" }, mail: { via: null, press: null, tags: [], revision: 3 }, content: { kind: "words", body: "PR #12 is green." } },
  ],
}

const BRIEF = "Fix PR #12 (Let admins change roles) at head 4f3a.\nUse the `pr-fix-agent` skill."

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const STATION_TITLES: Readonly<Record<string, string>> = { prs: "Pull Requests", safety: "Safety" }
const readingOf = (turns: KeptTurns, history: string): SaidReading => ({ turns, history, titles: { station: (stationId) => STATION_TITLES[stationId]!, action: (_stationId, action) => action } })
const NO_TURNS = readingOf(new Map(), "")
const PRS = { kind: "station", stationId: "prs" } as const
const FROM_PRS: Speaker = { ...PRS, title: "Pull Requests" }
const SPOKEN = readingOf(new Map([
  [spokenTurnKey("", BRIEF, 0), { by: PRS }],
  [spokenTurnKey("", "Continue the interrupted work.", 0), { by: { kind: "tend" } }],
]), "")
const withSaid = (reading: SaidReading, row: ConversationRow): ConversationRow => withSaidAfter(reading, [], row)
const speakersOf = (rows: readonly { readonly said?: Said }[]) => rows.map(row => row.said?.letters.map(each => each.from) ?? "person")

describe("a turn somebody else said is marked on its row, never the person's turn", () => {
  test("a user row carrying Tend's mail framing carries its letters, each with its sender and stamp", () => {
    expect(withSaid(NO_TURNS, { item: user(MAIL), cursor: "c1" })).toEqual({ item: user(MAIL), cursor: "c1", said: DELIVERED })
  })

  test("a prompt a station spoke reads back as one letter from that station, named by its title; Tend's own as one from Tend", () => {
    expect(withSaid(SPOKEN, { item: user(BRIEF), cursor: "c1" })).toEqual({
      item: user(BRIEF),
      cursor: "c1",
      said: { letters: [{ from: FROM_PRS, mail: null, content: { kind: "words", body: BRIEF } }] },
    })
    expect(withSaid(SPOKEN, { item: user("Continue the interrupted work.") }).said?.letters[0]?.from).toEqual({ kind: "tend" })
  })

  test("the person's own words carry nothing said, and keep the turn Tend kept for them", () => {
    const turn: SentTurn = { words: "ship it", blocks: [], board: null, files: [] }
    const row = withSaid(readingOf(new Map([[sentTurnKey("ship it"), turn]]), ""), { item: user("ship it") })
    expect(row).toEqual({ item: user("ship it"), turn })
    expect(withSaid(NO_TURNS, { item: user("a note about [tend mail] in passing") })).toEqual({ item: user("a note about [tend mail] in passing") })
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
    expect(row.said?.letters[2]).toEqual({ from: { kind: "user" }, mail: { via: null, press: null, tags: [], revision: 4 }, content: { kind: "words", body: "Stop after the gates." } })
  })

  test("waiting mail and a waiting station prompt carry what was said in the queue; the person's queued words do not", () => {
    expect(withQueuedSaid(SPOKEN, [], [
      { delivery: "queue", message: MAIL },
      { delivery: "queue", message: BRIEF },
      { delivery: "steer", message: "also the tests" },
    ])).toEqual([
      { delivery: "queue", message: MAIL, said: DELIVERED },
      { delivery: "queue", message: BRIEF, said: { letters: [{ from: FROM_PRS, mail: null, content: { kind: "words", body: BRIEF } }] } },
      { delivery: "steer", message: "also the tests" },
    ])
  })

  test("an oversized row ships its letters under the preview budget, senders and stamps whole", () => {
    const cut = saidPreviewOf(DELIVERED, 10)
    expect(cut.letters.map(each => each.content)).toEqual([{ kind: "words", body: "Rebase ont" }, { kind: "words", body: "" }])
    expect(cut.letters.map(each => [each.from, each.mail])).toEqual(DELIVERED.letters.map(each => [each.from, each.mail]))
  })
})

describe("who spoke is kept by the turn, not by the words", () => {
  const PUSH = "Push it."
  const twice = [{ item: user(PUSH), cursor: "c1" }, { item: { role: "agent" as const, parts: [{ kind: "text" as const, text: "Pushed." }] } }, { item: user(PUSH), cursor: "c2" }]

  test("the same words from a station and from the person are each their own turn, whichever came first", () => {
    expect(speakersOf(withSaidRows(readingOf(new Map([[spokenTurnKey("", PUSH, 0), { by: PRS }]]), ""), twice, 0).filter(row => row.item.role === "user")))
      .toEqual([[FROM_PRS], "person"])
    expect(speakersOf(withSaidRows(readingOf(new Map([[spokenTurnKey("", PUSH, 1), { by: PRS }]]), ""), twice, 0).filter(row => row.item.role === "user")))
      .toEqual(["person", [FROM_PRS]])
  })

  test("a row heard live is the turn it is among the rows before it", () => {
    const reading = readingOf(new Map([[spokenTurnKey("", PUSH, 1), { by: PRS }]]), "")
    expect(withSaidAfter(reading, [], { item: user(PUSH) }).said).toBeUndefined()
    expect(withSaidAfter(reading, twice.slice(0, 2), { item: user(PUSH) }).said?.letters[0]?.from).toEqual(FROM_PRS)
  })

  test("a waiting message is the turn it will be once heard: after every row, in the order they wait", () => {
    const reading = readingOf(new Map([[spokenTurnKey("", PUSH, 2), { by: PRS }]]), "")
    expect(speakersOf(withQueuedSaid(reading, twice.slice(0, 1), [{ delivery: "queue", message: PUSH }, { delivery: "queue", message: PUSH }])))
      .toEqual(["person", [FROM_PRS]])
  })

  test("the person's record over a station's turn that never became a row makes that turn the person's", () => {
    const reading = readingOf(new Map([[spokenTurnKey("", PUSH, 0), { by: { kind: "person" } }], [sentTurnKey(PUSH), { by: PRS }]]), "")
    expect(withSaid(reading, { item: user(PUSH) }).said).toBeUndefined()
  })

  test("a record kept by the words alone, before turns were kept, still names who spoke them", () => {
    expect(withSaid(readingOf(new Map([[sentTurnKey(PUSH), { by: PRS }]]), ""), { item: user(PUSH) }).said?.letters[0]?.from).toEqual(FROM_PRS)
  })

  test("a turn kept in one carried history speaks for none of another's rows", () => {
    const kept = new Map([[spokenTurnKey("h-1", PUSH, 0), { by: PRS }]])
    expect(withSaid(readingOf(kept, "h-1"), { item: user(PUSH) }).said?.letters[0]?.from).toEqual(FROM_PRS)
    expect(withSaid(readingOf(kept, "h-2"), { item: user(PUSH) }).said).toBeUndefined()
  })

  test("carried rows keep who said them where they were said; the program's own rows cannot claim it", () => {
    const carried = { item: user(BRIEF), cursor: "c1", said: { letters: [{ from: FROM_PRS, mail: null, content: { kind: "words" as const, body: BRIEF } }] } }
    const typed: SentTurn = { words: "look", blocks: [], board: null, files: [] }
    const rows = withSaidRows(NO_TURNS, [carried, { item: user("look"), turn: typed }, { item: user(BRIEF), said: carried.said }], 2)
    expect(rows).toEqual([carried, { item: user("look"), turn: typed }, { item: user(BRIEF) }])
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
      mail: { via: null, press: null, tags: [], revision: 5 },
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
    withSaidRows(SPOKEN, rows, 0).filter(row => row.item.role === "user").map(row => row.said?.letters.map(each => each.from))
  const expected: Speaker[][] = [DELIVERED.letters.map(each => each.from), [FROM_PRS]]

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

describe("board comments the person sent are never read as a message, in each program's own record", () => {
  const BOARD = "b-e2eb53f4-3c8a-42c6-962d-cd5546343032"
  const board = { name: "Board 1", revision: 14, shapes: [{ id: "api", kind: "html", x: 0, y: 0, w: 10, h: 10, html: "" }] } as never
  const comment = (index: number, extra: Partial<BoardComment>): BoardComment => ({
    id: `bc-${index}`, target: { shape: "api", element: { selector: `#c-${index}`, text: "Needs your attention: (one) \"two\", three" }, at: { x: 1, y: 1 } },
    author: "user", body: `1. no worry, gpt-6 for now.\n2. zoom in here.\n\nWhy is this ${index} here?`, state: "sent", revision: 2, createdAt: "2026-10-14T00:00:00.000Z", ...extra,
  })
  const comments = Array.from({ length: 8 }, (_, index) => comment(index, index % 2 === 0 ? { edited: { selector: `#c-${index}`, before: "A, B", after: "A" } } : {}))
  const batch = commentBatchMessage({ owner: { session: "sess-7d128ce2-4a44" }, boardId: BOARD, board, comments })
  const reply = commentReplyMessage({ owner: { session: "sess-7d128ce2-4a44" }, boardId: BOARD, board, comment: comments[0]!, body: "Yes.\n\nAnd the other one." })
  const turns = [batch, reply].map((body, at) => mailDeliveryMessage([letter(at + 1, { kind: "user" }, body)], callsignOf))
  const kinds = (rows: readonly ConversationRow[]) =>
    withSaidRows(NO_TURNS, rows, 0).map(row => row.said?.letters.map(each => [each.from.kind, each.content.kind] as string[]))
  const expected: string[][][] = [[["user", "board-comments"]], [["user", "board-reply"]]]

  test("Claude Code records the turn as one string", () => {
    const lines = turns.map((content, at) => ({ type: "user", uuid: `u${at}`, parentUuid: at === 0 ? null : `u${at - 1}`, message: { role: "user", content } }))
    expect(kinds(claudeCodeTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual(expected)
  })

  test("Pi records the turn as text parts", () => {
    const lines = turns.map((text, at) => ({ type: "message", id: `u${at}`, parentId: at === 0 ? null : `u${at - 1}`, timestamp: "2026-10-14T19:11:15.322Z", message: { role: "user", content: [{ type: "text", text }], timestamp: 1792005075303 } }))
    expect(kinds(piTransport().transcript!.select(lines, { limit: 10 }).items)).toEqual(expected)
  })

  test("every comment keeps its place and words", () => {
    const content = withSaid(NO_TURNS, { item: user(turns[0]!) }).said?.letters[0]?.content
    expect(content?.kind === "board-comments" ? content.comments.map(each => [each.id, each.element?.selector, each.body]) : content)
      .toEqual(comments.map(each => [each.id, each.target.element?.selector, each.body]))
  })
})
