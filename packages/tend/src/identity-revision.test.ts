import { expect, test } from "bun:test"

import type { SessionIdentityAt } from "./handle"
import { IdentityRevisionMoved, RENAME_ATTEMPTS, renameFrom, type IdentityChange } from "./identity-revision"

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

test("refs that differ only in their keys' order are the same identity, and rename nothing", async () => {
  const session = standing(at(3, "Builder", [{ kind: "pr", id: "#1", target: { station: "prs", desk: "1" } }]))
  const reordered: IdentityChange = (identity) => ({ ...identity, refs: [{ id: "#1", target: { desk: "1", station: "prs" }, kind: "pr" }] })
  await renameFrom(session.rename, session.current(), reordered, RENAME_ATTEMPTS)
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
