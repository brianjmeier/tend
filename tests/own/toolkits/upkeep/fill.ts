import { done, getTendy, parseCommitId, refused, valueOf, text, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { asksOf } from "./asked"
import { blobText, mainRead } from "./backlog"
import { BUILD_HOURS_AT_MOST, BUILDERS_AT_MOST, REASON_CHARS, REVIEWERS_PER_HAND_IN } from "./bounds"
import { briefOf, marked } from "./brief"
import { buildsKept, holdKey, reviewKey, startKey, toldKey, type Builds, type HandIn, type RefusedBy, type Start, type Verdict } from "./builds"
import { deskRead, type Desk } from "./desk"
import { heard } from "./heard"
import { heldByUpkeep } from "./review"
import { beingBuilt, boardReads, readyInOrder, tendWaits, workedOf, type BeingBuilt, type Seen } from "./shown"
import { BUILDER_ROLE, KEEPER_ROLE, newestHandIn, REVIEWER_ROLE, standingOf, verdictOn, type BuilderOf } from "./work"
import {
  approvedMail,
  blankWords,
  changesMail,
  goneEndsWords,
  HELD,
  HELD_ENDS,
  holdGoneWords,
  HOLD_MAIN_UNREAD,
  NO_LONGER_REVIEWS,
  noLongerWaitsWords,
  notBuildingWords,
  NOT_A_BUILDER,
  NOTHING_KEPT,
  overWords,
  REVIEWED_ENDS,
  reviewBriefOf,
  noCommitWords,
  TEND_GAVE_NOTHING,
  TOO_LONG_ENDS,
} from "./words"

const HOUR = 3_600_000

export const FILL_EVERY_MS = 60_000

export type Look = { readonly keeper: TendyId }

export const fillWhen = async (tend: Tend): Promise<Look | null> => (tend.caller.kind === "tendy" && String(tend.caller.role) === KEEPER_ROLE ? { keeper: tend.caller.who.tendy } : null)

const isKeeper = (tend: Tend, tendy: string): boolean => tend.roster().entries.some((one) => String(one.id) === tendy && String(one.role) === KEEPER_ROLE)

const childOf = (tend: Tend, tendy: TendyId, keeper: TendyId): boolean => getTendy(tend.roster(), tendy)?.parent === keeper

const noLongerWhy = (desk: Desk, path: string): string => {
  const reads = boardReads(desk.seen, desk.asked, desk.worked, desk.builds, desk.now, path)
  return reads === null ? goneEndsWords(path) : noLongerWaitsWords(reads)
}

type Ending = { readonly tendy: TendyId; readonly why: string }

const endingOf = (desk: Desk, builder: BuilderOf, start: Start, tend: Tend, keeper: TendyId): Ending | null => {
  if (start.kind !== "started") return null
  const standing = builder(start.tendy)
  if (standing === null || !childOf(tend, standing.id, keeper)) return null
  if (desk.builds.holds.some((one) => one.by === "builder" && one.path === start.path && one.tendy === start.tendy)) return { tendy: standing.id, why: HELD_ENDS }
  if (!desk.building.some((one) => one.path === start.path && one.tendy === standing.id)) return { tendy: standing.id, why: noLongerWhy(desk, start.path) }
  return desk.now - start.at >= BUILD_HOURS_AT_MOST * HOUR ? { tendy: standing.id, why: TOO_LONG_ENDS } : null
}

const ended = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  const endings = desk.builds.starts.flatMap((start) => {
    const ending = endingOf(desk, desk.standing.builder, start, tend, keeper)
    return ending === null ? [] : [ending]
  })
  await Promise.all(endings.map((one) => tend.end(one.tendy, one.why)))
}

export const claimed = async (tend: Tend, path: string, blob: string, n: number, keeper: TendyId, at: number): Promise<boolean> => {
  const won = { now: false }
  await tend.store.update(startKey(path, blob, n), (stored) => {
    if (stored !== null) return stored
    won.now = true
    return { kind: "claimed", path, blob, n, at, keeper: String(keeper) }
  })
  return won.now
}

const onceOf = (path: string, blob: string, n: number): string => `upkeep:${new Bun.CryptoHasher("sha256").update(`${path}@${blob}#${n}`).digest("hex")}`

