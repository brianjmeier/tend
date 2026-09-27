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
import { RECONNECT_GRACE_MS, type ConnectionFailureReason, type ConnectionState } from "../../../../packages/protocol/src/connection-state"
import { reporterOf, type Report } from "../runtime/report"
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
  /** Start the redial over from its first rung, now: the pause in flight
   *  is cut, the attempt count and the grace window begin again. What a
   *  wake from sleep or a network-path change asks for. */
  rearm(): void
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
  readonly now?: () => number
  /** How long reconnecting is narrated as ordinary before it reads as
   *  `exhausted`; the redial itself never stops. */
  readonly graceMs?: number
  readonly report?: Report
  readonly onLinkUp?: () => void
}): RemoteMachineSupervisor => {
  const now = options.now ?? Date.now
  const graceMs = options.graceMs ?? RECONNECT_GRACE_MS
  const report = reporterOf(options.report)
  const requests = options.runtime.runSync(Queue.sliding<Request>(1))
  /* A re-arm cuts the pause between attempts; one pending marker is enough. */
  const rearms = options.runtime.runSync(Queue.sliding<true>(1))
  /* Whether the loop is sitting out the pause between attempts — the only
     wait a re-arm has to cut; a marker offered while the stream is up would
     otherwise skip the first pause after a drop hours later. */
  let pausing = false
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

  /* The typed state (CS-03): attempts are counted from the moment the
     machine stopped answering, each failure names its reason, and past the
     grace window the same failure reads as exhaustion. */
  let attempts = 0
  let disconnectedSince: number | undefined
  let lastReason: ConnectionFailureReason | undefined
  const setState = (state: ConnectionState): void => {
    if (!stopped) options.snapshots.setState(state)
  }
  const reasonOf = (error: unknown): ConnectionFailureReason =>
    error instanceof MachineUnavailable && error.reason !== undefined ? error.reason : "transport"
  /** The machine stopped answering, or an attempt to reach it failed. */
  const failed = (error?: unknown): void => {
    if (stopped) return
    disconnectedSince ??= now()
    attempts += 1
    if (error !== undefined) lastReason = reasonOf(error)
    if (lastReason === "daemon-not-running") {
      setState({ kind: "daemon-not-running" })
    } else if (now() - disconnectedSince >= graceMs) {
      setState({ kind: "exhausted", attempts })
    } else {
      setState({ kind: "reconnect-failed", attempt: attempts, reason: lastReason ?? "transport" })
    }
  }
  /** The next attempt begins. */
  const attempting = (): void => {
    if (stopped || disconnectedSince === undefined) return
    setState({ kind: "reconnecting", attempt: attempts + 1, ...(lastReason === undefined ? {} : { reason: lastReason }) })
  }
  /** The stream opened: the count starts over. The frame itself stays
   *  until the recovered stream publishes — the merger flips it on the
   *  first snapshot, so a stream that opens and never delivers is not
   *  narrated as connected. */
  const connected = (): void => {
    attempts = 0
    disconnectedSince = undefined
    lastReason = undefined
  }
  /** The stream ended; a capacity refusal is distinct from a dropped socket. */
  const reconnecting = (reason: ConnectionFailureReason = "transport"): void => {
    if (stopped) return
    if (disconnectedSince === undefined) {
      disconnectedSince = now()
      lastReason = reason
      setState({ kind: "reconnecting", attempt: 1, reason })
    } else if (lastReason !== reason) {
      lastReason = reason
      setState({ kind: "reconnecting", attempt: attempts + 1, reason })
    } else {
      options.snapshots.setState("reconnecting")
    }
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
    if (Option.isSome(yield* Queue.poll(rearms))) return
    // A request or a re-arm interrupts the scoped wait, including its foreign cleanup.
    yield* Effect.raceFirst(nextRequest, Effect.raceFirst(pause, Queue.take(rearms)))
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
    attempting()
    const deployed = yield* Effect.either(owned(() => options.machine.deployDaemon())).pipe(
      Effect.ensuring(Effect.sync(() => { deploying = false })),
    )
    if (stopped) return
    if (Either.isLeft(deployed)) {
      if (isMachineUnavailable(deployed.left, options.machine.id)) {
        failed(deployed.left)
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
    options.onLinkUp?.()
    yield* deliver({ client: deployed.right })
  })

  const stream = Effect.gen(function*() {
    const client = adoptedClient
    if (client === undefined) return
    let opened = false
    let closed = false
    let closeReason: ConnectionFailureReason | undefined
    let publisher: ReturnType<RemoteSnapshotMachine["beginStream"]> | undefined
    attempting()
    const result = yield* Effect.either(owned((signal) => client.readSnapshots({
      signal,
      onOpen: ({ daemonInstanceId, streamId }) => {
        if (stopped || signal.aborted) return
        opened = true
        failedOpens = 0
        backoff.reset()
        publisher = options.snapshots.beginStream(daemonInstanceId, streamId)
        connected()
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
      onClosed: reason => { closed = true; closeReason = reason; reconnecting(reason) },
    }), (abort) => { abortStream = abort }, (error) => {
      if (error instanceof DaemonStreamCleanupError) cleanupFailure = error
    }))
    publisher = undefined
    if (Either.isLeft(result) && (result.left instanceof DaemonStreamCleanupError || result.left instanceof StreamObjectError)) {
      park(result.left)
      return
    }
    if (stopped) return
    if (Either.isLeft(result)) failed(result.left)
    else if (!closed) reconnecting()
    /* A busy object is an application-capacity refusal, not evidence that
       the SSH master or forward failed to open. Retry on the adopted client. */
    if (!opened && closeReason !== "backpressure") failedOpens += 1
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
        pausing = true
        const paused = yield* Effect.either(retry).pipe(
          Effect.ensuring(Effect.sync(() => { pausing = false })),
        )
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
  }), Effect.zipRight(Queue.shutdown(requests), Queue.shutdown(rearms)))),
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
    rearm: () => {
      if (stopped) return
      backoff.reset()
      attempts = 0
      if (disconnectedSince !== undefined) disconnectedSince = now()
      /* A parked fatal is retried too: the wake is the person's hand. A
         cleanup failure or a deterministic refusal stays parked. */
      if (parked !== undefined && !parked.cleanup && !(parked.error instanceof StreamObjectError)) parked = undefined
      /* An attempt in flight bounds itself and, failing, pauses on the
         reset ladder's first rung; only a pause already under way is cut. */
      if (pausing && !Queue.unsafeOffer(rearms, true)) {
        report(`[tend] machine ${options.machine.id} could not be re-armed: the supervisor is closed.`)
      }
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
