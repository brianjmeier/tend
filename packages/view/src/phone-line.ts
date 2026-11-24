import type { Paired, PairStep } from "../../client/src/pairing"
import type { RelayState } from "../../client/src/relay"
import type { Differs, Down, Refusal } from "../../client/src/sealed"
import type { PairingLink } from "../../protocol/src/phone"

export const PAIRING_STEPS: readonly string[] = ["On the Mac, open Settings, then This machine, then The phone, and press “Pair a phone”.", "Point this phone's camera at the code the Mac shows, and open the link it finds."]

export type PairingTone = "working" | "said" | "refused"

export type PairingEnded = Exclude<Paired, { readonly kind: "paired" }> | { readonly kind: "spoiled" } | { readonly kind: "unkept"; readonly why: string }

export type Progress = { readonly kind: "working"; readonly step: PairStep; readonly relay: string } | { readonly kind: "ended"; readonly ended: PairingEnded }

export type Unconfirmed = { readonly kind: "unconfirmed" }

export type Pairing = Progress | Unconfirmed

export type PairingShown = { readonly tone: PairingTone; readonly words: string }

const hostOf = (relay: string): string => (URL.canParse(relay) ? new URL(relay).host : relay)

const STEP_WORDS: Readonly<Record<PairStep, (host: string) => string>> = {
  dialling: (host) => `Reaching the relay at ${host}.`,
  sealing: (host) => `Opening a sealed line to the Mac through ${host}.`,
  proving: (host) => `Pairing with the Mac through ${host}.`,
}

const sentence = (words: string): string => (/[.!?]$/.test(words) ? words : `${words}.`)

export const outdatedWords = (met: Differs): string => {
  if (met.behind === "phone") return `This phone's app (${met.ours}) is older than Tend on the Mac (${met.theirs}): install the phone's app again from the same Tend as the Mac.`
  if (met.behind === "daemon") return `Tend on the Mac (${met.theirs}) is older than this phone's app (${met.ours}): update Tend on the Mac, then try again.`
  return `This phone's app (${met.ours}) and Tend on the Mac (${met.theirs}) speak different wires: install both from the same Tend.`
}

const AGAIN = "then open the link again."

const NEW_LINK = "On the Mac, press “Pair a phone” again and open the new link on this phone."

const NEW_CODE = "On your Mac, open Settings, then This machine, then The phone, and press “Pair a phone” for a new code."

export const STAYS_LISTED = "This phone stays listed on the Mac until you remove it there."

export const REPLACES = "The pairing it has now is then removed from its Mac."

const MAY_LIST = "did not confirm, so it may still list this phone: revoke it there if it does."

export const UNCONFIRMED = `This phone forgot its pairing. The Mac ${MAY_LIST}`

export const LEAVING = "Asking the Mac to remove this phone from its list."

export const REFUSAL_WORDS: Readonly<Record<Refusal, string>> = {
  closed: "The line closed before the Mac sealed it.",
  unsealed: "The Mac did not seal the line in time.",
  unread: "The Mac did not say which version it speaks.",
  unproved: "The Mac did not let this phone in in time.",
  broken: "Something came over the line that its seal does not open.",
  failed: "This phone could not open the line.",
}

const UNREACHED = "This phone cannot reach the relay."

const DROPPED = "The line to the Mac closed. The garden shows what it last had until the line is back."

const downWords = (down: Down): string => {
  if (down.kind === "no-relay") return `${UNREACHED} Check this phone is online, ${AGAIN}`
  if (down.kind === "away") return `The relay answers, but the Mac is not on it. Check Tend is running on the Mac with the phone turned on, ${AGAIN}`
  if (down.kind === "outdated") return outdatedWords(down.met)
  if (down.kind === "unpaired") return sentence(`The Mac refused this phone: ${down.why}`)
  const why = down.kind === "refused" ? REFUSAL_WORDS[down.refusal] : "The line to the Mac closed before pairing."
  return `${why} On the Mac, press “Pair a phone” again, ${AGAIN}`
}

const endedWords = (ended: PairingEnded): string => {
  if (ended.kind === "spoiled") return `The pairing this phone kept could not be read. ${NEW_LINK} ${STAYS_LISTED}`
  if (ended.kind === "unkept") return `${sentence(`This phone could not keep the pairing: ${ended.why}`)} ${NEW_LINK} ${STAYS_LISTED}`
  if (ended.kind === "not-a-link") return `That is not a pairing link. ${NEW_LINK}`
  if (ended.kind === "too-long") return `That link is too long to be a pairing link. ${NEW_LINK}`
  if (ended.kind === "name") return sentence(`This phone's name was refused: ${ended.why}`)
  if (ended.kind === "denied") return `${sentence(`The Mac refused the pairing: ${ended.why}`)} ${NEW_CODE}`
  return downWords(ended.down)
}

