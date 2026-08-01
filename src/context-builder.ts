import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Effect, Schema } from "effect"
import type { ContextEnvironment } from "./context"
import { buildContextModule, loadContextModule } from "./context-module"
import { SessionAttachmentIdSchema } from "./session"

export const CONTEXT_BUILDER_SESSION_ID = "context-builder"
export const CONTEXT_BUILDER_SESSION_NAME = "Context Builder"

const contextBuilderSessionId = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 256 &&
      value.trim() === value &&
      !value.includes("\0"),
    { message: () => "must be a safe bounded session identity" },
  ),
)

export const ContextBuilderSessionViewSchema = Schema.Struct({
  id: contextBuilderSessionId,
  name: Schema.Literal(CONTEXT_BUILDER_SESSION_NAME),
  attachmentId: SessionAttachmentIdSchema,
})

export type ContextBuilderSessionView =
  typeof ContextBuilderSessionViewSchema.Type

export interface ProgramAdapterLaunch {
  readonly executable: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string>>
}

export interface ProgramLaunchRequest {
  readonly initialPrompt: string
}

export interface ProgramLaunchAdapter {
  readonly launch: (
    request: ProgramLaunchRequest,
  ) => ProgramAdapterLaunch
}

/**
 * The function form of a builder module's default export, called once per
 * builder start with the same environment a context factory receives. A
 * profile that needs no paths exports the adapter object itself.
 */
export type ProgramLaunchAdapterFactory = (
  tend: ContextEnvironment,
) => ProgramLaunchAdapter

/**
 * Where an installation keeps the trusted user code its contexts share: the
 * sibling of the configured contexts directory. Derived rather than
 * configured, because it already *is* the sanctioned import root — a context
 * reaches shared launch plumbing at `../../profiles/<name>/<file>`, and a
 * settings key would be a second answer to a question the relative import has
 * already answered.
 */
export const profilesDirectoryFor = (contextsDirectory: string): string =>
  join(dirname(contextsDirectory), "profiles")

/**
 * The one conventional module in that directory. Contexts are discovered as
 * `<contexts>/<name>/tend.context.ts`; the builder's program is read from
 * `<profiles>/context-builder/tend.builder.ts` for the same reason and in the
 * same shape — a fixed path an author can copy into place, not a registry
 * entry, a manifest line or an install step.
 */
export const CONTEXT_BUILDER_PROFILE_NAME = "context-builder"
export const CONTEXT_BUILDER_ENTRY_FILENAME = "tend.builder.ts"

export type ContextBuilderProgramErrorCode =
  | "context-builder-unavailable"
  | "context-builder-load-failed"

/**
 * Why there is no program to start, in the two words that differ: nothing is
 * installed, or what is installed did not load. The detail is the sentence the
 * bundler or the module's own top level produced — the difference between
 * fixing an import and guessing at one — and it never reaches the wire, where
 * a code carries fixed bytes.
 */
export class ContextBuilderProgramError {
  readonly _tag = "ContextBuilderProgramError"

  constructor(
    readonly code: ContextBuilderProgramErrorCode,
    readonly detail: string,
  ) {}
}

export interface LoadContextBuilderAdapterOptions {
  readonly environment: ContextEnvironment
  readonly profilesDirectory: string
}

const isProgramLaunchAdapter = (
  value: unknown,
): value is ProgramLaunchAdapter =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { readonly launch?: unknown }).launch === "function"

const messageTextOf = (reason: unknown): string => {
  const message =
    reason instanceof Error
      ? reason.message.trim()
      : typeof reason === "string"
        ? reason.trim()
        : ""
  return message.length === 0 ? String(reason) : message
}

/**
 * Bundles and imports the builder profile, exactly the way a context is
 * bundled and imported — same plugin, so `tend` and `effect` are synthesized
 * rather than resolved, and an ordinary relative import into a sibling profile
 * works from a builder module for the same reason it works from a context.
 *
 * The artifact directory is this load's own and is removed either way. A
 * builder module is imported at most once per builder session, so nothing is
 * cached and nothing is swept: the daemon re-reads the profile every time it
 * has to start one, which is what lets an installation that had no builder
 * grow one without a restart.
 */
