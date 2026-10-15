import type { SessionIdentityAt, SessionRef } from "./handle"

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

/** A session's identity whole, without its revision. */
export type IdentityOf = Omit<SessionIdentityAt, "identityRevision">

/** What a writer does to an identity, applied again to whatever stands
 *  whenever another rename lands first. It may throw to give up. */
export type IdentityChange = (identity: IdentityOf) => IdentityOf

export const RENAME_ATTEMPTS = 4

const isSameIdentity = (a: IdentityOf, b: IdentityOf): boolean =>
  a.displayName === b.displayName && a.subtitle === b.subtitle && JSON.stringify(a.refs) === JSON.stringify(b.refs)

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

/** The refusal's fields as a wire error carries them beside its code and
 *  message. */
export type IdentityRevisionMovedWire = { sessionId: string; expected: number; current: SessionIdentityAt }

export const wireOfIdentityRevisionMoved = (refused: IdentityRevisionMoved): IdentityRevisionMovedWire =>
  ({ sessionId: refused.sessionId, expected: refused.expected, current: refused.current })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const isRevision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const isTarget = (value: unknown): boolean => isObject(value) && typeof value.station === "string" && typeof value.desk === "string"

const isRef = (value: unknown): value is SessionRef =>
  isObject(value) && typeof value.kind === "string" && typeof value.id === "string" &&
  (value.url === undefined || typeof value.url === "string") && (value.target === undefined || isTarget(value.target))

const isIdentityAt = (value: unknown): value is SessionIdentityAt =>
  isObject(value) && isRevision(value.identityRevision) && typeof value.displayName === "string" &&
  (value.subtitle === null || typeof value.subtitle === "string") && Array.isArray(value.refs) && value.refs.every(isRef)

/** The refusal a wire error names by its code, rebuilt whole from the
 *  fields beside it; undefined for any other code or malformed fields. */
export const identityRevisionMovedOnWire = (code: unknown, wire: unknown): IdentityRevisionMoved | undefined =>
  code === IDENTITY_REVISION_MOVED && isObject(wire) && typeof wire.sessionId === "string" && isRevision(wire.expected) && isIdentityAt(wire.current)
    ? new IdentityRevisionMoved(wire.sessionId, wire.expected, wire.current)
    : undefined
