import { spawn } from "node:child_process"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, isAbsolute, join } from "node:path"
import { randomUUID } from "node:crypto"
import { Duration, Effect } from "effect"
import { supervisedLoop } from "tend"
import type {
  ContextDefinition,
  ContextPresentationStatus,
  SessionApi,
} from "tend"

export const PR_BABYSITTERS_CONTEXT_ID = "pr-babysitters"

export interface PrBabysitterCommandRequest {
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
}

export interface PrBabysitterCommandResult {
  readonly exitCode: number
  readonly stdout: string
}

export interface PrBabysitterCommand {
  readonly run: (
    request: PrBabysitterCommandRequest,
  ) => Effect.Effect<PrBabysitterCommandResult, unknown>
}

interface PullRequestComment {
  readonly id: string
  readonly author: { readonly login: string }
}

interface PullRequestSnapshot {
  readonly number: number
  readonly state: "OPEN" | "CLOSED" | "MERGED"
  readonly comments: readonly PullRequestComment[]
}

type CommentCursors = Readonly<
  Record<string, Readonly<Record<string, string | null>>>
>

export interface CreatePrBabysitterPollerOptions {
  readonly command: PrBabysitterCommand
  readonly cursorPath: string
  readonly manifestPath: string
  readonly repository: string
  readonly commandTimeout?: Duration.DurationInput
}

export interface CreatePrBabysittersContextDefinitionOptions {
  readonly repository: string
  readonly command?: PrBabysitterCommand
  /**
   * The WORKERS context's workspace manifest — a deliberate cross-context
   * read. Babysitting a PR means mapping it back to the worker session's
   * clone, so the entry file passes
   * `join(tend.stateDirectory("workers"), "workspaces", "manifest.json")`,
   * making the dependency visible at the definition's front door.
   */
  readonly manifestPath: string
  /**
   * This context's own durable comment cursor. The entry file passes
   * `join(tend.stateDirectory("pr-babysitters"), "comments.json")`.
   */
  readonly cursorPath: string
  readonly pollInterval?: Duration.DurationInput
}

const defaultCommand: PrBabysitterCommand = {
  run: ({ executable, args, cwd, env }) =>
    Effect.async<PrBabysitterCommandResult, unknown>((resume) => {
      const child = spawn(executable, [...args], {
        ...(cwd === undefined ? {} : { cwd }),
        env: { ...process.env, ...env },
        shell: false,
        stdio: ["ignore", "pipe", "ignore"],
      })
      let completed = false
      let stdout = ""
      child.stdout.setEncoding("utf8")
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk
      })
      child.once("error", (error) => {
        if (completed) return
        completed = true
        resume(Effect.fail(error))
      })
      child.once("close", (exitCode) => {
        if (completed) return
        completed = true
        resume(Effect.succeed({ exitCode: exitCode ?? 1, stdout }))
      })
      return Effect.sync(() => {
        if (!completed) child.kill()
      })
    }),
}

const decodeWorkspaces = (contents: string): Readonly<Record<string, string>> => {
  const manifest: unknown = JSON.parse(contents)
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("version" in manifest) ||
    manifest.version !== 1 ||
    !("sessions" in manifest) ||
    typeof manifest.sessions !== "object" ||
    manifest.sessions === null ||
    Array.isArray(manifest.sessions)
  ) {
    throw new Error("The Workers manifest is invalid.")
  }
  const workspaces: Record<string, string> = {}
  for (const [sessionId, entry] of Object.entries(manifest.sessions)) {
    if (
      typeof entry === "object" &&
      entry !== null &&
      "state" in entry &&
      entry.state === "ready" &&
      "workspacePath" in entry &&
      typeof entry.workspacePath === "string" &&
      isAbsolute(entry.workspacePath)
    ) {
      workspaces[sessionId] = entry.workspacePath
    }
  }
  return workspaces
}