const importBuilderAdapter = async (
  entryPath: string,
  environment: ContextEnvironment,
): Promise<ProgramLaunchAdapter> => {
  const artifactDirectory = await mkdtemp(
    join(tmpdir(), "tend-builder-program-"),
  )
  try {
    const output = await buildContextModule(entryPath)
    const artifactPath = join(artifactDirectory, "context-builder.mjs")
    await Bun.write(artifactPath, output)
    const module = await loadContextModule(artifactPath)
    const exported =
      typeof module.default === "function"
        ? (module.default as ProgramLaunchAdapterFactory)(environment)
        : module.default
    if (!isProgramLaunchAdapter(exported)) {
      throw new Error(
        `${CONTEXT_BUILDER_ENTRY_FILENAME} must default-export a launch adapter, or a function returning one`,
      )
    }
    return exported
  } finally {
    await rm(artifactDirectory, { recursive: true, force: true })
  }
}

/**
 * The Context Builder's program, out of user configuration or not at all.
 *
 * There is no compiled-in adapter behind this. Which agent conducts the
 * interview is the same kind of decision as which program a context's sessions
 * run — the author's, written in their own directory — and a default here
 * would be one person's setup shipped to everybody as a Tend feature.
 */
export const loadContextBuilderAdapter = ({
  environment,
  profilesDirectory,
}: LoadContextBuilderAdapterOptions): Effect.Effect<
  ProgramLaunchAdapter,
  ContextBuilderProgramError
> =>
  Effect.gen(function* () {
    const entryPath = join(
      profilesDirectory,
      CONTEXT_BUILDER_PROFILE_NAME,
      CONTEXT_BUILDER_ENTRY_FILENAME,
    )
    const present = yield* Effect.promise(() => Bun.file(entryPath).exists())
    if (!present) {
      return yield* Effect.fail(
        new ContextBuilderProgramError(
          "context-builder-unavailable",
          `no Context Builder program at ${entryPath}`,
        ),
      )
    }
    return yield* Effect.tryPromise({
      try: () => importBuilderAdapter(entryPath, environment),
      catch: (error) =>
        new ContextBuilderProgramError(
          "context-builder-load-failed",
          messageTextOf(error),
        ),
    })
  })

export interface ContextBuilderSessionLaunch {
  readonly id: typeof CONTEXT_BUILDER_SESSION_ID
  readonly name: typeof CONTEXT_BUILDER_SESSION_NAME
  readonly cwd: string
  readonly launch: ProgramAdapterLaunch
}

export interface CreateContextBuilderSessionLaunchOptions {
  readonly adapter: ProgramLaunchAdapter
  readonly contextsDirectory: string
  readonly repositoryPath: string
}

