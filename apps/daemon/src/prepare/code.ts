import { dirname, relative, resolve } from "node:path"

import type { BuildId } from "../../../../packages/protocol/src/index"
import { outputWords, thrownWords, type Files, type Output, type World } from "../../../../packages/world/src/index"
import { SDK_CONFIG, TSC } from "../../../pack/src/index"
import type { Itself } from "../itself"
import { carriedBeside, isHeldWhole, treeAbove, type HeldSdk } from "../loader/sdk"
import { entries, holdsCode } from "../registry/index"

export type Compiler = { readonly sdk: HeldSdk; readonly program: string; readonly env: readonly (readonly [string, string])[] }

export type Against = { readonly kind: "unnamed" } | { readonly kind: "against"; readonly code: string }

type Diagnostic = { readonly file: string; readonly at: string; readonly code: string; readonly message: string }

export type Broken = { readonly file: string; readonly count: number; readonly first: Diagnostic }

export type Under = { readonly kind: "compared" } | { readonly kind: "unnamed" } | { readonly kind: "unknown"; readonly why: string }

export type CodeChecked =
  | { readonly kind: "fits" }
  | { readonly kind: "empty" }
  | { readonly kind: "kept"; readonly kept: number }
  | { readonly kind: "breaks"; readonly broken: readonly Broken[]; readonly under: Under }
  | { readonly kind: "unknown"; readonly why: string }

export type Checking = { readonly compiler: Compiler; readonly against: Against; readonly build: BuildId; readonly folder: string; readonly work: string }

type Place = Pick<World, "files" | "processes" | "clock">

type Ran = { readonly kind: "clean" } | { readonly kind: "errors"; readonly found: readonly Diagnostic[] } | { readonly kind: "unknown"; readonly why: string }

type Baseline = { readonly kind: "found"; readonly found: readonly Diagnostic[] } | Exclude<Under, { readonly kind: "compared" }>

export const BE_BUN = "BUN_BE_BUN"

export const COMPILE_WITHIN_MS = 4 * 60_000

export const compilerOf = (itself: Itself): Compiler =>
  itself.kind === "compiled" ? { sdk: carriedBeside(itself.file, itself.sdk), program: itself.file, env: [[BE_BUN, "1"]] } : { sdk: treeAbove(itself.entry), program: itself.runtime, env: [] }

const MOST_FILES = 5_000

const MOST_BYTES = 16 * 1024 * 1024

const MOST_WORDS = 300

const SDK_TOKEN = "<the SDK>"

const OPTIONS = { noEmit: true, incremental: false, allowJs: true, checkJs: false, resolveJsonModule: true, allowImportingTsExtensions: true }

const SUPPORTED = /\.(tsx?|mts|cts|jsx?|mjs|cjs|json)$/

const SCANNED = /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/

const EXTENSIONS = [".ts", ".tsx", ".d.ts", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"]

const SWAPS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/\.js$/, [".ts", ".tsx"]],
  [/\.jsx$/, [".tsx"]],
  [/\.mjs$/, [".mts"]],
  [/\.cjs$/, [".cts"]],
]

const IMPORTED = /\b(?:from|import|require)\s*\(?\s*["'](\.\.?\/[^"'\n]*)["']/g

const REFERENCED = /<reference\s+path\s*=\s*["']([^"'\n]+)["']/g

const HEAD = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/

const GLOBAL = /^error (TS\d+): (.*)$/

const ELABORATION = /^\s+\S/

class Unknown extends Error {}

const unknown = (why: string): Extract<CodeChecked, { readonly kind: "unknown" }> => ({ kind: "unknown", why })

export const clipped = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)

const isOutside = (rel: string): boolean => rel === ".." || rel.startsWith("../") || rel.startsWith("/")

const specifiersIn = (text: string): readonly string[] => [
  ...[...text.matchAll(IMPORTED)].map((found) => found[1]!),
  ...[...text.matchAll(REFERENCED)].map((found) => (found[1]!.startsWith(".") ? found[1]! : `./${found[1]!}`)),
]

const candidatesOf = (target: string): readonly string[] => [
  ...SWAPS.flatMap(([ending, into]) => (ending.test(target) ? into.map((extension) => target.replace(ending, extension)) : [])),
  ...(SUPPORTED.test(target) ? [target] : []),
  ...EXTENSIONS.map((extension) => `${target}${extension}`),
  ...EXTENSIONS.map((extension) => `${target}/index${extension}`),
]

