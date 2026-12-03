import type { Tend, TendyId } from "tend"

import { STARTS_AT_MOST } from "./bounds"
import type { Builds, Start } from "./builds"

export type Work =
  | { readonly kind: "none" }
  | { readonly kind: "building"; readonly tendy: TendyId; readonly name: string; readonly since: number }
  | { readonly kind: "held"; readonly reason: string }
  | { readonly kind: "spent"; readonly why: string | null }
  | { readonly kind: "before the pass" }

export const NO_WORK: Work = { kind: "none" }

export const BUILDER_ROLE = "upkeep-builder"

export const BUILDER_PART = "builder"

export type Seat = { readonly id: TendyId; readonly name: string }

export type Seated = (tendy: string) => Seat | null

export const seatedOf = (tend: Tend): Seated => {
  const roster = tend.roster()
  return (tendy) => {
    const entry = roster.entries.find((one) => String(one.id) === tendy)
    if (entry === undefined || String(entry.role) !== BUILDER_ROLE) return null
    return tend.holds(entry.id).includes(BUILDER_PART) ? { id: entry.id, name: entry.name } : null
  }
}

export type Spec = { readonly path: string; readonly blob: string; readonly passed: boolean }

const lastOf = (starts: readonly Start[]): Start | null => starts.reduce<Start | null>((last, one) => (last === null || one.n > last.n ? one : last), null)

const buildingOf = (starts: readonly Start[], seated: Seated): Work | null =>
  starts.reduce<Work | null>((found, one) => {
    if (one.kind !== "started" || (found !== null && found.kind === "building" && found.since >= one.at)) return found
    const seat = seated(one.tendy)
    return seat === null ? found : { kind: "building", tendy: seat.id, name: seat.name, since: one.at }
  }, null)

const refusedWhy = (starts: readonly Start[]): string | null => {
  const last = lastOf(starts.filter((one) => one.kind === "refused"))
  return last !== null && last.kind === "refused" ? last.why : null
}

export const workOf = (builds: Builds, spec: Spec, seated: Seated): Work => {
  const building = buildingOf(builds.starts.filter((one) => one.path === spec.path), seated)
  const starts = builds.starts.filter((one) => one.path === spec.path && one.blob === spec.blob)
  if (building !== null) return building
  const held = builds.holds.find((one) => one.path === spec.path && one.blob === spec.blob)
  if (held !== undefined) return { kind: "held", reason: held.reason }
  if (starts.filter((one) => one.kind !== "claimed").length >= STARTS_AT_MOST) return { kind: "spent", why: refusedWhy(starts) }
  return spec.passed ? NO_WORK : { kind: "before the pass" }
}
