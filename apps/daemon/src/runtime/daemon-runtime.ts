import { Cause, Effect, ExecutionStrategy, Exit, Fiber, Runtime, Scope } from "effect"
import { caution, type Report } from "./report"
import { PHASE_BUDGET_MS } from "./shutdown-budget"
import type { Timers } from "./timers"

export type Phase = "services" | "hosting" | "sessions" | "merger" | "writer"
const phases: readonly Phase[] = ["services", "hosting", "sessions", "merger", "writer"]

export type DrainProgress = {
  readonly draining: readonly Phase[]
  readonly waiting: readonly Phase[]
}

export type StopReason = "shutdown" | "ordinary"

export type DaemonScope = {
  child(closeAdmission?: (reason: StopReason) => void, beforeDrain?: (reason: StopReason) => void | Promise<void>): DaemonScope
  own(stop: (reason: StopReason) => void | Promise<void>): void
  runFork<A, E>(effect: Effect.Effect<A, E>, closeAdmission?: (reason: StopReason) => void): Fiber.RuntimeFiber<A, E>
  close(): Promise<void>
  /** Hears the runtime's shutdown begin, once — at once when it already has.
   *  A stop under way with the "ordinary" reason uses it to switch to its
   *  shutdown bounds. Needs no admission; returns the way to stop listening. */
  onShutdown(listener: () => void): () => void
  /** Says work that ignored its stop was let go after `boundMs`: a running
   *  daemon calls `running`, a shutting-down one notes it as shutdown's. */
  letGo(work: { readonly what: string; readonly boundMs: number }, running: () => void): void
  readonly activeChildren: number
  readonly accepting: boolean
}

type Owner = { scope: Scope.CloseableScope; begin: Set<() => void> }

const scopeFailure = (cause: Cause.Cause<unknown>): unknown => {
  const errors = [...new Set([...Cause.failures(cause), ...Cause.defects(cause)].reverse())]
  return errors.length === 1 ? errors[0] : new AggregateError(errors, "Daemon scope cleanup did not finish cleanly.")
}

