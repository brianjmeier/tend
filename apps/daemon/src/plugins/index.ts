import { placeable, pluginManifestOf, pluginsLockOf, PLUGIN_MANIFEST, PLUGINS_LOCK, writtenForWords, type Answer, type Json, type LockLine, type PluginAsking, type PluginLine, type PluginManifest, type PluginPressing, type PluginSheet, type PluginSource, type Wanted } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { SDK_INTERFACE } from "../../../../packages/tend/src/version"
import { hexOf, nameOf, thrownWords, type Files } from "../../../../packages/world/src/index"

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

type Opening = { readonly kind: "git"; readonly address: string; readonly folder: string; readonly revision: string | null } | { readonly kind: "folder"; readonly path: string }

export type Fetched = { readonly kind: "fetched"; readonly folder: string; readonly revision: string; readonly done: () => Promise<void> } | { readonly kind: "refused"; readonly why: string }

export type Fetch = (address: string, revision: string | null, signal: AbortSignal) => Promise<Fetched>

export type HeldId = { readonly kind: "toolkit" | "role"; readonly id: string; readonly name: string; readonly yours: boolean }

export type YourPlace = { readonly kind: "named"; readonly folder: string } | { readonly kind: "refused"; readonly why: string }

export type PluginPorts = { readonly hashing: Hashing; readonly files: Files; readonly fetch: Fetch; readonly place: () => Promise<YourPlace>; readonly held: () => readonly HeldId[]; readonly carriers: (toolkits: readonly string[]) => readonly string[] }

export type Plugins = {
  look(asking: PluginAsking, signal: AbortSignal): Promise<Answer>
  press(pressing: PluginPressing, signal: AbortSignal): Promise<Answer>
}

export const NO_FOLDER_FOR_PLUGINS = 'no folder of yours is named on this machine, so a plugin has nowhere to go: choose one in Settings, under This machine, "Your folder of toolkits/ and roles/", first'

export const PLUGINS_WHERE_YOU_SIT = "this machine runs a copy of your folder that the machine you sit at hands it, and the next hand-off replaces what is written here: install, update and remove plugins on the machine you sit at"

class Refusing extends Error {}

const refuse = (why: string): never => {
  throw new Refusing(why)
}

type Placed = { readonly file: string; readonly bytes: Uint8Array }

type Read = { readonly manifest: PluginManifest; readonly placed: readonly Placed[]; readonly sha256: string; readonly source: PluginSource }

const PARTS = ["toolkits", "roles"]

const walk = async (files: Files, root: string, file: string, found: string[]): Promise<void> => {
  const name = nameOf(file)
  if (name === "node_modules") refuse(`${file} is a node_modules folder: what a plugin needs from npm does not reach your other machine, so Tend places nothing of it`)
  if (name.startsWith(".")) return
  const kind = (await files.kind(`${root}/${file}`)).kind
  if (kind === "symlink") refuse(`${file} is a link: a plugin's files are real files inside it, so Tend places nothing of it`)
  if (kind === "other") refuse(`${file} is neither a file nor a folder, so Tend places nothing of the plugin`)
  if (kind === "file" && !placeable(file)) refuse(`${file} is not a path inside toolkits/ or roles/, so Tend places nothing of the plugin`)
  if (kind === "file") found.push(file)
  if (kind === "folder") for (const child of await files.list(`${root}/${file}`)) await walk(files, root, `${file}/${nameOf(child)}`, found)
}

const filesUnder = async (files: Files, root: string): Promise<readonly string[]> => {
  const found: string[] = []
  for (const part of PARTS) if ((await files.kind(`${root}/${part}`)).kind !== "missing") await walk(files, root, part, found)
  return found.sort()
}

