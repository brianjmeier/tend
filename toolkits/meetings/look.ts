import { actsFor, refusal, valueOf, type Got, type Outcome, type Refusal, type Tend } from "tend"

import { readingState } from "../reading/index"
import type { Fireflies, Listed, Transcript } from "./fireflies"
import { changed, looked, lookOf, meetingFrom, meetingsIn, placedIn, WINDOW_MS, type Meeting } from "./kept"
import { itemOf, owed, peersFor, readingKey, routed, SORTED, type Item } from "./sorting"

export const LOOK_MS = 10 * 60_000

export const UNREADY_AGAIN_MS = 60 * 60_000

export type Seen = { readonly kind: "listed"; readonly fresh: readonly Listed[]; readonly cut: boolean; readonly at: number } | { readonly kind: "failed"; readonly refusal: Refusal }

export type Reach = (tend: Tend) => Fireflies

const SETTLED: Outcome = { kind: "settled" }

const refusalOf = <T>(got: Exclude<Got<T>, { readonly kind: "value" }>): Refusal => (got.kind === "refused" ? got.refusal : refusal("unreachable", got.condition.waitsFor))

const openAsks = (tend: Tend): ReadonlySet<string> | null => {
  const read = tend.asksOpen()
  return read.kind === "asks" ? new Set(read.asks.map((one) => one.ask)) : null
}

const asksOpenOn = (one: Meeting, open: ReadonlySet<string> | null): boolean => placedIn(one).some((placed) => placed.route.kind === "asked" && (open === null || open.has(placed.route.ask)))

const stale = (one: Meeting, at: number, open: ReadonlySet<string> | null): boolean => one.date < at - WINDOW_MS && !asksOpenOn(one, open)

const due = (one: Meeting, at: number): boolean => one.stage.kind === "unready" && at - one.stage.at >= UNREADY_AGAIN_MS

const owes = (one: Meeting, at: number, open: ReadonlySet<string> | null): boolean => stale(one, at, open) || one.stage.kind === "reading" || due(one, at) || placedIn(one).some((placed) => owed(placed.route, at, open))

export const looking =
  (reach: Reach) =>
  async (tend: Tend): Promise<Seen | null> => {
    const garden = actsFor(tend.caller)
    const look = await lookOf(tend, garden)
    const at = tend.world.clock.now()
    const listed = await reach(tend).list(at - WINDOW_MS)
    if (listed.kind !== "value") return { kind: "failed", refusal: refusalOf(listed) }
    const kept = await meetingsIn(tend, garden)
    const fresh = listed.value.meetings.filter((one) => one.date >= at - WINDOW_MS && !kept.some((was) => was.id === one.id))
    const open = openAsks(tend)
    const quiet = fresh.length === 0 && look.why === null && look.cut === listed.value.cut && !kept.some((one) => owes(one, at, open))
    return quiet ? null : { kind: "listed", fresh, cut: listed.value.cut, at }
  }

const unreadyFrom = (garden: string, one: Listed, why: string, at: number): Meeting => ({ id: one.id, garden, title: one.title, date: one.date, attendees: [], overview: "", actions: "", link: null, sections: [], stage: { kind: "unready", why, at } })

const readOf = async (reach: Reach, tend: Tend, garden: string, one: Listed, at: number): Promise<Meeting> => {
  const got: Got<Transcript> = await reach(tend).read(one.id)
  return got.kind === "value" ? meetingFrom(garden, got.value, at) : unreadyFrom(garden, one, refusalOf(got).why, at)
}

const UNKEPT = refusal("unreachable", "meetings could not keep what it read, so it reads it again on its next look")

export const readerFailedWords = (why: string): string => `the Reader of these meetings failed, as ${why}, so a new Reader reads them on the next look`

export const readerUnstartedWords = (why: string): string => `no Reader could start to read these meetings: ${why}`

const shownFailed = async (tend: Tend, garden: string, why: string): Promise<Outcome> => {
  await looked(tend, garden, (now) => ({ ...now, why }))
  return { kind: "failed", refusal: refusal("unreachable", why) }
}

const assigned = async (tend: Tend, garden: string): Promise<Outcome> => {
  const waiting = (await meetingsIn(tend, garden)).filter((one) => one.stage.kind === "reading")
  const gardens = peersFor(tend, garden)
  const assign = (items: readonly Item[]) => tend.call("reading.assign", { key: readingKey(garden), under: "caller", items, then: SORTED })
  const state = valueOf(await assign(waiting.map((one) => itemOf(one, gardens))), "state", readingState)
  if (state.kind !== "value") return { kind: "failed", refusal: refusalOf(state) }
  if (state.value.kind === "unstarted") return shownFailed(tend, garden, readerUnstartedWords(state.value.why))
  if (state.value.kind !== "failed") return SETTLED
  const ended = await assign([])
  return shownFailed(tend, garden, ended.kind === "refused" ? `${readerFailedWords(state.value.why)}; ending it was refused: ${ended.refusal.why}` : readerFailedWords(state.value.why))
}

const dropped = async (tend: Tend, garden: string, at: number): Promise<void> => {
  const open = openAsks(tend)
  for (const one of await meetingsIn(tend, garden)) if (stale(one, at, open)) await changed(tend, garden, one.id, (now) => (now === null || !stale(now, at, open) ? "same" : null))
}

export const lookThen =
  (reach: Reach) =>
  async (tend: Tend, seen: Seen): Promise<Outcome> => {
    const garden = actsFor(tend.caller)
    if (seen.kind === "failed") {
      await looked(tend, garden, (now) => ({ ...now, why: seen.refusal.why }))
      return { kind: "failed", refusal: seen.refusal }
    }
    const outcomes: Outcome[] = []
    await dropped(tend, garden, seen.at)
    for (const one of seen.fresh) {
      const meeting = await readOf(reach, tend, garden, one, seen.at)
      if ((await changed(tend, garden, one.id, (now) => (now === null ? meeting : "same"))) === "unkept") outcomes.push({ kind: "failed", refusal: UNKEPT })
    }
    for (const one of (await meetingsIn(tend, garden)).filter((each) => due(each, seen.at))) {
      const meeting = await readOf(reach, tend, garden, one, seen.at)
      await changed(tend, garden, one.id, (now) => (now === null || !due(now, seen.at) ? "same" : meeting))
    }
    if (outcomes.length === 0) await looked(tend, garden, () => ({ mark: seen.at, why: null, cut: seen.cut }))
    for (const one of await meetingsIn(tend, garden)) if (one.stage.kind === "sorted") outcomes.push(await routed(tend, garden, one.id))
    outcomes.push(await assigned(tend, garden))
    return outcomes.find((one) => one.kind !== "settled") ?? SETTLED
  }

export const lookedNow = async (reach: Reach, tend: Tend): Promise<Outcome> => {
  const seen = await looking(reach)(tend)
  return seen === null ? SETTLED : lookThen(reach)(tend, seen)
}
