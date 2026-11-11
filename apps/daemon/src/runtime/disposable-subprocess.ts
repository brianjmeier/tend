import type { DaemonRuntime } from "./daemon-runtime"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

export class SubprocessExceededBudget extends Data.TaggedError(
  "SubprocessExceededBudget",
)<{
  readonly timeoutMs: number
}> {
  readonly message = `The subprocess exceeded its ${this.timeoutMs} ms budget.`
}

type QuietSubprocess = Bun.Subprocess<"ignore", "ignore", "ignore" | "inherit">

export const useBoundedSubprocess = <A, E>(
  spawn: Effect.Effect<QuietSubprocess, E>,
  timeoutMs: number,
  use: (child: QuietSubprocess) => Effect.Effect<A, E>,
): Effect.Effect<A, E | SubprocessExceededBudget> =>
  Effect.gen(function* () {
    const child = yield* Effect.acquireRelease(
      spawn,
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


export const startOwnedSubprocess = (runtime: DaemonRuntime, spawn: () => QuietSubprocess): QuietSubprocess => {
  runtime.checkpoint()
  const child = spawn()
  const stopListening = runtime.onShutdown(() => child.kill())
  void child.exited.finally(stopListening)
  runtime.own(async () => { child.kill(); await child.exited })
  return child
}

export type StopRung = {
  readonly signal: "SIGTERM" | "SIGKILL"
  readonly graceMs: number
}

export const TERM_THEN_KILL: readonly StopRung[] = [
  { signal: "SIGTERM", graceMs: 1_500 },
  { signal: "SIGKILL", graceMs: 500 },
]

export const stopByLadder = async (
  kill: (signal: "SIGTERM" | "SIGKILL") => void,
  exited: Promise<unknown>,
  options: {
    readonly ladder?: readonly StopRung[]
    readonly sleep: (milliseconds: number) => Promise<void>
  },
): Promise<boolean> => {
  const ladder = options.ladder ?? TERM_THEN_KILL
  const { sleep } = options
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
