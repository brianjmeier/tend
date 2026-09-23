import { expectKeys, type Refuse } from "../../protocol/src/decode"
import type { BoardPoint, BoardRecord, BoardSelector } from "./board-geometry"

/**
 * Board comments: what a person says about a shape — or about one element
 * inside an HTML shape — kept with the board it was said on.
 *
 * A comment is words pinned to geometry, and nothing else. Tend never reads
 * what one means; it keeps who said it, where, about which revision of the
 * drawing, and where it is in its life:
 *
 * - `draft` — the person's own, unsent words. A draft rides the board to
 *   every device the person holds (so a comment started on the iPad is on
 *   the desk), and to nothing else: no agent-readable read, CLI read or
 *   catalogue answer ever carries one (`withoutDraftComments`).
 * - `sent` — delivered to one session, in one batch, as one message. From
 *   here the thread is open: the recipient and the person reply under it.
 * - `resolved` — closed by either hand; it stays, behind a filter.
 *
 * Comments never move the drawing's `revision`: that number says which
 * geometry a comment (and an optimistic patch) was made against, so a reply
 * landing must not look like the drawing moved on.
 *
 * Pure and shared, like the geometry: the state document's boot decoder, the
 * daemon-to-daemon channel and the renderer's stream decoder all read
 * comments through `decodeBoardComments`, each with its own `refuse`.
 */

export const BOARD_COMMENT_STATES = Object.freeze(["draft", "sent", "resolved"] as const)
export type BoardCommentState = (typeof BOARD_COMMENT_STATES)[number]

/** Who wrote a comment or a reply: the person, a conversation, or a context
 *  — the same three hands a board's selection names. */
export type BoardCommentAuthor = BoardSelector

/** A shape's bounding box, in board coordinates. */
export type BoardCommentBox = { x: number; y: number; w: number; h: number }

/** One element inside an HTML shape, as the person picked it: a selector
 *  that finds it in the shape's document, the words it showed, and — when
 *  the picking hand measured it — the element's box at that moment, in the
 *  document's own px from the shape's top-left corner (the frame the
 *  pressed point, `at` minus the shape's `box`, is in). A renderer keeps the
 *  pin at the same place inside the element as the page scrolls or the
 *  element moves; without the box it keeps the pressed point, clamped to
 *  the element. */
export type BoardCommentElement = { selector: string; text: string; box?: BoardCommentBox }

/** What a comment is about, and where on the board it was made. `at` is the
 *  board point the person pressed; `box` is the shape's bounds at that
 *  moment (absent for a shape without a box — an arrow, a line, a path), so
 *  a renderer can keep the pin at the same place on a shape that has since
 *  moved or been resized. */
export type BoardCommentTarget = {
  shape: string
  element?: BoardCommentElement
  at: BoardPoint
  box?: BoardCommentBox
}

export type BoardCommentReply = { author: BoardCommentAuthor; body: string; at: string }

export type BoardComment = {
  id: string
  target: BoardCommentTarget
  author: BoardCommentAuthor
  body: string
  state: BoardCommentState
  /** The drawing's revision when the comment was made — the geometry the
   *  person was looking at. */
  revision: number
  createdAt: string
  /** When the batch carrying it was sent, and to which session. Present
   *  exactly when the comment is no longer a draft. */
  sentAt?: string
  to?: string
  /** Who closed it, and when. Present exactly when it is resolved. */
  resolvedAt?: string
  resolvedBy?: BoardCommentAuthor
  /** The thread under it, oldest first. Absent is none; a draft has none. */
  replies?: BoardCommentReply[]
}

/** A point pressed on one box, carried to the same relative place on
 *  another — the shape as it was then, the shape as it stands now. With
 *  either box absent, or the first without area, the point stands as it is. */
export const carryPoint = (at: BoardPoint, then: BoardCommentBox | undefined, now: BoardCommentBox | undefined): BoardPoint => {
  if (then === undefined || now === undefined || !(then.w > 0 && then.h > 0)) return { x: at.x, y: at.y }
  return { x: now.x + ((at.x - then.x) / then.w) * now.w, y: now.y + ((at.y - then.y) / then.h) * now.h }
}

/* The bounds. Comments are conversation someone reads, not a log: over any
   of these the write refuses speakably rather than dropping a word. */
export const BOARD_MAX_COMMENTS = 200
export const BOARD_COMMENT_MAX_CHARS = 4_000
export const BOARD_COMMENT_MAX_REPLIES = 50
export const BOARD_COMMENT_MAX_SELECTOR_CHARS = 1_024
export const BOARD_COMMENT_MAX_QUOTE_CHARS = 300
export const BOARD_COMMENT_MAX_ID_CHARS = 64
/** Every comment on one board, serialized — its own budget beside the
 *  drawing's, so a long thread never refuses a stroke. */
export const BOARD_COMMENTS_MAX_BYTES = 256 * 1024

