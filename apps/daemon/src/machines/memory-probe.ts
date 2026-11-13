import { readFile } from "node:fs/promises"
import { totalmem } from "node:os"

import type { CpuProbe, MemoryProbe, MemoryReading } from "./memory-admission"
import type { MachineProcess, ProcessLister, ScopeEvents, SystemdUser } from "./session-memory"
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

export const cpuPressureOf = (text: string): number => {
  const match = /^some .*\bavg60=(\d+(?:\.\d+)?)/m.exec(text)
  if (match === null) throw new Error("/proc/pressure/cpu has no some avg60.")
  return Number(match[1])
}

/** Linux: `/proc/pressure/cpu`'s `some avg60`, or `null` on a kernel without
 *  pressure stall information. macOS does not say. */
export const realCpuProbe = (platform: NodeJS.Platform): CpuProbe => ({
  read: async () => {
    if (platform === "darwin") return null
    const text = await readIfThere("/proc/pressure/cpu")
    return text === null ? null : cpuPressureOf(text)
  },
})

export const usageOfCpuStat = (text: string): number | null => {
  const match = /^usage_usec (\d+)$/m.exec(text)
  return match === null ? null : Number(match[1])
}

export const scopeUnitsOf = (text: string): string[] =>
  text.split("\n").flatMap((line) => /^(tend-sess-\S+\.scope)\s/.exec(line.trim() + " ")?.[1] ?? [])

export const procsOf = (text: string): number => text.split("\n").filter((line) => /^\d+$/.test(line.trim())).length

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

export const cgroupOfProc = (text: string): string | null => {
  const match = /^0::(\/\S*)$/m.exec(text)
  return match === null ? null : match[1]!
}

export const serviceOfCgroup = (cgroup: string | null): string | null =>
  cgroup === null || !cgroup.includes("/user@") ? null : /\/([^/]+\.service)$/.exec(cgroup)?.[1] ?? null

export const eventsOfMemoryEvents = (text: string): ScopeEvents => {
  const count = (name: string): number => Number(new RegExp(`^${name} (\\d+)$`, "m").exec(text)?.[1] ?? 0)
  return { oomKills: count("oom_kill"), high: count("high") }
}

export const processesOfPs = (text: string): MachineProcess[] =>
  text.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line)
    if (match === null) return []
    const unit = /(tend-[^/\s]+\.scope)$/.exec(match[3]!)?.[1] ?? null
    return [{ pid: Number(match[1]), residentBytes: Number(match[2]) * KIB, command: match[4]!.trim(), unit }]
  })

const run = async (argv: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> => {
  const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { code, stdout, stderr }
}

const readIfThere = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw error
  }
}

const SYSTEMD_ENVIRONMENT = ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"] as const

/** Linux: the user's systemd manager, proven by placing `true` in a scope
 *  once. macOS has none. */
export const realSystemdUser = (platform: NodeJS.Platform, environment: Readonly<Record<string, string | undefined>>): SystemdUser => ({
  probe: async () => {
    if (platform === "darwin") return { off: "macOS has no systemd" }
    const runner = Bun.which("systemd-run")
    if (runner === null) return { off: "systemd-run is not installed" }
    const proof = await run([runner, "--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=1G", "--", "true"])
    if (proof.code !== 0) return { off: `systemd --user did not start a scope (${proof.stderr.trim() || `exit ${String(proof.code)}`})` }
    return { runner, environment: Object.fromEntries(SYSTEMD_ENVIRONMENT.flatMap((name) => environment[name] === undefined ? [] : [[name, environment[name]!]])) }
  },
  reserve: async (daemon) => {
    const own = await readIfThere("/proc/self/cgroup")
    const service = own === null ? null : serviceOfCgroup(cgroupOfProc(own))
    if (service === null) return null
    const set = await run(["systemctl", "--user", "set-property", "--runtime", service, `MemoryMin=${String(Math.floor(daemon.memoryBytes / KIB / KIB))}M`, `CPUWeight=${String(daemon.cpuWeight)}`])
    if (set.code !== 0) throw new Error(`systemctl set-property ${service} exited ${String(set.code)}: ${set.stderr.trim()}`)
    return service
  },
  cgroupOf: async (pid) => {
    const text = await readIfThere(`/proc/${String(pid)}/cgroup`)
    return text === null ? null : cgroupOfProc(text)
  },
  events: async (cgroup) => {
    const text = await readIfThere(`/sys/fs/cgroup${cgroup}/memory.events`)
    return text === null ? null : eventsOfMemoryEvents(text)
  },
  cpuUsage: async (cgroup) => {
    const text = await readIfThere(`/sys/fs/cgroup${cgroup}/cpu.stat`)
    return text === null ? null : usageOfCpuStat(text)
  },
  scopes: async () => {
    const listed = await run(["systemctl", "--user", "list-units", "--type=scope", "--all", "--plain", "--no-legend", "--no-pager", "tend-sess-*.scope"])
    if (listed.code !== 0) throw new Error(`systemctl list-units exited ${String(listed.code)}: ${listed.stderr.trim()}`)
    return scopeUnitsOf(listed.stdout)
  },
  stop: async (unit) => {
    const shown = await run(["systemctl", "--user", "show", "--property=ControlGroup", "--value", unit])
    const cgroup = shown.stdout.trim()
    if (shown.code !== 0 || cgroup === "") return 0
    const procs = await readIfThere(`/sys/fs/cgroup${cgroup}/cgroup.procs`)
    const left = procs === null ? 0 : procsOf(procs)
    if (left === 0) return 0
    const stopped = await run(["systemctl", "--user", "stop", unit])
    if (stopped.code !== 0) throw new Error(`systemctl stop ${unit} exited ${String(stopped.code)}: ${stopped.stderr.trim()}`)
    return left
  },
})

/** Every process with its resident memory; on Linux its cgroup names the
 *  session scope it runs in. */
export const realProcessLister = (platform: NodeJS.Platform): ProcessLister => ({
  list: async () => {
    const listing = await run(platform === "darwin" ? ["/bin/ps", "-axo", "pid=,rss=,user=,comm="] : ["ps", "-eo", "pid=,rss=,cgroup=,comm="])
    if (listing.code !== 0) throw new Error(`ps exited ${String(listing.code)}: ${listing.stderr.trim()}`)
    return processesOfPs(listing.stdout)
  },
})