const sourceRead = async (ports: PluginPorts, root: string, source: PluginSource): Promise<Read> => {
  const from = sourceWords(source)
  const manifestAt = `${root}/${PLUGIN_MANIFEST}`
  if ((await ports.files.kind(manifestAt)).kind !== "file") refuse(`${from} holds no ${PLUGIN_MANIFEST}: a plugin is a folder with ${PLUGIN_MANIFEST} beside its toolkits/ and roles/`)
  const decoded = pluginManifestOf(new TextDecoder().decode(await ports.files.read(manifestAt)))
  if (decoded.kind === "refused") return refuse(`${from}: ${decoded.why}`)
  const manifest = decoded.value
  const newer = writtenForWords(manifest.writtenFor, SDK_INTERFACE)
  if (newer !== null) refuse(`${manifest.name} ${newer}`)
  const listed = await filesUnder(ports.files, root)
  if (listed.length === 0) refuse(`${manifest.name} places no file under toolkits/ or roles/`)
  const placed = await Promise.all(listed.map(async (file) => ({ file, bytes: await ports.files.read(`${root}/${file}`) })))
  return { manifest, placed, sha256: await sha256Of(ports.hashing, placed), source }
}

const opened = async <T>(ports: PluginPorts, opening: Opening, signal: AbortSignal, use: (read: Read) => Promise<T>): Promise<T> => {
  if (opening.kind === "folder") return use(await sourceRead(ports, opening.path, { kind: "folder", path: opening.path }))
  const fetched = await ports.fetch(opening.address, opening.revision, signal)
  if (fetched.kind === "refused") return refuse(fetched.why)
  if (opening.revision !== null && fetched.revision !== opening.revision) {
    await fetched.done()
    return refuse(`${opening.address} answered commit ${fetched.revision} where ${opening.revision} was asked for, so Tend places nothing of it`)
  }
  try {
    const root = opening.folder === "." ? fetched.folder : `${fetched.folder}/${opening.folder}`
    return await use(await sourceRead(ports, root, { kind: "git", address: opening.address, revision: fetched.revision, folder: opening.folder }))
  } finally {
    await fetched.done()
  }
}

const yoursOf = async (ports: PluginPorts): Promise<string> => {
  const place = await ports.place()
  return place.kind === "named" ? place.folder : refuse(place.why)
}

const lockOf = async (ports: PluginPorts, folder: string): Promise<readonly LockLine[]> => {
  const lines = await lockIn(ports.files, folder)
  return typeof lines === "string" ? refuse(`${lines}: put it right before installing, updating or removing a plugin`) : lines
}

const heldBy = (held: HeldId): string => `${held.name}, a ${held.kind} ${held.yours ? "in your folder" : "of Tend's own"}`

const idsClash = (ports: PluginPorts, manifest: PluginManifest, own: readonly string[]): void => {
  const brought = [...manifest.toolkits.map((id) => ({ kind: "toolkit", id })), ...manifest.roles.map((id) => ({ kind: "role", id }))]
  const clash = brought.flatMap((one) => ports.held().flatMap((held) => (held.kind === one.kind && held.id === one.id && !own.includes(held.id) ? [{ one, held }] : [])))[0]
  if (clash !== undefined) refuse(`${manifest.name} brings the ${clash.one.kind} ${clash.one.id}, and ${heldBy(clash.held)}, has that id: Tend places nothing of it, so give one of them an id of its own`)
}

const landing = async (files: Files, folder: string, file: string, own: readonly string[]): Promise<void> => {
  const segments = file.split("/")
  for (const at of segments.slice(1).keys()) {
    const prefix = segments.slice(0, at + 1).join("/")
    if ((await files.kind(`${folder}/${prefix}`)).kind === "symlink") refuse(`${prefix} in your folder is a link, so ${file} would land outside your folder: Tend writes nothing`)
  }
  if (!own.includes(file) && (await files.kind(`${folder}/${file}`)).kind !== "missing") refuse(`${file} is in your folder already, and the plugin places a file there: Tend writes over nothing of yours, so move yours first`)
}

const checked = async (ports: PluginPorts, folder: string, read: Read, own: LockLine | null): Promise<void> => {
  idsClash(ports, read.manifest, own === null ? [] : [...own.toolkits, ...own.roles])
  for (const one of read.placed) await landing(ports.files, folder, one.file, own === null ? [] : own.files)
}

const lineOf = (read: Read): LockLine => ({ name: read.manifest.name, version: read.manifest.version, writtenFor: read.manifest.writtenFor, source: read.source, toolkits: read.manifest.toolkits, roles: read.manifest.roles, files: read.placed.map((one) => one.file), sha256: read.sha256 })

