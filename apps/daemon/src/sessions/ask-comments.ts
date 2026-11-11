import type { BoardComment } from "../../../../packages/boards/src/board-comments"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { askCommentAimOf, askCommentValueOf, ASKS_WIDGET_SHAPE, type AskCommentAim, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { TEND_STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { asksWidgetHtmlOf } from "./asks-widget"
import type { BoardComments } from "./board-comments"
import { findLive, type BoardCaller } from "./session-boards"
import type { SessionAsks } from "./session-asks"

const TEND_HANDS: BoardCaller = { kind: "station", stationId: TEND_STATION_ID }

/** The person's comments on a session's questions page that answer its open questions. */
export type AskComments = {
  takes(asks: readonly SessionAsk[], board: BoardRecord, comment: BoardComment): boolean
  take(sessionId: string, boardId: string, comments: readonly string[]): Promise<void>
}

const aimOf = (asks: readonly SessionAsk[], comment: BoardComment): AskCommentAim | null =>
  comment.target.shape === ASKS_WIDGET_SHAPE && comment.target.element !== undefined ? askCommentAimOf(asks, comment.target.element.selector) : null

const askerOf = (document: StateDocument, sessionId: string, ask: SessionAsk): string => {
  if (ask.raisedBy.kind === "agent") return findLive(document, sessionId)?.displayName ?? sessionId
  if (ask.raisedBy.kind === "tend") return "Tend"
  const stationId = ask.raisedBy.stationId
  return document.stations.find((station) => station.id === stationId)?.title ?? stationId
}

export const createAskComments = (options: {
  readonly writer: StateWriter
  readonly asks: Pick<SessionAsks, "answer">
  readonly comments: () => Pick<BoardComments, "reply" | "resolve">
}): AskComments => {
  const reply = (sessionId: string, board: string, comment: string, body: string) => options.comments().reply({ session: sessionId, board, comment, body }, TEND_HANDS)

  const answerAsk = async (sessionId: string, boardId: string, ask: SessionAsk, fresh: readonly BoardComment[]): Promise<void> => {
    const document = options.writer.current()
    const session = findLive(document, sessionId)
    const run = session?.run
    const standing = (run?.kind === "conversation" ? run.boards?.[boardId]?.comments : undefined) ?? []
    const asks = session?.asks ?? []
    const sent = standing.filter((comment) => comment.state === "sent" && aimOf(asks, comment)?.ask.id === ask.id)
    const chosen = ask.questions.map((_, index) => sent.filter((comment) => aimOf(asks, comment)!.question === index).at(-1))
    const asker = askerOf(document, sessionId, ask)
    if (chosen.some((comment) => comment === undefined)) {
      for (const comment of fresh) {
        await reply(sessionId, boardId, comment.id, `Kept as the answer to question ${aimOf(asks, comment)!.question + 1}; it goes to ${asker} once every question has one`)
      }
      return
    }
    const answers = chosen as readonly BoardComment[]
    try {
      await options.asks.answer(sessionId, ask.id, answers.map((comment, index) => askCommentValueOf(ask.questions[index]!, comment.body)), { kind: "person" })
    } catch (error) {
      for (const comment of fresh) await reply(sessionId, boardId, comment.id, `Not sent as the answer to ${asker}: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    for (const comment of answers) {
      await reply(sessionId, boardId, comment.id, `Sent as the answer to ${asker}`)
      await options.comments().resolve({ session: sessionId, board: boardId, comment: comment.id }, TEND_HANDS)
    }
  }

  return {
    takes: (asks, board, comment) => {
      const page = board.shapes.find((shape) => shape.id === ASKS_WIDGET_SHAPE)
      return page?.kind === "html" && page.drawnBy === "tend" && page.html === asksWidgetHtmlOf(asks) && aimOf(asks, comment) !== null
    },
    take: async (sessionId, boardId, ids) => {
      const session = findLive(options.writer.current(), sessionId)
      const run = session?.run
      const standing = (run?.kind === "conversation" ? run.boards?.[boardId]?.comments : undefined) ?? []
      const asks = session?.asks ?? []
      const fresh = standing.filter((comment) => ids.includes(comment.id))
      const touched = [...new Map(fresh.flatMap((comment) => {
        const aim = aimOf(asks, comment)
        return aim === null ? [] : [[aim.ask.id, aim.ask] as const]
      })).values()]
      for (const ask of touched) await answerAsk(sessionId, boardId, ask, fresh.filter((comment) => aimOf(asks, comment)?.ask.id === ask.id))
    },
  }
}
