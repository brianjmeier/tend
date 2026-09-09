/** One lifecycle owner for a canonical remote machine. */

import { StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
import { Cause, Effect, Either, Exit, Option, Queue } from "effect"

import type { DaemonRuntime } from "../runtime/daemon-runtime"
import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import { isMachineUnavailable, MachineUnavailable } from "./machine-failures"
import { convergenceBackoff } from "../runtime/backoff-schedules"
import type { RemoteSnapshotMachine } from "../state/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"

type AttemptResult =
  | { readonly client: DaemonChannelClient | undefined }
  | { readonly error: unknown }

type Request = {
  readonly promise: Promise<DaemonChannelClient | undefined>
  complete(result: AttemptResult): void
}

// Only public callers need a Promise. Automatic attempts have no result waiter.
const createRequest = (): Request => {
  const { promise, resolve, reject } = Promise.withResolvers<DaemonChannelClient | undefined>()
  void promise.catch(() => undefined)
  return {
    promise,
    complete: (result) => "error" in result ? reject(result.error) : resolve(result.client),
  }
}

export type RemoteMachineSupervisor = {
  currentClient(): DaemonChannelClient | undefined
  connect(): Promise<DaemonChannelClient | undefined>
  stop(): Promise<void>
}

export const createRemoteMachineSupervisor = (options: {
  readonly runtime: DaemonRuntime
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
  const requests = options.runtime.runSync(Queue.sliding<Request>(1))
  let requested: Request | undefined
  let deploying = false
  let adoptedClient: DaemonChannelClient | undefined
  let parked:
    | { readonly error: unknown; observed: boolean; readonly cleanup: boolean }
    | undefined
  let abortStream: (() => void) | undefined
  let abortWait: (() => void) | undefined
  let failedOpens = 0
  const backoff = convergenceBackoff()
  let stopped = false
  let stopping: Promise<void> | undefined
  let cleanupFailure: unknown

  const completeRequest = (result: AttemptResult): void => {
    const request = requested
    requested = undefined
    request?.complete(result)
  }

  // Settle at the public Promise boundary before admitting automatic work.
  const deliver = (result: AttemptResult) => requested === undefined
    ? Effect.void
    : Effect.promise(async () => { completeRequest(result) })

  // Foreign promises may ignore cancellation. Interruption aborts their resource
  // and joins its actual completion before the owning fiber can finish.
  const owned = <A>(
    start: (signal: AbortSignal) => Promise<A>,
    install?: (abort: (() => void) | undefined) => void,
    onInterruptedFailure?: (error: unknown) => void,
  ): Effect.Effect<A, unknown> => Effect.async<A, unknown>((resume) => {
    const controller = new AbortController()
    install?.(() => controller.abort())
    let running: Promise<A>
    try {
      running = start(controller.signal)
    } catch (error) {
      install?.(undefined)
      resume(Effect.fail(error))
      return
    }
    void running.then(
      (value) => { install?.(undefined); resume(Effect.succeed(value)) },
      (error: unknown) => { install?.(undefined); resume(Effect.fail(error)) },
    )
    return Effect.promise(async () => {
      controller.abort()
      try {
        await running
      } catch (error) {
        onInterruptedFailure?.(error)
      } finally {
        install?.(undefined)
      }
    })
  })

  const reconnecting = (): void => {
    if (!stopped) options.snapshots.setState("reconnecting")
  }

  const pause = options.wait === undefined
    ? Effect.suspend(() => Effect.sleep(backoff.peek()).pipe(
      Effect.tap(() => Effect.sync(() => backoff.commit())),
    ))
    : Effect.suspend(() => owned(async (signal) => {
      try {
        await options.wait!(backoff.peek(), signal)
        if (!signal.aborted) backoff.commit()
      } catch (error) {
        if (!signal.aborted) throw error
      }
    }, (abort) => { abortWait = abort }))

  const nextRequest = Effect.gen(function*() {
    for (;;) {
      const request = yield* Queue.take(requests)
      if (request === requested) return
    }
  })

  const retry = Effect.gen(function*() {
    const queued = yield* Queue.poll(requests)
    if (Option.isSome(queued) && queued.value === requested) return
    // A request interrupts the scoped wait, including its foreign cleanup.
    yield* Effect.raceFirst(nextRequest, pause)
  })

  /** Unknown cleanup custody parks permanently, including explicit connects. */
  const park = (error: unknown): void => {
    adoptedClient = undefined
    reconnecting()
    const cleanup = error instanceof DaemonStreamCleanupError
    parked = { error, observed: requested !== undefined, cleanup }
    if (cleanup) cleanupFailure = error
  }

  const converge = Effect.gen(function*() {
    deploying = true
    const deployed = yield* Effect.either(owned(() => options.machine.deployDaemon())).pipe(
      Effect.ensuring(Effect.sync(() => { deploying = false })),
    )
    if (stopped) return
    if (Either.isLeft(deployed)) {
      if (isMachineUnavailable(deployed.left, options.machine.id)) {
        reconnecting()
        yield* deliver({ client: undefined })
      } else {
        park(deployed.left)
        yield* deliver({ error: deployed.left })
      }
      return
    }
    adoptedClient = deployed.right
    parked = undefined
    failedOpens = 0
    backoff.reset()
    yield* deliver({ client: deployed.right })
  })

  const stream = Effect.gen(function*() {
    const client = adoptedClient
    if (client === undefined) return
    let opened = false
    let publisher: ReturnType<RemoteSnapshotMachine["beginStream"]> | undefined
    const result = yield* Effect.either(owned((signal) => client.readSnapshots({
      signal,
      onOpen: ({ daemonInstanceId, streamId }) => {
        if (stopped || signal.aborted) return
        opened = true
        failedOpens = 0
        backoff.reset()
        publisher = options.snapshots.beginStream(daemonInstanceId, streamId)
      },
      onSnapshot: async (snapshot) => {
        if (stopped || signal.aborted) return
        const activePublisher = publisher
        if (activePublisher === undefined) {
          throw new MachineUnavailable({ machineId: options.machine.id })
        }
        const afterPublish = await options.prepareSnapshot(client, snapshot, signal)
        if (stopped || signal.aborted) return
        activePublisher.publish(snapshot)
        afterPublish?.()
      },
      onClosed: reconnecting,
    }), (abort) => { abortStream = abort }, (error) => {
      if (error instanceof DaemonStreamCleanupError) cleanupFailure = error
    }))
    publisher = undefined
    if (Either.isLeft(result) && (result.left instanceof DaemonStreamCleanupError || result.left instanceof StreamObjectError)) {
      park(result.left)
      return
    }
    if (stopped) return
    reconnecting()
    if (!opened) failedOpens += 1
  })

  const closeAdmission = () => {
    stopped = true
    abortStream?.()
    abortWait?.()
    completeRequest({ client: undefined })
  }

  const lifecycle = options.runtime.runFork(Effect.gen(function*() {
    yield* nextRequest
    while (!stopped) {
      const needsDeployment = adoptedClient === undefined || failedOpens >= 3
      yield* (needsDeployment ? converge : stream).pipe(
        Effect.catchAllCause((cause) => {
          if (Cause.isInterruptedOnly(cause)) return Effect.failCause(cause)
          return Effect.gen(function*() {
            if (stopped) return
            const error = Cause.squash(cause)
            park(error)
            yield* deliver({ error })
          })
        }),
      )
      if (stopped) break
      if (parked?.cleanup) {
        yield* Effect.never
      } else if (parked?.error instanceof StreamObjectError) {
        yield* nextRequest
      } else if (needsDeployment && adoptedClient !== undefined) {
        // Successful deployment flows directly into its first stream.
        continue
      } else {
        const paused = yield* Effect.either(retry)
        if (Either.isLeft(paused) && !stopped) {
          park(paused.left)
          yield* deliver({ error: paused.left })
          yield* nextRequest
        }
      }
    }
  }).pipe(Effect.ensuring(Effect.zipRight(Effect.sync(() => {
    stopped = true
    adoptedClient = undefined
    parked = undefined
    abortStream = undefined
    abortWait = undefined
    completeRequest({ client: undefined })
  }), Queue.shutdown(requests))),
    Effect.ensuring(Effect.suspend(() => cleanupFailure === undefined
      ? Effect.void : Effect.die(cleanupFailure))),
  ), closeAdmission)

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
      if (requested !== undefined) return requested.promise
      const request = createRequest()
      requested = request
      if (!deploying) {
        // Foreign adapters retain the existing synchronous abort notification.
        Queue.unsafeOffer(requests, request)
        abortWait?.()
      }
      return request.promise
    },
    stop: () => {
      if (stopping !== undefined) return stopping
      closeAdmission()
      stopping = lifecycle.interrupt().then((exit) => {
        if (Exit.isFailure(exit) && !Cause.isInterruptedOnly(exit.cause)) {
          throw Cause.squash(exit.cause)
        }
        if (cleanupFailure !== undefined) throw cleanupFailure
      })
      return stopping
    },
  }
}
