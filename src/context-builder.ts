import { Schema } from "effect"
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

export const piContextBuilderAdapter: ProgramLaunchAdapter = {
  launch: ({ initialPrompt }) => ({
    executable: "pi",
    args: [initialPrompt],
    env: {
      COLORFGBG: "0;15",
      COLORTERM: "truecolor",
    },
  }),
}

export interface ContextBuilderSessionLaunch {
  readonly id: typeof CONTEXT_BUILDER_SESSION_ID
  readonly name: typeof CONTEXT_BUILDER_SESSION_NAME
  readonly cwd: string
  readonly launch: ProgramAdapterLaunch
}

export interface CreateContextBuilderSessionLaunchOptions {
  readonly adapter?: ProgramLaunchAdapter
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

When the interview is complete, create one child directory for the new context
and put its conventional entry in tend.context.ts. The entry must default-export
a context defined through Tend's public defineContext API. Choose a stable
declared identity that represents the context over time. That identity must not
be derived from its directory name or path, because a directory may be renamed
or moved without changing the context. Explain the chosen identity to the user
and report the files you created.
`.trim()

export const createContextBuilderSessionLaunch = ({
  adapter = piContextBuilderAdapter,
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