const decodePullRequest = (stdout: string): PullRequestSnapshot => {
  const value: unknown = JSON.parse(stdout)
  if (
    typeof value !== "object" ||
    value === null ||
    !("number" in value) ||
    !Number.isSafeInteger(value.number) ||
    !("state" in value) ||
    !["OPEN", "CLOSED", "MERGED"].includes(String(value.state))
  ) {
    throw new Error("The pull request response is invalid.")
  }
  if (value.state === "MERGED") {
    return { number: value.number as number, state: "MERGED", comments: [] }
  }
  if (!("comments" in value) || !Array.isArray(value.comments)) {
    throw new Error("The pull request response is invalid.")
  }
  const comments = value.comments.map((comment: unknown) => {
    if (
      typeof comment !== "object" ||
      comment === null ||
      !("id" in comment) ||
      typeof comment.id !== "string" ||
      !("author" in comment) ||
      typeof comment.author !== "object" ||
      comment.author === null ||
      !("login" in comment.author) ||
      typeof comment.author.login !== "string"
    ) {
      throw new Error("The pull request comments are invalid.")
    }
    return { id: comment.id, author: { login: comment.author.login } }
  })
  return {
    number: value.number as number,
    state: value.state as PullRequestSnapshot["state"],
    comments,
  }
}

const latestCommentId = (pullRequest: PullRequestSnapshot): string | null =>
  pullRequest.comments.at(-1)?.id ?? null

const newCommentsSince = (
  pullRequest: PullRequestSnapshot,
  previous: string | null | undefined,
): readonly PullRequestComment[] => {
  if (previous === undefined) return []
  if (previous === null) return pullRequest.comments
  const cursorIndex = pullRequest.comments.findIndex(({ id }) => id === previous)
  return cursorIndex < 0 ? pullRequest.comments : pullRequest.comments.slice(cursorIndex + 1)
}

const decodeCommentCursors = (contents: string): CommentCursors => {
  const value: unknown = JSON.parse(contents)
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !("version" in value) ||
    value.version !== 1 ||
    !("cursors" in value) ||
    typeof value.cursors !== "object" ||
    value.cursors === null ||
    Array.isArray(value.cursors)
  ) {
    throw new Error("The PR Babysitters cursor file is invalid.")
  }
  const cursors: Record<string, Record<string, string | null>> = {}
  for (const [sessionId, sessionCursors] of Object.entries(value.cursors)) {
    if (
      typeof sessionCursors !== "object" ||
      sessionCursors === null ||
      Array.isArray(sessionCursors)
    ) {
      throw new Error("The PR Babysitters cursor file is invalid.")
    }
    const parsed: Record<string, string | null> = {}
    for (const [prNumber, commentCursor] of Object.entries(sessionCursors)) {
      if (
        !Number.isSafeInteger(Number(prNumber)) ||
        String(Number(prNumber)) !== prNumber ||
        (commentCursor !== null && typeof commentCursor !== "string")
      ) {
        throw new Error("The PR Babysitters cursor file is invalid.")
      }
      parsed[prNumber] = commentCursor
    }
    cursors[sessionId] = parsed
  }
  return cursors
}

const readCommentCursors = async (cursorPath: string): Promise<CommentCursors> => {
  try {
    return decodeCommentCursors(await readFile(cursorPath, "utf8"))
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return {}
    }
    throw error
  }
}

const writeCommentCursors = async (
  cursorPath: string,
  cursors: CommentCursors,
): Promise<void> => {
  const directory = dirname(cursorPath)
  await mkdir(directory, { recursive: true })
  const temporaryPath = join(
    directory,
    `.${basename(cursorPath)}.${randomUUID()}.tmp`,
  )
  let renamed = false
  try {
    await writeFile(
      temporaryPath,
      JSON.stringify({ version: 1, cursors }),
      "utf8",
    )
    await rename(temporaryPath, cursorPath)
    renamed = true
  } finally {
    if (!renamed) await rm(temporaryPath, { force: true })
  }
}

const cursorFor = (
  cursors: CommentCursors,
  sessionId: string,
  prNumber: number,
): string | null | undefined => cursors[sessionId]?.[String(prNumber)]

