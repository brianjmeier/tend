import { lstat, readdir, readFile, readlink, stat } from "node:fs/promises"
import { dirname, relative, resolve } from "node:path"
import type { DirectoryLink, Source } from "./reads"
import { readTypeScriptLibs } from "./typescript-lib"

export const loadStationSources = async (root: string, station: string) => {
  const sources: Source[] = []
  const links: DirectoryLink[] = []
  const visit = async (directory: string): Promise<void> => {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === "node_modules" || /\.test\./.test(entry.name)) continue
      const path = resolve(directory, entry.name)
      if (entry.isSymbolicLink()) {
        if ((await lstat(path)).isSymbolicLink() && (await stat(path)).isDirectory()) {
          const target = resolve(dirname(path), await readlink(path))
          links.push({ from: relative(root, path), to: relative(root, target) })
        }
      } else if (entry.isDirectory()) await visit(path)
      else if (/\.(ts|tsx)$/.test(entry.name)) sources.push({ path: relative(root, path), text: await readFile(path, "utf8") })
    }
  }
  await visit(resolve(root, "examples/stations"))
  const directory = relative(root, resolve(root, station))
  const entries = sources.filter(({ path }) => path.startsWith(`${directory}/`) && !path.endsWith("/rules.reads.ts")).map(({ path }) => path)
  if (entries.length === 0) throw new Error(`No station sources: ${station}`)
  return { sources, links, entries, libs: await readTypeScriptLibs() }
}
