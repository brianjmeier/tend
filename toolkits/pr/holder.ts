import { decodeWith, getTendy, list, parseBranch, struct, text, whole, type Answer, type Json, type Branch, type Ending, type Tend, type TendyId, type WorktreeLeaving } from "tend"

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

const TENDY_HAND = "tendy:"

const liveSetter = (tend: Tend, record: PrRecord): TendyId | null => {
  const setters = (record.rules?.rules ?? []).flatMap((set) => (set.by.startsWith(TENDY_HAND) ? [set.by.slice(TENDY_HAND.length)] : []))
  return (tend.roster().entries.find((entry) => setters.includes(entry.id))?.id ?? null) as TendyId | null
}

export const lookerOf = (tend: Tend, record: PrRecord): TendyId | null => holderOf(tend, record.holding) ?? liveSetter(tend, record)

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

const heldNow = (ref: PrRef, garden: string, tendy: TendyId | null, was: Holding | null, fixersOf: FixersOf, branch: Branch | null): Holding => ({
  pull: pullOf(ref),
  garden,
  tendy,
  was: was?.tendy ?? was?.was ?? null,
  left: null,
  fixers: fixersOf(was),
  branch,
})

export const hold = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId | null): Promise<Refused | null> => {
  await fromBeforeRecords(tend)
  const changed = await changeAt(tend, keyOf(ref), (record) => ({ record: { ...record, holding: heldNow(ref, garden, tendy, record.holding, keptFixers, null) }, value: null }))
  return changed.kind === "refused" ? changed : null
}

type Adopted = { readonly kind: "held" } | { readonly kind: "taken"; readonly by: TendyId } | Refused

const HELD: Adopted = { kind: "held" }

export const holdIfNobody = async (tend: Tend, ref: PrRef, garden: string, tendy: TendyId, fixersOf: FixersOf, branch: Branch | null): Promise<Adopted> => {
  const byWords = [...(await holdersOf(tend, ref))].find((one) => one !== tendy) ?? null
  if (byWords !== null) return { kind: "taken", by: byWords }
  const changed = await changeAt<Adopted>(tend, keyOf(ref), (record) => {
    const holding = record.holding
    const holder = holderOf(tend, holding)
    if (holder === tendy) return { record: holding === null || branch === null ? record : { ...record, holding: { ...holding, branch } }, value: HELD }
    if (holder !== null) return { record, value: { kind: "taken", by: holder } }
    if (holding !== null && holding.left !== null && holding.was === tendy) return { record, value: { kind: "refused", refusing: "denied", why: leftByYouWords(ref, holding.left.why) } }
    return { record: { ...record, holding: heldNow(ref, garden, tendy, holding, fixersOf, branch) }, value: HELD }
  })
  return changed.kind === "refused" ? changed : changed.value
}

export const letGoIfNobody = async (tend: Tend, key: string): Promise<Refused | null> => {
  const changed = await changeAt(tend, key, (record) => ({ record: holderOf(tend, record.holding) === null ? { ...record, holding: null } : record, value: null }))
  return changed.kind === "refused" ? changed : null
}

export const heldWords = (tend: Tend, ref: PrRef, holder: TendyId): string => `${named(ref)} is held by ${nameOf(tend, holder)}: a pull request has one holder while it lives`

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

type Landing = { readonly kind: "read"; readonly leaving: WorktreeLeaving; readonly head: string } | { readonly kind: "unread"; readonly why: string }

const unreadWords = (ref: PrRef, why: string): string =>
  `GitHub could not be read, so pr cannot tell whether ${named(ref)} landed, and moves no worktree off its branch: ${why}. Try again once GitHub answers`

const landingOf = async (tend: Tend, ref: PrRef): Promise<Landing> => {
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return { kind: "unread", why: unreadWords(ref, found.why) }
  return { kind: "read", leaving: found.facts.state === "merged" ? "landed" : "open", head: found.facts.headRef }
}

const OPEN_HERE: Landing = { kind: "read", leaving: "open", head: "" }

const leavingFrom = async (tend: Tend, me: TendyId, from: Branch): Promise<Landing> => {
  const standing = (await known(tend)).find((one) => one.holding.tendy === me && one.holding.branch === from)
  return standing === undefined ? OPEN_HERE : landingOf(tend, standing.holding.pull)
}

const leavingIn = (landing: Landing): WorktreeLeaving => (landing.kind === "read" ? landing.leaving : "open")

const movedWhy = (landing: Landing, moved: Answer): string => (landing.kind === "unread" ? landing.why : whyOf(moved))

const movedRefusing = (landing: Landing, moved: Answer): Refused["refusing"] => (landing.kind === "unread" ? "unreachable" : refusingOf(moved))

const unopenWords = (ref: PrRef, state: string): string =>
  `${named(ref)} is ${state}, so it is not taken: a worktree stands only on the branch of an open pull request, and yours stays where it was`

