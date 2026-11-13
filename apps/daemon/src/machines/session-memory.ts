import { messageOf } from "../../../../packages/protocol/src/errors"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { OwnerClock } from "../runtime/timers"
import type { DaemonReserve } from "./daemon-reservations"
import { derivedFloorOf, GIB, type CpuProbe, type MemoryProbe, type MemoryReading } from "./memory-admission"

export const SESSION_MAX_SHARE = 0.5
export const SESSION_HIGH_SHARE = 0.75
export const SCOPE_WATCH_MS = 10_000
export const PRESSURE_SHARE = 0.9
export const DAEMON_MEMORY_MIN_BYTES = 2 * GIB
export const SESSION_CPU_WEIGHT = 50
export const DAEMON_CPU_WEIGHT = 400
export const SWEEP_MS = 180_000
export const ORPHAN_GRACE_MS = 120_000
export const CPU_WINDOW_MS = 60_000
const MIB = 1024 ** 2
const TOP_SESSIONS = 5
const TOP_PROCESSES = 3
const OUTSIDE = "outside sessions"
const ADVICE = "run fewer test files at once or use --max-concurrency."

export type ScopeEvents = { readonly oomKills: number; readonly high: number }

export type { DaemonReserve }

/** The machine's systemd user manager: `probe` names the `systemd-run` that
 *  places a program in its own scope and the environment it needs to reach
 *  the manager, or why there is none; `reserve` keeps memory and CPU weight
 *  for the daemon's own service and names it, or `null` when the daemon runs
 *  in no service. `cpuUsage` is the CPU time a cgroup has used, in
 *  microseconds; `scopes` the session scopes loaded now; `stop` ends a scope
 *  and every process in it, answering how many were still running. */
export type SystemdUser = {
  probe(): Promise<{ readonly runner: string; readonly environment: Readonly<Record<string, string>> } | { readonly off: string }>
  reserve(daemon: DaemonReserve): Promise<string | null>
  cgroupOf(pid: number): Promise<string | null>
  events(cgroup: string): Promise<ScopeEvents | null>
  cpuUsage(cgroup: string): Promise<number | null>
  scopes(): Promise<readonly string[]>
  stop(unit: string): Promise<number>
}

export type MachineProcess = { readonly pid: number; readonly residentBytes: number; readonly command: string; readonly unit: string | null }
export type ProcessLister = { list(): Promise<readonly MachineProcess[]> }

export type ProgramLaunch = { readonly executable: string; readonly args: string[]; readonly env: Record<string, string> }

/** A session's program as it launches: `running` once its process is up
 *  (`null` when it never came up), `ended` when it is gone. */
export type ScopedLaunch = ProgramLaunch & { running(pid: number | null): void; ended(): void }

export type SessionMemory = { launch(sessionId: string, program: ProgramLaunch): Promise<ScopedLaunch> }

type Share = { readonly highBytes: number; readonly maxBytes: number }
type CpuSample = { readonly at: number; readonly usec: number }
type Watch = { readonly sessionId: string; readonly cgroup: string; readonly share: Share; last: ScopeEvents; throttled: boolean; cpu: CpuSample[] }

const megabytesOf = (bytes: number): string => `${String(Math.floor(bytes / MIB))}M`
const gigabytesOf = (bytes: number): string => (bytes / GIB).toFixed(1)
const wholeGigabytesOf = (bytes: number): string => String(Math.round(bytes / GIB))
const unitWord = (text: string): string => text.replace(/[^A-Za-z0-9_-]/g, "_")
const processesWord = (count: number): string => count === 1 ? "1 process" : `${String(count)} processes`

/** The session a scope was launched for, from its unit name
 *  (`tend-<session>-<id>.scope`), or `null` for a name Tend never gives. */
export const sessionOfScope = (unit: string): string | null => /^tend-(.+)-[A-Za-z0-9_-]{12}\.scope$/.exec(unit)?.[1] ?? null

export const coresOf = (samples: readonly CpuSample[]): number | null => {
  const first = samples[0]
  const last = samples.at(-1)
  if (first === undefined || last === undefined || last.at <= first.at) return null
  return (last.usec - first.usec) / ((last.at - first.at) * 1000)
}

export const shareOf = (totalBytes: number, floorBytes: number): Share => {
  const maxBytes = Math.max(0, totalBytes - floorBytes) * SESSION_MAX_SHARE
  return { highBytes: maxBytes * SESSION_HIGH_SHARE, maxBytes }
}

