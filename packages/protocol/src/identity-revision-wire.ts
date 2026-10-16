import { IDENTITY_REVISION_MOVED, IdentityRevisionMoved } from "../../tend/src/identity-revision"
import type { SessionIdentityAt } from "../../tend/src/handle"
import { decoderWith, decodeSessionRefs, type Refuse } from "./decode"

/** The refusal's fields as a wire error carries them beside its code and
 *  message. */
export type IdentityRevisionMovedWire = { sessionId: string; expected: number; current: SessionIdentityAt }

export const wireOfIdentityRevisionMoved = (refused: IdentityRevisionMoved): IdentityRevisionMovedWire =>
  ({ sessionId: refused.sessionId, expected: refused.expected, current: refused.current })

class Malformed extends Error {}

const refuse: Refuse = (detail) => {
  throw new Malformed(detail)
}

const decode = decoderWith(refuse)

const decodeMoved = (wire: unknown): IdentityRevisionMoved => {
  const moved = decode.expectExactRecord(wire, ["sessionId", "expected", "current"], "moved")
  const current = decode.expectExactRecord(moved.current, ["identityRevision", "displayName", "subtitle", "refs"], "moved.current")
  return new IdentityRevisionMoved(decode.expectString(moved.sessionId, "moved.sessionId"), decode.expectNonNegativeInteger(moved.expected, "moved.expected"), {
    identityRevision: decode.expectNonNegativeInteger(current.identityRevision, "moved.current.identityRevision"),
    displayName: decode.expectString(current.displayName, "moved.current.displayName"),
    subtitle: decode.expectNullableString(current.subtitle, "moved.current.subtitle"),
    refs: decodeSessionRefs(current.refs, "moved.current.refs", refuse),
  })
}

/** The refusal a wire error names by its code, rebuilt whole from the
 *  fields beside it; undefined for any other code or malformed fields. */
export const decodeIdentityRevisionMoved = (code: unknown, wire: unknown): IdentityRevisionMoved | undefined => {
  if (code !== IDENTITY_REVISION_MOVED) return undefined
  try {
    return decodeMoved(wire)
  } catch (error) {
    if (error instanceof Malformed) return undefined
    throw error
  }
}
