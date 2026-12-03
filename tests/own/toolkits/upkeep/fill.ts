import { done, getTendy, refused, valueOf, text, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { asksOf, type Asked } from "./asked"
import { blobText, mainRead } from "./backlog"
import { BUILD_HOURS_AT_MOST, BUILDERS_AT_MOST, REASON_CHARS } from "./bounds"
import { briefOf } from "./brief"
import { buildsKept, holdKey, startKey, type Builds, type RefusedBy, type Start } from "./builds"
import { beingBuilt, boardReads, readyInOrder, tendWaits, workedOf, type BeingBuilt, type Seen, type Worked } from "./shown"
import { BUILDER_PART, BUILDER_ROLE, builderOf, KEEPER_ROLE, type BuilderOf } from "./work"
import { blankWords, goneEndsWords, HELD, HELD_ENDS, heldNotEndedWords, holdGoneWords, HOLD_MAIN_UNREAD, noLongerWaitsWords, notBuildingWords, NOT_A_BUILDER, NOTHING_KEPT, overWords, TEND_GAVE_NOTHING, TOO_LONG_ENDS } from "./words"

const HOUR = 3_600_000

export const FILL_EVERY_MS = 60_000

export type Look = { readonly keeper: TendyId }

export const fillWhen = async (tend: Tend): Promise<Look | null> => (tend.caller.kind === "tendy" && String(tend.caller.role) === KEEPER_ROLE ? { keeper: tend.caller.who.tendy } : null)

type Desk = { readonly seen: readonly Seen[]; readonly asked: Asked; readonly builds: Builds; readonly worked: Worked; readonly building: readonly BeingBuilt[]; readonly now: number }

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
  if (!desk.building.some((one) => one.path === start.path && one.tendy === standing.id)) return { tendy: standing.id, why: noLongerWhy(desk, start.path) }
  return desk.now - start.at >= BUILD_HOURS_AT_MOST * HOUR ? { tendy: standing.id, why: TOO_LONG_ENDS } : null
}

const ended = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  const builder = builderOf(tend)
  const endings = desk.builds.starts.flatMap((start) => {
    const ending = endingOf(desk, builder, start, tend, keeper)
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
  const answer = await tend.startHanded({ role: BUILDER_ROLE, parent: keeper, name: null, brief: brief.brief, machine: null, route: null, once: onceOf(ticket.path, ticket.blob, n), from: "brief" }, [BUILDER_PART])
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

const deskOf = async (tend: Tend): Promise<Desk> => {
  const main = await mainRead(tend)
  const builds = await buildsKept(tend.store)
  const asked = asksOf(tend)
  const worked = workedOf(builds, builderOf(tend))
  return { seen: main.seen, asked, builds, worked, building: beingBuilt(main.seen, asked, worked), now: tend.world.clock.now() }
}

export const fillThen = async (tend: Tend, look: Look): Promise<Outcome> => {
  const desk = await deskOf(tend).then(
    (read) => ({ kind: "desk", desk: read }) as const,
    (error: unknown) => ({ kind: "refused", why: error instanceof Error ? error.message : String(error) }) as const,
  )
  if (desk.kind === "refused") return { kind: "failed", refusal: { kind: { kind: "unreachable" }, why: desk.why } }
  await ended(tend, desk.desk, look.keeper)
  await started(tend, desk.desk, look.keeper)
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

const onMain = (owner: Tend): Promise<OnMain> =>
  mainRead(owner).then(
    (main): OnMain => ({ kind: "read", seen: main.seen }),
    (): OnMain => ({ kind: "unread" }),
  )

export const hold = async (tend: Tend, input: { readonly reason: string }, owner: Tend): Promise<Answer> => {
  const wrong = reasonWrong(input.reason)
  if (wrong !== null) return refused("invalid", wrong)
  if (tend.caller.kind !== "tendy") return refused("denied", NOT_A_BUILDER)
  const builder = tend.caller.who.tendy
  const builds = await buildsKept(owner.store)
  const start = newestStartOf(builds, builder)
  if (start === null) return refused("denied", NOT_A_BUILDER)
  const main = await onMain(owner)
  if (main.kind === "unread") return refused("unreachable", HOLD_MAIN_UNREAD)
  const found = main.seen.find((one) => one.ticket.path === start.path)
  if (found === undefined) return refused("gone", holdGoneWords(start.path))
  const now = tend.world.clock.now()
  const asked = asksOf(owner)
  const worked = workedOf(builds, builderOf(owner))
  const building = beingBuilt(main.seen, asked, worked).some((one) => one.path === start.path && one.tendy === builder)
  const reads = boardReads(main.seen, asked, worked, builds, now, start.path)
  if (!building) return refused("denied", notBuildingWords(reads === null ? start.path : reads))
  const kept = { path: start.path, blob: found.ticket.blob, briefed: start.blob, tendy: String(builder), reason: input.reason, at: now }
  const written = await owner.store.update(holdKey(start.path, found.ticket.blob), () => kept)
  if (written.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  const ended = await owner.end(builder, HELD_ENDS)
  return done("held", ended.kind === "refused" ? heldNotEndedWords(ended.refusal.why) : HELD)
}
