import { decodeWith, struct, text, words } from "../../protocol/src/decode"
import { deviceNameRefusal, readPairingLink } from "../../protocol/src/phone"
import type { WireOurs } from "../../protocol/src/wire"
import type { KeyPair } from "../../world/src/index"
import { parsedJson } from "./index"
import type { Sealed } from "./relay"
import { openLine, type Down, type Reach, type Stage } from "./sealed"

export type Pairing = Sealed & { readonly device: string; readonly name: string }

export type Keep = {
  read(): string | null
  write(text: string): void
  clear(): void
}

export type MemoryKeep = Keep & { text(): string | null }

export const memoryKeep = (): MemoryKeep => {
  let held: string | null = null
  return {
    read: () => held,
    write: (said) => {
      held = said
    },
    clear: () => {
      held = null
    },
    text: () => held,
  }
}

type PublicJwk = { readonly kty: "EC"; readonly crv: "P-256"; readonly x: string; readonly y: string }
type PrivateJwk = PublicJwk & { readonly d: string }

const ec = { kty: words<"EC">(["EC"]), crv: words<"P-256">(["P-256"]), x: text, y: text }

const keyPair = struct<{ readonly privateJwk: PrivateJwk; readonly publicJwk: PublicJwk }>({ privateJwk: struct<PrivateJwk>({ ...ec, d: text }), publicJwk: struct<PublicJwk>(ec) })

const pairing = struct<Pairing>({ relay: text, route: text, seal: text, key: keyPair as never, device: text, name: text })

export const keptPairing = (keep: Keep): Pairing | null => {
  const said = keep.read()
  if (said === null) return null
  const parsed = parsedJson(said)
  if (parsed.kind === "broken") return null
  const read = decodeWith(pairing, parsed.value)
  return read.kind === "decoded" ? read.value : null
}

export const keepPairing = (keep: Keep, kept: Pairing): void => keep.write(JSON.stringify(kept))

export const forgetPairing = (keep: Keep): void => keep.clear()

export type Paired =
  | { readonly kind: "paired"; readonly pairing: Pairing }
  | { readonly kind: "not-a-link" }
  | { readonly kind: "name"; readonly why: string }
  | { readonly kind: "denied"; readonly why: string }
  | { readonly kind: "down"; readonly down: Down }

export type PairStep = "dialling" | Stage

export const pairFrom = async (link: string, name: string, reach: Reach, ours: WireOurs, keep: Keep, step: (step: PairStep) => void): Promise<Paired> => {
  const read = readPairingLink(link.trim())
  if (read === null) return { kind: "not-a-link" }
  const named = name.trim()
  const refused = deviceNameRefusal(named)
  if (refused !== null) return { kind: "name", why: refused }
  step("dialling")
  const key: KeyPair = await reach.crypto.mint("sign")
  const place = { relay: read.relay, route: read.route, seal: read.seal }
  const opening = await openLine(reach, place, key, { kind: "pair", code: read.code, name: named }, ours, step)
  if (opening.kind === "denied") return { kind: "denied", why: opening.why }
  if (opening.kind === "down") return { kind: "down", down: opening.down }
  opening.line.close()
  const paired: Pairing = { ...place, key, device: opening.admitted.device, name: opening.admitted.name }
  keepPairing(keep, paired)
  return { kind: "paired", pairing: paired }
}
