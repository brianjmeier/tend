import { createHash, randomUUID } from "node:crypto"
import { mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Schema,
  Scope,
} from "effect"
import {
  TEND_AGENT_CAPABILITY_FILE_ENV,
  type AgentCapabilityError,
  type PreparedAgentCapability,
} from "./agent-bridge"
import {
  runsOnThisMachine,
  SessionIdSchema,
  type SessionExecutionTarget,
} from "./session"
import { remoteLoginCommand } from "./zellij"

/**
 * Marks the companion subprocess so harness extensions — including whatever
 * would open another companion inside it — stay inert. Modelled on the
 * permission checker's `PI_PERMISSION_REVIEW`.
 */
export const TEND_COMPANION_ENV = "TEND_COMPANION" as const

/**
 * Persistence here is conversation persistence, not process persistence: a
 * consult spawns a subprocess that resumes the same conversation, so the base
 * prompt and the prior turns stay in the prompt cache. The conversation is
 * rotated before it grows unbounded.
 */
export const MAXIMUM_CONSULTS_PER_CONVERSATION = 50
export const MAXIMUM_TRANSCRIPT_CHARACTERS = 20_000
export const MAXIMUM_TRANSCRIPT_ENTRIES = 60
export const MAXIMUM_TRANSCRIPT_ENTRY_CHARACTERS = 2_000
const MAXIMUM_ATTEMPTS_PER_MODEL = 3
const MAXIMUM_CAPTURED_CHARACTERS = 32_000

const boundedProse = (identifier: string, maximumLength: number) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.trim().length > 0 &&
        value.length <= maximumLength &&
        // Newlines and tabs are prose; the rest of C0 and DEL are not.
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
      {
        identifier,
        message: () =>
          `must be non-empty text no longer than ${maximumLength} characters`,
      },
    ),
  )

const runnerToken = (identifier: string) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 && value.length <= 256 && !/\s/.test(value),
      {
        identifier,
        message: () => "must be a bounded token without whitespace",
      },
    ),
  )

const CompanionIdSchema = Schema.String.pipe(
  Schema.filter((value) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value), {
    identifier: "CompanionId",
    message: () => "must be a bounded companion identity",
  }),
)

/**
 * What a companion's capability file may touch on the parent session. Read of
 * that session's own metadata always comes with the grant; everything else a
 * session's own agent can do stays outside it.
 */
export const CompanionCapabilitySchema = Schema.Literal("board")

export type CompanionCapability = typeof CompanionCapabilitySchema.Type

export const CompanionRunnerSchema = Schema.Struct({
  kind: Schema.Literal("pi", "codex"),
  model: Schema.optional(runnerToken("CompanionModel")),
  fallbackModel: Schema.optional(runnerToken("CompanionFallbackModel")),
  thinking: Schema.optional(runnerToken("CompanionThinking")),
  /**
   * The runner's tool surface. For pi these are extension module paths, the
   * same ones a profile hands its sessions — a companion that authors a board
   * needs the Tend extension to reach the rails its grant opens.
   */
  extensions: Schema.optional(
    Schema.Array(runnerToken("CompanionExtension")).pipe(
      Schema.filter((values) => values.length <= 8, {
        message: () => "must name at most 8 extensions",
      }),
    ),
  ),
})

export type CompanionRunner = typeof CompanionRunnerSchema.Type

export const CompanionDefinitionSchema = Schema.Struct({
  id: CompanionIdSchema,
  sessionId: SessionIdSchema,
  basePrompt: boundedProse("CompanionBasePrompt", 16_000),
  runner: Schema.optional(CompanionRunnerSchema),
  capabilities: Schema.optional(
    Schema.Array(CompanionCapabilitySchema).pipe(
      Schema.filter((values) => values.length <= 4, {
        message: () => "must name at most 4 capabilities",
      }),
    ),
  ),
})

export type CompanionDefinition = typeof CompanionDefinitionSchema.Type