export const spokenList = (words: readonly string[], conjunction: "and" | "or"): string =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${conjunction} ${words.at(-1)}`

export class PhaseAbandoned extends Error {
  constructor(phase: Phase, deadlineMs: number) {
    super(`The ${phase} phase did not drain by its deadline, ${deadlineMs} ms into shutdown; the phases after it drained without it.`)
    this.name = "PhaseAbandoned"
  }
}

const ABANDONED = Symbol("abandoned")

const armPhaseDeadlines = (timers: Timers) => {
  let offset = 0
  const armed = phases.map((phase) => {
    offset += PHASE_BUDGET_MS[phase]
    const deadlineMs = offset
    const expired = Promise.withResolvers<typeof ABANDONED>()
    const timer = timers.setTimeout(() => expired.resolve(ABANDONED), deadlineMs)
    return [phase, { deadlineMs, expired: expired.promise, timer }] as const
  })
  const byPhase = new Map(armed)
  return {
    of: (phase: Phase) => byPhase.get(phase)!,
    clear: () => { for (const [, { timer }] of armed) timers.clearTimeout(timer) },
  }
}

export class DaemonStartupInterrupted extends Error {
  constructor() {
    super("Daemon startup was interrupted by shutdown.")
    this.name = "DaemonStartupInterrupted"
  }
}

export const createDaemonRuntime = (options: { readonly note: Report } = { note: caution }) => {
  const runtime = Effect.runSync(Effect.runtime<never>())
  const sync = Runtime.runSync(runtime)
  const fork = Runtime.runFork(runtime)
  const runPromise = Runtime.runPromise(runtime)
  const runPromiseExit = Runtime.runPromiseExit(runtime)
  const layers = new Map(phases.map((phase) => [phase, {
    scope: sync(Scope.make(ExecutionStrategy.parallel)),
    begin: new Set<() => void>(),
    closing: false,
    drained: false,
  }]))
  const beginLayer = (phase: Phase) => {
    const layer = layers.get(phase)!
    if (layer.closing) return
    layer.closing = true
    for (const begin of layer.begin) begin()
  }
  const drainLayer = (phase: Phase): Promise<unknown[]> => {
    const layer = layers.get(phase)!
    beginLayer(phase)
    return runPromiseExit(Scope.close(layer.scope, Exit.void)).then((exit) => {
      layer.drained = true
      return Exit.isFailure(exit) ? [...Cause.failures(exit.cause), ...Cause.defects(exit.cause)] : []
    })
  }
  let stopping = false
  let disposed: Promise<void> | undefined
  let booting: Promise<unknown> | undefined
  const stopReason = (): StopReason => stopping ? "shutdown" : "ordinary"
  const shutdownListeners = new Set<() => void>()
  const onShutdown = (listener: () => void): (() => void) => {
    if (stopping) {
      listener()
      return () => {}
    }
    shutdownListeners.add(listener)
    return () => { shutdownListeners.delete(listener) }
  }
  const letGo: DaemonScope["letGo"] = ({ what, boundMs }, running) => {
    if (stopping) options.note(`[tend] shutdown let go of the ${what} after ${boundMs / 1000} s.`)
    else running()
  }
  const announceShutdown = (): unknown[] => {
    const heard = [...shutdownListeners]
    shutdownListeners.clear()
    const failures: unknown[] = []
    for (const listener of heard) {
      try { listener() } catch (error) { failures.push(error) }
    }
    return failures
  }

  const addOwner = (owner: Owner, stop: (reason: StopReason) => void | Promise<void>) => {
    let result: Promise<void> | undefined
    const begin = () => {
      if (result !== undefined) return
      try { result = Promise.resolve(stop(stopReason())) }
      catch (error) { result = Promise.reject(error) }
      void result.catch(() => undefined)
      owner.begin.delete(begin)
    }
    sync(Scope.addFinalizer(owner.scope, Effect.promise(() => { begin(); return result! })))
    owner.begin.add(begin)
    return begin
  }
  const own = (stop: (reason: StopReason) => void | Promise<void>, phase: Phase = "services") => {
    const layer = layers.get(phase)!
    const begin = addOwner(layer, stop)
    if (layer.closing) begin()
  }
  const checkpoint = () => {
    if (stopping) throw new DaemonStartupInterrupted()
  }
  const makeScope = (
    parent: Owner,
    closeAdmission?: (reason: StopReason) => void,
    detached?: () => void,
    parentAccepting: () => boolean = () => true,
    beforeDrain?: (reason: StopReason) => void | Promise<void>,
  ): DaemonScope => {
    const registration = sync(Scope.fork(parent.scope, ExecutionStrategy.sequential))
    const state: Owner = { scope: sync(Scope.make(ExecutionStrategy.parallel)), begin: new Set() }
    const children = new Set<DaemonScope>()
    const drained = Promise.withResolvers<void>()
    void drained.promise.catch(() => undefined)
    let closing: Promise<void> | undefined
    const close = (): Promise<void> => {
      if (closing !== undefined) return closing
      const completion = Promise.withResolvers<void>()
      closing = completion.promise
      void closing.catch(() => undefined)
      const reason = stopReason()
      try { closeAdmission?.(reason) } catch (error) {
        sync(Scope.addFinalizer(state.scope, Effect.die(error)))
      }
      const drain = () => {
        for (const begin of state.begin) begin()
        parent.begin.delete(begin)
        void runPromiseExit(Scope.close(state.scope, Exit.void)).then(async exit => {
          if (Exit.isFailure(exit)) throw scopeFailure(exit.cause)
          drained.resolve()
          await runPromise(Scope.close(registration, Exit.void))
          detached?.()
          completion.resolve()
        }).catch(error => { drained.reject(error); completion.reject(error) })
      }
      if (beforeDrain === undefined) drain()
      else void (async () => {
        try { await beforeDrain(reason) } catch (error) {
          sync(Scope.addFinalizer(state.scope, Effect.die(error)))
        }
        drain()
      })()
      return closing
    }
    const begin = () => { void close() }
    sync(Scope.addFinalizer(registration, Effect.promise(() => { void close(); return drained.promise })))
    parent.begin.add(begin)
    const admit = () => {
      if (closing !== undefined) throw new Error("The daemon scope is closed.")
      checkpoint()
      if (!parentAccepting()) throw new Error("The daemon scope is closed.")
    }
    const owner: DaemonScope = {
      child: (onClose, beforeDrain) => {
        admit()
        const child = makeScope(state, onClose, () => children.delete(child), () => owner.accepting, beforeDrain)
        children.add(child)
        return child
      },
      own: (stop) => {
        admit()
        addOwner(state, stop)
      },
      runFork: <A, E>(effect: Effect.Effect<A, E>, onClose?: (reason: StopReason) => void) => {
        const job = owner.child(onClose)
        const launched = Promise.withResolvers<Fiber.RuntimeFiber<A, E>>()
        void launched.promise.catch(() => undefined)
        job.own(async () => {
          const fiber = await launched.promise
          const exit = await runPromise(Fiber.interrupt(fiber))
          if (Exit.isFailure(exit) && !Cause.isInterruptedOnly(exit.cause)) throw scopeFailure(exit.cause)
        })
        const fiber = fork(effect)
        launched.resolve(fiber)
        fiber.addObserver(() => { void job.close() })
        return fiber
      },
      close,
      onShutdown,
      letGo,
      get activeChildren() { return children.size },
      get accepting() { return closing === undefined && !stopping && parentAccepting() },
    }
    return owner
  }
  const runFork = <A, E>(effect: Effect.Effect<A, E>, closeAdmission?: (reason: StopReason) => void) => {
    if (stopping) throw new Error("The daemon runtime is stopping; new work is refused.")
    const fiber = fork(effect)
    const layer = layers.get("services")!
    const scope = sync(Scope.fork(layer.scope, ExecutionStrategy.sequential))
    let interrupted: Promise<Exit.Exit<A, E>> | undefined
    const interrupt = () => interrupted ??= runPromise(Fiber.interrupt(fiber))
    const begin = () => { closeAdmission?.(stopReason()); void interrupt() }
    layer.begin.add(begin)
    sync(Scope.addFinalizer(scope, Effect.promise(async () => {
      layer.begin.delete(begin)
      const exit = await interrupt()
      if (Exit.isFailure(exit) && !Cause.isInterruptedOnly(exit.cause)) {
        throw Cause.squash(exit.cause)
      }
    })))
    fiber.addObserver(() => {
      layer.begin.delete(begin)
      if (!layer.closing) fork(Scope.close(scope, Exit.void))
    })
    return { fiber, interrupt }
  }
  const drain = (timers: Timers | undefined): Promise<void> => {
    if (disposed !== undefined) return disposed
    stopping = true
    const tightening = announceShutdown()
    const deadlines = timers === undefined ? undefined : armPhaseDeadlines(timers)
    const within = <A>(phase: Phase, work: Promise<A>): Promise<A | typeof ABANDONED> =>
      deadlines === undefined ? work : Promise.race([work, deadlines.of(phase).expired])
    disposed = (async () => {
      const failures: unknown[] = [...tightening]
      const unclean: Phase[] = []
      try {
        await within("services", booting?.catch(() => undefined) ?? Promise.resolve())
        for (const phase of phases) {
          const outcome = await within(phase, drainLayer(phase))
          if (outcome === ABANDONED) failures.push(new PhaseAbandoned(phase, deadlines!.of(phase).deadlineMs))
          else failures.push(...outcome)
          if (outcome === ABANDONED || outcome.length > 0) unclean.push(phase)
        }
      } finally { deadlines?.clear() }
      if (failures.length > 0) {
        throw new AggregateError(failures,
          `Daemon cleanup did not finish cleanly in the ${spokenList(unclean, "and")} phase${unclean.length === 1 ? "" : "s"}.`)
      }
    })()
    beginLayer("services")
    return disposed
  }
  const drainProgress = (): DrainProgress => ({
    draining: phases.filter(phase => layers.get(phase)!.closing && !layers.get(phase)!.drained),
    waiting: stopping ? phases.filter(phase => !layers.get(phase)!.closing) : [],
  })
  return {
    own,
    onShutdown,
    drainProgress,
    scope: (phase: Phase): DaemonScope => { checkpoint(); return makeScope(layers.get(phase)!) },
    checkpoint,
    runSync: <A, E>(effect: Effect.Effect<A, E>) => { checkpoint(); return sync(effect) },
    runFork,
    runPromise: <A, E>(effect: Effect.Effect<A, E>): Promise<A> => {
      try {
        const { fiber } = runFork(effect)
        return runPromise(Fiber.join(fiber))
      } catch (error) { return Promise.reject(error) }
    },
    boot: <A>(start: () => Promise<A>): Promise<A> => {
      if (booting !== undefined) throw new Error("Daemon boot already started.")
      checkpoint()
      const running = start().then((value) => { checkpoint(); return value })
      booting = running
      void running.catch(() => undefined)
      return running
    },
    dispose: (): Promise<void> => drain(undefined),
    shutdown: (timers: Timers): Promise<void> => drain(timers),
  }
}

export type DaemonRuntime = ReturnType<typeof createDaemonRuntime>
