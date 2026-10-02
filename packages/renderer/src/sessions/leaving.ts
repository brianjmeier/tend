/**
 * Archive leaves at the press (REL-14): the sessions a press is archiving,
 * with everything hanging under them, are off every surface the snapshot
 * feeds — sidebar, palette, Needs you, the station pages — until the board
 * no longer holds them. A refusal brings them back; the press that asked
 * says why.
 */

import { useCallback, useEffect, useMemo, useState } from "react"

import type { TendBoardStation } from "../../../protocol/src/client"
import { childrenIndexOf } from "./subagents"

/** The ids leaving, and every session whose parents lead to one of them. */
const subtreeOf = (station: TendBoardStation, leaving: ReadonlySet<string>): ReadonlySet<string> => {
  const index = childrenIndexOf(station.presentation, station.sessions)
  const isUnder = (id: string, seen: ReadonlySet<string>): boolean => {
    const parent = index.get(id)?.parent
    if (parent === undefined || seen.has(parent)) return false
    return leaving.has(parent) || isUnder(parent, new Set([...seen, parent]))
  }
  return new Set(station.sessions.flatMap((session) => (leaving.has(session.id) || isUnder(session.id, new Set([session.id])) ? [session.id] : [])))
}

/** The stations as they stand once the leaving subtrees are gone from them. */
export const withoutLeaving = (stations: readonly TendBoardStation[], leaving: ReadonlySet<string>): TendBoardStation[] =>
  stations.map((station) => {
    const gone = subtreeOf(station, leaving)
    if (gone.size === 0) return station
    const related = station.presentation?.relatedSessions
    return {
      ...station,
      sessions: station.sessions.filter((session) => !gone.has(session.id)),
      ...(station.presentation === undefined || related === undefined
        ? {}
        : {
            presentation: {
              ...station.presentation,
              relatedSessions: related.filter((entry) => !gone.has(entry.parent) && (entry.sessionId === null || !gone.has(entry.sessionId))),
            },
          }),
    }
  })

/** Which held ids the board still holds; the rest have left and are let go. */
const stillStanding = (leaving: ReadonlySet<string>, stations: readonly TendBoardStation[]): ReadonlySet<string> => {
  const standing = new Set(stations.flatMap((station) => station.sessions.map((session) => session.id)))
  return [...leaving].every((id) => standing.has(id)) ? leaving : new Set([...leaving].filter((id) => standing.has(id)))
}

export type Archiving = (sessionIds: readonly string[], answer: Promise<unknown>) => void

/** The board as the person asked for it, and the hand a press archives through. */
export const useLeaving = (stations: readonly TendBoardStation[]) => {
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    setLeaving((held) => stillStanding(held, stations))
  }, [stations])
  const archiving: Archiving = useCallback((sessionIds, answer) => {
    setLeaving((held) => new Set([...held, ...sessionIds]))
    answer.catch(() => setLeaving((held) => new Set([...held].filter((id) => !sessionIds.includes(id)))))
  }, [])
  const shown = useMemo(() => (leaving.size === 0 ? stations : withoutLeaving(stations, leaving)), [stations, leaving])
  return { stations: shown, archiving }
}
