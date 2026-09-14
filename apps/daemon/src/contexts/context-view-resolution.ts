/** Shared component resolution for context discovery, view bundles, and styles. */
import { stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { CARRIED_UI_DIRECTORY, SHARED_UI_ALIAS } from "../../../../packages/protocol/src/context-view-surface"

/**
 * Where a context's shared components live: the `ui` directory beside the
 * contexts root. A context directory is one level under that root, so the
 * rule is one derivation everywhere — discovery, hosting, and the editor
 * types all agree by construction.
 *
 * The derivation takes the **logical** context directory, the path the board
 * addresses, never its realpath: a context directory that is a symlink still
 * belongs to the contexts root it is linked into, and canonicalizing first
 * would send discovery to a `ui` directory beside the link's target while the
 * view built against the one beside the root.
 */
export const sharedUiRootFor = (contextDirectory: string): string =>
  resolve(contextDirectory, "..", "..", "ui")

const isFile = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/** The probe order for a context's shared components: the carried copy a
 *  transfer materialized inside the tree first, then the authored root
 *  beside the contexts directory. */
export const sharedUiProbeRootsFor = (
  contextDirectory: string,
): readonly string[] => [
  join(contextDirectory, CARRIED_UI_DIRECTORY),
  sharedUiRootFor(contextDirectory),
]

/**
 * Resolves one `@ui/…` specifier to a real file under the first probe root
 * that holds it, or throws the speakable sentence the build surfaces. The
 * alias accepts plain descending paths only — no `..`, no absolute
 * segments — so a view can never alias its way out of the shared directory.
 */
export const resolveSharedUiModule = async (
  specifier: string,
  probeRoots: readonly string[],
): Promise<string> => {
  const rest = specifier.slice(SHARED_UI_ALIAS.length)
  const segments = rest.split("/")
  if (
    rest.length === 0 ||
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new Error(
      `"${specifier}" is not a shared component path — the alias takes a plain path inside the shared ui directory, like "@ui/button".`,
    )
  }
  for (const root of probeRoots) {
    const base = join(root, ...segments)
    for (const candidate of [
      base,
      `${base}.tsx`,
      `${base}.ts`,
      join(base, "index.tsx"),
      join(base, "index.ts"),
    ]) {
      if (await isFile(candidate)) return candidate
    }
  }
  const authored = probeRoots[probeRoots.length - 1] ?? "the shared ui directory"
  throw new Error(
    `The view imports "${specifier}", but ${join(
      authored,
      ...segments,
    )}.tsx (or .ts) does not exist in the shared ui directory.`,
  )
}
