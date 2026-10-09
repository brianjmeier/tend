import { useEffect, useRef, useState } from "react"

import type { BoardTarget } from "../../../boards/src/board-geometry"
import { boardRefKey } from "../../../boards/src/board-holder"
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
  const askedOf = useRef({ client, sessions: new Set<string>(), boards: new Set<string>() })
  if (askedOf.current.client !== client) askedOf.current = { client, sessions: new Set(), boards: new Set() }
  const asking = askedOf.current
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    const unseenSessions = needs.sessions.filter((sessionId) => !asking.sessions.has(sessionId))
    if (unseenSessions.length > 0) {
      for (const sessionId of unseenSessions) asking.sessions.add(sessionId)
      client.sessions.archived().then(
        (sessions) => {
          if (mounted.current) setHistory((held) => ({ ...held, archivedSessions: new Set(sessions.map((session) => session.id)) }))
        },
        () => {},
      )
    }
    const unseenBoards = Object.entries(needs.boards).filter(([sessionId, boards]) => boards.some((board) => !asking.boards.has(boardRefKey({ holder: { session: sessionId }, board }))))
    for (const [sessionId, boards] of unseenBoards) {
      for (const board of boards) asking.boards.add(boardRefKey({ holder: { session: sessionId }, board }))
      client.boardArchive.archived(sessionId).then(
        (closed) => {
          if (mounted.current) {
            setHistory((held) => ({
              ...held,
              closedBoards: new Map(held.closedBoards).set(sessionId, new Set(closed.map((board) => board.boardId))),
            }))
          }
        },
        () => {},
      )
    }
  }, [client, asked])
  return history
}
