import { actsFor, refusal, valueOf, type Got, type Outcome, type Refusal, type Tend } from "tend"

import { readingState } from "../reading/index"
import type { Fireflies, Listed, Transcript } from "./fireflies"
import { changed, looked, lookOf, meetingFrom, meetingsIn, placedIn, WINDOW_MS, type Meeting } from "./kept"
import { itemOf, owed, peersFor, readingKey, routed, SORTED } from "./sorting"

export const LOOK_MS = 10 * 60_000

const LAG_MS = 24 * 60 * 60_000

export type Seen = { readonly kind: "listed"; readonly fresh: readonly Listed[]; readonly at: number } | { readonly kind: "failed"; readonly refusal: Refusal }

export type Reach = (tend: Tend) => Fireflies

const SETTLED: Outcome = { kind: "settled" }

const refusalOf = <T>(got: Exclude<Got<T>, { readonly kind: "value" }>): Refusal => (got.kind === "refused" ? got.refusal : refusal("unreachable", got.condition.waitsFor))

const openAsks = (tend: Tend): ReadonlySet<string> | null => {
  const read = tend.asksOpen()
  return read.kind === "asks" ? new Set(read.asks.map((one) => one.ask)) : null
}

const owes = (one: Meeting, at: number, open: ReadonlySet<string> | null): boolean => one.date < at - WINDOW_MS || one.stage.kind !== "sorted" || placedIn(one).some((placed) => owed(placed.route, at, open))

export const looking =
  (reach: Reach) =>
  async (tend: Tend): Promise<Seen | null> => {
    const garden = actsFor(tend.caller)
    const look = await lookOf(tend, garden)
    const at = tend.world.clock.now()
    const listed = await reach(tend).list(look.mark === null ? at - WINDOW_MS : Math.max(at - WINDOW_MS, look.mark - LAG_MS))
    if (listed.kind !== "value") return { kind: "failed", refusal: refusalOf(listed) }
    const kept = await meetingsIn(tend, garden)
    const fresh = listed.value.filter((one) => one.date >= at - WINDOW_MS && !kept.some((was) => was.id === one.id))
    const open = openAsks(tend)
    return fresh.length === 0 && look.why === null && !kept.some((one) => owes(one, at, open)) ? null : { kind: "listed", fresh, at }
  }

const unreadyFrom = (garden: string, one: Listed, why: string): Meeting => ({ id: one.id, garden, title: one.title, date: one.date, attendees: [], overview: "", actions: "", link: null, sections: [], stage: { kind: "unready", why } })

const readOf = async (reach: Reach, tend: Tend, garden: string, one: Listed): Promise<Meeting> => {
  const got: Got<Transcript> = await reach(tend).read(one.id)
  return got.kind === "value" ? meetingFrom(garden, got.value) : unreadyFrom(garden, one, refusalOf(got).why)
}

const UNKEPT = refusal("unreachable", "meetings could not keep what it read, so it reads it again on its next look")

const assigned = async (tend: Tend, garden: string): Promise<Outcome> => {
  const waiting = (await meetingsIn(tend, garden)).filter((one) => one.stage.kind === "reading")
  const gardens = peersFor(tend, garden)
  const answer = await tend.call("reading.assign", { key: readingKey(garden), under: "caller", items: waiting.map((one) => itemOf(one, gardens)), then: SORTED })
  const state = valueOf(answer, "state", readingState)
  if (state.kind !== "value") return { kind: "failed", refusal: refusalOf(state) }
  return state.value.kind === "failed" || state.value.kind === "unstarted" ? { kind: "failed", refusal: refusal("unreachable", state.value.why) } : SETTLED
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
    for (const one of await meetingsIn(tend, garden)) if (one.date < seen.at - WINDOW_MS) await changed(tend, garden, one.id, (now) => (now === null ? "same" : null))
    for (const one of seen.fresh) {
      const meeting = await readOf(reach, tend, garden, one)
      if ((await changed(tend, garden, one.id, (now) => (now === null ? meeting : "same"))) === "unkept") outcomes.push({ kind: "failed", refusal: UNKEPT })
    }
    for (const one of (await meetingsIn(tend, garden)).filter((each) => each.stage.kind === "unready" && !seen.fresh.some((fresh) => fresh.id === each.id))) {
      const meeting = await readOf(reach, tend, garden, one)
      await changed(tend, garden, one.id, (now) => (now === null || now.stage.kind !== "unready" || JSON.stringify(now.stage) === JSON.stringify(meeting.stage) ? "same" : meeting))
    }
    if (outcomes.length === 0) await looked(tend, garden, () => ({ mark: seen.at, why: null }))
    for (const one of await meetingsIn(tend, garden)) if (one.stage.kind === "sorted") outcomes.push(await routed(tend, garden, one.id))
    outcomes.push(await assigned(tend, garden))
    return outcomes.find((one) => one.kind !== "settled") ?? SETTLED
  }

export const lookedNow = async (reach: Reach, tend: Tend): Promise<Outcome> => {
  const seen = await looking(reach)(tend)
  return seen === null ? SETTLED : lookThen(reach)(tend, seen)
}
