/**
 * One serial worker: steps run one at a time, in admission order, on a
 * fiber the owning scope holds. The five hand-rolled Effect Queue loops
 * (durable document, inbox, machine files, remote ownership, remote hosting,
 * the phone gateway's transitions) were this shape; this is their one home.
 *
 * Admission is synchronous and closes with the scope: `enqueue` refuses the
 * moment the scope begins closing, and the fiber drains what was admitted
 * before the stop marker, uninterruptible step by step, so a step that
 * already started always finishes before the scope's drain resolves. The
 * queue is allocated synchronously here — `runtime/` is the one place the
 * ownership gate lets a module touch the Effect runtime directly — so an
 * owner never allocates on the default runtime beside its scope.
 */

import { Effect, Queue } from "effect"
import type { DaemonScope } from "./daemon-runtime"

export type SerialWorker = {
  /** The scope the fiber lives in; owners hang children and stops on it. */
  readonly scope: DaemonScope
  /** Whether a step can still be admitted. */
  readonly accepting: boolean
  /** Admit one step. Throws once closed; `closedMessage` names the owner. */
  enqueue(step: () => Promise<void>): void
  /** Admit one operation and answer its result — a refusal once closed
   *  rejects rather than throwing, so a caller may `await` either way. */
  serialize<T>(operation: () => Promise<T>): Promise<T>
  close(): Promise<void>
}

export const createSerialWorker = (options: {
  readonly parent: DaemonScope
  /** Spoken by an admission refused after close. */
  readonly closedMessage: string
  /** Runs synchronously the moment the worker begins closing. */
  readonly closeAdmission?: () => void
  readonly beforeDrain?: () => void | Promise<void>
}): SerialWorker => {
  type Step = { execute(): Promise<void> } | "stop"
  const steps = Effect.runSync(Queue.unbounded<Step>())
  let closed = false
  const scope = options.parent.child(() => {
    /* The owner speaks first: a last step admitted from inside its
       closeAdmission (a recovery, a retirement fact) lands before the stop. */
    options.closeAdmission?.()
    closed = true
    Queue.unsafeOffer(steps, "stop")
  }, options.beforeDrain)
  scope.runFork(Effect.gen(function* () {
    for (;;) {
      const step = yield* Queue.take(steps)
      if (step === "stop") return
      yield* Effect.promise(() => step.execute())
    }
  }).pipe(Effect.uninterruptible, Effect.ensuring(Queue.shutdown(steps))))

  const enqueue = (step: () => Promise<void>): void => {
    if (closed) throw new Error(options.closedMessage)
    Queue.unsafeOffer(steps, { execute: step })
  }

  return {
    scope,
    get accepting() { return !closed },
    enqueue,
    serialize: <T>(operation: () => Promise<T>): Promise<T> => {
      const reply = Promise.withResolvers<T>()
      void reply.promise.catch(() => undefined)
      try {
        enqueue(async () => {
          try { reply.resolve(await operation()) } catch (error) { reply.reject(error) }
        })
      } catch (error) { reply.reject(error) }
      return reply.promise
    },
    close: () => scope.close(),
  }
}
