import { describe, expect, test } from "bun:test"

import { BODY_CHARS, letterRefusal, letterWords, replyRefusal, replyWords, REPLIES_KEPT, THREADS_KEPT, type HeldPage, type Letter, type NewComment, type Thread } from "./comments"
import { decodeWith } from "./decode"
import { PageId, TendyId, ThreadId } from "./ids"
import { PROCEDURES } from "./procedures"

const WREN = TendyId.spelled("t-wren")
const PLAN = PageId.spelled("plan")
const NOTES = PageId.spelled("notes")
const HELD: readonly HeldPage[] = [
  { page: PLAN, kind: "markdown" },
  { page: NOTES, kind: "html" },
]

const onPage = (page: PageId, body: string): NewComment => ({ page, on: { kind: "page" }, body, mark: null })
const onWords = (page: PageId, quote: string, body: string): NewComment => ({ page, on: { kind: "element", selector: "p:nth-of-type(2)", quote }, body, mark: null })
const letterOf = (comments: readonly NewComment[]): Letter => ({ kind: "comments", to: WREN, comments })

const threadOf = (id: string, comment: NewComment): Thread => ({ id: ThreadId.spelled(id), tendy: WREN, page: comment.page, on: comment.on, body: comment.body, at: "2026-11-16T09:00:00.000Z", replies: [], resolved: null, mark: null })

describe("what a letter of comments may hold", () => {
  const refusalOf = (comments: readonly NewComment[], holding: number): string | null => letterRefusal(letterOf(comments), HELD, "Wren", holding)

  test("a letter holding comments on pages its Tendy shows, within the limits, goes", () => {
    expect(refusalOf([onWords(PLAN, "41 refunds", "Is this today's?"), onPage(NOTES, "Shorter, please.")], THREADS_KEPT - 2)).toBeNull()
  })

  test("a letter with no comment is refused", () => {
    expect(refusalOf([], 0)).toBe("a letter of comments holds at least one comment")
  })

  test("a comment on a page the Tendy does not show now is refused naming the page and the ones it shows", () => {
    expect(refusalOf([onPage(PageId.spelled("old"), "Still true?")], 0)).toBe('Wren does not show a page "old" now: it shows "plan" and "notes"')
    expect(letterRefusal(letterOf([onPage(PLAN, "x")]), [], "Wren", 0)).toBe('Wren does not show a page "plan" now: it shows no page')
  })

  test("an html page takes comments on the page as a whole only", () => {
    expect(refusalOf([onWords(NOTES, "Notes", "Rename")], 0)).toBe('"notes" is an html page, whose frame runs no script, so a comment on it is on the page as a whole')
  })

  test("a blank body and one past 4,000 characters are refused", () => {
    expect(refusalOf([onPage(PLAN, "  ")], 0)).toBe("a comment says something: its body is blank")
    expect(refusalOf([onPage(PLAN, "x".repeat(BODY_CHARS + 1))], 0)).toBe(`a comment holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`)
    expect(refusalOf([onPage(PLAN, "x".repeat(BODY_CHARS))], 0)).toBeNull()
  })

  test("an element is named by a selector of at most 1,024 characters, with a quote of at most 300", () => {
    expect(refusalOf([{ ...onWords(PLAN, "x", "y"), on: { kind: "element", selector: " ", quote: "x" } }], 0)).toBe("a comment on an element names it: its selector is blank")
    expect(refusalOf([{ ...onWords(PLAN, "x", "y"), on: { kind: "element", selector: "p".repeat(1025), quote: "x" } }], 0)).toBe("an element's selector holds at most 1024 characters, and this one holds 1025")
    expect(refusalOf([onWords(PLAN, "q".repeat(301), "y")], 0)).toBe("a comment quotes at most 300 characters, and this one quotes 301")
  })

  test("a letter that would leave its Tendy holding more than 200 threads is refused", () => {
    expect(refusalOf([onPage(PLAN, "a"), onPage(PLAN, "b")], THREADS_KEPT - 1)).toBe(`Wren holds ${THREADS_KEPT - 1} comment threads, and a Tendy holds at most ${THREADS_KEPT}, so 2 more do not fit`)
  })
})

