import { expect, test } from "bun:test"

import type { SessionIdentityAt } from "./handle"
import { IdentityRevisionMoved, identityRevisionMovedOnWire, isIdentityRevisionMoved, RENAME_ATTEMPTS, renameFrom, wireOfIdentityRevisionMoved, type IdentityChange } from "./identity-revision"

const at = (identityRevision: number, displayName: string, refs: SessionIdentityAt["refs"] = []): SessionIdentityAt => ({ identityRevision, displayName, subtitle: null, refs })

const standing = (first: SessionIdentityAt) => {
  let current = first
  const renames: { displayName: string; expected: number }[] = []
  const rename = async (identity: Omit<SessionIdentityAt, "identityRevision">, expected: number) => {
    renames.push({ displayName: identity.displayName, expected })
    if (expected !== current.identityRevision) throw new IdentityRevisionMoved("s1", expected, current)
    current = { ...identity, identityRevision: current.identityRevision + 1 }
  }
  return { rename, renames, current: () => current, landElsewhere: (next: SessionIdentityAt) => { current = next } }
}

const renamedTo = (displayName: string): IdentityChange => (identity) => ({ ...identity, displayName })

test("a change refused because another rename landed is applied again to the identity the refusal carries, and renamed from its revision", async () => {
  const session = standing(at(0, "Builder"))
  session.landElsewhere(at(1, "Builder", [{ kind: "pr", id: "#1" }]))
  await renameFrom(session.rename, at(0, "Builder"), renamedTo("Mine"), RENAME_ATTEMPTS)
  expect(session.renames).toEqual([{ displayName: "Mine", expected: 0 }, { displayName: "Mine", expected: 1 }])
  expect(session.current()).toEqual({ identityRevision: 2, displayName: "Mine", subtitle: null, refs: [{ kind: "pr", id: "#1" }] })
})

test("a change that changes nothing renames nothing", async () => {
  const session = standing(at(3, "Builder"))
  await renameFrom(session.rename, at(3, "Builder"), renamedTo("Builder"), RENAME_ATTEMPTS)
  expect(session.renames).toEqual([])
})

test("a change that refuses on the identity the refusal carries stops there with its own words", async () => {
  const session = standing(at(0, "Builder"))
  session.landElsewhere(at(1, "Theirs"))
  const unlessMoved: IdentityChange = (identity) => {
    if (identity.displayName !== "Builder") throw new Error(`moved to ${identity.displayName}`)
    return { ...identity, displayName: "Mine" }
  }
  await expect(renameFrom(session.rename, at(0, "Builder"), unlessMoved, RENAME_ATTEMPTS)).rejects.toThrow("moved to Theirs")
  expect(session.renames).toHaveLength(1)
})

test("the refusal crosses the wire whole: its code, message and the identity that stands; anything else is not one", () => {
  const refused = new IdentityRevisionMoved("s1", 0, at(1, "Theirs", [{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }]))
  const wire = JSON.parse(JSON.stringify(wireOfIdentityRevisionMoved(refused))) as unknown
  const decoded = identityRevisionMovedOnWire(refused.code, wire)
  expect(isIdentityRevisionMoved(decoded)).toBe(true)
  expect(decoded).toMatchObject({ message: refused.message, sessionId: "s1", expected: 0, current: refused.current })
  expect(identityRevisionMovedOnWire("transfer-not-held", wire)).toBeUndefined()
  expect(identityRevisionMovedOnWire(refused.code, { sessionId: "s1", expected: 0, current: { displayName: "x" } })).toBeUndefined()
})
