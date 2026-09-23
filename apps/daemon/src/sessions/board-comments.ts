/**
 * Board comments, the verbs: what the person says about a board, kept with
 * the board through the one writer so it reaches every device the person
 * holds and outlives a restart.
 *
 * A comment is generic board speech — words pinned to a shape, or to one
 * element inside an HTML shape. Tend reads none of it. What it enforces is
 * who may do what, and that nothing the person has not sent is shown to a
 * hand that is not the person's:
 *
 * - The person (the socket's user, or a paired phone) drafts, rewrites,
 *   sends and deletes. A draft is on the board — so the stream carries it to
 *   the person's devices — and on no read an agent or a context can reach:
 *   `list` never answers one, `board.read` answers the drawing alone, and a
 *   credentialed stream is served without them (daemon-server.ts).
 * - `send` is one commit: the drafts turn `sent` and ONE message lands in
 *   the recipient's mailbox together, so a refusal (a recipient that is not
 *   there, a message over the mail bound, a full mailbox) leaves every draft
 *   a draft. Delivery from the mailbox is the daemon's own (mail-delivery.ts).
 * - Any hand that may draw on the board lists sent comments, replies under
 *   them and resolves them. To a hand that is not the person's a draft does
 *   not exist: its id answers exactly as an id nobody wrote.
 *
 * Comments never move the drawing's revision. The bounds (board-comments.ts
 * in packages/boards) refuse speakably and whole.
 */

import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENTS_MAX_BYTES,
  BOARD_MAX_COMMENTS,
  boardCommentBytes,
  cloneBoardComment,
  decodeBoardComments,
  type BoardComment,
  type BoardCommentAuthor,
  type BoardCommentBox,
  type BoardCommentElement,
} from "../../../../packages/boards/src/board-comments"
import type { BoardRecord, BoardShape } from "../../../../packages/boards/src/board-geometry"
import { boardShapeBounds } from "../../../../packages/boards/src/board-layout"
import { TEND_BOARD_COMMENTS_HEADER } from "../../../../packages/tend/src/agent-guidance"
import {
  decodeTendToolInput,
  type BoardCommentDraftAnswer,
  type BoardCommentsListAnswer,
  type BoardCommentsSendAnswer,
  type BoardOwnerRef,
} from "../../../../packages/tend/src/index"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import {
  assertMayDraw,
  assertMayDrawContextBoard,
  findLive,
  resolveHolder,
  type BoardCaller,
  type BoardHolder,
} from "./session-boards"
import { appendToMailbox, MAIL_MAX_BODY_BYTES, messageBodyBytes } from "./session-mail"

type CallOptions = { assertLive?: () => void }

