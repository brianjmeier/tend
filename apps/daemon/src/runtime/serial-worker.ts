/**
 * One serial worker: steps run one at a time, in admission order, on a
 * fiber the owning scope holds. The hand-rolled Effect Queue loops (durable
 * document, machine files, remote ownership, remote hosting, the phone
 * gateway's transitions) were this shape; this is their one home.
 *
 * Admission is synchronous and closes with the scope: `enqueue` refuses the
 * moment the scope begins closing, and the fiber drains what was admitted
 * before the stop marker, uninterruptible step by step, so a step that
 * already started always finishes before the scope's drain resolves. The
 * queue is allocated synchronously here — `runtime/` is the one place the
 * ownership gate lets a module touch the Effect runtime directly — so an
 * owner never allocates on the default runtime beside its scope.
 *
 * A step's rejection never stops the loop: `serialize` hands it to the
 * caller, and a bare `enqueue` step that rejects is reported through the
 * owner's reporter and the next step runs. The alternative — the loop fiber
 * dying with a defect — would shut the queue while admission still looked
 * open, and every later `serialize` would park forever.
 */

import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import type { DaemonScope } from "./daemon-runtime"
import { reporterOf, type Report } from "./report"

export type SerialWorker = {
  /** The scope the fiber lives in; owners hang children and stops on it. */
  readonly scope: DaemonScope
  /** Whether a step can still be admitted. */
  readonly accepting: boolean
  /** Admit one step. Throws once closed; `closedMessage` names the owner.
   *  A rejection is reported, not answered — `serialize` answers. */
  enqueue(step: () => Promise<void>): void
  /** Admit one operation and answer its result — a refusal once closed
   *  rejects rather than throwing, so a caller may `await` either way. */
  serialize<T>(operation: () => Promise<T>): Promise<T>
  close(): Promise<void>
}

export const STEP_FAILED_MESSAGE = "[tend] a serialized step failed; the worker went on to the next:"

export const createSerialWorker = (options: {
  readonly parent: DaemonScope
  /** Spoken by an admission refused after close. */
  readonly closedMessage: string
  /** Runs synchronously the moment the worker begins closing. */
  readonly closeAdmission?: () => void
  readonly beforeDrain?: () => void | Promise<void>
  /** Where a bare `enqueue` step's rejection goes. Default: the daemon log. */
  readonly report?: Report
}): SerialWorker => {
  type Step = { execute(): Promise<void> } | "stop"
  const steps = Effect.runSync(Queue.unbounded<Step>())
  const report = reporterOf(options.report)
  let closed = false
  const scope = options.parent.child(() => {
    /* The owner speaks first: a last step admitted from inside its
       closeAdmission (a recovery, a retirement fact) lands before the stop.
       The stop is offered whatever the owner's callback did — a throw there
       is the scope's to report, never a reason for the drain to wait forever. */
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
