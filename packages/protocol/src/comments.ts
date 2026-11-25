import { at, list, nullable, real, struct, text, union, type At } from "./decode"
import { hand, type Hand } from "./answer"
import { PageId, RegionId, TendyId, ThreadId } from "./ids"
import type { PageBody } from "./view"

export type Point = { readonly x: number; readonly y: number }

const point = struct<Point>({ x: real, y: real })

export type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

const rect = struct<Rect>({ x: real, y: real, w: real, h: real })

export type Mark =
  | { readonly kind: "arrow"; readonly from: Point; readonly to: Point }
  | { readonly kind: "line"; readonly from: Point; readonly to: Point }
  | { readonly kind: "ring"; readonly rect: Rect }
  | { readonly kind: "path"; readonly points: readonly Point[] }

export const mark = union<Mark>({
  arrow: { from: point, to: point },
  line: { from: point, to: point },
  ring: { rect },
  path: { points: list(point) },
})

export type On = { readonly kind: "page" } | { readonly kind: "element"; readonly selector: string; readonly quote: string }

export const on = union<On>({ page: {}, element: { selector: text, quote: text } })

export type Reply = { readonly from: Hand; readonly body: string; readonly at: At }

export const reply = struct<Reply>({ from: hand, body: text, at })

export type Resolved = { readonly by: Hand; readonly at: At }

export const resolved = struct<Resolved>({ by: hand, at })

export type Thread = {
  readonly id: ThreadId
  readonly tendy: TendyId
  readonly page: PageId
  readonly on: On
  readonly body: string
  readonly at: At
  readonly replies: readonly Reply[]
  readonly resolved: Resolved | null
  readonly mark: Mark | null
}

export const thread = struct<Thread>({
  id: ThreadId,
  tendy: TendyId,
  page: PageId,
  on,
  body: text,
  at,
  replies: list(reply),
  resolved: nullable(resolved),
  mark: nullable(mark),
})

export type ThreadAbout = { readonly id: ThreadId; readonly page: PageId; readonly on: On; readonly body: string }

const threadAbout = struct<ThreadAbout>({ id: ThreadId, page: PageId, on, body: text })

export type MailAbout =
  | { readonly kind: "nothing" }
  | { readonly kind: "comments"; readonly threads: readonly ThreadAbout[] }
  | { readonly kind: "reply"; readonly thread: ThreadAbout; readonly reply: string }
  | { readonly kind: "page"; readonly page: PageId; readonly region: RegionId }

export const mailAbout = union<MailAbout>({ nothing: {}, comments: { threads: list(threadAbout) }, reply: { thread: threadAbout, reply: text }, page: { page: PageId, region: RegionId } })

export const ABOUT_NOTHING: MailAbout = { kind: "nothing" }

export const threadAboutOf = (one: Thread): ThreadAbout => ({ id: one.id, page: one.page, on: one.on, body: one.body })

export type NewComment = { readonly page: PageId; readonly on: On; readonly body: string; readonly mark: Mark | null }

const newComment = struct<NewComment>({ page: PageId, on, body: text, mark: nullable(mark) })

export type Letter = { readonly kind: "comments"; readonly to: TendyId; readonly comments: readonly NewComment[] }

export const letter = union<Letter>({ comments: { to: TendyId, comments: list(newComment) } })

export const BODY_CHARS = 4_000

export const REPLIES_KEPT = 50

export const THREADS_KEPT = 200

export const SELECTOR_CHARS = 1_024

export const QUOTE_CHARS = 300

const RECALL_CHARS = 160

export type HeldPage = { readonly page: PageId; readonly kind: PageBody["kind"] }

const quoted = (names: readonly string[]): string => {
  const each = names.map((name) => `"${name}"`)
  return each.length < 2 ? each.join("") : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`
}

const bodyRefusal = (what: string, body: string): string | null => {
  if (body.trim() === "") return `${what} says something: its body is blank`
  return body.length > BODY_CHARS ? `${what} holds at most ${BODY_CHARS} characters, and this one holds ${body.length}` : null
}

const onRefusal = (comment: NewComment, page: HeldPage): string | null => {
  if (comment.on.kind === "page") return null
  if (page.kind === "html") return `"${page.page}" is an html page, whose frame runs no script, so a comment on it is on the page as a whole`
  const { selector, quote } = comment.on
  if (selector.trim() === "") return "a comment on an element names it: its selector is blank"
  if (selector.length > SELECTOR_CHARS) return `an element's selector holds at most ${SELECTOR_CHARS} characters, and this one holds ${selector.length}`
  return quote.length > QUOTE_CHARS ? `a comment quotes at most ${QUOTE_CHARS} characters, and this one quotes ${quote.length}` : null
}

const commentRefusal = (comment: NewComment, held: readonly HeldPage[], name: string): string | null => {
  const page = held.find((one) => one.page === comment.page)
  if (page === undefined) return `${name} does not show a page "${comment.page}" now: it shows ${held.length === 0 ? "no page" : quoted(held.map((one) => one.page))}`
  return onRefusal(comment, page) ?? bodyRefusal("a comment", comment.body)
}

export const EMPTY_LETTER = "a letter of comments holds at least one comment"

export const letterRefusal = (sent: Letter, held: readonly HeldPage[], name: string, holding: number): string | null => {
  if (sent.comments.length === 0) return EMPTY_LETTER
  const wrong = sent.comments.map((comment) => commentRefusal(comment, held, name)).find((why) => why !== null)
  if (wrong !== undefined) return wrong
  const more = sent.comments.length
  return holding + more > THREADS_KEPT ? `${name} holds ${holding} comment threads, and a Tendy holds at most ${THREADS_KEPT}, so ${more} more do not fit` : null
}

export const replyRefusal = (on: Thread, body: string): string | null => {
  const wrong = bodyRefusal("a reply", body)
  if (wrong !== null) return wrong
  if (on.resolved !== null) return `thread ${on.id} is resolved: reopen it to reply on it`
  return on.replies.length >= REPLIES_KEPT ? `thread ${on.id} holds ${REPLIES_KEPT} replies, the most a thread holds` : null
}

export const onWords = (one: On): string => {
  if (one.kind === "page") return "the page as a whole"
  return one.quote.trim() === "" ? `the element ${one.selector}` : `the words "${one.quote}"`
}

const whereOn = (one: On): string => `on ${onWords(one)}`

const counted = (n: number): string => (n === 1 ? "a comment" : `${n} comments`)

const ANSWERING = "Answer a comment with board.reply and close it with board.resolve, each by its thread id."

export const letterWords = (threads: readonly Thread[]): string => {
  const pages = [...new Set(threads.map((one) => one.page))]
  const many = pages.length > 1
  const head = many
    ? `The person left ${threads.length} comments: ${pages
        .map((page) => `${threads.filter((one) => one.page === page).length} on your page "${page}"`)
        .join(" and ")}.`
    : `The person left ${counted(threads.length)} on your page "${pages[0]}".`
  const entries = threads.map((one) => `Thread ${one.id}, ${many ? `on "${one.page}", ` : ""}${whereOn(one.on)}:\n${one.body}`)
  return [head, ...entries, ANSWERING].join("\n\n")
}

const recall = (body: string): string => (body.length > RECALL_CHARS ? `${body.slice(0, RECALL_CHARS)}…` : body)

export const replyWords = (on: Thread, body: string): string =>
  [`The person replied on thread ${on.id} of your page "${on.page}", which began: "${recall(on.body)}"`, body, "Answer with board.reply, or close it with board.resolve, by its thread id."].join("\n\n")
