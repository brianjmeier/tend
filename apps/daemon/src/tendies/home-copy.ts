import { decodeWith, isRecord, json, list, RoleId, SettingId, struct, TendyId, text, whole, type Json, type MachineEntry, type Unreached } from "../../../../packages/protocol/src/index"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import type { Files } from "../../../../packages/world/src/index"
import type { Asks } from "../asks/index"
import { HOME_PART, type SecretGiven } from "../settings/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"
import { above, actsHome, sameStamp, type Stamp } from "./home-rule"
import type { Tendies } from "./index"

export const crossesHome = (tendy: TendyId, key: string, value: Json | null): boolean => {
  if (key === HOME_PART) return true
  if (key.startsWith("asks/")) return isRecord(value) && isRecord(value.ask) && value.ask.from === tendy
  return key.split("/").includes(tendy) && !key.startsWith("roster/") && !key.startsWith("models/tendies/") && !key.startsWith("moved/")
}

export type SentPart = { readonly key: string; readonly value: Json }

export type SentFile = { readonly path: string; readonly bytes: string }

export type Sent = { readonly record: Json; readonly from: string; readonly at: Stamp; readonly parts: readonly SentPart[]; readonly files: readonly SentFile[]; readonly secrets: readonly SecretGiven[] }

export const stampCodec = struct<Stamp>({ epoch: whole, by: text, generation: whole })

export const sentCodec = struct<Sent>({
  record: json,
  from: text,
  at: stampCodec,
  parts: list(struct<SentPart>({ key: text, value: json })),
  files: list(struct<SentFile>({ path: text, bytes: text })),
  secrets: list(struct<SecretGiven>({ id: SettingId, label: text })),
})

export type CopiedGarden = { readonly id: TendyId; readonly name: string; readonly role: RoleId; readonly machine: string }

export type Copy = { readonly revision: string; readonly home: Sent; readonly gardens: readonly CopiedGarden[] }

const copyCodec = struct<Copy>({ revision: text, home: sentCodec, gardens: list(struct<CopiedGarden>({ id: TendyId, name: text, role: RoleId, machine: text })) })

export const asideFolderOf = (at: Stamp): string => `home-aside/${at.epoch}-${Bun.hash(at.by).toString(36)}`

const walkedIn = async <T,>(files: Pick<Files, "kind" | "list">, folder: string, at: string, each: (path: string, at: string) => Promise<T>): Promise<readonly T[]> => {
  const kind = await files.kind(at)
  if (kind.kind === "file") return [await each(at.slice(folder.length + 1), at)]
  if (kind.kind !== "folder") return []
  return (await Promise.all((await files.list(at)).map((path) => walkedIn(files, folder, path, each)))).flat()
}

export type HomeCopyOptions = {
  readonly machine: string
  readonly roster: Pick<Tendies, "homeMoving" | "homeHeld" | "homes" | "root">
  readonly entries: () => readonly RosterEntry[]
  readonly writer: Writer
  readonly asks: () => Pick<Asks, "keysOf"> | null
  readonly files: Pick<Files, "list" | "kind" | "read" | "stamp" | "writeDurable" | "flushFolder" | "createDirAll">
  readonly conversations: string
  readonly state: string
  readonly secrets: () => readonly SecretGiven[]
}

export type HomeCopy = {
  keysOf(tendy: TendyId): readonly PartKey[]
  payloadOf(at: Stamp): Promise<Sent | null>
  keep(input: Json): Promise<string>
  read(): Promise<Copy | null>
  unreached(others: readonly MachineEntry[]): Unreached | null
  setAside(tendy: TendyId, by: Stamp): Promise<void>
  send(peers: readonly string[], ask: (peer: string, input: Json) => Promise<Json | null>): Promise<void>
}

type Held = { readonly tendy: TendyId; readonly at: Stamp; readonly keys: readonly string[]; readonly record: Json }

