import { Cause, Effect, ExecutionStrategy, Exit, Runtime, Scope } from "effect"

export type Phase = "programs" | "serve" | "runs"

const TOLD_FIRST: readonly Phase[] = ["programs", "serve"]

const DRAINED_IN_ORDER: readonly Phase[] = ["serve", "programs", "runs"]

const WORDS: Readonly<Record<Phase, string>> = { serve: "serving", programs: "the programs it started", runs: "its background work" }

export type Stop = () => void | Promise<void>

export type DaemonScope = {
  child(closeAdmission: (() => void) | null): DaemonScope
  own(stop: Stop): void
  close(): Promise<void>
  readonly accepting: boolean
  readonly activeChildren: number
}

type Owner = { readonly scope: Scope.CloseableScope; readonly begin: Set<() => void> }

type Layer = Owner & { closing: boolean }

const scopeFailure = (cause: Cause.Cause<unknown>): unknown => {
  const errors = [...new Set([...Cause.failures(cause), ...Cause.defects(cause)].reverse())]
  return errors.length === 1 ? errors[0] : new AggregateError(errors, "A daemon scope did not close cleanly.")
}

export class DaemonStartupInterrupted extends Error {
  constructor() {
    super("The daemon's start was interrupted by its stop.")
    this.name = "DaemonStartupInterrupted"
  }
}

export const createDaemonRuntime = () => {
  const runtime = Effect.runSync(Effect.runtime<never>())
  const sync = Runtime.runSync(runtime)
  const runPromise = Runtime.runPromise(runtime)
  const runPromiseExit = Runtime.runPromiseExit(runtime)
  const layers = new Map<Phase, Layer>(DRAINED_IN_ORDER.map((phase) => [phase, { scope: sync(Scope.make(ExecutionStrategy.parallel)), begin: new Set<() => void>(), closing: false }]))
  const layerOf = (phase: Phase): Layer => layers.get(phase)!
  const beginLayer = (phase: Phase): void => {
    const layer = layerOf(phase)
    if (layer.closing) return
    layer.closing = true
    for (const begin of layer.begin) begin()
  }
  const drained = new Set<Phase>()
  const drainLayer = async (phase: Phase): Promise<unknown[]> => {
    beginLayer(phase)
    const exit = await runPromiseExit(Scope.close(layerOf(phase).scope, Exit.void))
    drained.add(phase)
    return Exit.isFailure(exit) ? [...Cause.failures(exit.cause), ...Cause.defects(exit.cause)] : []
  }
  let stopping = false
  let disposed: Promise<void> | null = null
  let booting: Promise<unknown> | null = null
  let started = false

  const checkpoint = (): void => {
    if (stopping) throw new DaemonStartupInterrupted()
  }

  const addOwner = (owner: Owner, stop: Stop): (() => void) => {
    let result: Promise<void> | null = null
    const begin = (): void => {
      if (result !== null) return
      try {
        result = Promise.resolve(stop())
      } catch (error) {
        result = Promise.reject(error)
      }
      void result.catch(() => undefined)
      owner.begin.delete(begin)
    }
    sync(Scope.addFinalizer(owner.scope, Effect.promise(() => {
      begin()
      return result!
    })))
    owner.begin.add(begin)
    return begin
  }

  const makeScope = (parent: Owner, closeAdmission: (() => void) | null, detached: () => void, parentAccepting: () => boolean): DaemonScope => {
    const registration = sync(Scope.fork(parent.scope, ExecutionStrategy.sequential))
    const state: Owner = { scope: sync(Scope.make(ExecutionStrategy.parallel)), begin: new Set() }
    const children = new Set<DaemonScope>()
    const drained = Promise.withResolvers<void>()
    void drained.promise.catch(() => undefined)
    let closing: Promise<void> | null = null
    const close = (): Promise<void> => {
      if (closing !== null) return closing
      const completion = Promise.withResolvers<void>()
      closing = completion.promise
      void closing.catch(() => undefined)
      try {
        closeAdmission?.()
      } catch (error) {
        sync(Scope.addFinalizer(state.scope, Effect.die(error)))
      }
      for (const begin of state.begin) begin()
      parent.begin.delete(begin)
      void runPromiseExit(Scope.close(state.scope, Exit.void)).then(async (exit) => {
        if (Exit.isFailure(exit)) throw scopeFailure(exit.cause)
        drained.resolve()
        await runPromise(Scope.close(registration, Exit.void))
        detached()
        completion.resolve()
      }).catch((error: unknown) => {
        drained.reject(error)
        completion.reject(error)
      })
      return closing
    }
    const begin = (): void => {
      void close()
    }
    sync(Scope.addFinalizer(registration, Effect.promise(() => {
      void close()
      return drained.promise
    })))
    parent.begin.add(begin)
    const admit = (): void => {
      if (closing !== null) throw new Error("The daemon scope is closed.")
      checkpoint()
      if (!parentAccepting()) throw new Error("The daemon scope is closed.")
    }
    const owner: DaemonScope = {
      child: (onClose) => {
        admit()
        const child = makeScope(state, onClose, () => children.delete(child), () => owner.accepting)
        children.add(child)
        return child
      },
      own: (stop) => {
        admit()
        addOwner(state, stop)
      },
      close,
      get activeChildren() {
        return children.size
      },
      get accepting() {
        return closing === null && !stopping && parentAccepting()
      },
    }
    return owner
  }

  const dispose = (): Promise<void> => {
    if (disposed !== null) return disposed
    stopping = true
    disposed = (async () => {
      const failures: unknown[] = []
      await (booting?.catch(() => undefined) ?? Promise.resolve())
      for (const phase of DRAINED_IN_ORDER) failures.push(...(await drainLayer(phase)))
      if (failures.length > 0) throw new AggregateError(failures, "The daemon did not stop cleanly.")
    })()
    for (const phase of TOLD_FIRST) beginLayer(phase)
    return disposed
  }

  const unsettled = (): readonly string[] => [
    ...(booting !== null && !started ? ["the start"] : []),
    ...DRAINED_IN_ORDER.filter((phase) => !drained.has(phase)).map((phase) => WORDS[phase]),
  ]

  return {
    scope: (phase: Phase): DaemonScope => {
      checkpoint()
      return makeScope(layerOf(phase), null, () => {}, () => true)
    },
    own: (stop: Stop, phase: Phase): void => {
      const layer = layerOf(phase)
      const begin = addOwner(layer, stop)
      if (layer.closing) begin()
    },
    checkpoint,
    boot: <A>(start: () => Promise<A>): Promise<A> => {
      if (booting !== null) throw new Error("The daemon's start has begun already.")
      checkpoint()
      const running = start().then((value) => {
        checkpoint()
        return value
      })
      booting = running
      void running.finally(() => {
        started = true
      }).catch(() => undefined)
      return running
    },
    dispose,
    unsettled,
  }
}

export type DaemonRuntime = ReturnType<typeof createDaemonRuntime>