export type BoardComments = {
  /** Read: sent comments, open by default. Never a draft. */
  list(input: unknown, caller: BoardCaller): Promise<BoardCommentsListAnswer>
  /** Verb, the person's: start a draft, or rewrite one's words. */
  draft(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentDraftAnswer>
  /** Verb, the person's: drafts to one session as one message, one commit. */
  send(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentsSendAnswer>
  /** Verb: a reply under a sent comment, in the caller's hand. */
  reply(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  /** Verb: resolve a sent comment, or open it again. */
  resolve(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  /** Verb, the person's: delete a comment of any state. */
  delete(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
}

export const PERSON_ONLY_COMMENT_MESSAGE =
  "Only the person drafts, sends and deletes board comments; a session or a context replies to sent comments and resolves them."

const holderNameOf = (holder: BoardHolder): string =>
  holder.kind === "context" ? `The context "${holder.context.id}"` : `The session "${holder.sessionId}"`

const ownerOf = (holder: BoardHolder): BoardOwnerRef =>
  holder.kind === "context" ? { context: holder.context.id } : { session: holder.sessionId }

const boardsOf = (holder: BoardHolder): Record<string, BoardRecord> =>
  (holder.kind === "context" ? holder.context.boards : holder.run.boards) ?? {}

/** The scope rule the patch keeps, for the board this holder names. */
const assertMayUse = (
  document: StateDocument,
  holder: BoardHolder,
  boardId: string,
  caller: BoardCaller,
): void => {
  if (holder.kind === "context") assertMayDrawContextBoard(document, holder.context, boardId, caller)
  else assertMayDraw(holder.run, holder.sessionId, boardId, caller)
}

const mayUse = (document: StateDocument, holder: BoardHolder, boardId: string, caller: BoardCaller): boolean => {
  try {
    assertMayUse(document, holder, boardId, caller)
    return true
  } catch {
    return false
  }
}

const boardIn = (holder: BoardHolder, boardId: string): BoardRecord => {
  const board = boardsOf(holder)[boardId]
  if (board === undefined) speakably(`${holderNameOf(holder)} holds no board "${boardId}".`)
  return board
}

/** One board replaced in the document, wherever its holder keeps it. */
const withBoard = (
  document: StateDocument,
  holder: BoardHolder,
  boardId: string,
  board: BoardRecord,
): StateDocument => {
  if (holder.kind === "context") {
    const id = holder.context.id
    return {
      ...document,
      contexts: document.contexts.map((context) =>
        context.id === id ? { ...context, boards: { ...(context.boards ?? {}), [boardId]: board } } : context,
      ),
    }
  }
  const id = holder.sessionId
  return {
    ...document,
    contexts: document.contexts.map((context) => ({
      ...context,
      sessions: context.sessions.map((session) =>
        session.id === id && session.run?.kind === "conversation"
          ? { ...session, run: { ...session.run, boards: { ...(session.run.boards ?? {}), [boardId]: board } } }
          : session,
      ),
    })),
  }
}

/** The board with its comment list replaced; an empty list spells none.
 *  What the writer commits is exactly what every decoder admits: the list
 *  is read back through the shared decoder before it is kept, so no write
 *  can leave a document the next boot refuses. */
const withComments = (board: BoardRecord, comments: readonly BoardComment[], boardId: string): BoardRecord => {
  const { comments: _standing, ...drawing } = board
  if (comments.length === 0) return drawing
  decodeBoardComments(comments, `The board "${boardId}" comments`, (detail) => speakably(`${detail}.`))
  const bytes = boardCommentBytes(comments)
  if (bytes > BOARD_COMMENTS_MAX_BYTES) {
    speakably(
      `The comments on the board "${boardId}" would be ${bytes} bytes; a board's comments are at most ${BOARD_COMMENTS_MAX_BYTES} bytes — delete resolved comments to make room.`,
    )
  }
  return { ...drawing, comments: [...comments] }
}

/** Words as the writer keeps them: trimmed, never empty, bounded. */
const wordsOf = (value: unknown, what: string): string => {
  const words = typeof value === "string" ? value.trim() : ""
  if (words.length === 0) speakably(`${what} needs words.`)
  if (words.length > BOARD_COMMENT_MAX_CHARS) {
    speakably(`${what} is at most ${BOARD_COMMENT_MAX_CHARS} characters; this one is ${words.length}.`)
  }
  return words
}

/** A comment by id, as this caller may know it: to a hand that is not the
 *  person's, a draft is exactly as absent as an id nobody wrote. */
const commentIn = (board: BoardRecord, boardId: string, id: string, caller: BoardCaller): BoardComment => {
  const comment = board.comments?.find((candidate) => candidate.id === id)
  if (comment === undefined || (comment.state === "draft" && !isPerson(caller))) {
    speakably(`The board "${boardId}" holds no comment "${id}".`)
  }
  return comment
}

const replaceComment = (board: BoardRecord, next: BoardComment): BoardComment[] =>
  (board.comments ?? []).map((comment) => (comment.id === next.id ? next : comment))

const boxOf = (shape: BoardShape): BoardCommentBox | undefined => {
  const bounds = boardShapeBounds(shape)
  return bounds === undefined
    ? undefined
    : { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
}

const quoted = (text: string): string => JSON.stringify(text)

/** The hand a reply or a resolution is stamped with — from the caller's
 *  credential, never from input. A paired phone is the person. */
const authorOf = (caller: BoardCaller): BoardCommentAuthor =>
  caller.kind === "agent"
    ? { session: caller.sessionId }
    : caller.kind === "context"
      ? { context: caller.contextId }
      : "user"

/** The one message a sent batch arrives as: compact, and enough to act on
 *  without a read — the board, each comment's id, the shape, the element's
 *  selector and the words it showed, and the drawing's revision then and
 *  now. */
export const commentBatchMessage = (options: {
  readonly owner: BoardOwnerRef
  readonly boardId: string
  readonly board: BoardRecord
  readonly comments: readonly BoardComment[]
}): string => {
  const { owner, boardId, board, comments } = options
  const address = "context" in owner ? { context: owner.context } : { session: owner.session }
  const holder = "context" in owner ? `context ${owner.context}` : `session ${owner.session}`
  const named = board.name === undefined || board.name === "" ? "" : ` (${quoted(board.name)})`
  const count = `${comments.length} comment${comments.length === 1 ? "" : "s"}`
  const call = JSON.stringify({ ...address, board: boardId, comment: "<id>" })
  const lines = [
    `${TEND_BOARD_COMMENTS_HEADER} ${count} on board ${quoted(boardId)}${named} of ${holder}; the drawing is at revision ${board.revision}.`,
    `Reply or resolve each by its id: board.comments.reply / board.comments.resolve with ${call}.`,
  ]
  comments.forEach((comment, index) => {
    const shape = board.shapes.find((candidate) => candidate.id === comment.target.shape)
    const kind = shape === undefined ? "removed" : shape.kind
    const entry = [`${index + 1}. ${comment.id} · shape ${quoted(comment.target.shape)} (${kind}) · made at revision ${comment.revision}`]
    const element = comment.target.element
    if (element !== undefined) {
      entry.push(`   element: ${element.selector}`)
      if (element.text !== "") entry.push(`   text: ${quoted(element.text)}`)
    }
    entry.push(...comment.body.split("\n").map((line) => `   ${line}`))
    lines.push(entry.join("\n"))
  })
  return lines.join("\n\n")
}

const mintCommentId = (): string => `bc-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`

export const createBoardComments = (options: {
  writer: StateWriter
  /** The clock every stamp (`createdAt`, `sentAt`, a reply's `at`) reads. */
  now?: () => Date
  /** A fresh comment id; unique within its board is the writer's to check. */
  mintId?: () => string
  /** A fresh mail message id. */
  mintMessageId?: () => string
}): BoardComments => {
  const { writer } = options
  const now = options.now ?? (() => new Date())
  const mintId = options.mintId ?? mintCommentId
  const mintMessageId = options.mintMessageId ?? (() => `msg-${crypto.randomUUID().slice(0, 13)}`)

  const holderIn = (
    document: StateDocument,
    decoded: Record<string, unknown>,
    caller: BoardCaller,
    verb: string,
  ): BoardHolder =>
    resolveHolder(
      document,
      { session: decoded.session as string | undefined, context: decoded.context as string | undefined },
      caller,
      `${verb} needs the session whose board it is.`,
    )

  const requirePerson = (caller: BoardCaller): void => {
    if (!isPerson(caller)) speakably(PERSON_ONLY_COMMENT_MESSAGE)
  }

  const list: BoardComments["list"] = async (input, caller) => {
    const decoded = decodeTendToolInput("board.comments.list", input ?? {})
    const document = writer.current()
    const holder = holderIn(document, decoded, caller, "board.comments.list")
    const state = (decoded.state as "open" | "resolved" | "all" | undefined) ?? "open"
    const wanted = (comment: BoardComment): boolean =>
      comment.state !== "draft" &&
      (state === "all" || (state === "open" ? comment.state === "sent" : comment.state === "resolved"))
    const answered = (board: BoardRecord) => ({
      revision: board.revision,
      comments: (board.comments ?? []).filter(wanted).map(cloneBoardComment),
    })
    const boardId = decoded.board as string | undefined
    if (boardId !== undefined) {
      const board = boardIn(holder, boardId)
      assertMayUse(document, holder, boardId, caller)
      return { owner: ownerOf(holder), boards: { [boardId]: answered(board) } }
    }
    const boards: BoardCommentsListAnswer["boards"] = {}
    for (const [id, board] of Object.entries(boardsOf(holder))) {
      if (!mayUse(document, holder, id, caller)) continue
      const page = answered(board)
      if (page.comments.length > 0) boards[id] = page
    }
    return { owner: ownerOf(holder), boards }
  }

  const draft: BoardComments["draft"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.draft", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const body = wordsOf(decoded.body, "A comment")
    const rewriting = decoded.comment as string | undefined
    const target = decoded.target as
      | { shape: string; element?: BoardCommentElement; at: { x: number; y: number } }
      | undefined
    if (rewriting !== undefined && target !== undefined) {
      speakably("A draft keeps the target it was made on; delete it and start another to comment elsewhere.")
    }
    if (rewriting === undefined && target === undefined) {
      speakably("A new draft needs its target: {shape, at}, and an element for a place inside an HTML shape.")
    }
    let id = rewriting ?? ""
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const holder = holderIn(document, decoded, caller, "board.comments.draft")
      const board = boardIn(holder, boardId)
      if (rewriting !== undefined) {
        const standing = commentIn(board, boardId, rewriting, caller)
        if (standing.state !== "draft") {
          speakably(`The comment "${rewriting}" was already sent; a sent comment is replied to, resolved or deleted — never rewritten.`)
        }
        return withBoard(document, holder, boardId, withComments(board, replaceComment(board, { ...standing, body }), boardId))
      }
      const aimed = target!
      if (!Number.isFinite(aimed.at.x) || !Number.isFinite(aimed.at.y)) {
        speakably("A comment's point must be finite board coordinates.")
      }
      const shape = board.shapes.find((candidate) => candidate.id === aimed.shape)
      if (shape === undefined) speakably(`The board "${boardId}" holds no shape "${aimed.shape}".`)
      if (aimed.element !== undefined && shape.kind !== "html") {
        speakably(`An element is picked inside an HTML shape; "${shape.id}" is a ${shape.kind}.`)
      }
      if (aimed.element !== undefined && aimed.element.selector.trim().length === 0) {
        speakably("An element needs the selector that finds it.")
      }
      const standing = board.comments ?? []
      if (standing.length >= BOARD_MAX_COMMENTS) {
        speakably(
          `The board "${boardId}" already holds ${BOARD_MAX_COMMENTS} comments; delete resolved ones before adding another.`,
        )
      }
      id = mintId()
      if (standing.some((comment) => comment.id === id)) {
        speakably(`The comment id "${id}" is already on the board "${boardId}"; try again.`)
      }
      const box = boxOf(shape)
      const comment: BoardComment = {
        id,
        target: {
          shape: shape.id,
          ...(aimed.element === undefined
            ? {}
            : { element: { selector: aimed.element.selector, text: aimed.element.text } }),
          at: { x: aimed.at.x, y: aimed.at.y },
          ...(box === undefined ? {} : { box }),
        },
        author: "user",
        body,
        state: "draft",
        revision: board.revision,
        createdAt: now().toISOString(),
      }
      return withBoard(document, holder, boardId, withComments(board, [...standing, comment], boardId))
    })
    return { comment: id }
  }

  const send: BoardComments["send"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.send", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const to = decoded.to as string
    const named = decoded.comments as string[] | undefined
    let sent: string[] = []
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const holder = holderIn(document, decoded, caller, "board.comments.send")
      const board = boardIn(holder, boardId)
      const standing = board.comments ?? []
      if (named !== undefined) {
        for (const id of named) {
          const comment = commentIn(board, boardId, id, caller)
          if (comment.state !== "draft") speakably(`The comment "${id}" was already sent.`)
        }
      }
      const chosen = new Set(named ?? standing.filter((comment) => comment.state === "draft").map((comment) => comment.id))
      const batch = standing.filter((comment) => chosen.has(comment.id))
      if (batch.length === 0) speakably(`The board "${boardId}" holds no draft to send.`)
      /* The recipient, judged in the document the batch commits in. */
      if (findLive(document, to) === undefined) {
        if (document.archived.some((entry) => entry.session.id === to)) {
          speakably(`The session "${to}" is archived; comments are sent to a session on the board. Your drafts are kept.`)
        }
        speakably(`The session "${to}" does not exist here; your drafts are kept.`)
      }
      if (!mayUse(document, holder, boardId, { kind: "agent", sessionId: to })) {
        speakably(
          `Comments on "${boardId}" go to a session that may revise it — its owner, a session linked on it, or a session hosted in the context whose board it is; "${to}" is none of those. Your drafts are kept.`,
        )
      }
      const message = commentBatchMessage({ owner: ownerOf(holder), boardId, board, comments: batch })
      const bytes = messageBodyBytes(message)
      if (bytes > MAIL_MAX_BODY_BYTES) {
        speakably(
          `These ${batch.length} comments make a ${bytes}-byte message; one message is at most ${MAIL_MAX_BODY_BYTES} bytes. Send fewer at once — your drafts are kept.`,
        )
      }
      const at = now().toISOString()
      const flipped = standing.map((comment): BoardComment =>
        chosen.has(comment.id) ? { ...comment, state: "sent", sentAt: at, to } : comment,
      )
      const drawn = withBoard(document, holder, boardId, withComments(board, flipped, boardId))
      const mail = { id: mintMessageId(), from: { kind: "user" as const }, body: message, createdAt: at }
      sent = batch.map((comment) => comment.id)
      return {
        ...drawn,
        contexts: drawn.contexts.map((context) => ({
          ...context,
          sessions: context.sessions.map((session) =>
            session.id === to ? { ...session, mail: appendToMailbox(session.mail, mail, to) } : session,
          ),
        })),
      }
    })
    return { sent }
  }

  const reply: BoardComments["reply"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.reply", input)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    const body = wordsOf(decoded.body, "A reply")
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const holder = holderIn(document, decoded, caller, "board.comments.reply")
      const board = boardIn(holder, boardId)
      assertMayUse(document, holder, boardId, caller)
      const comment = commentIn(board, boardId, id, caller)
      if (comment.state === "draft") {
        speakably(`The comment "${id}" is still a draft; send it before replying under it.`)
      }
      const replies = comment.replies ?? []
      if (replies.length >= BOARD_COMMENT_MAX_REPLIES) {
        speakably(
          `The comment "${id}" already holds ${BOARD_COMMENT_MAX_REPLIES} replies; resolve it and start a new comment to go on.`,
        )
      }
      const next: BoardComment = {
        ...comment,
        replies: [...replies, { author: authorOf(caller), body, at: now().toISOString() }],
      }
      return withBoard(document, holder, boardId, withComments(board, replaceComment(board, next), boardId))
    })
  }

  const resolve: BoardComments["resolve"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.resolve", input)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    const resolved = (decoded.resolved as boolean | undefined) ?? true
    await writer.writeIfChanged((document) => {
      callOptions?.assertLive?.()
      const holder = holderIn(document, decoded, caller, "board.comments.resolve")
      const board = boardIn(holder, boardId)
      assertMayUse(document, holder, boardId, caller)
      const comment = commentIn(board, boardId, id, caller)
      if (comment.state === "draft") {
        speakably(`The comment "${id}" is still a draft; send it before resolving it.`)
      }
      /* Asking for the state a comment already stands in changes nothing —
         not even who resolved it or when. */
      if ((comment.state === "resolved") === resolved) return undefined
      const { resolvedAt: _at, resolvedBy: _by, ...open } = comment
      const next: BoardComment = resolved
        ? { ...open, state: "resolved", resolvedAt: now().toISOString(), resolvedBy: authorOf(caller) }
        : { ...open, state: "sent" }
      return withBoard(document, holder, boardId, withComments(board, replaceComment(board, next), boardId))
    })
  }

  const remove: BoardComments["delete"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.delete", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const holder = holderIn(document, decoded, caller, "board.comments.delete")
      const board = boardIn(holder, boardId)
      commentIn(board, boardId, id, caller)
      const kept = (board.comments ?? []).filter((comment) => comment.id !== id)
      return withBoard(document, holder, boardId, withComments(board, kept, boardId))
    })
  }

  return { list, draft, send, reply, resolve, delete: remove }
}
