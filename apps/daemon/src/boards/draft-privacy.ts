
import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { withoutDraftComments } from "../../../../packages/boards/src/board-comments"
import type { WireSnapshot } from "../state/state-document"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"

const holdsDraft = (boards: BoardsRecord | undefined): boolean =>
  boards !== undefined &&
  Object.values(boards).some((board) => board.comments?.some((comment) => comment.state === "draft") === true)

const withoutDrafts = (boards: BoardsRecord): BoardsRecord =>
  Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, withoutDraftComments(board)]))

export const withoutDraftCommentsInSnapshot = (snapshot: WireSnapshot): WireSnapshot => {
  const anywhere = snapshot.stations.some(
    (station) =>
      holdsDraft(station.boards) ||
      station.sessions.some((session) => holdsDraft(session.conversation?.boards)),
  )
  if (!anywhere) return snapshot
  return {
    ...snapshot,
    stations: snapshot.stations.map((station) => ({
      ...station,
      ...(station.boards === undefined ? {} : { boards: withoutDrafts(station.boards) }),
      sessions: station.sessions.map((session) =>
        session.conversation?.boards === undefined
          ? session
          : { ...session, conversation: { ...session.conversation, boards: withoutDrafts(session.conversation.boards) } },
      ),
    })),
  }
}

export const withoutDraftCommentsSource = (upstream: SnapshotSource): SnapshotSource => {
  let seen: WireSnapshot | undefined
  let projected: WireSnapshot | undefined
  const project = (snapshot: WireSnapshot): WireSnapshot => {
    if (snapshot !== seen || projected === undefined) {
      seen = snapshot
      projected = withoutDraftCommentsInSnapshot(snapshot)
    }
    return projected
  }
  return {
    current: () => project(upstream.current()),
    subscribe: (subscriber) => upstream.subscribe((snapshot) => subscriber(project(snapshot))),
  }
}