const encoder = new TextEncoder()

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/

const expectFinite = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) refuse(`${where} must be a finite number`)
  return value
}

const expectId = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) refuse(`${where} must be a non-empty string`)
  if (value.length > BOARD_COMMENT_MAX_ID_CHARS) {
    refuse(`${where} must be at most ${BOARD_COMMENT_MAX_ID_CHARS} characters`)
  }
  return value
}

const expectBody = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.trim().length === 0) refuse(`${where} must be non-empty text`)
  if (value.length > BOARD_COMMENT_MAX_CHARS) {
    refuse(`${where} must be at most ${BOARD_COMMENT_MAX_CHARS} characters`)
  }
  return value
}

const expectInstant = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || !ISO_INSTANT.test(value)) refuse(`${where} must be an ISO instant`)
  return value
}

export const decodeBoardCommentAuthor = (value: unknown, where: string, refuse: Refuse): BoardCommentAuthor => {
  if (value === "user") return "user"
  if (!isRecord(value)) refuse(`${where} must be "user", {session} or {context}`)
  if (Object.hasOwn(value, "context")) {
    expectKeys(value, ["context"], [], where, refuse)
    return { context: expectId(value.context, `${where}.context`, refuse) }
  }
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
}

const decodeBox = (value: unknown, where: string, refuse: Refuse): BoardCommentBox => {
  if (!isRecord(value)) refuse(`${where} must be a box`)
  expectKeys(value, ["x", "y", "w", "h"], [], where, refuse)
  return {
    x: expectFinite(value.x, `${where}.x`, refuse),
    y: expectFinite(value.y, `${where}.y`, refuse),
    w: expectFinite(value.w, `${where}.w`, refuse),
    h: expectFinite(value.h, `${where}.h`, refuse),
  }
}

export const decodeBoardCommentElement = (value: unknown, where: string, refuse: Refuse): BoardCommentElement => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["selector", "text"], ["box"], where, refuse)
  const selector = value.selector
  if (typeof selector !== "string" || selector.trim().length === 0) refuse(`${where}.selector must be a non-empty string`)
  if (selector.length > BOARD_COMMENT_MAX_SELECTOR_CHARS) {
    refuse(`${where}.selector must be at most ${BOARD_COMMENT_MAX_SELECTOR_CHARS} characters`)
  }
  /* A selector that ends in a combinator names nothing (`html > `): no
     document could find its element, so no comment is made on it. */
  if (/[>+~]\s*$/.test(selector)) refuse(`${where}.selector must not end in a combinator`)
  const text = value.text
  if (typeof text !== "string") refuse(`${where}.text must be a string`)
  if (text.length > BOARD_COMMENT_MAX_QUOTE_CHARS) {
    refuse(`${where}.text must be at most ${BOARD_COMMENT_MAX_QUOTE_CHARS} characters`)
  }
  return { selector, text, ...(Object.hasOwn(value, "box") ? { box: decodeBox(value.box, `${where}.box`, refuse) } : {}) }
}

export const decodeBoardCommentPoint = (value: unknown, where: string, refuse: Refuse): BoardPoint => {
  if (!isRecord(value)) refuse(`${where} must be a point`)
  expectKeys(value, ["x", "y"], [], where, refuse)
  return { x: expectFinite(value.x, `${where}.x`, refuse), y: expectFinite(value.y, `${where}.y`, refuse) }
}

const decodeTarget = (value: unknown, where: string, refuse: Refuse): BoardCommentTarget => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["shape", "at"], ["element", "box"], where, refuse)
  return {
    shape: expectId(value.shape, `${where}.shape`, refuse),
    ...(Object.hasOwn(value, "element")
      ? { element: decodeBoardCommentElement(value.element, `${where}.element`, refuse) }
      : {}),
    at: decodeBoardCommentPoint(value.at, `${where}.at`, refuse),
    ...(Object.hasOwn(value, "box") ? { box: decodeBox(value.box, `${where}.box`, refuse) } : {}),
  }
}

const decodeReply = (value: unknown, where: string, refuse: Refuse): BoardCommentReply => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["author", "body", "at"], [], where, refuse)
  return {
    author: decodeBoardCommentAuthor(value.author, `${where}.author`, refuse),
    body: expectBody(value.body, `${where}.body`, refuse),
    at: expectInstant(value.at, `${where}.at`, refuse),
  }
}

/** One comment, whole and exact for its state: a draft carries nothing of a
 *  send, a sent comment carries its send and no resolution, a resolved one
 *  carries both. */
