import { Cause, Effect, ExecutionStrategy, Exit, Fiber, Runtime, Scope } from "effect"

type Phase = "services" | "hosting" | "sessions" | "merger" | "writer"
const phases: readonly Phase[] = ["services", "hosting", "sessions", "merger", "writer"]

export type DaemonScope = {
  /** Close admission immediately; an optional gate precedes this scope's
   * descendant drain, without delaying an explicitly closed descendant. */
  child(closeAdmission?: () => void, beforeDrain?: () => void | Promise<void>): DaemonScope
  own(stop: () => void | Promise<void>): void
  runFork<A, E>(effect: Effect.Effect<A, E>, closeAdmission?: () => void): Fiber.RuntimeFiber<A, E>
  close(): Promise<void>
  /** Pending and failed children; successful retirement detaches immediately. */
  readonly activeChildren: number
  readonly accepting: boolean
}

/** An Effect scope holding the finalizers plus the synchronous index that
 * starts each owner's same finalizer as soon as its holder begins closing. */
type Owner = { scope: Scope.CloseableScope; begin: Set<() => void> }

const scopeFailure = (cause: Cause.Cause<unknown>): unknown => {
  // Scope runs finalizers in reverse registration order. Preserve acquisition
  // order at the Promise boundary, and do not collapse sibling failures.
  const errors = [...new Set([...Cause.failures(cause), ...Cause.defects(cause)].reverse())]
  return errors.length === 1 ? errors[0] : new AggregateError(errors, "Daemon scope cleanup did not finish cleanly.")
}

export class DaemonStartupInterrupted extends Error {
  constructor() {
    super("Daemon startup was interrupted by shutdown.")
    this.name = "DaemonStartupInterrupted"
  }
}

/** Internal daemon boundary. Scopes own the finalizers; the callback index only
 * starts each legacy owner's same finalizer synchronously within its layer. */
export const createDaemonRuntime = () => {
  const runtime = Effect.runSync(Effect.runtime<never>())
  const sync = Runtime.runSync(runtime)
  const fork = Runtime.runFork(runtime)
  const runPromise = Runtime.runPromise(runtime)
  const runPromiseExit = Runtime.runPromiseExit(runtime)
  const root = sync(Scope.make())
  const layers = new Map(phases.map((phase) => [phase, {
    scope: sync(Scope.make(ExecutionStrategy.parallel)),
    begin: new Set<() => void>(),
    closing: false,
  }]))
  const beginLayer = (phase: Phase) => {
    const layer = layers.get(phase)!
    if (layer.closing) return
    layer.closing = true
    for (const begin of layer.begin) begin()
  }
  for (const phase of [...phases].reverse()) {
    sync(Scope.addFinalizer(root, Effect.zipRight(
      Effect.sync(() => beginLayer(phase)),
      Scope.close(layers.get(phase)!.scope, Exit.void),
    )))
  }
  let stopping = false
  let disposed: Promise<void> | undefined
  let booting: Promise<unknown> | undefined

  /** Register `stop` with an owner. Its begin callback and its finalizer start
   * the same single execution, whichever comes first. */
  const addOwner = (owner: Owner, stop: () => void | Promise<void>) => {
    let result: Promise<void> | undefined
    const begin = () => {
      if (result !== undefined) return
      try { result = Promise.resolve(stop()) }
      catch (error) { result = Promise.reject(error) }
      void result.catch(() => undefined)
      owner.begin.delete(begin)
    }
    sync(Scope.addFinalizer(owner.scope, Effect.promise(() => { begin(); return result! })))
    owner.begin.add(begin)
    return begin
  }
  // Unlike a scope, a layer keeps taking custody after it begins closing, so
  // boot's late acquisitions still drain ahead of their dependencies.
  const own = (stop: () => void | Promise<void>, phase: Phase = "services") => {
    const layer = layers.get(phase)!
    const begin = addOwner(layer, stop)
    if (layer.closing) begin()
  }
  const checkpoint = () => {
    if (stopping) throw new DaemonStartupInterrupted()
  }
  const makeScope = (
    parent: Owner,
    closeAdmission?: () => void,
    detached?: () => void,
    parentAccepting: () => boolean = () => true,
    beforeDrain?: () => void | Promise<void>,
  ): DaemonScope => {
    // Keep the registration open until the actual drain finishes. Scope.close
    // alone is idempotent, but a second close does not join its first execution.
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
      try { closeAdmission?.() } catch (error) {
        sync(Scope.addFinalizer(state.scope, Effect.die(error)))
      }
      const drain = () => {
        for (const begin of state.begin) begin()
        parent.begin.delete(begin)
        void runPromiseExit(Scope.close(state.scope, Exit.void)).then(async exit => {
          if (Exit.isFailure(exit)) throw scopeFailure(exit.cause)
          // Release the registration only after its resource drain is complete.
          drained.resolve()
          await runPromise(Scope.close(registration, Exit.void))
          detached?.()
          completion.resolve()
        }).catch(error => { drained.reject(error); completion.reject(error) })
      }
      if (beforeDrain === undefined) drain()
      else void (async () => {
        try { await beforeDrain() } catch (error) {
          sync(Scope.addFinalizer(state.scope, Effect.die(error)))
        }
        drain()
      })()
      return closing
    }
    const begin = () => { void close() }
    sync(Scope.addFinalizer(registration, Effect.promise(() => { void close(); return drained.promise })))
    parent.begin.add(begin)
    // Refusal order is part of the contract: this scope's own closure, then
    // root shutdown, then an ancestor's closure.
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
      runFork: <A, E>(effect: Effect.Effect<A, E>, onClose?: () => void) => {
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
      get activeChildren() { return children.size },
      get accepting() { return closing === undefined && !stopping && parentAccepting() },
    }
    return owner
  }
  const runFork = <A, E>(effect: Effect.Effect<A, E>, closeAdmission?: () => void) => {
    if (stopping) throw new Error("The daemon runtime is stopping; new work is refused.")
    const fiber = fork(effect)
    const layer = layers.get("services")!
    // Completed jobs remove their callback/finalizer through their own scope.
    const scope = sync(Scope.fork(layer.scope, ExecutionStrategy.sequential))
    let interrupted: Promise<Exit.Exit<A, E>> | undefined
    const interrupt = () => interrupted ??= runPromise(Fiber.interrupt(fiber))
    const begin = () => { closeAdmission?.(); void interrupt() }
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
  return {
    own,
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
    dispose: (): Promise<void> => {
      if (disposed !== undefined) return disposed
      stopping = true
      // The drain suspends immediately, so its promise is published before any
      // stop callback started below can reenter and expect the same one.
      disposed = (async () => {
        await booting?.catch(() => undefined)
        const exit = await runPromiseExit(Scope.close(root, Exit.void))
        if (Exit.isFailure(exit)) {
          throw new AggregateError([...Cause.failures(exit.cause), ...Cause.defects(exit.cause)],
            "Daemon cleanup did not finish cleanly.")
        }
      })()
      beginLayer("services")
      return disposed
    },
  }
}

export type DaemonRuntime = ReturnType<typeof createDaemonRuntime>
