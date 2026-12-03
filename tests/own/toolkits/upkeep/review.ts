import { done, doneAll, refused, type Answer, type Store, type Tend } from "tend"

import { blobText, gitRan } from "./backlog"
import { CHANGES_ASKED_AT_MOST, VERDICT_CHARS } from "./bounds"
import { marked } from "./brief"
import { handInKey, holdKey, verdictKey, type Bound, type Builds, type HandIn, type VerdictKind } from "./builds"
import { deskRead, type Desk } from "./desk"
import { boardReads, type BeingBuilt } from "./shown"
import { changesAskedOf, newestHandIn, verdictOn } from "./work"
import {
  blankWords,
  branchUnreadWords,
  COMMIT_WORDS,
  commitUnreadWords,
  HAND_IN_MAIN_UNREAD,
  HANDED_ALREADY,
  handedInWords,
  NO_CHANGE,
  noWorktreeWords,
  NOT_A_BUILDER_HAND_IN,
  NOT_A_REVIEWER,
  NOT_AHEAD,
  notBuildingHandInWords,
  notHeadWords,
  NOTHING_KEPT,
  notToldWords,
  overWords,
  POSTED,
  POSTED_ALREADY,
  REVIEW_GONE,
  REVIEW_MAIN_UNREAD,
  REVIEW_READS,
  CHANGES_SPENT,
  unchangedWords,
  underReviewWords,
} from "./words"

const COMMIT = /^[0-9a-f]{40}$/

export const isCommit = (said: string): boolean => said.length === 40 && COMMIT.test(said)

export const patchIdOf = (said: string): string => said.trim().split(" ", 1)[0] ?? ""

const NOTHING = new Uint8Array()

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).trim()

export type Patched = { readonly kind: "patch"; readonly base: string; readonly patch: string } | { readonly kind: "refused"; readonly why: string }

export const patchOf = async (tend: Tend, commit: string): Promise<Patched> => {
  const ahead = await gitRan(tend, ["rev-list", "--count", `origin/main..${commit}`], NOTHING)
  if (ahead.kind === "failed") return { kind: "refused", why: commitUnreadWords(ahead.why) }
  if (Number(textOf(ahead.out)) === 0) return { kind: "refused", why: NOT_AHEAD }
  const base = await gitRan(tend, ["merge-base", "origin/main", commit], NOTHING)
  if (base.kind === "failed") return { kind: "refused", why: commitUnreadWords(base.why) }
  const diff = await gitRan(tend, ["diff", "--binary", textOf(base.out), commit], NOTHING)
  if (diff.kind === "failed") return { kind: "refused", why: commitUnreadWords(diff.why) }
  const id = await gitRan(tend, ["patch-id", "--verbatim"], diff.out)
  if (id.kind === "failed") return { kind: "refused", why: commitUnreadWords(id.why) }
  const patch = patchIdOf(new TextDecoder().decode(id.out))
  return patch === "" ? { kind: "refused", why: NO_CHANGE } : { kind: "patch", base: textOf(base.out), patch }
}

export type Approval = { readonly kind: "approved"; readonly round: number } | { readonly kind: "not approved"; readonly why: string }

export const approvedChange = (builds: Builds, builder: string, patch: string): Approval => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return { kind: "not approved", why: "the Builder handed nothing in for review" }
  const verdict = verdictOn(builds, newest)
  if (verdict === null) return { kind: "not approved", why: `its round ${newest.round} has no verdict yet` }
  if (verdict.verdict !== "approved") return { kind: "not approved", why: `${verdict.reviewerName} asked for changes in round ${newest.round}` }
  return verdict.patch === patch ? { kind: "approved", round: newest.round } : { kind: "not approved", why: `this change is not the one ${verdict.reviewerName} approved in round ${newest.round}: hand it in again` }
}

