import { mkdir, readdir, realpath, rm, stat } from "node:fs/promises"
import { join, relative } from "node:path"

import { thrownWords } from "../../../../packages/world/src/index"
import type { Build, BuiltEntry } from "./index"
import type { Point } from "./sdk"

export type Sdk = { readonly modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>; readonly point: Point }

const HELD = "tend.sdk"

const NAMESPACE = "tend-sdk"

const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/

const unheld = (specifier: string): string => `${specifier} is not loaded with a toolkit or a role: they import from "tend", and "tend/testing" is for their tests`

const sourceOf = (specifier: string, module: Readonly<Record<string, unknown>>): string =>
  [
    `const held = globalThis[Symbol.for(${JSON.stringify(HELD)})]?.[${JSON.stringify(specifier)}]`,
    `if (held === undefined) throw new Error(${JSON.stringify(`the running program holds no ${specifier}`)})`,
    ...Object.keys(module)
      .filter((name) => NAME.test(name))
      .map((name) => `export const ${name} = held[${JSON.stringify(name)}]`),
  ].join("\n")

const HASHED = /-[a-z0-9]+\.js$/

const messageOf = (log: BuildMessage | ResolveMessage): string => {
  const at = log.position === null ? "" : `${log.position.file}:${log.position.line}: `
  return `${at}${log.message}`
}

const sweep = async (outdir: string, kept: ReadonlySet<string>): Promise<void> => {
  const found = await readdir(outdir, { recursive: true, withFileTypes: true }).catch(() => [])
  const stale = found.filter((entry) => entry.isFile() && !kept.has(join(entry.parentPath, entry.name)))
  await Promise.all(stale.map((entry) => rm(join(entry.parentPath, entry.name), { force: true })))
}

const there = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const pruned = async (outdir: string, roots: Map<string, string>): Promise<void> => {
  const placed = (await readdir(outdir, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  await Promise.all(
    placed.map(async (name) => {
      const root = roots.get(name)
      if (root !== undefined && (await there(root))) return
      roots.delete(name)
      await rm(join(outdir, name), { recursive: true, force: true })
    }),
  )
}

const imported = (output: string): Promise<BuiltEntry> =>
  import(output).then(
    (module: unknown): BuiltEntry => ({ kind: "built", module, needs: [] }),
    (error: unknown): BuiltEntry => ({ kind: "refused", why: thrownWords(error), needs: [] }),
  )

export const realBuild = (outdir: string, sdk: Sdk): Build => {
  const roots = new Map<string, string>()
  const sources = new Map(Object.entries(sdk.modules).map(([specifier, module]) => [specifier, sourceOf(specifier, module)]))
  const plugin: Bun.BunPlugin = {
    name: "tend-sdk",
    setup(build) {
      build.onResolve({ filter: /^tend(\/.*)?$/ }, (args) => {
        if (!sources.has(args.path)) throw new Error(unheld(args.path))
        return { namespace: NAMESPACE, path: args.path }
      })
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, (args) => ({ contents: sources.get(args.path) ?? "", loader: "js" }))
    },
  }
  return async (folder, entries, signal) => {
    const notes = folder.kind === "yours" ? await sdk.point(folder.path) : []
    if (entries.length === 0) return { kind: "built", entries: new Map(), notes }
    const root = folder.path
    Reflect.set(globalThis, Symbol.for(HELD), sdk.modules)
    const name = Bun.hash(root).toString(36)
    const placed = join(outdir, name)
    roots.set(name, root)
    await pruned(outdir, roots)
    await mkdir(placed, { recursive: true, mode: 0o700 })
    const into = await realpath(placed)
    const built = await Bun.build({ entrypoints: [...entries], root, outdir: into, naming: "[dir]/[name]-[hash].[ext]", target: "bun", format: "esm", plugins: [plugin], throw: false })
    if (!built.success) return { kind: "refused", why: built.logs.map(messageOf).join("; ") }
    if (signal.aborted) return { kind: "refused", why: "the build was cancelled" }
    const outputs = built.outputs.filter((output) => output.kind === "entry-point")
    const found = new Map<string, BuiltEntry>()
    for (const output of outputs) {
      const entry = join(root, relative(into, output.path).replace(HASHED, ".ts"))
      found.set(entry, await imported(output.path))
    }
    await sweep(into, new Set(built.outputs.map((output) => output.path)))
    return { kind: "built", entries: found, notes }
  }
}
