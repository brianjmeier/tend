import { createHash } from "node:crypto"
import { lstat, readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

/** Authored ownership check, independent of Tend's source receipt digest. */
export const sourceFingerprint = async (directory: string): Promise<string> => {
  const hash = createHash("sha256")
  const visit = async (path: string, relative: string): Promise<void> => {
    const info = await lstat(path)
    if (info.isSymbolicLink()) throw new Error("Refusing a source tree containing a symbolic link.")
    if (info.isDirectory()) {
      hash.update(JSON.stringify(["directory", relative]))
      for (const name of (await readdir(path)).sort()) await visit(join(path, name), `${relative}/${name}`)
    } else if (info.isFile()) {
      const bytes = await readFile(path)
      hash.update(JSON.stringify(["file", relative, bytes.byteLength]))
      hash.update(bytes)
    } else throw new Error("Refusing a source tree containing a special file.")
  }
  await visit(directory, "")
  return hash.digest("hex")
}
