import { Effect, Queue } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { OwnerFileCommitUncertainError } from "./owner-file"

/** A document has one queue and one publication point, after durable save.
 * Revisions, validation, and projections belong to the owning feature. */
export const createDurableDocument = <T>(options: {
  scope: DaemonScope
  initial: T
  save: (next: T) => Promise<void>
}) => {
  let current = options.initial
  let closed = false
  let uncertainty: unknown
  type Request = { execute(): Promise<void> } | "stop"
  const requests = Effect.runSync(Queue.unbounded<Request>())
  const scope = options.scope.child(() => {
    closed = true
    Queue.unsafeOffer(requests, "stop")
  })
  scope.runFork(Effect.gen(function*() {
    for (;;) {
      const request = yield* Queue.take(requests)
      if (request === "stop") return
      yield* Effect.promise(() => request.execute())
    }
  }).pipe(Effect.uninterruptible, Effect.ensuring(Queue.shutdown(requests))))

  return {
    current: (): T => current,
    update: (
      revise: (current: T) => T | undefined,
      /** Synchronous handoff; callers own reporting and must not throw. */
      publish?: (committed: T) => void,
    ): Promise<T> => {
      if (closed) return Promise.reject(new Error("The document writer is closed."))
      const reply = Promise.withResolvers<T>()
      void reply.promise.catch(() => undefined)
      Queue.unsafeOffer(requests, { execute: async () => {
        try {
          if (uncertainty !== undefined) throw uncertainty
          const next = revise(current)
          if (next === undefined) { reply.resolve(current); return }
          try {
            await options.save(next)
          } catch (error) {
            // A renamed but unacknowledged file cannot safely be overwritten
            // from the old in-memory revision. Reopening reconciles it.
            if (error instanceof OwnerFileCommitUncertainError) uncertainty = error
            throw error
          }
          current = next
          publish?.(next)
          reply.resolve(next)
        } catch (error) { reply.reject(error) }
      } })
      return reply.promise
    },
    close: (): Promise<void> => scope.close(),
  }
}
