import { refused, type Answer, type Tend } from "tend"

import { gitRan, README } from "./backlog"
import { CHANGES_ASKED_AT_MOST } from "./bounds"
import type { Builds } from "./builds"
import { headerOf, landedOf } from "./parse"
import { approvedChange, buildingOf, headOf, patchOf } from "./review"
import { changesAskedOf } from "./work"
import { writtenOf } from "./written"
import { besideWords, changesSpentWords, fixItselfWords, headUnreadWords, landedElsewhereWords, mergeWords, noLandedWords, notClosedWords, notLandedWords, ticketGoneWords } from "./words"

const NOTHING = new Uint8Array()

const SHORT_NAME = /^[0-9a-f]{7,40}$/

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

type Approved = { readonly kind: "approved" } | { readonly kind: "not approved"; readonly why: string }

const approvalOf = async (owner: Tend, builds: Builds, builder: string, commit: string): Promise<Approved> => {
  const patched = await patchOf(owner, commit)
  if (patched.kind === "refused") return { kind: "not approved", why: patched.why }
  const approval = approvedChange(builds, builder, patched.patch)
  return approval.kind === "approved" ? { kind: "approved" } : approval
}

const fixRefused = async (owner: Tend, builds: Builds, builder: string, head: string, fix: string): Promise<Answer | null> => {
  const ofFix = await approvalOf(owner, builds, builder, fix)
  if (ofFix.kind === "approved") return null
  const ofHead = await approvalOf(owner, builds, builder, head)
  return refused("invalid", ofHead.kind === "approved" ? fixItselfWords(head) : notLandedWords(ofFix.why))
}

const besideRefused = async (owner: Tend, path: string, head: string, fix: string): Promise<Answer | null> => {
  const changed = await gitRan(owner, ["diff", "--name-only", "--no-renames", "-z", fix, head], NOTHING)
  if (changed.kind === "failed") return refused("invalid", headUnreadWords(changed.why))
  const beside = textOf(changed.out)
    .split("\0")
    .find((one) => one !== "" && one !== path && one !== README)
  return beside === undefined ? null : refused("invalid", besideWords(beside))
}

const namesFix = (landed: string, fix: string): boolean => SHORT_NAME.test(landed) && fix.startsWith(landed)

const closedRefused = async (owner: Tend, path: string, head: string, fix: string): Promise<Answer | null> => {
  const ticket = await gitRan(owner, ["cat-file", "blob", `${head}:${path}`], NOTHING)
  if (ticket.kind === "failed") return refused("invalid", ticketGoneWords(path))
  const text = textOf(ticket.out)
  const status = writtenOf(headerOf(text).status)
  if (status.kind === "unreadable") return refused("invalid", notClosedWords(`"${status.status}"`, fix))
  if (status.written !== "done") return refused("invalid", notClosedWords(status.written, fix))
  const landed = landedOf(text)
  if (landed === null) return refused("invalid", noLandedWords(fix))
  return namesFix(landed, fix) ? null : refused("invalid", landedElsewhereWords(landed, fix))
}

export const land = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const building = await buildingOf(tend, owner, "land")
  if (building.kind === "refused") return building.answer
  const { desk, mine, builder } = building
  const read = await headOf(tend, owner, "land")
  if (read.kind === "refused") return read.answer
  const { head } = read
  if (changesAskedOf(desk.builds, builder) >= CHANGES_ASKED_AT_MOST) return refused("denied", changesSpentWords("land"))
  const parents = await gitRan(owner, ["rev-list", "--parents", "--max-count=1", head], NOTHING)
  if (parents.kind === "failed") return refused("invalid", headUnreadWords(parents.why))
  const [, fix, ...more] = textOf(parents.out).trim().split(" ")
  if (more.length > 0) return refused("invalid", mergeWords(head))
  if (fix === undefined) return refused("invalid", headUnreadWords("it has no parent"))
  const notApproved = await fixRefused(owner, desk.builds, builder, head, fix)
  if (notApproved !== null) return notApproved
  const beside = await besideRefused(owner, mine.path, head, fix)
  if (beside !== null) return beside
  const notClosed = await closedRefused(owner, mine.path, head, fix)
  return notClosed ?? tend.land()
}
