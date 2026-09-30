/**
 * A station owned by a session lives and dies with that session; it is
 * never in the stations root, so the shell never draws it as a rail
 * section or a top-level ⌘K station — it nests under its owner wherever
 * the owner's row is drawn.
 */

import type { TendBoardStation } from "../../../protocol/src/client"

export const ownerSessionIdOf = (station: Pick<TendBoardStation, "ownerSessionId">): string | undefined =>
  station.ownerSessionId === undefined || station.ownerSessionId.length === 0 ? undefined : station.ownerSessionId

export const isOwnedStation = (station: Pick<TendBoardStation, "ownerSessionId">): boolean =>
  ownerSessionIdOf(station) !== undefined

/** The session that owns a station, wherever on the snapshot it sits. */
export const ownerOf = (
  station: Pick<TendBoardStation, "ownerSessionId">,
  stations: readonly Pick<TendBoardStation, "sessions">[],
): TendBoardStation["sessions"][number] | undefined => {
  const ownerId = ownerSessionIdOf(station)
  if (ownerId === undefined) return undefined
  for (const candidate of stations) {
    const owner = candidate.sessions.find((session) => session.id === ownerId)
    if (owner !== undefined) return owner
  }
  return undefined
}
