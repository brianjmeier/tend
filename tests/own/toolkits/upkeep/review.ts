import { decodeWith, done, getTendy, json, list, real, refused, struct, text, words, type Answer, type Json, type Store, type Tend } from "tend"

import { gitRan } from "./backlog"
import { CHANGES_ASKED_AT_MOST, VERDICT_CHARS } from "./bounds"
import { buildsKept, handInKey, holdKey, verdictCodec, verdictKey, type Bound, type Builds, type HandIn, type Verdict, type VerdictKind } from "./builds"
import { deskRead, type Desk } from "./desk"
import { boardReads, type BeingBuilt } from "./shown"
import { changesAskedOf, newestHandIn, verdictOn } from "./work"
import {
  actMainUnreadWords,
  blankWords,
  branchUnreadWords,
  changesAskedWords,
  COMMIT_WORDS,
  commitUnreadWords,
  HANDED_ALREADY,
  handedInWords,
  NO_CHANGE,
  noVerdictWords,
  noWorktreeWords,
  NOT_A_REVIEWER,
  notTheHandInWords,
  NOT_AHEAD,
  notABuilderWords,
  notBuildingActWords,
  notHeadWords,
  NOTHING_HANDED_IN,
  notTheApprovedWords,
  NOTHING_KEPT,
  notToldWords,
  overWords,
  POSTED,
  POSTED_ALREADY,
  changesSpentWords,
  unchangedWords,
  underReviewWords,
  type Act,
} from "./words"

const COMMIT = /^[0-9a-f]{40}$/

export const isCommit = (said: string): boolean => said.length === 40 && COMMIT.test(said)

export const patchIdOf = (said: string): string => said.trim().split(" ", 1)[0] ?? ""

const NOTHING = new Uint8Array()

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).trim()

export type Patched = { readonly kind: "patch"; readonly base: string; readonly patch: string } | { readonly kind: "refused"; readonly why: string }

type Based = { readonly kind: "base"; readonly base: string } | { readonly kind: "refused"; readonly why: string }

export const baseOf = async (tend: Tend, commit: string): Promise<Based> => {
  const ahead = await gitRan(tend, ["rev-list", "--count", `origin/main..${commit}`], NOTHING)
  if (ahead.kind === "failed") return { kind: "refused", why: commitUnreadWords(ahead.why) }
  if (Number(textOf(ahead.out)) === 0) return { kind: "refused", why: NOT_AHEAD }
  const base = await gitRan(tend, ["merge-base", "origin/main", commit], NOTHING)
  return base.kind === "failed" ? { kind: "refused", why: commitUnreadWords(base.why) } : { kind: "base", base: textOf(base.out) }
}

export const patchOn = async (tend: Tend, base: string, commit: string): Promise<Patched> => {
  const diff = await gitRan(tend, ["diff", "--binary", base, commit], NOTHING)
  if (diff.kind === "failed") return { kind: "refused", why: commitUnreadWords(diff.why) }
  const id = await gitRan(tend, ["patch-id", "--verbatim"], diff.out)
  if (id.kind === "failed") return { kind: "refused", why: commitUnreadWords(id.why) }
  const patch = patchIdOf(new TextDecoder().decode(id.out))
  return patch === "" ? { kind: "refused", why: NO_CHANGE } : { kind: "patch", base, patch }
}

export const patchOf = async (tend: Tend, commit: string): Promise<Patched> => {
  const based = await baseOf(tend, commit)
  return based.kind === "refused" ? based : patchOn(tend, based.base, commit)
}

export type Approval = { readonly kind: "approved"; readonly round: number } | { readonly kind: "not approved"; readonly why: string }

export const approvedChange = (builds: Builds, builder: string, patch: string): Approval => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return { kind: "not approved", why: NOTHING_HANDED_IN }
  const verdict = verdictOn(builds, newest)
  if (verdict === null) return { kind: "not approved", why: noVerdictWords(newest.round) }
  if (verdict.verdict !== "approved") return { kind: "not approved", why: changesAskedWords(verdict.reviewerName, newest.round) }
  return verdict.patch === patch ? { kind: "approved", round: newest.round } : { kind: "not approved", why: notTheApprovedWords(verdict.reviewerName, newest.round) }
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

const notBuilding = (desk: Desk, builder: string, act: Act): Answer => {
  const started = desk.builds.starts.filter((one) => one.kind === "started" && one.tendy === builder)
  const last = started.at(-1)
  if (last === undefined) return refused("denied", notABuilderWords(act))
  const reads = boardReads(desk.seen, desk.asked, desk.worked, desk.builds, desk.now, last.path)
  return refused("denied", notBuildingActWords(act, reads === null ? last.path : reads))
}

export type Building = { readonly kind: "building"; readonly desk: Desk; readonly mine: BeingBuilt; readonly builder: string } | { readonly kind: "refused"; readonly answer: Answer }

const startedBuilder = async (tend: Tend, builder: string): Promise<boolean> => (await buildsKept(tend.store)).starts.some((one) => one.kind === "started" && one.tendy === builder)

export const buildingOf = async (tend: Tend, act: Act): Promise<Building> => {
  if (tend.caller.kind !== "tendy") return { kind: "refused", answer: refused("denied", notABuilderWords(act)) }
  const builder = String(tend.caller.who.tendy)
  if (!(await startedBuilder(tend, builder))) return { kind: "refused", answer: refused("denied", notABuilderWords(act)) }
  const read = await deskRead(tend)
  if (read.kind === "unread") return { kind: "refused", answer: refused("unreachable", actMainUnreadWords(act)) }
  const mine = read.desk.building.find((one) => String(one.tendy) === builder)
  return mine === undefined ? { kind: "refused", answer: notBuilding(read.desk, builder, act) } : { kind: "building", desk: read.desk, mine, builder }
}