export const CompanionInputSchema = Schema.Struct({
  request: boundedProse("CompanionRequest", 16_000),
  /**
   * Evidence the caller wants the companion to see. Tend bounds it the way the
   * permission checker bounds a chat transcript; it does not deduplicate
   * against earlier consults, because the conversation already carries what
   * was said before.
   */
  transcript: Schema.optional(
    Schema.Array(Schema.String).pipe(
      Schema.filter((values) => values.length <= 4_096, {
        message: () => "must hold at most 4096 transcript entries",
      }),
    ),
  ),
})

export type CompanionInput = typeof CompanionInputSchema.Type

export type CompanionConsultInput = string | CompanionInput

export type CompanionJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly CompanionJsonValue[]
  | { readonly [key: string]: CompanionJsonValue }

export interface CompanionReply {
  /** The single JSON object the companion answered with. */
  readonly value: { readonly [key: string]: CompanionJsonValue }
  /** The raw assistant text, bounded, for diagnostics. */
  readonly text: string
}

export type CompanionErrorCode =
  | "companion-invalid"
  | "companion-unavailable"
  | "companion-reply-invalid"

const companionMessages: Record<CompanionErrorCode, string> = {
  "companion-invalid": "The Tend companion request is invalid.",
  "companion-unavailable": "The Tend companion is unavailable.",
  "companion-reply-invalid":
    "The Tend companion did not answer in the agreed shape.",
}

export class CompanionError {
  readonly _tag = "CompanionError"
  readonly message: string

  constructor(
    readonly code: CompanionErrorCode,
    readonly detail?: string,
  ) {
    this.message = companionMessages[code]
  }
}

export interface CompanionHandle {
  /** Waits for the companion's structured reply. Joins the serial queue. */
  readonly consult: (
    input: CompanionConsultInput,
  ) => Effect.Effect<CompanionReply, CompanionError>
  /**
   * Returns once the consult is enqueued, in the same serial queue a consult
   * joins. The outcome surfaces through the companion's own effects — and,
   * when it fails, on the parent session's card.
   */
  readonly dispatch: (
    input: CompanionConsultInput,
  ) => Effect.Effect<void, CompanionError>
}

export interface CompanionHome {
  /** Absolute directory the consult runs in, on the home that runs it. */
  readonly workingDirectory: string
  /** Absent for a session that lives on this machine. */
  readonly execution?: SessionExecutionTarget
}

export interface CompanionOutcome {
  readonly sessionId: string
  readonly companionId: string
  /** Absent when the consult answered. */
  readonly failure?: CompanionError
}

export interface CompanionProcessRequest {
  readonly argv: readonly [string, ...string[]]
  readonly env: Readonly<Record<string, string>>
  readonly cwd: string
  /** Created before the consult runs, on whichever home runs it. */
  readonly prepareDirectory?: string
  readonly execution?: SessionExecutionTarget
}

export interface CompanionProcessResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export interface CompanionProcessRunner {
  readonly run: (
    request: CompanionProcessRequest,
  ) => Effect.Effect<CompanionProcessResult, unknown>
}

export interface CompanionCapabilityGrant {
  readonly sessionId: string
  readonly companionId: string
  readonly capabilities: readonly CompanionCapability[]
}

export interface CompanionCapabilityMinter {
  readonly prepareCompanion: (
    grant: CompanionCapabilityGrant,
  ) => Effect.Effect<PreparedAgentCapability, AgentCapabilityError>
}

export interface CompanionServiceOptions {
  readonly capabilities?: CompanionCapabilityMinter
  /**
   * Where a local companion keeps its conversations. A companion on a remote
   * home keeps them under that home's working directory instead — the
   * conversation lives where the session lives.
   */
  readonly conversationRoot?: string
  readonly generateConversationId?: () => string
  readonly locate: (
    sessionId: string,
  ) => Effect.Effect<CompanionHome | undefined>
  readonly onOutcome?: (outcome: CompanionOutcome) => Effect.Effect<void>
  readonly runner?: CompanionProcessRunner
  readonly timeout?: Duration.DurationInput
}

export interface CompanionService {
  readonly companion: (definition: unknown) => CompanionHandle
  /** Tied to session archive: stops the queue and forgets the conversation. */
  readonly release: (sessionId: string) => Effect.Effect<void>
}

