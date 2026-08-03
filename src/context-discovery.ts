/**
 * Discovery and the fingerprint (§6): which directories are contexts, and
 * has one changed.
 *
 * Contexts are the direct child directories of the contexts root holding a
 * `tend.context.ts` — one level deep, sorted by name, which is the stable
 * discovery order the canvas keeps. Dot-names and `.bak` names sit out at
 * every level: a dot-file or `.bak` file is skipped, a dot-directory or
 * `.bak` directory is skipped whole.
 *
 * The fingerprint is a content hash of every file in the directory — every
 * *file*, not every source file: a context's behavior can read its own
 * notes, and a changed input is a changed context. Two fingerprints come
 * out of one walk: `whole` (every file) answers "did anything change", and
 * `activation` (the entry's Bun-resolved import graph) answers "does the
 * change reach the context itself" — a view and the helpers only it imports
 * rebundle without reactivating the context. A side-effect import is still
 * an edge; Bun's own graph is the authority, the same resolver activation
 * builds with.
 *
 * Reading every byte several times a second for an answer that is almost
 * always "no" would be rude, so each file is stamped with `mtimeNs` + size
 * and its content hash cached against that stamp — nanoseconds, not
 * milliseconds, because a formatter can write twice inside a millisecond
 * and the filesystem stores the nanoseconds anyway (salvaged from the
 * archive, which measured it).
 */

import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { join, relative } from "node:path"

export const CONTEXT_ENTRY_FILENAME = "tend.context.ts"
export const CONTEXT_VIEW_FILENAME = "tend.view.tsx"

const sitsOut = (name: string): boolean =>
  name.startsWith(".") || name.toLowerCase().endsWith(".bak")

export type DiscoveredContextDirectory = {
  /** The directory's own name — never an identity, sometimes a title. */
  name: string
  /** Absolute path. */
  directory: string
  /** Absolute path of the `tend.context.ts` entry. */
  entryPath: string
}

/** The direct child directories holding an entry, sorted by name. */
export const discoverContextDirectories = async (
  contextsRoot: string,
): Promise<DiscoveredContextDirectory[]> => {
  let entries
  try {
    entries = await readdir(contextsRoot, { withFileTypes: true })
  } catch (error) {
    /* No root yet is no contexts yet — first boot, nothing written. Only
       "not there" gets that grace: a permissions or I/O failure must not
       read as an empty canvas that quietly dismantles every region — it
       throws, and the reconcile dies where the probe can see it. */
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return []
    throw error
  }
  const found: DiscoveredContextDirectory[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || sitsOut(entry.name)) continue
    const directory = join(contextsRoot, entry.name)
    const entryPath = join(directory, CONTEXT_ENTRY_FILENAME)
    const holdsEntry = await stat(entryPath).then(
      (stats) => stats.isFile(),
      () => false,
    )
    if (holdsEntry) {
      found.push({ name: entry.name, directory, entryPath })
    }
  }
  found.sort((left, right) => left.name.localeCompare(right.name))
  return found
}

export type DirectoryFingerprint = {
  /** Every participating file — "did anything change". */
  whole: string
  /** The entry's resolved runtime graph — "does it reach the context". */
  activation: string
}

export type DirectoryFingerprinter = (
  directory: string,
) => Promise<DirectoryFingerprint>

export const makeDirectoryFingerprinter = (): DirectoryFingerprinter => {
  /** file path → its stamp and the content hash that stamp vouches for */
  const cache = new Map<string, { stamp: string; hash: string }>()
  const graphCache = new Map<string, { whole: string; activation: string }>()

  return async (directory) => {
    const files: string[] = []
    const visit = async (current: string): Promise<void> => {
      const entries = await readdir(current, { withFileTypes: true })
      entries.sort((left, right) => left.name.localeCompare(right.name))
      for (const entry of entries) {
        if (sitsOut(entry.name)) continue
        const path = join(current, entry.name)
        if (entry.isDirectory()) {
          await visit(path)
        } else if (entry.isFile()) {
          files.push(path)
        }
      }
    }
    await visit(directory)

    const hashes: Array<readonly [string, string]> = []
    for (const path of files) {
      /* A file that vanishes between the readdir and here is an editor
         mid-save, not an error: the walk answers what it saw, and the next
         pass sees the settled directory. Only "vanished" gets that grace —
         an unreadable file is a real failure and speaks. */
      let stamp: string
      try {
        const { mtimeNs, size } = await stat(path, { bigint: true })
        stamp = `${mtimeNs}:${size}`
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue
        throw error
      }
      const cached = cache.get(path)
      if (cached?.stamp === stamp) {
        hashes.push([relative(directory, path), cached.hash])
        continue
      }
      let bytes: Uint8Array
      try {
        bytes = await readFile(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue
        throw error
      }
      const hash = String(Bun.hash(bytes))
      cache.set(path, { stamp, hash })
      hashes.push([relative(directory, path), hash])
    }

    const whole = String(Bun.hash(JSON.stringify(hashes)))
    const cachedGraph = graphCache.get(directory)
    if (cachedGraph?.whole === whole) {
      return { whole, activation: cachedGraph.activation }
    }

    const entryGraph = new Set<string>()
    /* Bun canonicalizes symlinked temp roots (`/var` → `/private/var`) before
       plugin callbacks. Compare canonical paths so the entry cannot look as
       though it lives outside its own directory. */
    const canonicalDirectory = await realpath(directory)
    const graphPlugin: Bun.BunPlugin = {
      name: "tend-context-entry-graph",
      setup(build) {
        /* These are synthesized by the real context build. Keeping them
           external here lets Bun continue through every relative edge. */
        build.onResolve({ filter: /^tend(?:\/terminals)?$/ }, ({ path }) => ({
          path,
          external: true,
        }))
        build.onLoad({ filter: /.*/ }, ({ path }) => {
          const name = relative(canonicalDirectory, path)
          if (name !== "" && name !== ".." && !name.startsWith("../")) {
            entryGraph.add(name)
          }
        })
      },
    }
    /* A broken graph is still a graph worth fingerprinting: Bun calls
       onLoad for every file it reached before naming the build failure.
       The hosting evaluator owns the speakable failure itself. */
    await Bun.build({
      entrypoints: [join(directory, CONTEXT_ENTRY_FILENAME)],
      format: "esm",
      packages: "bundle",
      plugins: [graphPlugin],
      splitting: false,
      sourcemap: "none",
      target: "bun",
      throw: false,
    }).catch(() => undefined)
    const activation = String(
      Bun.hash(
        JSON.stringify(hashes.filter(([name]) => entryGraph.has(name))),
      ),
    )
    graphCache.set(directory, { whole, activation })
    return { whole, activation }
  }
}