export const heldByUpkeep = (store: Store, desk: Desk, one: BeingBuilt, bound: Bound): Promise<boolean> => {
  const blob = desk.seen.find((seen) => seen.ticket.path === one.path)?.ticket.blob
  if (blob === undefined) return Promise.resolve(false)
  return store.update(holdKey(one.path, blob), (stored) => (stored !== null ? stored : { by: "upkeep", path: one.path, blob, briefed: one.briefed, tendy: String(one.tendy), bound, at: desk.now })).then((written) => written.kind === "written")
}

type HandedIn = { readonly kind: "kept" } | { readonly kind: "taken" } | { readonly kind: "closed" }

const keptHandIn = async (store: Store, handIn: HandIn): Promise<HandedIn> => {
  const won = { now: false }
  const written = await store.update(handInKey(handIn.builder, handIn.round), (stored) => {
    if (stored !== null) return stored
    won.now = true
    return handIn
  })
  if (written.kind === "closed") return { kind: "closed" }
  return won.now ? { kind: "kept" } : { kind: "taken" }
}

const notBuilding = (desk: Desk, builder: string): Answer => {
  const started = desk.builds.starts.filter((one) => one.kind === "started" && one.tendy === builder)
  const last = started.at(-1)
  if (last === undefined) return refused("denied", NOT_A_BUILDER_HAND_IN)
  const reads = boardReads(desk.seen, desk.asked, desk.worked, desk.builds, desk.now, last.path)
  return refused("denied", notBuildingHandInWords(reads === null ? last.path : reads))
}

