/** The local daemon's link to the shell that started it.
 *
 * A supervising pid exists only for a sidecar the native shell launched. A
 * remote or manually run daemon receives no flag and therefore keeps its own
 * lifetime; `kill(pid, 0)` observes without delivering a signal.
 *
 * Three answers mean the shell is gone, not one:
 *
 * - `ESRCH` — no process has that number any more.
 * - `EPERM` — a process has it, but it is not ours to signal. The shell runs
 *   as this user, so a number we may no longer signal has been handed to
 *   someone else's process: the shell exited and the kernel reused its pid.
 * - a changed parent — when the shell spawned this daemon directly, the
 *   daemon's parent *is* the shell, and the kernel reparents an orphan the
 *   moment its parent dies. That catches the reuse `kill` cannot: a same-user
 *   process that inherited the number answers signal 0 as if nothing happened.
 */

import { dlopen } from "bun:ffi"

import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"

export const supervisingPidFromArgument = (
  value: string | undefined,
): number | undefined => {
  if (value === undefined || !/^\d+$/.test(value)) return undefined
  const pid = Number(value)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined
}

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined

/** Whether one observation says the supervisor is gone. Pure, so the three
 *  answers above are testable without a process to kill. */
export const supervisorHasExited = (observation: {
  /** The signal-0 probe's outcome: `undefined` when it succeeded. */
  readonly probeError: unknown
  /** Whether this daemon was spawned directly by the supervisor. */
  readonly directChild: boolean
  readonly supervisingPid: number
  readonly parentPid: number
}): boolean => {
  if (observation.directChild && observation.parentPid !== observation.supervisingPid) return true
  const code = errorCode(observation.probeError)
  return code === "ESRCH" || code === "EPERM"
}

/** The parent pid as the kernel answers it now.
 *
 * Bun reads `process.ppid` once at startup and keeps that number, so a
 * watcher built on it would never see the reparenting that gives a reused pid
 * away. `getppid(2)` is asked through the same libc the daemon already opens
 * for its source filesystem; when that library cannot be opened the cached
 * value is all there is, and the signal probe alone keeps watching. */
export const liveParentPid: () => number = (() => {
  let read: (() => number) | undefined
  return () => {
    if (read === undefined) {
      try {
        const library = process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6"
        const native = dlopen(library, { getppid: { args: [], returns: "i32" } })
        read = () => native.symbols.getppid()
      } catch {
        read = () => process.ppid
      }
    }
    return read()
  }
})()

export const watchSupervisingProcess = (options: {
  runtime: DaemonRuntime
  supervisingPid: number | undefined
  intervalMs: number
  onSupervisorExit(): void
  /** The interval the probe re-arms on. */
  timers: Timers
  /** Test seams: the signal-0 probe and the current parent pid. */
  probe?: (pid: number) => void
  parentPid?: () => number
}): (() => void) | undefined => {
  options.runtime.checkpoint()
  const { supervisingPid, intervalMs, onSupervisorExit, timers } = options
  if (
    supervisingPid === undefined ||
    !Number.isSafeInteger(supervisingPid) ||
    supervisingPid <= 0
  ) {
    return undefined
  }
  const probe = options.probe ?? ((pid: number) => { process.kill(pid, 0) })
  const parentPid = options.parentPid ?? liveParentPid
  const directChild = parentPid() === supervisingPid

  let stopped = false
  let handle: unknown
  const arm = () => {
    handle = timers.setTimeout(() => {
      if (stopped) return
      let probeError: unknown
      try {
        probe(supervisingPid)
      } catch (error) {
        probeError = error
      }
      if (supervisorHasExited({ probeError, directChild, supervisingPid, parentPid: parentPid() })) {
        stopped = true
        onSupervisorExit()
        return
      }
      arm()
    }, intervalMs)
  }
  arm()

  const stop = () => {
    stopped = true
    timers.clearTimeout(handle)
  }
  options.runtime.own(stop)
  return stop
}
