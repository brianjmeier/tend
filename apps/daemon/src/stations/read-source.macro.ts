import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const repositoryRoot = resolve(import.meta.dir, "../../../..")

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
