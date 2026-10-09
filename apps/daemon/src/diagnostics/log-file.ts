import { open, stat } from "node:fs/promises"
import type { LogFile } from "./log-groups"

export const realLogFile: LogFile = {
  stat: async (path) => {
    try {
      const found = await stat(path)
      return { size: found.size, ino: found.ino }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
      throw error
    }
  },
  read: async (path, start, end) => {
    const handle = await open(path, "r")
    try {
      const bytes = Buffer.alloc(end - start)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, start)
      return bytes.subarray(0, bytesRead).toString("utf8")
    } finally {
      await handle.close()
    }
  },
}
