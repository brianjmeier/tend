/** Kernel custody for the QA harness: crash-released locks and descriptor-relative reads. */
import { dlopen, ptr, read } from "bun:ffi"
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs"
import { join } from "node:path"
import { getSystemErrorName } from "node:util"

function nativeFiles() {
  const shared = {
    flock: { args: ["i32", "i32"], returns: "i32" },
    openat: { args: ["i32", "ptr", "i32", "u32"], returns: "i32" },
  } as const
  if (process.platform !== "darwin" && process.platform !== "linux") throw new Error("Native QA file custody requires macOS or Linux")
  const native = process.platform === "darwin"
    ? dlopen("/usr/lib/libSystem.B.dylib", { ...shared, __error: { args: [], returns: "ptr" } })
    : dlopen("libc.so.6", { ...shared, __errno_location: { args: [], returns: "ptr" } })
  const errno = "__error" in native.symbols ? native.symbols.__error : native.symbols.__errno_location
  const failed = (operation: string): never => {
    const code = getSystemErrorName(-read.i32(errno()!))
    throw Object.assign(new Error(`${operation}: ${code}`), { code })
  }
  // node:fs does not expose O_CLOEXEC. Keep held directory descriptors out of children.
  const closeOnExec = process.platform === "darwin" ? 0x01000000 : 0x00080000
  return {
    close: () => native.close(),
    lock(fd: number) {
      if (native.symbols.flock(fd, 2 | 4) === -1) { // LOCK_EX | LOCK_NB
        const code = getSystemErrorName(-read.i32(errno()!))
        if (code === "EWOULDBLOCK" || code === "EAGAIN") throw new Error("Another stage owns this run; wait for it to finish")
        failed("stage lock")
      }
    },
    openAt(parent: number, name: string, flags: number) {
      const bytes = Buffer.from(name + "\0")
      // Read-only calls supply no variadic mode argument on Darwin.
      const fd = native.symbols.openat(parent, ptr(bytes), flags | closeOnExec, 0)
      if (fd === -1) failed("probe openat")
      return fd
    },
  }
}

export async function withStageLock<T>(run: string, stage: () => Promise<T>): Promise<T> {
  const native = nativeFiles()
  let fd: number | undefined
  try {
    fd = openSync(join(run, ".stage.lock"), "a", 0o600)
    native.lock(fd)
    return await stage()
  } finally {
    try { if (fd !== undefined) closeSync(fd) }
    finally { native.close() }
  }
}

export function readOwnedProbe(container: string): Buffer {
  const native = nativeFiles()
  const held: number[] = []
  let result!: Buffer
  const errors: unknown[] = []
  try {
    const directory = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
    const root = openSync(container, directory)
    held.push(root)
    const documents = native.openAt(root, "Documents", directory)
    held.push(documents)
    const file = native.openAt(documents, "tend-appearance-probe.jsonl", constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    held.push(file)
    const metadata = fstatSync(file)
    if (!metadata.isFile() || metadata.size > 262144) throw new Error("Invalid appearance probe file bound")
    const data = Buffer.alloc(262145)
    let length = 0
    while (length < data.length) {
      const count = readSync(file, data, length, data.length - length, null)
      if (!count) break
      length += count
    }
    if (!length || length > 262144) throw new Error("Missing or oversized appearance probe records")
    result = data.subarray(0, length)
  } catch (error) { errors.push(error) }
  finally {
    for (const fd of held.reverse()) { try { closeSync(fd) } catch (error) { errors.push(error) } }
    try { native.close() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, "Appearance probe read and descriptor cleanup failed")
  return result
}
