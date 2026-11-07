import type { BoardComment } from "../../boards/src/board-comments"
import type { BoardRecord } from "../../boards/src/board-geometry"
import { TEND_BOARD_COMMENTS_HEADER } from "../../tend/src/agent-guidance"
import type { BoardOwnerRef } from "../../tend/src/index"

/** The board a comment letter is about, as the daemon named it. */
export type CommentBoard = {
  readonly id: string
  readonly name: string | null
  readonly holder: { readonly kind: "session" | "station"; readonly id: string }
  readonly revision: number
}

/** One comment a letter carries: where on the board it points, and its words. */
export type LetterComment = {
  readonly id: string
  readonly shape: string
  readonly element: { readonly selector: string; readonly text: string } | null
  readonly body: string
}

/** What a board-comment letter says: a batch of the person's comments, or
 *  the person's reply under one comment (whose recalled words are its body). */
export type CommentLetter =
  | { readonly kind: "board-comments"; readonly board: CommentBoard; readonly comments: readonly LetterComment[] }
  | { readonly kind: "board-reply"; readonly board: CommentBoard; readonly comment: LetterComment; readonly body: string }

const quoted = (text: string): string => JSON.stringify(text)

const holderWords = (owner: BoardOwnerRef): { address: BoardOwnerRef; holder: string } =>
  "station" in owner
    ? { address: { station: owner.station }, holder: `station ${owner.station}` }
    : { address: { session: owner.session }, holder: `session ${owner.session}` }

const shapeKindOf = (board: BoardRecord, shapeId: string): string =>
  board.shapes.find((candidate) => candidate.id === shapeId)?.kind ?? "removed"

const REPLY_RECALL_CHARS = 160
const recalled = (body: string): string => {
  const line = body.replace(/\s+/g, " ").trim()
  return line.length <= REPLY_RECALL_CHARS ? line : `${line.slice(0, REPLY_RECALL_CHARS - 1)}…`
}

/** The letter Tend mails a session for a batch of the person's comments on
 *  one board; `readCommentLetter` reads it back. */
export const commentBatchMessage = (options: {
  readonly owner: BoardOwnerRef
  readonly boardId: string
  readonly board: BoardRecord
  readonly comments: readonly BoardComment[]
}): string => {
  const { owner, boardId, board, comments } = options
  const { address, holder } = holderWords(owner)
  const named = board.name === undefined || board.name === "" ? "" : ` (${quoted(board.name)})`
  const count = `${comments.length} comment${comments.length === 1 ? "" : "s"}`
  const call = JSON.stringify({ ...address, board: boardId, comment: "<id>" })
  const lines = [
    `${TEND_BOARD_COMMENTS_HEADER} ${count} on board ${quoted(boardId)}${named} of ${holder}; the drawing is at revision ${board.revision}.`,
    `Reply or resolve each by its id: board.comments.reply / board.comments.resolve with ${call}.`,
  ]
  comments.forEach((comment, index) => {
    const entry = [`${index + 1}. ${comment.id} · shape ${quoted(comment.target.shape)} (${shapeKindOf(board, comment.target.shape)}) · made at revision ${comment.revision}`]
    const element = comment.target.element
    if (element !== undefined) {
      entry.push(`   element: ${element.selector}`)
      if (element.text !== "") entry.push(`   text: ${quoted(element.text)}`)
    }
    if (comment.edited !== undefined) entry.push(`   edited: ${JSON.stringify(comment.edited)}`)
    if (comment.marked !== undefined) entry.push(`   marked: ${JSON.stringify(comment.marked)}`)
    entry.push(...comment.body.split("\n").map((line) => `   ${line}`))
    lines.push(entry.join("\n"))
  })
  return lines.join("\n\n")
}

/** The letter Tend mails the session a comment went to when the person
 *  replies under it; `readCommentLetter` reads it back. */
