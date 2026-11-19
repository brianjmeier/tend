import type { ProgramName } from "../../protocol/src/index"
import { FileError, type World } from "../../world/src/index"
import { sharedTakes, type Credential, type CredentialName, type HomeKind, type LaunchRefusal } from "./index"

export type Home = {
  readonly variable: string
  readonly path: string
  readonly primary: string
  readonly named: boolean
}

export type Prepared = { readonly kind: "home"; readonly home: Home } | { readonly kind: "none" } | LaunchRefusal

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

const listed = async (world: Pick<World, "files">, path: string): Promise<readonly string[]> => {
  try {
    return await world.files.list(path)
  } catch (error) {
    if (error instanceof FileError) return []
    throw error
  }
}

export const accountHome = (homes: string, program: ProgramName, name: CredentialName): string => `${homes}/${program}/${name}`

export const prepareHome = async (kind: HomeKind, program: ProgramName, credential: Credential, homes: string, world: Pick<World, "files" | "env">): Promise<Prepared> => {
  if (credential.kind !== "home") return { kind: "none" }
  const path = accountHome(homes, program, credential.name)
  const declared = world.env.var(kind.variable)
  const named = declared !== null && declared.startsWith("/") ? declared : null
  const personal = world.env.var("HOME")
  const primary = named ?? (personal === null ? null : `${personal}/${kind.under}`)
  if (primary === null) {
    return { kind: "missing", why: `the primary home is not set: the environment carries neither an absolute ${kind.variable} nor HOME` }
  }
  try {
    await world.files.createDirAll(path)
    const held = new Set((await world.files.list(path)).map(nameOf))
    const shared = (await listed(world, primary)).filter((entry) => sharedTakes(kind.shared, nameOf(entry)) && !held.has(nameOf(entry)))
    for (const entry of shared) await world.files.symlink(entry, `${path}/${nameOf(entry)}`)
  } catch (error) {
    if (error instanceof FileError) return { kind: "missing", why: `the account home ${path} could not be made: ${error.message}` }
    throw error
  }
  return { kind: "home", home: { variable: kind.variable, path, primary, named: named !== null } }
}
