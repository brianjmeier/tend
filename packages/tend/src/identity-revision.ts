import { canonicalJson } from "./canonical-json"
import type { SessionIdentityAt } from "./handle"
import { carriesCode } from "./error-code"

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

export const isIdentityRevisionMoved = (error: unknown): error is IdentityRevisionMoved => carriesCode(error, IDENTITY_REVISION_MOVED)

/** A session's identity whole, without its revision. */
export type IdentityOf = Omit<SessionIdentityAt, "identityRevision">

/** What a writer does to an identity, applied again to whatever stands
 *  whenever another rename lands first. It may throw to give up. */
export type IdentityChange = (identity: IdentityOf) => IdentityOf

export const RENAME_ATTEMPTS = 4

const isSameIdentity = (a: IdentityOf, b: IdentityOf): boolean =>
  a.displayName === b.displayName && a.subtitle === b.subtitle && canonicalJson(a.refs) === canonicalJson(b.refs)

/** Renames by `change` from the identity `at` read, and when another rename
 *  landed first applies `change` to the identity the refusal carries and
 *  renames from its revision, at most `attempts` times in all. A change
 *  that changes nothing renames nothing. */
export const renameFrom = async (
  rename: (identity: IdentityOf, expectedIdentityRevision: number) => Promise<unknown>,
  { identityRevision, ...identity }: SessionIdentityAt,
  change: IdentityChange,
  attempts: number,
): Promise<void> => {
  const next = change(identity)
  if (isSameIdentity(identity, next)) return
  try {
    await rename(next, identityRevision)
  } catch (error) {
    if (!isIdentityRevisionMoved(error) || attempts === 1) throw error
    await renameFrom(rename, error.current, change, attempts - 1)
  }
}
