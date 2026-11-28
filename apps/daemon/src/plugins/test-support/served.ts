import type { Files } from "../../../../../packages/world/src/index"
import type { Serving } from "../index"

const DEFAULT = /^export default (\S+)$/

const idsUnder = async (files: Files, at: string): Promise<readonly string[]> => {
  const kind = (await files.kind(at)).kind
  if (kind === "folder") return (await Promise.all((await files.list(at)).map((child) => idsUnder(files, child)))).flat()
  if (kind !== "file") return []
  const read = DEFAULT.exec(new TextDecoder().decode(await files.read(at)))
  return read === null ? [] : [read[1]!]
}

const once = (ids: readonly string[]): readonly string[] => ids.filter((id) => ids.indexOf(id) === ids.lastIndexOf(id)).sort()

export const servedIn =
  (files: Files) =>
  async (folder: string): Promise<Serving> => {
    const [toolkits, roles] = [`${folder}/toolkits`, `${folder}/roles`]
    if ((await files.kind(toolkits)).kind !== "folder" && (await files.kind(roles)).kind !== "folder") return { kind: "refused", why: `${folder} holds neither toolkits/ nor roles/` }
    return { kind: "served", toolkits: once(await idsUnder(files, toolkits)), roles: once(await idsUnder(files, roles)) }
  }
