/**
 * Templates are directories: every subdirectory of the templates root that
 * holds a `tend.context.ts` is one. The shipped `examples/contexts` is the
 * obvious root; your own contexts directory is another. Nothing is
 * registered — a template is a context you could copy by hand.
 */
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

import type { TemplateRow } from "./types"

export const ENTRY = "tend.context.ts"
export const VIEW = "tend.view.tsx"

/** A context id as `defineContext` accepts it, kept to the lowercase
 *  hyphenated form the shipped templates use. */
export const wellFormedId = /^[a-z][a-z0-9-]{0,63}$/

/**
 * Where the context's own identity starts: the object handed to
 * `defineContext({ id, title, … })` — the call itself, wherever the entry
 * makes it (at its default export, or inside a function the export
 * calls) — or, without one, the value it default-exports. A card word or
 * an action earlier in the file is not the context's title, so both
 * readers and the rewrite look only from here on; an entry with neither
 * declares nothing.
 */
const defineContextCall = /\bdefine(?:Station|Context)\b(?:<[^()]*>)?\s*\(\s*\{/

export const identityStartOf = (entrySource: string): number => {
  const call = entrySource.search(defineContextCall)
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

/** The first prose line of a README after its heading, or "". */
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
