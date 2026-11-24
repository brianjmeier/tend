import { decodeWith, getTendy, list, text, type Tend, type TendyId } from "tend"

import type { PrRef, Refused } from "./reads"
import { changeAt, decodeRecord, keyOf, RECORD_PREFIX, type Holding, type HowHeld, type PrRecord } from "./record"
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

const heldNow = (ref: PrRef, garden: string, tendy: TendyId | null, how: HowHeld, was: Holding | null): Holding => ({
  pull: { owner: ref.owner, repo: ref.repo, number: ref.number },
  garden,
  tendy,
  was: was?.tendy ?? was?.was ?? null,
  how,
})

export const hold = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId | null): Promise<Refused | null> => {
  await fromBeforeRecords(tend)
  const changed = await changeAt(tend, keyOf(ref), (record) => ({ record: { ...record, holding: heldNow(ref, garden, tendy, "opened", record.holding) }, value: null }))
  return changed.kind === "refused" ? changed : null
}

export type Adopted = { readonly kind: "held" } | { readonly kind: "taken"; readonly by: TendyId } | Refused

export const holdIfNobody = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId, how: Exclude<HowHeld, "opened">): Promise<Adopted> => {
  const byWords = [...(await holdersOf(tend, ref))].find((one) => one !== tendy) ?? null
  if (byWords !== null) return { kind: "taken", by: byWords }
  const changed = await changeAt<TendyId | null>(tend, keyOf(ref), (record) => {
    const holder = holderOf(tend, record.holding)
    if (holder === tendy) return { record, value: null }
    if (holder !== null) return { record, value: holder }
    return { record: { ...record, holding: heldNow(ref, garden, tendy, how, record.holding) }, value: null }
  })
  if (changed.kind === "refused") return changed
  return changed.value === null ? { kind: "held" } : { kind: "taken", by: changed.value }
}

export const letGoIfNobody = async (tend: Tend, key: string): Promise<Refused | null> => {
  const changed = await changeAt(tend, key, (record) => ({ record: holderOf(tend, record.holding) === null ? { ...record, holding: null } : record, value: null }))
  return changed.kind === "refused" ? changed : null
}

export const heldWords = (tend: Tend, ref: PrRef, holder: TendyId): string => `${named(ref)} is held by ${nameOf(tend, holder)}: a pull request has one holder while it lives`

const tookWords = (mine: Holding, asked: PrRef): string => {
  const why = mine.how === "given" ? `you were started to fix ${named(mine.pull)}` : `you hold ${named(mine.pull)} by a take`
  return `a Tendy takes one pull request, and ${why}: ${named(asked)} is not taken`
}

const firstTaken = async (tend: Tend, tendy: TendyId): Promise<Holding | null> => (await known(tend)).find((one) => one.holding.tendy === tendy && one.holding.how !== "opened")?.holding ?? null

const untaken = (holding: Holding | null, tendy: TendyId): Holding | null => {
  if (holding === null || holding.tendy !== tendy || holding.how !== "taken") return holding
  return holding.was === null ? null : { ...holding, tendy: null }
}

export const take = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null) return invalid(`only a Tendy holds a pull request, and ${tend.caller.kind === "person" ? "the person" : "Tend's own code"} called pr.take`)
  const before = await firstTaken(tend, me)
  if (before !== null && !sameRef(before.pull, ref)) return { kind: "refused", refusing: "denied", why: tookWords(before, ref) }
  const taken = await holdIfNobody(tend, ref, tend.caller.garden, me, "taken")
  if (taken.kind === "refused") return taken
  if (taken.kind === "taken") return { kind: "refused", refusing: "denied", why: heldWords(tend, ref, taken.by) }
  const kept = await firstTaken(tend, me)
  if (kept === null || sameRef(kept.pull, ref)) return wrote({ holds: linkOf(ref) })
  const undone = await changeAt(tend, keyOf(ref), (record) => ({ record: { ...record, holding: untaken(record.holding, me) }, value: null }))
  return undone.kind === "refused" ? undone : { kind: "refused", refusing: "denied", why: tookWords(kept, ref) }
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
