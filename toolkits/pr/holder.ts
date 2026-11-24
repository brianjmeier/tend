import { decodeWith, getTendy, list, struct, text, whole, words, type Tend, type TendyId } from "tend"

import type { PrRef, Refused } from "./reads"
import { changeAt, decodeRecord, keyOf, RECORD_PREFIX, type Holding, type PrRecord } from "./record"
import { invalid, named, wrote, type Wrote } from "./send"

export type Held = PrRef & { readonly link: string }

export type Known = { readonly key: string; readonly record: PrRecord; readonly holding: Holding }

export const linkOf = (ref: PrRef): string => `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`

const heldOf = (ref: PrRef): Held => ({ owner: ref.owner, repo: ref.repo, number: ref.number, link: linkOf(ref) })

const PULL_LINK = /https:\/\/[^\s/]+\/([^\s/]+)\/([^\s/]+)\/pull\/(\d+)/

const BEFORE_RECORDS = "holders:before"

const alive = (tend: Tend, tendy: string | null): tendy is TendyId => tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null

export const holderOf = (tend: Tend, holding: Holding | null): TendyId | null => (holding !== null && alive(tend, holding.tendy) ? holding.tendy : null)

export const nameOf = (tend: Tend, tendy: TendyId): string => getTendy(tend.roster(), tendy)?.name ?? tendy

export const callerOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

export const sameRef = (one: PrRef, other: PrRef): boolean => keyOf(one) === keyOf(other)

export const known = async (tend: Tend): Promise<readonly Known[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX)).sort()
  const read = await Promise.all(keys.map(async (key) => ({ key, kept: decodeRecord(key, await tend.store.get(key)) })))
  return read.flatMap(({ key, kept }) => (kept.kind === "kept" && kept.record.holding !== null ? [{ key, record: kept.record, holding: kept.record.holding }] : []))
}

const fromBeforeRecords = async (tend: Tend): Promise<readonly string[]> => {
  if ((await tend.store.get(BEFORE_RECORDS)) === null) {
    const living = tend.roster().entries.map((entry) => entry.id)
    await tend.store.update(BEFORE_RECORDS, (now) => now ?? living)
  }
  const kept = decodeWith(list(text), await tend.store.get(BEFORE_RECORDS))
  return kept.kind === "decoded" ? kept.value : []
}

const heldByWordsBeforeRecords = async (tend: Tend, tendy: TendyId): Promise<readonly Held[]> => {
  if (!(await fromBeforeRecords(tend)).includes(tendy)) return []
  const found = PULL_LINK.exec(getTendy(tend.roster(), tendy)?.result?.words ?? "")
  return found === null ? [] : [{ link: found[0], owner: found[1]!, repo: found[2]!, number: Number(found[3]) }]
}

const heldAmong = async (tend: Tend, all: readonly Known[], tendy: TendyId): Promise<readonly Held[]> => {
  if (!alive(tend, tendy)) return []
  const mine = all.filter((one) => one.holding.tendy === tendy)
  return mine.length === 0 ? heldByWordsBeforeRecords(tend, tendy) : mine.map((one) => heldOf(one.holding.pull))
}

export const heldBy = async (tend: Tend, tendy: TendyId): Promise<readonly Held[]> => heldAmong(tend, await known(tend), tendy)

export type Holds = { readonly tendy: TendyId; readonly held: Held }

export const allHeld = async (tend: Tend): Promise<readonly Holds[]> => {
  const all = await known(tend)
  const each = await Promise.all(tend.roster().entries.map(async (entry) => (await heldAmong(tend, all, entry.id)).map((held) => ({ tendy: entry.id, held }))))
  return each.flat()
}

export const holdersOf = async (tend: Tend, ref: PrRef): Promise<ReadonlySet<TendyId>> => new Set((await allHeld(tend)).filter((one) => sameRef(one.held, ref)).map((one) => one.tendy))

export const heldByCaller = async (tend: Tend): Promise<readonly Held[]> => {
  const me = callerOf(tend)
  return me === null ? [] : heldBy(tend, me)
}

export const holds = async (tend: Tend, tendy: TendyId, ref: PrRef): Promise<boolean> => (await heldBy(tend, tendy)).some((one) => sameRef(one, ref))

const pullOf = (ref: PrRef): PrRef => ({ owner: ref.owner, repo: ref.repo, number: ref.number })

const heldNow = (ref: PrRef, garden: string, tendy: TendyId | null, was: Holding | null): Holding => ({
  pull: pullOf(ref),
  garden,
  tendy,
  was: was?.tendy ?? was?.was ?? null,
})

export const hold = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId | null): Promise<Refused | null> => {
  await fromBeforeRecords(tend)
  const changed = await changeAt(tend, keyOf(ref), (record) => ({ record: { ...record, holding: heldNow(ref, garden, tendy, record.holding) }, value: null }))
  return changed.kind === "refused" ? changed : null
}

type Adopted = { readonly kind: "held" } | { readonly kind: "taken"; readonly by: TendyId } | Refused

