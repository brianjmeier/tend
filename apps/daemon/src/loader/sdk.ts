import type { Files } from "../../../../packages/world/src/index"
import { SDK_CONFIG, sdkDigest } from "../../../pack/src/index"

export type HeldSdk = { readonly kind: "tree"; readonly root: string } | { readonly kind: "carried"; readonly root: string; readonly digest: string }

export type Pointed = { readonly kind: "ready" } | { readonly kind: "refused"; readonly why: string }

export type Point = (folder: string) => Promise<Pointed>

export const POINTER = "tsconfig.json"

export const TEND_WROTE = "// Written by Tend for the SDK it runs. Remove this line to keep this file as yours."

export const pointerText = (root: string): string => `${TEND_WROTE}\n${JSON.stringify({ extends: `${root}/${SDK_CONFIG}`, include: ["toolkits", "roles"] }, null, 2)}\n`

const READY: Pointed = { kind: "ready" }

const decoder = new TextDecoder()

const mismatch = async (files: Files, held: HeldSdk): Promise<string | null> => {
  if (held.kind === "tree") return null
  const found = await sdkDigest(files, held.root).catch(() => null)
  if (found === held.digest) return null
  return `the SDK carried in ${held.root} is not the one this daemon was built with, so your folder is not loaded: a test in it would run against another SDK than the one that loads it`
}

type Found = { readonly kind: "none" } | { readonly kind: "tend's"; readonly text: string } | { readonly kind: "yours" }

const foundAt = async (files: Files, path: string): Promise<Found> => {
  const kind = (await files.kind(path)).kind
  if (kind === "missing") return { kind: "none" }
  if (kind !== "file") return { kind: "yours" }
  const text = decoder.decode(await files.read(path))
  return text.startsWith(`${TEND_WROTE}\n`) ? { kind: "tend's", text } : { kind: "yours" }
}

export const pointsAt =
  (files: Files, held: HeldSdk): Point =>
  async (folder) => {
    if (folder === held.root || folder.startsWith(`${held.root}/`)) return READY
    const why = await mismatch(files, held)
    if (why !== null) return { kind: "refused", why }
    const path = `${folder}/${POINTER}`
    const text = pointerText(held.root)
    const found = await foundAt(files, path)
    if (found.kind === "none" || (found.kind === "tend's" && found.text !== text)) await files.writeAtomic(path, new TextEncoder().encode(text))
    return READY
  }
