import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionRecord } from "../state/state-document"

export const requireRevisionShape = (expectedInputRevision: number | undefined): void => {
  if (expectedInputRevision !== undefined && (!Number.isSafeInteger(expectedInputRevision) || expectedInputRevision < 0)) {
    speakably("expectedInputRevision must be a nonnegative safe integer.")
  }
}

export const requireExpectedRevision = (session: SessionRecord, expectedInputRevision: number | undefined): void => {
  const current = session.inputRevision ?? 0
  if (expectedInputRevision !== undefined && expectedInputRevision !== current) {
    speakably(`The session "${session.id}" input revision changed; expected ${expectedInputRevision}, current ${current}.`)
  }
}