export const pairingShown = (pairing: Pairing): PairingShown => {
  if (pairing.kind === "working") return { tone: "working", words: STEP_WORDS[pairing.step](hostOf(pairing.relay)) }
  if (pairing.kind === "unconfirmed") return { tone: "said", words: UNCONFIRMED }
  return { tone: "refused", words: endedWords(pairing.ended) }
}

export type Offer = { readonly kind: "offered"; readonly link: PairingLink } | Pairing

export type OfferPress = "pair" | "replace" | "keep" | "close"

export type OfferShown = { readonly title: string; readonly code: string | null; readonly words: string; readonly tone: PairingTone; readonly presses: readonly OfferPress[] }

export type Held = { readonly kind: "kept" | "pairing"; readonly relay: string } | { readonly kind: "none" }

const THE_MAC = "with the Mac that shows this code"

const NOT_SHOWN = "If your Mac is not showing this code, close this."

const offeredWords = (relay: string, held: Held): string => {
  const host = hostOf(relay)
  if (held.kind === "none") return `It pairs this phone ${THE_MAC}, through ${host}. ${NOT_SHOWN}`
  const heldHost = hostOf(held.relay)
  const pairs = host === heldHost ? `It would pair this phone again, ${THE_MAC}, through ${host}.` : `It would pair this phone ${THE_MAC}, through ${host} instead of ${heldHost}.`
  return held.kind === "kept" ? `${pairs} ${REPLACES} ${NOT_SHOWN}` : `${pairs} ${NOT_SHOWN}`
}

const OFFERED_PRESSES: Readonly<Record<Held["kind"], readonly OfferPress[]>> = { none: ["pair", "close"], pairing: ["replace", "close"], kept: ["replace", "keep"] }

export const offerShown = (offer: Offer, held: Held): OfferShown => {
  if (offer.kind === "offered") return { title: "A pairing link arrived", code: offer.link.code, words: offeredWords(offer.link.relay, held), tone: "working", presses: OFFERED_PRESSES[held.kind] }
  if (offer.kind === "unconfirmed") return { title: "Paired with the new link", code: null, words: `The Mac this phone was paired with before ${MAY_LIST}`, tone: "said", presses: ["close"] }
  const { tone, words } = pairingShown(offer)
  if (offer.kind === "working") return { title: "Pairing with the new link", code: null, words, tone, presses: [] }
  return { title: held.kind === "kept" ? "This phone stays paired as it was" : "That link was not used", code: null, words, tone, presses: ["close"] }
}

export type LinePress = "try" | "pair"

export type LineShown = { readonly title: string; readonly words: string; readonly doing: string | null; readonly press: LinePress | null }

const secondsWords = (left: number): string => {
  const seconds = Math.ceil(left / 1_000)
  if (seconds <= 0) return "Dialling again now."
  return `Dialling again in ${seconds} second${seconds === 1 ? "" : "s"}.`
}

type Waiting = Extract<RelayState, { readonly kind: "waiting" }>

const waitingShown = (state: Waiting, now: number): LineShown => {
  const doing = secondsWords(state.again - now)
  const { down } = state
  if (down.kind === "no-relay") return { title: "The relay cannot be reached", words: `${UNREACHED} Check it is online.`, doing, press: "try" }
  if (down.kind === "away") return { title: "The Mac is not on the relay", words: "The relay answers, but Tend on the Mac is not there: it may be asleep or stopped, or have the phone turned off.", doing, press: "try" }
  if (down.kind === "dropped") return { title: "The line to the Mac dropped", words: DROPPED, doing, press: "try" }
  return { title: "The line to the Mac was refused", words: REFUSAL_WORDS[down.refusal], doing, press: "try" }
}

export const lineShown = (state: RelayState, now: number): LineShown | null => {
  if (state.kind === "up" || state.kind === "stopped") return null
  if (state.kind === "waiting") return waitingShown(state, now)
  if (state.kind === "unpaired") return { title: "This phone is not paired any more", words: sentence(`The Mac refused this phone: ${state.why}`), doing: null, press: "pair" }
  if (state.kind === "outdated") return { title: "This phone and the Mac speak different versions", words: outdatedWords(state.met), doing: null, press: "try" }
  if (state.attempt <= 1) return null
  return { title: "Reaching the Mac again", words: "The line to the Mac is being opened again.", doing: `Try ${state.attempt}.`, press: null }
}

export const deviceNameOf = (agent: string, touchPoints: number): string => {
  if (agent.includes("iPhone")) return "iPhone"
  if (agent.includes("iPad") || (agent.includes("Macintosh") && touchPoints > 1)) return "iPad"
  if (agent.includes("Android")) return agent.includes("Mobile") ? "Android phone" : "Android tablet"
  return "Phone"
}
