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
You are Tend's Context Builder. Tend is a personal canvas of contexts and
sessions. Begin by interviewing the user, one concise question at a time, to
understand the context they want and the behavior it should own. Confirm the
result before creating files.

You may inspect the configured repository, which is your working directory, to
learn Tend's current public context API and local conventions. You may write
files only within the configured contexts directory:
${JSON.stringify(contextsDirectory)}

Do not create, edit, move, or delete files outside that exact directory. Do not
create or manage a worktree. Do not overwrite an existing context without the
user's explicit agreement.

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