const snapshot = async (files: Files, folder: string, code: string, from: readonly string[]): Promise<void> => {
  const root = await files.canonicalize(folder)
  const over = `${folder} reaches more than this check reads (${MOST_FILES} files or ${MOST_BYTES / 1024 / 1024} MB)`
  const taken = new Set<string>()
  let bytes = 0
  const isPlain = async (rel: string): Promise<boolean> => {
    const path = `${folder}/${rel}`
    const found = await files.kind(path)
    if (found.kind === "symlink") throw new Unknown(`${rel} is a link, and this check follows none`)
    if (found.kind !== "file") return false
    if ((await files.canonicalize(path)) !== `${root}/${rel}`) throw new Unknown(`${rel} is reached through a link, and this check follows none`)
    return true
  }
  const resolved = async (importer: string, specifier: string): Promise<string | null> => {
    const target = relative(folder, resolve(folder, dirname(importer), specifier))
    if (isOutside(target)) throw new Unknown(`${importer} imports ${specifier}, which is outside ${folder}`)
    for (const candidate of candidatesOf(target)) if (await isPlain(candidate)) return candidate
    return null
  }
  const take = async (rel: string): Promise<void> => {
    if (taken.has(rel)) return
    taken.add(rel)
    if (taken.size > MOST_FILES) throw new Unknown(over)
    const copy = `${code}/${rel}`
    const copied = await files.copyPrivate(`${folder}/${rel}`, copy, MOST_BYTES - bytes)
    if (copied.kind === "over") throw new Unknown(over)
    bytes += copied.bytes
    if (!SCANNED.test(rel)) return
    for (const specifier of specifiersIn(new TextDecoder().decode(await files.read(copy)))) {
      const found = await resolved(rel, specifier)
      if (found !== null) await take(found)
    }
  }
  for (const rel of from) if (await isPlain(rel)) await take(rel)
}

type Snapped = { readonly kind: "snapped"; readonly entries: readonly string[] } | Extract<CodeChecked, { readonly kind: "empty" | "unknown" }>

const snapped = async (files: Files, folder: string, code: string): Promise<Snapped> => {
  try {
    if (!(await holdsCode(files, folder))) return { kind: "empty" }
    const found = (await entries(files, { kind: "yours", path: folder })).map((entry) => relative(folder, entry))
    if (found.length === 0) return { kind: "empty" }
    await snapshot(files, folder, code, found)
    return { kind: "snapped", entries: found.map((entry) => `${code}/${entry}`) }
  } catch (error) {
    return unknown(error instanceof Unknown ? error.message : thrownWords(error))
  }
}

const configOf = (root: string, files: readonly string[]): Uint8Array =>
  new TextEncoder().encode(`${JSON.stringify({ extends: `${root}/${SDK_CONFIG}`, compilerOptions: OPTIONS, files, include: [] }, null, 2)}\n`)

const normalized = (message: string, roots: readonly string[]): string => roots.reduce((text, root) => text.replaceAll(root, SDK_TOKEN), message)

const diagnosticsIn = (said: string, roots: readonly string[]): readonly Diagnostic[] => {
  const found: Diagnostic[] = []
  for (const line of said.split("\n")) {
    const head = HEAD.exec(line)
    const global = GLOBAL.exec(line)
    const last = found.at(-1)
    if (head !== null) found.push({ file: head[1]!, at: `${head[2]!}:${head[3]!}`, code: head[4]!, message: normalized(head[5]!, roots) })
    else if (global !== null) found.push({ file: "", at: "", code: global[1]!, message: normalized(global[2]!, roots) })
    else if (last !== undefined && ELABORATION.test(line)) found[found.length - 1] = { ...last, message: `${last.message}\n${normalized(line.trimEnd(), roots)}` }
  }
  return found
}

const ranOf = (output: Output, code: string, roots: readonly string[]): Ran => {
  const found = diagnosticsIn(new TextDecoder().decode(output.stdout), roots)
  const words = clipped(outputWords(output), MOST_WORDS)
  if (output.exit.kind !== "code") return unknown(`tsc did not finish: ${words}`)
  if (output.exit.code === 0 && found.length === 0) return { kind: "clean" }
  if (output.exit.code !== 1 && output.exit.code !== 2) return unknown(`tsc ended with exit ${output.exit.code}: ${words}`)
  if (found.length === 0) return unknown(`tsc found errors and named none: ${words}`)
  const outside = found.find((one) => one.file === "" || isOutside(relative(code, resolve(code, one.file))))
  if (outside !== undefined) return unknown(`tsc found an error outside your folder, in ${clipped(outside.file || outside.code, MOST_WORDS)}`)
  return { kind: "errors", found: found.map((one) => ({ ...one, file: relative(code, resolve(code, one.file)) })) }
}

