import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionRecord } from "../state/state-document"

export const requireRevisionShape = (expected: number | undefined, field: string): void => {
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected < 0)) {
    speakably(`${field} must be a nonnegative safe integer.`)
  }
}

export const requireExpectedRevision = (session: SessionRecord, expectedInputRevision: number | undefined): void => {
  const current = session.inputRevision ?? 0
  if (expectedInputRevision !== undefined && expectedInputRevision !== current) {
    speakably(`The session "${session.id}" input revision changed; expected ${expectedInputRevision}, current ${current}.`)
  }
}

export const advancedInputRevisionOf = (session: SessionRecord): number => {
  const current = session.inputRevision ?? 0
  if (current >= Number.MAX_SAFE_INTEGER) speakably(`The session "${session.id}" input revision cannot advance further.`)
  return current + 1
}