const truncate = (text: string, maximumCharacters: number): string => {
  if (text.length <= maximumCharacters) return text
  const kept = Math.max(0, maximumCharacters - 80)
  const head = text.slice(0, Math.ceil(kept / 2))
  const tail = text.slice(-Math.floor(kept / 2))
  return `${head}\n[... omitted ${text.length - kept} characters ...]\n${tail}`
}

export const boundTranscript = (
  entries: readonly string[],
): string | undefined => {
  const kept = entries
    .slice(-MAXIMUM_TRANSCRIPT_ENTRIES)
    .map((entry) => truncate(entry, MAXIMUM_TRANSCRIPT_ENTRY_CHARACTERS))
    .filter((entry) => entry.trim().length > 0)
  if (kept.length === 0) return undefined
  return truncate(kept.join("\n\n"), MAXIMUM_TRANSCRIPT_CHARACTERS)
}

const replyContract =
  "Respond with ONLY a single JSON object. No prose, markdown, or code fences."

const buildPrompt = ({
  definition,
  input,
  retry,
}: {
  readonly definition: CompanionDefinition
  readonly input: CompanionInput
  readonly retry: boolean
}): string => {
  if (retry) {
    return [
      "Your previous response could not be parsed as JSON.",
      `For the pending request, ${replyContract}`,
    ].join("\n")
  }
  const transcript =
    input.transcript === undefined
      ? undefined
      : boundTranscript(input.transcript)
  return [
    "A consult from the Tend session you accompany.",
    `Session: ${definition.sessionId}`,
    `Companion: ${definition.id}`,
    "",
    input.request,
    ...(transcript === undefined
      ? []
      : [
          "",
          "Session activity the caller attached:",
          ">>> TRANSCRIPT START",
          transcript,
          ">>> TRANSCRIPT END",
        ]),
    "",
    replyContract,
  ].join("\n")
}

export const parseCompanionReply = (
  text: string,
): { readonly [key: string]: CompanionJsonValue } | undefined => {
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) return undefined
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1))
    /* The null and array checks cannot fire through this slice — it always
       begins at a `{`, so `JSON.parse` returns an object or throws. They stay
       as the guard for the shape this function promises rather than for the
       one the slice happens to produce; a change to the slicing must not
       silently widen what counts as an answer. */
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as { readonly [key: string]: CompanionJsonValue })
      : undefined
  } catch {
    return undefined
  }
}

interface ExtractedRun {
  readonly text: string
  /**
   * Set when the model itself failed terminally (auth, quota, a provider
   * refusing outright). Retrying the same model is pointless — the fallback
   * model is the only thing left to try.
   */
  readonly modelError?: string
}

const contentToText = (content: unknown): string => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  const parts: string[] = []
  for (const part of content) {
    if (typeof part !== "object" || part === null) continue
    const candidate = part as { type?: unknown; text?: unknown }
    if (candidate.type === "text" && typeof candidate.text === "string") {
      parts.push(candidate.text)
    }
  }
  return parts.join("\n")
}

/** pi speaks JSONL on stdout; the assistant's text is what we contracted on. */
export const extractPiRun = (stdout: string): ExtractedRun => {
  let text = ""
  let modelError: string | undefined
  for (const line of stdout.split("\n")) {
    if (line.trim().length === 0) continue
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof event !== "object" || event === null) continue
    const candidate = event as {
      type?: unknown
      willRetry?: unknown
      error?: unknown
      message?: { role?: unknown; content?: unknown }
    }
    if (
      candidate.type === "message_end" &&
      candidate.message?.role === "assistant"
    ) {
      const part = contentToText(candidate.message.content)
      if (part.trim().length > 0) text += `${part}\n`
    } else if (candidate.type === "error" || candidate.willRetry === false) {
      const reported = candidate.error
      const detail =
        typeof reported === "string"
          ? reported
          : typeof (reported as { message?: unknown } | null | undefined)
                ?.message === "string"
            ? (reported as { message: string }).message
            : "the model failed"
      modelError = truncate(detail, 300)
    }
  }
  return modelError === undefined ? { text } : { text, modelError }
}

