import { dlopen, ptr } from "bun:ffi"
import { randomUUID } from "node:crypto"
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises"
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path"

type BundleManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly utf8: string }[]
  readonly initialCopies: readonly {
    readonly sourcePrefix: string
    readonly destination: {
      readonly root: "stations" | "examples"
      readonly path: string
    }
  }[]
  readonly configuration: {
    readonly path: string
    readonly slots: readonly {
      readonly placeholder: string
      readonly value: "examplesRoot" | "draftsRoot"
    }[]
  }
  readonly preparation: { readonly script: string }
}

export type PreparedStationSources = {
  readonly root: string
  readonly stationBuilder: string
  readonly examples: string
  readonly drafts: string
}

const safeRelativePath = (path: string): boolean =>
  path.length > 0 && path === posix.normalize(path) && !path.startsWith("/") &&
  path !== ".." && !path.startsWith("../") && !path.includes("\\") &&
  !/[\u0000-\u001f\u007f]/.test(path)

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const manifestOf = (value: unknown): BundleManifest => {
  if (!object(value) || value.version !== 1 || !Array.isArray(value.files) ||
      !Array.isArray(value.initialCopies) || !object(value.configuration) ||
      !object(value.preparation) || typeof value.preparation.script !== "string") {
    throw new Error("The packaged source manifest is invalid.")
  }
  for (const file of value.files) {
    if (!object(file) || typeof file.path !== "string" || typeof file.utf8 !== "string" ||
        !safeRelativePath(file.path)) throw new Error("The packaged source manifest is invalid.")
  }
  for (const copy of value.initialCopies) {
    if (!object(copy) || typeof copy.sourcePrefix !== "string" || !safeRelativePath(copy.sourcePrefix) ||
        !object(copy.destination) ||
        (copy.destination.root !== "stations" && copy.destination.root !== "examples") ||
        typeof copy.destination.path !== "string" || !safeRelativePath(copy.destination.path)) {
      throw new Error("The packaged source manifest is invalid.")
    }
  }
  const configuration = value.configuration
  if (typeof configuration.path !== "string" || !safeRelativePath(configuration.path) ||
      !Array.isArray(configuration.slots)) throw new Error("The packaged source manifest is invalid.")
  for (const slot of configuration.slots) {
    if (!object(slot) || typeof slot.placeholder !== "string" || slot.placeholder.length === 0 ||
        (slot.value !== "examplesRoot" && slot.value !== "draftsRoot")) {
      throw new Error("The packaged source manifest is invalid.")
    }
  }
  if (!safeRelativePath(value.preparation.script)) throw new Error("The packaged source manifest is invalid.")
  return value as BundleManifest
}

const packageFiles = async (root: string, current = root): Promise<string[]> => {
  const found: string[] = []
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const path = join(current, entry.name)
    if (entry.isSymbolicLink()) throw new Error("The packaged source contains a symbolic link.")
    if (entry.isDirectory()) found.push(...await packageFiles(root, path))
    else if (entry.isFile()) found.push(relative(root, path).split(sep).join("/"))
    else throw new Error("The packaged source contains an unsupported file.")
  }
  return found.sort()
}

