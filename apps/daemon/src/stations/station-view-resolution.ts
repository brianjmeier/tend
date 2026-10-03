import { stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { CARRIED_UI_DIRECTORY, SHARED_UI_ALIAS } from "../../../../packages/protocol/src/station-view-surface"

export const sharedUiRootFor = (stationDirectory: string): string =>
  resolve(stationDirectory, "..", "..", "ui")

const isFile = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

export const sharedUiProbeRootsFor = (
  stationDirectory: string,
): readonly string[] => [
  join(stationDirectory, CARRIED_UI_DIRECTORY),
  sharedUiRootFor(stationDirectory),
]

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