const companionConversationDirectory = (
  root: string,
  sessionId: string,
): string =>
  join(
    root,
    `session-${createHash("sha256")
      .update(sessionId)
      .digest("hex")
      .slice(0, 32)}`,
  )

const piArguments = ({
  conversationId,
  definition,
  directory,
  model,
  prompt,
}: {
  readonly conversationId: string
  readonly definition: CompanionDefinition
  readonly directory: string
  readonly model: string | undefined
  readonly prompt: string
}): readonly [string, ...string[]] => [
  "pi",
  "--mode",
  "json",
  "-p",
  "--session-id",
  conversationId,
  "--session-dir",
  directory,
  "--system-prompt",
  definition.basePrompt,
  ...(model === undefined ? [] : ["--model", model]),
  ...(definition.runner?.thinking === undefined
    ? []
    : ["--thinking", definition.runner.thinking]),
  ...(definition.runner?.extensions ?? []).flatMap((extension) => [
    "--extension",
    extension,
  ]),
  prompt,
]

/**
 * codex has no conversation to resume in this shape — the permission checker's
 * codex reviewer is ephemeral for the same reason. A codex companion keeps the
 * base prompt and the contract; it does not keep the prior turns.
 */
const codexArguments = ({
  definition,
  model,
  prompt,
  workingDirectory,
}: {
  readonly definition: CompanionDefinition
  readonly model: string | undefined
  readonly prompt: string
  readonly workingDirectory: string
}): readonly [string, ...string[]] => [
  "codex",
  "exec",
  "--ephemeral",
  "--ignore-user-config",
  "--sandbox",
  "read-only",
  "--skip-git-repo-check",
  "--cd",
  workingDirectory,
  ...(model === undefined ? [] : ["--model", model]),
  "--config",
  `model_reasoning_effort="${definition.runner?.thinking ?? "high"}"`,
  [definition.basePrompt, "", prompt].join("\n"),
]

const posixShellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'"'"'`)}'`