export const commentReplyMessage = (options: {
  readonly owner: BoardOwnerRef
  readonly boardId: string
  readonly board: BoardRecord
  readonly comment: BoardComment
  readonly body: string
}): string => {
  const { owner, boardId, board, comment, body } = options
  const { address, holder } = holderWords(owner)
  const kind = shapeKindOf(board, comment.target.shape)
  const call = JSON.stringify({ ...address, board: boardId, comment: comment.id })
  const element = comment.target.element === undefined ? "" : ` · element: ${comment.target.element.selector}`
  return [
    `${TEND_BOARD_COMMENTS_HEADER} The person replied under comment ${comment.id} on board ${quoted(boardId)} of ${holder}; the drawing is at revision ${board.revision}.`,
    `Reply or resolve it by its id: board.comments.reply / board.comments.resolve with ${call}.`,
    [
      `${comment.id} · shape ${quoted(comment.target.shape)} (${kind})${element} · their comment: ${quoted(recalled(comment.body))}`,
      ...body.split("\n").map((line) => `   ${line}`),
    ].join("\n"),
  ].join("\n\n")
}

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"`
const HEAD = TEND_BOARD_COMMENTS_HEADER.replace(/[[\]]/g, "\\$&")
const HOLDER = String.raw`of (session|station) ([^;\s]+); the drawing is at revision (\d+)\.$`
const BATCH_HEAD = new RegExp(`^${HEAD} (\\d+) comments? on board (${QUOTED})(?: \\((${QUOTED})\\))? ${HOLDER}`)
const REPLY_HEAD = new RegExp(`^${HEAD} The person replied under comment (\\S+) on board (${QUOTED}) ${HOLDER}`)
const ENTRY_HEAD = new RegExp(`^\\d+\\. (\\S+) · shape (${QUOTED}) \\([^)]*\\) · made at revision \\d+$`)
const REPLY_TARGET = new RegExp(`^(\\S+) · shape (${QUOTED}) \\([^)]*\\)(?: · element: (.*?))? · their comment: (${QUOTED})$`)
const INDENT = "   "

const unquoted = (text: string): string => JSON.parse(text) as string

const boardOf = (id: string, name: string | undefined, holder: string, holderId: string, revision: string): CommentBoard => ({
  id: unquoted(id),
  name: name === undefined ? null : unquoted(name),
  holder: { kind: holder as "session" | "station", id: holderId },
  revision: Number(revision),
})

const bodyOf = (lines: readonly string[]): string => lines.map((line) => (line.startsWith(INDENT) ? line.slice(INDENT.length) : line.trim())).join("\n")

const field = (lines: string[], name: string): string | undefined => {
  const prefix = `${INDENT}${name}: `
  if (lines[0]?.startsWith(prefix) !== true) return undefined
  return lines.shift()!.slice(prefix.length)
}

const entryOf = (block: string): LetterComment | undefined => {
  const lines = block.split("\n")
  const head = ENTRY_HEAD.exec(lines.shift() ?? "")
  if (head === null) return undefined
  const selector = field(lines, "element")
  const text = selector === undefined ? undefined : field(lines, "text")
  field(lines, "edited")
  field(lines, "marked")
  return {
    id: head[1]!,
    shape: unquoted(head[2]!),
    element: selector === undefined ? null : { selector, text: text === undefined ? "" : unquoted(text) },
    body: bodyOf(lines),
  }
}

/** The daemon's reading of a board-comment letter it wrote; undefined for
 *  any other body. Comment bodies keep blank lines as indented lines, so
 *  the entries part on Tend's own blank lines. */
export const readCommentLetter = (body: string): CommentLetter | undefined => {
  if (!body.startsWith(TEND_BOARD_COMMENTS_HEADER)) return undefined
  const [head = "", , ...rest] = body.split("\n\n")
  const batch = BATCH_HEAD.exec(head)
  if (batch !== null) {
    const comments = rest.map(entryOf)
    if (comments.length !== Number(batch[1]) || comments.some((comment) => comment === undefined)) return undefined
    return { kind: "board-comments", board: boardOf(batch[2]!, batch[3], batch[4]!, batch[5]!, batch[6]!), comments: comments as LetterComment[] }
  }
  const reply = REPLY_HEAD.exec(head)
  if (reply === null || rest.length === 0) return undefined
  const lines = rest.join("\n\n").split("\n")
  const target = REPLY_TARGET.exec(lines.shift() ?? "")
  if (target === null || target[1] !== reply[1]) return undefined
  return {
    kind: "board-reply",
    board: boardOf(reply[2]!, undefined, reply[3]!, reply[4]!, reply[5]!),
    comment: { id: target[1]!, shape: unquoted(target[2]!), element: target[3] === undefined ? null : { selector: target[3], text: "" }, body: unquoted(target[4]!) },
    body: bodyOf(lines),
  }
}

export const commentAlreadySentRefusal = (id: string): string => `The comment "${id}" was already sent.`

export const isCommentAlreadySent = (error: unknown): boolean =>
  error instanceof Error && /^The comment "[^"]+" was already sent\.$/.test(error.message)
