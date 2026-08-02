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
import type {
  BabysitterPullRequestView,
  BabysitterStackPlacement,
  BabysitterViewData,
} from "./babysitter-view-data"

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

interface PullRequestChecks {
  readonly summary: BabysitterPullRequestView["checks"]
  readonly failing: readonly string[]
}

interface PullRequestSnapshot {
  readonly number: number
  readonly state: "OPEN" | "CLOSED" | "MERGED"
  readonly comments: readonly PullRequestComment[]
  readonly headRefName?: string
  readonly baseRefName?: string
  readonly checks: PullRequestChecks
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
  /**
   * Receives what this poll saw — every watched PR's checks and stack
   * placement — at the end of each successful pass. The definition wires this
   * to `setPresentation({ data })` for `tend.view.tsx` to read; a poller
   * built without it watches exactly as before.
   */
  readonly onData?: (
    data: BabysitterViewData,
  ) => Effect.Effect<void, unknown>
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

const FAILING_CHECK_CONCLUSIONS = new Set([
  "FAILURE",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
])

const NAMED_FAILING_CHECKS_LIMIT = 3

/**
 * Read `statusCheckRollup` the way a babysitter needs it: which checks are
 * red, and whether anything is still running. Deliberately lenient where
 * everything around it is strict — a rollup gh did not return, or returned in
 * a shape this file has not seen, is "no checks reported", never a failed
 * poll: the comment-watching this context exists for must not stop because
 * CI reporting changed shape.
 */
const decodeChecks = (value: unknown): PullRequestChecks => {
  if (!Array.isArray(value)) return { summary: "none", failing: [] }
  const failing: string[] = []
  let pending = 0
  let reported = 0
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue
    const record = entry as Record<string, unknown>
    // A CheckRun has `name`/`status`/`conclusion`; a legacy StatusContext has
    // `context`/`state`. Both arrive in the same rollup array.
    const name =
      typeof record["name"] === "string"
        ? record["name"]
        : typeof record["context"] === "string"
          ? record["context"]
          : "unnamed check"
    if (typeof record["state"] === "string") {
      reported += 1
      if (record["state"] === "FAILURE" || record["state"] === "ERROR") {
        failing.push(name)
      } else if (record["state"] === "PENDING" || record["state"] === "EXPECTED") {
        pending += 1
      }
      continue
    }
    if (typeof record["status"] !== "string") continue
    reported += 1
    if (record["status"] !== "COMPLETED") {
      pending += 1
      continue
    }
    if (
      typeof record["conclusion"] === "string" &&
      FAILING_CHECK_CONCLUSIONS.has(record["conclusion"])
    ) {
      failing.push(name)
    }
  }
  return {
    summary:
      failing.length > 0
        ? "failing"
        : pending > 0
          ? "pending"
          : reported > 0
            ? "passing"
            : "none",
    failing: failing.slice(0, NAMED_FAILING_CHECKS_LIMIT),
  }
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
  const record = value as Record<string, unknown>
  const branches = {
    ...(typeof record["headRefName"] === "string" && record["headRefName"] !== ""
      ? { headRefName: record["headRefName"] }
      : {}),
    ...(typeof record["baseRefName"] === "string" && record["baseRefName"] !== ""
      ? { baseRefName: record["baseRefName"] }
      : {}),
  }
  const checks = decodeChecks(record["statusCheckRollup"])
  if (value.state === "MERGED") {
    return {
      number: value.number as number,
      state: "MERGED",
      comments: [],
      ...branches,
      checks,
    }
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
    ...branches,
    checks,
  }
}

/**
 * Where each watched PR stands among the other watched PRs — a stack is a
 * chain of branches, read off the same `baseRefName`/`headRefName` every PR
 * already carries. Pure and exported so the relationship the view draws can
 * be pinned without a poller around it.
 *
 * A PR whose base is another watched PR's head stacks on it. The root is the
 * PR at the bottom; positions count 1-based from there. A PR in no stack gets
 * no placement. A cycle (never what anyone meant, but representable in git)
 * is broken at its lowest PR number rather than looping forever.
 */
