export const TURN_NOT_RUNNING = "turn-not-running" as const

/** A send that asked to reach only a running turn found its recipient's
 *  turn not running: nothing was written, and nothing was started. */
export class TurnNotRunning extends Error {
  readonly code = TURN_NOT_RUNNING
  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" is not running a turn; a send that reaches only a running turn was not written.`)
    this.name = "TurnNotRunning"
  }
}

export const isTurnNotRunning = (error: unknown): error is TurnNotRunning =>
  error instanceof Error && (error as { code?: unknown }).code === TURN_NOT_RUNNING

export const RUNNING_NEEDS_STEER = "running-needs-steer" as const

export type RunningUnsteered = "queued" | "unsteerable"

const unsteeredWords = (sessionId: string, why: RunningUnsteered): string =>
  why === "queued"
    ? `A send that reaches only a running turn steers into it; delivery "queue" would wait for the turn to end and start the next one. Nothing was written to "${sessionId}".`
    : `The program of "${sessionId}" cannot be steered, so a send that reaches only a running turn would wait for the turn to end and start the next one. Nothing was written.`

/** A send that asked to reach only a running turn could reach it only
 *  after the turn ends: it was queued, or the recipient's program cannot be
 *  steered. Nothing was written. */
export class RunningNeedsSteer extends Error {
  readonly code = RUNNING_NEEDS_STEER
  constructor(readonly sessionId: string, readonly why: RunningUnsteered) {
    super(unsteeredWords(sessionId, why))
    this.name = "RunningNeedsSteer"
  }
}

export const isRunningNeedsSteer = (error: unknown): error is RunningNeedsSteer =>
  error instanceof Error && (error as { code?: unknown }).code === RUNNING_NEEDS_STEER
