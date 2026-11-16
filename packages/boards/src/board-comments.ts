import { expectKeys, type Refuse } from "../../protocol/src/decode"
import type { BoardPoint, BoardRecord, BoardSelector } from "./board-geometry"


export const BOARD_COMMENT_STATES = Object.freeze(["draft", "sent", "resolved"] as const)
export type BoardCommentState = (typeof BOARD_COMMENT_STATES)[number]

export type BoardCommentAuthor = BoardSelector

export type BoardCommentBox = { x: number; y: number; w: number; h: number }

export type BoardCommentElement = { selector: string; text: string; box?: BoardCommentBox }

export type BoardCommentTarget = {
  shape: string
  element?: BoardCommentElement
  at: BoardPoint
  box?: BoardCommentBox
}

export type BoardCommentReply = { author: BoardCommentAuthor; body: string; at: string }

type CommentData = {
  id: string
  target: BoardCommentTarget
  author: BoardCommentAuthor
  body: string
  state: BoardCommentState
  revision: number
  createdAt: string
  sentAt?: string
  to?: string
  resolvedAt?: string
  resolvedBy?: BoardCommentAuthor
  replies?: BoardCommentReply[]
}

export type BoardCommentChange =
  | { edited?: never; marked?: never }
  | { edited: { selector: string; before: string; after: string }; marked?: never }
  | { marked: { shape: string; selector: string; text: string }; edited?: never }

export type BoardComment = CommentData & BoardCommentChange

export const carryPoint = (at: BoardPoint, then: BoardCommentBox | undefined, now: BoardCommentBox | undefined): BoardPoint => {
  if (then === undefined || now === undefined || !(then.w > 0 && then.h > 0)) return { x: at.x, y: at.y }
  return { x: now.x + ((at.x - then.x) / then.w) * now.w, y: now.y + ((at.y - then.y) / then.h) * now.h }
}

export const BOARD_COMMENTS_MAX_PER_SEND = 200
export const BOARD_COMMENT_MAX_CHARS = 4_000
export const BOARD_COMMENT_MAX_REPLIES = 50
export const BOARD_COMMENT_MAX_SELECTOR_CHARS = 1_024
export const BOARD_COMMENT_MAX_QUOTE_CHARS = 300
export const BOARD_COMMENT_MAX_ID_CHARS = 64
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
  if (!isRecord(value)) refuse(`${where} must be "user", {session} or {station}`)
  if (Object.hasOwn(value, "station")) {
    expectKeys(value, ["station"], [], where, refuse)
    return { station: expectId(value.station, `${where}.station`, refuse) }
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

const decodeChange = (value: Record<string, unknown>, where: string, refuse: Refuse): BoardCommentChange => {
  if (Object.hasOwn(value, "edited") && Object.hasOwn(value, "marked")) refuse(`${where} carries one edit or mark`)
  if (Object.hasOwn(value, "edited")) {
    const edit = value.edited
    if (!isRecord(edit)) refuse(`${where}.edited must be an edit`)
    expectKeys(edit, ["selector", "before", "after"], [], `${where}.edited`, refuse)
    const selector = decodeBoardCommentElement({ selector: edit.selector, text: "" }, `${where}.edited`, refuse).selector
    if (typeof edit.before !== "string" || typeof edit.after !== "string" || edit.before.length > BOARD_COMMENT_MAX_CHARS || edit.after.length > BOARD_COMMENT_MAX_CHARS) refuse(`${where}.edited must carry before and after labels of at most ${BOARD_COMMENT_MAX_CHARS} characters`)
    return { edited: { selector, before: edit.before, after: edit.after } }
  }
  if (Object.hasOwn(value, "marked")) {
    const mark = value.marked
    if (!isRecord(mark)) refuse(`${where}.marked must be a mark`)
    expectKeys(mark, ["shape", "selector", "text"], [], `${where}.marked`, refuse)
    const element = decodeBoardCommentElement({ selector: mark.selector, text: mark.text }, `${where}.marked`, refuse)
    return { marked: { shape: expectId(mark.shape, `${where}.marked.shape`, refuse), selector: element.selector, text: element.text } }
  }
  return {}
}

export const decodeBoardComment = (value: unknown, where: string, refuse: Refuse): BoardComment => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const state = value.state
  if (typeof state !== "string" || !(BOARD_COMMENT_STATES as readonly string[]).includes(state)) {
    refuse(`${where}.state must be one of ${BOARD_COMMENT_STATES.join(", ")}`)
  }
  const common = ["id", "target", "author", "body", "state", "revision", "createdAt"]
  const change = ["edited", "marked"]
  const sent = ["sentAt", "to"]
  const resolved = ["resolvedAt", "resolvedBy"]
  if (state === "draft") expectKeys(value, common, change, where, refuse)
  else if (state === "sent") expectKeys(value, [...common, ...sent], ["replies", ...change], where, refuse)
  else expectKeys(value, [...common, ...sent, ...resolved], ["replies", ...change], where, refuse)
  const revision = value.revision
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    refuse(`${where}.revision must be a non-negative integer`)
  }
  const comment: BoardComment = {
    ...decodeChange(value, where, refuse),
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

export const decodeBoardComments = (value: unknown, where: string, refuse: Refuse): BoardComment[] => {
  if (!Array.isArray(value) || value.length === 0) refuse(`${where} must be a non-empty array`)
  const comments = value.map((entry, index) => decodeBoardComment(entry, `${where}[${index}]`, refuse))
  const ids = new Set<string>()
  for (const comment of comments) {
    if (ids.has(comment.id)) refuse(`${where} repeats the id "${comment.id}"`)
    ids.add(comment.id)
  }
  return comments
}

const cloneAuthor = (author: BoardCommentAuthor): BoardCommentAuthor => {
  if (author === "user") return "user"
  if ("station" in author) return { station: author.station }
  return { session: author.session }
}

const cloneChange = (comment: BoardComment): BoardCommentChange => {
  if (comment.edited !== undefined) return { edited: { ...comment.edited } }
  if (comment.marked !== undefined) return { marked: { ...comment.marked } }
  return {}
}

export const cloneBoardComment = (comment: BoardComment): BoardComment => {
  const { edited: _edited, marked: _marked, ...data } = comment
  return {
  ...data,
  ...cloneChange(comment),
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
  }
}

export const boardCommentBytes = (comments: readonly BoardComment[] | undefined): number =>
  comments === undefined ? 0 : encoder.encode(JSON.stringify(comments)).length

export type BoardCommentHistory = Record<string, BoardComment[]>

export const decodeBoardCommentHistory = (value: unknown, where: string, refuse: Refuse): BoardCommentHistory => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  return Object.fromEntries(
    Object.entries(value).map(([boardId, comments]) => [boardId, decodeBoardComments(comments, `${where}.${boardId}`, refuse)]),
  )
}

