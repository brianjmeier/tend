import { placeWordsOf } from "./machines"
import type { WorkState } from "./state"

const MINUTE_MS = 60_000

const span = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE_MS)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`
}

export const WAITING_FOR_AN_AGENT = "waiting for an agent"

export const NEEDS_YOU = "needs you"

export const STALLED = "Stalled"

export const missedWords = (owedTo: string | null): string => `${STALLED} · No result${owedTo === null ? "" : ` for ${owedTo}`} after a reminder`

export const workWords = (state: WorkState): string => {
  switch (state.kind) {
    case "working":
      return "working"
    case "stalled":
      return `silent ${span(state.silentFor)}`
    case "missed":
      return missedWords(state.owedTo)
    case "waits":
      return `waits for ${state.forStep}`
    case "idle":
      return "idle"
    case "waitingOnYou":
    case "chooses":
      return NEEDS_YOU
    case "held":
      return WAITING_FOR_AN_AGENT
    case "stoppedByDaemon":
      return state.revival.kind === "refused" ? "not revived after a restart" : "interrupted by a restart"
    case "moving":
      return `moving to ${placeWordsOf(state.to)}`
  }
}
