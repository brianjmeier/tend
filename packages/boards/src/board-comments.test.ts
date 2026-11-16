import { describe, expect, test } from "bun:test"

import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_QUOTE_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENT_MAX_SELECTOR_CHARS,
  BOARD_COMMENTS_MAX_BYTES,
  ageBoardComments,
  boardCommentBytes,
  boardDrawing,
  decodeBoardComment,
  cloneBoardComment,
  withoutDraftComments,
  type BoardComment,
} from "./board-comments"
import { cloneBoard, decodeBoard, type BoardRecord } from "./board-geometry"

const refuse = (detail: string): never => {
  throw new Error(detail)
}
const decode = (value: unknown) => decodeBoard(value, "board", refuse)

const shape = { id: "page", kind: "html" as const, x: 0, y: 0, w: 640, h: 480, html: "<h1 id=\"title\">Hi</h1>" }
const draft: BoardComment = {
  id: "bc-draft",
  target: { shape: "page", element: { selector: "#title", text: "Hi", box: { x: 24, y: 12, w: 300, h: 40 } }, at: { x: 40, y: 20 }, box: { x: 0, y: 0, w: 640, h: 480 } },
  author: "user",
  body: "Bigger, please.",
  state: "draft",
  revision: 3,
  createdAt: "2026-09-23T10:00:00.000Z",
}
const sent: BoardComment = {
  ...draft,
  id: "bc-sent",
  target: { shape: "page", at: { x: 600, y: 400 } },
  state: "sent",
  sentAt: "2026-09-23T10:05:00.000Z",
  to: "sess-plan",
  replies: [{ author: { session: "sess-plan" }, body: "Done in @5.", at: "2026-09-23T10:06:00.000Z" }],
}
const resolved: BoardComment = {
  ...sent,
  id: "bc-resolved",
  state: "resolved",
  resolvedAt: "2026-09-23T10:07:00.000Z",
  resolvedBy: "user",
}
const board = (comments: unknown[]): unknown => ({ revision: 5, shapes: [shape], comments })

describe("board comments ride the board record", () => {
  test("a draft, a sent comment with its thread, and a resolved one survive decoding and cloning whole", () => {
    const decoded = decode(board([draft, sent, resolved]))
    expect(decoded.comments).toEqual([draft, sent, resolved])
    const copy = cloneBoard(decoded)
    expect(copy).toEqual(decoded)
    expect(copy.comments![1]!.replies).not.toBe(decoded.comments![1]!.replies)
    expect(copy.comments![0]!.target.at).not.toBe(decoded.comments![0]!.target.at)
    expect(copy.comments![0]!.target.element!.box).not.toBe(decoded.comments![0]!.target.element!.box)
    const bare = { ...draft, target: { ...draft.target, element: { selector: "#title", text: "Hi" } } }
    expect(decode(board([bare])).comments![0]!.target.element).toEqual({ selector: "#title", text: "Hi" })
    expect(() => decode(board([{ ...draft, target: { ...draft.target, element: { selector: "#title", text: "Hi", box: { x: 1, y: 2 } } } }]))).toThrow("box")
    expect("comments" in cloneBoard(decode({ revision: 1, shapes: [shape] }))).toBe(false)
  })

  test("each state carries exactly its own facts", () => {
    const refused: [string, unknown][] = [
      ["a draft that says it was sent", { ...draft, sentAt: sent.sentAt, to: "sess-plan" }],
      ["a draft with a thread", { ...draft, replies: sent.replies }],
      ["a sent comment with no recipient", { ...sent, to: undefined }],
      ["a sent comment that says it was resolved", { ...sent, resolvedAt: resolved.resolvedAt, resolvedBy: "user" }],
      ["a resolved comment that says by no one", { ...resolved, resolvedBy: undefined }],
      ["an unknown state", { ...draft, state: "archived" }],
      ["an unknown key", { ...draft, colour: "red" }],
      ["an empty body", { ...draft, body: "  " }],
      ["a clock that is not an instant", { ...draft, createdAt: "yesterday" }],
      ["an empty thread", { ...sent, replies: [] }],
      ["an author that is nobody", { ...draft, author: { robot: "x" } }],
      ["a point that is not a point", { ...draft, target: { shape: "page", at: { x: 1 } } }],
    ]
    for (const [why, comment] of refused) {
      const clean = JSON.parse(JSON.stringify(comment)) as unknown
      expect(() => decode(board([clean])), why).toThrow()
    }
  })

  test("the bounds hold at the decoder: no count, but ids, body, selector, quote, thread", () => {
    expect(() => decode(board([]))).toThrow("non-empty")
    expect(() => decode(board([draft, draft]))).toThrow('repeats the id "bc-draft"')
    const many = Array.from({ length: 201 }, (_, index) => ({ ...draft, id: `bc-${index}` }))
    expect(decode(board(many)).comments).toHaveLength(201)
    expect(() => decode(board([{ ...draft, body: "x".repeat(BOARD_COMMENT_MAX_CHARS + 1) }]))).toThrow(`${BOARD_COMMENT_MAX_CHARS}`)
    const element = (selector: string, text: string) => ({ ...draft, target: { ...draft.target, element: { selector, text } } })
    expect(() => decode(board([element("x".repeat(BOARD_COMMENT_MAX_SELECTOR_CHARS + 1), "")]))).toThrow("selector")
    expect(() => decode(board([element("html > ", "")]))).toThrow("must not end in a combinator")
    expect(() => decode(board([element("html >", "")]))).toThrow("combinator")
    expect(decode(board([element("html", "")])).comments![0]!.target.element?.selector).toBe("html")
    expect(() => decode(board([element("#title", "x".repeat(BOARD_COMMENT_MAX_QUOTE_CHARS + 1))]))).toThrow("text")
    const thread = Array.from({ length: BOARD_COMMENT_MAX_REPLIES + 1 }, () => sent.replies![0]!)
    expect(() => decode(board([{ ...sent, replies: thread }]))).toThrow(`${BOARD_COMMENT_MAX_REPLIES}`)
  })
})

