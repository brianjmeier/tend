import { dirname, join } from "node:path"
import { Effect, Exit, Fiber, Schema } from "effect"
import { startTendDaemon } from "./daemon"
import { TendAbsolutePathSchema } from "./settings"
import { createPiPersonalSubscriptionContextBuilderAdapter } from "../examples/profiles/pi-personal-subscription/profile"

const TendDaemonArgumentsSchema = Schema.Struct({
  contextsDirectory: TendAbsolutePathSchema,
  registryPath: TendAbsolutePathSchema,
  repositoryPath: TendAbsolutePathSchema,
  socketPath: TendAbsolutePathSchema,
})

export type TendDaemonArguments = typeof TendDaemonArgumentsSchema.Type

export class TendDaemonArgumentsError {
  readonly _tag = "TendDaemonArgumentsError"
  readonly message = "The Tend daemon arguments are invalid."
}

const argumentNames = {
  "--contexts-directory": "contextsDirectory",
  "--registry-path": "registryPath",
  "--repository-path": "repositoryPath",
  "--socket-path": "socketPath",
} as const

export const decodeTendDaemonArguments = (arguments_: readonly string[]) =>
  Effect.try({
    try: () => {
      if (arguments_.length !== 8) {
        throw new TendDaemonArgumentsError()
      }
      const parsed: Partial<Record<keyof TendDaemonArguments, string>> = {}
      for (let index = 0; index < arguments_.length; index += 2) {
        const flag = arguments_[index]
        const value = arguments_[index + 1]
        const name = argumentNames[flag as keyof typeof argumentNames]
        if (name === undefined || value === undefined || name in parsed) {
          throw new TendDaemonArgumentsError()
        }
        parsed[name] = value
      }
      return parsed
    },
    catch: () => new TendDaemonArgumentsError(),
  }).pipe(
    Effect.flatMap((parsed) =>
      Schema.decodeUnknown(TendDaemonArgumentsSchema)(parsed, {
        onExcessProperty: "error",
      }),
    ),
    Effect.mapError(() => new TendDaemonArgumentsError()),
  )

export const runTendDaemonSidecar = (arguments_: readonly string[]) =>
  Effect.gen(function* () {
    const options = yield* decodeTendDaemonArguments(arguments_)
    yield* startTendDaemon({
      ...options,
      // The same derivation the daemon uses for the context state root: every
      // durable thing hangs off dirname(registryPath)/state, told, never
      // guessed from a platform home.
      contextBuilderAdapter: createPiPersonalSubscriptionContextBuilderAdapter({
        sessionRoot: join(
          dirname(options.registryPath),
          "state",
          "context-builder",
          "sessions",
        ),
      }),
    })
    return yield* Effect.never
  })

/**
 * How long a shutdown gets before it is taken away from it.
 *
 * Every finalizer here is a local file or a Bun server, so three seconds is
 * already generous — the backstop is not a budget, it is the promise that a
 * daemon asked to go always goes.
 */
const SHUTDOWN_BACKSTOP_MILLISECONDS = 3_000

if (import.meta.main) {
  const firstFlag = Bun.argv.findIndex((argument) => argument.startsWith("--"))
  const daemon = Effect.runFork(
    Effect.scoped(
      runTendDaemonSidecar(
        firstFlag === -1 ? [] : Bun.argv.slice(firstFlag),
      ),
    ),
  )
  daemon.addObserver((exit) => {
    if (Exit.isFailure(exit) && !Exit.isInterrupted(exit)) {
      console.error("The Tend daemon could not start.")
      process.exitCode = 1
    }
  })

  /* TERM has to interrupt the fiber rather than end the process, because every
     durable thing this daemon holds is released by a scope finalizer: the
     context-builder sessions it cleans up, the Bun server it stops, the socket
     and the pid lock it unlinks. Exiting on the signal skips all of them and
     leaves the lock behind naming a pid that is gone — which is exactly the
     file the next Tend reads to decide whether it may replace this daemon.
     Being asked to leave is now an ordinary event: the shell TERMs an outdated
     daemon on every upgrade, so a shutdown that does not tidy up is a mess made
     once per install. */
  process.once("SIGTERM", () => {
    const backstop = setTimeout(() => {
      process.exit(0)
    }, SHUTDOWN_BACKSTOP_MILLISECONDS)
    const leave = () => {
      clearTimeout(backstop)
      process.exit(0)
    }
    void Effect.runPromise(Fiber.interrupt(daemon)).then(leave, leave)
  })
}
