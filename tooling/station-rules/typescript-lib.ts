import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import ts from "typescript"
import type { Source } from "./program"

export const readTypeScriptLibs = async (): Promise<readonly Source[]> => {
  const directory = dirname(ts.getDefaultLibFilePath({ target: ts.ScriptTarget.ES2022 }))
  const sources = new Map<string, Source>()
  const pending = ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"]
  while (pending.length > 0) {
    const name = pending.pop()!
    if (sources.has(name)) continue
    const path = join(directory, name)
    const text = await readFile(path, "utf8")
    sources.set(name, { path, text })
    for (const reference of ts.preProcessFile(text).libReferenceDirectives) pending.push(`lib.${reference.fileName}.d.ts`)
  }
  return [...sources.values()]
}
