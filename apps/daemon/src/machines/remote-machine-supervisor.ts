/** One lifecycle owner for a canonical remote machine. */

import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import { isMachineUnavailable, MachineUnavailable } from "./machine-failures"
import { convergenceBackoff } from "../runtime/backoff-schedules"
import type { RemoteSnapshotMachine } from "../state/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"

type Attempt = {
  readonly promise: Promise<DaemonChannelClient | undefined>
  observed: boolean
  settled: boolean
  resolve(client: DaemonChannelClient | undefined): void
  reject(error: unknown): void
}

const createAttempt = (observed: boolean): Attempt => {
  let resolvePromise!: (client: DaemonChannelClient | undefined) => void
  let rejectPromise!: (error: unknown) => void
  const promise = new Promise<DaemonChannelClient | undefined>(
    (resolve, reject) => {
      resolvePromise = resolve
      rejectPromise = reject
    },
  )
  void promise.catch(() => undefined)
  const attempt: Attempt = {
    promise,
    observed,
    settled: false,
    resolve: (client) => {
      if (attempt.settled) return
      attempt.settled = true
      resolvePromise(client)
    },
    reject: (error) => {
      if (attempt.settled) return
      attempt.settled = true
      rejectPromise(error)
    },
  }
  return attempt
}

const defaultWait = (
  milliseconds: number,
  signal: AbortSignal,
): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    signal.addEventListener("abort", finish, { once: true })
  })

const isUnavailable = (machineId: string, error: unknown): boolean =>
  isMachineUnavailable(error, machineId)

export type RemoteMachineSupervisor = {
  currentClient(): DaemonChannelClient | undefined
  connect(): Promise<DaemonChannelClient | undefined>
  stop(): Promise<void>
}