export type Tried = { readonly kind: "started"; readonly tendy: string } | { readonly kind: "refused"; readonly by: RefusedBy; readonly why: string } | { readonly kind: "unread" }

const keptOf = (path: string, blob: string, n: number, at: number, tried: Tried): Json | null => {
  if (tried.kind === "started") return { kind: "started", path, blob, n, at, tendy: tried.tendy }
  return tried.kind === "refused" ? { kind: "refused", path, blob, n, at, why: tried.why, by: tried.by } : null
}

const answered = async (tend: Tend, path: string, blob: string, n: number, at: number, tried: Tried): Promise<void> => {
  const value = keptOf(path, blob, n, at, tried)
  if (value !== null) await tend.store.update(startKey(path, blob, n), () => value)
}

type Made = { readonly kind: "brief"; readonly brief: string } | { readonly kind: "too long"; readonly why: string } | { readonly kind: "unread" }

const briefFor = (tend: Tend, ticket: Briefed): Promise<Made> =>
  blobText(tend, ticket.blob).then(
    (said) => briefOf(ticket.path, said),
    (): Made => ({ kind: "unread" }),
  )

export type Briefed = { readonly path: string; readonly blob: string }

export const briefedStart = async (tend: Tend, ticket: Briefed, n: number, keeper: TendyId): Promise<Tried> => {
  const brief = await briefFor(tend, ticket)
  if (brief.kind === "unread") return brief
  if (brief.kind === "too long") return { kind: "refused", by: "upkeep", why: brief.why }
  const answer = await tend.start({ role: BUILDER_ROLE, parent: keeper, name: null, brief: brief.brief, machine: null, route: null, repository: null, once: onceOf(ticket.path, ticket.blob, n), reads: { kind: "tip" }, tells: "nobody" })
  const started = valueOf(answer, "started", text)
  if (started.kind === "value") return { kind: "started", tendy: started.value }
  return { kind: "refused", by: "tend", why: answer.kind === "refused" ? answer.refusal.why : TEND_GAVE_NOTHING }
}

const startOn = async (tend: Tend, path: string, blob: string, n: number, keeper: TendyId, at: number): Promise<Tried> => {
  const tried = await briefedStart(tend, { path, blob }, n, keeper)
  await answered(tend, path, blob, n, at, tried)
  return tried
}

type Step = "started" | "skipped" | "Tend refused"

const stepOf = (tried: Tried): Step => {
  if (tried.kind === "refused" && tried.by === "tend") return "Tend refused"
  return tried.kind === "started" ? "started" : "skipped"
}

const stepOn = async (tend: Tend, desk: Desk, one: Seen, keeper: TendyId): Promise<Step> => {
  const { path, blob } = one.ticket
  const onPath = desk.builds.starts.filter((start) => start.path === path)
  const pending = onPath.filter((start) => start.kind === "claimed" && isKeeper(tend, start.keeper))
  const mine = pending.find((start) => start.kind === "claimed" && start.keeper === String(keeper))
  if (mine !== undefined) return stepOf(await startOn(tend, mine.path, mine.blob, mine.n, keeper, desk.now))
  if (pending.length > 0) return "skipped"
  const n = onPath.filter((start) => start.blob === blob).reduce((most, start) => Math.max(most, start.n), 0) + 1
  if (!(await claimed(tend, path, blob, n, keeper, desk.now))) return "skipped"
  return stepOf(await startOn(tend, path, blob, n, keeper, desk.now))
}

const started = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  if (tendWaits(desk.builds, desk.now) !== null) return
  const ready = readyInOrder(desk.seen, desk.asked, desk.worked, desk.builds, desk.now)
  const left = { slots: BUILDERS_AT_MOST - desk.building.length, stopped: false }
  for (const one of ready) {
    if (left.slots <= 0 || left.stopped) return
    const step = await stepOn(tend, desk, one, keeper)
    if (step === "started") left.slots -= 1
    if (step === "Tend refused") left.stopped = true
  }
}

