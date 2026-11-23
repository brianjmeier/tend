import type { Files } from "../../../../packages/world/src/index"
import { HANDED } from "./placer"

export type Handed = { readonly kind: "none" } | { readonly kind: "handed"; readonly at: string; readonly from: string }

const NONE: Handed = { kind: "none" }

const SLOTS = ["a", "b"]

const said = async (files: Pick<Files, "read">, path: string): Promise<string | null> => files.read(path).then((bytes) => new TextDecoder().decode(bytes), () => null)

export const handedAt = async (files: Pick<Files, "read">, place: string | null): Promise<Handed> => {
  if (place === null) return NONE
  const pointer = await said(files, `${place}/${HANDED}`)
  if (pointer === null) return NONE
  const [slot = "", , ...from] = pointer.replace(/\n$/, "").split("\n")
  return SLOTS.includes(slot) ? { kind: "handed", at: `${place}/${slot}`, from: from.join("\n") } : NONE
}

export const handedFolders = (handed: Handed): readonly string[] => (handed.kind === "handed" ? [handed.at] : [])
