import { Cause, Effect, JSONSchema, Schema } from "effect"
import type { ContextRuntimeToolkit } from "./session"

export interface ContextCommandCaller {
  readonly sessionId: string
  readonly currentContextId: string
}

export interface ContextCommandInvocation<CommandInput> {
  readonly input: CommandInput
  readonly caller: ContextCommandCaller
  readonly invocationId: string
  readonly toolkit: ContextRuntimeToolkit
}

export interface ContextCommand<
  CommandInput,
  EncodedInput,
  CommandOutput,
  EncodedOutput,
> {
  readonly id: string
  readonly description: string
  readonly input: Schema.Schema<CommandInput, EncodedInput, never>
  readonly output: Schema.Schema<CommandOutput, EncodedOutput, never>
  readonly run: (
    invocation: ContextCommandInvocation<CommandInput>,
  ) => Effect.Effect<CommandOutput, unknown>
}

export type AnyContextCommand = ContextCommand<any, any, any, any>

export interface ContextCommandDescriptor {
  readonly id: string
  readonly description: string
  readonly inputSchema: JSONSchema.JsonSchema7Root
}

export interface PreparedContextCommands {
  readonly descriptors: readonly ContextCommandDescriptor[]
  readonly invoke: (
    request: ContextCommandInvokeRequest,
  ) => Effect.Effect<unknown, ContextCommandError>
}

export interface ContextCommandInvokeRequest {
  readonly commandId: string
  readonly input: unknown
  readonly caller: ContextCommandCaller
  readonly invocationId: string
  readonly toolkit: ContextRuntimeToolkit
}

export type ContextCommandErrorCode =
  | "context-command-invalid"
  | "context-command-unavailable"
  | "context-command-input-invalid"
  | "context-command-failed"
  | "context-command-output-invalid"

const errorMessage: Record<ContextCommandErrorCode, string> = {
  "context-command-invalid": "The context commands are invalid.",
  "context-command-unavailable": "The context command is unavailable.",
  "context-command-input-invalid": "The context command input is invalid.",
  "context-command-failed": "The context command could not complete.",
  "context-command-output-invalid": "The context command output is invalid.",
}

/**
 * A command id becomes the name of a tool in an agent's session, so it has to
 * be usable as one: letters, digits, underscore and hyphen, up to 64
 * characters, never opening with a hyphen. `sync report` reaches the agent as a
 * name nothing can type.
 *
 * What this deliberately cannot catch: a command named for a tool pi already
 * ships. `registerTool` is a map write, so the context's command wins and the
 * agent silently loses the built-in. The daemon has no view of pi's tool list —
 * that guard lives in the profile, beside the registry that knows.
 */
const contextCommandIdPattern = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/

const isContextCommandId = (id: unknown): id is string =>
  typeof id === "string" && contextCommandIdPattern.test(id)

const maximumMetadataBytes = 64 * 1024
const maximumResultBytes = 64 * 1024
const utf8 = new TextEncoder()

const jsonByteLength = (value: unknown): number =>
  utf8.encode(JSON.stringify(value)).byteLength

const isJsonSafe = (value: unknown, ancestors = new Set<object>()): boolean => {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true
  }
  if (typeof value === "number") return Number.isFinite(value)
  if (typeof value !== "object" || ancestors.has(value)) return false
  const prototype = Object.getPrototypeOf(value)
  if (
    !Array.isArray(value) &&
    prototype !== Object.prototype &&
    prototype !== null
  ) {
    return false
  }
  if (Object.getOwnPropertySymbols(value).length > 0) return false
  ancestors.add(value)
  const safe = (Array.isArray(value) ? value : Object.values(value)).every(
    (entry) => isJsonSafe(entry, ancestors),
  )
  ancestors.delete(value)
  return safe
}

const isBoundedJson = (value: unknown, maximumBytes: number): boolean => {
  try {
    return isJsonSafe(value) && jsonByteLength(value) <= maximumBytes
  } catch {
    return false
  }
}

