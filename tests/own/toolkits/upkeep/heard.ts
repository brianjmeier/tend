import { decodeWith, struct, versionOfBuild, whole, words, type Tend } from "tend"

import type { Desk } from "./desk"
import { keptAll } from "./facts"
import { troublesKept } from "./reports"
import { titleOf, type Seen } from "./shown"
import { fixCarriedWords } from "./words"

export const HEARD = "heard:"

type Waits = { readonly kind: "waits"; readonly at: number }

const waits = struct<Waits>({ kind: words(["waits"]), at: whole })

type Landed = { readonly seen: Seen; readonly key: string; readonly carried: boolean }

const landedOf = (one: Seen): readonly Landed[] => {
  const landing = one.landing
  if (landing.kind === "in your build") return [{ seen: one, key: `${HEARD}${one.ticket.path}@${landing.commit}`, carried: true }]
  return landing.kind === "not in your build" ? [{ seen: one, key: `${HEARD}${one.ticket.path}@${landing.commit}`, carried: false }] : []
}

const waited = (tend: Tend, key: string, at: number) => tend.store.update(key, (stored) => stored ?? { kind: "waits", at })

const toldNow = async (tend: Tend, key: string, at: number): Promise<boolean> => {
  const won = { now: false }
  await tend.store.update(key, (stored) => {
    if (decodeWith(waits, stored).kind !== "decoded") return stored
    won.now = true
    return { kind: "told", build: String(tend.build), at }
  })
  return won.now
}

const reportersOf = async (tend: Tend, path: string): Promise<ReadonlySet<string>> => {
  const linked = new Set((await keptAll(tend.store)).flatMap((one) => (one.fact.kind === "ticket" && one.fact.path === path ? [one.key] : [])))
  return new Set((await troublesKept(tend.store)).flatMap((one) => (linked.has(one.key) ? one.reporters : [])))
}

const tell = async (tend: Tend, one: Landed): Promise<void> => {
  const reporters = await reportersOf(tend, one.seen.ticket.path)
  const said = fixCarriedWords(titleOf(one.seen.ticket), versionOfBuild(String(tend.build)))
  const reached = tend.roster().entries.filter((entry) => reporters.has(String(entry.id)))
  await Promise.all(reached.map((entry) => tend.fyi(entry.id, said)))
}

export const heard = async (tend: Tend, desk: Desk): Promise<void> => {
  const landed = desk.seen.flatMap(landedOf)
  const keys = new Set(await tend.store.keys())
  await Promise.all(landed.filter((one) => !one.carried && !keys.has(one.key)).map((one) => waited(tend, one.key, desk.now)))
  for (const one of landed.filter((each) => each.carried && keys.has(each.key))) {
    if (await toldNow(tend, one.key, desk.now)) await tell(tend, one)
  }
}