export type Head = { readonly kind: "head"; readonly branch: string; readonly head: string } | { readonly kind: "refused"; readonly answer: Answer }

export const headOf = async (tend: Tend, act: Act): Promise<Head> => {
  const place = await tend.worktree()
  if (place.kind === "none") return { kind: "refused", answer: refused("invalid", noWorktreeWords(act, place.why)) }
  const branch = String(place.branch)
  const head = await gitRan(tend, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`], NOTHING)
  return head.kind === "failed" ? { kind: "refused", answer: refused("invalid", branchUnreadWords(act, branch, head.why)) } : { kind: "head", branch, head: textOf(head.out) }
}

const waitsOnReview = (builds: Builds, builder: string): Answer | null => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return null
  const verdict = verdictOn(builds, newest)
  if (verdict === null) return refused("invalid", underReviewWords(newest.round))
  if (changesAskedOf(builds, builder) >= CHANGES_ASKED_AT_MOST) return refused("denied", changesSpentWords("hand in"))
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

export const handIn = async (tend: Tend, input: { readonly commit: string }): Promise<Answer> => {
  if (!isCommit(input.commit)) return refused("invalid", COMMIT_WORDS)
  const building = await buildingOf(tend, "hand in")
  if (building.kind === "refused") return building.answer
  const { desk, mine, builder } = building
  const waits = waitsOnReview(desk.builds, builder)
  if (waits !== null) return waits
  const head = await headOf(tend, "hand in")
  if (head.kind === "refused") return head.answer
  if (head.head !== input.commit) return refused("invalid", notHeadWords(head.branch, head.head))
  const patched = await patchOf(tend, input.commit)
  if (patched.kind === "refused") return refused("invalid", patched.why)
  const next = roundOf(desk.builds, builder, patched.patch)
  if (next.kind === "refused") return next.answer
  const round = next.round
  const kept = await keptHandIn(tend.store, { builder, path: mine.path, briefed: mine.briefed, commit: input.commit, base: patched.base, patch: patched.patch, round, at: desk.now })
  if (kept.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  return kept.kind === "taken" ? refused("invalid", HANDED_ALREADY) : done("handedIn", handedInWords(round))
}

type Finding = { readonly path: string; readonly line: number; readonly body: string }

type Posted = { readonly verdict: "approve" | "changes"; readonly summary: string; readonly findings: readonly Finding[] }

const postedCodec = struct<Posted>({ verdict: words(["approve", "changes"]), summary: text, findings: list(struct<Finding>({ path: text, line: real, body: text })) })

type Change = { readonly repository: string; readonly base: string; readonly head: string; readonly from: Json }

const changeCodec = struct<Change>({ repository: text, base: text, head: text, from: json })

const VERDICT_OF: { readonly [Said in Posted["verdict"]]: VerdictKind } = { approve: "approved", changes: "changes asked" }

const wordsOf = (posted: Posted): string => [posted.summary, ...posted.findings.map((one) => `- ${one.path}:${one.line}: ${one.body}`)].join("\n")

const wordsWrong = (said: string): string | null => {
  const length = [...said].length
  if (length > VERDICT_CHARS) return overWords("verdict's words", length, VERDICT_CHARS)
  return said.trim() === "" ? blankWords("verdict's words") : null
}

const sameVerdict = (one: Verdict, other: Verdict): boolean => one.verdict === other.verdict && one.words === other.words && one.reviewer === other.reviewer && one.patch === other.patch

export const reviewed = async (tend: Tend, input: { readonly key: string; readonly change: Json; readonly round: number; readonly review: Json }): Promise<Answer> => {
  if (tend.caller.kind !== "tendy") return refused("denied", NOT_A_REVIEWER)
  const reviewer = String(tend.caller.who.tendy)
  const builds = await buildsKept(tend.store)
  const handIn = builds.handIns.find((one) => one.builder === input.key && one.round === input.round)
  const assigned = builds.reviews.some((one) => one.kind === "started" && one.builder === input.key && one.round === input.round && one.tendy === reviewer)
  if (handIn === undefined || !assigned) return refused("denied", NOT_A_REVIEWER)
  const change = decodeWith(changeCodec, input.change)
  const posted = decodeWith(postedCodec, input.review)
  if (change.kind === "refused") return refused("invalid", change.why)
  if (posted.kind === "refused") return refused("invalid", posted.why)
  if (change.value.head !== handIn.commit) return refused("invalid", notTheHandInWords(change.value.head, handIn.commit))
  const said = wordsOf(posted.value)
  const wrong = wordsWrong(said)
  if (wrong !== null) return refused("invalid", wrong)
  const verdict: Verdict = { builder: handIn.builder, round: handIn.round, verdict: VERDICT_OF[posted.value.verdict], words: said, reviewer, reviewerName: getTendy(tend.roster(), tend.caller.who.tendy)?.name ?? reviewer, commit: handIn.commit, patch: handIn.patch, at: tend.world.clock.now() }
  const kept: { verdict: Verdict | null } = { verdict: null }
  const written = await tend.store.update(verdictKey(handIn.builder, handIn.round), (stored) => {
    const read = decodeWith(verdictCodec, stored)
    kept.verdict = read.kind === "decoded" ? read.value : verdict
    return read.kind === "decoded" ? stored : (verdict as unknown as Json)
  })
  if (written.kind === "closed" || kept.verdict === null) return refused("unreachable", NOTHING_KEPT)
  return sameVerdict(kept.verdict, verdict) ? done("posted", POSTED) : refused("invalid", POSTED_ALREADY)
}
