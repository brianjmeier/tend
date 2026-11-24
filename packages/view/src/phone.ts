import { PAIRING_MINUTES, type CodeEnded, type PhoneDevice, type PhoneLine, type PhoneShown } from "../../protocol/src/phone"
import { ageOf } from "./age"
import { qrCodeOf, type QrCode } from "./qr"

export type PhoneReading = { readonly kind: "reading" } | { readonly kind: "read"; readonly shown: PhoneShown } | { readonly kind: "refused"; readonly why: string }

export type PhoneTone = "quiet" | "working" | "refused"

export type PhoneScan = { readonly kind: "code"; readonly qr: QrCode } | { readonly kind: "too-long" }

export type PhonePairingView = { readonly code: string; readonly link: string; readonly scan: PhoneScan; readonly ends: string }

export type PhoneDeviceView = { readonly id: string; readonly name: string; readonly seen: string; readonly paired: string }

export type PhoneSwitch = { readonly on: boolean; readonly relay: string }

export type RelayAdvice = { readonly kind: "unset" } | { readonly kind: "refused"; readonly why: string }

export const RELAY_REACH = "A phone reaches this machine through a relay. Tend runs no relay for you."

export const RELAY_RUN = "Run one on a computer of your own, from a copy of Tend's repository:"

export const RELAY_COMMAND = "bun run relay --port 8080"

export const RELAY_HTTPS = "A phone reaches a relay only over https, so put Tailscale or Caddy in front of it."

export const RELAY_INSTRUCTIONS = "https://github.com/brianjmeier/tend/blob/main/apps/relay/README.md"

export type PhoneView = {
  readonly tone: PhoneTone
  readonly words: string
  readonly setting: PhoneSwitch | null
  readonly relay: RelayAdvice | null
  readonly canPair: boolean
  readonly pairing: PhonePairingView | null
  readonly ended: string | null
  readonly devices: readonly PhoneDeviceView[]
}

const phones = (count: number): string => `${count} phone${count === 1 ? "" : "s"}`

const ago = (iso: string, now: number): string => {
  const age = ageOf(iso, now)
  return age === "0m" ? "just now" : `${age} ago`
}

const lineWords = (line: PhoneLine, paired: number): { readonly tone: PhoneTone; readonly words: string } => {
  if (line.kind === "off") return { tone: "quiet", words: "The phone is off." }
  if (line.kind === "no-relay") return { tone: "quiet", words: "No relay is set." }
  if (line.kind === "unusable-relay") return { tone: "refused", words: `The relay's address is kept but not dialled: ${line.why}` }
  if (line.kind === "refused") return { tone: "refused", words: `The relay refused this daemon: ${line.why}` }
  if (line.kind === "taken") return { tone: "refused", words: "Another daemon took this daemon's place at the relay, so this one stopped. Turn the phone off and on again to take it back." }
  if (line.kind === "failed") return { tone: "refused", words: `The phone could not start on this machine: ${line.why}. Fix that, then turn the phone off and on again.` }
  if (line.kind === "dialling" && line.why !== null) return { tone: "working", words: `Dialling the relay again, try ${line.attempt}: ${line.why}` }
  if (line.kind === "dialling") return { tone: "working", words: "Dialling the relay." }
  if (paired === 0) return { tone: "quiet", words: "Waiting for a phone." }
  return { tone: "quiet", words: `Paired with ${phones(paired)}.` }
}

const relayAdvice = (shown: PhoneShown, words: string): RelayAdvice | null => {
  if (shown.relay === "") return { kind: "unset" }
  return shown.line.kind === "unusable-relay" ? { kind: "refused", why: words } : null
}

const minutesLeft = (ends: string, now: number): number => {
  const left = Date.parse(ends) - now
  return left > 0 ? Math.min(PAIRING_MINUTES, Math.max(1, Math.floor(left / 60_000))) : 0
}

const pairingView = (shown: PhoneShown, now: number): PhonePairingView | null => {
  const { pairing } = shown
  if (pairing === null || shown.line.kind !== "up") return null
  const left = minutesLeft(pairing.ends, now)
  if (!(left > 0)) return null
  const qr = qrCodeOf(pairing.link)
  return { code: pairing.code, link: pairing.link, scan: qr === null ? { kind: "too-long" } : { kind: "code", qr }, ends: `The code works for ${left} more minute${left === 1 ? "" : "s"}.` }
}

const endedWords = (ended: CodeEnded): string => {
  if (ended.kind === "used") return `The last code paired ${ended.device}.`
  if (ended.kind === "spent") return `Someone tried the last code ${ended.tries} times without the right letters, so it stopped working and they were not let in.`
  return "The last code ran out of time before a phone used it."
}

const deviceView = (device: PhoneDevice, now: number): PhoneDeviceView => ({ id: device.id, name: device.name, seen: `Last seen ${ago(device.seen, now)}`, paired: `Paired ${ago(device.paired, now)}` })

export const phoneView = (reading: PhoneReading, now: number): PhoneView => {
  if (reading.kind === "reading") return { tone: "working", words: "Asking about the phone.", setting: null, relay: null, canPair: false, pairing: null, ended: null, devices: [] }
  if (reading.kind === "refused") return { tone: "refused", words: reading.why, setting: null, relay: null, canPair: false, pairing: null, ended: null, devices: [] }
  const { shown } = reading
  const said = lineWords(shown.line, shown.devices.length)
  return {
    ...said,
    setting: { on: shown.on, relay: shown.relay },
    relay: relayAdvice(shown, said.words),
    canPair: shown.line.kind === "up",
    pairing: pairingView(shown, now),
    ended: shown.line.kind === "up" && shown.ended !== null ? endedWords(shown.ended) : null,
    devices: shown.devices.map((device) => deviceView(device, now)),
  }
}