const headOf = async (tend: Tend, owner: Tend, commit: string): Promise<Answer | null> => {
  const place = await tend.worktree()
  if (place.kind === "none") return refused("invalid", noWorktreeWords(place.why))
  const branch = String(place.branch)
  const head = await gitRan(owner, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`], NOTHING)
  if (head.kind === "failed") return refused("invalid", branchUnreadWords(branch, head.why))
  return textOf(head.out) === commit ? null : refused("invalid", notHeadWords(branch, textOf(head.out)))
}

const waitsOnReview = (builds: Builds, builder: string): Answer | null => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return null
  const verdict = verdictOn(builds, newest)
  if (verdict === null) return refused("invalid", underReviewWords(newest.round))
  if (changesAskedOf(builds, builder) >= CHANGES_ASKED_AT_MOST) return refused("denied", CHANGES_SPENT)
  return builds.told.some((one) => one.builder === builder && one.round === newest.round) ? null : refused("invalid", notToldWords(newest.round))
}

type Round = { readonly kind: "round"; readonly round: number } | { readonly kind: "refused"; readonly answer: Answer }

const roundOf = (builds: Builds, builder: string, patch: string): Round => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return { kind: "round", round: 1 }
  const verdict = verdictOn(builds, newest)
  if (verdict !== null && newest.patch === patch) return { kind: "refused", answer: refused("invalid", unchangedWords(newest.round, verdict.verdict, verdict.reviewerName)) }
  return { kind: "round", round: newest.round + 1 }
}

export const handIn = async (tend: Tend, input: { readonly commit: string }, owner: Tend): Promise<Answer> => {
  if (!isCommit(input.commit)) return refused("invalid", COMMIT_WORDS)
  if (tend.caller.kind !== "tendy") return refused("denied", NOT_A_BUILDER_HAND_IN)
  const builder = String(tend.caller.who.tendy)
  const read = await deskRead(owner)
  if (read.kind === "unread") return refused("unreachable", HAND_IN_MAIN_UNREAD)
  const desk = read.desk
  const mine = desk.building.find((one) => String(one.tendy) === builder)
  if (mine === undefined) return notBuilding(desk, builder)
  const waits = waitsOnReview(desk.builds, builder)
  if (waits !== null) return waits
  const notHead = await headOf(tend, owner, input.commit)
  if (notHead !== null) return notHead
  const patched = await patchOf(owner, input.commit)
  if (patched.kind === "refused") return refused("invalid", patched.why)
  const next = roundOf(desk.builds, builder, patched.patch)
  if (next.kind === "refused") return next.answer
  const round = next.round
  const kept = await keptHandIn(owner.store, { builder, path: mine.path, briefed: mine.briefed, commit: input.commit, base: patched.base, patch: patched.patch, round, at: desk.now })
  if (kept.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  return kept.kind === "taken" ? refused("invalid", HANDED_ALREADY) : done("handedIn", handedInWords(round))
}

type Reading = { readonly kind: "reading"; readonly desk: Desk; readonly handIn: HandIn; readonly reviewer: string } | { readonly kind: "refused"; readonly answer: Answer }

const readingOf = async (tend: Tend, owner: Tend): Promise<Reading> => {
  if (tend.caller.kind !== "tendy") return { kind: "refused", answer: refused("denied", NOT_A_REVIEWER) }
  const reviewer = String(tend.caller.who.tendy)
  const read = await deskRead(owner)
  if (read.kind === "unread") return { kind: "refused", answer: refused("unreachable", REVIEW_MAIN_UNREAD) }
  const desk = read.desk
  const review = desk.builds.reviews.find((one) => one.kind === "started" && one.tendy === reviewer)
  if (review === undefined) return { kind: "refused", answer: refused("denied", NOT_A_REVIEWER) }
  if (desk.builds.verdicts.some((one) => one.builder === review.builder && one.round === review.round)) return { kind: "refused", answer: refused("invalid", POSTED_ALREADY) }
  const named = desk.building.find((one) => one.stage.kind === "reviewing" && String(one.stage.reviewer) === reviewer)
  const handIn = named === undefined ? null : newestHandIn(desk.builds, String(named.tendy))
  if (handIn === null || handIn.builder !== review.builder || handIn.round !== review.round) return { kind: "refused", answer: refused("gone", REVIEW_GONE) }
  return { kind: "reading", desk, handIn, reviewer }
}

export const reviewWork = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const reading = await readingOf(tend, owner)
  if (reading.kind === "refused") return reading.answer
  const { handIn } = reading
  const spec = await blobText(owner, handIn.briefed).then(
    (said) => marked(said),
    () => null,
  )
  if (spec === null) return refused("unreachable", REVIEW_MAIN_UNREAD)
  return doneAll({ read: REVIEW_READS, round: handIn.round, commit: handIn.commit, range: `${handIn.base}..${handIn.commit}`, ticket: handIn.path, spec })
}

const VERDICT_OF: { readonly [Said in "approve" | "ask for changes"]: VerdictKind } = { approve: "approved", "ask for changes": "changes asked" }

const wordsWrong = (said: string): string | null => {
  const length = [...said].length
  if (length > VERDICT_CHARS) return overWords("verdict's words", length, VERDICT_CHARS)
  return said.trim() === "" ? blankWords("verdict's words") : null
}

export const reviewPost = async (tend: Tend, input: { readonly verdict: "approve" | "ask for changes"; readonly words: string }, owner: Tend): Promise<Answer> => {
  const wrong = wordsWrong(input.words)
  if (wrong !== null) return refused("invalid", wrong)
  const reading = await readingOf(tend, owner)
  if (reading.kind === "refused") return reading.answer
  const { handIn, desk, reviewer } = reading
  const name = desk.standing.reviewer(reviewer)?.name ?? reviewer
  const verdict = { builder: handIn.builder, round: handIn.round, verdict: VERDICT_OF[input.verdict], words: input.words, reviewer, reviewerName: name, commit: handIn.commit, patch: handIn.patch, at: desk.now }
  const won = { now: false }
  const written = await owner.store.update(verdictKey(handIn.builder, handIn.round), (stored) => {
    if (stored !== null) return stored
    won.now = true
    return verdict
  })
  if (written.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  return won.now ? done("posted", POSTED) : refused("invalid", POSTED_ALREADY)
}
