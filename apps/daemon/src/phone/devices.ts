import { pushChoice, type PushChoice } from "../../../../packages/protocol/src/notifications"
import { at, decodeWith, filledSince, list, struct, text, type At } from "../../../../packages/protocol/src/decode"
import { deviceKey, deviceNameRefusal, PAIRING_CODE_LETTERS, PAIRING_MINUTES, type CodeEnded, type DeviceKey, type PhoneDevice } from "../../../../packages/protocol/src/phone"
import { fromBase64Url } from "../../../../packages/protocol/src/keys"
import { sealFingerprint } from "../../../../packages/protocol/src/seal"
import { FileError, nowAt, type World } from "../../../../packages/world/src/index"

export const PAIRING_MS = PAIRING_MINUTES * 60_000
export const PAIRING_TRIES = 5
export const SEEN_EVERY_MS = 60_000

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export type Device = PhoneDevice & { readonly key: DeviceKey; readonly push: PushChoice }

const device = struct<Device>({ id: text, name: text, paired: at, seen: at, key: deviceKey, push: pushChoice })

export type Code = { readonly code: string; readonly ends: number }

export type Paired = { readonly kind: "paired"; readonly device: Device } | { readonly kind: "refused"; readonly why: string }

export type Devices = {
  list(): readonly Device[]
  start(): Code
  live(): Code | null
  ended(): CodeEnded | null
  pair(code: string, key: DeviceKey, name: string): Promise<Paired>
  known(key: DeviceKey): Promise<Device | null>
  holds(id: string): boolean
  seen(id: string): Promise<void>
  subscribe(id: string, push: PushChoice): Promise<boolean>
  revoke(id: string): Promise<boolean>
  forgetAll(): Promise<void>
}

type Live = { readonly code: string; readonly ends: number; tries: number; spent: boolean; usedBy: string | null }

const NO_CODE = "there is no pairing code now"

const SPENT = "this pairing code no longer works"

const WRONG = "that is not the current pairing code"

const devicesAt = (folder: string): string => `${folder}/devices.json`

const readDevices = async (files: World["files"], folder: string): Promise<readonly Device[]> => {
  let bytes: Uint8Array
  try {
    bytes = await files.read(devicesAt(folder))
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return []
    throw error
  }
  const read = decodeWith(list(filledSince({ push: { kind: "off" } }, device)), JSON.parse(new TextDecoder().decode(bytes)))
  if (read.kind === "refused") throw new Error(`${devicesAt(folder)} does not hold the paired phones: ${read.why}`)
  return read.value
}

const deviceIdOf = async (world: Pick<World, "crypto">, key: DeviceKey): Promise<string | null> => {
  const publicKey = fromBase64Url(key)
  return publicKey === null ? null : sealFingerprint(world.crypto, publicKey)
}

export const devices = async (world: Pick<World, "clock" | "crypto" | "files" | "random">, folder: string): Promise<Devices> => {
  let kept = [...(await readDevices(world.files, folder))]
  let live: Live | null = null

  let writing: Promise<void> = Promise.resolve()

  const write = (): Promise<void> => {
    const turn = writing.then(async () => {
      await world.files.createDirAll(folder)
      await world.files.writePrivate(devicesAt(folder), new TextEncoder().encode(JSON.stringify(kept)))
    })
    writing = turn.then(
      () => undefined,
      () => undefined,
    )
    return turn
  }

  const drawn = (): string => {
    const bytes = new Uint8Array(PAIRING_CODE_LETTERS)
    world.random.fill(bytes)
    return [...bytes].map((byte) => LETTERS[byte % LETTERS.length]).join("")
  }

  const current = (): Live | null => (live !== null && !live.spent && world.clock.now() < live.ends ? live : null)

  const stamp = (): At => nowAt(world.clock)

  const namedApart = (id: string, name: string): string => {
    const mine = kept.find((one) => one.id === id)
    if (mine !== undefined) return mine.name
    const taken = new Set(kept.map((one) => one.name))
    let number = 1
    let named = name
    while (taken.has(named)) {
      number += 1
      named = `${name} ${number}`
    }
    return named
  }

  const tried = (code: string): string | null => {
    if (live === null || world.clock.now() >= live.ends) return NO_CODE
    if (live.spent || live.tries >= PAIRING_TRIES) return SPENT
    live.tries += 1
    if (code === live.code) {
      live.spent = true
      return null
    }
    if (live.tries >= PAIRING_TRIES) live.spent = true
    return WRONG
  }

  return {
    list: () => kept,
    start: () => {
      live = { code: drawn(), ends: world.clock.now() + PAIRING_MS, tries: 0, spent: false, usedBy: null }
      return { code: live.code, ends: live.ends }
    },
    live: () => {
      const now = current()
      return now === null ? null : { code: now.code, ends: now.ends }
    },
    ended: () => {
      if (live === null) return null
      if (live.usedBy !== null) return { kind: "used", device: live.usedBy }
      if (live.spent) return { kind: "spent", tries: live.tries }
      return world.clock.now() >= live.ends ? { kind: "expired" } : null
    },
    pair: async (code, key, name) => {
      const unnamed = deviceNameRefusal(name)
      if (unnamed !== null) return { kind: "refused", why: unnamed }
      const id = await deviceIdOf(world, key)
      if (id === null) return { kind: "refused", why: "the phone's key is not one" }
      const why = tried(code)
      if (why !== null) return { kind: "refused", why }
      const at = stamp()
      const paired: Device = { id, name: namedApart(id, name), paired: at, seen: at, key, push: { kind: "off" } }
      if (live !== null) live.usedBy = paired.name
      kept = [...kept.filter((one) => one.id !== id), paired]
      await write()
      return { kind: "paired", device: paired }
    },
    known: async (key) => {
      const id = await deviceIdOf(world, key)
      return kept.find((one) => one.id === id) ?? null
    },
    holds: (id) => kept.some((one) => one.id === id),
    seen: async (id) => {
      const one = kept.find((each) => each.id === id)
      if (one === undefined || world.clock.now() - Date.parse(one.seen) < SEEN_EVERY_MS) return
      kept = kept.map((each) => (each.id === id ? { ...each, seen: stamp() } : each))
      await write()
    },
    subscribe: async (id, push) => {
      const existing = kept.find((one) => one.id === id)
      if (!existing) return false
      const current = existing.push
      if (push.kind === "off" && current.kind === "off") return true
      if (push.kind !== "off" && current.kind === push.kind && current.key === push.key && current.token === push.token) return true
      kept = kept.map((one) => {
        if (one.id === id) return { ...one, push }
        if (push.kind !== "off" && one.push.kind === push.kind && one.push.token === push.token) return { ...one, push: { kind: "off" } }
        return one
      })
      await write()
      return true
    },
    revoke: async (id) => {
      if (!kept.some((one) => one.id === id)) return false
      kept = kept.filter((one) => one.id !== id)
      await write()
      return true
    },
    forgetAll: async () => {
      kept = []
      live = null
      await write()
    },
  }
}
