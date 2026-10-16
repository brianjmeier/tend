import { expect, test } from "bun:test"

import { IdentityRevisionMoved } from "../../../tend/src/identity-revision"
import type { SessionIdentityAt } from "../../../tend/src/index"
import { renameAsPerson } from "./person-rename"

const shown = { id: "s1", identityRevision: 1, displayName: "Builder", refs: [{ kind: "ticket", id: "THE-1" }] }

const daemon = (first: SessionIdentityAt) => {
  let current = first
  const asked: { displayName: string; expectedIdentityRevision: number }[] = []
  const rename = async (id: string, identity: { displayName: string; expectedIdentityRevision: number }) => {
    asked.push(identity)
    if (identity.expectedIdentityRevision !== current.identityRevision) throw new IdentityRevisionMoved(id, identity.expectedIdentityRevision, current)
    current = { ...current, displayName: identity.displayName, identityRevision: current.identityRevision + 1 }
  }
  return { rename, asked, current: () => current }
}

test("the person's rename lands on the revision the board showed", async () => {
  const world = daemon({ identityRevision: 1, displayName: "Builder", subtitle: null, refs: shown.refs })
  await renameAsPerson(world.rename, shown, "Mine")
  expect(world.asked).toEqual([{ displayName: "Mine", expectedIdentityRevision: 1 }])
})

test("a rename that only changed what the person did not touch is taken over: the person's name lands on the identity that stands, unasked", async () => {
  const world = daemon({ identityRevision: 2, displayName: "Builder", subtitle: null, refs: [...shown.refs, { kind: "project", id: "p1" }] })
  await renameAsPerson(world.rename, shown, "Mine")
  expect(world.asked).toEqual([{ displayName: "Mine", expectedIdentityRevision: 1 }, { displayName: "Mine", expectedIdentityRevision: 2 }])
  expect(world.current()).toMatchObject({ displayName: "Mine", refs: [...shown.refs, { kind: "project", id: "p1" }] })
})

test("when someone renamed the session meanwhile the person is told so in plain words, and nothing is renamed over it", async () => {
  const world = daemon({ identityRevision: 2, displayName: "Fix the namer", subtitle: null, refs: shown.refs })
  await expect(renameAsPerson(world.rename, shown, "Mine")).rejects.toThrow(/^Someone renamed this session just now: Fix the namer$/)
  expect(world.asked).toHaveLength(1)
  expect(world.current().displayName).toBe("Fix the namer")
})
