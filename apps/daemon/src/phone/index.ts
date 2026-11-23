import { SettingId, type Json } from "../../../../packages/protocol/src/index"
import { decodeKeyPair } from "../../../../packages/protocol/src/keys"
import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { sealFingerprint } from "../../../../packages/protocol/src/seal"
import type { SettingDecl } from "../../../../packages/tend/src/declare"
import { FileError, type KeyPair, type Serve, type World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import { sealedDoor } from "./door"
import { relayLink, type LinkState, type RelayLink } from "./link"

export const PHONE_ON = SettingId.spelled("phone.on")
export const PHONE_RELAY = SettingId.spelled("phone.relay")

const RELAY_WORDS = "the relay's address is an http or https address with no path, such as https://relay.example"

export const relayRefusal = (value: Json): string | null => {
  if (value === "") return null
  if (typeof value !== "string") return RELAY_WORDS
  try {
    const url = new URL(value)
    return ["http:", "https:"].includes(url.protocol) && url.pathname === "/" && url.search === "" && url.hash === "" ? null : RELAY_WORDS
  } catch {
    return RELAY_WORDS
  }
}

export const PHONE_SETTINGS: readonly SettingDecl[] = [
  { id: PHONE_ON, label: "The phone", default: "off", control: { kind: "select", options: ["off", "on"] }, refuses: (value) => (value === "on" || value === "off" ? null : "the phone is on or off") },
  { id: PHONE_RELAY, label: "The relay's address", default: "", control: { kind: "text" }, refuses: relayRefusal },
]

export type PhoneTurn = { readonly kind: "off" } | { readonly kind: "on"; readonly relay: string | null }

export const phoneTurnOf = (on: Json, relay: Json): PhoneTurn => {
  if (on !== "on") return { kind: "off" }
  return { kind: "on", relay: typeof relay === "string" && relay !== "" && relayRefusal(relay) === null ? new URL(relay).origin : null }
}

export type PhoneState = { readonly kind: "off" } | { readonly kind: "no-relay" } | LinkState

export type PhoneKeys = { readonly signing: KeyPair; readonly agreement: KeyPair }

export type Phone = {
  turn(turned: PhoneTurn): Promise<void>
  state(): PhoneState
  retry(): void
  stop(): void
}

export type PhoneOptions = {
  readonly world: Pick<World, "clock" | "crypto" | "files" | "lines">
  readonly folder: string
  readonly serve: Serve
  readonly changed: () => void
  readonly report: Report
}

const encoder = new TextEncoder()

const keysAt = (folder: string): string => `${folder}/keys.json`

const readKeys = async (files: World["files"], folder: string): Promise<PhoneKeys | null> => {
  let bytes: Uint8Array
  try {
    bytes = await files.read(keysAt(folder))
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return null
    throw error
  }
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
  const signing = decodeKeyPair(record.signing)
  const agreement = decodeKeyPair(record.agreement)
  if (signing === null || agreement === null) throw new Error(`${keysAt(folder)} does not hold the phone's two keys`)
  return { signing, agreement }
}

export const phoneKeys = async (world: Pick<World, "crypto" | "files">, folder: string): Promise<PhoneKeys> => {
  const kept = await readKeys(world.files, folder)
  if (kept !== null) return kept
  const minted: PhoneKeys = { signing: await world.crypto.mint("sign"), agreement: await world.crypto.mint("agree") }
  await world.files.createDirAll(folder)
  await world.files.writePrivate(keysAt(folder), encoder.encode(JSON.stringify(minted)))
  return minted
}

export const fingerprintOf = async (world: Pick<World, "crypto">, keys: PhoneKeys): Promise<string> => {
  const fingerprint = await sealFingerprint(world.crypto, keys.agreement.publicJwk)
  if (fingerprint === null) throw new Error("the phone's agreement key has no point")
  return fingerprint
}

export const phone = (options: PhoneOptions): Phone => {
  const { world } = options
  let turned: PhoneTurn = { kind: "off" }
  let link: RelayLink | null = null
  let following: Promise<void> = Promise.resolve()

  const sameTurn = (one: PhoneTurn, other: PhoneTurn): boolean => one.kind === other.kind && (one.kind === "off" || (other.kind === "on" && one.relay === other.relay))

  const follow = async (next: PhoneTurn): Promise<void> => {
    if (sameTurn(turned, next)) return
    turned = next
    link?.stop()
    link = null
    if (next.kind === "off" || next.relay === null) {
      options.changed()
      return
    }
    const keys = await phoneKeys(world, options.folder)
    const route = await routeIdOf(world.crypto, keys.signing.publicJwk)
    if (route === null) throw new Error("the phone's signing key has no point")
    if (!sameTurn(turned, next)) return
    link = relayLink({
      relay: next.relay,
      key: keys.signing,
      route,
      lines: world.lines,
      clock: world.clock,
      crypto: world.crypto,
      door: (carrier) => sealedDoor({ crypto: world.crypto, key: keys.agreement, clock: world.clock, serve: options.serve, carrier, report: options.report }),
      changed: options.changed,
      report: options.report,
    })
    options.changed()
  }

  return {
    turn: (next) => {
      following = following.then(() => follow(next))
      const done = following
      following = following.catch(() => undefined)
      return done
    },
    state: () => {
      if (turned.kind === "off") return { kind: "off" }
      if (turned.relay === null) return { kind: "no-relay" }
      return link?.state() ?? { kind: "dialling", attempt: 1, why: null }
    },
    retry: () => link?.retry(),
    stop: () => {
      turned = { kind: "off" }
      link?.stop()
      link = null
    },
  }
}
