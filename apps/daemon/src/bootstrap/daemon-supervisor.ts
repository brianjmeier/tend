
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

export const supervisorHasExited = (observation: {
  readonly probeError: unknown
  readonly directChild: boolean
  readonly supervisingPid: number
  readonly parentPid: number
}): boolean => {
  if (observation.directChild && observation.parentPid !== observation.supervisingPid) return true
  const code = errorCode(observation.probeError)
  return code === "ESRCH" || code === "EPERM"
}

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
  timers: Timers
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
