
import { daemonLog } from "./daemon-log"

export type Report = (message: string, detail?: unknown) => void

export const report: Report = (message, detail) => daemonLog.error(message, detail)

export const reporterOf = (own: Report | undefined): Report => own ?? report

export const reportFailure = (message: string, to: Report = report) =>
  (error: unknown): void => { to(message, error) }