const checkedPackage = async (source: string): Promise<BundleManifest> => {
  if ((await realpath(source)) !== source || !(await lstat(source)).isDirectory()) {
    throw new Error("The packaged source root must be a direct absolute directory.")
  }
  const manifestPath = join(source, "manifest.json")
  const manifestStat = await lstat(manifestPath)
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) {
    throw new Error("The packaged source manifest must be a regular file.")
  }
  let manifest: BundleManifest
  try {
    manifest = manifestOf(JSON.parse(await readFile(manifestPath, "utf8")))
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("The packaged")) throw error
    throw new Error("The packaged source manifest is invalid.")
  }
  const paths = manifest.files.map((file) => file.path)
  if (new Set(paths).size !== paths.length || !paths.includes(manifest.configuration.path) ||
      !paths.includes(manifest.preparation.script)) {
    throw new Error("The packaged source manifest is invalid.")
  }
  const stationCopies = manifest.initialCopies.filter((copy) => copy.destination.root === "stations")
  const prefixes = manifest.initialCopies.map((copy) => copy.sourcePrefix)
  const slotValues = manifest.configuration.slots.map((slot) => slot.value)
  const slotPlaceholders = manifest.configuration.slots.map((slot) => slot.placeholder)
  if (stationCopies.length !== 1 || new Set(prefixes).size !== prefixes.length ||
      manifest.initialCopies.some((copy) => !paths.some((path) => path.startsWith(`${copy.sourcePrefix}/`))) ||
      slotValues.length !== 2 || new Set(slotValues).size !== 2 ||
      new Set(slotPlaceholders).size !== slotPlaceholders.length) {
    throw new Error("The packaged source manifest is invalid.")
  }
  const isManifested = (path: string): boolean => !path.startsWith("native/")
  const actual = (await packageFiles(source)).filter(isManifested)
  if (JSON.stringify(actual) !== JSON.stringify([...paths, "manifest.json"].sort())) {
    throw new Error("The packaged source inventory does not match its manifest.")
  }
  for (const file of manifest.files) {
    if (!(await readFile(join(source, file.path))).equals(Buffer.from(file.utf8, "utf8"))) {
      throw new Error(`The packaged source file ${file.path} does not match its manifest.`)
    }
  }
  return manifest
}

const syncTree = async (path: string): Promise<void> => {
  const entries = await readdir(path, { withFileTypes: true })
  for (const entry of entries) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) await syncTree(child)
    else {
      const file = await open(child, "r")
      try { await file.sync() } finally { await file.close() }
    }
  }
  const directory = await open(path, "r")
  try { await directory.sync() } finally { await directory.close() }
}

const syncDirectory = async (path: string): Promise<void> => {
  const directory = await open(path, "r")
  try { await directory.sync() } finally { await directory.close() }
}

const publishNoReplace = (staged: string, output: string): void => {
  if (process.platform !== "darwin" && process.platform !== "linux") {
    throw new Error("Exclusive source publication is supported only on macOS and Linux.")
  }
  const oldPath = Buffer.from(`${staged}\0`)
  const newPath = Buffer.from(`${output}\0`)
  const library = process.platform === "darwin"
    ? dlopen("/usr/lib/libSystem.B.dylib", {
      renamex_np: { args: ["ptr", "ptr", "u32"], returns: "i32" },
    })
    : dlopen("libc.so.6", {
      renameat2: { args: ["i32", "ptr", "i32", "ptr", "u32"], returns: "i32" },
    })
  try {
    const status = "renamex_np" in library.symbols
      ? library.symbols.renamex_np(ptr(oldPath), ptr(newPath), 0x00000004)
      : library.symbols.renameat2(-100, ptr(oldPath), -100, ptr(newPath), 1)
    if (status !== 0) throw new Error("The output root already exists or could not be published exclusively.")
  } finally {
    library.close()
  }
}