const reviewerEndings = (tend: Tend, desk: Desk, keeper: TendyId): readonly Ending[] => {
  const named = new Set(desk.building.flatMap((one) => (one.stage.kind === "reviewing" ? [String(one.stage.reviewer)] : [])))
  return desk.builds.reviews.flatMap((one): readonly Ending[] => {
    if (one.kind !== "started" || named.has(one.tendy)) return []
    const standing = desk.standing.reviewer(one.tendy)
    if (standing === null || !childOf(tend, standing.id, keeper)) return []
    const posted = desk.builds.verdicts.some((verdict) => verdict.builder === one.builder && verdict.round === one.round)
    return [{ tendy: standing.id, why: posted ? REVIEWED_ENDS : NO_LONGER_REVIEWS }]
  })
}

const toldOf = async (tend: Tend, desk: Desk, one: BeingBuilt, verdict: Verdict, last: boolean): Promise<void> => {
  const said = verdict.verdict === "approved" ? approvedMail(verdict.reviewerName, verdict.round, verdict.commit) : changesMail(verdict.reviewerName, verdict.round, verdict.commit, last)
  const mailed = await tend.mail(one.tendy, `${said}\n\n${marked(verdict.words)}`)
  if (mailed.kind === "done") await tend.store.update(toldKey(verdict.builder, verdict.round), (stored) => (stored !== null ? stored : { builder: verdict.builder, round: verdict.round, at: desk.now }))
}

const told = async (tend: Tend, desk: Desk, one: BeingBuilt): Promise<void> => {
  if (one.stage.kind !== "fixing" && one.stage.kind !== "approved") return
  const handIn = newestHandIn(desk.builds, String(one.tendy))
  const verdict = handIn === null ? null : verdictOn(desk.builds, handIn)
  if (verdict === null) return
  const last = one.stage.kind === "fixing" && one.stage.last
  const mailedBefore = desk.builds.told.some((kept) => kept.builder === verdict.builder && kept.round === verdict.round)
  if (!mailedBefore) await toldOf(tend, desk, one, verdict, last)
  if (last) await heldByUpkeep(tend.store, desk, one, "changes asked")
}

const reviewOnce = (builder: string, round: number, n: number): string => `upkeep-review:${new Bun.CryptoHasher("sha256").update(`${builder}#${round}#${n}`).digest("hex")}`

export const reviewBriefFor = (tend: Tend, handIn: HandIn): Promise<string | null> =>
  blobText(tend, handIn.briefed).then(
    (said) => reviewBriefOf(handIn, marked(said)),
    () => null,
  )

export const askReviewer = (tend: Tend, handIn: HandIn, brief: string, n: number, keeper: TendyId): Promise<Answer> => {
  const commit = parseCommitId(handIn.commit)
  if (typeof commit !== "string") return Promise.resolve(refused("invalid", noCommitWords(commit.text)))
  return tend.start({ role: REVIEWER_ROLE, parent: keeper, name: null, brief, machine: null, route: null, repository: null, once: reviewOnce(handIn.builder, handIn.round, n), reads: { kind: "commit", commit, from: { kind: "clone" } }, tells: "nobody" })
}

const reviewerStarted = async (tend: Tend, handIn: HandIn, n: number, keeper: TendyId, at: number): Promise<Step> => {
  const brief = await reviewBriefFor(tend, handIn)
  if (brief === null) return "skipped"
  const { builder, round } = handIn
  const answer = await askReviewer(tend, handIn, brief, n, keeper)
  const started = valueOf(answer, "started", text)
  const kept: Json =
    started.kind === "value"
      ? { kind: "started", builder, round, n, at, tendy: started.value }
      : { kind: "refused", builder, round, n, at, why: answer.kind === "refused" ? answer.refusal.why : TEND_GAVE_NOTHING }
  await tend.store.update(reviewKey(builder, round, n), () => kept)
  return started.kind === "value" ? "started" : "Tend refused"
}

export const reviewClaimed = async (tend: Tend, builder: string, round: number, n: number, keeper: TendyId, at: number): Promise<boolean> => {
  const won = { now: false }
  await tend.store.update(reviewKey(builder, round, n), (stored) => {
    if (stored !== null) return stored
    won.now = true
    return { kind: "claimed", builder, round, n, at, keeper: String(keeper) }
  })
  return won.now
}

