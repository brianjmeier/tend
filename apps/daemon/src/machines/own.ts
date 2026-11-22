import { folderArchiveCommand } from "../../../pack/src/index"
import { handedOn, outputWords, succeeded, thrownWords, type World } from "../../../../packages/world/src/index"
import { codeFilesIn } from "../loader/index"

export const OWN_FLAG = "--own"

export type OwnPacked =
  | { readonly kind: "none" }
  | { readonly kind: "packed"; readonly folder: string; readonly bytes: Uint8Array; readonly sha256: string }
  | { readonly kind: "refused"; readonly folder: string; readonly why: string }

export type Own = (signal: AbortSignal) => Promise<OwnPacked>

const sha256Of = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const packed = async (world: Pick<World, "files" | "processes" | "env">, folder: string, signal: AbortSignal): Promise<OwnPacked> => {
  const code = (await codeFilesIn(world.files, folder)).map((path) => path.slice(folder.length + 1))
  const output = await world.processes.run({ ...folderArchiveCommand(folder, code), env: handedOn(world.env, ["PATH"]) }, signal)
  if (!succeeded(output)) return { kind: "refused", folder, why: `your folder ${folder} was not packed for another machine: ${outputWords(output)}` }
  return { kind: "packed", folder, bytes: output.stdout, sha256: sha256Of(output.stdout) }
}

export const ownPacked = (world: Pick<World, "files" | "processes" | "env">, folders: () => readonly string[]): Own => async (signal) => {
  const [folder] = folders()
  if (folder === undefined) return { kind: "none" }
  try {
    return await packed(world, folder, signal)
  } catch (error) {
    if (signal.aborted) throw error
    return { kind: "refused", folder, why: `your folder ${folder} was not packed for another machine: ${thrownWords(error)}` }
  }
}
