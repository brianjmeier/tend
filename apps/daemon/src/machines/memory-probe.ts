import { readFile } from "node:fs/promises"
import { totalmem } from "node:os"

import type { MemoryProbe, MemoryReading } from "./memory-admission"
import type { ResidentReader } from "./start-memory"

const KIB = 1024

export const readingOfMeminfo = (text: string): MemoryReading => {
  const field = (name: string): number => {
    const match = new RegExp(`^${name}:\\s+(\\d+)\\s+kB$`, "m").exec(text)
    if (match === null) throw new Error(`/proc/meminfo has no ${name}.`)
    return Number(match[1]) * KIB
  }
  return { totalBytes: field("MemTotal"), availableBytes: field("MemAvailable") }
}

export const readingOfMemoryLevel = (text: string, totalBytes: number): MemoryReading => {
  const level = Number(text.trim())
  if (!/^\d+$/.test(text.trim()) || level > 100) throw new Error(`kern.memorystatus_level read "${text.trim()}", not a percentage.`)
  return { totalBytes, availableBytes: Math.floor(totalBytes * level / 100) }
}

const memoryLevel = async (): Promise<string> => {
  const child = Bun.spawn(["/usr/sbin/sysctl", "-n", "kern.memorystatus_level"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" })
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  if (code !== 0) throw new Error(`sysctl kern.memorystatus_level exited ${String(code)}.`)
  return text
}

/** Linux: `MemAvailable`, what the kernel says new work can have without
 *  swapping. macOS: the system-wide free percentage the kernel's memory
 *  pressure is judged by, which counts compressible and purgeable memory as
 *  free the way `MemAvailable` counts reclaimable cache. */
export const realMemoryProbe = (platform: NodeJS.Platform): MemoryProbe => ({
  read: async () => platform === "darwin"
    ? readingOfMemoryLevel(await memoryLevel(), totalmem())
    : readingOfMeminfo(await readFile("/proc/meminfo", "utf8")),
})

export const residentOfStatus = (text: string): number | null => {
  const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(text)
  return match === null ? null : Number(match[1]) * KIB
}

export const residentOfPs = (text: string): number | null => {
  const trimmed = text.trim()
  return /^\d+$/.test(trimmed) ? Number(trimmed) * KIB : null
}

const psResident = async (pid: number): Promise<number | null> => {
  const child = Bun.spawn(["/bin/ps", "-o", "rss=", "-p", String(pid)], { stdout: "pipe", stderr: "ignore", stdin: "ignore" })
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  return code === 0 ? residentOfPs(text) : null
}

const procResident = async (pid: number): Promise<number | null> => {
  try {
    return residentOfStatus(await readFile(`/proc/${String(pid)}/status`, "utf8"))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw error
  }
}

/** Linux: `VmRSS` from `/proc/<pid>/status`. macOS: `ps -o rss=`. A process
 *  already gone reads `null`. */
export const realResidentReader = (platform: NodeJS.Platform): ResidentReader => ({
  read: (pid) => platform === "darwin" ? psResident(pid) : procResident(pid),
})
