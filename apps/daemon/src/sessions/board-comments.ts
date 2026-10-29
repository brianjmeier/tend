
import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_ID_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENTS_MAX_BYTES,
  BOARD_MAX_COMMENTS,
  boardCommentBytes,
  carryPoint,
  cloneBoardComment,
  decodeBoardComments,
  type BoardComment,
  type BoardCommentAuthor,
  type BoardCommentBox,
  type BoardCommentTarget,
  type BoardDraftAnswer,
} from "../../../../packages/boards/src/board-comments"
import { boardElementSelector, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { boardShapeBox } from "../../../../packages/boards/src/board-layout"
import { commentBatchMessage, commentReplyMessage } from "../../../../packages/protocol/src/board-comment-letters"
import {
  decodeTendToolInput,
  type BoardCommentDraftAnswer,
  type BoardCommentsKept,
  type BoardCommentsListAnswer,
  type BoardCommentsSendAnswer,
  type BoardOwnerRef,
} from "../../../../packages/tend/src/index"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"
import { ASKS_WIDGET_SHAPE, keptAsks } from "../../../../packages/protocol/src/session-ask"
import { askAnswerRequestId, draftableAnswer, type PreparedAnswer, type SessionAsks } from "./session-asks"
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

type CallOptions = { assertLive?: () => void }

const CLIENT_COMMENT_ID = new RegExp(`^[A-Za-z0-9][A-Za-z0-9_-]{0,${BOARD_COMMENT_MAX_ID_CHARS - 1}}$`, "u")

export type BoardComments = {
  list(input: unknown, caller: BoardCaller): Promise<BoardCommentsListAnswer>
  draft(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentDraftAnswer>
  send(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<BoardCommentsSendAnswer>
  reply(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  resolve(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
  delete(input: unknown, caller: BoardCaller, options?: CallOptions): Promise<void>
}

export const PERSON_ONLY_COMMENT_MESSAGE =
  "Only the person drafts, sends and deletes board comments; a session or a station replies to sent comments and resolves them."

const boardIn = (held: HeldBoards, boardId: string): BoardRecord => {
  const board = held.boards[boardId]
  if (board === undefined) speakably(`${held.name} holds no board "${boardId}".`)
  return board
}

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

const ANSWER_PIN_GAP = 28

const answerBody = (questions: readonly { readonly question: string }[], values: readonly string[]): string => {
  const words = questions.map((entry, index) => `${entry.question} → ${values[index]}`).join("\n")
  return words.length > BOARD_COMMENT_MAX_CHARS ? `${words.slice(0, BOARD_COMMENT_MAX_CHARS - 1)}…` : words
}

const failureOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const createBoardComments = (options: {
  writer: StateWriter
  instant: () => string
  mintMessageId: () => string
  answers: Pick<SessionAsks, "prepare" | "redraw">
}): BoardComments => {
  const { writer } = options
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
    const answered = (board: BoardRecord) => ({
      revision: board.revision,
      comments: (board.comments ?? []).filter(wanted).map(cloneBoardComment),
    })
    const boardId = decoded.board as string | undefined
    if (boardId !== undefined) {
      const board = boardIn(held, boardId)
      held.assertMayUse(boardId)
      return { owner: held.owner, boards: { [boardId]: answered(board) } }
    }
    const boards: BoardCommentsListAnswer["boards"] = {}
    for (const [id, board] of Object.entries(held.boards).filter(([id]) => held.mayUse(id))) {
      const page = answered(board)
      if (page.comments.length > 0) boards[id] = page
    }
    return { owner: held.owner, boards }
  }

  const draftAnswer = async (decoded: Record<string, unknown>, caller: BoardCaller, callOptions: CallOptions | undefined): Promise<BoardCommentDraftAnswer> => {
    const boardId = decoded.board as string
    const answer = decoded.answer as BoardDraftAnswer
    if (["id", "comment", "target", "body"].some((key) => decoded[key] !== undefined)) {
      speakably("An answer draft carries only the ask and its values; the board places it on the question.")
    }
    let id = ""
    await writer.writeIfChanged((document) => {
      callOptions?.assertLive?.()
      const { holder, held } = holderIn(document, decoded, caller, "board.comments.draft")
      const board = boardIn(held, boardId)
      const widget = board.shapes.find((shape) => shape.id === ASKS_WIDGET_SHAPE)
      const session = holder.kind === "session" ? findLive(document, holder.sessionId) : undefined
      if (widget === undefined || session === undefined) speakably(`The board "${boardId}" holds no questions to answer.`)
      const { ask, values } = draftableAnswer(session, answer.ask, answer.values)
      id = askAnswerRequestId(ask)
      const standing = board.comments ?? []
      const body = answerBody(ask.questions, values)
      const named = standing.find((comment) => comment.id === id)
      if (named !== undefined) {
        if (named.body === body && named.answer !== undefined && named.answer.values.join("\u0000") === values.join("\u0000")) return undefined
        return held.withBoard(document, boardId, withComments(board, replaceComment(board, { ...named, body, answer: { ask: ask.id, values: [...values] } }), boardId))
      }
      if (standing.length >= BOARD_MAX_COMMENTS) {
        speakably(`The board "${boardId}" already holds ${BOARD_MAX_COMMENTS} comments; send or delete drafts before adding another.`)
      }
      const box = boardShapeBox(widget)
      const pinned = standing.filter((comment) => comment.answer !== undefined).length
      const at = box === undefined ? { x: 0, y: 0 } : { x: box.x + box.w - ANSWER_PIN_GAP, y: box.y + ANSWER_PIN_GAP * (pinned + 1) }
      const comment: BoardComment = {
        id,
        target: { shape: ASKS_WIDGET_SHAPE, at, ...(box === undefined ? {} : { box }) },
        author: "user",
        body,
        state: "draft",
        revision: board.revision,
        createdAt: instant(),
        answer: { ask: ask.id, values: [...values] },
      }
      return held.withBoard(document, boardId, withComments(board, [...standing, comment], boardId))
    })
    return { comment: id }
  }

  const draft: BoardComments["draft"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.draft", input)
    requirePerson(caller)
    if (decoded.answer !== undefined) return draftAnswer(decoded, caller, callOptions)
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
        if (standing.answer !== undefined) speakably(`"${rewriting}" is an answer; draft its ask again to change it.`)
        return held.withBoard(document, boardId, withComments(board, replaceComment(board, { ...standing, body }), boardId))
      }
      const aimed = target!
      const named = chosen === undefined ? undefined : board.comments?.find((comment) => comment.id === chosen)
      if (named !== undefined) {
        if (named.target.shape !== aimed.shape || named.target.element?.selector !== aimed.element?.selector) {
          speakably(`The comment id "${chosen}" already names another comment on the board "${boardId}".`)
        }
        if (named.state !== "draft" || named.body === body) return undefined
        return held.withBoard(document, boardId, withComments(board, replaceComment(board, { ...named, body }), boardId))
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
      if (standing.length >= BOARD_MAX_COMMENTS) {
        speakably(
          `The board "${boardId}" already holds ${BOARD_MAX_COMMENTS} comments; delete resolved ones before adding another.`,
        )
      }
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
      return held.withBoard(document, boardId, withComments(board, [...standing, comment], boardId))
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
        if (comment.state !== "draft") speakably(`The comment "${id}" was already sent.`)
      }
    }
    const chosen = new Set(named ?? standing.filter((comment) => comment.state === "draft").map((comment) => comment.id))
    return standing.filter((comment) => chosen.has(comment.id))
  }

  const send: BoardComments["send"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.comments.send", input)
    requirePerson(caller)
    const boardId = decoded.board as string
    const to = decoded.to as string | undefined
    const named = decoded.comments as string[] | undefined
    const before = writer.current()
    const ahead = holderIn(before, decoded, caller, "board.comments.send")
    const asker = ahead.holder.kind === "session" ? ahead.holder.sessionId : undefined
    const openBefore = new Set((asker === undefined ? undefined : findLive(before, asker))?.asks.filter((ask) => ask.answer === null).map((ask) => ask.id) ?? [])
    const answering = chosenDrafts(boardIn(ahead.held, boardId), boardId, named, caller).flatMap((comment) => (comment.answer !== undefined && openBefore.has(comment.answer.ask) ? [comment.answer] : []))
    const prepared: readonly PreparedAnswer[] = asker === undefined || answering.length === 0 ? [] : await options.answers.prepare(asker, answering, instant())
    let sent: string[] = []
    let kept: BoardCommentsKept[] = []
    await writer.write((document) => {
      callOptions?.assertLive?.()
      sent = []
      kept = []
      const { holder, held } = holderIn(document, decoded, caller, "board.comments.send")
      const board = boardIn(held, boardId)
      const batch = chosenDrafts(board, boardId, named, caller)
      if (batch.length === 0) speakably(`The board "${boardId}" holds no draft to send.`)
      const live = holder.kind === "session" ? findLive(document, holder.sessionId) : undefined
      const open = new Set(live?.asks.filter((ask) => ask.answer === null).map((ask) => ask.id) ?? [])
      const answers = prepared.filter((entry) => open.has(entry.ask) && batch.some((comment) => comment.answer?.ask === entry.ask))
      const comments = batch.filter((comment) => comment.answer === undefined)
      if (comments.length > 0 && to === undefined) speakably("Comments need `to`, which names the session they go to; your drafts are kept.")
      const groups = new Map<string, { answers: readonly PreparedAnswer[]; comments: readonly BoardComment[] }>()
      if (answers.length > 0) groups.set(asker!, { answers, comments: [] })
      if (comments.length > 0) groups.set(to!, { answers: groups.get(to!)?.answers ?? [], comments })
      const at = instant()
      let next = document
      const delivered = new Set<string>()
      const answered = new Set<string>()
      for (const [recipient, group] of groups) {
        const refusal = group.comments.length === 0 ? undefined : recipientRefusal(document, holder, boardId, recipient)
        const parts = [
          ...group.answers.map((entry) => entry.body),
          ...(group.comments.length === 0 ? [] : [commentBatchMessage({ owner: held.owner, boardId, board, comments: group.comments })]),
        ]
        const ids = [...group.answers.map((entry) => batch.find((comment) => comment.answer?.ask === entry.ask)!.id), ...group.comments.map((comment) => comment.id)]
        try {
          if (refusal !== undefined) speakably(refusal)
          next = withMailTo(next, recipient, { id: mintMessageId(), from: { kind: "user" }, body: parts.join("\n\n"), createdAt: at, when: "now", meta: { delivery: "steer" } })
          for (const id of ids) delivered.add(id)
          for (const entry of group.answers) answered.add(entry.ask)
        } catch (error) {
          kept.push({ to: recipient, comments: ids, detail: failureOf(error) })
        }
      }
      if (delivered.size === 0 && kept.length > 0) speakably(kept[0]!.detail)
      const stale = new Set(batch.filter((comment) => comment.answer !== undefined && !open.has(comment.answer.ask)).map((comment) => comment.id))
      const flipped = (board.comments ?? []).flatMap((comment): BoardComment[] => {
        if (stale.has(comment.id) || (delivered.has(comment.id) && comment.answer !== undefined)) return []
        return delivered.has(comment.id) ? [{ ...comment, state: "sent", sentAt: at, to: to! }] : [comment]
      })
      const drawn = held.withBoard(next, boardId, withComments(board, flipped, boardId))
      sent = batch.filter((comment) => delivered.has(comment.id)).map((comment) => comment.id)
      if (answered.size === 0) return drawn
      const settled = new Map(answers.filter((entry) => answered.has(entry.ask)).map((entry) => [entry.ask, entry.answered]))
      return {
        ...drawn,
        stations: drawn.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) =>
            session.id === asker ? { ...session, asks: keptAsks(session.asks.map((ask) => settled.get(ask.id) ?? ask)) } : session,
          ),
        })),
      }
    })
    if (asker !== undefined && prepared.length > 0) await options.answers.redraw(asker)
    return { sent, kept }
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
      const drawn = held.withBoard(document, boardId, withComments(board, replaceComment(board, next), boardId))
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
      return held.withBoard(document, boardId, withComments(board, replaceComment(board, next), boardId))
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
      return held.withBoard(document, boardId, withComments(board, kept, boardId))
    })
  }

  return { list, draft, send, reply, resolve, delete: remove }
}
