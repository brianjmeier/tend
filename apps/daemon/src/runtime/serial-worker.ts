
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import type { DaemonScope } from "./daemon-runtime"
import { reporterOf, type Report } from "./report"

export type SerialWorker = {
  readonly scope: DaemonScope
  readonly accepting: boolean
  enqueue(step: () => Promise<void>): void
  serialize<T>(operation: () => Promise<T>): Promise<T>
  close(): Promise<void>
}

export const STEP_FAILED_MESSAGE = "[tend] a serialized step failed; the worker went on to the next:"

export const createSerialWorker = (options: {
  readonly parent: DaemonScope
  readonly closedMessage: string
  readonly closeAdmission?: () => void
  readonly beforeDrain?: () => void | Promise<void>
  readonly report?: Report
}): SerialWorker => {
  type Step = { execute(): Promise<void> } | "stop"
  const steps = Effect.runSync(Queue.unbounded<Step>())
  const report = reporterOf(options.report)
  let closed = false
  const scope = options.parent.child(() => {
    try { options.closeAdmission?.() } finally {
      closed = true
      Queue.unsafeOffer(steps, "stop")
    }
  }, options.beforeDrain)
  scope.runFork(Effect.gen(function* () {
    for (;;) {
      const step = yield* Queue.take(steps)
      if (step === "stop") return
      yield* Effect.promise(async () => {
        try { await step.execute() } catch (error) { report(STEP_FAILED_MESSAGE, error) }
      })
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