type Run = { readonly config: string; readonly code: string; readonly deadline: number; readonly roots: readonly string[] }

const ran = async (world: Place, compiler: Compiler, run: Run): Promise<Ran> => {
  const left = run.deadline - world.clock.monotonic()
  if (left <= 0) return unknown(`tsc did not finish within ${COMPILE_WITHIN_MS / 60_000} minutes`)
  const stop = new AbortController()
  const timer = world.clock.setTimeout(() => stop.abort(), left)
  try {
    const output = await world.processes.run({ program: compiler.program, args: [`${compiler.sdk.root}/${TSC}`, "--project", run.config, "--pretty", "false"], cwd: run.code, env: compiler.env, stdin: new Uint8Array() }, stop.signal)
    if (stop.signal.aborted) return unknown(`tsc did not finish within ${COMPILE_WITHIN_MS / 60_000} minutes`)
    return ranOf(output, run.code, run.roots)
  } finally {
    world.clock.clearTimeout(timer)
  }
}

const isPlainFile = async (files: Files, path: string): Promise<boolean> => (await files.kind(path)).kind === "file"

const baselineOf = async (world: Place, checking: Checking, files: readonly string[], run: Omit<Run, "config">): Promise<Baseline> => {
  const { against, compiler, work } = checking
  if (against.kind === "unnamed") return against
  if (resolve(against.code) === resolve(compiler.sdk.root)) return unknown(`${against.code} is the SDK this build carries, not the running build's`)
  const needed = [`${against.code}/${SDK_CONFIG}`, `${against.code}/packages/tend/src/index.ts`]
  for (const path of needed) if (!(await isPlainFile(world.files, path))) return unknown(`${path} is not a plain file`)
  const config = `${work}/running.tsconfig.json`
  await world.files.writePrivate(config, configOf(against.code, files))
  const running = await ran(world, compiler, { ...run, config })
  if (running.kind === "unknown") return running
  return { kind: "found", found: running.kind === "errors" ? running.found : [] }
}

const keyOf = (one: Diagnostic): string => JSON.stringify([one.file, one.code, one.message])

const freshIn = (candidate: readonly Diagnostic[], running: readonly Diagnostic[]): readonly Diagnostic[] => {
  const left = new Map<string, number>()
  for (const one of running) left.set(keyOf(one), (left.get(keyOf(one)) ?? 0) + 1)
  return candidate.filter((one) => {
    const held = left.get(keyOf(one)) ?? 0
    if (held === 0) return true
    left.set(keyOf(one), held - 1)
    return false
  })
}

const brokenIn = (found: readonly Diagnostic[]): readonly Broken[] => {
  const byFile = new Map<string, Broken>()
  for (const one of found) {
    const was = byFile.get(one.file)
    byFile.set(one.file, was === undefined ? { file: one.file, count: 1, first: one } : { ...was, count: was.count + 1 })
  }
  return [...byFile.values()]
}

const compared = (candidate: readonly Diagnostic[], baseline: Baseline): CodeChecked => {
  if (baseline.kind !== "found") return { kind: "breaks", broken: brokenIn(candidate), under: baseline }
  const fresh = freshIn(candidate, baseline.found)
  if (fresh.length === 0) return { kind: "kept", kept: candidate.length }
  return { kind: "breaks", broken: brokenIn(fresh), under: { kind: "compared" } }
}

export const checkedCode = async (world: Place, checking: Checking): Promise<CodeChecked> => {
  const { compiler, against, build, folder, work } = checking
  const code = `${work}/code`
  const snap = await snapped(world.files, folder, code)
  if (snap.kind !== "snapped") return snap
  if (!(await isHeldWhole(world.files, compiler.sdk))) return unknown(`the SDK in ${compiler.sdk.root} is not the one build ${build} was made with`)
  const run = { code, deadline: world.clock.monotonic() + COMPILE_WITHIN_MS, roots: [compiler.sdk.root, ...(against.kind === "against" ? [against.code] : [])] }
  const config = `${work}/candidate.tsconfig.json`
  await world.files.writePrivate(config, configOf(compiler.sdk.root, snap.entries))
  const candidate = await ran(world, compiler, { ...run, config })
  if (candidate.kind === "clean") return { kind: "fits" }
  if (candidate.kind === "unknown") return candidate
  return compared(candidate.found, await baselineOf(world, checking, snap.entries, run))
}
