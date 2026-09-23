/**
 * Where a daemon failure goes when it has no caller left to reject into: the
 * one reporter, speaking through the daemon log (`daemon-log.ts`) so a line
 * carries a time, a level and the error's stack and cause chain, and lands
 * in `<state>/daemon.log` rather than a stderr nobody reads in the field.
 *
 * Owners take a `Report` in their options — for tests, which hand in their
 * own and read what was said, and for the few that route a failure somewhere
 * narrower; `report` is the default they fall back to. Nothing rebinds it:
 * a test that wants the lines injects a reporter into the owner it drives.
 */

import { daemonLog } from "./daemon-log"

export type Report = (message: string, detail?: unknown) => void

/** The default reporter — an `error` line in the daemon log. */
export const report: Report = (message, detail) => daemonLog.error(message, detail)

/** An owner's own reporter, or the daemon's. */
export const reporterOf = (own: Report | undefined): Report => own ?? report

/** `.catch(reportFailure("… did not close cleanly:"))` — a rejection handler
 *  that delivers the failure under the given sentence. */
export const reportFailure = (message: string, to: Report = report) =>
  (error: unknown): void => { to(message, error) }