const reviewerFor = async (tend: Tend, desk: Desk, one: BeingBuilt, keeper: TendyId): Promise<Step> => {
  const builder = String(one.tendy)
  const handIn = newestHandIn(desk.builds, builder)
  if (one.stage.kind !== "handed" || handIn === null) return "skipped"
  const reviews = desk.builds.reviews.filter((review) => review.builder === builder && review.round === handIn.round)
  const pending = reviews.filter((review) => review.kind === "claimed" && isKeeper(tend, review.keeper))
  const mine = pending.find((review) => review.kind === "claimed" && review.keeper === String(keeper))
  if (mine !== undefined) return reviewerStarted(tend, handIn, mine.n, keeper, desk.now)
  if (pending.length > 0) return "skipped"
  if (reviews.filter((review) => review.kind === "started").length >= REVIEWERS_PER_HAND_IN) {
    await heldByUpkeep(tend.store, desk, one, "reviewers")
    return "skipped"
  }
  const n = reviews.reduce((most, review) => Math.max(most, review.n), 0) + 1
  if (!(await reviewClaimed(tend, builder, handIn.round, n, keeper, desk.now))) return "skipped"
  return reviewerStarted(tend, handIn, n, keeper, desk.now)
}

const reviewed = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  await Promise.all(reviewerEndings(tend, desk, keeper).map((one) => tend.end(one.tendy, one.why)))
  for (const one of desk.building) await told(tend, desk, one)
  if (tendWaits(desk.builds, desk.now) !== null) return
  const left = { stopped: false }
  for (const one of desk.building) {
    if (left.stopped) return
    left.stopped = (await reviewerFor(tend, desk, one, keeper)) === "Tend refused"
  }
}

export const fillThen = async (tend: Tend, look: Look): Promise<Outcome> => {
  const read = await deskRead(tend)
  if (read.kind === "unread") return { kind: "failed", refusal: { kind: { kind: "unreachable" }, why: read.why } }
  await ended(tend, read.desk, look.keeper)
  await reviewed(tend, read.desk, look.keeper)
  await started(tend, read.desk, look.keeper)
  await heard(tend, read.desk)
  return { kind: "settled" }
}

const reasonWrong = (reason: string): string | null => {
  const length = [...reason].length
  if (length > REASON_CHARS) return overWords("reason", length, REASON_CHARS)
  return reason.trim() === "" ? blankWords("reason") : null
}

const newestStartOf = (builds: Builds, tendy: TendyId): Start | null =>
  builds.starts.reduce<Start | null>((found, one) => (one.kind === "started" && one.tendy === String(tendy) && (found === null || one.at > found.at) ? one : found), null)

type OnMain = { readonly kind: "read"; readonly seen: readonly Seen[] } | { readonly kind: "unread" }

const onMain = (tend: Tend): Promise<OnMain> =>
  mainRead(tend).then(
    (main): OnMain => ({ kind: "read", seen: main.seen }),
    (): OnMain => ({ kind: "unread" }),
  )

export const hold = async (tend: Tend, input: { readonly reason: string }): Promise<Answer> => {
  const wrong = reasonWrong(input.reason)
  if (wrong !== null) return refused("invalid", wrong)
  if (tend.caller.kind !== "tendy") return refused("denied", NOT_A_BUILDER)
  const builder = tend.caller.who.tendy
  const builds = await buildsKept(tend.store)
  const start = newestStartOf(builds, builder)
  if (start === null) return refused("denied", NOT_A_BUILDER)
  const main = await onMain(tend)
  if (main.kind === "unread") return refused("unreachable", HOLD_MAIN_UNREAD)
  const found = main.seen.find((one) => one.ticket.path === start.path)
  if (found === undefined) return refused("gone", holdGoneWords(start.path))
  const now = tend.world.clock.now()
  const asked = asksOf(tend)
  const worked = workedOf(builds, standingOf(tend))
  const building = beingBuilt(main.seen, asked, worked).some((one) => one.path === start.path && one.tendy === builder)
  const reads = boardReads(main.seen, asked, worked, builds, now, start.path)
  if (!building) return refused("denied", notBuildingWords(reads === null ? start.path : reads))
  const kept = { path: start.path, blob: found.ticket.blob, briefed: start.blob, tendy: String(builder), reason: input.reason, at: now }
  const written = await tend.store.update(holdKey(start.path, found.ticket.blob), () => kept)
  return written.kind === "closed" ? refused("unreachable", NOTHING_KEPT) : done("held", HELD)
}
