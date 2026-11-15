import { mkdir, readdir, realpath, rm } from "node:fs/promises"
import { join, relative } from "node:path"

import type { Build } from "./index"

export type Sdk = Readonly<Record<string, string>>

const HASHED = /-[a-z0-9]+\.js$/

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/"))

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
  const plugin: Bun.BunPlugin = {
    name: "tend-sdk",
    setup(build) {
      build.onResolve({ filter: /^tend(\/.*)?$/ }, (args) => {
        const path = sdk[args.path]
        return path === undefined ? undefined : { path, external: true }
      })
    },
  }
  return async (entries, signal) => {
    if (entries.length === 0) return { kind: "built", modules: new Map() }
    const root = parentOf(parentOf(entries[0]!))
    await mkdir(outdir, { recursive: true, mode: 0o700 })
    const into = await realpath(outdir)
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
        return { kind: "refused", why: `${entry}: ${error instanceof Error ? error.message : String(error)}` }
      }
    }
    await sweep(into, new Set(built.outputs.map((output) => output.path)))
    return { kind: "built", modules }
  }
}