export const homeCopy = (options: HomeCopyOptions): HomeCopy => {
  const { machine, roster, writer, files, conversations } = options

  const keysOf = (tendy: TendyId): readonly PartKey[] => {
    const doc = writer.doc()
    const own = doc.keys().filter((key) => key !== HOME_PART && crossesHome(tendy, key, doc.part(key)))
    const home = doc.part(HOME_PART) === null ? [] : [HOME_PART]
    return [...new Set([...own, ...home, ...(options.asks()?.keysOf(tendy) ?? [])])]
  }

  const conversationOf = (tendy: TendyId): string => `${conversations}/${tendy}`

  const partsOf = (keys: readonly string[]): readonly SentPart[] => {
    const doc = writer.doc()
    return keys.flatMap((key) => {
      const parsed = parsePartKey(key)
      const value = typeof parsed === "string" ? doc.part(parsed) : null
      return value === null ? [] : [{ key, value }]
    })
  }

  const heldNow = (): Held | null => {
    const moving = roster.homeMoving()
    if (moving !== null) return moving
    const held = roster.homeHeld()
    return held === null ? null : { ...held, keys: keysOf(held.tendy) }
  }

  const payloadOf = async (at: Stamp): Promise<Sent | null> => {
    const held = heldNow()
    if (held === null || !sameStamp(held.at, at)) return null
    const folder = conversationOf(held.tendy)
    const sent = await walkedIn(files, folder, folder, async (path, at): Promise<SentFile> => ({ path, bytes: Buffer.from(await files.read(at)).toString("base64") }))
    return { record: held.record, from: machine, at, parts: partsOf(held.keys), files: sent, secrets: options.secrets() }
  }

  const kept = `${options.state}/home-copy.json`

  let holds = false

  const read = async (): Promise<Copy | null> => {
    if ((await files.kind(kept)).kind !== "file") return null
    const decoded = decodeWith(copyCodec, JSON.parse(new TextDecoder().decode(await files.read(kept))) as Json)
    holds = decoded.kind === "decoded"
    return decoded.kind === "decoded" ? decoded.value : null
  }

  const keep = async (input: Json): Promise<string> => {
    const decoded = decodeWith(copyCodec, input)
    if (decoded.kind === "refused") throw new Error(`the copy of Home does not read: ${decoded.why}`)
    const copy = decoded.value
    const was = await read()
    if (was !== null && (was.revision === copy.revision || above(was.home.at, copy.home.at))) return was.revision
    await files.writeDurable(kept, new TextEncoder().encode(JSON.stringify(copy)))
    await files.flushFolder(options.state)
    holds = true
    return copy.revision
  }

  const acked = new Map<string, string>()

  const send = async (peers: readonly string[], ask: (peer: string, input: Json) => Promise<Json | null>): Promise<void> => {
    const held = roster.homeHeld()
    const here = held === null ? undefined : roster.homes()[held.tendy]
    if (held === null || here === undefined || !actsHome(here)) return
    const gardens = options.entries().flatMap((one): readonly CopiedGarden[] => (one.parent === held.tendy ? [{ id: one.id, name: one.name, role: one.role, machine: one.machine }] : []))
    const folder = conversationOf(held.tendy)
    const stamps = await walkedIn(files, folder, folder, async (path, at) => [path, await files.stamp(at)])
    const revision = Bun.hash(JSON.stringify([held.record, partsOf(keysOf(held.tendy)), gardens, stamps])).toString(36)
    const due = peers.filter((peer) => acked.get(peer) !== revision)
    const home = due.length === 0 ? null : await payloadOf(held.at)
    if (home === null) return
    const copy: Copy = { revision, home, gardens }
    for (const peer of due) if ((await ask(peer, copy as unknown as Json)) === revision) acked.set(peer, revision)
  }

  const setAside = async (tendy: TendyId, by: Stamp): Promise<void> => {
    const aside = `${options.state}/${asideFolderOf(by)}`
    const folder = conversationOf(tendy)
    const parts = `${aside}/parts.json`
    const now = partsOf(keysOf(tendy))
    const was = (await files.kind(parts)).kind === "file" ? (JSON.parse(new TextDecoder().decode(await files.read(parts))) as readonly SentPart[]) : []
    await files.createDirAll(aside)
    await files.writeDurable(parts, new TextEncoder().encode(JSON.stringify([...was.filter((one) => !now.some((part) => part.key === one.key)), ...now])))
    await walkedIn(files, folder, folder, async (path, at) => {
      const to = `${aside}/conversation/${path}`
      await files.createDirAll(to.slice(0, to.lastIndexOf("/")))
      await files.writeDurable(to, await files.read(at))
    })
  }

  const unreached = (others: readonly MachineEntry[]): Unreached | null => {
    const listed = options.entries()
    const home = roster.root()
    const on = listed.find((one) => one.id === home)?.machine ?? machine
    const entry = others.find((one) => one.machine === on)
    if (entry?.kind !== "notConnected" || entry.reach.kind === "trying") return null
    const gardens = listed.filter((one) => one.parent === home).map((one) => ({ id: one.id, name: one.name, role: one.role, stands: one.machine === machine ? ("here" as const) : ("faint" as const) }))
    return { on, gardens, movable: holds }
  }

  return { keysOf, payloadOf, keep, read, unreached, send, setAside }
}
