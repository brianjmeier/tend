/** Build-time-only reader for source artifacts carried by compiled sidecars. */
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
