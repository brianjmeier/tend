import { constants, type Stats } from "node:fs"
import { lstat, open } from "node:fs/promises"

/** Read exact bytes while proving that the opened regular file and the name
 * standing at the requested path remain the same stable object. Callers own
 * the policy for acceptable metadata; this seam owns all file custody. */
export const readStableRegularFile = async (options: {
  readonly path: string
  readonly maximumSize: number
  readonly accepts: (metadata: Stats) => boolean
  readonly refused: () => Error
}): Promise<Uint8Array<ArrayBuffer>> => {
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(options.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const before = await handle.stat()
    if (
      !before.isFile() ||
      !Number.isSafeInteger(before.size) ||
      before.size < 0 ||
      before.size > options.maximumSize ||
      !options.accepts(before)
    ) {
      throw options.refused()
    }

    const bytes = new Uint8Array(before.size)
    let offset = 0
    while (offset < bytes.byteLength) {
      const read = await handle.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      )
      if (read.bytesRead === 0) throw options.refused()
      offset += read.bytesRead
    }
    const overflow = new Uint8Array(1)
    const extra = await handle.read(overflow, 0, 1, bytes.byteLength)
    const after = await handle.stat()
    const standing = await lstat(options.path)
    if (
      extra.bytesRead !== 0 ||
      !after.isFile() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.uid !== before.uid ||
      after.gid !== before.gid ||
      after.mode !== before.mode ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      bytes.byteLength !== after.size ||
      standing.isSymbolicLink() ||
      !standing.isFile() ||
      standing.dev !== after.dev ||
      standing.ino !== after.ino ||
      standing.uid !== after.uid ||
      standing.gid !== after.gid ||
      standing.mode !== after.mode ||
      standing.size !== after.size ||
      standing.mtimeMs !== after.mtimeMs ||
      standing.ctimeMs !== after.ctimeMs
    ) {
      throw options.refused()
    }
    return bytes
  } catch {
    throw options.refused()
  } finally {
    await handle?.close().catch(() => undefined)
  }
}
