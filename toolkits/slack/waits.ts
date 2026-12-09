import { isRecord, refusal, shownKey, tellOnce, type Json, type ListenerDeclaration, type Outcome, type Tend, type TendyId, type Written } from "tend"

import { callerOf, countOf, look, newsWords, sawNews, whereWords, type News, type Place } from "./conversation"

export const REPLY_LOOK_MS = 60_000

export const WAIT_FOR_MS = 24 * 60 * 60_000

export type Wait = Place & { readonly since: number }

const SETTLED: Outcome = { kind: "settled" }

const waitsOf = (tendy: TendyId): string => `wait:${tendy}:`

const keyOf = (tendy: TendyId, place: Place): string => `${waitsOf(tendy)}${place.channel}:${place.thread ?? "channel"}`

const toldOf = (tendy: TendyId): string => `told:${tendy}`

const waitIn = (kept: Json | null): Wait | null => {
  if (!isRecord(kept)) return null
  const { channel, thread, since } = kept
  return typeof channel === "string" && (typeof thread === "string" || thread === null) && typeof since === "number" ? { channel, thread, since } : null
}

export const waitHere = (tend: Tend, tendy: TendyId, place: Place): Promise<Written> =>
  tend.store.put(keyOf(tendy, place), { channel: place.channel, thread: place.thread, since: tend.world.clock.now() })

export const waitingWords = (place: Place): string =>
  `You are waiting for a reply in ${whereWords(place)}. Tend looks there and in its channel every minute and mails you what is new, so end your turn instead of waiting in it.`

export const endsWait = (wait: Wait, news: News): boolean => news.thread.length > 0 || wait.thread === null

const waiting = async (tend: Tend): Promise<readonly Wait[] | null> => {
  const me = callerOf(tend)
  if (me === null) return null
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(waitsOf(me))).sort()
  const waits = (await Promise.all(keys.map(async (key) => waitIn(await tend.store.get(key))))).filter((wait): wait is Wait => wait !== null)
  return waits.length === 0 ? null : waits
}

const heardWords = (wait: Wait, news: News, late: boolean, over: boolean): string =>
  [
    ...(countOf(news) === 0 ? [] : [`New in ${whereWords(wait)}, where you asked for a reply:`, newsWords(news)]),
    ...(late ? [`Nobody has replied in a day in ${whereWords(wait)}.`] : []),
    over ? "You are no longer waiting there. Read it, and decide what to do next." : "You are still waiting for a reply in the thread.",
  ].join("\n\n")

const hear = async (tend: Tend, me: TendyId, wait: Wait): Promise<Outcome> => {
  const looked = await look(tend, me, wait)
  if (looked.kind === "refused") return looked.answer.kind === "refused" ? { kind: "failed", refusal: looked.answer.refusal } : { kind: "failed", refusal: refusal("unreachable", `${whereWords(wait)} could not be read`) }
  const late = tend.world.clock.now() - wait.since >= WAIT_FOR_MS
  if (countOf(looked.news) === 0 && !late) return SETTLED
  const over = late || endsWait(wait, looked.news)
  const words = heardWords(wait, looked.news, late, over)
  const told = await tellOnce(tend, toldOf(me), me, `${keyOf(me, wait)}@${wait.since}:${shownKey(words)}`, words)
  if (told.kind === "unsaid") return { kind: "failed", refusal: refusal("unreachable", told.why) }
  await sawNews(tend, me, wait.channel, looked.news)
  if (over) await tend.store.remove(keyOf(me, wait))
  return SETTLED
}

const hearAll = async (tend: Tend, waits: readonly Wait[]): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const outcomes: Outcome[] = []
  for (const wait of waits) outcomes.push(await hear(tend, me, wait))
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

export const replies: ListenerDeclaration<readonly Wait[]> = { id: "replies", every: REPLY_LOOK_MS, when: waiting, then: hearAll }

export const forgetWaits = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(waitsOf(tendy)) || key === toldOf(tendy))
  for (const key of keys) await tend.store.remove(key)
}
