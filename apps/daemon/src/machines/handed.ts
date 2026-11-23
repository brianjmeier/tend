import type { Files } from "../../../../packages/world/src/index"
import { PLACED } from "./placer"

export type Handed = { readonly kind: "none" } | { readonly kind: "handed"; readonly at: string }

const NONE: Handed = { kind: "none" }

export const handedAt = async (files: Pick<Files, "kind">, place: string | null): Promise<Handed> => {
  if (place === null) return NONE
  const marked = await files.kind(`${place}/${PLACED}`).then((found) => found.kind === "file", () => false)
  return marked ? { kind: "handed", at: place } : NONE
}

export const handedFolders = (handed: Handed): readonly string[] => (handed.kind === "handed" ? [handed.at] : [])
