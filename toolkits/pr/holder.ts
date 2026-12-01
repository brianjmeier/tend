import { decodeWith, getTendy, list, parseBranch, struct, text, whole, words, type Answer, type Branch, type Ending, type Tend, type TendyId } from "tend"

import { client } from "../github/client"

import { byHeadWords, byHolderWords, byPersonWords, leftByYouWords, pickedUpWords, toldHolderWords, unheldLeftWords } from "./left"
import { fresh, repositoryIn, type PrRef, type Refused } from "./reads"
import { changeAt, decodeRecord, keyOf, RECORD_PREFIX, type Fixers, type Holding, type PrRecord } from "./record"
import { blank, invalid, named, wrote, type Wrote } from "./send"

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

export type FixersOf = (was: Holding | null) => Fixers | null

export const keptFixers: FixersOf = (was) => was?.fixers ?? null

const heldNow = (ref: PrRef, garden: string, tendy: TendyId | null, was: Holding | null, fixersOf: FixersOf): Holding => ({
  pull: pullOf(ref),
  garden,
  tendy,
  was: was?.tendy ?? was?.was ?? null,
  left: null,
  fixers: fixersOf(was),
})

export const hold = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId | null): Promise<Refused | null> => {
  await fromBeforeRecords(tend)
  const changed = await changeAt(tend, keyOf(ref), (record) => ({ record: { ...record, holding: heldNow(ref, garden, tendy, record.holding, keptFixers) }, value: null }))
  return changed.kind === "refused" ? changed : null
}

type Adopted = { readonly kind: "held" } | { readonly kind: "taken"; readonly by: TendyId } | Refused

const HELD: Adopted = { kind: "held" }

const holdIfNobody = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId, fixersOf: FixersOf): Promise<Adopted> => {
  const byWords = [...(await holdersOf(tend, ref))].find((one) => one !== tendy) ?? null
  if (byWords !== null) return { kind: "taken", by: byWords }
  const changed = await changeAt<Adopted>(tend, keyOf(ref), (record) => {
    const holding = record.holding
    const holder = holderOf(tend, holding)
    if (holder === tendy) return { record, value: HELD }
    if (holder !== null) return { record, value: { kind: "taken", by: holder } }
    if (holding !== null && holding.left !== null && holding.was === tendy) return { record, value: { kind: "refused", refusing: "denied", why: leftByYouWords(ref, holding.left.why) } }
    return { record: { ...record, holding: heldNow(ref, garden, tendy, holding, fixersOf) }, value: HELD }
  })
  return changed.kind === "refused" ? changed : changed.value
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

export const holdOnce = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId, how: Spent["how"], fixersOf: FixersOf): Promise<Took> => {
  const spending = await spend(tend, tendy, ref, how)
  if (spending.kind === "refused" || spending.kind === "spent") return spending
  const held = await holdIfNobody(tend, ref, garden, tendy, fixersOf)
  if (held.kind === "held" || spending.kind === "kept") return held
  return (await unspend(tend, tendy, ref)) ?? held
}

const tookWords = (spent: Spent, asked: PrRef): string => {
  const why = spent.how === "given" ? `you were started to fix ${named(spent.pull)}` : `you took ${named(spent.pull)}`
  return `a Tendy takes one pull request, and ${why}: ${named(asked)} is not taken`
}

const pickUp = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const changed = await changeAt<boolean>(tend, keyOf(ref), (record) => {
    const holding = record.holding
    if (holding === null || holding.left === null) return { record, value: false }
    return { record: { ...record, holding: { ...holding, left: null, fixers: null } }, value: true }
  })
  if (changed.kind === "refused") return changed
  if (changed.value) return wrote({ pickedUp: pickedUpWords(ref) })
  return invalid(`only a Tendy holds a pull request, and the person called pr.take: the person's take picks up only a pull request left alone, and ${named(ref)} is not`)
}

const refusingOf = (answer: Answer): Refused["refusing"] => {
  if (answer.kind !== "refused") return "unreachable"
  const kind = answer.refusal.kind.kind
  return kind === "invalid" || kind === "denied" || kind === "gone" ? kind : "unreachable"
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "Tend did not answer whether the worktree moved")