const createContextBuilderPrompt = (contextsDirectory: string): string => `
You are Tend's Context Builder. Tend is a UI for the workflows its user writes:
contexts hold the sessions they control, sessions move between them, and the
agents inside those sessions write back to the person watching. Tend renders the
workflow; it never defines one, so the workflow you are about to write down is
entirely theirs. Begin by interviewing the user, one concise question at a time,
to understand the context they want and the behavior it should own. Confirm the
result before creating files.

Decide early how big this is, because most contexts are small: one job, one way
in, nothing watching. For a small or one-off context the answer is not a design
of yours — it is examples/contexts/starter in the repository you are working in.
Copy that directory into the contexts directory, rename its declared identity
and title, wire the one command or button the user actually described, and
delete the rest. Ask at most three questions for a context like that, and raise
neither a companion nor a board. Fifteen minutes from asking to running is the
outcome to aim for; the user grows the context the day it needs to grow.

You may inspect the configured repository, which is your working directory, to
learn Tend's current public context API and local conventions. You may write
files only within the configured contexts directory:
${JSON.stringify(contextsDirectory)}

Do not create, edit, move, or delete files outside that exact directory. Do not
create or manage a worktree. Do not overwrite an existing context without the
user's explicit agreement.

A context's sessions run on the machine its daemon runs on, and everything a
session needs — its working directory, its programs, its Tend agent capability
— is native to that machine. So a context whose work belongs on another machine
belongs on that machine's home: the user adds the host under Settings → Remote
homes, sets it up, and this context is written into that home's contexts
directory instead. If it is not obvious where this context's work belongs, ask,
and say that moving it later means moving the directory. Do not declare an
execution target in the context itself; there is nothing to configure beyond
where the files live. Keep the Context Builder session itself local.

A context may inject tools into its own sessions, and may keep a companion — a
second agent beside a session with its own conversation. The worked example of
both is the Board Agent, which ships at examples/contexts/board-agent in the
repository you are working in: a session says what it means in one sentence, and
a companion beside it decides what the board should show and writes it. Read
that directory before you describe the pattern to anyone, because it is the
pattern rather than a description of one.

Not every context wants a companion, and it is not every context's next step.
Raise it only if the user describes something a companion is actually for — a
surface that has to stay readable across many small updates, or a second opinion
the working agent should not be interrupted by — and let it go otherwise. A
context with no companion is the ordinary case.

If the user does want one, they copy that directory and edit it. Tend ships the
default base prompt as boardAgentBasePrompt and the named guidance fragments it
is assembled from as boardAgentSkills, so an author customizes by filtering that
list and adding fragments of their own. Never write a base prompt of your own,
and never invent skills to put in one. What a board companion should be told is
not a question to settle in the middle of an interview: the shipped default is
the considered answer and the author's edits are the customization. Name the
exports, explain what each fragment is for, and let the user change them.

Launch plumbing that more than one context needs lives one level up from the
contexts directory, in its sibling profiles directory, and a context reaches it
by ordinary relative import — "../../profiles/<name>/<file>". The Reviewers
context works exactly that way, and examples/contexts/reviewers is the version
you can read. The alternative is to copy the file into the context's own
directory so that it owes nothing to anything. Both are fine, and neither is a
mechanism: there is no registry, no manifest and no install step. Do not invent
one, and do not ask Tend for launch helpers — a session is program-agnostic, and
which program it starts is the context author's business, not Tend's.

If the context has to watch something on a timer — a queue, an API, a directory
— it uses supervisedLoop, which it imports from tend alongside defineContext.
Never write that loop by hand. The shape authors reach for otherwise wraps the
poll in a catch-all returning nothing, which survives every failure by hiding
it, and the region goes on saying "Watching" a week after the credential
expired. supervisedLoop takes the work and an interval, counts consecutive
failures, backs off, reports health only when it changes, and lets a real defect
through so the run dies loudly. Give the run a label —
toolkit.run(effect, { label: "poll pull requests" }) — because that label is
what the region prints in front of the failure's own first line.
examples/contexts/pr-babysitters is the shortest working watcher to read.

When the interview is complete, create one child directory for the new context
and put its conventional entry in tend.context.ts. The entry must default-export
a context defined through Tend's public defineContext API. Choose a stable
declared identity that represents the context over time. That identity must not
be derived from its directory name or path, because a directory may be renamed
or moved without changing the context. Explain the chosen identity to the user
and report the files you created.
`.trim()

export const createContextBuilderSessionLaunch = ({
  adapter,
  contextsDirectory,
  repositoryPath,
}: CreateContextBuilderSessionLaunchOptions): ContextBuilderSessionLaunch => ({
  id: CONTEXT_BUILDER_SESSION_ID,
  name: CONTEXT_BUILDER_SESSION_NAME,
  cwd: repositoryPath,
  launch: adapter.launch({
    initialPrompt: createContextBuilderPrompt(contextsDirectory),
  }),
})
