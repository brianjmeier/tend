import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import type { OpenAskBoard, OpenAskSession } from "../../../../packages/protocol/src/open-asks-wire"
import { ASKS_WIDGET_SHAPE } from "../../../../packages/protocol/src/session-ask"
import type { SessionRecord, StateDocument } from "../state/state-document"

const boardOf = (session: SessionRecord): OpenAskBoard | null => {
  const boards: BoardsRecord = session.run?.kind === "conversation" ? session.run.boards ?? {} : {}
  const held = Object.entries(boards).find(([, board]) => board.shapes.some((shape) => shape.id === ASKS_WIDGET_SHAPE))
  if (held === undefined) return null
  const [id, board] = held
  const drafted = (board.comments ?? []).flatMap((comment) => (comment.state === "draft" && comment.answer !== undefined ? [comment.answer.ask] : []))
  return { id, name: board.name === undefined || board.name === "" ? id : board.name, drafted }
}

export const openAskSessionsOf = (document: Pick<StateDocument, "stations">): OpenAskSession[] =>
  document.stations.flatMap((station) =>
    station.sessions.flatMap((session) => {
      const asks = session.asks.filter((ask) => ask.answer === null)
      if (asks.length === 0) return []
      return [{ id: session.id, displayName: session.displayName, stationId: station.id, stationTitle: station.title, asks, board: boardOf(session) }]
    }),
  )
