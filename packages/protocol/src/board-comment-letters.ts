import { TEND_BOARD_COMMENTS_HEADER } from "../../tend/src/agent-guidance"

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
