import type { TendBoardSession, TendBoardStation } from "../../../protocol/src/client"
import { shortMachine } from "../../../protocol/src/machine-names"

export type AskerStanding =
  | { readonly kind: "here"; readonly sessionId: string }
  | { readonly kind: "replaced"; readonly sessionId: string; readonly callsign: string }
  | { readonly kind: "out-of-reach"; readonly machine: string }
  | { readonly kind: "gone" }

type PlacedSession = Pick<TendBoardSession, "id" | "callsign" | "alive" | "refs" | "createdAt">

export type BoardPlace = { readonly id: TendBoardStation["id"]; readonly sessions: readonly PlacedSession[] }

const carriesEvery = (holder: PlacedSession, refs: NonNullable<PlacedSession["refs"]>): boolean =>
  refs.every((ref) => (holder.refs ?? []).some((held) => held.kind === ref.kind && held.id === ref.id))

const newestFirst = (left: PlacedSession, right: PlacedSession): number => (right.createdAt ?? "").localeCompare(left.createdAt ?? "")

export const askerStandingOf = (
  row: { readonly sessionId: string; readonly machine: string },
  board: readonly BoardPlace[],
  unreachable: boolean,
): AskerStanding => {
  if (unreachable) return { kind: "out-of-reach", machine: shortMachine(row.machine) }
  const station = board.find((place) => place.sessions.some((session) => session.id === row.sessionId))
  if (station === undefined) return { kind: "gone" }
  const asker = station.sessions.find((session) => session.id === row.sessionId)!
  const refs = asker.refs ?? []
  const successor = asker.alive || refs.length === 0
    ? undefined
    : station.sessions.filter((session) => session.id !== asker.id && session.alive && carriesEvery(session, refs)).sort(newestFirst)[0]
  return successor === undefined ? { kind: "here", sessionId: asker.id } : { kind: "replaced", sessionId: successor.id, callsign: successor.callsign }
}