describe("what every hand but the person's sees", () => {
  test("drafts are taken out; sent and resolved stay; a board holding only drafts spells none", () => {
    const all = decode(board([draft, sent, resolved]))
    expect(withoutDraftComments(all).comments?.map((comment) => comment.id)).toEqual(["bc-sent", "bc-resolved"])
    const onlyDrafts = decode(board([draft]))
    expect("comments" in withoutDraftComments(onlyDrafts)).toBe(false)
    expect(withoutDraftComments(onlyDrafts).shapes).toEqual([shape])
    const noDrafts = decode(board([sent]))
    expect(withoutDraftComments(noDrafts)).toBe(noDrafts)
  })

  test("the drawing alone carries no comment at all", () => {
    const all: BoardRecord = decode(board([draft, sent]))
    expect(boardDrawing(all)).toEqual({ revision: 5, shapes: [shape] })
  })
})

test("edited labels and anchored marks keep their selector and words through decoding and cloning", () => {
  const base: BoardComment = { id: "bc-edit", target: { shape: "doc", at: { x: 20, y: 30 }, element: { selector: "#label", text: "Before" } }, author: "user", body: "Edited label", state: "draft", revision: 2, createdAt: "2026-10-10T12:00:00.000Z" }
  const edited = { ...base, edited: { selector: "#label", before: "Before", after: "After" } }
  const mark = { ...base, marked: { shape: "ink", selector: "#label", text: "Before" } }
  for (const input of [edited, mark]) {
    const read = decodeBoardComment(input, "comment", refuse)
    expect(cloneBoardComment(read)).toEqual(input)
  }
  expect(() => decodeBoardComment({ ...edited, marked: mark.marked }, "comment", refuse)).toThrow()
})

describe("ageing resolved comments out of the live board", () => {
  const big = "z".repeat(BOARD_COMMENT_MAX_CHARS)
  const resolvedAt = (minute: number) => `2026-09-23T11:${String(minute).padStart(2, "0")}:00.000Z`
  const closed = (index: number, minute: number): BoardComment => ({ ...resolved, id: `bc-r${index}`, body: big, resolvedAt: resolvedAt(minute) })
  const open = (index: number): BoardComment => ({ ...sent, id: `bc-o${index}`, body: big })

  test("a board within its budget keeps every comment", () => {
    const comments = [open(0), closed(0, 1)]
    expect(ageBoardComments(comments)).toEqual({ live: comments, aged: [], bytes: boardCommentBytes(comments) })
  })

  test("the oldest resolved comments leave first, until the live comments fit", () => {
    const resolvedOnes = Array.from({ length: 60 }, (_, index) => closed(index, 59 - index))
    const comments = [open(0), ...resolvedOnes, open(1)]
    const { live, aged, bytes } = ageBoardComments(comments)
    expect(bytes).toBe(boardCommentBytes(live))
    expect(bytes).toBeLessThanOrEqual(BOARD_COMMENTS_MAX_BYTES)
    expect(boardCommentBytes([...live, aged.at(-1)!])).toBeGreaterThan(BOARD_COMMENTS_MAX_BYTES)
    expect(aged.map((comment) => comment.resolvedAt)).toEqual([...aged.map((comment) => comment.resolvedAt)].sort())
    expect(aged[0]!.id).toBe("bc-r59")
    expect(live.filter((comment) => comment.state === "sent").map((comment) => comment.id)).toEqual(["bc-o0", "bc-o1"])
  })

  test("open comments never leave, even when they alone pass the budget", () => {
    const opens = Array.from({ length: 70 }, (_, index) => open(index))
    const { live, aged, bytes } = ageBoardComments([...opens, closed(0, 1)])
    expect(aged.map((comment) => comment.id)).toEqual(["bc-r0"])
    expect(live).toEqual(opens)
    expect(bytes).toBeGreaterThan(BOARD_COMMENTS_MAX_BYTES)
  })
})