const assertDirectParent = async (output: string, source: string): Promise<void> => {
  const parent = dirname(output)
  if ((await realpath(parent)) !== parent || !(await lstat(parent)).isDirectory()) {
    throw new Error("The output parent must be a direct existing directory.")
  }
  if (output === source || output.startsWith(`${source}${sep}`) || source.startsWith(`${output}${sep}`)) {
    throw new Error("The output root must be separate from the packaged source.")
  }
  try {
    await lstat(output)
    throw new Error("The output root must be new.")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
}

export const prepareStationSources = async (
  input: { readonly source: string; readonly output: string },
): Promise<PreparedStationSources> => {
  if (!isAbsolute(input.source) || !isAbsolute(input.output) ||
      resolve(input.source) !== input.source || resolve(input.output) !== input.output ||
      /[\u0000-\u001f\u007f]/.test(input.source) || /[\u0000-\u001f\u007f]/.test(input.output)) {
    throw new Error("Source and output roots must be normalized absolute paths.")
  }
  if (process.platform !== "darwin" && process.platform !== "linux") {
    throw new Error("Exclusive source publication is supported only on macOS and Linux.")
  }
  const manifest = await checkedPackage(input.source)
  await assertDirectParent(input.output, input.source)
  const stationCopy = manifest.initialCopies.find((copy) => copy.destination.root === "stations")
  if (stationCopy === undefined) throw new Error("The packaged source has no station copy.")
  const examples = join(input.output, "examples")
  const drafts = join(input.output, "drafts")
  const staged = join(dirname(input.output), `.${basename(input.output)}.tend-preparing-${randomUUID()}`)
  await mkdir(staged, { recursive: false, mode: 0o700 })
  try {
    const copied = new Map<string, string>()
    for (const copy of manifest.initialCopies) {
      const destinationRoot = copy.destination.root === "stations" ? staged : join(staged, "examples")
      for (const file of manifest.files) {
        if (file.path !== copy.sourcePrefix && !file.path.startsWith(`${copy.sourcePrefix}/`)) continue
        const suffix = file.path.slice(copy.sourcePrefix.length).replace(/^\//, "")
        const destination = join(destinationRoot, copy.destination.path, suffix)
        if (copied.has(destination)) throw new Error("The packaged source copy plan has a destination collision.")
        copied.set(destination, file.path)
        await mkdir(dirname(destination), { recursive: true })
        await writeFile(destination, file.utf8, { flag: "wx" })
      }
    }
    const configurationCopy = manifest.initialCopies.find((copy) =>
      manifest.configuration.path.startsWith(`${copy.sourcePrefix}/`),
    )
    if (configurationCopy === undefined) throw new Error("The packaged configuration is not copied.")
    const configurationSuffix = manifest.configuration.path.slice(configurationCopy.sourcePrefix.length + 1)
    const configurationRoot = configurationCopy.destination.root === "stations" ? staged : join(staged, "examples")
    const configurationPath = join(configurationRoot, configurationCopy.destination.path, configurationSuffix)
    let configuration = await readFile(configurationPath, "utf8")
    for (const slot of manifest.configuration.slots) {
      const placeholder = JSON.stringify(slot.placeholder)
      if (configuration.split(placeholder).length !== 2) {
        throw new Error("The packaged configuration slot is ambiguous.")
      }
      const value = slot.value === "examplesRoot" ? examples : drafts
      configuration = configuration.replace(placeholder, () => JSON.stringify(value))
    }
    await writeFile(configurationPath, configuration, { flag: "w" })
    await syncTree(staged)
    publishNoReplace(staged, input.output)
    await syncDirectory(dirname(input.output))
  } catch (error) {
    await rm(staged, { recursive: true, force: true })
    throw error
  }
  return {
    root: input.output,
    stationBuilder: join(input.output, stationCopy.destination.path),
    examples,
    drafts,
  }
}

const argumentsOf = (argv: readonly string[]): { source: string; output: string } => {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    const value = argv[index + 1]
    if ((flag !== "--source" && flag !== "--output") || value === undefined || values.has(flag)) {
      throw new Error("Usage: bun run <prepare-source.ts> --source <absolute bundle root> --output <new absolute root>")
    }
    values.set(flag, value)
  }
  const source = values.get("--source")
  const output = values.get("--output")
  if (source === undefined || output === undefined || values.size !== 2) {
    throw new Error("Usage: bun run <prepare-source.ts> --source <absolute bundle root> --output <new absolute root>")
  }
  return { source, output }
}

if (import.meta.main) {
  const prepared = await prepareStationSources(argumentsOf(Bun.argv.slice(2)))
  console.log(JSON.stringify(prepared, null, 2))
}
