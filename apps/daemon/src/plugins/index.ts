import { pluginsLockOf, PLUGINS_LOCK, type Answer, type LockLine, type PluginAsking, type PluginLine, type PluginPressing, type PluginSource } from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { hexOf, type Files } from "../../../../packages/world/src/index"

export type Hashing = { readonly files: Pick<Files, "read" | "kind">; readonly digest: (bytes: Uint8Array) => Promise<Uint8Array> }

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words)

const bytesAt = async (files: Hashing["files"], path: string): Promise<Uint8Array | null> => ((await files.kind(path)).kind === "file" ? files.read(path) : null)

export const sha256Of = async (hashing: Hashing, placed: readonly { readonly file: string; readonly bytes: Uint8Array }[]): Promise<string> => {
  const each = await Promise.all([...placed].sort((one, other) => one.file.localeCompare(other.file)).map(async (one) => `${one.file}\n${hexOf(await hashing.digest(one.bytes))}\n`))
  return hexOf(await hashing.digest(encoded(each.join(""))))
}

export const placedSha256 = async (hashing: Hashing, folder: string, files: readonly string[]): Promise<string | null> => {
  const read = await Promise.all(files.map(async (file) => ({ file, bytes: await bytesAt(hashing.files, `${folder}/${file}`).catch(() => null) })))
  if (read.some((one) => one.bytes === null)) return null
  return sha256Of(hashing, read.flatMap((one) => (one.bytes === null ? [] : [{ file: one.file, bytes: one.bytes }])))
}

const SHORT_COMMIT = 10

export const sourceWords = (source: PluginSource): string => {
  if (source.kind === "folder") return `the folder ${source.path}`
  const folder = source.folder === "." ? "" : `, its folder ${source.folder}`
  return `${source.address}${folder}, at commit ${source.revision.slice(0, SHORT_COMMIT)}`
}

export const lockIn = async (files: Hashing["files"], folder: string): Promise<readonly LockLine[] | string> => {
  const path = `${folder}/${PLUGINS_LOCK}`
  if ((await files.kind(path)).kind !== "file") return []
  const read = pluginsLockOf(new TextDecoder().decode(await files.read(path)))
  return read.kind === "refused" ? read.why : read.value.plugins
}

export const linesIn = async (hashing: Hashing, folder: string): Promise<readonly PluginLine[]> => {
  const lines = await lockIn(hashing.files, folder).catch(() => [])
  if (typeof lines === "string") return []
  return Promise.all(
    lines.map(async (line): Promise<PluginLine> => ({ name: line.name, version: line.version, from: sourceWords(line.source), state: (await placedSha256(hashing, folder, line.files)) === line.sha256 ? "as-placed" : "changed" })),
  )
}

export type Fetched = { readonly kind: "fetched"; readonly folder: string; readonly revision: string; readonly done: () => Promise<void> } | { readonly kind: "refused"; readonly why: string }

export type Fetch = (address: string, revision: string | null, signal: AbortSignal) => Promise<Fetched>

export type HeldId = { readonly kind: "toolkit" | "role"; readonly id: string; readonly name: string; readonly yours: boolean }

export type YourPlace = { readonly kind: "named"; readonly folder: string } | { readonly kind: "refused"; readonly why: string }

export type PluginPorts = { readonly hashing: Hashing; readonly files: Files; readonly fetch: Fetch; readonly place: () => Promise<YourPlace>; readonly held: () => readonly HeldId[] }

export type Plugins = {
  look(asking: PluginAsking, signal: AbortSignal): Promise<Answer>
  press(pressing: PluginPressing, signal: AbortSignal): Promise<Answer>
}

export const pluginsOf = (_ports: PluginPorts): Plugins => ({ look: async () => refused("invalid", "not yet"), press: async () => refused("invalid", "not yet") })
