import { expect, test } from "bun:test"

import type { SessionIdentityAt } from "../../tend/src/handle"
import { IdentityRevisionMoved, isIdentityRevisionMoved } from "../../tend/src/identity-revision"
import { decodeIdentityRevisionMoved, wireOfIdentityRevisionMoved } from "./identity-revision-wire"

const at = (identityRevision: number, displayName: string, refs: SessionIdentityAt["refs"] = []): SessionIdentityAt => ({ identityRevision, displayName, subtitle: null, refs })

test("the refusal crosses the wire whole: its code, message and the identity that stands; anything else is not one", () => {
  const refused = new IdentityRevisionMoved("s1", 0, at(1, "Theirs", [{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }]))
  const wire = JSON.parse(JSON.stringify(wireOfIdentityRevisionMoved(refused))) as unknown
  const decoded = decodeIdentityRevisionMoved(refused.code, wire)
  expect(isIdentityRevisionMoved(decoded)).toBe(true)
  expect(decoded).toMatchObject({ message: refused.message, sessionId: "s1", expected: 0, current: refused.current })
  expect(decodeIdentityRevisionMoved("transfer-not-held", wire)).toBeUndefined()
  expect(decodeIdentityRevisionMoved(refused.code, { sessionId: "s1", expected: 0, current: { displayName: "x" } })).toBeUndefined()
})