export const cloneBoardCommentHistory = (history: BoardCommentHistory): BoardCommentHistory =>
  Object.fromEntries(Object.entries(history).map(([boardId, comments]) => [boardId, comments.map(cloneBoardComment)]))

export type AgedBoardComments = { readonly live: BoardComment[]; readonly aged: BoardComment[]; readonly bytes: number }

const byResolvedAt = (left: BoardComment, right: BoardComment): number =>
  (left.resolvedAt ?? "").localeCompare(right.resolvedAt ?? "")

export const ageBoardComments = (comments: readonly BoardComment[]): AgedBoardComments => {
  let bytes = boardCommentBytes(comments)
  const aged = new Set<BoardComment>()
  for (const comment of comments.filter((candidate) => candidate.state === "resolved").sort(byResolvedAt)) {
    if (bytes <= BOARD_COMMENTS_MAX_BYTES) break
    aged.add(comment)
    bytes -= encoder.encode(JSON.stringify(comment)).length + 1
  }
  return {
    live: comments.filter((comment) => !aged.has(comment)),
    aged: [...aged],
    bytes,
  }
}

export const clearResolvedComments = (comments: readonly BoardComment[]): { live: BoardComment[]; cleared: BoardComment[] } => ({
  live: comments.filter((comment) => comment.state !== "resolved"),
  cleared: comments.filter((comment) => comment.state === "resolved").sort(byResolvedAt),
})

export const withoutDraftComments = (board: BoardRecord): BoardRecord => {
  const comments = board.comments
  if (comments === undefined || !comments.some((comment) => comment.state === "draft")) return board
  const { comments: _all, ...rest } = board
  const kept = comments.filter((comment) => comment.state !== "draft")
  return kept.length === 0 ? rest : { ...rest, comments: kept }
}

export const boardDrawing = (board: BoardRecord): BoardRecord => {
  if (board.comments === undefined) return board
  const { comments: _comments, ...drawing } = board
  return drawing
}
