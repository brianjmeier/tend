import type { Files } from "../../../../packages/world/src/index"
import { sdkDigest } from "../../../pack/src/index"

export type HeldSdk = { readonly kind: "tree"; readonly root: string } | { readonly kind: "carried"; readonly root: string; readonly digest: string }

export type Pointed = { readonly kind: "ready" } | { readonly kind: "refused"; readonly why: string }

export type Point = (folder: string) => Promise<Pointed>

export const MACHINE_PART = ".tend"

export const POINTER_TEXT = `${JSON.stringify({ extends: `./${MACHINE_PART}/sdk/tsconfig.json`, include: ["toolkits", "roles"] }, null, 2)}\n`

const IGNORED = "*\n"

const READY: Pointed = { kind: "ready" }

const decoder = new TextDecoder()

const encoder = new TextEncoder()

const mismatch = async (files: Files, held: HeldSdk): Promise<string | null> => {
  if (held.kind === "tree") return null
  const found = await sdkDigest(files, held.root).catch(() => null)
  if (found === held.digest) return null
  return `the SDK carried in ${held.root} is not the one this daemon was built with, so your folder is not loaded: a test in it would run against another SDK than the one that loads it`
}

const linked = async (files: Files, link: string, root: string): Promise<void> => {
  const found = await files.kind(link)
  if (found.kind === "symlink" && found.to === root) return
  const next = `${link}.next`
  await files.remove(next)
  await files.symlink(root, next)
  await files.rename(next, link)
}

const ignored = async (files: Files, path: string): Promise<void> => {
  const there = (await files.kind(path)).kind === "file" ? decoder.decode(await files.read(path)) : null
  if (there !== IGNORED) await files.writeAtomic(path, encoder.encode(IGNORED))
}

const pointer = async (files: Files, part: string, path: string): Promise<void> => {
  if ((await files.kind(path)).kind !== "missing") return
  const made = `${part}/tsconfig.json.new`
  await files.writeAtomic(made, encoder.encode(POINTER_TEXT))
  if ((await files.placeNew(made, path)).kind === "taken") await files.remove(made)
}

export const pointsAt =
  (files: Files, held: HeldSdk): Point =>
  async (folder) => {
    if (folder === held.root || folder.startsWith(`${held.root}/`)) return READY
    const why = await mismatch(files, held)
    if (why !== null) return { kind: "refused", why }
    const part = `${folder}/${MACHINE_PART}`
    await linked(files, `${part}/sdk`, held.root)
    await ignored(files, `${part}/.gitignore`)
    await pointer(files, part, `${folder}/tsconfig.json`)
    return READY
  }
