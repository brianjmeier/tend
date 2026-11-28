import { placeable, pluginManifestOf, pluginsLockOf, PLUGIN_MANIFEST, PLUGINS_LOCK, writtenForWords, type Answer, type FolderRefusal, type Json, type LockLine, type PluginAsking, type PluginLine, type PluginManifest, type PlacedChange, type PluginPressing, type PluginSheet, type PluginSource, type Wanted } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { SDK_INTERFACE } from "../../../../packages/tend/src/version"
import { hexOf, nameOf, thrownWords, type Files } from "../../../../packages/world/src/index"

export type Hashing = { readonly files: Pick<Files, "read" | "kind" | "stamp">; readonly digest: (bytes: Uint8Array) => Promise<Uint8Array> }

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words)

type FileHex = { readonly file: string; readonly hex: string }

const joinedSha256 = async (hashing: Hashing, each: readonly FileHex[]): Promise<string> =>
  hexOf(await hashing.digest(encoded([...each].sort((one, other) => one.file.localeCompare(other.file)).map((one) => `${one.file}\n${one.hex}\n`).join(""))))

const hexesOf = (hashing: Hashing, placed: readonly { readonly file: string; readonly bytes: Uint8Array }[]): Promise<readonly FileHex[]> =>
  Promise.all(placed.map(async (one) => ({ file: one.file, hex: hexOf(await hashing.digest(one.bytes)) })))

const SHORT_COMMIT = 10

const gitWords = (source: Extract<PluginSource, { readonly kind: "git" }>): string => {
  const folder = source.folder === "." ? "" : `, its folder ${source.folder}`
  return `${source.address}${folder}, at commit ${source.revision.slice(0, SHORT_COMMIT)}`
}

export const sourceWords = (source: PluginSource): string => (source.kind === "folder" ? `the folder ${source.path}` : gitWords(source))

const shortSourceWords = (source: PluginSource): string => (source.kind === "folder" ? `the folder ${source.path.split("/").filter((part) => part !== "").at(-1)}` : gitWords(source))

export const lockIn = async (files: Hashing["files"], folder: string): Promise<readonly LockLine[] | string> => {
  const path = `${folder}/${PLUGINS_LOCK}`
  const kind = (await files.kind(path)).kind
  if (kind === "missing") return []
  if (kind === "symlink") return `${PLUGINS_LOCK} in your folder is a link, not a file`
  if (kind !== "file") return `${PLUGINS_LOCK} in your folder is not a file`
  const read = pluginsLockOf(new TextDecoder().decode(await files.read(path)))
  return read.kind === "refused" ? read.why : read.value.plugins
}

const keptHex = async (hashing: Hashing, kept: Map<string, { readonly stamp: string; readonly hex: string }>, path: string): Promise<string | null> => {
  const stamp = (await hashing.files.kind(path)).kind === "file" ? await hashing.files.stamp(path) : null
  if (stamp === null) return null
  const was = kept.get(path)
  if (was !== undefined && was.stamp === stamp) return was.hex
  const hex = hexOf(await hashing.digest(await hashing.files.read(path)))
  kept.set(path, { stamp, hex })
  return hex
}

const keptSha256 = async (hashing: Hashing, kept: Map<string, { readonly stamp: string; readonly hex: string }>, folder: string, files: readonly string[]): Promise<string | null> => {
  const each = await Promise.all(files.map(async (file) => ({ file, hex: await keptHex(hashing, kept, `${folder}/${file}`).catch(() => null) })))
  if (each.some((one) => one.hex === null)) return null
  return joinedSha256(hashing, each.flatMap((one) => (one.hex === null ? [] : [{ file: one.file, hex: one.hex }])))
}

export const placedSha256 = (hashing: Hashing, folder: string, files: readonly string[]): Promise<string | null> => keptSha256(hashing, new Map(), folder, files)

export const linesKept = (hashing: Hashing): ((folder: string) => Promise<readonly PluginLine[]>) => {
  const kept = new Map<string, { readonly stamp: string; readonly hex: string }>()
  return async (folder) => {
    const lines = await lockIn(hashing.files, folder).catch(() => [])
    if (typeof lines === "string") return []
    return Promise.all(lines.map(async (line): Promise<PluginLine> => ({ name: line.name, version: line.version, from: sourceWords(line.source), state: (await keptSha256(hashing, kept, folder, line.files)) === line.sha256 ? "as-placed" : "changed" })))
  }
}

type Opening = { readonly kind: "git"; readonly address: string; readonly folder: string; readonly revision: string | null } | { readonly kind: "folder"; readonly path: string }

