import { SettingId, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { decodeKeyPair } from "../../../../packages/protocol/src/keys"
import { PHONE_ON_SETTING, PHONE_RELAY_SETTING, pairingLinkOf, type Pairing, type PhoneDevice, type PhoneLine, type PhoneShown } from "../../../../packages/protocol/src/phone"
import { routeIdOf } from "../../../../packages/protocol/src/relay"
import { sealFingerprint } from "../../../../packages/protocol/src/seal"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { SettingDecl } from "../../../../packages/tend/src/declare"
import { FileError, stampOf, type KeyPair, type Serve, type World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import type { Read } from "../serve/index"
import { devices as openDevices, type Devices } from "./devices"
import { sealedDoor } from "./door"
import { relayLink, type LinkState, type RelayLink } from "./link"

export const PHONE_ON = SettingId.spelled(PHONE_ON_SETTING)
export const PHONE_RELAY = SettingId.spelled(PHONE_RELAY_SETTING)

export const RELAY_IN_THE_CLEAR = "plain http would carry the line in the clear, so it is taken only for a relay on this machine (127.0.0.1, ::1 or localhost): write the relay's https address instead, such as https://relay.example"

const ON_THIS_MACHINE = ["127.0.0.1", "[::1]", "localhost"]

export const RELAY_WORDS = "the relay's address is an http or https address with no path, such as https://relay.example"

export const relayRefusal = (value: Json): string | null => {
  if (value === "") return null
  if (typeof value !== "string") return RELAY_WORDS
  try {
    const url = new URL(value)
    if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.search !== "" || url.hash !== "") return RELAY_WORDS
    return url.protocol === "http:" && !ON_THIS_MACHINE.includes(url.hostname) ? RELAY_IN_THE_CLEAR : null
  } catch {
    return RELAY_WORDS
  }
}

export const PHONE_SETTINGS: readonly SettingDecl[] = [
  { id: PHONE_ON, label: "The phone", default: "off", control: { kind: "select", options: [{ value: "off", words: "Off" }, { value: "on", words: "On" }] }, refuses: (value) => (value === "on" || value === "off" ? null : "the phone is on or off") },
  { id: PHONE_RELAY, label: "The relay's address", default: "", control: { kind: "text", trims: true }, refuses: relayRefusal },
]

export type PhoneTurn = { readonly on: boolean; readonly relay: string }

export const phoneTurnOf = (on: Json, relay: Json): PhoneTurn => ({ on: on === "on", relay: typeof relay === "string" ? relay : "" })

const dialledRelay = (turned: PhoneTurn): string | null => (turned.on && turned.relay !== "" && relayRefusal(turned.relay) === null ? new URL(turned.relay).origin : null)

export type PhoneState = { readonly kind: "off" } | { readonly kind: "no-relay" } | { readonly kind: "unusable-relay"; readonly why: string } | { readonly kind: "failed"; readonly why: string } | LinkState

export type PhoneKeys = { readonly signing: KeyPair; readonly agreement: KeyPair }

export type Phone = {
  turn(turned: PhoneTurn): Promise<void>
  state(): PhoneState
  shown(): Promise<PhoneShown>
  pair(): Promise<Read<Pairing>>
  devices(): Promise<readonly PhoneDevice[]>
  revoke(device: string): Promise<Answer>
  rekey(): Promise<Answer>
  retry(): void
  stop(): void
}

export type PhoneOptions = {
  readonly world: Pick<World, "clock" | "crypto" | "files" | "lines" | "random">
  readonly folder: string
  readonly serve: Serve
  readonly app: string
  readonly changed: () => void
  readonly report: Report
}

const encoder = new TextEncoder()

const keysAt = (folder: string): string => `${folder}/keys.json`

const jsonOf = (said: string): unknown => {
  try {
    return JSON.parse(said)
  } catch {
    return null
  }
}

const readKeys = async (files: World["files"], folder: string): Promise<PhoneKeys | null> => {
  let bytes: Uint8Array
  try {
    bytes = await files.read(keysAt(folder))
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return null
    throw error
  }
  const value = jsonOf(new TextDecoder().decode(bytes))
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
  const signing = decodeKeyPair(record.signing)
  const agreement = decodeKeyPair(record.agreement)
  if (signing === null || agreement === null) throw new Error(`${keysAt(folder)} does not hold the phone's two keys`)
  return { signing, agreement }
}

const mintKeys = async (world: Pick<World, "crypto" | "files">, folder: string): Promise<PhoneKeys> => {
  const minted: PhoneKeys = { signing: await world.crypto.mint("sign"), agreement: await world.crypto.mint("agree") }
  await world.files.createDirAll(folder)
  await world.files.writePrivate(keysAt(folder), encoder.encode(JSON.stringify(minted)))
  return minted
}

export const phoneKeys = async (world: Pick<World, "crypto" | "files">, folder: string): Promise<PhoneKeys> => (await readKeys(world.files, folder)) ?? mintKeys(world, folder)

export const fingerprintOf = async (world: Pick<World, "crypto">, keys: PhoneKeys): Promise<string> => {
  const fingerprint = await sealFingerprint(world.crypto, keys.agreement.publicJwk)
  if (fingerprint === null) throw new Error("the phone's agreement key has no point")
  return fingerprint
}

const routeOf = async (world: Pick<World, "crypto">, keys: PhoneKeys): Promise<string> => {
  const route = await routeIdOf(world.crypto, keys.signing.publicJwk)
  if (route === null) throw new Error("the phone's signing key has no point")
  return route
}

const lineOf = (state: PhoneState): PhoneLine => {
  if (state.kind === "up") return { kind: "up" }
  if (state.kind === "stopped") return { kind: "off" }
  return state
}

const shownDevice = (device: PhoneDevice): PhoneDevice => ({ id: device.id, name: device.name, paired: device.paired, seen: device.seen })

const NOT_DIALLING = "the phone is not on with a relay's address: turn it on and give the relay's address first"

type Running = { readonly relay: string; readonly keys: PhoneKeys; readonly route: string; readonly fingerprint: string; readonly link: RelayLink }

export const phone = (options: PhoneOptions): Phone => {
  const { world } = options
  let turned: PhoneTurn = { on: false, relay: "" }
  let running: Running | null = null
  let failed: string | null = null
  let following: Promise<void> = Promise.resolve()
  let kept: Promise<Devices> | null = null
  const lines = new Map<string, Set<() => void>>()

  const deviceStore = (): Promise<Devices> => {
    kept ??= openDevices(world, options.folder).catch((error: unknown) => {
      kept = null
      throw error
    })
    return kept
  }

  const endLines = (id: string | null): void => {
    const ending = id === null ? [...lines.values()].flatMap((set) => [...set]) : [...(lines.get(id) ?? [])]
    ending.forEach((end) => end())
  }

  const opened = (id: string, end: () => void): (() => void) => {
    const set = lines.get(id) ?? new Set<() => void>()
    set.add(end)
    lines.set(id, set)
    return () => {
      set.delete(end)
      if (set.size === 0 && lines.get(id) === set) lines.delete(id)
    }
  }

  const halt = (): void => {
    running?.link.stop()
    running = null
  }

  const dial = async (relay: string, keys: PhoneKeys): Promise<void> => {
    const store = await deviceStore()
    const route = await routeOf(world, keys)
    const fingerprint = await fingerprintOf(world, keys)
    const doorDevices = { pair: store.pair, known: store.known, holds: store.holds, seen: store.seen, opened }
    const link = relayLink({
      relay,
      key: keys.signing,
      route,
      lines: world.lines,
      clock: world.clock,
      crypto: world.crypto,
      door: (carrier) => sealedDoor({ crypto: world.crypto, random: world.random, key: keys.agreement, fingerprint, clock: world.clock, serve: options.serve, app: options.app, devices: doorDevices, carrier, report: options.report }),
      changed: options.changed,
      report: options.report,
    })
    running = { relay, keys, route, fingerprint, link }
  }

  const started = async (relay: string): Promise<void> => {
    try {
      await dial(relay, await phoneKeys(world, options.folder))
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error)
      options.report("starting the phone", error)
    }
  }

  const follow = async (next: PhoneTurn): Promise<void> => {
    const relay = dialledRelay(next)
    const redial = relay !== (running?.relay ?? null)
    const shownSame = next.on === turned.on && next.relay === turned.relay
    turned = next
    if (!redial) {
      if (!shownSame) options.changed()
      return
    }
    halt()
    failed = null
    if (relay !== null) await started(relay)
    options.changed()
  }

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const ran = following.then(work)
    following = ran.then(
      () => undefined,
      () => undefined,
    )
    return ran
  }

  const state = (): PhoneState => {
    if (!turned.on) return { kind: "off" }
    const unusable = relayRefusal(turned.relay)
    if (unusable !== null) return { kind: "unusable-relay", why: unusable }
    if (dialledRelay(turned) === null) return { kind: "no-relay" }
    if (running === null && failed !== null) return { kind: "failed", why: failed }
    return running?.link.state() ?? { kind: "dialling", attempt: 1, why: null }
  }

  const pairingNow = async (store: Devices): Promise<Pairing | null> => {
    const live = store.live()
    if (live === null || running === null) return null
    return { code: live.code, ends: stampOf(live.ends), link: pairingLinkOf({ relay: running.relay, route: running.route, code: live.code, seal: running.fingerprint }) }
  }

  return {
    turn: (next) => inTurn(() => follow(next)),
    state,
    shown: async () => {
      const store = await deviceStore()
      return { on: turned.on, relay: turned.relay, line: lineOf(state()), devices: store.list().map(shownDevice), pairing: await pairingNow(store), ended: store.ended() }
    },
    pair: async () => {
      const store = await deviceStore()
      if (running === null) return { kind: "refused", error: "invalid", why: NOT_DIALLING }
      store.start()
      options.changed()
      const pairing = await pairingNow(store)
      return pairing === null ? { kind: "refused", error: "invalid", why: NOT_DIALLING } : { kind: "read", answer: pairing }
    },
    devices: async () => (await deviceStore()).list().map(shownDevice),
    revoke: async (device) => {
      const store = await deviceStore()
      if (!(await store.revoke(device))) return refused({ kind: "unknown", closest: [] }, `no phone ${device} is paired with this daemon`)
      endLines(device)
      options.changed()
      return done("revoked", device)
    },
    rekey: () =>
      inTurn(async () => {
        const store = await deviceStore()
        const keys = await mintKeys(world, options.folder)
        await store.forgetAll()
        endLines(null)
        const relay = dialledRelay(turned)
        halt()
        failed = null
        if (relay !== null) await dial(relay, keys)
        options.changed()
        return done("rekeyed", await fingerprintOf(world, keys))
      }),
    retry: () => running?.link.retry(),
    stop: () => {
      turned = { on: false, relay: "" }
      halt()
    },
  }
}
