import type { Files } from "../../packages/world/src/index"
import { realWorld } from "../../packages/world/src/real"

export const USAGE = "bun tooling/release/requests-beside.ts <absolute old source folder> <absolute file to write>"

export const BEFORE = `${import.meta.dir}/requests-before.ts`

export const sourceRequests = (source: string): string => `${source}/tooling/release/requests.ts`

export const requestsOf = async (files: Pick<Files, "kind">, source: string): Promise<string> => ((await files.kind(sourceRequests(source))).kind === "file" ? sourceRequests(source) : BEFORE)

if (import.meta.main) {
  const [source, to, ...rest] = process.argv.slice(2)
  if (source === undefined || to === undefined || rest.length > 0) {
    console.error(USAGE)
    process.exit(2)
  }
  const files = realWorld().files
  await files.writeAtomic(to, await files.read(await requestsOf(files, source)))
}