export type Fetched = { readonly kind: "fetched"; readonly folder: string; readonly revision: string; readonly done: () => Promise<void> } | { readonly kind: "refused"; readonly why: string }

export type Fetch = (address: string, revision: string | null, signal: AbortSignal) => Promise<Fetched>

export type HeldId = { readonly kind: "toolkit" | "role"; readonly id: string; readonly name: string; readonly yours: boolean }

export type YourPlace = { readonly kind: "named"; readonly folder: string } | { readonly kind: "refused"; readonly why: string }

export type Serving = { readonly kind: "served"; readonly toolkits: readonly string[]; readonly roles: readonly string[]; readonly refused: readonly FolderRefusal[] } | { readonly kind: "refused"; readonly why: string }

export type PluginPorts = { readonly hashing: Hashing; readonly files: Files; readonly fetch: Fetch; readonly place: () => Promise<YourPlace>; readonly held: () => readonly HeldId[]; readonly carriers: (line: LockLine) => readonly string[]; readonly served: (folder: string) => Promise<Serving> }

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

type Read = { readonly manifest: PluginManifest; readonly placed: readonly Placed[]; readonly sha256: string; readonly shown: string; readonly source: PluginSource }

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
  const manifestBytes = await ports.files.read(manifestAt)
  const decoded = pluginManifestOf(new TextDecoder().decode(manifestBytes))
  if (decoded.kind === "refused") return refuse(`${from}: ${decoded.why}`)
  const manifest = decoded.value
  const newer = writtenForWords(manifest.writtenFor, SDK_INTERFACE)
  if (newer !== null) refuse(`${manifest.name} ${newer}`)
  const listed = await filesUnder(ports.files, root)
  if (listed.length === 0) refuse(`${manifest.name} places no file under toolkits/ or roles/`)
  const placed = await Promise.all(listed.map(async (file) => ({ file, bytes: await ports.files.read(`${root}/${file}`) })))
  const [hexes, manifestHex] = await Promise.all([hexesOf(ports.hashing, placed), hexesOf(ports.hashing, [{ file: PLUGIN_MANIFEST, bytes: manifestBytes }])])
  return { manifest, placed, sha256: await joinedSha256(ports.hashing, hexes), shown: await joinedSha256(ports.hashing, [...hexes, ...manifestHex]), source }
}