export const createRemoteMachineSupervisor = (options: {
  readonly machine: {
    readonly id: string
    deployDaemon(): Promise<DaemonChannelClient>
  }
  readonly snapshots: RemoteSnapshotMachine
  readonly prepareSnapshot: (
    client: DaemonChannelClient,
    snapshot: WireSnapshot,
    signal: AbortSignal,
  ) => Promise<void | (() => void)>
  readonly wait?: (
    milliseconds: number,
    signal: AbortSignal,
  ) => Promise<void>
}): RemoteMachineSupervisor => {
  const wait = options.wait ?? defaultWait
  const lifecycleAbort = new AbortController()
  let adoptedClient: DaemonChannelClient | undefined
  let action: "converge" | "stream" | undefined
  let currentAttempt: Attempt | undefined
  let pendingAttempt: Attempt | undefined
  let parked:
    | { readonly error: unknown; observed: boolean; readonly cleanup: boolean }
    | undefined
  let backoffAbort: AbortController | undefined
  let failedOpens = 0
  const backoff = convergenceBackoff()
  let wakeLifecycle: (() => void) | undefined
  let stopped = false
  let stopping: Promise<void> | undefined
  let cleanupFailure: unknown

  const wake = (): void => {
    const release = wakeLifecycle
    wakeLifecycle = undefined
    release?.()
  }

  const awaitWake = (): Promise<void> =>
    new Promise<void>((resolve) => {
      wakeLifecycle = resolve
      if (stopped || action !== undefined) wake()
    })

  const reconnecting = (): void => {
    if (!stopped && !lifecycleAbort.signal.aborted) {
      options.snapshots.setState("reconnecting")
    }
  }

  const pause = async (): Promise<void> => {
    const controller = new AbortController()
    backoffAbort = controller
    try {
      await wait(backoff.peek(), controller.signal)
      if (!controller.signal.aborted) {
        backoff.commit()
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error
    } finally {
      if (backoffAbort === controller) backoffAbort = undefined
    }
  }

  /** Preserve a failure for the caller that asked, then decide the loop's
   *  next move. A cleanup failure parks the machine for good: the remote
   *  holder's state is unknown and only an explicit connect may re-prove it.
   *  Any other failure keeps converging after the backoff — a tunnel that
   *  rejected once is the usual case, and autossh would not give up on it.
   *  Returns whether the loop should pause before its next attempt. */
  const park = (error: unknown, attempt: Attempt): boolean => {
    adoptedClient = undefined
    reconnecting()
    attempt.reject(error)
    const cleanup = error instanceof DaemonStreamCleanupError
    parked = { error, observed: attempt.observed, cleanup }
    if (cleanup) {
      cleanupFailure = error
      action = undefined
      return false
    }
    action = "converge"
    return true
  }

  const converge = async (attempt: Attempt): Promise<boolean> => {
    let client: DaemonChannelClient
    try {
      client = await options.machine.deployDaemon()
    } catch (error) {
      if (stopped) {
        attempt.resolve(undefined)
        return false
      }
      if (!isUnavailable(options.machine.id, error)) {
        return park(error, attempt)
      }
      reconnecting()
      attempt.resolve(undefined)
      action = "converge"
      return true
    }
    if (stopped) {
      attempt.resolve(undefined)
      return false
    }
    adoptedClient = client
    parked = undefined
    failedOpens = 0
    backoff.reset()
    attempt.resolve(client)
    action = "stream"
    return false
  }

  const stream = async (attempt: Attempt): Promise<boolean> => {
    const client = adoptedClient
    if (client === undefined) {
      attempt.resolve(undefined)
      action = "converge"
      return false
    }
    let opened = false
    let publisher: ReturnType<RemoteSnapshotMachine["beginStream"]> | undefined
    try {
      await client.readSnapshots({
        signal: lifecycleAbort.signal,
        onOpen: ({ daemonInstanceId, streamId }) => {
          if (stopped || lifecycleAbort.signal.aborted) return
          opened = true
          failedOpens = 0
          backoff.reset()
          publisher = options.snapshots.beginStream(daemonInstanceId, streamId)
        },
        onSnapshot: async (snapshot) => {
          if (stopped || lifecycleAbort.signal.aborted) return
          const activePublisher = publisher
          if (activePublisher === undefined) {
            throw new MachineUnavailable({ machineId: options.machine.id })
          }
          const afterPublish = await options.prepareSnapshot(
            client,
            snapshot,
            lifecycleAbort.signal,
          )
          if (stopped || lifecycleAbort.signal.aborted) return
          activePublisher.publish(snapshot)
          afterPublish?.()
        },
        onClosed: reconnecting,
      })
    } catch (error) {
      if (error instanceof DaemonStreamCleanupError) {
        park(error, attempt)
        return false
      }
    } finally {
      publisher = undefined
    }
    if (stopped) {
      attempt.resolve(undefined)
      return false
    }
    reconnecting()
    if (!opened) failedOpens += 1
    action = failedOpens >= 3 ? "converge" : "stream"
    // Stream attempts are lifecycle-internal; connect already returns adoptedClient.
    attempt.resolve(client)
    return true
  }

  const lifecycle = (async () => {
    while (!stopped) {
      if (action === undefined) {
        await awaitWake()
        continue
      }
      const attempt = pendingAttempt ?? createAttempt(false)
      pendingAttempt = undefined
      currentAttempt = attempt
      const nextAction = action
      let shouldPause = false
      try {
        shouldPause =
          nextAction === "converge"
            ? await converge(attempt)
            : await stream(attempt)
      } catch (error) {
        if (stopped) attempt.resolve(undefined)
        else shouldPause = park(error, attempt)
      } finally {
        if (currentAttempt === attempt) currentAttempt = undefined
      }
      if (shouldPause && !stopped && pendingAttempt === undefined) {
        try {
          await pause()
        } catch (error) {
          /* The wait itself failed: no timer to lean on, so this one parks
             outright rather than spinning through convergence unpaused. */
          if (!stopped) {
            park(error, createAttempt(false))
            action = undefined
          }
        }
      }
    }
  })().finally(() => {
    adoptedClient = undefined
    action = undefined
    parked = undefined
    backoffAbort = undefined
    currentAttempt?.resolve(undefined)
    pendingAttempt?.resolve(undefined)
    currentAttempt = undefined
    pendingAttempt = undefined
    wakeLifecycle = undefined
  })

  const requestConvergence = (): Promise<DaemonChannelClient | undefined> => {
    if (currentAttempt !== undefined && !currentAttempt.settled) {
      currentAttempt.observed = true
      return currentAttempt.promise
    }
    if (pendingAttempt !== undefined) return pendingAttempt.promise
    const attempt = createAttempt(true)
    pendingAttempt = attempt
    action = "converge"
    backoffAbort?.abort()
    wake()
    return attempt.promise
  }

  return {
    currentClient: () => adoptedClient,
    connect: () => {
      if (stopped) return Promise.resolve(undefined)
      if (adoptedClient !== undefined) return Promise.resolve(adoptedClient)
      if (parked !== undefined) {
        if (parked.cleanup || !parked.observed) {
          parked.observed = true
          return Promise.reject(parked.error)
        }
        parked = undefined
      }
      return requestConvergence()
    },
    stop: () => {
      if (stopping !== undefined) return stopping
      stopped = true
      lifecycleAbort.abort()
      backoffAbort?.abort()
      currentAttempt?.resolve(undefined)
      pendingAttempt?.resolve(undefined)
      wake()
      stopping = lifecycle.then(() => {
        const failure = cleanupFailure
        cleanupFailure = undefined
        if (failure !== undefined) throw failure
      })
      return stopping
    },
  }
}
