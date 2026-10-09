import { realpathSync, statSync } from "node:fs"
import { dirname, isAbsolute } from "node:path"
import { bunVersionRefusal } from "../../bun-version"

export const labBunRuntime = (): { executable: string; path: string } => {
  if (typeof Bun === "undefined") throw new Error("The lab needs Bun to run.")
  const refusal = bunVersionRefusal(Bun.version)
  if (refusal !== undefined) throw new Error(refusal)
  const executable = realpathSync(process.execPath)
  const file = statSync(executable)
  if (!isAbsolute(executable) || !file.isFile() || (file.mode & 0o111) === 0) throw new Error("The running Bun executable is not an absolute executable file.")
  return { executable, path: `${dirname(executable)}:/usr/bin:/bin` }
}