export const decodeBoardComment = (value: unknown, where: string, refuse: Refuse): BoardComment => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const state = value.state
  if (typeof state !== "string" || !(BOARD_COMMENT_STATES as readonly string[]).includes(state)) {
    refuse(`${where}.state must be one of ${BOARD_COMMENT_STATES.join(", ")}`)
  }
  const common = ["id", "target", "author", "body", "state", "revision", "createdAt"]
  const sent = ["sentAt", "to"]
  const resolved = ["resolvedAt", "resolvedBy"]
  if (state === "draft") expectKeys(value, common, [], where, refuse)
  else if (state === "sent") expectKeys(value, [...common, ...sent], ["replies"], where, refuse)
  else expectKeys(value, [...common, ...sent, ...resolved], ["replies"], where, refuse)
  const revision = value.revision
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    refuse(`${where}.revision must be a non-negative integer`)
  }
  const comment: BoardComment = {
    id: expectId(value.id, `${where}.id`, refuse),
    target: decodeTarget(value.target, `${where}.target`, refuse),
    author: decodeBoardCommentAuthor(value.author, `${where}.author`, refuse),
    body: expectBody(value.body, `${where}.body`, refuse),
    state: state as BoardCommentState,
    revision,
    createdAt: expectInstant(value.createdAt, `${where}.createdAt`, refuse),
  }
  if (state === "draft") return comment
  comment.sentAt = expectInstant(value.sentAt, `${where}.sentAt`, refuse)
  comment.to = expectId(value.to, `${where}.to`, refuse)
  if (state === "resolved") {
    comment.resolvedAt = expectInstant(value.resolvedAt, `${where}.resolvedAt`, refuse)
    comment.resolvedBy = decodeBoardCommentAuthor(value.resolvedBy, `${where}.resolvedBy`, refuse)
  }
  if (Object.hasOwn(value, "replies")) {
    const replies = value.replies
    if (!Array.isArray(replies) || replies.length === 0) refuse(`${where}.replies must be a non-empty array`)
    if (replies.length > BOARD_COMMENT_MAX_REPLIES) {
      refuse(`${where}.replies must hold at most ${BOARD_COMMENT_MAX_REPLIES} replies`)
    }
    comment.replies = replies.map((reply, index) => decodeReply(reply, `${where}.replies[${index}]`, refuse))
  }
  return comment
}

/** A board's comments. Absent upstream means none; here an empty list is
 *  refused so "no comments" has exactly one spelling. */
export const decodeBoardComments = (value: unknown, where: string, refuse: Refuse): BoardComment[] => {
  if (!Array.isArray(value) || value.length === 0) refuse(`${where} must be a non-empty array`)
  if (value.length > BOARD_MAX_COMMENTS) refuse(`${where} must hold at most ${BOARD_MAX_COMMENTS} comments`)
  const comments = value.map((entry, index) => decodeBoardComment(entry, `${where}[${index}]`, refuse))
  const ids = new Set<string>()
  for (const comment of comments) {
    if (ids.has(comment.id)) refuse(`${where} repeats the id "${comment.id}"`)
    ids.add(comment.id)
  }
  return comments
}

const cloneAuthor = (author: BoardCommentAuthor): BoardCommentAuthor =>
  author === "user" ? "user" : "context" in author ? { context: author.context } : { session: author.session }

export const cloneBoardComment = (comment: BoardComment): BoardComment => ({
  ...comment,
  target: {
    shape: comment.target.shape,
    ...(comment.target.element === undefined
      ? {}
      : { element: { ...comment.target.element, ...(comment.target.element.box === undefined ? {} : { box: { ...comment.target.element.box } }) } }),
    at: { x: comment.target.at.x, y: comment.target.at.y },
    ...(comment.target.box === undefined ? {} : { box: { ...comment.target.box } }),
  },
  author: cloneAuthor(comment.author),
  ...(comment.resolvedBy === undefined ? {} : { resolvedBy: cloneAuthor(comment.resolvedBy) }),
  ...(comment.replies === undefined
    ? {}
    : { replies: comment.replies.map((reply) => ({ ...reply, author: cloneAuthor(reply.author) })) }),
})

/** The serialized size of a board's comments, against BOARD_COMMENTS_MAX_BYTES. */
export const boardCommentBytes = (comments: readonly BoardComment[] | undefined): number =>
  comments === undefined ? 0 : encoder.encode(JSON.stringify(comments)).length

/** A board as every hand but the person's sees it: no draft. Hands back the
 *  same board when it holds none, so an unchanged board costs nothing. */
export const withoutDraftComments = (board: BoardRecord): BoardRecord => {
  const comments = board.comments
  if (comments === undefined || !comments.some((comment) => comment.state === "draft")) return board
  const { comments: _all, ...rest } = board
  const kept = comments.filter((comment) => comment.state !== "draft")
  return kept.length === 0 ? rest : { ...rest, comments: kept }
}

/** The drawing alone: the board without its comments — what `board.read`
 *  answers and what the drawing's byte bound measures. */
export const boardDrawing = (board: BoardRecord): BoardRecord => {
  if (board.comments === undefined) return board
  const { comments: _comments, ...drawing } = board
  return drawing
}
