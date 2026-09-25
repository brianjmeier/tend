/**
 * The cheap half of the editor contract: whether an install should run and
 * what to say about it. Split from `install-context-types.ts` because that
 * module imports the TypeScript compiler to emit declarations, and the
 * daemon — whose boot asks only "should I?" — must not carry the compiler:
 * the Linux daemon bundle is bounded at 2 MiB (`tooling/build/sidecar-artifacts.ts`)
 * and the ratchet refuses the build that forgets this. The emit itself runs
 * in a child process with the repo's own bun.
 */

import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

export const repositoryRoot = resolve(import.meta.dir, "../../../..")

/** The served modules (§12), each named by its entry source. */
export const SERVED_MODULE_ENTRIES: Readonly<Record<string, string>> =
  Object.freeze({
    tend: "packages/tend/src/index.ts",
    "tend/terminals": "packages/tend/src/terminals.ts",
    "tend/agents": "packages/tend/src/agents.ts",
    "tend/settings": "packages/tend/src/settings-values.ts",
    "tend/kit": "packages/kit/src/index.ts",
    /* Served as real source, not declarations: your tests import it under
       bun, so the mapped file must run — see `installContextTypes`. */
    "tend/testing": "packages/tend/src/testing.ts",
  })

/** The declarations context code and `tend/ui` lean on, copied from the repo's own. */
export const VENDORED_TYPE_PACKAGES: ReadonlyArray<{
  readonly name: string
  readonly directory: string
}> = Object.freeze([
  { name: "react", directory: "node_modules/@types/react" },
  { name: "react-dom", directory: "node_modules/@types/react-dom" },
  { name: "csstype", directory: "node_modules/csstype" },
  { name: "node", directory: "node_modules/@types/node" },
  { name: "undici-types", directory: "node_modules/undici-types" },
])

/** The installed contract belongs to this build, not to an older daemon. */
export const installedByPath = (configDirectory: string): string =>
  join(configDirectory, "types", ".installed-by")

/** One wording for one action, wherever it is reported from. */
export const installedContextTypesSentence = (
  configDirectory: string,
): string => `Context types installed at ${join(configDirectory, "types")}.`

/* A bundled daemon has neither these sources nor their declaration packages.
   Checking before emission keeps that ordinary installed shape quiet and fast. */
const missingRepositoryInputs = (): string[] =>
  [
    ...Object.values(SERVED_MODULE_ENTRIES),
    ...VENDORED_TYPE_PACKAGES.map(({ directory }) => directory),
  ].filter((entry) => !existsSync(join(repositoryRoot, entry)))

/**
 * Why an install should not run — or `null` when it should. The check is a
 * handful of stats, cheap enough for every boot; the emission it guards
 * costs seconds, so a caller that must not stall can hand the install
 * itself to a child process.
 */
export const contextTypesInstallSkipReason = (
  configDirectory: string,
): string | null => {
  const missing = missingRepositoryInputs()
  if (missing.length > 0) {
    return `Context types skipped: the Tend repository environment is missing ${missing.join(", ")}.`
  }
  const stampPath = installedByPath(configDirectory)
  if (
    existsSync(stampPath) &&
    readFileSync(stampPath, "utf8") === TEND_BUILD_ID
  ) {
    return `Context types are already current at ${join(configDirectory, "types")}.`
  }
  return null
}
