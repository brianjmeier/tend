import type { Build } from "../../apps/daemon/src/loader/index"
import type { Files } from "../../packages/world/src/index"

const SDK = new URL("../../packages/tend/src/index.ts", import.meta.url).pathname

const TEND = /from\s+["']tend["']/g

const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" })

const moduleOf = async (text: string): Promise<unknown> => {
  const script = transpiler.transformSync(text).replace(TEND, `from ${JSON.stringify(SDK)}`)
  return import(`data:text/javascript;base64,${Buffer.from(script).toString("base64")}`)
}

export const filesBuild = (files: Files): Build => async (_code, entries) => {
  const modules = new Map<string, unknown>()
  for (const entry of entries) {
    try {
      modules.set(entry, await moduleOf(new TextDecoder().decode(await files.read(entry))))
    } catch (error) {
      return { kind: "refused", why: `${entry}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  return { kind: "built", modules }
}