const freezeJson = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value
  }
  for (const child of Object.values(value)) freezeJson(child)
  return Object.freeze(value)
}

export class ContextCommandError {
  readonly _tag = "ContextCommandError"
  readonly message: string

  constructor(readonly code: ContextCommandErrorCode) {
    this.message = errorMessage[code]
  }
}

export const defineContextCommand = <
  CommandInput,
  EncodedInput,
  CommandOutput,
  EncodedOutput,
>(
  command: ContextCommand<
    CommandInput,
    EncodedInput,
    CommandOutput,
    EncodedOutput
  >,
): ContextCommand<
  CommandInput,
  EncodedInput,
  CommandOutput,
  EncodedOutput
> => {
  if (!isContextCommandId(command.id)) {
    throw new Error(
      `A context command id has to be usable as a tool name: letters, digits, \`_\` and \`-\`, at most 64 characters, not opening with \`-\`. \`${String(command.id)}\` is not.`,
    )
  }
  return command
}

export const prepareContextCommands = (
  commands: readonly AnyContextCommand[],
): Effect.Effect<PreparedContextCommands, ContextCommandError> =>
  Effect.try({
    try: () => {
      if (commands.length > 32) throw new Error("too many commands")
      const ids = new Set<string>()
      const commandsById = new Map<string, AnyContextCommand>()
      const descriptors = commands.map((command) => {
        if (
          !isContextCommandId(command.id) ||
          ids.has(command.id) ||
          typeof command.description !== "string" ||
          command.description.length === 0 ||
          command.description.length > 256 ||
          command.description.trim() !== command.description ||
          command.description.includes("\0") ||
          !Schema.isSchema(command.input) ||
          !Schema.isSchema(command.output) ||
          typeof command.run !== "function"
        ) {
          throw new Error("invalid command")
        }
        ids.add(command.id)
        const preparedCommand = Object.freeze({
          id: command.id,
          description: command.description,
          input: command.input,
          output: command.output,
          run: command.run,
        }) satisfies AnyContextCommand
        commandsById.set(preparedCommand.id, preparedCommand)
        JSONSchema.make(preparedCommand.output)
        return freezeJson({
          id: command.id,
          description: command.description,
          inputSchema: JSONSchema.make(preparedCommand.input),
        })
      })
      if (jsonByteLength(descriptors) > maximumMetadataBytes) {
        throw new Error("command metadata is too large")
      }
      return {
        descriptors: Object.freeze(descriptors),
        invoke: (request: ContextCommandInvokeRequest) => {
          const command = commandsById.get(request.commandId)
          if (command === undefined) {
            return Effect.fail(
              new ContextCommandError("context-command-unavailable"),
            )
          }
          return Schema.decodeUnknown(command.input)(request.input, {
            onExcessProperty: "error",
          }).pipe(
            Effect.mapError(
              () =>
                new ContextCommandError("context-command-input-invalid"),
            ),
            Effect.flatMap((input) =>
              Effect.suspend(() =>
                command.run({
                  input,
                  caller: request.caller,
                  invocationId: request.invocationId,
                  toolkit: request.toolkit,
                }),
              ).pipe(
                Effect.catchAllCause((cause) =>
                  Cause.isInterruptedOnly(cause)
                    ? Effect.interrupt
                    : Effect.fail(
                        new ContextCommandError("context-command-failed"),
                      ),
                ),
              ),
            ),
            Effect.flatMap((output) =>
              Schema.encodeUnknown(command.output)(output, {
                onExcessProperty: "error",
              }).pipe(
                Effect.mapError(
                  () =>
                    new ContextCommandError(
                      "context-command-output-invalid",
                    ),
                ),
              ),
            ),
            Effect.flatMap((encoded) =>
              isBoundedJson(encoded, maximumResultBytes)
                ? Effect.succeed(encoded)
                : Effect.fail(
                    new ContextCommandError(
                      "context-command-output-invalid",
                    ),
                  ),
            ),
          )
        },
      }
    },
    catch: () => new ContextCommandError("context-command-invalid"),
  })
