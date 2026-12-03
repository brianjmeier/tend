import { done, getTendy, refused, valueOf, text, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { asksOf, type Asked } from "./asked"
import { blobText, mainRead } from "./backlog"
import { BUILD_HOURS_AT_MOST, BUILDERS_AT_MOST, REASON_CHARS } from "./bounds"
import { briefOf } from "./brief"
import { buildsKept, holdKey, SEATS, seatIn, seatKey, startKey, type Builds, type SeatOf, type Start } from "./builds"
import { waitsOn } from "./moves"
import { readyInOrder, titleOf, workedOf, type Seen } from "./shown"
import { BUILDER_PART, BUILDER_ROLE, NO_WORK, seatedOf, type Seated } from "./work"
import { blankWords, CLOSED_ENDS, HELD, HELD_ENDS, NOT_A_BUILDER, NOTHING_KEPT, overWords, TOO_LONG_ENDS } from "./words"
import { writtenOf } from "./written"

const KEEPER = "upkeep"

const HOUR = 3_600_000

export const FILL_EVERY_MS = 60_000

export type Look = { readonly keeper: TendyId }

export const fillWhen = async (tend: Tend): Promise<Look | null> => (tend.caller.kind === "tendy" && String(tend.caller.role) === KEEPER ? { keeper: tend.caller.who.tendy } : null)

type Desk = { readonly seen: readonly Seen[]; readonly asked: Asked; readonly builds: Builds; readonly seated: Seated; readonly now: number }

const isKeeper = (tend: Tend, tendy: string): boolean => tend.roster().entries.some((one) => String(one.id) === tendy && String(one.role) === KEEPER)

const childOf = (tend: Tend, tendy: TendyId, keeper: TendyId): boolean => getTendy(tend.roster(), tendy)?.parent === keeper

const closedAt = (desk: Desk, path: string): boolean => {
  const found = desk.seen.find((one) => one.ticket.path === path)
  return found !== undefined && waitsOn(writtenOf(found.ticket.header.status), "not open", NO_WORK) === "closed"
}

type Ending = { readonly tendy: TendyId; readonly why: string }

const endingOf = (desk: Desk, start: Start, tend: Tend, keeper: TendyId): Ending | null => {
  if (start.kind !== "started") return null
  const seat = desk.seated(start.tendy)
  if (seat === null || !childOf(tend, seat.id, keeper)) return null
  if (closedAt(desk, start.path)) return { tendy: seat.id, why: CLOSED_ENDS }
  return desk.now - start.at >= BUILD_HOURS_AT_MOST * HOUR ? { tendy: seat.id, why: TOO_LONG_ENDS } : null
}

const ended = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  const endings = desk.builds.starts.flatMap((start) => {
    const ending = endingOf(desk, start, tend, keeper)
    return ending === null ? [] : [ending]
  })
  await Promise.all(endings.map((one) => tend.end(one.tendy, one.why)))
}

const startFor = (builds: Builds, seat: SeatOf): Start | null => builds.starts.find((one) => one.path === seat.path && one.blob === seat.blob && one.n === seat.n) ?? null

const liveSeat = (tend: Tend, desk: Desk, seat: SeatOf): boolean => {
  const start = startFor(desk.builds, seat)
  if (start === null) return isKeeper(tend, seat.keeper)
  if (start.kind === "claimed") return isKeeper(tend, start.keeper)
  if (start.kind === "started") return desk.seated(start.tendy) !== null
  return false
}

const sameStart = (one: SeatOf, other: SeatOf): boolean => one.path === other.path && one.blob === other.blob && one.n === other.n

const seated = async (tend: Tend, desk: Desk, wanted: SeatOf): Promise<boolean> => {
  const held = await Promise.all(SEATS.map(async (seat) => seatIn(await tend.store.get(seatKey(seat)))))
  if (held.some((one) => one !== null && sameStart(one, wanted))) return true
  const taken = { now: false }
  for (const seat of SEATS) {
    if (taken.now) return true
    await tend.store.update(seatKey(seat), (stored) => {
      const was = seatIn(stored)
      if (was !== null && liveSeat(tend, desk, was) && !sameStart(was, wanted)) return stored
      taken.now = true
      return wanted
    })
  }
  return taken.now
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

const answered = async (tend: Tend, path: string, blob: string, n: number, at: number, answer: Answer): Promise<void> => {
  const started = valueOf(answer, "started", text)
  const why = answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer)
  const value: Json = started.kind === "value" ? { kind: "started", path, blob, n, at, tendy: started.value } : { kind: "refused", path, blob, n, at, why }
  await tend.store.update(startKey(path, blob, n), () => value)
}

