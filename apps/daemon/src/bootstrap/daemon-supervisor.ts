/** The local daemon's link to the shell that started it.
 *
 * A supervising pid exists only for a sidecar the native shell launched. A
 * remote or manually run daemon receives no flag and therefore keeps its own
 * lifetime; `kill(pid, 0)` observes without delivering a signal.
 */

import type { DaemonRuntime } from "../runtime/daemon-runtime"

export const supervisingPidFromArgument = (
  value: string | undefined,
): number | undefined => {
  if (value === undefined || !/^\d+$/.test(value)) return undefined
  const pid = Number(value)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined
}

export const watchSupervisingProcess = (options: {
  runtime: DaemonRuntime
  supervisingPid: number | undefined
  intervalMs: number
  onSupervisorExit(): void
}): (() => void) | undefined => {
  options.runtime.checkpoint()
  const { supervisingPid, intervalMs, onSupervisorExit } = options
  if (
    supervisingPid === undefined ||
    !Number.isSafeInteger(supervisingPid) ||
    supervisingPid <= 0
  ) {
    return undefined
  }

  let stopped = false
  const timer = setInterval(() => {
    if (stopped) return
    try {
      process.kill(supervisingPid, 0)
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ESRCH"
      ) {
        stopped = true
        clearInterval(timer)
        onSupervisorExit()
      }
    }
  }, intervalMs)

  const stop = () => {
    stopped = true
    clearInterval(timer)
  }
  options.runtime.own(stop)
  return stop
}
