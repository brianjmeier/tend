import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Env, Files } from "../../../../packages/world/src/index"
import type { Hosted } from "../tendies/index"
import type { Launch } from "./index"

const NO_SHELL = "This daemon's environment names no SHELL, so it opens no terminal."

export type LoginShellOptions = {
  readonly env: Env
  readonly files: Pick<Files, "createDirAll">
  readonly hosting: (tendy: TendyId) => Hosted
  readonly folderOf: (tendy: TendyId) => string
}

export const loginShell =
  ({ env, files, hosting, folderOf }: LoginShellOptions): ((tendy: TendyId) => Promise<Launch>) =>
  async (tendy) => {
    const shell = env.var("SHELL")
    if (shell === null || shell === "") return { kind: "refused", why: NO_SHELL }
    const read = hosting(tendy)
    if (read.kind !== "hosting") return { kind: "refused", why: read.refusal.kind.kind === "gone" ? `${read.refusal.why}, so it has no terminal.` : read.refusal.why }
    const folder = folderOf(tendy)
    await files.createDirAll(folder)
    const vars = Object.entries({ ...env.vars(), TERM: "xterm-256color" })
    return { kind: "launch", command: { program: shell, args: ["-l"], cwd: folder, env: vars, stdin: new Uint8Array() } }
  }