const holdIfNobody = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId): Promise<Adopted> => {
  const byWords = [...(await holdersOf(tend, ref))].find((one) => one !== tendy) ?? null
  if (byWords !== null) return { kind: "taken", by: byWords }
  const changed = await changeAt<TendyId | null>(tend, keyOf(ref), (record) => {
    const holder = holderOf(tend, record.holding)
    if (holder === tendy) return { record, value: null }
    if (holder !== null) return { record, value: holder }
    return { record: { ...record, holding: heldNow(ref, garden, tendy, record.holding) }, value: null }
  })
  if (changed.kind === "refused") return changed
  return changed.value === null ? { kind: "held" } : { kind: "taken", by: changed.value }
}

export const letGoIfNobody = async (tend: Tend, key: string): Promise<Refused | null> => {
  const changed = await changeAt(tend, key, (record) => ({ record: holderOf(tend, record.holding) === null ? { ...record, holding: null } : record, value: null }))
  return changed.kind === "refused" ? changed : null
}

export const heldWords = (tend: Tend, ref: PrRef, holder: TendyId): string => `${named(ref)} is held by ${nameOf(tend, holder)}: a pull request has one holder while it lives`

export type Spent = { readonly pull: PrRef; readonly how: "taken" | "given" }

const TAKE_PREFIX = "take:"

const takeKey = (tendy: TendyId): string => `${TAKE_PREFIX}${tendy}`

const spentOf = struct<Spent>({ pull: struct<PrRef>({ owner: text, repo: text, number: whole }), how: words(["taken", "given"]) })

type Spending = { readonly kind: "set" } | { readonly kind: "kept" } | { readonly kind: "spent"; readonly spent: Spent } | Refused

const spend = async (tend: Tend, tendy: TendyId, ref: PrRef, how: Spent["how"]): Promise<Spending> => {
  const key = takeKey(tendy)
  const seen: { now: Spending } = { now: { kind: "refused", refusing: "unreachable", why: `the store did not change ${key}` } }
  const written = await tend.store.update(key, (now) => {
    if (now === null) {
      seen.now = { kind: "set" }
      return { pull: pullOf(ref), how }
    }
    const kept = decodeWith(spentOf, now)
    if (kept.kind === "refused") seen.now = { kind: "refused", refusing: "invalid", why: `what pr keeps under ${key} does not read as a take (${kept.why}), so it is left as it is` }
    else seen.now = sameRef(kept.value.pull, ref) ? { kind: "kept" } : { kind: "spent", spent: kept.value }
    return now
  })
  if (written.kind === "closed") return { kind: "refused", refusing: "unreachable", why: `the call ended before pr could keep that ${named(ref)} is this Tendy's one take; nothing was kept` }
  return seen.now
}

const unspend = async (tend: Tend, tendy: TendyId, ref: PrRef): Promise<Refused | null> => {
  const written = await tend.store.update(takeKey(tendy), (now) => {
    const kept = decodeWith(spentOf, now)
    return kept.kind === "decoded" && sameRef(kept.value.pull, ref) ? null : now
  })
  return written.kind === "closed" ? { kind: "refused", refusing: "unreachable", why: `${named(ref)} was not taken, and pr could not give back the take it set aside for it` } : null
}

export type Took = Adopted | { readonly kind: "spent"; readonly spent: Spent }

export const holdOnce = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId, how: Spent["how"]): Promise<Took> => {
  const spending = await spend(tend, tendy, ref, how)
  if (spending.kind === "refused" || spending.kind === "spent") return spending
  const held = await holdIfNobody(tend, ref, garden, tendy)
  if (held.kind === "held" || spending.kind === "kept") return held
  return (await unspend(tend, tendy, ref)) ?? held
}

const tookWords = (spent: Spent, asked: PrRef): string => {
  const why = spent.how === "given" ? `you were started to fix ${named(spent.pull)}` : `you took ${named(spent.pull)}`
  return `a Tendy takes one pull request, and ${why}: ${named(asked)} is not taken`
}

export const take = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null) return invalid(`only a Tendy holds a pull request, and ${tend.caller.kind === "person" ? "the person" : "Tend's own code"} called pr.take`)
  const took = await holdOnce(tend, ref, tend.caller.garden, me, "taken")
  if (took.kind === "held") return wrote({ holds: linkOf(ref) })
  if (took.kind === "taken") return { kind: "refused", refusing: "denied", why: heldWords(tend, ref, took.by) }
  if (took.kind === "spent") return { kind: "refused", refusing: "denied", why: tookWords(took.spent, ref) }
  return took
}

const endedIn = (tend: Tend, holding: Holding | null, tendy: TendyId): Holding | null => {
  if (holding === null) return null
  if (holding.tendy === tendy) return { ...holding, tendy: null, was: tendy }
  return holding.garden === tendy && holderOf(tend, holding) === null ? null : holding
}

export const endHoldings = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX))
  await Promise.all(keys.map((key) => changeAt(tend, key, (record) => ({ record: { ...record, holding: endedIn(tend, record.holding, tendy) }, value: null }))))
}