const unlinkedIn = async (files: Files, root: string, folder: string, address: string): Promise<void> => {
  const segments = folder === "." ? [] : folder.split("/")
  for (const at of segments.keys()) {
    const prefix = segments.slice(0, at + 1).join("/")
    if ((await files.kind(`${root}/${prefix}`)).kind === "symlink") refuse(`${prefix} in ${address} is a link: a plugin is a real folder inside its repository, so Tend places nothing of it`)
  }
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
    await unlinkedIn(ports.files, fetched.folder, opening.folder, opening.address)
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
  press: { kind: "install", source: read.source, sha256: read.shown },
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

type Ids = { readonly toolkits: readonly string[]; readonly roles: readonly string[] }

const idsOf = (serving: Serving): Ids => (serving.kind === "served" ? serving : { toolkits: [], roles: [] })

const outside = (ids: readonly string[], others: readonly string[]): readonly string[] => ids.filter((id) => !others.includes(id))

const ownRefused = (after: Extract<Serving, { readonly kind: "served" }>, placed: readonly string[]): readonly string[] =>
  after.refused.filter((one) => placed.includes(one.name) || placed.includes(`${one.name}/index.ts`)).map((one) => `Tend refused its ${one.name}, which ${one.why}`)

const definedWords = (manifest: PluginManifest, placed: readonly string[], before: Serving, after: Serving): string | null => {
  if (after.kind === "refused") return `Once ${manifest.name} was placed, your folder did not load: ${after.why}. Tend took out what it placed, so your folder is as it was.`
  const was = idsOf(before)
  const parts = (["toolkit", "role"] as const).flatMap((kind) => {
    const [had, now, listed] = kind === "toolkit" ? [was.toolkits, after.toolkits, manifest.toolkits] : [was.roles, after.roles, manifest.roles]
    return [
      ...outside(had, now).map((id) => `your ${kind} ${id} stopped loading beside it`),
      ...outside(outside(now, had), listed).map((id) => `it defines the ${kind} ${id}, which its plugin.json does not list`),
      ...outside(listed, now).map((id) => `the listed ${kind} ${id} did not load`),
    ]
  })
  const wrong = [...ownRefused(after, placed), ...parts]
  if (wrong.length === 0) return null
  return `Once ${manifest.name} was placed, its code did not load as it should beside yours: ${wrong.join(", and ")}. Tend took out what it placed, so your folder is as it was.`
}

const lockBack = async (files: Files, folder: string, had: boolean, lines: readonly LockLine[]): Promise<void> => {
  if (had) return lockWritten(files, folder, lines)
  await files.remove(`${folder}/${PLUGINS_LOCK}`)
}

const holdsParts = async (files: Files, folder: string): Promise<boolean> => (await Promise.all(PARTS.map((part) => files.kind(`${folder}/${part}`)))).some((one) => one.kind === "folder")

const withoutOwn = (serving: Serving, was: LockLine | null): Serving => {
  if (was === null || serving.kind === "refused") return serving
  return { ...serving, toolkits: outside(serving.toolkits, was.toolkits), roles: outside(serving.roles, was.roles) }
}

const placedChecked = async (ports: PluginPorts, folder: string, read: Read, lines: readonly LockLine[], was: LockLine | null): Promise<void> => {
  const had = (await ports.files.kind(`${folder}/${PLUGINS_LOCK}`)).kind === "file"
  const before = await ports.served(folder)
  if (before.kind === "refused" && (await holdsParts(ports.files, folder))) refuse(`your folder does not load as it is: ${before.why}. Put that right before installing a plugin: Tend placed nothing of ${read.manifest.name}`)
  const wasFiles = was === null ? [] : was.files
  const placedFiles = read.placed.map((one) => one.file)
  const gone = await deletableOf(ports.files, folder, wasFiles.filter((file) => !placedFiles.includes(file)))
  const kept = await Promise.all(wasFiles.map(async (file): Promise<Placed> => ({ file, bytes: await ports.files.read(`${folder}/${file}`) })))
  await placedIn(ports.files, folder, read.placed)
  await deleted(ports.files, folder, gone)
  await lockWritten(ports.files, folder, was === null ? [...lines, lineOf(read)] : lines.map((one) => (one.name === was.name ? lineOf(read) : one)))
  const wrong = definedWords(read.manifest, placedFiles, withoutOwn(before, was), await ports.served(folder))
  if (wrong === null) return
  await deleted(ports.files, folder, await deletableOf(ports.files, folder, placedFiles.filter((file) => !wasFiles.includes(file))))
  await placedIn(ports.files, folder, kept)
  await lockBack(ports.files, folder, had, lines)
  await ports.served(folder)
  refuse(wrong)
}

const installPress = (ports: PluginPorts, source: PluginSource, sha256: string, signal: AbortSignal): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const lines = await lockOf(ports, folder)
    return opened(ports, sourceOpening(source), signal, async (read) => {
      if (read.shown !== sha256) refuse(`The files in ${shortSourceWords(read.source)} are not the ones you were shown: look at the plugin again before installing it`)
      installedAlready(lines, read.manifest.name)
      await checked(ports, folder, read, null)
      await placedChecked(ports, folder, read, lines, null)
      return done("installed", { name: read.manifest.name, version: read.manifest.version, files: read.placed.map((one) => one.file) })
    })
  })

const lineNamed = (lines: readonly LockLine[], name: string): LockLine => lines.find((line) => line.name === name) ?? refuse(`no plugin named ${name} is in your folder`)

const asPlaced = async (ports: PluginPorts, folder: string, line: LockLine): Promise<boolean> => (await placedSha256(ports.hashing, folder, line.files)) === line.sha256

const keptByHand = async (ports: PluginPorts, folder: string, line: LockLine): Promise<void> => {
  if (!(await asPlaced(ports, folder, line)))
    refuse(`you changed ${line.name} by hand since it was placed, so Tend keeps your edit and does not update it: remove it and install it again to take its source's files, which deletes your edit`)
}

const sameName = (read: Read, line: LockLine): void => {
  if (read.manifest.name !== line.name) refuse(`${sourceWords(read.source)} holds the plugin ${read.manifest.name} now, not ${line.name}: remove ${line.name} and install ${read.manifest.name} instead`)
}

const sameBytes = (one: Uint8Array, other: Uint8Array): boolean => one.length === other.length && one.every((byte, at) => byte === other[at])

