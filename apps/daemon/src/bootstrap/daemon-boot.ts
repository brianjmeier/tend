import type { Clock } from "../runtime/timers"
import type { DaemonLog } from "../runtime/daemon-log"


export const daemonHostingPollInterval = (
  machineId: string,
): 0 | undefined => (machineId === "local" ? undefined : 0)

export const reconcileDaemonBeforeServing = async (options: {
  sourcePublications?: { restoreReservations(): Promise<void> }
  remoteHosting: { ready(): Promise<void> } | undefined
  hosting: { reconcileBeforeServing(): Promise<void> }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
}): Promise<void> => {
  await options.sourcePublications?.restoreReservations()
  await options.remoteHosting?.ready()
  await options.hosting.reconcileBeforeServing()
  await options.sessions.pollOnce()
  options.sessions.startPolling()
}

export const createBootStamps = (options: {
  clock: Pick<Clock, "now">
  log: Pick<DaemonLog, "info">
}): ((step: string) => void) => {
  let previous = options.clock.now()
  return (step) => {
    const now = options.clock.now()
    options.log.info(`Boot: ${step} in ${now - previous} ms.`)
    previous = now
  }
}
