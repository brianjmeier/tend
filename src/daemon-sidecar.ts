import { dirname, join } from "node:path"
import { Effect, Schema } from "effect"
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

if (import.meta.main) {
  const firstFlag = Bun.argv.findIndex((argument) => argument.startsWith("--"))
  Effect.runPromise(
    Effect.scoped(
      runTendDaemonSidecar(
        firstFlag === -1 ? [] : Bun.argv.slice(firstFlag),
      ),
    ),
  ).catch(() => {
    console.error("The Tend daemon could not start.")
    process.exitCode = 1
  })
}
