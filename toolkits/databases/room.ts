import { durationWords, nextToAsk, type Lease, type Leases } from "./lease"

const MINUTE = 60_000

export const ASK_AFTER_MS = 10 * MINUTE

export const ANSWER_WITHIN_MS = 10 * MINUTE

export const SPARED_MS = 30 * MINUTE

export const sparedFor = (times: number, idleLimit: number): number => Math.min(idleLimit, SPARED_MS * 2 ** Math.max(0, times - 1))

export type Step =
  | { readonly kind: "wait" }
  | { readonly kind: "ask-holder"; readonly holder: Lease }
  | { readonly kind: "ask-gardener"; readonly holder: Lease; readonly gardener: string }
  | { readonly kind: "spare"; readonly holder: Lease }
  | { readonly kind: "stuck" }

const WAIT: Step = { kind: "wait" }

const isAsked = (one: Lease): boolean => one.state.kind === "ready" && one.asking !== null

export const stepFor = (leases: Leases, waiter: Lease, now: number, gardenerOf: (tendy: string) => string | null): Step => {
  const open = Object.values(leases).filter(isAsked)
  const unanswered = open.find((one) => one.asking !== null && now - one.asking.at >= ANSWER_WITHIN_MS) ?? null
  if (unanswered !== null) {
    const gardener = unanswered.asking?.who === "holder" ? gardenerOf(unanswered.tendy) : null
    return gardener === null ? { kind: "spare", holder: unanswered } : { kind: "ask-gardener", holder: unanswered, gardener }
  }
  if (open.length > 0) return WAIT
  const askable = Object.values(leases).filter((one) => one.tendy !== waiter.tendy && one.state.kind === "ready" && !one.kept && one.sparedUntil <= now)
  const holder = nextToAsk(askable)
  if (holder !== null) return { kind: "ask-holder", holder }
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

const heldLine = (named: Named, one: Lease, now: number): string => `${named(one.tendy)}: ${one.kept ? "kept by the person" : quietWords(one, now)}`

export const stuckLetter = (named: Named, leases: Leases, waiter: Lease, now: number): string => {
  const holders = Object.values(leases).filter((one) => one.tendy !== waiter.tendy && one.state.kind === "ready")
  return [
    "Every database on this machine is in use: each holder asked said it still needs its own or did not answer, and none is given back without its yes.",
    `Ask the person with messages.ask whether one can be released for you; they release any database with Release on its row in Databases. Those held now:\n${holders.map((one) => heldLine(named, one, now)).join("\n")}`,
  ].join("\n\n")
}
