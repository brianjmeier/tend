import type { DaemonRuntime } from "./daemon-runtime"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

/** A wedged subprocess is a spoken failure with its budget named — never a
 *  fiber parked forever, and never a silently abandoned child. */
export class SubprocessExceededBudget extends Data.TaggedError(
  "SubprocessExceededBudget",
)<{
  readonly timeoutMs: number
}> {
  readonly message = `The subprocess exceeded its ${this.timeoutMs} ms budget.`
}

/** A child that never speaks to the daemon over a pipe: nothing to drain,
 *  nothing to park on. Its stderr may still be inherited — the daemon's
 *  stderr is the daemon log, and a worker's complaint belongs there. */
type QuietSubprocess = Bun.Subprocess<"ignore", "ignore", "ignore" | "inherit">

/** Spawn a Bun subprocess and use it under a deadline. The child is killed
 *  and reaped on every exit path — success, failure, or interruption —
 *  because in Bun a subprocess is a resource the process lifetime must
 *  release, not a promise that resolves itself away. This is the daemon's
 *  one subprocess idiom: the discovery and evaluation workers stand on it.
 *
 *  `Effect.timeout` alone would be wrong here: interrupting a fiber
 *  abandons the work but says nothing about the child. The acquisition
 *  bracket is what turns the deadline into a kill. */
export const useBoundedSubprocess = <A, E>(
  spawn: Effect.Effect<QuietSubprocess, E>,
  timeoutMs: number,
  use: (child: QuietSubprocess) => Effect.Effect<A, E>,
): Effect.Effect<A, E | SubprocessExceededBudget> =>
  Effect.gen(function* () {
    const child = yield* Effect.acquireRelease(
      spawn,
      /* The kill and the reap both belong in the finalizer: an interrupted
         use must still take the child down, and a killed child must still
         be waited on so it does not outlive the bracket as a zombie. */
      (owned) =>
        Effect.promise(async () => {
          owned.kill()
          await owned.exited
        }),
    )
    return yield* use(child)
  }).pipe(
    Effect.scoped,
    Effect.timeout(timeoutMs),
    Effect.catchTag("TimeoutException", () =>
      Effect.fail(new SubprocessExceededBudget({ timeoutMs })),
    ),
  )


/** The post-boot installer has no deadline but shares the daemon's drain. */
export const startOwnedSubprocess = (runtime: DaemonRuntime, spawn: () => QuietSubprocess): QuietSubprocess => {
  runtime.checkpoint()
  const child = spawn()
  runtime.own(async () => { child.kill(); await child.exited })
  return child
}

/** One rung of a stop ladder: the signal, then how long to wait for exit. */
export type StopRung = {
  readonly signal: "SIGTERM" | "SIGKILL"
  /** `Infinity` waits for the exit without a bound — the last rung of a
   *  ladder whose caller must observe the exit either way. */
  readonly graceMs: number
}

/** The SSH and attachment children's ladder: a polite TERM, then KILL. */
export const TERM_THEN_KILL: readonly StopRung[] = [
  { signal: "SIGTERM", graceMs: 1_500 },
  { signal: "SIGKILL", graceMs: 500 },
]

/** Climb the ladder until `exited` settles: signal, wait the rung's grace,
 *  escalate. Answers whether the process exited within the ladder; a
 *  `false` is the caller's bounded failure to speak, never a claim of a
 *  clean stop. Only a fulfilled `exited` is the exit: a rejected observation
 *  proves nothing about the process, so the ladder climbs on and the caller
 *  reports the observation failure beside the answer. This is the daemon's
 *  one TERM→KILL idiom; `sleep` is the injected clock. */
export const stopByLadder = async (
  kill: (signal: "SIGTERM" | "SIGKILL") => void,
  exited: Promise<unknown>,
  options: {
    readonly ladder?: readonly StopRung[]
    readonly sleep?: (milliseconds: number) => Promise<void>
  } = {},
): Promise<boolean> => {
  const ladder = options.ladder ?? TERM_THEN_KILL
  const sleep = options.sleep ?? ((milliseconds: number) => Bun.sleep(milliseconds))
  let settled = false
  const observed = exited.then(() => { settled = true }, () => undefined)
  await Promise.resolve()
  if (settled) { await observed; return true }
  for (const rung of ladder) {
    kill(rung.signal)
    if (rung.graceMs === Infinity) { await observed; return true }
    await Promise.resolve()
    if (!settled) await Promise.race([observed, sleep(rung.graceMs)])
    if (settled) { await observed; return true }
  }
  return false
}