const isRepository = (remote: string, ref: PrRef): boolean => repositoryIn(remote)?.toLowerCase() === `${ref.owner}/${ref.repo}`.toLowerCase()

const forkWords = (ref: PrRef): string =>
  `${named(ref)} comes from a fork, so its branch lives in another repository than ${ref.owner}/${ref.repo}: your worktree cannot push it, so it is not taken and your worktree stays where it was`

const takeOnto = async (tend: Tend, ref: PrRef, me: TendyId, from: Branch): Promise<Wrote> => {
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  if (found.facts.fork) return invalid(forkWords(ref))
  const branch = parseBranch(found.facts.headRef)
  if (typeof branch !== "string") return invalid(`${named(ref)}'s head, ${found.facts.headRef}, names no branch a worktree can stand on, so it is not taken`)
  const moved = await tend.moveWorktree(me, { kind: "branch", branch })
  if (moved.kind !== "done") return { kind: "refused", refusing: refusingOf(moved), why: `${named(ref)} is not taken: ${whyOf(moved)}` }
  const took = await takeAs(tend, ref, me)
  if (took.kind === "done") return wrote({ ...took.done, branch })
  const back = await tend.moveWorktree(me, { kind: "branch", branch: from })
  return back.kind === "done" ? took : { ...took, why: `${took.why}; and your worktree stays on ${branch}: ${whyOf(back)}` }
}

export const take = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null && tend.caller.kind === "person") return pickUp(tend, ref)
  if (me === null) return invalid("only a Tendy holds a pull request, and Tend's own code called pr.take")
  const here = await tend.worktree()
  return here.kind === "worktree" && isRepository(here.remote, ref) ? takeOnto(tend, ref, me, here.branch) : takeAs(tend, ref, me)
}

const takeAs = async (tend: Tend, ref: PrRef, me: TendyId): Promise<Wrote> => {
  const took = await holdOnce(tend, ref, tend.caller.garden, me, "taken", keptFixers)
  if (took.kind === "held") return wrote({ holds: linkOf(ref) })
  if (took.kind === "taken") return { kind: "refused", refusing: "denied", why: heldWords(tend, ref, took.by) }
  if (took.kind === "spent") return { kind: "refused", refusing: "denied", why: tookWords(took.spent, ref) }
  return took
}

const leftNow = (holding: Holding, why: string): Holding => ({ ...holding, tendy: null, was: holding.tendy ?? holding.was, left: { why, owes: null } })

const endedIn = (tend: Tend, holding: Holding | null, ending: Ending, name: string): Holding | null => {
  if (holding === null) return null
  if (holding.tendy !== ending.tendy) return holding.garden === ending.tendy && holderOf(tend, holding) === null ? null : holding
  return ending.by.kind === "person" ? leftNow(holding, byPersonWords(name)) : { ...holding, tendy: null, was: ending.tendy }
}

const endedName = (tend: Tend, tendy: TendyId): string => tend.archived().find((one) => one.id === tendy)?.name ?? nameOf(tend, tendy)

export const endHoldings = async (tend: Tend, ending: Ending): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX))
  const name = endedName(tend, ending.tendy)
  await Promise.all(keys.map((key) => changeAt(tend, key, (record) => ({ record: { ...record, holding: endedIn(tend, record.holding, ending, name) }, value: null }))))
}

type Leaving = { readonly kind: "left"; readonly holding: Holding; readonly told: TendyId | null } | Refused

const denied = (why: string): Refused => ({ kind: "refused", refusing: "denied", why })

