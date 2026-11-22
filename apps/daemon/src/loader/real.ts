import { mkdir, readdir, realpath, rm } from "node:fs/promises"
import { join, relative } from "node:path"

import { thrownWords } from "../../../../packages/world/src/index"
import type { Build } from "./index"

export type Sdk = Readonly<Record<string, Readonly<Record<string, unknown>>>>

const HELD = "tend.sdk"

const NAMESPACE = "tend-sdk"

const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/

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

export const realBuild = (outdir: string, sdk: Sdk): Build => {
  const sources = new Map(Object.entries(sdk).map(([specifier, module]) => [specifier, sourceOf(specifier, module)]))
  const plugin: Bun.BunPlugin = {
    name: "tend-sdk",
    setup(build) {
      build.onResolve({ filter: /^tend(\/.*)?$/ }, (args) => (sources.has(args.path) ? { namespace: NAMESPACE, path: args.path } : undefined))
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, (args) => ({ contents: sources.get(args.path) ?? "", loader: "js" }))
    },
  }
  return async (root, entries, signal) => {
    if (entries.length === 0) return { kind: "built", modules: new Map() }
    Reflect.set(globalThis, Symbol.for(HELD), sdk)
    const placed = join(outdir, Bun.hash(root).toString(36))
    await mkdir(placed, { recursive: true, mode: 0o700 })
    const into = await realpath(placed)
    const built = await Bun.build({ entrypoints: [...entries], root, outdir: into, naming: "[dir]/[name]-[hash].[ext]", target: "bun", format: "esm", plugins: [plugin], throw: false })
    if (!built.success) return { kind: "refused", why: built.logs.map(messageOf).join("; ") }
    if (signal.aborted) return { kind: "refused", why: "the build was cancelled" }
    const outputs = built.outputs.filter((output) => output.kind === "entry-point")
    const modules = new Map<string, unknown>()
    for (const output of outputs) {
      const entry = join(root, relative(into, output.path).replace(HASHED, ".ts"))
      try {
        modules.set(entry, await import(output.path))
      } catch (error) {
        return { kind: "refused", why: `${entry}: ${thrownWords(error)}` }
      }
    }
    await sweep(into, new Set(built.outputs.map((output) => output.path)))
    return { kind: "built", modules }
  }
}
