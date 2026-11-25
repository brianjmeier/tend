import { dirname, join } from "node:path"

import type { Build } from "../../apps/daemon/src/loader/index"
import type { Files } from "../../packages/world/src/index"

const SDK = new URL("../../packages/tend/src/index.ts", import.meta.url).pathname

const TEND = /from\s+["']tend["']/g

const RELATIVE = /from\s+["'](\.{1,2}\/[^"']+)["']/g

const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" })

const sourceOf = (from: string, specifier: string): string => {
  const path = join(dirname(from), specifier)
  return /\.[cm]?[jt]s$/.test(path) ? path : `${path}.ts`
}

const urlOf = async (files: Files, path: string): Promise<string> => {
  let script = transpiler.transformSync(new TextDecoder().decode(await files.read(path))).replace(TEND, `from ${JSON.stringify(SDK)}`)
  for (const [written, specifier = ""] of [...script.matchAll(RELATIVE)]) script = script.replace(written, `from ${JSON.stringify(await urlOf(files, sourceOf(path, specifier)))}`)
  return `data:text/javascript;base64,${Buffer.from(script).toString("base64")}`
}

export const filesBuild = (files: Files): Build => async (_code, entries) => {
  const modules = new Map<string, unknown>()
  for (const entry of entries) {
    try {
      modules.set(entry, await import(await urlOf(files, entry)))
    } catch (error) {
      return { kind: "refused", why: `${entry}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  return { kind: "built", modules, notes: [] }
}
