import type { SessionIdentityAt } from "./handle"

export const IDENTITY_REVISION_MOVED = "identity-revision-moved" as const

/** A rename named an identity revision another rename has moved past:
 *  `current` is the identity that landed, to apply the change to again. */
export class IdentityRevisionMoved extends Error {
  readonly code = IDENTITY_REVISION_MOVED
  constructor(readonly sessionId: string, readonly expected: number, readonly current: SessionIdentityAt) {
    super(`The session "${sessionId}" identity revision changed; expected ${expected}, current ${current.identityRevision}. Read it again and rename from revision ${current.identityRevision}.`)
    this.name = "IdentityRevisionMoved"
  }
}

export const isIdentityRevisionMoved = (error: unknown): error is IdentityRevisionMoved =>
  error instanceof Error && (error as { code?: unknown }).code === IDENTITY_REVISION_MOVED
