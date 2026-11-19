import { readdir, readFile } from "node:fs/promises"
import { isBuiltin } from "node:module"
import { dirname, relative, resolve } from "node:path"
import ts from "typescript"

import { importsOf } from "./check-boundaries"

export type NextEntry = { readonly name: string; readonly kind: "file" | "directory" | "link" }

export type NextFiles = {
  readonly list: (directory: string) => Promise<readonly NextEntry[]>
  readonly read: (path: string) => Promise<string>
}

const kindOf = (entry: { isSymbolicLink(): boolean; isDirectory(): boolean }): NextEntry["kind"] => {
  if (entry.isSymbolicLink()) return "link"
  return entry.isDirectory() ? "directory" : "file"
}

export const nodeNextFiles: NextFiles = {
  list: async (directory) => (await readdir(directory, { withFileTypes: true })).map((entry) => ({ name: entry.name, kind: kindOf(entry) })),
  read: (path) => readFile(path, "utf8"),
}

export type NextCheck =
  | { readonly kind: "missing"; readonly why: string }
  | { readonly kind: "checked"; readonly files: number; readonly violations: readonly string[] }

const FOLDER = "next"
const OLD_WORD = "station"
const SAYS_OLD_WORD = /station/i
const SKIPPED = new Set(["node_modules", "dist", ".cache"])
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const SETTINGS = /^tsconfig.*\.json$/
const PROGRAMS = "packages/programs/src"
const ADAPTER_FOLDERS = ["claude-code", "pi", "codex", "opencode"]
const ADAPTERS = `${PROGRAMS}/adapters.ts`

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT"

const packageOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/")

const mapped = (specifier: string, names: readonly string[]): boolean =>
  names.some((name) => (name.endsWith("/*") ? specifier.startsWith(name.slice(0, -1)) : specifier === name))

const settingsStrings = (settings: Record<string, unknown>): string[] => {
  const options = (settings.compilerOptions ?? {}) as Record<string, unknown>
  const lists = [settings.include, settings.files, settings.exclude, ...Object.values((options.paths ?? {}) as Record<string, unknown>)]
  const references = Array.isArray(settings.references) ? settings.references.map((reference) => (reference as { path: unknown }).path) : []
  const single = [settings.extends, options.baseUrl, options.rootDir].flat()
  return [...single, ...lists.flat(), ...references].filter((value): value is string => typeof value === "string")
}

export const checkNext = async (root: string, files: NextFiles): Promise<NextCheck> => {
  const folder = resolve(root, FOLDER)
  const inside = (path: string): boolean => path === folder || path.startsWith(`${folder}/`)
  const found: string[] = []
  const violations: string[] = []
  const walk = async (directory: string): Promise<void> => {
    const entries = [...(await files.list(directory))].filter((entry) => !SKIPPED.has(entry.name)).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const path = resolve(directory, entry.name)
      if (entry.kind === "link") violations.push(`${relative(root, path)}: is a link; ${FOLDER}/ holds only its own files`)
      else if (entry.kind === "directory") await walk(path)
      else found.push(path)
    }
  }
  try {
    await walk(folder)
  } catch (error) {
    if (isMissing(error)) return { kind: "missing", why: `${folder}: no such folder` }
    throw error
  }
  if (!found.some((path) => CODE.test(path))) return { kind: "missing", why: `${folder}: holds no TypeScript to check` }

  const manifest = JSON.parse(await files.read(resolve(root, "package.json"))) as Record<string, Record<string, string> | undefined>
  const installed = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})])
  const names: string[] = []
  const texts = new Map<string, string>()
  for (const path of found) texts.set(path, await files.read(path))

  const settingsFiles = found.filter((path) => SETTINGS.test(path.slice(path.lastIndexOf("/") + 1)))
  for (const path of settingsFiles) {
    const name = relative(root, path)
    const parsed = ts.parseConfigFileTextToJson(path, texts.get(path)!)
    const settings = (parsed.config ?? {}) as Record<string, unknown>
    if (parsed.error !== undefined) violations.push(`${name}: does not read as settings`)
    if (path === resolve(folder, "tsconfig.json")) names.push(...Object.keys(((settings.compilerOptions ?? {}) as { paths?: Record<string, unknown> }).paths ?? {}))
    for (const value of settingsStrings(settings)) {
      if (!inside(resolve(dirname(path), value))) violations.push(`${name}: names ${value}, which is outside ${FOLDER}/`)
    }
  }

  const adapterOf = (path: string): string | undefined => {
    const [first, ...rest] = relative(resolve(folder, PROGRAMS), path).split("/")
    return rest.length > 0 && ADAPTER_FOLDERS.includes(first!) ? first : undefined
  }
  const refusal = (path: string, specifier: string): string | undefined => {
    if (specifier.startsWith(".") || specifier.startsWith("/")) {
      const target = resolve(dirname(path), specifier)
      if (!inside(target)) return `imports ${specifier}, which is outside ${FOLDER}/`
      const adapter = adapterOf(target)
      if (adapter === undefined || adapterOf(path) === adapter || path === resolve(folder, ADAPTERS)) return undefined
      return `imports ${specifier}, inside the adapter ${adapter}: only ${FOLDER}/${ADAPTERS} imports an adapter`
    }
    if (isBuiltin(specifier) || installed.has(packageOf(specifier)) || mapped(specifier, names)) return undefined
    return `imports ${specifier}, which is neither an installed package nor a name ${FOLDER}/tsconfig.json maps`
  }

  for (const path of found) {
    const name = relative(root, path)
    const text = texts.get(path)!
    const said = text.split("\n").flatMap((line, index) => (SAYS_OLD_WORD.test(line) ? [index + 1] : []))
    if (SAYS_OLD_WORD.test(relative(folder, path))) violations.push(`${name}: its name says "${OLD_WORD}"`)
    if (said.length > 0) violations.push(`${name}:${said[0]}: says "${OLD_WORD}"${said.length > 1 ? ` (${said.length} lines)` : ""}`)
    const imports = CODE.test(path) ? importsOf(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)) : []
    for (const { specifier } of imports) {
      const why = refusal(path, specifier)
      if (why !== undefined) violations.push(`${name}: ${why}`)
    }
  }
  return { kind: "checked", files: found.length, violations }
}

if (import.meta.main) {
  const result = await checkNext(resolve(import.meta.dir, ".."), nodeNextFiles)
  if (result.kind === "missing") {
    console.error(result.why)
    process.exit(1)
  }
  if (result.violations.length > 0) {
    console.error(result.violations.join("\n"))
    process.exitCode = 1
  } else {
    console.log(`${FOLDER}/ stands alone across ${result.files} files.`)
  }
}