export const placeInStacks = (
  pullRequests: readonly {
    readonly number: number
    readonly headRefName?: string
    readonly baseRefName?: string
  }[],
): ReadonlyMap<number, BabysitterStackPlacement> => {
  const byHead = new Map<string, number>()
  for (const pullRequest of pullRequests) {
    if (
      pullRequest.headRefName !== undefined &&
      !byHead.has(pullRequest.headRefName)
    ) {
      byHead.set(pullRequest.headRefName, pullRequest.number)
    }
  }
  const parentOf = new Map<number, number>()
  const childrenOf = new Map<number, number[]>()
  for (const pullRequest of pullRequests) {
    const parent =
      pullRequest.baseRefName === undefined
        ? undefined
        : byHead.get(pullRequest.baseRefName)
    if (parent === undefined || parent === pullRequest.number) continue
    parentOf.set(pullRequest.number, parent)
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), pullRequest.number])
  }
  const placements = new Map<number, BabysitterStackPlacement>()
  const placed = new Set<number>()
  const walk = (root: number) => {
    const members: { number: number; position: number; onNumber?: number }[] = []
    const queue: { number: number; position: number; onNumber?: number }[] = [
      { number: root, position: 1 },
    ]
    while (queue.length > 0) {
      const next = queue.shift()!
      if (placed.has(next.number)) continue
      placed.add(next.number)
      members.push(next)
      for (const child of [...(childrenOf.get(next.number) ?? [])].sort(
        (left, right) => left - right,
      )) {
        queue.push({ number: child, position: next.position + 1, onNumber: next.number })
      }
    }
    if (members.length < 2) return
    for (const member of members) {
      placements.set(member.number, {
        root,
        position: member.position,
        size: members.length,
        ...(member.onNumber === undefined ? {} : { onNumber: member.onNumber }),
      })
    }
  }
  const numbers = [...pullRequests.map(({ number }) => number)].sort(
    (left, right) => left - right,
  )
  for (const number of numbers) {
    if (!parentOf.has(number)) walk(number)
  }
  // Whatever remains unplaced but parented is a cycle; its lowest number is
  // as good a root as any.
  for (const number of numbers) {
    if (parentOf.has(number) && !placed.has(number)) walk(number)
  }
  return placements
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
  onData,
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
        // What this pass saw, for the region's own view. A session whose PR
        // could not be read this pass contributes no row — its card still
        // renders, unplaced, which is the honest thing to show for it.
        const observed: Omit<BabysitterPullRequestView, "stack">[] = []
        const publishObserved = () =>
          onData === undefined
            ? Effect.void
            : onData({
                pullRequests: (() => {
                  const placements = placeInStacks(observed)
                  return observed.map((row) => {
                    const stack = placements.get(row.number)
                    return stack === undefined ? row : { ...row, stack }
                  })
                })(),
              })
        if (watched.length === 0) {
          yield* publishObserved()
          return
        }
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
                "number,state,comments,baseRefName,headRefName,statusCheckRollup",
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
            observed.push({
              sessionId: session.id,
              number: pullRequest.number,
              state: pullRequest.state,
              ...(pullRequest.headRefName === undefined
                ? {}
                : { headRefName: pullRequest.headRefName }),
              ...(pullRequest.baseRefName === undefined
                ? {}
                : { baseRefName: pullRequest.baseRefName }),
              checks: pullRequest.checks.summary,
              failingChecks: pullRequest.checks.failing,
            })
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
        yield* publishObserved()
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
  /* A publish replaces the whole presentation, so whoever publishes the
     status must carry the data and the other way round — otherwise the
     supervised loop's "poll failed ×2" would erase the stacks and checks the
     last good poll saw, which are still the truest thing known. Identical
     consecutive payloads stay unsent: a poll that saw nothing new says
     nothing new. */
  let lastStatus = babysittingStatus(0)
  let lastData: BabysitterViewData | undefined
  let lastPublished: string | undefined
  const publishCarried = (
    setPresentation: (presentation: {
      status: ContextPresentationStatus
      data?: BabysitterViewData
    }) => Effect.Effect<void, unknown>,
  ) =>
    Effect.suspend(() => {
      const presentation = {
        status: lastStatus,
        ...(lastData === undefined ? {} : { data: lastData }),
      }
      const rendered = JSON.stringify(presentation)
      if (rendered === lastPublished) return Effect.void
      return setPresentation(presentation).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            lastPublished = rendered
          }),
        ),
      )
    })
  return {
    id: PR_BABYSITTERS_CONTEXT_ID,
    title: "PR Babysitters",
    setup: ({ run, sessions, setIntake, setPresentation }) => {
      // Built here rather than beside the definition because `onData` needs
      // this activation's `setPresentation` — the poll that saw the world and
      // the publish that shows it belong to the same lifetime.
      const poller = createPrBabysitterPoller({
        command,
        cursorPath,
        manifestPath,
        repository,
        onData: (data) =>
          Effect.suspend(() => {
            lastData = data
            // A pass that delivered data is a pass that succeeded, so the
            // status printed beside it is the healthy one — the loop's own
            // recovery report lands right after and dedupes to nothing.
            lastStatus = babysittingStatus(0)
            return publishCarried(setPresentation)
          }),
      })
      return publishCarried(setPresentation).pipe(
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
                Effect.suspend(() => {
                  lastStatus = babysittingStatus(consecutiveFailures)
                  return publishCarried(setPresentation)
                }),
            }),
            { label: "poll pull requests" },
          ),
        ),
      )
    },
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