const environmentPairs = (
  environment: Readonly<Record<string, string>>,
): readonly string[] =>
  Object.entries(environment)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`)

const makeBunCompanionProcessRunner = ({
  environment = process.env,
}: {
  readonly environment?: Readonly<Record<string, string | undefined>>
} = {}): CompanionProcessRunner => ({
  run: (request) =>
    Effect.gen(function* () {
      const remote = request.execution !== undefined
      if (!remote && request.prepareDirectory !== undefined) {
        yield* Effect.tryPromise(() =>
          mkdir(request.prepareDirectory!, { recursive: true }),
        )
      }
      const remoteCommand =
        request.prepareDirectory === undefined
          ? ["env", ...environmentPairs(request.env), ...request.argv]
          : [
              "sh",
              "-c",
              `mkdir -p ${posixShellQuote(
                request.prepareDirectory,
              )} && exec ${["env", ...environmentPairs(request.env), ...request.argv]
                .map(posixShellQuote)
                .join(" ")}`,
            ]
      const argv = remote
        ? [
            "ssh",
            "-o",
            "ConnectTimeout=10",
            request.execution!.host,
            remoteLoginCommand(
              {
                ...request.execution!,
                workingDirectory: request.cwd,
              },
              remoteCommand,
            ),
          ]
        : [...request.argv]
      return yield* Effect.acquireUseRelease(
        Effect.try(() =>
          Bun.spawn(argv, {
            ...(remote
              ? {}
              : {
                  cwd: request.cwd,
                  env: { ...environment, ...request.env },
                }),
            stdin: "ignore",
            stdout: "pipe",
            stderr: "pipe",
          }),
        ),
        (child) =>
          Effect.tryPromise(async () => {
            const [exitCode, stdout, stderr] = await Promise.all([
              child.exited,
              new Response(child.stdout).text(),
              new Response(child.stderr).text(),
            ])
            return { exitCode, stdout, stderr }
          }),
        (child) =>
          Effect.sync(() => {
            if (child.exitCode === null) child.kill()
          }),
      )
    }),
})

interface CompanionJob {
  readonly input: CompanionInput
  readonly reply: Deferred.Deferred<CompanionReply, CompanionError>
}

interface CompanionWorker {
  readonly queue: Queue.Queue<CompanionJob>
  readonly fiber: Fiber.RuntimeFiber<void, never>
  /**
   * What the companion was declared as the last time it was declared. A worker
   * outlives any one declaration, so this is what lets `enqueue` notice that
   * the definition in hand is a different one.
   */
  signature: string
  /** Hands a changed definition to the worker and rotates its conversation. */
  readonly redeclare: (definition: CompanionDefinition) => void
}

/**
 * Why a subprocess run ended without an answer, in the one distinction that
 * changes what to do next.
 *
 * A `timeout` is the model failing to answer, which is exactly what an in-band
 * model error already means — and the fallback model exists for that. An
 * `out-of-band` failure is environmental: the binary is missing, the directory
 * is unwritable, the output could not be read. Running the same binary again
 * with a different `--model` is latency spent on a certain second failure.
 */
class CompanionRunFailure {
  readonly _tag = "CompanionRunFailure"
  constructor(readonly kind: "timeout" | "out-of-band") {}
}

/**
 * A definition's identity for redeclaration, stable against key order.
 *
 * `JSON.stringify` alone would make `{id, basePrompt}` and `{basePrompt, id}`
 * different companions, so an author who wrote the same declaration twice with
 * the fields in a different order would rotate the conversation for no reason.
 */
const definitionSignature = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(definitionSignature).join(",")}]`
  }
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(
        ([key, entry]) =>
          `${JSON.stringify(key)}:${definitionSignature(entry)}`,
      )
      .join(",")}}`
  }
  return JSON.stringify(value) ?? "null"
}

const normalizeInput = (
  input: CompanionConsultInput,
): Effect.Effect<CompanionInput, CompanionError> =>
  Schema.decodeUnknown(CompanionInputSchema)(
    typeof input === "string" ? { request: input } : input,
    { onExcessProperty: "error" },
  ).pipe(Effect.mapError(() => new CompanionError("companion-invalid")))

const releasedError = () =>
  new CompanionError(
    "companion-unavailable",
    "the companion was released before it answered",
  )

export const makeCompanionService = ({
  capabilities,
  conversationRoot = join(tmpdir(), "tend-companions"),
  generateConversationId = () => randomUUID(),
  locate,
  onOutcome = () => Effect.void,
  runner = makeBunCompanionProcessRunner(),
  timeout = "90 seconds",
}: CompanionServiceOptions): Effect.Effect<
  CompanionService,
  never,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const workers = new Map<string, CompanionWorker>()

    const runOnce = ({
      conversationId,
      definition,
      home,
      model,
      prompt,
    }: {
      readonly conversationId: string
      readonly definition: CompanionDefinition
      readonly home: CompanionHome
      readonly model: string | undefined
      readonly prompt: string
    }) =>
      Effect.gen(function* () {
        /* Capability provisioning belongs to whatever runs the program, and a
           companion already inherits where its context runs — so the rule here
           is the one `session-service.ts` applies to a session launch, for the
           same reason: the capability file carries local permissions and the
           socket path written inside it is a local path, so only a daemon on
           the executing machine can mint one that works.

           On a *daemon home* that daemon is the one running this code, so
           `remote` is false and a board-granted companion gets a working
           capability with nothing extra built — which is how remote residency
           dissolved this question rather than answering it. `remote` is true
           only for an ssh execution target, which has no daemon to do the
           provisioning; that model is being retired rather than taught to
           forward a credential. */
        const remote = !runsOnThisMachine(home.execution)
        const capability =
          capabilities === undefined || remote
            ? undefined
            : yield* capabilities
                .prepareCompanion({
                  sessionId: definition.sessionId,
                  companionId: definition.id,
                  capabilities: definition.capabilities ?? [],
                })
                .pipe(
                  Effect.mapError(
                    () =>
                      new CompanionError(
                        "companion-unavailable",
                        "its capability could not be minted",
                      ),
                  ),
                )
        const codex = definition.runner?.kind === "codex"
        const directory = companionConversationDirectory(
          remote
            ? join(home.workingDirectory, ".tend", "companions")
            : conversationRoot,
          definition.sessionId,
        )
        const argv = codex
          ? codexArguments({
              definition,
              model,
              prompt,
              workingDirectory: home.workingDirectory,
            })
          : piArguments({
              conversationId,
              definition,
              directory,
              model,
              prompt,
            })
        const result = yield* runner
          .run({
            argv,
            cwd: home.workingDirectory,
            ...(codex ? {} : { prepareDirectory: directory }),
            env: {
              [TEND_COMPANION_ENV]: "1",
              ...(capability === undefined
                ? {}
                : {
                    [TEND_AGENT_CAPABILITY_FILE_ENV]:
                      capability.capabilityFilePath,
                  }),
            },
            ...(home.execution === undefined
              ? {}
              : { execution: home.execution }),
          })
          .pipe(
            /* Order matters: the runner's own failure is mapped first, so what
               `timeoutFail` adds is only ever the hang. Collapsing both into
               one error — which is what a single `mapError` after `timeout`
               did — is what made a model that never answers indistinguishable
               from a binary that is not installed. */
            Effect.mapError(() => new CompanionRunFailure("out-of-band")),
            Effect.timeoutFail({
              duration: timeout,
              onTimeout: () => new CompanionRunFailure("timeout"),
            }),
          )
        const extracted = codex
          ? { text: result.stdout }
          : extractPiRun(result.stdout)
        return {
          text: truncate(extracted.text, MAXIMUM_CAPTURED_CHARACTERS),
          ...(extracted.modelError === undefined
            ? {}
            : { modelError: extracted.modelError }),
          exitCode: result.exitCode,
          stderr: truncate(result.stderr.trim(), 1_000),
        }
      })

    const runConsult = (
      definition: CompanionDefinition,
      input: CompanionInput,
      conversationId: string,
    ): Effect.Effect<CompanionReply, CompanionError> =>
      Effect.gen(function* () {
        const home = yield* locate(definition.sessionId)
        if (home === undefined) {
          return yield* Effect.fail(
            new CompanionError(
              "companion-unavailable",
              "the session it accompanies is gone",
            ),
          )
        }
        const configured = [
          definition.runner?.model,
          definition.runner?.fallbackModel,
        ].filter(
          (model, index, all): model is string =>
            model !== undefined && all.indexOf(model) === index,
        )
        const models = configured.length === 0 ? [undefined] : configured
        const diagnostics: string[] = []
        let timedOut = false
        for (const model of models) {
          for (
            let attempt = 1;
            attempt <= MAXIMUM_ATTEMPTS_PER_MODEL;
            attempt += 1
          ) {
            const attempted = yield* Effect.exit(
              runOnce({
                conversationId,
                definition,
                home,
                model,
                prompt: buildPrompt({
                  definition,
                  input,
                  // A codex consult carries no conversation, so the terse retry
                  // would arrive with nothing to retry against.
                  retry: attempt > 1 && definition.runner?.kind !== "codex",
                }),
              }),
            )
            if (Exit.isFailure(attempted)) {
              if (Cause.isInterruptedOnly(attempted.cause)) {
                return yield* Effect.interrupt
              }
              const failure = Cause.failureOption(attempted.cause)
              const error = Option.isSome(failure) ? failure.value : undefined
              if (!(error instanceof CompanionRunFailure)) {
                // A capability that could not be minted is already the right
                // error; it is not a run outcome and does not retry.
                return yield* Effect.fail(
                  error instanceof CompanionError
                    ? error
                    : new CompanionError(
                        "companion-unavailable",
                        "the consult could not run",
                      ),
                )
              }
              if (error.kind === "out-of-band") {
                return yield* Effect.fail(
                  new CompanionError(
                    "companion-unavailable",
                    "the consult could not run",
                  ),
                )
              }
              /* A hang is the model failing to answer, so it moves to the next
                 model rather than retrying the same one — three attempts at a
                 model that hangs is three timeouts of waiting before the
                 fallback ever runs. */
              timedOut = true
              diagnostics.push(
                `model=${model ?? "default"} attempt=${attempt} timeout`,
              )
              break
            }
            const run = attempted.value
            const value = parseCompanionReply(run.text)
            if (value !== undefined) {
              return Object.freeze({ value, text: run.text })
            }
            diagnostics.push(
              [
                `model=${model ?? "default"}`,
                `attempt=${attempt}`,
                `exit=${run.exitCode}`,
                ...(run.modelError === undefined
                  ? []
                  : [`modelError=${run.modelError}`]),
                ...(run.stderr.length === 0 ? [] : [`stderr=${run.stderr}`]),
              ].join(" "),
            )
            if (run.modelError !== undefined) break
          }
        }
        /* A consult where a model hung did not produce a bad answer, it
           produced no answer — and "the reply was invalid" would send whoever
           reads the diagnostics looking for a reply that never arrived. */
        return yield* Effect.fail(
          new CompanionError(
            timedOut ? "companion-unavailable" : "companion-reply-invalid",
            truncate(diagnostics.join(" | "), 2_000),
          ),
        )
      })

    /* Whatever is queued behind a worker that is going away gets a failure
       rather than a wait that never ends. Safe to call twice, and safe on a
       queue that is already shut down. */
    const failPending = (queue: Queue.Queue<CompanionJob>) =>
      Queue.takeAll(queue).pipe(
        Effect.flatMap((pending) =>
          Effect.forEach(
            pending,
            (job) => Deferred.fail(job.reply, releasedError()),
            { discard: true },
          ),
        ),
        Effect.asVoid,
        Effect.catchAllCause(() => Effect.void),
      )

    const startWorker = (declared: CompanionDefinition) =>
      Effect.gen(function* () {
        const queue = yield* Queue.unbounded<CompanionJob>()
        let conversationId = generateConversationId()
        let consults = 0
        /* The worker outlives any one declaration, so what it runs is the
           latest definition rather than the one it was started with. Holding
           the first would mean an author's edited base prompt was silently
           ignored for the life of the session. */
        let definition = declared
        let rotatePending = false
        const serve = (job: CompanionJob) =>
          Effect.gen(function* () {
            if (
              rotatePending ||
              consults >= MAXIMUM_CONSULTS_PER_CONVERSATION
            ) {
              conversationId = generateConversationId()
              consults = 0
              rotatePending = false
            }
            const outcome = yield* Effect.exit(
              runConsult(definition, job.input, conversationId),
            )
            consults += 1
            if (Exit.isSuccess(outcome)) {
              yield* Deferred.succeed(job.reply, outcome.value)
              yield* onOutcome({
                sessionId: definition.sessionId,
                companionId: definition.id,
              })
              return
            }
            if (Cause.isInterruptedOnly(outcome.cause)) {
              return yield* Effect.interrupt
            }
            const failure = Cause.failureOption(outcome.cause)
            const error =
              failure._tag === "Some"
                ? failure.value
                : new CompanionError("companion-unavailable")
            yield* Deferred.fail(job.reply, error)
            yield* onOutcome({
              sessionId: definition.sessionId,
              companionId: definition.id,
              failure: error,
            })
          }).pipe(
            // A worker torn down mid-consult must not leave its caller waiting
            // on a reply nobody will ever write. Failing a settled reply is a
            // no-op, so this is only ever the interrupted case.
            Effect.ensuring(Deferred.fail(job.reply, releasedError())),
          )
        const key = workerKey(definition)
        /* One bad job must not end the worker. A defect can reach here from
           outside the consult — `onOutcome` publishes, and a publish can die
           on an unavailable artifact store — and a worker that stops draining
           is the worst failure this design can have: the queue keeps accepting
           jobs, every later consult blocks on a reply nobody will write, and
           no issue line ever appears, because reporting the outcome is the
           thing that died. So each iteration absorbs its own failure and only
           interruption ends the loop. */
        const fiber = yield* Effect.forkDaemon(
          Effect.forever(
            Queue.take(queue).pipe(
              Effect.flatMap(serve),
              Effect.catchAllCause((cause) =>
                Cause.isInterruptedOnly(cause)
                  ? Effect.failCause(cause)
                  : Effect.void,
              ),
            ),
          ).pipe(
            Effect.catchAllCause(() => Effect.void),
            /* Belt and braces: however the loop ends, the map must stop
               pointing at a worker that is no longer draining, and nobody may
               be left waiting on one. The next consult then opens a fresh
               worker instead of offering into a queue with no reader. */
            Effect.ensuring(
              Effect.suspend(() => {
                if (workers.get(key)?.queue === queue) workers.delete(key)
                return failPending(queue)
              }),
            ),
          ),
        )
        return {
          queue,
          fiber,
          signature: definitionSignature(declared),
          redeclare: (next: CompanionDefinition) => {
            definition = next
            /* Decision 5: a changed definition is a different agent, so the
               prior turns are not its turns. They drop, and the next consult
               opens a fresh conversation — the same mechanism rotation already
               uses at the consult ceiling. */
            rotatePending = true
          },
        }
      })

    const workerKey = (definition: CompanionDefinition): string =>
      `${definition.sessionId}\u0000${definition.id}`

    /* Consults and dispatches share one queue per companion and one worker
       draining it, so ordering is exactly enqueue order and two subprocesses
       never append to the same conversation at once. */
    const enqueue = (
      definition: CompanionDefinition,
      input: CompanionInput,
    ) =>
      Effect.gen(function* () {
        const key = workerKey(definition)
        let worker = workers.get(key)
        if (worker === undefined) {
          const created = yield* startWorker(definition)
          /* Creating a worker yields, so two first-touches can both get here.
             Re-check rather than overwrite: the loser's fiber would otherwise
             park on a queue nobody offers to, and the two jobs would run on
             two conversations — losing the one property this queue exists to
             guarantee. */
          const existing = workers.get(key)
          if (existing === undefined) {
            workers.set(key, created)
            worker = created
          } else {
            yield* stop(created)
            worker = existing
          }
        }
        /* Decision 5. The worker is keyed by session and companion id, so a
           redeclaration finds the one already running — and without this it
           would go on serving the definition it was started with, ignoring an
           edited base prompt for the life of the session with nothing on
           screen to say so. A changed definition is a different agent: it
           takes over the queue and opens a fresh conversation. */
        const signature = definitionSignature(definition)
        if (worker.signature !== signature) {
          worker.signature = signature
          worker.redeclare(definition)
        }
        const reply = yield* Deferred.make<CompanionReply, CompanionError>()
        const accepted = yield* Queue.offer(worker.queue, { input, reply })
        if (!accepted) {
          yield* Deferred.fail(reply, releasedError())
        }
        return reply
      })

    const companion = (input: unknown): CompanionHandle => {
      const decoded = Schema.decodeUnknownEither(CompanionDefinitionSchema)(
        input,
        { onExcessProperty: "error" },
      )
      // A context author gets the failure on the effect they run, never a
      // throw out of the setup that declared the companion.
      if (decoded._tag === "Left") {
        const invalid = Effect.fail(new CompanionError("companion-invalid"))
        return Object.freeze({
          consult: () => invalid,
          dispatch: () => invalid,
        })
      }
      const definition = decoded.right
      return Object.freeze({
        consult: (consultInput: CompanionConsultInput) =>
          normalizeInput(consultInput).pipe(
            Effect.flatMap((normalized) => enqueue(definition, normalized)),
            Effect.flatMap((reply) => Deferred.await(reply)),
          ),
        dispatch: (consultInput: CompanionConsultInput) =>
          normalizeInput(consultInput).pipe(
            Effect.flatMap((normalized) => enqueue(definition, normalized)),
            Effect.asVoid,
          ),
      })
    }

    const stop = (worker: CompanionWorker) =>
      Fiber.interrupt(worker.fiber).pipe(
        Effect.zipRight(failPending(worker.queue)),
        Effect.zipRight(Queue.shutdown(worker.queue)),
      )

    const release = (sessionId: string) =>
      Effect.suspend(() => {
        const prefix = `${sessionId}\u0000`
        const stopping = Array.from(workers)
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, worker]) => {
            workers.delete(key)
            return stop(worker)
          })
        return Effect.all(stopping, { discard: true })
      })

    yield* Effect.addFinalizer(() =>
      Effect.suspend(() => {
        const stopping = Array.from(workers.values()).map(stop)
        workers.clear()
        return Effect.all(stopping, { discard: true })
      }),
    )

    return Object.freeze({ companion, release })
  })