const letGoOf = async (tend: Tend, ref: PrRef, me: TendyId, was: Holding | null): Promise<Refused | null> => {
  const changed = await changeAt(tend, keyOf(ref), (record) => ({ record: record.holding?.tendy === me ? { ...record, holding: was } : record, value: null }))
  return changed.kind === "refused" ? changed : null
}

const takeOnto = async (tend: Tend, ref: PrRef, me: TendyId, from: Branch): Promise<Wrote> => {
  const other = [...(await holdersOf(tend, ref))].find((one) => one !== me) ?? null
  if (other !== null) return { kind: "refused", refusing: "denied", why: heldWords(tend, ref, other) }
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  if (found.facts.fork) return invalid(forkWords(ref))
  if (found.facts.state !== "open") return invalid(unopenWords(ref, found.facts.state))
  const branch = parseBranch(found.facts.headRef)
  if (typeof branch !== "string") return invalid(`${named(ref)}'s head, ${found.facts.headRef}, names no branch a worktree can stand on, so it is not taken`)
  const landing = from === branch ? OPEN_HERE : await leavingFrom(tend, me, from)
  const was = (await known(tend)).find((one) => sameRef(one.holding.pull, ref))?.holding ?? null
  const took = await takeAs(tend, ref, me, branch)
  if (took.kind !== "done") return took
  const moved = await tend.moveWorktree(me, { kind: "branch", branch }, leavingIn(landing))
  if (moved.kind === "done") return wrote({ ...took.done, branch })
  const why = `${named(ref)} is not taken: ${movedWhy(landing, moved)}`
  const unheld = await letGoOf(tend, ref, me, was)
  return { kind: "refused", refusing: movedRefusing(landing, moved), why: unheld === null ? why : `${why}; and pr could not let go of it: ${unheld.why}` }
}

export const take = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null && tend.caller.kind === "person") return pickUp(tend, ref)
  if (me === null) return invalid("only a Tendy holds a pull request, and Tend's own code called pr.take")
  const here = await tend.worktree()
  return here.kind === "worktree" && isRepository(here.remote, ref) ? takeOnto(tend, ref, me, here.branch) : takeAs(tend, ref, me, null)
}

