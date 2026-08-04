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
 * Content identity comes only from bytes. Metadata can be restored or
 * preserved across a real rewrite, so every discovery pass reads every
 * participating file rather than treating size/mtime as proof.
 */

import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { join, relative } from "node:path"

import { CONTEXT_VIEW_MODULES } from "./context-view-surface"

export const CONTEXT_ENTRY_FILENAME = "tend.context.ts"
export const CONTEXT_VIEW_FILENAME = "tend.view.tsx"

const sitsOut = (name: string): boolean =>
  name.startsWith(".") || name.toLowerCase().endsWith(".bak")

const isMissingOrLinkCycle = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === "ENOENT" || code === "ELOOP"
}

/** Fingerprints cross machines and platforms, so path identity always wears
 * POSIX separators even when Bun reports a native Windows path. */
const stablePath = (path: string): string => path.replaceAll("\\", "/")

/** The logical identity stored in the whole-tree fingerprint. Exported only
 * for the platform-independent separator contract test. */
export const wholeTreePathIdentity = (path: string): string => stablePath(path)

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
  return async (directory) => {
    const files: Array<{ logicalPath: string; realPath: string }> = []
    const visit = async (
      current: string,
      ancestors: ReadonlySet<string>,
    ): Promise<void> => {
      let canonicalCurrent: string
      try {
        canonicalCurrent = await realpath(current)
      } catch (error) {
        if (isMissingOrLinkCycle(error)) return
        throw error
      }
      /* Symbolic-link cycles end on their current ancestry. Distinct sibling
         aliases still expand independently: each logical directory path is
         whole-version input even when both select the same physical bytes. */
      if (ancestors.has(canonicalCurrent)) return
      const nextAncestors = new Set(ancestors)
      nextAncestors.add(canonicalCurrent)
      const entries = await readdir(current, { withFileTypes: true })
      entries.sort((left, right) => left.name.localeCompare(right.name))
      for (const entry of entries) {
        if (sitsOut(entry.name)) continue
        const path = join(current, entry.name)
        let stats
        try {
          /* `stat`, deliberately: a symlink is judged by its target. */
          stats = await stat(path)
        } catch (error) {
          /* A dangling link is absent input. If source imports it, Bun's
             build owns the speakable failure on the ordinary build path. */
          if (isMissingOrLinkCycle(error)) continue
          throw error
        }
        if (stats.isDirectory()) {
          await visit(path, nextAncestors)
        } else if (stats.isFile()) {
          try {
            files.push({ logicalPath: path, realPath: await realpath(path) })
          } catch (error) {
            if (isMissingOrLinkCycle(error)) continue
            throw error
          }
        }
      }
    }
    await visit(directory, new Set())

    const hashes: Array<readonly [string, string, string]> = []
    for (const file of files) {
      /* A file that vanishes between the readdir and here is an editor
         mid-save, not an error: the walk answers what it saw, and the next
         pass sees the settled directory. Only "vanished" gets that grace —
         an unreadable file is a real failure and speaks. */
      let bytes: Uint8Array
      try {
        bytes = await readFile(file.realPath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue
        throw error
      }
      const hash = String(Bun.hash(bytes))
      hashes.push([
        wholeTreePathIdentity(relative(directory, file.logicalPath)),
        hash,
        file.realPath,
      ])
    }

    type CollectedGraph = {
      readonly loadedPaths: ReadonlySet<string>
      readonly edges: ReadonlyArray<{
        readonly importer: string
        readonly specifier: string
        readonly kind: Bun.ImportKind
      }>
    }
    const collectGraph = async (
      entryPath: string,
      externalSpecifiers: ReadonlySet<string>,
      name: string,
      target: "bun" | "browser",
    ): Promise<CollectedGraph> => {
      const loadedPaths = new Set<string>()
      const edges: Array<{
        readonly importer: string
        readonly specifier: string
        readonly kind: Bun.ImportKind
      }> = []
      /* `onLoad` names the physical modules Bun loaded; `onResolve` preserves
         the logical edges that reached them. Both are required: physical paths
         alone collapse two aliases of one target, while syntactic imports alone
         cannot prove which bytes Bun actually selected. */
      const graphPlugin: Bun.BunPlugin = {
        name,
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.importer.length > 0) {
              edges.push({
                importer: args.importer,
                specifier: args.path,
                kind: args.kind,
              })
            }
            /* Runtime-provided modules are synthesized by the actual build.
               Keeping them external here lets Bun follow every file edge
               without inventing a second resolver contract. */
            if (externalSpecifiers.has(args.path)) {
              return { path: args.path, external: true }
            }
            return undefined
          })
          build.onLoad({ filter: /.*/ }, ({ path }) => {
            loadedPaths.add(path)
          })
        },
      }
      /* A broken graph is still a graph worth fingerprinting: Bun calls
         onLoad for every file it reached before naming the build failure.
         The hosting evaluator or view builder owns the speakable failure. */
      await Bun.build({
        entrypoints: [entryPath],
        format: "esm",
        packages: "bundle",
        plugins: [graphPlugin],
        splitting: false,
        sourcemap: "none",
        target,
        throw: false,
      }).catch(() => undefined)
      return { loadedPaths, edges }
    }

    const entryPath = join(directory, CONTEXT_ENTRY_FILENAME)
    const entryGraph = await collectGraph(
      entryPath,
      new Set(["tend", "tend/terminals"]),
      "tend-context-entry-graph",
      "bun",
    )
    const viewPath = join(directory, CONTEXT_VIEW_FILENAME)
    let viewGraph: CollectedGraph | undefined
    try {
      if ((await stat(viewPath)).isFile()) {
        viewGraph = await collectGraph(
          viewPath,
          new Set(Object.keys(CONTEXT_VIEW_MODULES)),
          "tend-context-view-graph",
          "browser",
        )
      }
    } catch (error) {
      if (!isMissingOrLinkCycle(error)) throw error
    }

    const canonicalDirectory = await realpath(directory)
    const canonicalEntry = await realpath(entryPath)
    const hashByRealPath = new Map<string, string>()
    for (const [, hash, realPath] of hashes) hashByRealPath.set(realPath, hash)
    const hashRealPath = async (path: string): Promise<string | undefined> => {
      const cached = hashByRealPath.get(path)
      if (cached !== undefined) return cached
      try {
        const hash = String(Bun.hash(await readFile(path)))
        hashByRealPath.set(path, hash)
        return hash
      } catch (error) {
        if (isMissingOrLinkCycle(error)) return undefined
        throw error
      }
    }
    const targetIdentity = (path: string): string =>
      stablePath(relative(canonicalDirectory, path))
    const edgeIdentity = (edge: {
      readonly importer: string
      readonly specifier: string
      readonly kind: Bun.ImportKind
    }): string =>
      `${targetIdentity(edge.importer)}\u0000${edge.kind}:${stablePath(edge.specifier)}`

    type ResolvedGraph = {
      readonly loadedRealPaths: ReadonlySet<string>
      readonly edges: ReadonlyArray<{
        readonly importer: string
        readonly specifier: string
        readonly kind: Bun.ImportKind
      }>
    }
    const resolveGraph = async (graph: CollectedGraph): Promise<ResolvedGraph> => {
      const loadedRealPaths = new Set<string>()
      for (const graphPath of graph.loadedPaths) {
        try {
          loadedRealPaths.add(await realpath(graphPath))
        } catch (error) {
          if (!isMissingOrLinkCycle(error)) throw error
        }
      }
      const edgeByIdentity = new Map<
        string,
        {
          readonly importer: string
          readonly specifier: string
          readonly kind: Bun.ImportKind
        }
      >()
      for (const edge of graph.edges) {
        let importer: string
        try {
          importer = await realpath(edge.importer)
        } catch (error) {
          if (isMissingOrLinkCycle(error)) continue
          throw error
        }
        /* An edge belongs only when its importer was part of this exact
           target build. Its target bytes come from onLoad's actual paths;
           never ask the runtime-default resolver to second-guess a browser
           conditional export or browser-field replacement. */
        if (!loadedRealPaths.has(importer)) continue
        const resolved = {
          importer,
          specifier: edge.specifier,
          kind: edge.kind,
        }
        edgeByIdentity.set(JSON.stringify(resolved), resolved)
      }
      const edges = [...edgeByIdentity.values()]
      edges.sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      )
      return { loadedRealPaths, edges }
    }

    const resolvedEntryGraph = await resolveGraph(entryGraph)
    const resolvedViewGraph =
      viewGraph === undefined ? undefined : await resolveGraph(viewGraph)
    const activationHashes: Array<readonly [string, string, string]> = []
    const entryWholeHashes: Array<readonly [string, string]> = []
    const viewWholeHashes: Array<readonly [string, string]> = []
    const recordGraph = async (
      graph: ResolvedGraph,
      prefix: "entry" | "view",
      record: (
        logicalIdentity: string,
        physicalIdentity: string,
        hash: string,
      ) => void,
    ): Promise<void> => {
      for (const path of [...graph.loadedRealPaths].sort((left, right) =>
        left.localeCompare(right),
      )) {
        const hash = await hashRealPath(path)
        if (hash === undefined) continue
        const physicalIdentity = targetIdentity(path)
        record(`${prefix}\u0000module\u0000${physicalIdentity}`, physicalIdentity, hash)
      }
      for (const edge of graph.edges) {
        const identity = `${prefix}\u0000edge\u0000${edgeIdentity(edge)}`
        /* Edge identity carries no file bytes of its own. Its empty hash is
           deliberate: onLoad's module records above are the exact target's
           bytes, while this preserves aliases, import kinds, and cycles. */
        record(identity, "", "")
      }
    }
    if (resolvedEntryGraph.loadedRealPaths.has(canonicalEntry)) {
      await recordGraph(
        resolvedEntryGraph,
        "entry",
        (logicalIdentity, physicalIdentity, hash) => {
          activationHashes.push([logicalIdentity, physicalIdentity, hash])
          entryWholeHashes.push([
            `entry\u0000${logicalIdentity}\u0000${physicalIdentity}`,
            hash,
          ])
        },
      )
    }
    if (resolvedViewGraph !== undefined) {
      const canonicalView = await realpath(viewPath)
      if (resolvedViewGraph.loadedRealPaths.has(canonicalView)) {
        await recordGraph(
          resolvedViewGraph,
          "view",
          (logicalIdentity, physicalIdentity, hash) => {
            viewWholeHashes.push([
              `view\u0000${logicalIdentity}\u0000${physicalIdentity}`,
              hash,
            ])
          },
        )
      }
    }
    activationHashes.sort((left, right) =>
      JSON.stringify(left).localeCompare(JSON.stringify(right)),
    )
    entryWholeHashes.sort(([left], [right]) => left.localeCompare(right))
    viewWholeHashes.sort(([left], [right]) => left.localeCompare(right))
    const wholeHashes: Array<readonly [string, string]> = [
      ...hashes.map(([name, hash]) => [name, hash] as const),
      ...entryWholeHashes,
      ...viewWholeHashes,
    ]
    wholeHashes.sort(([left], [right]) => left.localeCompare(right))
    const whole = String(Bun.hash(JSON.stringify(wholeHashes)))
    const activation = String(
      Bun.hash(JSON.stringify(activationHashes)),
    )
    return { whole, activation }
  }
}