const withCursor = (
  cursors: CommentCursors,
  sessionId: string,
  prNumber: number,
  commentCursor: string | null,
): CommentCursors => ({
  ...cursors,
  [sessionId]: { ...cursors[sessionId], [prNumber]: commentCursor },
})

const withoutCursor = (
  cursors: CommentCursors,
  sessionId: string,
): CommentCursors => {
  const { [sessionId]: _removed, ...remaining } = cursors
  return remaining
}

const isBot = ({ author }: PullRequestComment): boolean =>
  author.login.toLowerCase().endsWith("[bot]")

const wakePrompt = (prNumber: number, repository: string): string =>
  `PR #${prNumber} has new human comments. Inspect it with gh pr view ${prNumber} --repo ${repository} and address them.`

const arrivalPrompt = (pr: string, repository: string): string =>
  `You are babysitting pull request ${pr}. Inspect it with gh pr view ${pr} --repo ${repository} and keep it moving until it merges.`

const answer = (value: unknown): string =>
  typeof value === "string" ? value.trim() : ""

export const createPrBabysitterPoller = ({
  command,
  manifestPath,
  repository,
  cursorPath,
  commandTimeout = "10 seconds",
}: CreatePrBabysitterPollerOptions) => {
  const runCommand: PrBabysitterCommand["run"] = (request) =>
    command.run(request).pipe(
      Effect.timeoutFail({
        duration: commandTimeout,
        onTimeout: () => new Error("The command timed out."),
      }),
    )
  return {
    poll: (sessions: SessionApi): Effect.Effect<void, unknown> =>
      Effect.gen(function* () {
        const inventory = yield* sessions.inspect()
        const watched = inventory.sessions.filter(
          (session) =>
            !session.archived &&
            session.contextId === PR_BABYSITTERS_CONTEXT_ID,
        )
        let cursors = yield* Effect.tryPromise(() => readCommentCursors(cursorPath))
        const presentSessionIds = new Set(
          inventory.sessions.map((session) => session.id),
        )
        let prunedCursors = cursors
        for (const sessionId of Object.keys(cursors)) {
          if (!presentSessionIds.has(sessionId)) {
            prunedCursors = withoutCursor(prunedCursors, sessionId)
          }
        }
        if (prunedCursors !== cursors) {
          const cleanupPersisted = yield* Effect.tryPromise(() =>
            writeCommentCursors(cursorPath, prunedCursors),
          ).pipe(
            Effect.as(true),
            Effect.catchAll(() => Effect.succeed(false)),
          )
          if (cleanupPersisted) cursors = prunedCursors
        }
        if (watched.length === 0) return
        const manifest = yield* Effect.tryPromise(() =>
          readFile(manifestPath, "utf8"),
        )
        const workspaces = yield* Effect.try({
          try: () => decodeWorkspaces(manifest),
          catch: () => new Error("The Workers manifest is invalid."),
        })
        for (const session of watched) {
          yield* Effect.gen(function* () {
            const cwd = workspaces[session.id]
            if (cwd === undefined) return
            const branch = yield* runCommand({
              executable: "git",
              args: ["branch", "--show-current"],
              cwd,
            })
            const branchName = branch.stdout.trim()
            if (branch.exitCode !== 0 || branchName === "") return
            const result = yield* runCommand({
              executable: "gh",
              args: [
                "pr",
                "view",
                branchName,
                "--repo",
                repository,
                "--json",
                "number,state,comments",
              ],
              cwd,
            })
            if (result.exitCode !== 0) return
            const pullRequest = yield* Effect.try({
              try: () => decodePullRequest(result.stdout),
              catch: () => new Error("The pull request response is invalid."),
            })
            if (pullRequest.state === "MERGED") {
              yield* sessions.archive({ sessionId: session.id })
              const updatedCursors = withoutCursor(cursors, session.id)
              yield* Effect.tryPromise(() =>
                writeCommentCursors(cursorPath, updatedCursors),
              )
              cursors = updatedCursors
              return
            }
            const hasNewHumanComment = newCommentsSince(
              pullRequest,
              cursorFor(cursors, session.id, pullRequest.number),
            ).some((comment) => !isBot(comment))
            if (hasNewHumanComment) {
              yield* sessions.sendInput({
                sessionId: session.id,
                input: wakePrompt(pullRequest.number, repository),
              })
            }
            const updatedCursors = withCursor(
              cursors,
              session.id,
              pullRequest.number,
              latestCommentId(pullRequest),
            )
            yield* Effect.tryPromise(() =>
              writeCommentCursors(cursorPath, updatedCursors),
            )
            cursors = updatedCursors
          }).pipe(Effect.catchAll(() => Effect.void))
        }
      }),
  }
}

