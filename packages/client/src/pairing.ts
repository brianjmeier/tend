import { decodeWith, struct, text, type Decoder } from "../../protocol/src/decode"
import { decodeKeyPair, keptKeyPair } from "../../protocol/src/keys"
import { deviceNameRefusal, isPairingPlace, notPairedHere, readPairingLink, type PairingLink } from "../../protocol/src/phone"
import type { WireOurs } from "../../protocol/src/wire"
import type { KeyPair, Timers } from "../../world/src/index"
import { isRefused, isWaits, parsedJson, type Called } from "./index"
import type { RelayClient, Sealed } from "./relay"
import { openLine, type Down, type Reach, type Stage } from "./sealed"

export type Pairing = Sealed & { readonly device: string; readonly name: string }

export type Written = { readonly kind: "written" } | { readonly kind: "refused"; readonly why: string }

export type Keep = {
  read(): string | null
  write(text: string): Written
  clear(): void
}

export type MemoryKeep = Keep & { text(): string | null }

export const memoryKeep = (): MemoryKeep => {
  let held: string | null = null
  return {
    read: () => held,
    write: (said) => {
      held = said
      return { kind: "written" }
    },
    clear: () => {
      held = null
    },
    text: () => held,
  }
}

type KeptPairing = Omit<Pairing, "key"> & { readonly key: unknown }

const keptOf = (pairing: Pairing): KeptPairing => ({ ...pairing, key: keptKeyPair(pairing.key) })

const anything: Decoder<unknown> = { decode: (value) => value }

const pairing = struct<KeptPairing>({ relay: text, route: text, seal: text, key: anything, device: text, name: text })

export type KeptRead = { readonly kind: "none" } | { readonly kind: "kept"; readonly pairing: Pairing } | { readonly kind: "spoiled" }

const SPOILED: KeptRead = { kind: "spoiled" }

export const keptPairing = (keep: Keep): KeptRead => {
  const said = keep.read()
  if (said === null) return { kind: "none" }
  const parsed = parsedJson(said)
  if (parsed.kind === "broken") return SPOILED
  const read = decodeWith(pairing, parsed.value)
  if (read.kind !== "decoded" || !isPairingPlace(read.value)) return SPOILED
  const key = decodeKeyPair(read.value.key, "sign")
  return key === null ? SPOILED : { kind: "kept", pairing: { ...read.value, key } }
}

export const keepPairing = (keep: Keep, kept: Pairing): Written => keep.write(JSON.stringify(keptOf(kept)))

export const forgetPairing = (keep: Keep): void => keep.clear()

export const PAIRING_LINK_MAX_BYTES = 4096

export type LinkRefused = { readonly kind: "too-long" } | { readonly kind: "not-a-link" }

export type LinkRead = { readonly kind: "link"; readonly link: PairingLink } | LinkRefused

export const linkRead = (said: string): LinkRead => {
  if (said.length > PAIRING_LINK_MAX_BYTES || new TextEncoder().encode(said).length > PAIRING_LINK_MAX_BYTES) return { kind: "too-long" }
  const link = readPairingLink(said.trim())
  return link === null ? { kind: "not-a-link" } : { kind: "link", link }
}

export type Paired =
  | { readonly kind: "paired"; readonly pairing: Pairing }
  | LinkRefused
  | { readonly kind: "name"; readonly why: string }
  | { readonly kind: "denied"; readonly why: string }
  | { readonly kind: "down"; readonly down: Down }

export type PairStep = "dialling" | Stage

export const pairFrom = async (link: string, name: string, reach: Reach, ours: WireOurs, step: (step: PairStep) => void, stop: AbortSignal): Promise<Paired> => {
  const read = linkRead(link)
  if (read.kind !== "link") return read
  const named = name.trim()
  const refused = deviceNameRefusal(named)
  if (refused !== null) return { kind: "name", why: refused }
  step("dialling")
  try {
    const key: KeyPair = await reach.crypto.mint("sign")
    const place = { relay: read.link.relay, route: read.link.route, seal: read.link.seal }
    const opening = await openLine(reach, place, key, { kind: "pair", code: read.link.code, name: named }, ours, step, stop)
    if (opening.kind === "denied") return { kind: "denied", why: opening.why }
    if (opening.kind === "down") return { kind: "down", down: opening.down }
    opening.line.close()
    return { kind: "paired", pairing: { ...place, key, device: opening.admitted.device, name: opening.admitted.name } }
  } catch {
    return { kind: "down", down: { kind: "refused", refusal: "failed" } }
  }
}

export const UNPAIR_MS = 5_000

export type Unpaired = "confirmed" | "unconfirmed"

const answeredGone = (said: Called<"phone.unpair">): boolean => {
  if (isRefused(said)) return said.kind === "unauthorized" && notPairedHere(said.why)
  return !isWaits(said) && said.kind === "done"
}

export const unpairFrom = (client: Pick<RelayClient, "call" | "state">, timers: Timers): Promise<Unpaired> =>
  new Promise((resolve) => {
    const state = client.state()
    if (state.kind === "unpaired" && notPairedHere(state.why)) return resolve("confirmed")
    const late = timers.setTimeout(() => resolve("unconfirmed"), UNPAIR_MS)
    const settled = (left: Unpaired): void => {
      timers.clearTimeout(late)
      resolve(left)
    }
    client.call("phone.unpair", {}).then(
      (said) => settled(answeredGone(said) ? "confirmed" : "unconfirmed"),
      () => settled("unconfirmed"),
    )
  })