const changesIn = async (files: Files, folder: string, line: LockLine, read: Read): Promise<readonly PlacedChange[]> => {
  const placed = await Promise.all(
    read.placed.map(async (one): Promise<readonly PlacedChange[]> => {
      if (!line.files.includes(one.file)) return [{ file: one.file, change: "added" }]
      return sameBytes(await files.read(`${folder}/${one.file}`), one.bytes) ? [] : [{ file: one.file, change: "changed" }]
    }),
  )
  const gone = line.files.filter((file) => !read.placed.some((one) => one.file === file)).map((file): PlacedChange => ({ file, change: "removed" }))
  return [...placed.flat(), ...gone].sort((one, other) => one.file.localeCompare(other.file))
}

const lineSource = (line: LockLine): Opening => (line.source.kind === "folder" ? line.source : { kind: "git", address: line.source.address, folder: line.source.folder, revision: null })

const updateLook = (ports: PluginPorts, name: string, signal: AbortSignal): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const line = lineNamed(await lockOf(ports, folder), name)
    await keptByHand(ports, folder, line)
    return opened(ports, lineSource(line), signal, async (read) => {
      sameName(read, line)
      if (read.sha256 === line.sha256) refuse(`${line.name} is as its source has it: there is nothing to update`)
      await checked(ports, folder, read, line)
      const sheet: PluginSheet = { kind: "update", name: line.name, was: line.version, version: read.manifest.version, from: sourceWords(read.source), changes: await changesIn(ports.files, folder, line, read), press: { kind: "update", name: line.name, source: read.source, sha256: read.shown } }
      return done("sheet", sheet as unknown as Json)
    })
  })

const emptied = async (files: Files, folder: string, file: string): Promise<void> => {
  const parent = parentOf(file)
  if (!parent.includes("/")) return
  const at = `${folder}/${parent}`
  if ((await files.kind(at)).kind !== "folder" || (await files.list(at)).length > 0) return
  await files.remove(at)
  await emptied(files, folder, parent)
}

const deletable = async (files: Files, folder: string, file: string): Promise<boolean> => {
  const segments = file.split("/")
  for (const at of segments.keys()) {
    const prefix = segments.slice(0, at + 1).join("/")
    if ((await files.kind(`${folder}/${prefix}`)).kind === "symlink") refuse(`${prefix} in your folder is a link, so ${file} is not a file in your folder: Tend deletes nothing`)
  }
  const kind = (await files.kind(`${folder}/${file}`)).kind
  if (kind !== "file" && kind !== "missing") refuse(`${file} in your folder is not a file, so Tend deletes nothing`)
  return kind === "file"
}

const deletableOf = async (files: Files, folder: string, gone: readonly string[]): Promise<readonly string[]> => {
  const found: string[] = []
  for (const file of gone) if (await deletable(files, folder, file)) found.push(file)
  return found
}

const deleted = async (files: Files, folder: string, gone: readonly string[]): Promise<void> => {
  for (const file of gone) await files.remove(`${folder}/${file}`)
  for (const file of gone) await emptied(files, folder, file)
}

const updatePress = (ports: PluginPorts, name: string, source: PluginSource, sha256: string, signal: AbortSignal): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const lines = await lockOf(ports, folder)
    const line = lineNamed(lines, name)
    await keptByHand(ports, folder, line)
    return opened(ports, sourceOpening(source), signal, async (read) => {
      if (read.shown !== sha256) refuse(`The files in ${shortSourceWords(read.source)} are not the ones you were shown: look at the plugin again before updating it`)
      sameName(read, line)
      await checked(ports, folder, read, line)
      await placedChecked(ports, folder, read, lines, line)
      return done("updated", { name: line.name, version: read.manifest.version })
    })
  })

const removeLook = (ports: PluginPorts, name: string): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const line = lineNamed(await lockOf(ports, folder), name)
    const sheet: PluginSheet = { kind: "remove", name: line.name, version: line.version, files: line.files, carried: ports.carriers(line), changed: !(await asPlaced(ports, folder, line)), press: { kind: "remove", name: line.name, sha256: line.sha256 } }
    return done("sheet", sheet as unknown as Json)
  })

const removePress = (ports: PluginPorts, name: string, sha256: string): Promise<Answer> =>
  answered(async () => {
    const folder = await yoursOf(ports)
    const lines = await lockOf(ports, folder)
    const line = lineNamed(lines, name)
    if (line.sha256 !== sha256) refuse(`${line.name} was placed again since you looked at it: look at it again before removing it`)
    await deleted(ports.files, folder, await deletableOf(ports.files, folder, line.files))
    await lockWritten(ports.files, folder, lines.filter((one) => one.name !== line.name))
    return done("removed", { name: line.name, files: [...line.files] })
  })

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
