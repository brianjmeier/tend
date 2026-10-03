import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

import type { TemplateRow } from "./types"

export const ENTRY = "tend.station.ts"
export const VIEW = "tend.view.tsx"

export const wellFormedId = /^[a-z][a-z0-9-]{0,63}$/

const defineStationCall = /\bdefine(?:Station|Station)\b(?:<[^()]*>)?\s*\(\s*\{/

export const identityStartOf = (entrySource: string): number => {
  const call = entrySource.search(defineStationCall)
  if (call !== -1) return call
  const exported = entrySource.lastIndexOf("export default")
  return exported === -1 ? entrySource.length : exported
}

const declaredIdPattern = /\bid:\s*["']([^"'\n]+)["']/
const declaredTitlePattern = /\btitle:\s*["']([^"'\n]+)["']/

export const declaredIdOf = (entrySource: string): string | null =>
  entrySource.slice(identityStartOf(entrySource)).match(declaredIdPattern)?.[1] ?? null

export const declaredTitleOf = (entrySource: string): string | null =>
  entrySource.slice(identityStartOf(entrySource)).match(declaredTitlePattern)?.[1] ?? null

export const descriptionOf = (readme: string): string =>
  readme
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("#")) ?? ""

const readText = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, "utf8")
  } catch {
    return null
  }
}

export const listTemplates = async (templatesRoot: string | null): Promise<TemplateRow[]> => {
  if (templatesRoot === null) return []
  let names: string[]
  try {
    names = await readdir(templatesRoot)
  } catch {
    throw new Error(`The templates root ${templatesRoot} cannot be read.`)
  }
  const rows: TemplateRow[] = []
  for (const name of names.sort()) {
    if (!wellFormedId.test(name)) continue
    const entry = await readText(join(templatesRoot, name, ENTRY))
    if (entry === null) continue
    const readme = (await readText(join(templatesRoot, name, "README.md"))) ?? ""
    rows.push({ id: name, title: declaredTitleOf(entry) ?? name, description: descriptionOf(readme) })
  }
  return rows
}
