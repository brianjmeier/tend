import { decodeWith, isRecord, json, list, RoleId, SettingId, struct, TendyId, text, whole, type Json } from "../../../../packages/protocol/src/index"
import type { Files } from "../../../../packages/world/src/index"
import type { Asks } from "../asks/index"
import { HOME_PART, type SecretGiven } from "../settings/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"
import type { Tendies } from "./index"

export const crossesHome = (tendy: TendyId, key: string, value: Json | null): boolean => {
  if (key === HOME_PART) return true
  if (key.startsWith("asks/")) return isRecord(value) && isRecord(value.ask) && value.ask.from === tendy
  return key.split("/").includes(tendy) && !key.startsWith("roster/") && !key.startsWith("models/tendies/") && !key.startsWith("moved/")
}

export type SentPart = { readonly key: string; readonly value: Json }

export type SentFile = { readonly path: string; readonly bytes: string }

export type Sent = { readonly record: Json; readonly from: string; readonly generation: number; readonly parts: readonly SentPart[]; readonly files: readonly SentFile[]; readonly secrets: readonly SecretGiven[] }

export const sentCodec = struct<Sent>({
  record: json,
  from: text,
  generation: whole,
  parts: list(struct<SentPart>({ key: text, value: json })),
  files: list(struct<SentFile>({ path: text, bytes: text })),
  secrets: list(struct<SecretGiven>({ id: SettingId, label: text })),
})

export type CopiedGarden = { readonly id: TendyId; readonly name: string; readonly role: RoleId; readonly machine: string }

export type Copy = { readonly revision: string; readonly home: Sent; readonly gardens: readonly CopiedGarden[] }

const copyCodec = struct<Copy>({ revision: text, home: sentCodec, gardens: list(struct<CopiedGarden>({ id: TendyId, name: text, role: RoleId, machine: text })) })

export type HomeCopyOptions = {
  readonly machine: string
  readonly roster: Pick<Tendies, "homeMoving" | "homeHeld">
  readonly writer: Writer
  readonly asks: () => Pick<Asks, "keysOf"> | null
  readonly files: Pick<Files, "list" | "kind" | "read" | "writeDurable" | "flushFolder">
  readonly conversations: string
  readonly state: string
  readonly secrets: () => readonly SecretGiven[]
}

export type HomeCopy = {
  keysOf(tendy: TendyId): readonly PartKey[]
  payloadOf(generation: number): Promise<Sent | null>
  keep(input: Json): Promise<string>
  read(): Promise<Copy | null>
}

type Held = { readonly tendy: TendyId; readonly generation: number; readonly keys: readonly string[]; readonly record: Json }

export const homeCopy = (options: HomeCopyOptions): HomeCopy => {
  const { machine, roster, writer, files, conversations } = options

  const keysOf = (tendy: TendyId): readonly PartKey[] => {
    const doc = writer.doc()
    const own = doc.keys().filter((key) => key !== HOME_PART && crossesHome(tendy, key, doc.part(key)))
    const home = doc.part(HOME_PART) === null ? [] : [HOME_PART]
    return [...new Set([...own, ...home, ...(options.asks()?.keysOf(tendy) ?? [])])]
  }

  const filesUnder = async (folder: string, at: string): Promise<readonly SentFile[]> => {
    const kind = await files.kind(at)
    if (kind.kind === "file") return [{ path: at.slice(folder.length + 1), bytes: Buffer.from(await files.read(at)).toString("base64") }]
    if (kind.kind !== "folder") return []
    return (await Promise.all((await files.list(at)).map((path) => filesUnder(folder, path)))).flat()
  }

  const heldNow = (): Held | null => {
    const moving = roster.homeMoving()
    if (moving !== null) return moving
    const held = roster.homeHeld()
    return held === null ? null : { ...held, keys: keysOf(held.tendy) }
  }

  const payloadOf = async (generation: number): Promise<Sent | null> => {
    const held = heldNow()
    if (held === null || held.generation !== generation) return null
    const doc = writer.doc()
    const parts = held.keys.flatMap((key) => {
      const parsed = parsePartKey(key)
      const value = typeof parsed === "string" ? doc.part(parsed) : null
      return value === null ? [] : [{ key, value }]
    })
    const folder = `${conversations}/${held.tendy}`
    return { record: held.record, from: machine, generation, parts, files: await filesUnder(folder, folder), secrets: options.secrets() }
  }

  const kept = `${options.state}/home-copy.json`

  const read = async (): Promise<Copy | null> => {
    if ((await files.kind(kept)).kind !== "file") return null
    const decoded = decodeWith(copyCodec, JSON.parse(new TextDecoder().decode(await files.read(kept))) as Json)
    return decoded.kind === "decoded" ? decoded.value : null
  }

  const keep = async (input: Json): Promise<string> => {
    const decoded = decodeWith(copyCodec, input)
    if (decoded.kind === "refused") throw new Error(`the copy of Home does not read: ${decoded.why}`)
    const copy = decoded.value
    if ((await read())?.revision === copy.revision) return copy.revision
    await files.writeDurable(kept, new TextEncoder().encode(JSON.stringify(copy)))
    await files.flushFolder(options.state)
    return copy.revision
  }

  return { keysOf, payloadOf, keep, read }
}
