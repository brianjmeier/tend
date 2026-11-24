import type { HeldFrom, HeldToolkit, ListenerRan, TendyId } from "../../protocol/src/index"
import { ageOf, spanWords } from "./age"
import type { HeldLine, HeldView, HoldingView, HoldsView, ListenerLine, Palette, Tendy } from "./index"

export type HoldsWords = {
  readonly garden: string
  readonly nameOf: (tendy: TendyId) => string | null
  readonly roleName: (tendy: Tendy) => string
  readonly paletteOf: (tendy: Tendy) => Palette
  readonly now: number
}

const ENDED_HANDER = "a Tendy that has ended"

const whyWords = (words: HoldsWords, role: string, from: HeldFrom): string => {
  if (from.kind === "role") return `every ${role} holds it`
  if (from.kind === "base") return "every role holds it"
  if (from.kind === "garden") return `${words.nameOf(from.at) ?? from.at} adds it to every ${role}`
  return `${words.nameOf(from.by) ?? ENDED_HANDER} handed it the ${from.part} part`
}

const isOwn = (from: HeldFrom): boolean => from.kind === "role" || from.kind === "base"

const heldOf = (words: HoldsWords, role: string, toolkits: readonly HeldToolkit[]): HeldView => {
  if (toolkits.length === 0) return { kind: "only", words: "Holds no toolkit." }
  if (toolkits.every((one) => one.from.every(isOwn))) return { kind: "only", words: `Holds only what every ${role} holds: ${toolkits.map((one) => one.name).join(", ")}.` }
  return { kind: "each", toolkits: toolkits.map((one): HeldLine => ({ key: one.toolkit, name: one.name, why: one.from.map((from) => whyWords(words, role, from)).join(", and ") })) }
}

const ago = (at: string, now: number): string => `${ageOf(at, now)} ago`

const doneWords = (ran: ListenerRan, now: number): string => {
  if (ran.looked === null) return "has not looked yet"
  return ran.acted === null ? "has not acted yet" : `last acted ${ago(ran.acted, now)}`
}

const saysOf = (ran: ListenerRan, now: number): string => `${ran.listener} looks every ${spanWords(ran.every)} and ${doneWords(ran, now)}.`

const failedSinceLook = (ran: ListenerRan): boolean => ran.failed !== null && (ran.looked === null || Date.parse(ran.failed.at) >= Date.parse(ran.looked))

const listenerOf = (ran: ListenerRan, now: number): ListenerLine => ({
  key: ran.listener,
  says: saysOf(ran, now),
  failed: ran.failed === null ? null : `${ago(ran.failed.at, now)} it ${ran.failed.what}: ${ran.failed.why}`,
  trouble: failedSinceLook(ran),
})

const UNLISTED_GARDEN = "a garden not listed here"

const stoppedOf = (words: HoldsWords, tendy: Tendy, name: string): string | null => {
  const looking = tendy.holds.looking
  if (tendy.holds.listeners.length === 0 || looking.kind === "looks") return null
  return `Automations are off in ${words.nameOf(looking.garden) ?? UNLISTED_GARDEN}, so ${name}'s listeners do not look.`
}

const holdingOf = (words: HoldsWords, tendy: Tendy, name: string): HoldingView => {
  const role = words.roleName(tendy)
  return { tendy: tendy.id, name, role, palette: words.paletteOf(tendy), held: heldOf(words, role, tendy.holds.toolkits), stopped: stoppedOf(words, tendy, name), listeners: tendy.holds.listeners.map((ran) => listenerOf(ran, words.now)) }
}

const saidOf = (listening: boolean): string | null => (listening ? null : "Nothing here runs on the clock.")

export const holdsViewOf = (words: HoldsWords, owner: Tendy, inside: readonly Tendy[]): HoldsView => {
  const shown = [holdingOf(words, owner, words.garden), ...inside.map((tendy) => holdingOf(words, tendy, tendy.name))]
  return { says: saidOf(shown.some((one) => one.listeners.length > 0)), tendies: shown }
}