const lockWritten = (files: Files, folder: string, lines: readonly LockLine[]): Promise<void> => files.writeAtomic(`${folder}/${PLUGINS_LOCK}`, encoded(`${JSON.stringify({ plugins: lines }, null, 2)}\n`))

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/"))

const placedIn = async (files: Files, folder: string, placed: readonly Placed[]): Promise<void> => {
  for (const one of placed) {
    await files.createDirAll(parentOf(`${folder}/${one.file}`))
    await files.writeAtomic(`${folder}/${one.file}`, one.bytes)
  }
}

const sheetOf = (read: Read): PluginSheet => ({
  kind: "install",
  name: read.manifest.name,
  version: read.manifest.version,
  from: sourceWords(read.source),
  files: read.placed.map((one) => one.file),
  toolkits: read.manifest.toolkits,
  roles: read.manifest.roles,
  press: { kind: "install", source: read.source, sha256: read.sha256 },
})

const installedAlready = (lines: readonly LockLine[], name: string): void => {
  if (lines.some((line) => line.name === name)) refuse(`${name} is in your folder already: update it, or remove it before installing it again`)
}

const wantedOpening = (wanted: Wanted): Opening => (wanted.kind === "folder" ? wanted : { ...wanted, revision: null })

const sourceOpening = (source: PluginSource): Opening => (source.kind === "folder" ? source : { kind: "git", address: source.address, folder: source.folder, revision: source.revision })

const answered = async (work: () => Promise<Answer>): Promise<Answer> => {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Refusing) return refused("invalid", error.message)
    return refused("invalid", thrownWords(error))
  }
}

const installLook = (ports: PluginPorts, wanted: Wanted, signal: AbortSignal): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const lines = await lockOf(ports, folder)
    return opened(ports, wantedOpening(wanted), signal, async (read) => {
      installedAlready(lines, read.manifest.name)
      await checked(ports, folder, read, null)
      return done("sheet", sheetOf(read) as unknown as Json)
    })
  })

const installPress = (ports: PluginPorts, source: PluginSource, sha256: string, signal: AbortSignal): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const lines = await lockOf(ports, folder)
    return opened(ports, sourceOpening(source), signal, async (read) => {
      if (read.sha256 !== sha256) refuse(`the files at ${sourceWords(read.source)} are not the ones you were shown: look at the plugin again before installing it`)
      installedAlready(lines, read.manifest.name)
      await checked(ports, folder, read, null)
      await placedIn(ports.files, folder, read.placed)
      await lockWritten(ports.files, folder, [...lines, lineOf(read)])
      return done("installed", { name: read.manifest.name, version: read.manifest.version, files: read.placed.map((one) => one.file) })
    })
  })

const updateLook = async (_ports: PluginPorts, _name: string, _signal: AbortSignal): Promise<Answer> => refused("invalid", "not yet")

const updatePress = async (_ports: PluginPorts, _name: string, _source: PluginSource, _sha256: string, _signal: AbortSignal): Promise<Answer> => refused("invalid", "not yet")

const removeLook = async (_ports: PluginPorts, _name: string): Promise<Answer> => refused("invalid", "not yet")

const removePress = async (_ports: PluginPorts, _name: string, _sha256: string): Promise<Answer> => refused("invalid", "not yet")

export const pluginsOf = (ports: PluginPorts): Plugins => {
  let queue: Promise<unknown> = Promise.resolve()
  const serially = (work: () => Promise<Answer>): Promise<Answer> => {
    const next = queue.then(work, work)
    queue = next.catch(() => null)
    return next
  }
  const look = (asking: PluginAsking, signal: AbortSignal): Promise<Answer> => {
    if (asking.kind === "update") return updateLook(ports, asking.name, signal)
    if (asking.kind === "remove") return removeLook(ports, asking.name)
    return installLook(ports, asking.wanted, signal)
  }
  const press = (pressing: PluginPressing, signal: AbortSignal): Promise<Answer> =>
    serially(() => {
      if (pressing.kind === "update") return updatePress(ports, pressing.name, pressing.source, pressing.sha256, signal)
      if (pressing.kind === "remove") return removePress(ports, pressing.name, pressing.sha256)
      return installPress(ports, pressing.source, pressing.sha256, signal)
    })
  return { look, press }
}