const leavingOf = (tend: Tend, me: TendyId, ref: PrRef, holding: Holding | null, why: string): Leaving => {
  if (holding === null) return invalid(`pr keeps no holder for ${named(ref)}: it knows a pull request a Tendy opened with pr.open or took with pr.take`)
  if (holding.left !== null) return invalid(`${named(ref)} is left alone already: ${holding.left.why}`)
  const holder = holderOf(tend, holding)
  const mine = nameOf(tend, me)
  if (holder === me) return { kind: "left", holding: leftNow(holding, byHolderWords(mine, why)), told: null }
  if (holder !== null && getTendy(tend.roster(), holder)?.parent === me) return { kind: "left", holding: leftNow(holding, byHeadWords(mine, nameOf(tend, holder), why)), told: holder }
  if (holder !== null) return denied(`${named(ref)} is held by ${nameOf(tend, holder)}: only its holder, or the Tendy whose garden its holder grows in, leaves it alone`)
  if (holding.garden === me) return { kind: "left", holding: leftNow(holding, unheldLeftWords(mine, why)), told: null }
  return denied(`nobody holds ${named(ref)}, and it is kept in ${nameOf(tend, holding.garden as TendyId)}'s garden: only the Tendy at its head leaves it alone`)
}

const tellHolder = async (tend: Tend, me: TendyId, holder: TendyId, ref: PrRef, why: string): Promise<Wrote> => {
  const mailed = await tend.mail(holder, toldHolderWords(nameOf(tend, me), linkOf(ref), why))
  if (mailed.kind === "done") return wrote({ left: linkOf(ref), told: nameOf(tend, holder) })
  return wrote({ left: linkOf(ref), untold: `${nameOf(tend, holder)} was not told: ${mailed.kind === "refused" ? mailed.refusal.why : "the letter waits to be let through"}` })
}

export const sourceOf = (tend: Tend): string | null => {
  if (tend.caller.kind === "person") return "the person's own press"
  const words = tend.checked().find((allowed) => allowed.words !== null)?.words ?? null
  if (words === null) return null
  const name = tend.roster().entries.find((entry) => entry.id === words.tendy)?.name ?? words.tendy
  if (words.kind === "pressed") return `the person, by a press on ${name}'s board that ran ${words.tool}`
  return `the person, in words to ${name}: “${words.quote}”`
}

const mayWords = (act: string): string => `only its holder, the person, or a call on the person's own words ${act} it`

const recordedHolder = async (tend: Tend, ref: PrRef): Promise<TendyId | null> =>
  (await known(tend)).filter((one) => sameRef(one.holding.pull, ref)).map((one) => holderOf(tend, one.holding)).find((one) => one !== null) ?? null

export const actRefusal = async (tend: Tend, ref: PrRef, act: string): Promise<Refused | null> => {
  const me = callerOf(tend)
  const holder = await recordedHolder(tend, ref)
  if (sourceOf(tend) !== null || (me !== null && holder === me)) return null
  if (holder === null) return denied(`nobody holds ${named(ref)}, and ${mayWords(act)}: hold it first with pr.take, or ask the person with messages.ask`)
  const name = nameOf(tend, holder)
  return denied(`${named(ref)} is held by ${name}, and ${mayWords(act)}: ask ${name} with messages.mail, or the person with messages.ask`)
}

const backHome = async (tend: Tend, me: TendyId, ref: PrRef): Promise<Refused | null> => {
  const holder = await recordedHolder(tend, ref)
  if (holder === null || (holder !== me && getTendy(tend.roster(), holder)?.parent !== me)) return null
  const moved = await tend.moveWorktree(holder, { kind: "own" })
  return moved.kind === "done" ? null : { kind: "refused", refusing: refusingOf(moved), why: `${named(ref)} is not left alone: ${whyOf(moved)}` }
}

export const leave = async (tend: Tend, ref: PrRef, why: string): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null) return invalid("only a Tendy calls pr.leave: you leave a pull request alone by ending the Tendy that holds it")
  if (blank(why)) return invalid(`say why ${named(ref)} is left alone: the person reads it where the pull request is listed`)
  const unmoved = await backHome(tend, me, ref)
  if (unmoved !== null) return unmoved
  const said = why.trim()
  const changed = await changeAt<Leaving>(tend, keyOf(ref), (record) => {
    const leaving = leavingOf(tend, me, ref, record.holding, said)
    return leaving.kind === "left" ? { record: { ...record, holding: leaving.holding }, value: leaving } : { record, value: leaving }
  })
  if (changed.kind === "refused") return changed
  if (changed.value.kind === "refused") return changed.value
  return changed.value.told === null ? wrote({ left: linkOf(ref) }) : tellHolder(tend, me, changed.value.told, ref, said)
}
