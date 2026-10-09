import { useEffect, useState } from "react"

import type { BoardTarget } from "../../../boards/src/board-geometry"
import type { TendClientPort } from "../../../protocol/src/client"
import { linkHistoryNeeds, type BoardsHeld, type LinkHistory } from "./board-link-standing"

const UNREAD: LinkHistory = { archivedSessions: undefined, closedBoards: new Map() }

export const useLinkHistory = (
  client: Pick<TendClientPort, "sessions" | "boardArchive">,
  targets: readonly BoardTarget[],
  heldBy: BoardsHeld,
): LinkHistory => {
  const needs = linkHistoryNeeds(targets, heldBy)
  const asked = JSON.stringify(needs)
  const [history, setHistory] = useState<LinkHistory>(UNREAD)
  useEffect(() => {
    let current = true
    if (needs.sessions.length > 0) {
      client.sessions.archived().then(
        (sessions) => {
          if (current) setHistory((held) => ({ ...held, archivedSessions: new Set(sessions.map((session) => session.id)) }))
        },
        () => {},
      )
    }
    for (const sessionId of Object.keys(needs.boards)) {
      client.boardArchive.archived(sessionId).then(
        (boards) => {
          if (current) {
            setHistory((held) => ({
              ...held,
              closedBoards: new Map(held.closedBoards).set(sessionId, new Set(boards.map((board) => board.boardId))),
            }))
          }
        },
        () => {},
      )
    }
    return () => {
      current = false
    }
  }, [client, asked])
  return history
}
