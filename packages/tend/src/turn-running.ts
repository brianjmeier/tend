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
