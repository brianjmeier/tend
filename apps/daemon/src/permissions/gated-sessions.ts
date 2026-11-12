import { TEND_DOOR, type GatedSession } from "../../../../packages/tend/src/index"
import type { SessionRecord, StateDocument } from "../state/state-document"
import { tendiesIn } from "../state/tendies"
import type { StationHealthSignal } from "../stations/station-health-watch"

type Board = Pick<StateDocument, "stations" | "tendies" | "agents">

const gates = (gated: readonly string[], session: SessionRecord): boolean =>
  gated.includes(TEND_DOOR) || (session.run?.kind === "conversation" && gated.includes(session.run.program))

/** The live board sessions whose calls the gate sends to `checker`, in board
 *  order, leaving out the checker's own and any that ended or rest; null when
 *  the daemon names another checker or none. */
export const gatedSessionsOf = (document: Board, checker: string): readonly GatedSession[] | null => {
  const permissions = document.agents?.permissions
  if (permissions?.checker !== checker) return null
  return tendiesIn(document)
    .filter(({ stationId, session }) => stationId !== checker && session.alive && gates(permissions.gated, session))
    .map(({ stationId, session }) => ({ sessionId: session.id, callsign: session.callsign, station: stationId, ...(session.parentId === undefined ? {} : { parentId: session.parentId }) }))
}

/** Fires when `checker`'s gated sessions change, and only then. */
export const gatedSessionChanges = (
  writer: { current(): Board; subscribe(listener: (document: Board) => void): () => void },
  checker: string,
): StationHealthSignal => ({
  subscribe: (listener) => {
    let key = JSON.stringify(gatedSessionsOf(writer.current(), checker))
    return writer.subscribe((document) => {
      const next = JSON.stringify(gatedSessionsOf(document, checker))
      if (next === key) return
      key = next
      listener()
    })
  },
})
