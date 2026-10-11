import type { Clock } from "../runtime/timers"
import type { DaemonLog } from "../runtime/daemon-log"


export const daemonHostingPollInterval = (
  machineId: string,
): 0 | undefined => (machineId === "local" ? undefined : 0)

export const restoreDaemonBeforeServing = async (options: {
  sourcePublications?: { restoreReservations(): Promise<void> }
  remoteHosting: { ready(): Promise<void> } | undefined
}): Promise<void> => {
  await options.sourcePublications?.restoreReservations()
  await options.remoteHosting?.ready()
}

export const reconcileDaemonStations = async (options: {
  hosting: { reconcileBeforeServing(): Promise<void> }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
}): Promise<void> => {
  await options.hosting.reconcileBeforeServing()
  await options.sessions.pollOnce()
  options.sessions.startPolling()
}

export const reconcileDaemonBeforeServing = async (options: {
  sourcePublications?: { restoreReservations(): Promise<void> }
  remoteHosting: { ready(): Promise<void> } | undefined
  hosting: { reconcileBeforeServing(): Promise<void> }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
}): Promise<void> => {
  await restoreDaemonBeforeServing(options)
  await reconcileDaemonStations(options)
}

export const reconcileStationsAfterServing = (options: {
  own: (stop: () => Promise<void>) => void
  hosting: { reconcileBeforeServing(): Promise<void> }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
  onLive: () => void
  onFailure: (error: unknown) => void
}): Promise<"live" | "failed"> => {
  const running = (async (): Promise<"live" | "failed"> => {
    try {
      await options.hosting.reconcileBeforeServing()
      await options.sessions.pollOnce()
    } catch (error) {
      options.onFailure(error)
      options.sessions.startPolling()
      return "failed"
    }
    options.sessions.startPolling()
    options.onLive()
    return "live"
  })()
  options.own(() => running.then(() => undefined))
  return running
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
