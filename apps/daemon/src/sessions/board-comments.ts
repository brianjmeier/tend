
import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_ID_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENTS_MAX_BYTES,
  ageBoardComments,
  clearResolvedComments,
  carryPoint,
  cloneBoardComment,
  decodeBoardComments,
  type BoardComment,
  type BoardCommentAuthor,
  type BoardCommentBox,
  type BoardCommentTarget,
} from "../../../../packages/boards/src/board-comments"
import { boardElementSelector, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { boardShapeBox } from "../../../../packages/boards/src/board-layout"
import { commentAlreadySentRefusal, commentBatchMessage, commentReplyMessage } from "../../../../packages/protocol/src/board-comment-letters"
import {
  decodeTendToolInput,
  type BoardCommentDraftAnswer,
  type BoardCommentsListAnswer,
  type BoardCommentsSendAnswer,
  type BoardOwnerRef,
} from "../../../../packages/tend/src/index"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"
import type { Report } from "../runtime/report"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import {
  findLive,
  heldBoards,
  resolveHolder,
  type BoardCaller,
  type HeldBoards,
  type ResolvedHolder,
} from "./session-boards"
import { withMailTo } from "./session-mail"
import { archivedEntryOf } from "../state/archive-index"
import type { AskComments } from "./ask-comments"

type CallOptions = { assertLive?: () => void }

const CLIENT_COMMENT_ID = new RegExp(`^[A-Za-z0-9][A-Za-z0-9_-]{0,${BOARD_COMMENT_MAX_ID_CHARS - 1}}$`, "u")

export type BoardComments = {
  list(input: unknown, caller: BoardCaller): Promise<BoardCommentsListAnswer>
  draft(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentDraftAnswer>
  send(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentsSendAnswer>
  reply(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  resolve(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  clearResolved(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  delete(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
}

export const PERSON_ONLY_COMMENT_MESSAGE =
  "Only the person drafts, sends and deletes board comments; a session or a station replies to sent comments and resolves them."

const boardIn = (held: HeldBoards, boardId: string): BoardRecord => {
  const board = held.boards[boardId]
  if (board === undefined) speakably(`${held.name} holds no board "${boardId}".`)
  return board
}

const withComments = (
  held: HeldBoards,
  into: StateDocument,
  board: BoardRecord,
  comments: readonly BoardComment[],
  boardId: string,
  warn: Report,
  overflow: "kept" | "refused",
): StateDocument => {
  const { comments: _standing, ...drawing } = board
  if (comments.length === 0) return held.withBoard(into, boardId, drawing, [])
  decodeBoardComments(comments, `The board "${boardId}" comments`, (detail) => speakably(`${detail}.`))
  const { live, aged, bytes } = ageBoardComments(comments)
  if (bytes > BOARD_COMMENTS_MAX_BYTES && overflow === "refused") {
    speakably(`The comments still open on the board "${boardId}" would be ${bytes} bytes, past their ${BOARD_COMMENTS_MAX_BYTES}-byte budget; resolve some before replying.`)
  }
  if (bytes > BOARD_COMMENTS_MAX_BYTES) {
    warn(`The comments still open on the board "${boardId}" of ${held.name} are ${bytes} bytes, past the ${BOARD_COMMENTS_MAX_BYTES}-byte budget; every one is kept.`)
  }
  return held.withBoard(into, boardId, { ...drawing, comments: live }, aged)
}

const wordsOf = (value: unknown, what: string): string => {
  const words = typeof value === "string" ? value.trim() : ""
  if (words.length === 0) speakably(`${what} needs words.`)
  if (words.length > BOARD_COMMENT_MAX_CHARS) {
    speakably(`${what} is at most ${BOARD_COMMENT_MAX_CHARS} characters; this one is ${words.length}.`)
  }
  return words
}

const commentIn = (board: BoardRecord, boardId: string, id: string, caller: BoardCaller): BoardComment => {
  const comment = board.comments?.find((candidate) => candidate.id === id)
  if (comment === undefined || (comment.state === "draft" && !isPerson(caller))) {
    speakably(`The board "${boardId}" holds no comment "${id}".`)
  }
  return comment
}

const replaceComment = (board: BoardRecord, next: BoardComment): BoardComment[] =>
  (board.comments ?? []).map((comment) => (comment.id === next.id ? next : comment))

const isMeasuredBox = (box: BoardCommentBox, withArea: boolean): boolean =>
  [box.x, box.y, box.w, box.h].every(Number.isFinite) && (withArea ? box.w > 0 && box.h > 0 : box.w >= 0 && box.h >= 0)

const authorOf = (caller: BoardCaller): BoardCommentAuthor =>
  caller.kind === "agent"
    ? { session: caller.sessionId }
    : caller.kind === "station"
      ? { station: caller.stationId }
      : "user"

const mailed = (send: () => StateDocument): StateDocument => {
  try {
    return send()
  } catch (error) {
    return speakably(error instanceof Error ? error.message : String(error))
  }
}

export const createBoardComments = (options: {
  writer: StateWriter
  instant: () => string
  mintMessageId: () => string
  answers?: Pick<AskComments, "takes" | "take">
  warn: Report
}): BoardComments => {
  const { writer, warn } = options
  const instant = options.instant
  const mintMessageId = options.mintMessageId

  const holderIn = (
    document: StateDocument,
    decoded: Record<string, unknown>,
    caller: BoardCaller,
    verb: string,
  ): { readonly holder: ResolvedHolder; readonly held: HeldBoards } => {
    const holder = resolveHolder(
      document,
      { session: decoded.session as string | undefined, station: decoded.station as string | undefined },
      caller,
      `${verb} needs the session whose board it is.`,
    )
    return { holder, held: heldBoards(document, holder, caller) }
  }

  const requirePerson = (caller: BoardCaller): void => {
    if (!isPerson(caller)) speakably(PERSON_ONLY_COMMENT_MESSAGE)
  }

  const list: BoardComments["list"] = async (input, caller) => {
    const decoded = decodeTendToolInput("board.comments.list", input ?? {})
    const document = writer.current()
    const { held } = holderIn(document, decoded, caller, "board.comments.list")
    const state = (decoded.state as "open" | "resolved" | "all" | undefined) ?? "open"
    const wanted = (comment: BoardComment): boolean =>
      comment.state !== "draft" &&
      (state === "all" || (state === "open" ? comment.state === "sent" : comment.state === "resolved"))
    const answered = (id: string, board: BoardRecord) => ({
      revision: board.revision,
      comments: [...(held.history[id] ?? []), ...(board.comments ?? [])].filter(wanted).map(cloneBoardComment),
    })
    const boardId = decoded.board as string | undefined
    if (boardId !== undefined) {
      const board = boardIn(held, boardId)
      held.assertMayUse(boardId)
      return { owner: held.owner, boards: { [boardId]: answered(boardId, board) } }
    }
    const boards: BoardCommentsListAnswer["boards"] = {}
    for (const [id, board] of Object.entries(held.boards).filter(([id]) => held.mayUse(id))) {
      const page = answered(id, board)
      if (page.comments.length > 0) boards[id] = page
    }
    return { owner: held.owner, boards }
  }

  const draft: BoardComments["draft"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.draft", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const body = wordsOf(decoded.body, "A comment")
    const rewriting = decoded.comment as string | undefined
    const target = decoded.target as BoardCommentTarget | undefined
    if (rewriting !== undefined && target !== undefined) {
      speakably("A draft keeps the target it was made on; delete it and start another to comment elsewhere.")
    }
    if (rewriting === undefined && target === undefined) {
      speakably("A new draft needs its target: {shape, at}, and an element for a place inside an HTML shape.")
    }
    const chosen = decoded.id as string | undefined
    if (chosen !== undefined && rewriting !== undefined) {
      speakably("A rewrite names its draft by `comment`; `id` names a new draft.")
    }
    if (chosen === undefined && rewriting === undefined) {
      speakably("A new draft carries the id its client chose for it, so a retry finds the draft it already made.")
    }
    if (chosen !== undefined && !CLIENT_COMMENT_ID.test(chosen)) {
      speakably(`A comment id is letters, digits, _ and -, starting with a letter or digit, at most ${BOARD_COMMENT_MAX_ID_CHARS} characters.`)
    }
    const id = (rewriting ?? chosen)!
    await writer.writeIfChanged((document) => {
      callOptions?.assertLive?.()
      const { held } = holderIn(document, decoded, caller, "board.comments.draft")
      const board = boardIn(held, boardId)
      if (rewriting !== undefined) {
        const standing = commentIn(board, boardId, rewriting, caller)
        if (standing.state !== "draft") {
          speakably(`The comment "${rewriting}" was already sent; a sent comment is replied to, resolved or deleted — never rewritten.`)
        }
        return withComments(held, document, board, replaceComment(board, { ...standing, body }), boardId, warn, "kept")
      }
      const aimed = target!
      const named = chosen === undefined ? undefined : board.comments?.find((comment) => comment.id === chosen)
      if (named !== undefined) {
        if (named.target.shape !== aimed.shape || named.target.element?.selector !== aimed.element?.selector) {
          speakably(`The comment id "${chosen}" already names another comment on the board "${boardId}".`)
        }
        if (named.state !== "draft" || named.body === body) return undefined
        return withComments(held, document, board, replaceComment(board, { ...named, body }), boardId, warn, "kept")
      }
      if (!Number.isFinite(aimed.at.x) || !Number.isFinite(aimed.at.y)) {
        speakably("A comment's point must be finite board coordinates.")
      }
      const painted = aimed.box
      if (painted !== undefined && !isMeasuredBox(painted, true)) {
        speakably("A comment's box is the shape as it was pressed: a positive width and height.")
      }
      const shape = board.shapes.find((candidate) => candidate.id === aimed.shape)
      if (shape === undefined) speakably(`The board "${boardId}" holds no shape "${aimed.shape}".`)
      if (aimed.element !== undefined && shape.kind !== "html") {
        const anchor = shape.anchor
        if (anchor === undefined || aimed.element.selector !== boardElementSelector(anchor.element)) {
          speakably(`An element is picked inside an HTML shape; "${shape.id}" is a ${shape.kind}.`)
        }
      }
      if (aimed.element !== undefined && aimed.element.selector.trim().length === 0) {
        speakably("An element needs the selector that finds it.")
      }
      const elementBox = aimed.element?.box
      if (elementBox !== undefined && !isMeasuredBox(elementBox, false)) {
        speakably("An element's box is the element as it was pressed: finite, with a width and height of at least zero.")
      }
      const standing = board.comments ?? []
      const box = boardShapeBox(shape)
      const comment: BoardComment = {
        id,
        target: {
          shape: shape.id,
          ...(aimed.element === undefined
            ? {}
            : { element: { selector: aimed.element.selector, text: aimed.element.text, ...(elementBox === undefined ? {} : { box: { ...elementBox } }) } }),
          at: carryPoint(aimed.at, painted, box),
          ...(box === undefined ? {} : { box }),
        },
        author: "user",
        body,
        state: "draft",
        revision: board.revision,
        createdAt: instant(),
      }
      return withComments(held, document, board, [...standing, comment], boardId, warn, "kept")
    })
    return { comment: id }
  }

  const recipientRefusal = (document: StateDocument, holder: ResolvedHolder, boardId: string, to: string): string | undefined => {
    if (findLive(document, to) === undefined) {
      if (archivedEntryOf(document, to) !== undefined) {
        return `The session "${to}" is archived; comments are sent to a session on the board. Your drafts are kept.`
      }
      return `The session "${to}" does not exist here; your drafts are kept.`
    }
    if (!heldBoards(document, holder, { kind: "agent", sessionId: to }).mayUse(boardId)) {
      return `Comments on "${boardId}" go to a session that may revise it — its owner, a session linked on it, or a session hosted in the station whose board it is; "${to}" is none of those. Your drafts are kept.`
    }
    return undefined
  }

  const chosenDrafts = (board: BoardRecord, boardId: string, named: readonly string[] | undefined, caller: BoardCaller): BoardComment[] => {
    const standing = board.comments ?? []
    if (named !== undefined) {
      for (const id of named) {
        const comment = commentIn(board, boardId, id, caller)
        if (comment.state !== "draft") speakably(commentAlreadySentRefusal(id))
      }
    }
    const chosen = new Set(named ?? standing.filter((comment) => comment.state === "draft").map((comment) => comment.id))
    return standing.filter((comment) => chosen.has(comment.id))
  }

  const send: BoardComments["send"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.send", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const to = decoded.to as string
    const named = decoded.comments as string[] | undefined
    let sent: string[] = []
    let answering: { readonly session: string; readonly comments: string[] } | undefined
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const { holder, held } = holderIn(document, decoded, caller, "board.comments.send")
      const board = boardIn(held, boardId)
      const batch = chosenDrafts(board, boardId, named, caller)
      if (batch.length === 0) speakably(`The board "${boardId}" holds no draft to send.`)
      const refusal = recipientRefusal(document, holder, boardId, to)
      if (refusal !== undefined) speakably(refusal)
      const asks = holder.kind === "session" ? (findLive(document, holder.sessionId)?.asks ?? []) : []
      const answers = batch.filter((comment) => options.answers?.takes(asks, board, comment) === true)
      const letters = batch.filter((comment) => !answers.includes(comment))
      const at = instant()
      const next = letters.length === 0
        ? document
        : mailed(() => withMailTo(document, to, { id: mintMessageId(), from: { kind: "user" }, body: commentBatchMessage({ owner: held.owner, boardId, board, comments: letters }), createdAt: at, when: "now", meta: { delivery: "steer" } }))
      sent = batch.map((comment) => comment.id)
      answering = holder.kind === "session" && answers.length > 0 ? { session: holder.sessionId, comments: answers.map((comment) => comment.id) } : undefined
      const flipped = (board.comments ?? []).map((comment): BoardComment => (sent.includes(comment.id) ? { ...comment, state: "sent", sentAt: at, to } : comment))
      return withComments(held, next, board, flipped, boardId, warn, "kept")
    })
    if (answering !== undefined) await options.answers?.take(answering.session, boardId, answering.comments)
    return { sent, kept: [] }
  }

  const reply: BoardComments["reply"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.reply", input)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    const body = wordsOf(decoded.body, "A reply")
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const { held } = holderIn(document, decoded, caller, "board.comments.reply")
      const board = boardIn(held, boardId)
      held.assertMayUse(boardId)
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
      const at = instant()
      const next: BoardComment = {
        ...comment,
        replies: [...replies, { author: authorOf(caller), body, at }],
      }
      const drawn = withComments(held, document, board, replaceComment(board, next), boardId, warn, isPerson(caller) ? "kept" : "refused")
      const to = comment.to
      if (!isPerson(caller) || to === undefined || findLive(document, to) === undefined) return drawn
      const message = commentReplyMessage({ owner: held.owner, boardId, board, comment, body })
      return withMailTo(drawn, to, { id: mintMessageId(), from: { kind: "user" }, body: message, createdAt: at, when: "now", meta: { delivery: "steer" } })
    })
  }

  const resolve: BoardComments["resolve"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.resolve", input)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    const resolved = (decoded.resolved as boolean | undefined) ?? true
    await writer.writeIfChanged((document) => {
      callOptions?.assertLive?.()
      const { held } = holderIn(document, decoded, caller, "board.comments.resolve")
      const board = boardIn(held, boardId)
      held.assertMayUse(boardId)
      const comment = commentIn(board, boardId, id, caller)
      if (comment.state === "draft") {
        speakably(`The comment "${id}" is still a draft; send it before resolving it.`)
      }
      if ((comment.state === "resolved") === resolved) return undefined
      const { resolvedAt: _at, resolvedBy: _by, ...open } = comment
      const next: BoardComment = resolved
        ? { ...open, state: "resolved", resolvedAt: instant(), resolvedBy: authorOf(caller) }
        : { ...open, state: "sent" }
      return withComments(held, document, board, replaceComment(board, next), boardId, warn, "kept")
    })
  }

  const clearResolved: BoardComments["clearResolved"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.clearResolved", input)
    const boardId = decoded.board as string
    await writer.writeIfChanged((document) => {
      callOptions?.assertLive?.()
      const { held } = holderIn(document, decoded, caller, "board.comments.clearResolved")
      const board = boardIn(held, boardId)
      held.assertMayUse(boardId)
      const { live, cleared } = clearResolvedComments(board.comments ?? [])
      if (cleared.length === 0) return undefined
      const { comments: _standing, ...drawing } = board
      return held.withBoard(document, boardId, live.length === 0 ? drawing : { ...drawing, comments: live }, cleared)
    })
  }

  const remove: BoardComments["delete"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.delete", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const id = decoded.comment as string
    await writer.write((document) => {
      callOptions?.assertLive?.()
      const { held } = holderIn(document, decoded, caller, "board.comments.delete")
      const board = boardIn(held, boardId)
      commentIn(board, boardId, id, caller)
      const kept = (board.comments ?? []).filter((comment) => comment.id !== id)
      return withComments(held, document, board, kept, boardId, warn, "kept")
    })
  }

  return { list, draft, send, reply, resolve, clearResolved, delete: remove }
}