export const createSessionMemory = (options: {
  readonly scope: DaemonScope
  readonly probe: MemoryProbe
  readonly cpu: CpuProbe
  readonly cpuLimitSetting: () => number
  readonly clock: OwnerClock
  readonly floorSetting: () => number | null
  readonly systemd: SystemdUser
  readonly owns: (sessionId: string) => boolean
  readonly processes: ProcessLister
  readonly randomId: () => string
  readonly tell: (sessionId: string, text: string) => Promise<void>
  readonly report: Report
}): SessionMemory => {
  const { clock, systemd } = options
  const units = new Map<string, string>()
  const watches = new Map<string, Watch>()
  let isolation: ReturnType<SystemdUser["probe"]> | undefined
  const unownedSince = new Map<string, number>()
  let overPressure = false
  let nextSweepAt = 0
  let timer: unknown
  let stopped = false

  const isolationOf = (): ReturnType<SystemdUser["probe"]> => {
    isolation ??= systemd.probe().catch((error: unknown) => ({ off: `systemd could not be asked: ${messageOf(error)}` })).then((found) => {
      if ("off" in found) options.report(`[tend] sessions run without their own memory share on this machine: ${found.off}.`)
      else reserveForDaemon()
      return found
    })
    return isolation
  }

  const reserveForDaemon = (): void => {
    systemd.reserve({ memoryBytes: DAEMON_MEMORY_MIN_BYTES, cpuWeight: DAEMON_CPU_WEIGHT }).then((service) => {
      if (service !== null) options.report(`[tend] ${service} keeps ${wholeGigabytesOf(DAEMON_MEMORY_MIN_BYTES)} GB of memory and CPU weight ${String(DAEMON_CPU_WEIGHT)} for this daemon.`)
    }, (error: unknown) => {
      options.report(`[tend] no memory could be kept for this daemon: ${messageOf(error)}`)
    })
  }

  const tell = (sessionId: string, text: string): void => {
    options.tell(sessionId, text).catch((error: unknown) => {
      options.report(`[tend] "${sessionId}" could not be told it went over its memory share: ${messageOf(error)}`)
    })
  }

  const sampleCpu = async (watch: Watch): Promise<void> => {
    const usec = await systemd.cpuUsage(watch.cgroup)
    if (usec === null) return
    const at = clock.now()
    watch.cpu = [...watch.cpu.filter((sample) => sample.at >= at - CPU_WINDOW_MS), { at, usec }]
  }

  const watchScope = async (watch: Watch): Promise<void> => {
    await sampleCpu(watch)
    const events = await systemd.events(watch.cgroup)
    if (events === null) return
    if (events.oomKills > watch.last.oomKills) {
      tell(watch.sessionId, `Your test run used more than this session's memory share (${wholeGigabytesOf(watch.share.maxBytes)} GB) and was stopped; ${ADVICE}`)
    } else if (events.high > watch.last.high && !watch.throttled) {
      watch.throttled = true
      tell(watch.sessionId, `Your test run used more than this session's memory share (${wholeGigabytesOf(watch.share.highBytes)} GB), so it was slowed down; ${ADVICE}`)
    }
    watch.last = events
  }

  const sessionOfUnit = (unit: string | null): string => unit === null ? OUTSIDE : units.get(unit) ?? unit

  const cpuWordsOf = (unit: string | null): string => {
    const watch = unit === null ? undefined : watches.get(unit)
    const cores = watch === undefined ? null : coresOf(watch.cpu)
    return cores === null ? "" : `, CPU ${cores.toFixed(1)} cores over the last minute`
  }

  const recordBusy = async (facts: readonly string[], usedBytes: number, totalBytes: number): Promise<void> => {
    const groups = new Map<string | null, MachineProcess[]>()
    for (const process of await options.processes.list()) groups.set(process.unit, [...groups.get(process.unit) ?? [], process])
    const sumOf = (list: readonly MachineProcess[]): number => list.reduce((sum, process) => sum + process.residentBytes, 0)
    const top = [...groups].sort(([, a], [, b]) => sumOf(b) - sumOf(a)).slice(0, TOP_SESSIONS).map(([unit, list]) => {
      const biggest = [...list].sort((a, b) => b.residentBytes - a.residentBytes).slice(0, TOP_PROCESSES)
      return `${sessionOfUnit(unit)} ${gigabytesOf(sumOf(list))} GB${cpuWordsOf(unit)} (${biggest.map((process) => `${process.command} ${gigabytesOf(process.residentBytes)} GB`).join(", ")})`
    })
    const percent = Math.floor(usedBytes / totalBytes * 100)
    const memory = `memory is ${String(percent)}% used (${gigabytesOf(usedBytes)} of ${gigabytesOf(totalBytes)} GB)`
    options.report(`[tend] the machine is busy: ${[...facts, memory].join("; ")}. Top by session: ${top.join("; ")}.`)
  }

  const watchPressure = async (): Promise<void> => {
    const [reading, cpu] = await Promise.all([options.probe.read(), options.cpu.read()])
    const usedBytes = reading.totalBytes - reading.availableBytes
    const limit = options.cpuLimitSetting()
    const cpuBusy = cpu !== null && cpu > limit
    const over = usedBytes >= reading.totalBytes * PRESSURE_SHARE || cpuBusy
    const facts = cpuBusy ? [`CPU pressure is ${String(Math.round(cpu))}% (starts wait above ${String(limit)}%)`] : []
    if (over && !overPressure) await recordBusy(facts, usedBytes, reading.totalBytes)
    overPressure = over
  }

  const stopScope = async (unit: string, said: (left: number) => string): Promise<void> => {
    const left = await systemd.stop(unit)
    if (left > 0) options.report(said(left))
  }

  const sweep = async (): Promise<void> => {
    const now = clock.now()
    if (now < nextSweepAt) return
    nextSweepAt = now + SWEEP_MS
    const found = await isolationOf()
    if ("off" in found) return
    const ours = (unit: string): boolean => {
      const session = sessionOfScope(unit)
      return session !== null && options.owns(session)
    }
    const loaded = (await systemd.scopes()).filter((unit) => !units.has(unit) && ours(unit))
    for (const unit of [...unownedSince.keys()]) if (!loaded.includes(unit)) unownedSince.delete(unit)
    for (const unit of loaded) {
      const since = unownedSince.get(unit) ?? now
      unownedSince.set(unit, since)
      if (now - since < ORPHAN_GRACE_MS) continue
      unownedSince.delete(unit)
      await stopScope(unit, (left) => `[tend] ${unit} was left by "${sessionOfScope(unit)!}", whose program no longer runs; stopping it ended ${processesWord(left)}.`)
    }
  }

  const tick = async (): Promise<void> => {
    const checks = [watchPressure(), ...[...watches.values()].map(watchScope)]
    for (const outcome of await Promise.allSettled(checks)) {
      if (outcome.status === "rejected") options.report(`[tend] the machine's memory could not be watched: ${messageOf(outcome.reason)}`)
    }
    await sweep().catch((error: unknown) => { options.report(`[tend] the session scopes no session owns could not be swept: ${messageOf(error)}`) })
  }

  const arm = (): void => {
    if (stopped) return
    timer = clock.setTimeout(() => {
      timer = undefined
      tick().finally(arm).catch(() => {})
    }, SCOPE_WATCH_MS)
  }

  options.scope.own(() => {
    stopped = true
    if (timer !== undefined) clock.clearTimeout(timer)
  })
  arm()
  isolationOf().catch((error: unknown) => { options.report(`[tend] systemd could not be asked for session memory shares: ${messageOf(error)}`) })

  const unscoped = (program: ProgramLaunch): ScopedLaunch => ({ ...program, running: () => {}, ended: () => {} })

  const launch = async (sessionId: string, program: ProgramLaunch): Promise<ScopedLaunch> => {
    const found = await isolationOf()
    if ("off" in found) return unscoped(program)
    let reading: MemoryReading
    try {
      reading = await options.probe.read()
    } catch (error) {
      options.report(`[tend] "${sessionId}" starts without its own memory share: the machine's memory could not be read: ${messageOf(error)}`)
      return unscoped(program)
    }
    const share = shareOf(reading.totalBytes, options.floorSetting() ?? derivedFloorOf(reading.totalBytes))
    const unit = `tend-${unitWord(sessionId)}-${unitWord(options.randomId()).slice(0, 12)}.scope`
    units.set(unit, sessionId)
    const ended = (): void => {
      if (!units.delete(unit)) return
      watches.delete(unit)
      stopScope(unit, (left) => `[tend] "${sessionId}" left ${processesWord(left)} running after its program ended; stopping ${unit} ended them.`).catch((error: unknown) => {
        options.report(`[tend] what "${sessionId}" left running in ${unit} could not be stopped: ${messageOf(error)}`)
      })
    }
    return {
      executable: found.runner,
      args: [
        "--user", "--scope", "--quiet", "--collect", `--unit=${unit}`,
        "-p", `MemoryHigh=${megabytesOf(share.highBytes)}`,
        "-p", `MemoryMax=${megabytesOf(share.maxBytes)}`,
        "-p", `CPUWeight=${String(SESSION_CPU_WEIGHT)}`,
        "--", program.executable, ...program.args,
      ],
      env: { ...program.env, ...found.environment },
      running: (pid) => {
        if (pid === null) {
          ended()
          return
        }
        systemd.cgroupOf(pid).then(async (cgroup) => {
          if (cgroup === null || !units.has(unit)) return
          const last = await systemd.events(cgroup) ?? { oomKills: 0, high: 0 }
          if (units.has(unit)) watches.set(unit, { sessionId, cgroup, share, last, throttled: false, cpu: [] })
        }).catch((error: unknown) => {
          options.report(`[tend] the memory share of "${sessionId}" cannot be watched: ${messageOf(error)}`)
        })
      },
      ended,
    }
  }

  return { launch }
}
