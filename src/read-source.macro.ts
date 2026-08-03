/**
 * Why a macro: the daemon ships as a compiled sidecar with no repository
 * beside it, and the §9 deal hands users full source. Callers import this
 * file `with { type: "macro" }`, so Bun runs the call at build time and
 * inlines its return value — the binary carries the file's text instead of
 * a path into a checkout that is not there at runtime.
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const repositoryRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..")

export type EmbeddedRepositorySource = {
  readonly file: string
  readonly source: string
}

export const readRepositorySource = (
  relativePath: string,
): EmbeddedRepositorySource => ({
  file: relativePath,
  source: readFileSync(resolve(repositoryRoot, relativePath), "utf8"),
})
