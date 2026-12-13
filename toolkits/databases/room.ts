import { durationWords, isBuilding, isWaiting, MINUTE, nextToAsk, withLease, type Asking, type Lease, type Leases } from "./lease"

export const ASK_AFTER_MS = 10 * MINUTE

export const ANSWER_WITHIN_MS = 10 * MINUTE

export const SPARED_MS = 30 * MINUTE

export const sparedFor = (times: number, idleLimit: number): number => Math.min(idleLimit, SPARED_MS * 2 ** Math.max(0, times - 1))

export type Step =
  | { readonly kind: "wait" }
  | { readonly kind: "ask-holder"; readonly holder: Lease; readonly gardener: string | null }
  | { readonly kind: "ask-gardener"; readonly holder: Lease; readonly gardener: string }
  | { readonly kind: "spare"; readonly holder: Lease }
  | { readonly kind: "stuck" }

const WAIT: Step = { kind: "wait" }

const isOpen = (leases: Leases, one: Lease): one is Lease & { readonly asking: Asking } => {
  if (one.state.kind !== "ready" || one.asking === null) return false
  const asker = leases[one.asking.for] ?? null
  return asker !== null && isWaiting(asker)
}

export const stepFor = (leases: Leases, waiter: Lease, now: number, gardenerOf: (tendy: string) => string | null): Step => {
  const open = Object.values(leases).filter((one) => isOpen(leases, one)).filter((one) => one.asking.who !== "person")
  const unanswered = open.find((one) => now - one.asking.at >= ANSWER_WITHIN_MS) ?? null
  if (unanswered !== null) {
    const gardener = unanswered.asking.who === "holder" ? gardenerOf(unanswered.tendy) : null
    return gardener === null ? { kind: "spare", holder: unanswered } : { kind: "ask-gardener", holder: unanswered, gardener }
  }
  if (open.length > 0) return WAIT
  const others = Object.values(leases).filter((one) => one.tendy !== waiter.tendy)
  const askable = others.filter((one) => one.state.kind === "ready" && !one.kept && one.sparedUntil <= now)
  const holder = nextToAsk(askable)
  if (holder !== null) return { kind: "ask-holder", holder, gardener: gardenerOf(holder.tendy) }
  if (others.some(isBuilding)) return WAIT
  return waiter.state.kind === "asked" && !waiter.state.toldStuck ? { kind: "stuck" } : WAIT
}

export type Named = (tendy: string) => string

const quietWords = (one: Lease, now: number): string => `no database activity for ${durationWords(now - one.touchedAt)}`

export const holderLetter = (named: Named, waiter: Lease, holder: Lease, gardener: string | null, now: number, spared: number): string =>
  [
    `${named(waiter.tendy)} is waiting for a database on this machine, and none is free. Yours has had ${quietWords(holder, now)}.`,
    "Only give it back if you are done with it: your work comes first.",
    `If you are done with it, give it back with databases.release. If you still need it, say so with databases.using naming yourself, and you are not asked again for ${durationWords(spared)}.`,
    gardener === null ? `If you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, it is kept and you are asked again later.` : `If you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, ${named(gardener)} is asked instead.`,
  ].join("\n\n")

export const gardenerLetter = (named: Named, waiter: Lease, holder: Lease, now: number): string =>
  [
    `${named(waiter.tendy)} is waiting for a database on this machine, and none is free. ${named(holder.tendy)}, in your garden, did not answer within ${durationWords(ANSWER_WITHIN_MS)} whether it still needs its own, which has had ${quietWords(holder, now)}.`,
    `If ${named(holder.tendy)} is done with it, give it back for it with databases.releaseFor naming ${holder.tendy}: its data goes with it. If it still needs it, say so with databases.using naming ${holder.tendy}.`,
    `Nothing is taken without an answer: if you do not answer within ${durationWords(ANSWER_WITHIN_MS)}, it is kept.`,
  ].join("\n\n")

export const askedOfThePerson = (leases: Leases, waiter: Lease): readonly Lease[] => {
  if (waiter.state.kind !== "asked" || !waiter.state.toldStuck) return []
  return Object.values(leases)
    .filter((one) => isOpen(leases, one) && one.asking.who === "person" && one.asking.for === waiter.tendy)
    .sort((left, right) => left.tendy.localeCompare(right.tendy))
}

const keptSoFarWords = (named: Named, holder: Lease): string => {
  if (holder.kept) return `You kept ${named(holder.tendy)}'s database.`
  if (holder.askedTimes === 0) return `${named(holder.tendy)} said it still needs it.`
  return holder.askedTimes === 1 ? `${named(holder.tendy)} was asked once and kept it.` : `${named(holder.tendy)} was asked ${holder.askedTimes} times and kept it each time.`
}

export const personQuestion = (named: Named, waiter: Lease, holder: Lease): string =>
  `${named(waiter.tendy)} is waiting for a database, and every one on this machine is in use. Release ${named(holder.tendy)}'s? ${keptSoFarWords(named, holder)}`

export const releasedWords = (named: Named, waiter: Lease, holder: Lease): string => `${named(holder.tendy)}'s database and its data are taken down, and ${named(waiter.tendy)} gets the room`

export const keptWords = (named: Named, holder: Lease, spared: number): string => (holder.kept ? `${named(holder.tendy)} keeps it` : `${named(holder.tendy)} keeps it, and is not asked again for ${durationWords(spared)}`)

export type Decided = { readonly step: Step; readonly waiter: Lease }

const withHolder = (leases: Leases, holder: Lease, change: Partial<Lease>): Leases => withLease(leases, holder.tendy, { ...holder, ...change })

export const decided = (tendy: string, now: number, idle: number, gardenerOf: (tendy: string) => string | null) => (leases: Leases): readonly [Leases, Decided | null] => {
  const waiter = leases[tendy] ?? null
  if (waiter === null || !isWaiting(waiter)) return [leases, null]
  const step = stepFor(leases, waiter, now, gardenerOf)
  const seen = { step, waiter }
  if (step.kind === "wait") return [leases, seen]
  if (step.kind === "stuck") {
    const asking: Asking = { who: "person", for: tendy, at: now }
    const held = Object.values(leases).filter((one) => one.tendy !== tendy && one.state.kind === "ready")
    const asked = held.reduce((all, holder) => withHolder(all, holder, { asking }), leases)
    return [withLease(asked, tendy, { ...waiter, state: { ...waiter.state, toldStuck: true } }), seen]
  }
  if (step.kind === "spare") return [withHolder(leases, step.holder, { asking: null, sparedUntil: now + sparedFor(step.holder.askedTimes, idle) }), seen]
  if (step.kind === "ask-gardener") return [withHolder(leases, step.holder, { asking: { who: "gardener", for: tendy, at: now } }), seen]
  const holder: Lease = { ...step.holder, asking: { who: "holder", for: tendy, at: now }, askedTimes: step.holder.askedTimes + 1 }
  return [withLease(withLease(leases, holder.tendy, holder), tendy, { ...waiter, state: { ...waiter.state, toldStuck: false } }), { step: { ...step, holder }, waiter }]
}
