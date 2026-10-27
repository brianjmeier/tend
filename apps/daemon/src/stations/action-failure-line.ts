import { Refusal } from "../../../../packages/tend/src/refusals"
import type { DaemonLogLevel } from "../runtime/daemon-log"

const GIT_FATAL = /\bfatal:|\bexit 128\b|exited with code 128/u

export const actionFailureLine = (operation: string, error: unknown): { level: DaemonLogLevel; message: string } => {
  const message = error instanceof Error ? error.message : String(error)
  if (GIT_FATAL.test(message)) return { level: "error", message: `[tend] ${operation} failed: ${message}` }
  if (error instanceof Error && error.constructor !== Error && !(error instanceof Refusal) && error.name !== "Refusal") return { level: "error", message: `[tend] ${operation} threw ${error.name}: ${message}` }
  return { level: "warn", message: `[tend] ${operation} answered: ${message}` }
}
