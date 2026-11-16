import { carriesCode } from "./error-code"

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

export const isTurnNotRunning = (error: unknown): error is TurnNotRunning => carriesCode(error, TURN_NOT_RUNNING)

export const PROGRAM_BUSY = "program-busy" as const

export type ProgramBusyReason = "compacting" | "switching-program"

/** The recipient could not take a prompt for a while: its program is
 *  compacting, or Tend is switching its program. The state ends by itself,
 *  and nothing was written. The message is the refusal's own words. */
export class ProgramBusy extends Error {
  readonly code = PROGRAM_BUSY
  constructor(readonly sessionId: string, readonly reason: ProgramBusyReason, said: string) {
    super(said)
    this.name = "ProgramBusy"
  }
}

export const isProgramBusy = (error: unknown): error is ProgramBusy => carriesCode(error, PROGRAM_BUSY)

export const SESSION_RESTING = "session-resting" as const

/** The recipient's program is not running, so nothing was written: it is
 *  resting, or its record has not yet caught up with its program ending. */
export class SessionResting extends Error {
  readonly code = SESSION_RESTING
  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" is resting — revive it first.`)
    this.name = "SessionResting"
  }
}

export const isSessionResting = (error: unknown): error is SessionResting => carriesCode(error, SESSION_RESTING)

export const RUNNING_NEEDS_STEER = "running-needs-steer" as const

export type RunningUnsteered = "queued" | "unsteerable"

const unsteeredWords = (sessionId: string, why: RunningUnsteered): string =>
  why === "queued"
    ? `A send that reaches only a running turn steers into it; a queued delivery would wait for the turn to end and start the next one. Nothing was written to "${sessionId}".`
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

export const isRunningNeedsSteer = (error: unknown): error is RunningNeedsSteer => carriesCode(error, RUNNING_NEEDS_STEER)

export const SESSION_NOT_FOUND = "session-not-found" as const

/** The session named is neither on the board nor in the archive: it was
 *  deleted, or never was. */
export class SessionNotFound extends Error {
  readonly code = SESSION_NOT_FOUND
  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" does not exist.`)
    this.name = "SessionNotFound"
  }
}

export const isSessionNotFound = (error: unknown): error is SessionNotFound => carriesCode(error, SESSION_NOT_FOUND)
