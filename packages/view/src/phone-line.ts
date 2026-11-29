import type { Paired, PairStep } from "../../client/src/pairing"
import type { RelayState } from "../../client/src/relay"
import type { Differs, Down, Refusal } from "../../client/src/sealed"
import { LINE_REQUEST_BYTES_BOUND, type PairingLink } from "../../protocol/src/phone"
import type { NotCrossed } from "../../protocol/src/procedures"
import type { HomeElsewhere } from "./set-up"

export type Device = "phone" | "iPad" | "tablet"

const A_DEVICE: Readonly<Record<Device, string>> = { phone: "a phone", iPad: "an iPad", tablet: "a tablet" }

export type PairingTone = "working" | "said" | "refused"

export type PairingEnded = Exclude<Paired, { readonly kind: "paired" }> | { readonly kind: "spoiled" } | { readonly kind: "unkept"; readonly why: string }

export type Progress = { readonly kind: "working"; readonly step: PairStep; readonly relay: string } | { readonly kind: "ended"; readonly ended: PairingEnded }

export type Unconfirmed = { readonly kind: "unconfirmed" }

export type Pairing = Progress | Unconfirmed

export type PairingShown = { readonly tone: PairingTone; readonly words: string }

const hostOf = (relay: string): string => (URL.canParse(relay) ? new URL(relay).host : relay)

const STEP_WORDS: Readonly<Record<PairStep, (host: string) => string>> = {
  dialling: (host) => `Reaching the relay at ${host}.`,
  sealing: (host) => `Opening a sealed line to the computer through ${host}.`,
  proving: (host) => `Pairing with the computer through ${host}.`,
}

const sentence = (words: string): string => (/[.!?]$/.test(words) ? words : `${words}.`)

const AGAIN = "then open the link again."

const THE_PHONE_ON_THE_COMPUTER = "On the computer, open Settings, then Phone, find the computer's name"

const NEW_CODE = `${THE_PHONE_ON_THE_COMPUTER}, and make a new pairing code.`

export const REPLACES = "The pairing it has now is then removed from its computer."

const DROPPED = "The line to the computer closed. The garden shows what it last had until the line is back."

export type Offer = { readonly kind: "offered"; readonly link: PairingLink } | Pairing

export type OfferPress = "pair" | "replace" | "keep" | "close"

export type OfferShown = { readonly title: string; readonly code: string | null; readonly words: string; readonly tone: PairingTone; readonly presses: readonly OfferPress[] }

export type Held = { readonly kind: "kept" | "pairing"; readonly relay: string } | { readonly kind: "none" }

const WITH_THE_COMPUTER = "with the computer that shows this code"

const NOT_SHOWN = "If the computer is not showing this code, close this."

const OFFERED_PRESSES: Readonly<Record<Held["kind"], readonly OfferPress[]>> = { none: ["pair", "close"], pairing: ["replace", "close"], kept: ["replace", "keep"] }

export type LinePress = "try" | "pair"

export type LineShown = { readonly title: string; readonly words: string; readonly doing: string | null; readonly press: LinePress | null }

const secondsWords = (left: number): string => {
  const seconds = Math.ceil(left / 1_000)
  if (seconds <= 0) return "Dialling again now."
  return `Dialling again in ${seconds} second${seconds === 1 ? "" : "s"}.`
}

type Waiting = Extract<RelayState, { readonly kind: "waiting" }>

export type PhoneWords = {
  readonly title: string
  readonly heading: string
  readonly steps: readonly string[]
  readonly staysListed: string
  readonly unconfirmed: string
  readonly leaving: string
  readonly tooBig: string
  readonly homeElsewhere: HomeElsewhere
  readonly appearance: string
  readonly outdated: (met: Differs) => string
  readonly pairing: (pairing: Pairing) => PairingShown
  readonly offer: (offer: Offer, held: Held) => OfferShown
  readonly line: (state: RelayState, now: number) => LineShown | null
  readonly notCrossed: (name: string, why: NotCrossed) => string
}

