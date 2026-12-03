import type { Tend, TendyId } from "tend"

import { CHANGES_ASKED_AT_MOST, STARTS_AT_MOST } from "./bounds"
import type { Bound, Builds, HandIn, Start, Verdict } from "./builds"

export type Stage =
  | { readonly kind: "building" }
  | { readonly kind: "handed"; readonly round: number }
  | { readonly kind: "reviewing"; readonly round: number; readonly reviewer: TendyId; readonly reviewerName: string }
  | { readonly kind: "fixing"; readonly round: number; readonly reviewerName: string; readonly last: boolean }
  | { readonly kind: "approved"; readonly round: number; readonly reviewerName: string }

export type Held = { readonly by: "builder"; readonly reason: string; readonly earlier: boolean } | { readonly by: "upkeep"; readonly bound: Bound }

export type Work =
  | { readonly kind: "none" }
  | { readonly kind: "building"; readonly tendy: TendyId; readonly name: string; readonly since: number; readonly briefed: string; readonly stage: Stage }
  | { readonly kind: "held"; readonly held: Held }
  | { readonly kind: "spent"; readonly why: string | null }
  | { readonly kind: "before the pass" }

export const NO_WORK: Work = { kind: "none" }

export const BUILDER_ROLE = "upkeep-builder"

export const BUILDER_PART = "builder"

export const KEEPER_ROLE = "upkeep"

export const REVIEWER_ROLE = "reviewer"

export const REVIEWER_PART = "reviewer"

export type Builder = { readonly id: TendyId; readonly name: string }

export type BuilderOf = (tendy: string) => Builder | null

export type Standing = { readonly builder: BuilderOf; readonly reviewer: BuilderOf }

const holdingOf = (tend: Tend, role: string, part: string): BuilderOf => {
  const roster = tend.roster()
  return (tendy) => {
    const entry = roster.entries.find((one) => String(one.id) === tendy)
    if (entry === undefined || String(entry.role) !== role) return null
    const keeper = roster.entries.find((one) => one.id === entry.parent)
    if (keeper === undefined || String(keeper.role) !== KEEPER_ROLE) return null
    return tend.holds(entry.id).includes(part) ? { id: entry.id, name: entry.name } : null
  }
}

export const builderOf = (tend: Tend): BuilderOf => holdingOf(tend, BUILDER_ROLE, BUILDER_PART)

export const standingOf = (tend: Tend): Standing => ({ builder: builderOf(tend), reviewer: holdingOf(tend, REVIEWER_ROLE, REVIEWER_PART) })

export const handInsOf = (builds: Builds, builder: string): readonly HandIn[] => builds.handIns.filter((one) => one.builder === builder).sort((left, right) => left.round - right.round)

export const newestHandIn = (builds: Builds, builder: string): HandIn | null => handInsOf(builds, builder).at(-1) ?? null

export const verdictOn = (builds: Builds, handIn: HandIn): Verdict | null => builds.verdicts.find((one) => one.builder === handIn.builder && one.round === handIn.round) ?? null

export const reviewersStarted = (builds: Builds, handIn: HandIn): readonly string[] =>
  builds.reviews
    .filter((one) => one.builder === handIn.builder && one.round === handIn.round)
    .sort((left, right) => left.n - right.n)
    .flatMap((one) => (one.kind === "started" ? [one.tendy] : []))

const livingReviewer = (builds: Builds, handIn: HandIn, reviewer: BuilderOf): Builder | null =>
  reviewersStarted(builds, handIn).reduce<Builder | null>((found, one) => reviewer(one) ?? found, null)

export const changesAskedOf = (builds: Builds, builder: string): number => builds.verdicts.filter((one) => one.builder === builder && one.verdict === "changes asked").length

export const BUILDING: Stage = { kind: "building" }

export const stageOf = (builds: Builds, builder: string, reviewer: BuilderOf): Stage => {
  const newest = newestHandIn(builds, builder)
  if (newest === null) return BUILDING
  const verdict = verdictOn(builds, newest)
  if (verdict !== null && verdict.verdict === "approved") return { kind: "approved", round: verdict.round, reviewerName: verdict.reviewerName }
  if (verdict !== null) return { kind: "fixing", round: verdict.round + 1, reviewerName: verdict.reviewerName, last: changesAskedOf(builds, builder) >= CHANGES_ASKED_AT_MOST }
  const living = livingReviewer(builds, newest, reviewer)
  return living === null ? { kind: "handed", round: newest.round } : { kind: "reviewing", round: newest.round, reviewer: living.id, reviewerName: living.name }
}

export type Spec = { readonly path: string; readonly blob: string; readonly passed: boolean }

const lastOf = (starts: readonly Start[]): Start | null => starts.reduce<Start | null>((last, one) => (last === null || one.n > last.n ? one : last), null)

const buildingOf = (builds: Builds, starts: readonly Start[], standing: Standing): Work | null =>
  starts.reduce<Work | null>((found, one) => {
    if (one.kind !== "started" || (found !== null && found.kind === "building" && found.since >= one.at)) return found
    const builder = standing.builder(one.tendy)
    return builder === null ? found : { kind: "building", tendy: builder.id, name: builder.name, since: one.at, briefed: one.blob, stage: stageOf(builds, one.tendy, standing.reviewer) }
  }, null)

const heldOf = (hold: Builds["holds"][number]): Held => (hold.by === "upkeep" ? { by: "upkeep", bound: hold.bound } : { by: "builder", reason: hold.reason, earlier: hold.briefed !== hold.blob })

const countsAgainst = (one: Start): boolean => one.kind === "started" || (one.kind === "refused" && one.by === "upkeep")

const refusedWhy = (starts: readonly Start[]): string | null => {
  const last = lastOf(starts.filter((one) => one.kind === "refused" && one.by === "upkeep"))
  return last !== null && last.kind === "refused" ? last.why : null
}

export const workOf = (builds: Builds, spec: Spec, standing: Standing): Work => {
  const held = builds.holds.find((one) => one.path === spec.path && one.blob === spec.blob)
  if (held !== undefined) return { kind: "held", held: heldOf(held) }
  const building = buildingOf(builds, builds.starts.filter((one) => one.path === spec.path), standing)
  if (building !== null) return building
  const starts = builds.starts.filter((one) => one.path === spec.path && one.blob === spec.blob)
  if (starts.filter(countsAgainst).length >= STARTS_AT_MOST) return { kind: "spent", why: refusedWhy(starts) }
  return spec.passed ? NO_WORK : { kind: "before the pass" }
}
