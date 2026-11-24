import type { Json } from "../../../../packages/protocol/src/index"
import type { Store, Written } from "../../../../packages/tend/src/tend"
import { hexOf } from "../../../../packages/world/src/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"

const SEGMENT = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/
const ENCODED = "x.0"

const unhex = (text: string): string => new TextDecoder().decode(Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)))

const segment = (text: string): string => (SEGMENT.test(text) && !text.includes("..") && !text.startsWith("x.") ? text : `${ENCODED}${hexOf(new TextEncoder().encode(text))}`)

export const unsegment = (text: string): string => (text.startsWith(ENCODED) ? unhex(text.slice(ENCODED.length)) : text)

export const partKeyIn = (path: readonly string[]): PartKey | null => {
  const found = parsePartKey(path.map(segment).join("/"))
  return typeof found === "string" ? found : null
}

export const partKey = (path: readonly string[]): PartKey => {
  const found = partKeyIn(path)
  if (found === null) throw new Error(`${path.join(" / ")} is too long to keep on the state document`)
  return found
}

const WRITTEN: Written = { kind: "written" }

export const storeOver = (writer: Writer, scope: readonly string[]): Store => {
  const prefix = `${scope.map(segment).join("/")}/`
  const keyOf = (key: string): PartKey => partKey([...scope, key])
  const commit = async (key: string, change: (now: Json | null) => Json | null): Promise<Written> => {
    const part = keyOf(key)
    await writer.commit((doc) => new Map([[part, change(doc.part(part))]]))
    return WRITTEN
  }
  return {
    get: async (key) => writer.doc().part(keyOf(key)),
    keys: async () =>
      writer
        .doc()
        .keys()
        .filter((part) => part.startsWith(prefix) && !part.slice(prefix.length).includes("/"))
        .map((part) => unsegment(part.slice(prefix.length)))
        .sort(),
    put: (key, value) => commit(key, () => value),
    remove: (key) => commit(key, () => null),
    update: (key, change) => commit(key, change),
  }
}