const takeAs = async (tend: Tend, ref: PrRef, me: TendyId, branch: Branch | null): Promise<Wrote> => {
  const took = await holdIfNobody(tend, ref, tend.caller.garden, me, keptFixers, branch)
  if (took.kind === "held") return wrote({ holds: linkOf(ref) })
  if (took.kind === "taken") return { kind: "refused", refusing: "denied", why: heldWords(tend, ref, took.by) }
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

const standsOffAnyTake = async (tend: Tend, ref: PrRef, holder: TendyId): Promise<boolean> => {
  if (callerOf(tend) !== holder) return true
  const here = await tend.worktree()
  return here.kind !== "worktree" || !isRepository(here.remote, ref) || (here.branch as string) === holder
}

const backHome = async (tend: Tend, me: TendyId, ref: PrRef): Promise<Refused | null> => {
  const holding = (await known(tend)).find((one) => sameRef(one.holding.pull, ref))?.holding ?? null
  const holder = holderOf(tend, holding)
  const entry = holder === null ? null : getTendy(tend.roster(), holder)
  if (holding === null || entry === null || (entry.id !== me && entry.parent !== me)) return null
  if (holding.branch === null && (await standsOffAnyTake(tend, ref, entry.id))) return null
  const landing = await landingOf(tend, ref)
  if (landing.kind === "unread" && holding.branch === null) return { kind: "refused", refusing: "unreachable", why: `${named(ref)} is not left alone: ${landing.why}` }
  const branch = parseBranch(holding.branch ?? (landing.kind === "read" ? landing.head : ""))
  if (typeof branch !== "string") return null
  const moved = await tend.onMachine(entry.machine, OFF_HERE, { tendy: entry.id, branch, leaving: leavingIn(landing) })
  return moved.kind === "done" ? null : { kind: "refused", refusing: movedRefusing(landing, moved), why: `${named(ref)} is not left alone: ${movedWhy(landing, moved)}` }
}

export const LEAVE_FOR = "pr.leaveFor"

const wroteOf = (answer: Answer): Wrote => (answer.kind === "done" ? wrote(answer.done as { readonly [field: string]: Json }) : { kind: "refused", refusing: refusingOf(answer), why: whyOf(answer) })

const machinesBelow = (tend: Tend, me: TendyId): readonly string[] => [...new Set(tend.roster().entries.filter((one) => one.parent === me && one.machine !== tend.machine).map((one) => one.machine as string))]

type Asked = { readonly machine: string; readonly answer: Answer }

const farWords = (ref: PrRef, asked: Asked): string => `${named(ref)} is not left alone, and nothing here changed: from ${asked.machine}, where its holder lives: ${whyOf(asked.answer)}`

const leaveOn = async (tend: Tend, machines: readonly string[], ref: PrRef, said: string, me: TendyId): Promise<Wrote> => {
  const asked = await Promise.all(machines.map(async (machine) => ({ machine, answer: await tend.onMachine(machine, LEAVE_FOR, { ...pullOf(ref), why: said, by: me }) })))
  const left = asked.find((one) => one.answer.kind === "done")
  if (left !== undefined) return wroteOf(left.answer)
  const refused = asked.find((one) => refusingOf(one.answer) !== "gone")
  return refused === undefined ? wroteOf(asked[0]!.answer) : { kind: "refused", refusing: refusingOf(refused.answer), why: farWords(ref, refused) }
}

const leftoverLeft = async (tend: Tend, me: TendyId, ref: PrRef, said: string, there: Wrote): Promise<Wrote> => {
  const changed = await changeAt(tend, keyOf(ref), (record) => {
    const holding = record.holding
    if (holding === null || holding.left !== null || holderOf(tend, holding) !== null) return { record, value: null }
    return { record: { ...record, holding: leftNow(holding, unheldLeftWords(nameOf(tend, me), said)) }, value: null }
  })
  return changed.kind === "refused" ? { kind: "refused", refusing: changed.refusing, why: `${named(ref)} was left where its holder lives, but pr could not mark what it keeps here: ${changed.why}` } : there
}

export const leave = async (tend: Tend, ref: PrRef, why: string): Promise<Wrote> => {
  const me = callerOf(tend)
  if (me === null) return invalid("only a Tendy calls pr.leave: you leave a pull request alone by ending the Tendy that holds it")
  if (blank(why)) return invalid(`say why ${named(ref)} is left alone: the person reads it where the pull request is listed`)
  const said = why.trim()
  const records = (await known(tend)).filter((one) => sameRef(one.holding.pull, ref))
  const far = records.some((one) => holderOf(tend, one.holding) !== null) ? [] : machinesBelow(tend, me)
  if (far.length === 0) return leaveAs(tend, me, ref, said)
  const there = await leaveOn(tend, far, ref, said, me)
  if (there.kind === "refused" && there.refusing === "gone") return leaveAs(tend, me, ref, said)
  if (there.kind === "refused" || records.length === 0) return there
  return leftoverLeft(tend, me, ref, said, there)
}

export const leaveFor = async (tend: Tend, ref: PrRef, why: string, by: string): Promise<Wrote> => {
  if (tend.caller.kind !== "toolkit") return { kind: "refused", refusing: "denied", why: "only pr's own code leaves a pull request for a Tendy on another machine: call pr.leave" }
  const head = getTendy(tend.roster(), by as TendyId)
  if (head === null) return invalid(`no Tendy ${by} is on the roster`)
  if (!(await known(tend)).some((one) => sameRef(one.holding.pull, ref))) return { kind: "refused", refusing: "gone", why: `${tend.machine} keeps no holder for ${named(ref)}` }
  return leaveAs(tend, head.id, ref, why)
}

const leaveAs = async (tend: Tend, me: TendyId, ref: PrRef, said: string): Promise<Wrote> => {
  const unmoved = await backHome(tend, me, ref)
  if (unmoved !== null) return unmoved
  const changed = await changeAt<Leaving>(tend, keyOf(ref), (record) => {
    const leaving = leavingOf(tend, me, ref, record.holding, said)
    return leaving.kind === "left" ? { record: { ...record, holding: leaving.holding }, value: leaving } : { record, value: leaving }
  })
  if (changed.kind === "refused") return changed
  if (changed.value.kind === "refused") return changed.value
  return changed.value.told === null ? wrote({ left: linkOf(ref) }) : tellHolder(tend, me, changed.value.told, ref, said)
}

export const OFF_HERE = "pr.offHere"

const isLeaving = (text: string): text is WorktreeLeaving => text === "landed" || text === "open"

export const offHere = async (tend: Tend, tendy: string, branch: string, leaving: string): Promise<Answer> => {
  const who = getTendy(tend.roster(), tendy as TendyId)
  const off = parseBranch(branch)
  if (who === null) return { kind: "refused", refusal: { kind: { kind: "invalid" }, why: `no Tendy ${tendy} is on the roster` } }
  if (typeof off !== "string") return { kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${branch} names no branch` } }
  if (!isLeaving(leaving)) return { kind: "refused", refusal: { kind: { kind: "invalid" }, why: `leaving is landed or open, not ${leaving}` } }
  return tend.moveWorktree(who.id, { kind: "off", branch: off }, leaving)
}

export const worktreeOn = async (tend: Tend): Promise<string | null> => {
  const me = callerOf(tend)
  const here = await tend.worktree()
  if (me === null || here.kind !== "worktree") return null
  const standing = (await known(tend)).find((one) => one.holding.tendy === me && one.holding.branch === here.branch)
  return standing === undefined ? null : linkOf(standing.holding.pull)
}