const briefFor = async (tend: Tend, ticket: Briefed): Promise<{ readonly kind: "brief"; readonly brief: string } | { readonly kind: "refused"; readonly why: string }> => {
  const read = await blobText(tend, ticket.blob).then(
    (said) => briefOf(ticket.title, ticket.path, said),
    (error: unknown) => ({ kind: "too long", why: error instanceof Error ? error.message : String(error) }) as const,
  )
  return read.kind === "brief" ? read : { kind: "refused", why: read.why }
}

export type Briefed = { readonly path: string; readonly blob: string; readonly title: string }

export const briefedStart = async (tend: Tend, ticket: Briefed, n: number, keeper: TendyId): Promise<Answer> => {
  const brief = await briefFor(tend, ticket)
  if (brief.kind === "refused") return refused("invalid", brief.why)
  return tend.startHanded({ role: BUILDER_ROLE, parent: keeper, name: null, brief: brief.brief, machine: null, route: null, once: onceOf(ticket.path, ticket.blob, n), from: "brief" }, [BUILDER_PART])
}

const startOn = async (tend: Tend, one: Seen, n: number, keeper: TendyId, at: number): Promise<void> => {
  const { path, blob } = one.ticket
  await answered(tend, path, blob, n, at, await briefedStart(tend, { path, blob, title: titleOf(one.ticket) }, n, keeper))
}

type Step = "started" | "skipped" | "no seat"

const stepOn = async (tend: Tend, desk: Desk, one: Seen, keeper: TendyId): Promise<Step> => {
  const { path, blob } = one.ticket
  const starts = desk.builds.starts.filter((start) => start.path === path && start.blob === blob)
  const pending = starts.filter((start) => start.kind === "claimed" && isKeeper(tend, start.keeper))
  const mine = pending.find((start) => start.kind === "claimed" && start.keeper === String(keeper))
  if (mine === undefined && pending.length > 0) return "skipped"
  const n = mine === undefined ? starts.reduce((most, start) => Math.max(most, start.n), 0) + 1 : mine.n
  if (mine === undefined && !(await claimed(tend, path, blob, n, keeper, desk.now))) return "skipped"
  if (!(await seated(tend, desk, { path, blob, n, keeper: String(keeper) }))) return "no seat"
  await startOn(tend, one, n, keeper, desk.now)
  return "started"
}

const buildingCount = (desk: Desk): number => {
  const worked = workedOf(desk.builds, desk.seated)
  return desk.seen.filter((one) => worked(one.ticket).kind === "building").length
}

const started = async (tend: Tend, desk: Desk, keeper: TendyId): Promise<void> => {
  const ready = readyInOrder(desk.seen, desk.asked, workedOf(desk.builds, desk.seated), desk.builds, desk.now)
  const left = { slots: BUILDERS_AT_MOST - buildingCount(desk) }
  for (const one of ready) {
    if (left.slots <= 0) return
    const step = await stepOn(tend, desk, one, keeper)
    if (step === "no seat") return
    if (step === "started") left.slots -= 1
  }
}

const deskOf = async (tend: Tend): Promise<Desk> => {
  const main = await mainRead(tend)
  return { seen: main.seen, asked: asksOf(tend), builds: await buildsKept(tend.store), seated: seatedOf(tend), now: tend.world.clock.now() }
}

export const fillThen = async (tend: Tend, look: Look): Promise<Outcome> => {
  if (String(look.keeper).length >= 0) return { kind: "settled" }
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

export const hold = async (tend: Tend, input: { readonly reason: string }, owner: Tend): Promise<Answer> => {
  if (input.reason.length >= 0) return refused("denied", NOT_A_BUILDER)
  const wrong = reasonWrong(input.reason)
  if (wrong !== null) return refused("invalid", wrong)
  if (tend.caller.kind !== "tendy") return refused("denied", NOT_A_BUILDER)
  const builder = tend.caller.who.tendy
  const start = newestStartOf(await buildsKept(owner.store), builder)
  if (start === null) return refused("denied", NOT_A_BUILDER)
  const written = await owner.store.update(holdKey(start.path, start.blob), () => ({ path: start.path, blob: start.blob, tendy: String(builder), reason: input.reason, at: tend.world.clock.now() }))
  if (written.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  await owner.end(builder, HELD_ENDS)
  return done("held", HELD)
}
