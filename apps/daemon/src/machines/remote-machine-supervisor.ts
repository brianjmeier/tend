
import { StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
import { Cause, Effect, Either, Exit, Option, Queue } from "effect"

import type { DaemonRuntime } from "../runtime/daemon-runtime"
import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import { failureDetail, ForwardNotListening, isMachineUnavailable, MachineUnavailable, plainCauseOf } from "./machine-failures"
import { convergenceBackoff } from "../runtime/backoff-schedules"
import { RECONNECT_GRACE_MS, type ConnectionFailureReason, type ConnectionState } from "../../../../packages/protocol/src/connection-state"
import { reporterOf, type Report } from "../runtime/report"
import type { MachineSettling, RemoteSnapshotMachine } from "../../../../packages/protocol/src/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"
import type { Convergence } from "./machine-provisioner"
import { createMachineUpdate } from "./machine-update"
import { MACHINE_ALERT_AFTER_MS, outOfReachCauseOf, outOfReachStanding } from "./machine-reach"

type AttemptResult =
  | { readonly client: DaemonChannelClient | undefined }
  | { readonly error: unknown }

type Request = {
  readonly promise: Promise<DaemonChannelClient | undefined>
  complete(result: AttemptResult): void
}

const createRequest = (): Request => {
  const { promise, resolve, reject } = Promise.withResolvers<DaemonChannelClient | undefined>()
  void promise.catch(() => undefined)
  return {
    promise,
    complete: (result) => "error" in result ? reject(result.error) : resolve(result.client),
  }
}

const PROBE_MISSES_TO_REDIAL = 3
const PROBE_SPACING_MS = 15_000

export const DEPLOY_ATTEMPT_BOUND_MS = 15 * 60_000
export const STREAM_OPEN_BOUND_MS = 2 * 60_000

type AttemptPhase = "deploying" | "opening the snapshot stream"

export type RemoteMachineSupervisor = {
  currentClient(): DaemonChannelClient | undefined
  unreachableCause(): string | undefined
  linkGeneration(): number
  daemonInstance(): string | undefined
  connect(): Promise<DaemonChannelClient | undefined>
  updatingTo(): string | null
  probe(): void
  rearm(): void
  stop(): Promise<void>
}

export const createRemoteMachineSupervisor = (options: {
  readonly runtime: DaemonRuntime
  readonly machine: {
    readonly id: string
    deployDaemon(converging: (convergence: Convergence) => void, cancel: AbortSignal): Promise<DaemonChannelClient>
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
  readonly attemptWait?: (
    milliseconds: number,
    signal: AbortSignal,
  ) => Promise<void>
  readonly now?: () => number
  readonly graceMs?: number
  readonly report?: Report
  readonly onLinkUp?: () => void
}): RemoteMachineSupervisor => {
  const now = options.now ?? Date.now
  const runtimeWait = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) { resolve(); return }
    const sleeping = options.runtime.runFork(Effect.sleep(milliseconds))
    const interrupt = () => { void sleeping.interrupt().catch((error: unknown) => report(`[tend] a pause of machine ${options.machine.id} did not stop:`, error)) }
    signal.addEventListener("abort", interrupt, { once: true })
    sleeping.fiber.addObserver(() => { signal.removeEventListener("abort", interrupt); resolve() })
  })
  const probeWait = options.wait ?? runtimeWait
  const attemptWait = options.attemptWait ?? runtimeWait
  const graceMs = options.graceMs ?? RECONNECT_GRACE_MS
  const report = reporterOf(options.report)
  const requests = options.runtime.runSync(Queue.sliding<Request>(1))
  const rearms = options.runtime.runSync(Queue.sliding<true>(1))
  let pausing = false
  let rearmedMidAttempt = false
  let requested: Request | undefined
  let deploying = false
  let adoptedClient: DaemonChannelClient | undefined
  let parked:
    | { readonly error: unknown; observed: boolean; readonly cleanup: boolean }
    | undefined
  let abortStream: (() => void) | undefined
  let abortWait: (() => void) | undefined
  let failedOpens = 0
  let linkGeneration = 0
  let daemonInstance: string | undefined
  const backoff = convergenceBackoff()
  let stopped = false
  let stopping: Promise<void> | undefined
  let cleanupFailure: unknown
  let probing: AbortController | undefined
  let probedAt: number | undefined

  const completeRequest = (result: AttemptResult): void => {
    const request = requested
    requested = undefined
    request?.complete(result)
  }

  const deliver = (result: AttemptResult) => requested === undefined
    ? Effect.void
    : Effect.promise(async () => { completeRequest(result) })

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

  let cancelAttempt: ((why: string) => void) | undefined
  let attemptPhase: AttemptPhase = "deploying"
  let started = false
  let rearmOutstanding = false

  const bounded = <A>(
    phase: AttemptPhase,
    boundMs: number,
    start: (signal: AbortSignal, settled: () => void) => Promise<A>,
  ) => (outer: AbortSignal): Promise<A> => {
    attemptPhase = phase
    const attempt = new AbortController()
    const bound = new AbortController()
    const abandoned = Promise.withResolvers<never>()
    const cancel = (why: string): void => {
      if (attempt.signal.aborted) return
      bound.abort()
      attempt.abort()
      abandoned.reject(new MachineUnavailable({ machineId: options.machine.id, cause: new Error(why) }))
    }
    const settled = (): void => {
      bound.abort()
      if (cancelAttempt === cancel) cancelAttempt = undefined
    }
    const followOuter = (): void => attempt.abort()
    cancelAttempt = cancel
    outer.addEventListener("abort", followOuter, { once: true })
    void attemptWait(boundMs, bound.signal).then(
      () => { if (!bound.signal.aborted) cancel(`no answer within ${boundMs / 1000} s`) },
      (error: unknown) => report(`[tend] the attempt bound of machine ${options.machine.id} failed:`, error),
    )
    const running = new Promise<A>((resolve) => { resolve(start(attempt.signal, settled)) })
    void running.catch((error: unknown) => {
      if (error instanceof DaemonStreamCleanupError) cleanupFailure = error
    })
    return Promise.race([running, abandoned.promise]).finally(() => {
      outer.removeEventListener("abort", followOuter)
      settled()
    })
  }

  let attempts = 0
  let disconnectedSince: number | undefined
  let lastReason: ConnectionFailureReason | undefined
  let lastCause: string | undefined
  const caused = (): { readonly cause?: string } => lastCause === undefined ? {} : { cause: lastCause }
  const update = createMachineUpdate()
  const setState = (state: ConnectionState | "reconnecting"): void => {
    if (!stopped && update.to() === null) options.snapshots.setState(state)
  }
  const publishUpdate = (state: ConnectionState | MachineSettling | null): void => {
    if (!stopped && state !== null) options.snapshots.setState(state)
  }
  let outOfReach: { readonly since: number; cause: string } | undefined
  let alertWatch: AbortController | undefined
  const publishReach = (): void => {
    if (stopped) return
    options.snapshots.setOutOfReach(outOfReach === undefined ? null : outOfReachStanding(outOfReach.since, outOfReach.cause, now()))
  }
  const unreached = (failure: unknown): void => {
    if (stopped) return
    const cause = outOfReachCauseOf(failure)
    if (outOfReach === undefined) {
      outOfReach = { since: now(), cause }
      const watch = new AbortController()
      alertWatch = watch
      void attemptWait(MACHINE_ALERT_AFTER_MS, watch.signal).then(
        () => { if (!watch.signal.aborted) publishReach() },
        (error: unknown) => { if (!watch.signal.aborted) report(`[tend] the out-of-reach watch of machine ${options.machine.id} failed:`, error) },
      )
    } else {
      outOfReach.cause = cause
    }
    publishReach()
  }
  const reached = (): void => {
    alertWatch?.abort()
    alertWatch = undefined
    if (outOfReach === undefined) return
    outOfReach = undefined
    publishReach()
  }
  const reasonOf = (error: unknown): ConnectionFailureReason =>
    error instanceof MachineUnavailable && error.reason !== undefined ? error.reason : "transport"
  const failed = (error?: unknown): void => {
    if (stopped) return
    update.drop()
    disconnectedSince ??= now()
    attempts += 1
    if (error !== undefined) {
      lastReason = reasonOf(error)
      lastCause = plainCauseOf(error)
    }
    rearmOutstanding = false
    report(`[tend] machine ${options.machine.id} attempt ${attempts} failed while ${attemptPhase}:`, failureDetail(error ?? lastReason ?? "transport"))
    unreached(error ?? lastReason ?? "transport")
    if (lastReason === "daemon-not-running") {
      setState({ kind: "daemon-not-running" })
    } else if (now() - disconnectedSince >= graceMs) {
      setState({ kind: "exhausted", attempts, ...(lastReason === undefined ? {} : { reason: lastReason }), ...caused() })
    } else {
      setState({ kind: "reconnect-failed", attempt: attempts, reason: lastReason ?? "transport", ...caused() })
    }
  }
  const attempting = (): void => {
    if (stopped || disconnectedSince === undefined) return
    setState({ kind: "reconnecting", attempt: attempts + 1, ...(lastReason === undefined ? {} : { reason: lastReason }), ...caused() })
  }
  const signedOut = (): boolean => disconnectedSince !== undefined && lastReason === "auth-required"
  const connected = (): void => {
    if (rearmOutstanding || attempts > 0) {
      report(`[tend] machine ${options.machine.id} connected${attempts > 0 ? ` after ${attempts} failed attempt(s)` : ""}.`)
    }
    rearmOutstanding = false
    rearmedMidAttempt = false
    attempts = 0
    disconnectedSince = undefined
    lastReason = undefined
    lastCause = undefined
    reached()
  }
  const reconnecting = (reason: ConnectionFailureReason = "transport"): void => {
    if (stopped) return
    update.drop()
    if (disconnectedSince === undefined) {
      disconnectedSince = now()
      lastReason = reason
      lastCause = undefined
      setState({ kind: "reconnecting", attempt: 1, reason })
    } else if (lastReason !== reason) {
      lastReason = reason
      lastCause = undefined
      setState({ kind: "reconnecting", attempt: attempts + 1, reason })
    } else {
      setState("reconnecting")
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
    if (rearmedMidAttempt) {
      rearmedMidAttempt = false
      return
    }
    if (signedOut()) yield* Queue.take(rearms)
    else yield* Effect.raceFirst(nextRequest, Effect.raceFirst(pause, Queue.take(rearms)))
  })

  const park = (error: unknown): void => {
    report(`[tend] machine ${options.machine.id} attempt stopped while ${attemptPhase}:`, failureDetail(error))
    unreached(error)
    adoptedClient = undefined
    reconnecting()
    const cleanup = error instanceof DaemonStreamCleanupError
    parked = { error, observed: requested !== undefined, cleanup }
    if (cleanup) cleanupFailure = error
  }

  const converge = Effect.gen(function*() {
    deploying = true
    attempting()
    const deployed = yield* Effect.either(owned(bounded("deploying", DEPLOY_ATTEMPT_BOUND_MS, (signal) => options.machine.deployDaemon((convergence) => {
      if (!stopped) publishUpdate(update.begin(convergence))
    }, signal)))).pipe(
      Effect.ensuring(Effect.sync(() => { deploying = false })),
    )
    if (stopped) return
    if (Either.isLeft(deployed)) {
      update.drop()
      if (isMachineUnavailable(deployed.left, options.machine.id)) {
        adoptedClient = undefined
        failed(deployed.left)
        yield* deliver({ client: undefined })
      } else {
        park(deployed.left)
        yield* deliver({ error: deployed.left })
      }
      return
    }
    adoptedClient = deployed.right
    publishUpdate(update.landed())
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
    const result = yield* Effect.either(owned(bounded("opening the snapshot stream", STREAM_OPEN_BOUND_MS, (signal, settled) => client.readSnapshots({
      signal,
      onOpen: ({ daemonInstanceId, streamId }) => {
        if (stopped || signal.aborted) return
        settled()
        opened = true
        linkGeneration += 1
        daemonInstance = daemonInstanceId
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
        publishUpdate(update.answered())
      },
      onClosed: reason => { closed = true; closeReason = reason; reconnecting(reason) },
    })), (abort) => { abortStream = abort }, (error) => {
      if (error instanceof DaemonStreamCleanupError) cleanupFailure = error
    }))
    publisher = undefined
    if (Either.isLeft(result) && (result.left instanceof DaemonStreamCleanupError || result.left instanceof StreamObjectError)) {
      park(result.left)
      return
    }
    if (stopped) return
    if (Either.isLeft(result)) failed(result.left)
    else {
      report(`[tend] machine ${options.machine.id}'s snapshot stream ended (${closeReason ?? "closed"}); it redials.`)
      if (!closed) reconnecting()
    }
    const redialing = Either.isLeft(result) && result.left instanceof ForwardNotListening
    if (Either.isLeft(result) && reasonOf(result.left) === "auth-required") adoptedClient = undefined
    else if (!opened && closeReason !== "backpressure" && !redialing) failedOpens += 1
  })

  const probe = (): void => {
    const client = adoptedClient
    const closeStream = abortStream
    if (stopped || probing !== undefined || disconnectedSince !== undefined || client === undefined || closeStream === undefined) return
    if (probedAt !== undefined && now() - probedAt < backoff.peek()) return
    const controller = new AbortController()
    probing = controller
    probedAt = now()
    const current = () => !controller.signal.aborted && !stopped && adoptedClient === client && abortStream === closeStream
    void (async () => {
      for (let missed = 1; ; missed += 1) {
        if (await client.ping({ signal: controller.signal }).catch(() => false) || !current()) return
        if (missed >= PROBE_MISSES_TO_REDIAL) break
        await probeWait(PROBE_SPACING_MS, controller.signal)
        if (!current()) return
      }
      report(`[tend] machine ${options.machine.id} did not answer ${PROBE_MISSES_TO_REDIAL} link probes over ${(PROBE_MISSES_TO_REDIAL - 1) * PROBE_SPACING_MS} ms after a request failed; redialing its snapshot stream.`)
      closeStream()
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) report(`[tend] the link probe of machine ${options.machine.id} failed:`, error)
    }).finally(() => { if (probing === controller) probing = undefined })
  }

  const closeAdmission = () => {
    reached()
    stopped = true
    probing?.abort()
    abortStream?.()
    abortWait?.()
    completeRequest({ client: undefined })
  }

  const lifecycle = options.runtime.runFork(Effect.gen(function*() {
    yield* nextRequest
    started = true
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
    currentClient: () => disconnectedSince === undefined ? adoptedClient : undefined,
    unreachableCause: () => disconnectedSince === undefined ? undefined : lastCause,
    linkGeneration: () => linkGeneration,
    daemonInstance: () => daemonInstance,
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
      if (signedOut() && pausing) return Promise.resolve(undefined)
      const request = createRequest()
      requested = request
      if (!deploying) {
        Queue.unsafeOffer(requests, request)
        abortWait?.()
      }
      return request.promise
    },
    updatingTo: () => update.to(),
    probe,
    rearm: () => {
      if (stopped) return
      backoff.reset()
      attempts = 0
      if (disconnectedSince !== undefined) disconnectedSince = now()
      if (parked !== undefined && !parked.cleanup && !(parked.error instanceof StreamObjectError)) parked = undefined
      if (parked !== undefined) {
        report(`[tend] machine ${options.machine.id} cannot retry: its last attempt failed for good and needs a restart:`, failureDetail(parked.error))
        return
      }
      if (!started) {
        rearmedMidAttempt = true
        report(`[tend] machine ${options.machine.id} has nothing to retry: nothing has asked for it yet.`)
        return
      }
      if (pausing) {
        rearmOutstanding = true
        if (!Queue.unsafeOffer(rearms, true)) report(`[tend] machine ${options.machine.id} could not be re-armed: the supervisor is closed.`)
        return
      }
      if (disconnectedSince === undefined && adoptedClient !== undefined && cancelAttempt === undefined) {
        report(`[tend] machine ${options.machine.id} is already connected; there is nothing to retry.`)
        return
      }
      rearmOutstanding = true
      rearmedMidAttempt = true
      cancelAttempt?.("re-armed, so this attempt was cancelled")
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