/**
 * What the region says about the watching, given how the last few polls went.
 *
 * The healthy line is the one this context has always shown. The other two are
 * the point of the exercise: a babysitter whose `gh` calls are all failing used
 * to keep saying "Watching", because the loop swallowed the error to stay
 * alive. Now the swallowing is the loop's job and the saying-so is this
 * function's, so the two stopped being the same trade.
 *
 * One bad poll is weather and reads as a warning. Three in a row is not
 * weather any more — nothing has been babysat for three intervals, and the
 * chip goes red so that noticing does not depend on someone remembering to
 * look.
 */
export const babysittingStatus = (
  consecutiveFailures: number,
): ContextPresentationStatus =>
  consecutiveFailures === 0
    ? { text: "Watching", tone: "positive" }
    : {
        text: `poll failed ×${consecutiveFailures}`,
        tone: consecutiveFailures >= 3 ? "critical" : "warning",
      }

export const createPrBabysittersContextDefinition = ({
  repository,
  command = defaultCommand,
  manifestPath,
  cursorPath,
  pollInterval = "30 seconds",
}: CreatePrBabysittersContextDefinitionOptions): ContextDefinition => {
  const poller = createPrBabysitterPoller({
    command,
    cursorPath,
    manifestPath,
    repository,
  })
  return {
    id: PR_BABYSITTERS_CONTEXT_ID,
    title: "PR Babysitters",
    setup: ({ run, sessions, setIntake, setPresentation }) =>
      setPresentation({ status: babysittingStatus(0) }).pipe(
        // A session dropped here is being handed a pull request to watch. The
        // poller finds the rest from the workspace's branch; what it cannot
        // guess is which PR the human meant, so the door asks — and the question
        // is the field's own label, because an answer code reads back is a
        // control, not something drawn.
        Effect.zipRight(
          setIntake([
            {
              type: "text-input",
              properties: {
                label: "which PR should this one babysit?",
                binding: "pr",
              },
            },
          ]),
        ),
        // The loop is Tend's, and the label is what the region says when the
        // loop finally gives up on something: "poll pull requests: …". What
        // used to sit here was `catchAll(() => Effect.void)` wrapped around
        // the same poll — durable in the sense that a light switched off is
        // durable.
        Effect.zipRight(
          run(
            supervisedLoop(poller.poll(sessions), {
              interval: pollInterval,
              report: ({ consecutiveFailures }) =>
                setPresentation({
                  status: babysittingStatus(consecutiveFailures),
                }),
            }),
            { label: "poll pull requests" },
          ),
        ),
      ),
    // Runs before the move commits, so a commit that fails after this succeeds
    // means the user's retry calls it again with the same answers. Sending the
    // brief twice is survivable; anything that costs money or creates a
    // resource would need to be keyed on `sessionId` first. Handlers own their
    // idempotence, like `onSessionCreate`/`onSessionCleanup`.
    onSessionArrive: ({ data, sessionId, toolkit }) => {
      const pr = answer(data?.pr)
      // A programmatic arrival carries no answers; the poller picks the
      // session up on its next pass either way.
      if (pr.length === 0) return Effect.void
      return toolkit.sessions.sendInput({
        sessionId,
        input: arrivalPrompt(pr, repository),
      })
    },
  }
}