export const phoneWordsFor = (device: Device): PhoneWords => {
  const it = `this ${device}`
  const It = `This ${device}`
  const NEW_LINK = `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and open its link on ${it}.`
  const STAYS_LISTED = `${It} stays listed on the computer until you remove it there.`
  const MAY_LIST = `did not confirm, so it may still list ${it}: revoke it there if it does.`
  const UNREACHED = `${It} cannot reach the relay.`
  const REFUSAL_WORDS: Readonly<Record<Refusal, string>> = {
    closed: "The line closed before the computer sealed it.",
    unsealed: "The computer did not seal the line in time.",
    unread: "The computer did not say which version it speaks.",
    unproved: `The computer did not let ${it} in in time.`,
    broken: "Something came over the line that its seal does not open.",
    failed: `${It} could not open the line.`,
  }

  const outdated = (met: Differs): string => {
    if (met.behind === "phone") return `${It}'s app (${met.ours}) is older than Tend on the computer (${met.theirs}): install the ${device}'s app again from the same Tend as the computer.`
    if (met.behind === "daemon") return `Tend on the computer (${met.theirs}) is older than ${it}'s app (${met.ours}): update Tend on the computer, then try again.`
    return `${It}'s app (${met.ours}) and Tend on the computer (${met.theirs}) speak different wires: install both from the same Tend.`
  }

  const downWords = (down: Down): string => {
    if (down.kind === "no-relay") return `${UNREACHED} Check ${it} is online, ${AGAIN}`
    if (down.kind === "away") return `The relay answers, but the computer is not on it. Check Tend is running on the computer with the phone turned on, ${AGAIN}`
    if (down.kind === "outdated") return outdated(down.met)
    if (down.kind === "unpaired") return `${sentence(`The computer refused ${it}: ${down.why}`)} ${NEW_LINK}`
    const why = down.kind === "refused" ? REFUSAL_WORDS[down.refusal] : "The line to the computer closed before pairing."
    return `${why} ${NEW_LINK}`
  }

  const endedWords = (ended: PairingEnded): string => {
    if (ended.kind === "spoiled") return `The pairing ${it} kept could not be read. ${NEW_LINK} ${STAYS_LISTED}`
    if (ended.kind === "unkept") return `${sentence(`${It} could not keep the pairing: ${ended.why}`)} ${NEW_LINK} ${STAYS_LISTED}`
    if (ended.kind === "not-a-link") return `That is not a pairing link. ${NEW_LINK}`
    if (ended.kind === "too-long") return `That link is too long to be a pairing link. ${NEW_LINK}`
    if (ended.kind === "name") return sentence(`${It}'s name was refused: ${ended.why}`)
    if (ended.kind === "denied") return `${sentence(`The computer refused the pairing: ${ended.why}`)} ${NEW_CODE}`
    return downWords(ended.down)
  }

  const unconfirmed = `${It} forgot its pairing. The computer ${MAY_LIST}`

  const pairing = (shown: Pairing): PairingShown => {
    if (shown.kind === "working") return { tone: "working", words: STEP_WORDS[shown.step](hostOf(shown.relay)) }
    if (shown.kind === "unconfirmed") return { tone: "said", words: unconfirmed }
    return { tone: "refused", words: endedWords(shown.ended) }
  }

  const offeredWords = (relay: string, held: Held): string => {
    const host = hostOf(relay)
    if (held.kind === "none") return `It pairs ${it} ${WITH_THE_COMPUTER}, through ${host}. ${NOT_SHOWN}`
    const heldHost = hostOf(held.relay)
    const pairs = host === heldHost ? `It would pair ${it} again, ${WITH_THE_COMPUTER}, through ${host}.` : `It would pair ${it} ${WITH_THE_COMPUTER}, through ${host} instead of ${heldHost}.`
    return held.kind === "kept" ? `${pairs} ${REPLACES} ${NOT_SHOWN}` : `${pairs} ${NOT_SHOWN}`
  }

  const offer = (offered: Offer, held: Held): OfferShown => {
    if (offered.kind === "offered") return { title: "A pairing link arrived", code: offered.link.code, words: offeredWords(offered.link.relay, held), tone: "working", presses: OFFERED_PRESSES[held.kind] }
    if (offered.kind === "unconfirmed") return { title: "Paired with the new link", code: null, words: `The computer ${it} was paired with before ${MAY_LIST}`, tone: "said", presses: ["close"] }
    const { tone, words } = pairing(offered)
    if (offered.kind === "working") return { title: "Pairing with the new link", code: null, words, tone, presses: [] }
    return { title: held.kind === "kept" ? `${It} stays paired as it was` : "That link was not used", code: null, words, tone, presses: ["close"] }
  }

  const waitingShown = (state: Waiting, now: number): LineShown => {
    const doing = secondsWords(state.again - now)
    const { down } = state
    if (down.kind === "no-relay") return { title: "The relay cannot be reached", words: `${UNREACHED} Check it is online.`, doing, press: "try" }
    if (down.kind === "away") return { title: "The computer is not on the relay", words: "The relay answers, but Tend on the computer is not there: it may be asleep or stopped, or have the phone turned off.", doing, press: "try" }
    if (down.kind === "dropped") return { title: "The line to the computer dropped", words: DROPPED, doing, press: "try" }
    return { title: "The line to the computer was refused", words: REFUSAL_WORDS[down.refusal], doing, press: "try" }
  }

  const line = (state: RelayState, now: number): LineShown | null => {
    if (state.kind === "up" || state.kind === "stopped") return null
    if (state.kind === "waiting") return waitingShown(state, now)
    if (state.kind === "unpaired") return { title: `${It} is not paired any more`, words: sentence(`The computer refused ${it}: ${state.why}`), doing: null, press: "pair" }
    if (state.kind === "outdated") return { title: `${It} and the computer speak different versions`, words: outdated(state.met), doing: null, press: "try" }
    if (state.attempt <= 1) return null
    return { title: "Reaching the computer again", words: "The line to the computer is being opened again.", doing: `Try ${state.attempt}.`, press: null }
  }

  const notCrossed = (name: string, why: NotCrossed): string => {
    if (why.kind === "scripted") return `${name} is drawn on the Mac only: it runs a script, and scripts do not run on ${it}.`
    return `${name} is drawn on the Mac only: its words are ${why.bytes.toLocaleString("en-US")} bytes, and the line to ${it} carries at most ${why.most.toLocaleString("en-US")} bytes at once.`
  }

  return {
    title: It,
    heading: `Pair ${it} with Tend`,
    steps: [NEW_CODE, `Point ${it}'s camera at the code the computer shows, and open the link it finds.`],
    staysListed: STAYS_LISTED,
    unconfirmed,
    leaving: `Asking the computer to remove ${it} from its list.`,
    tooBig: `${it} sends at most ${LINE_REQUEST_BYTES_BOUND / (1024 * 1024)} MB to the computer at once`,
    homeElsewhere: { title: "Home is not started on the computer yet", words: `Start it there: open Tend on the computer and press “Start Home here”. ${It} opens the garden by itself once Home is there.` },
    appearance: `On ${A_DEVICE[device]}, Tend follows the ${device}'s own light and dark.`,
    outdated,
    pairing,
    offer,
    line,
    notCrossed,
  }
}

export type Named = { readonly name: string; readonly device: Device }

export const deviceNameOf = (agent: string, touchPoints: number): Named => {
  if (agent.includes("iPhone")) return { name: "iPhone", device: "phone" }
  if (agent.includes("iPad") || (agent.includes("Macintosh") && touchPoints > 1)) return { name: "iPad", device: "iPad" }
  if (agent.includes("Android") && agent.includes("Mobile")) return { name: "Android phone", device: "phone" }
  if (agent.includes("Android")) return { name: "Android tablet", device: "tablet" }
  return { name: "Phone", device: "phone" }
}