describe("the letter a Tendy is mailed", () => {
  test("one comment: the page by its name, the thread id, the words it is on and the body, and how to answer and close it", () => {
    expect(letterWords([threadOf("th-1", onWords(PLAN, "41 refunds", "Is this today's number?"))])).toBe(
      [
        'The person left a comment on your page "plan".',
        "",
        'Thread th-1, on the words "41 refunds":',
        "Is this today's number?",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    )
  })

  test("several comments on one page are counted, and a comment on the page as a whole says so", () => {
    expect(letterWords([threadOf("th-1", onWords(PLAN, "41 refunds", "Split by day.")), threadOf("th-2", onPage(PLAN, "Shorter, please."))])).toBe(
      [
        'The person left 2 comments on your page "plan".',
        "",
        'Thread th-1, on the words "41 refunds":',
        "Split by day.",
        "",
        "Thread th-2, on the page as a whole:",
        "Shorter, please.",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    )
  })

  test("comments on two pages name each page, and an element with no quote is named by its selector", () => {
    expect(letterWords([threadOf("th-1", onWords(PLAN, "", "This chart")), threadOf("th-2", onPage(NOTES, "Old")), threadOf("th-3", onPage(PLAN, "Fine"))])).toBe(
      [
        'The person left 3 comments: 2 on your page "plan" and 1 on your page "notes".',
        "",
        'Thread th-1, on "plan", on the element p:nth-of-type(2):',
        "This chart",
        "",
        'Thread th-2, on "notes", on the page as a whole:',
        "Old",
        "",
        'Thread th-3, on "plan", on the page as a whole:',
        "Fine",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    )
  })

  test("the person's reply recalls the thread's first 160 characters", () => {
    const long = threadOf("th-1", onPage(PLAN, `${"a".repeat(170)}`))
    expect(replyWords(threadOf("th-1", onPage(PLAN, "Is this today's number?")), "Yes, split it by day.")).toBe(
      ['The person replied on thread th-1 of your page "plan", which began: "Is this today\'s number?"', "", "Yes, split it by day.", "", "Answer with board.reply, or close it with board.resolve, by its thread id."].join("\n"),
    )
    expect(replyWords(long, "x").split("\n")[0]).toBe(`The person replied on thread th-1 of your page "plan", which began: "${"a".repeat(160)}…"`)
  })
})

describe("what a reply may be", () => {
  const open = threadOf("th-1", onPage(PLAN, "Is this right?"))

  test("a reply on an open thread with room goes", () => {
    expect(replyRefusal(open, "Yes.")).toBeNull()
  })

  test("a blank reply and one past 4,000 characters are refused", () => {
    expect(replyRefusal(open, "")).toBe("a reply says something: its body is blank")
    expect(replyRefusal(open, "x".repeat(BODY_CHARS + 1))).toBe(`a reply holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`)
  })

  test("a reply on a resolved thread is refused saying to reopen it", () => {
    expect(replyRefusal({ ...open, resolved: { by: { kind: "person" }, at: open.at } }, "One more thing")).toBe("thread th-1 is resolved: reopen it to reply on it")
  })

  test("a thread holds 50 replies, and the 51st is refused", () => {
    const full = { ...open, replies: Array.from({ length: REPLIES_KEPT }, () => ({ from: { kind: "person" } as const, body: "again", at: open.at })) }
    expect(replyRefusal({ ...full, replies: full.replies.slice(1) }, "last")).toBeNull()
    expect(replyRefusal(full, "too many")).toBe(`thread th-1 holds ${REPLIES_KEPT} replies, the most a thread holds`)
  })
})

describe("the comment procedures", () => {
  test("a send carries the key the page minted, and a blank key is refused", () => {
    const letter = letterOf([onPage(PLAN, "x")])
    expect(decodeWith(PROCEDURES["comments.send"].input, { letter, key: "draft-7" }).kind).toBe("decoded")
    expect(decodeWith(PROCEDURES["comments.send"].input, { letter, key: " " }).kind).toBe("refused")
    expect(decodeWith(PROCEDURES["comments.send"].input, { letter }).kind).toBe("refused")
  })

  test("resolve says which way, and the threads are read from the data, not asked for", () => {
    expect(decodeWith(PROCEDURES["comments.resolve"].input, { thread: "th-1", resolved: false }).kind).toBe("decoded")
    expect(decodeWith(PROCEDURES["comments.resolve"].input, { thread: "th-1" }).kind).toBe("refused")
    expect(Object.keys(PROCEDURES).filter((name) => name.startsWith("comments."))).toEqual(["comments.send", "comments.reply", "comments.resolve"])
  })
})
