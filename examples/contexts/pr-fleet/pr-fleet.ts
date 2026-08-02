import { spawn } from "node:child_process"
import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { randomUUID } from "node:crypto"
import { Duration, Effect, Schema } from "effect"
import { supervisedLoop } from "tend"
import type { FleetViewData } from "./fleet-view-data"
import type {
  ContextDefinition,
  ContextPresentationStatus,
  SessionApi,
  SessionLaunch,
} from "tend"

export const PR_FLEET_CONTEXT_ID = "pr-fleet"

// ── Strategy vocabulary ────────────────────────────────────────────────────────
//
// This context is the Tend-native decomposition of a single-script PR
// babysitting workflow. The parts map as follows:
//
//   workflow triage agent   → deterministic `classifyPullRequest` (no LLM)
//   workflow fix agents     → one fixer session per actionable PR, launch
//                             resolved through `fixerLaunch` with the
//                             complexity → harness routing table
//   coordinator mutations   → typed context commands, each policy-gated by
//                             `githubMutations` (default: disabled) and audit
//                             logged; the watcher itself never mutates GitHub
//   fleet/outage monitors   → the watcher loop: debounced two-poll
//                             confirmation, unknown-cycle skips

export type CiVerdict = "failing" | "pending" | "green" | "unknown"

export type PrBucket =
  | "merge-ready"
  | "needs-coderabbit"
  | "needs-human-review"
  | "needs-fix"
  | "adr-approvals"
  | "stacked-draft"
  | "waiting"

export type FixComplexity = "easy" | "hardish" | "hard"

/** Complexity → harness/model routing, mirroring the workflow's table. */
export const DEFAULT_FIX_ROUTING: Readonly<Record<FixComplexity, string>> = {
  easy: "sonnet",
  hardish: "opus",
  hard: "fable",
}

// ── GitHub snapshot schema (one `gh pr list` call for the whole fleet) ────────

const ReviewSchema = Schema.Struct({
  author: Schema.Struct({ login: Schema.String }),
  state: Schema.String,
})

const RollupEntrySchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  context: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  conclusion: Schema.optional(Schema.NullOr(Schema.String)),
  state: Schema.optional(Schema.String),
})

const PullRequestSchema = Schema.Struct({
  number: Schema.Number.pipe(
    Schema.filter((value) => Number.isSafeInteger(value) && value > 0),
  ),
  title: Schema.String,
  isDraft: Schema.Boolean,
  baseRefName: Schema.String,
  mergeable: Schema.optional(Schema.NullOr(Schema.String)),
  reviewDecision: Schema.optional(Schema.NullOr(Schema.String)),
  latestReviews: Schema.optionalWith(Schema.Array(ReviewSchema), {
    default: () => [],
  }),
  statusCheckRollup: Schema.optionalWith(Schema.Array(RollupEntrySchema), {
    default: () => [],
  }),
})

const FleetSnapshotSchema = Schema.Array(PullRequestSchema)

export type PullRequestSnapshot = typeof PullRequestSchema.Type
type RollupEntry = typeof RollupEntrySchema.Type

const decodeFleetSnapshot = Schema.decodeUnknown(FleetSnapshotSchema)

// ── Pure classification (unit-testable, no Effect, no IO) ─────────────────────

const FAILURE_CONCLUSIONS = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
])

const PENDING_MARKERS = new Set([
  "PENDING",
  "IN_PROGRESS",
  "QUEUED",
  "WAITING",
  "EXPECTED",
])

const rollupOutcome = (entry: RollupEntry): string => {
  if (entry.conclusion !== undefined && entry.conclusion !== null && entry.conclusion !== "") {
    return entry.conclusion
  }
  if (entry.state !== undefined && entry.state !== "") return entry.state
  if (entry.status !== undefined && entry.status !== "") return entry.status
  return "PENDING"
}

const rollupName = (entry: RollupEntry): string =>
  entry.name ?? entry.context ?? "unnamed-check"

export const ciVerdict = (rollup: readonly RollupEntry[]): CiVerdict => {
  if (rollup.length === 0) return "unknown"
  const outcomes = rollup.map(rollupOutcome)
  if (outcomes.some((outcome) => PENDING_MARKERS.has(outcome))) return "pending"
  if (outcomes.some((outcome) => FAILURE_CONCLUSIONS.has(outcome))) return "failing"
  return "green"
}

export const failingCheckNames = (
  rollup: readonly RollupEntry[],
): readonly string[] =>
  rollup
    .filter((entry) => FAILURE_CONCLUSIONS.has(rollupOutcome(entry)))
    .map(rollupName)

const isCodeRabbit = (login: string): boolean =>
  login.toLowerCase().startsWith("coderabbit")

export interface ClassificationPolicy {
  readonly mainBranch: string
  readonly adrGateCheckName: string
}

export const DEFAULT_POLICY: ClassificationPolicy = {
  mainBranch: "main",
  adrGateCheckName: "ADR Approval Gate",
}

export interface ClassifiedPullRequest {
  readonly number: number
  readonly title: string
  readonly bucket: PrBucket
  readonly verdict: CiVerdict
  readonly failingChecks: readonly string[]
  readonly complexity: FixComplexity
}

/**
 * The strategy rules, deterministically:
 *
 * 1. green + conflict free + CodeRabbit approved + human approved + base main
 *    → merge-ready (merging stays a policy-gated command, never automatic).
 * 2. green + conflict free + human approved, CodeRabbit not → needs-coderabbit.
 * 3. green + conflict free + CodeRabbit approved, no human → needs-human-review.
 * 4/5. failing CI (other than the ADR gate), conflicts, or human changes
 *    requested → needs-fix.
 * 6. only the ADR gate failing → adr-approvals (left alone; reviews/conflicts
 *    still classify above).
 * 7. draft on a non-main base → stacked-draft (never request review; when its
 *    base merges the owner rebases and undrafts).
 */
export const classifyPullRequest = (
  pullRequest: PullRequestSnapshot,
  policy: ClassificationPolicy = DEFAULT_POLICY,
): ClassifiedPullRequest => {
  const verdict = ciVerdict(pullRequest.statusCheckRollup)
  const failing = failingCheckNames(pullRequest.statusCheckRollup)
  const conflictFree = pullRequest.mergeable === "MERGEABLE"
  const humanApproved = pullRequest.latestReviews.some(
    (review) => review.state === "APPROVED" && !isCodeRabbit(review.author.login),
  )
  const coderabbitApproved = pullRequest.latestReviews.some(
    (review) => review.state === "APPROVED" && isCodeRabbit(review.author.login),
  )
  const changesRequested = pullRequest.latestReviews.some(
    (review) => review.state === "CHANGES_REQUESTED",
  )
  const onlyAdrGateFailing =
    verdict === "failing" &&
    failing.length > 0 &&
    failing.every((name) => name === policy.adrGateCheckName)

  const base = (bucket: PrBucket, complexity: FixComplexity = "hardish") => ({
    number: pullRequest.number,
    title: pullRequest.title,
    bucket,
    verdict,
    failingChecks: failing,
    complexity,
  })

  if (pullRequest.isDraft && pullRequest.baseRefName !== policy.mainBranch) {
    return base("stacked-draft")
  }
  if (pullRequest.isDraft) return base("waiting")
  if (verdict === "unknown" || verdict === "pending") return base("waiting")
  if (onlyAdrGateFailing && !changesRequested && conflictFree) {
    return base("adr-approvals")
  }
  if (verdict === "failing") return base("needs-fix", "hard")
  if (!conflictFree) return base("needs-fix", "hardish")
  if (changesRequested) return base("needs-fix", "hardish")
  if (humanApproved && coderabbitApproved) return base("merge-ready")
  if (humanApproved) return base("needs-coderabbit", "easy")
  if (coderabbitApproved) return base("needs-human-review")
  return base("needs-human-review")
}

/** One-line fingerprint used for the debounced change detection. */
export const fingerprint = (classified: ClassifiedPullRequest): string =>
  `${classified.bucket} ci=${classified.verdict} failing=[${classified.failingChecks.join("|")}]`

export interface DebounceState {
  readonly confirmed: Readonly<Record<string, string>>
  readonly candidate: Readonly<Record<string, string>>
}

export const EMPTY_DEBOUNCE_STATE: DebounceState = {
  confirmed: {},
  candidate: {},
}

export interface DebounceResult {
  readonly state: DebounceState
  readonly changed: boolean
}

/**
 * Two-poll confirmation: a new fingerprint is reported only after it is
 * observed on two consecutive polls, so transient API flapping (a GitHub
 * outage returning partial data) cannot emit phantom transitions.
 */
export const applyObservation = (
  state: DebounceState,
  key: string,
  observed: string,
): DebounceResult => {
  const confirmed = state.confirmed[key]
  if (confirmed === undefined) {
    return {
      state: {
        confirmed: { ...state.confirmed, [key]: observed },
        candidate: state.candidate,
      },
      changed: false,
    }
  }
  if (observed === confirmed) {
    if (state.candidate[key] === undefined) return { state, changed: false }
    const { [key]: _dropped, ...candidate } = state.candidate
    return { state: { confirmed: state.confirmed, candidate }, changed: false }
  }
  if (state.candidate[key] === observed) {
    const { [key]: _dropped, ...candidate } = state.candidate
    return {
      state: {
        confirmed: { ...state.confirmed, [key]: observed },
        candidate,
      },
      changed: true,
    }
  }
  return {
    state: {
      confirmed: state.confirmed,
      candidate: { ...state.candidate, [key]: observed },
    },
    changed: false,
  }
}

// ── Command runner (same shape as the pr-babysitters example) ─────────────────

export interface PrFleetCommandRequest {
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd?: string
}

export interface PrFleetCommandResult {
  readonly exitCode: number
  readonly stdout: string
}

export interface PrFleetCommand {
  readonly run: (
    request: PrFleetCommandRequest,
  ) => Effect.Effect<PrFleetCommandResult, unknown>
}

const defaultCommand: PrFleetCommand = {
  run: ({ executable, args, cwd }) =>
    Effect.async<PrFleetCommandResult, unknown>((resume) => {
      const child = spawn(executable, [...args], {
        ...(cwd === undefined ? {} : { cwd }),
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

// ── Context-owned storage ──────────────────────────────────────────────────────

interface FleetState {
  readonly debounce: DebounceState
  readonly fixerSessions: Readonly<Record<string, string>>
}

const EMPTY_FLEET_STATE: FleetState = {
  debounce: EMPTY_DEBOUNCE_STATE,
  fixerSessions: {},
}

const readFleetState = async (statePath: string): Promise<FleetState> => {
  try {
    const value: unknown = JSON.parse(await readFile(statePath, "utf8"))
    if (
      typeof value !== "object" ||
      value === null ||
      !("version" in value) ||
      value.version !== 1 ||
      !("debounce" in value) ||
      !("fixerSessions" in value)
    ) {
      return EMPTY_FLEET_STATE
    }
    return {
      debounce: value.debounce as DebounceState,
      fixerSessions: value.fixerSessions as Readonly<Record<string, string>>,
    }
  } catch {
    return EMPTY_FLEET_STATE
  }
}

const writeFleetState = async (
  statePath: string,
  state: FleetState,
): Promise<void> => {
  const directory = dirname(statePath)
  await mkdir(directory, { recursive: true })
  const temporaryPath = join(directory, `.${basename(statePath)}.${randomUUID()}.tmp`)
  let renamed = false
  try {
    await writeFile(
      temporaryPath,
      JSON.stringify({ version: 1, ...state }),
      "utf8",
    )
    await rename(temporaryPath, statePath)
    renamed = true
  } finally {
    if (!renamed) await rm(temporaryPath, { force: true })
  }
}

const appendAuditRecord = async (
  auditPath: string,
  record: Readonly<Record<string, unknown>>,
): Promise<void> => {
  await mkdir(dirname(auditPath), { recursive: true })
  await appendFile(
    auditPath,
    `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`,
    "utf8",
  )
}

// ── Context definition ─────────────────────────────────────────────────────────

/**
 * What the region says when the fleet cannot be read.
 *
 * A healthy poll writes its own status — the rollup, counted off the fleet it
 * just fetched — so this is only ever the bad half plus the line the context
 * opens with. The old loop had no bad half: `catchAll(() => Effect.void)` left
 * the last good rollup on screen indefinitely, which is worse than a blank,
 * because a stale count looks exactly like a fresh one.
 *
 * One failure is a warning; three in a row means nothing on that chip has been
 * true for three intervals, and it goes red.
 */
export const fleetWatchStatus = (
  consecutiveFailures: number,
): ContextPresentationStatus =>
  consecutiveFailures === 0
    ? { text: "Watching fleet", tone: "neutral" }
    : {
        text: `poll failed ×${consecutiveFailures}`,
        tone: consecutiveFailures >= 3 ? "critical" : "warning",
      }

export interface CreatePrFleetContextDefinitionOptions {
  readonly repository: string
  readonly author?: string
  /** Reviewers eligible for review requests. Requests never go elsewhere. */
  readonly reviewerPool: readonly string[]
  /**
   * GitHub mutations master switch. While "disabled" (the default) every
   * mutation command refuses and logs; the watcher is read-only regardless.
   */
  readonly githubMutations?: "disabled" | "enabled"
  /**
   * Builds the launch for a fixer session. Receives the classified PR and the
   * routed harness label from DEFAULT_FIX_ROUTING. Defaults to a `pi` session
   * seeded with the fix brief; override to launch any harness.
   */
  readonly fixerLaunch?: (
    pullRequest: ClassifiedPullRequest,
    routedModel: string,
  ) => SessionLaunch
  readonly command?: PrFleetCommand
  readonly pollInterval?: Duration.DurationInput
  /**
   * Where this context keeps its debounce state and audit log. Required: the
   * entry file passes `tend.stateDirectory("pr-fleet")`, so the same source
   * runs wherever the daemon's state root happens to live.
   */
  readonly stateDirectory: string
}

const fixBrief = (
  pullRequest: ClassifiedPullRequest,
  repository: string,
): string =>
  [
    `Fix PR #${pullRequest.number} ("${pullRequest.title}") in ${repository}.`,
    pullRequest.failingChecks.length > 0
      ? `Failing checks: ${pullRequest.failingChecks.join(", ")}.`
      : "CI is green; resolve the merge conflicts and/or requested changes.",
    "Never force-push. Merge the base branch to resolve conflicts.",
    "Do not merge the PR, comment, or dismiss reviews — report instead.",
  ].join(" ")

const defaultFixerLaunch =
  (repository: string) =>
  (pullRequest: ClassifiedPullRequest, routedModel: string): SessionLaunch => ({
    executable: "pi",
    args: ["--model-tier", routedModel, fixBrief(pullRequest, repository)],
  })

const disabledMessage =
  "GitHub mutations are disabled for the pr-fleet context. Set githubMutations to \"enabled\" in tend.context.ts to allow this command."

export const createPrFleetContextDefinition = ({
  repository,
  author = "@me",
  reviewerPool,
  githubMutations = "disabled",
  fixerLaunch,
  command = defaultCommand,
  pollInterval = "150 seconds",
  stateDirectory,
}: CreatePrFleetContextDefinitionOptions): ContextDefinition => {
  const statePath = join(stateDirectory, "fleet.json")
  const auditPath = join(stateDirectory, "audit.jsonl")
  const resolveFixerLaunch = fixerLaunch ?? defaultFixerLaunch(repository)

  const runGh = (
    args: readonly string[],
  ): Effect.Effect<PrFleetCommandResult, unknown> =>
    command
      .run({ executable: "gh", args })
      .pipe(
        Effect.timeoutFail({
          duration: "30 seconds",
          onTimeout: () => new Error("The gh command timed out."),
        }),
      )

  const requireMutationsEnabled = (
    commandId: string,
    input: unknown,
  ): Effect.Effect<void, unknown> =>
    githubMutations === "enabled"
      ? Effect.void
      : Effect.tryPromise(() =>
          appendAuditRecord(auditPath, {
            commandId,
            input,
            outcome: "refused-mutations-disabled",
          }),
        ).pipe(Effect.zipRight(Effect.fail(new Error(disabledMessage))))

  const auditedGh = (
    commandId: string,
    input: unknown,
    args: readonly string[],
  ): Effect.Effect<string, unknown> =>
    requireMutationsEnabled(commandId, input).pipe(
      Effect.zipRight(runGh(args)),
      Effect.tap((result) =>
        Effect.tryPromise(() =>
          appendAuditRecord(auditPath, {
            commandId,
            input,
            outcome: result.exitCode === 0 ? "ok" : "failed",
            exitCode: result.exitCode,
          }),
        ),
      ),
      Effect.flatMap((result) =>
        result.exitCode === 0
          ? Effect.succeed(result.stdout)
          : Effect.fail(new Error(`gh exited with ${result.exitCode}.`)),
      ),
    )

  const snapshotFleet = (): Effect.Effect<
    readonly PullRequestSnapshot[],
    unknown
  > =>
    runGh([
      "pr",
      "list",
      "--repo",
      repository,
      "--author",
      author,
      "--state",
      "open",
      "--limit",
      "50",
      "--json",
      "number,title,isDraft,baseRefName,mergeable,reviewDecision,latestReviews,statusCheckRollup",
    ]).pipe(
      Effect.flatMap((result) =>
        result.exitCode === 0
          ? Effect.try({
              try: (): unknown => JSON.parse(result.stdout),
              catch: () => new Error("The fleet snapshot is invalid JSON."),
            })
          : Effect.fail(new Error(`gh pr list exited with ${result.exitCode}.`)),
      ),
      Effect.flatMap((parsed) => decodeFleetSnapshot(parsed)),
    )

  const ensureFixerSession = (
    sessions: SessionApi,
    state: FleetState,
    classified: ClassifiedPullRequest,
  ): Effect.Effect<FleetState, unknown> =>
    Effect.gen(function* () {
      const key = String(classified.number)
      const existing = state.fixerSessions[key]
      if (existing !== undefined) {
        const inventory = yield* sessions.inspect()
        const live = inventory.sessions.some(
          (session) => session.id === existing && !session.archived,
        )
        if (live) return state
      }
      const routedModel = DEFAULT_FIX_ROUTING[classified.complexity]
      const created = yield* sessions.create({
        contextId: PR_FLEET_CONTEXT_ID,
        launch: resolveFixerLaunch(classified, routedModel),
      })
      yield* sessions.setDisplayName({
        sessionId: created.id,
        displayName: `fix #${classified.number}`,
      })
      return {
        ...state,
        fixerSessions: { ...state.fixerSessions, [key]: created.id },
      }
    })

  const pollOnce = (
    sessions: SessionApi,
    setPresentation: (presentation: {
      status?: { text: string; tone: "neutral" | "positive" | "warning" | "critical" }
      data?: FleetViewData
    }) => Effect.Effect<void, unknown>,
  ): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const fleet = yield* snapshotFleet()
      const classified = fleet.map((pullRequest) =>
        classifyPullRequest(pullRequest),
      )
      let state = yield* Effect.tryPromise(() => readFleetState(statePath))
      const changedNumbers: number[] = []
      for (const entry of classified) {
        if (entry.bucket === "waiting" && entry.verdict === "unknown") continue
        const result = applyObservation(
          state.debounce,
          String(entry.number),
          fingerprint(entry),
        )
        state = { ...state, debounce: result.state }
        if (result.changed) changedNumbers.push(entry.number)
      }
      for (const entry of classified) {
        // Dispatch on a confirmed transition into needs-fix, and also on the
        // first-ever sighting of a PR that is already needs-fix (a monitor
        // that only reports changes is blind to actionable baselines).
        const neverDispatched =
          state.fixerSessions[String(entry.number)] === undefined
        const actionable =
          entry.bucket === "needs-fix" &&
          (changedNumbers.includes(entry.number) || neverDispatched)
        if (actionable) {
          state = yield* ensureFixerSession(sessions, state, entry)
        }
      }
      yield* Effect.tryPromise(() => writeFleetState(statePath, state))
      const counts = new Map<PrBucket, number>()
      for (const entry of classified) {
        counts.set(entry.bucket, (counts.get(entry.bucket) ?? 0) + 1)
      }
      const tone =
        (counts.get("needs-fix") ?? 0) > 0
          ? "warning"
          : (counts.get("merge-ready") ?? 0) > 0
            ? "positive"
            : "neutral"
      /* What this fleet knows about its own sessions, handed straight to the
         view beside this file. Tend never reads any of it: `bucket`,
         `verdict` and `failingChecks` are this workflow's words, they mean
         nothing to the canvas, and `tend.view.tsx` is where they turn into
         lanes and chips. The keys are session ids because that is the one
         thing both sides already agree on. */
      yield* setPresentation({
        status: {
          text: `${classified.length} open · ${counts.get("needs-fix") ?? 0} fixing · ${counts.get("merge-ready") ?? 0} merge-ready`,
          tone,
        },
        data: {
          pullRequests: classified.flatMap((entry) => {
            const sessionId = state.fixerSessions[String(entry.number)]
            return sessionId === undefined
              ? []
              : [
                  {
                    sessionId,
                    number: entry.number,
                    bucket: entry.bucket,
                    verdict: entry.verdict,
                    failingChecks: entry.failingChecks.slice(0, 3),
                  },
                ]
          }),
        },
      })
    })

  const reviewerSchema = Schema.String.pipe(
    Schema.filter((value) => reviewerPool.includes(value), {
      message: () =>
        `must be one of the configured reviewers: ${reviewerPool.join(", ")}`,
    }),
  )

  return {
    id: PR_FLEET_CONTEXT_ID,
    title: "PR Fleet",
    commands: [
      {
        id: "request-review",
        description:
          "Request a review from a reviewer in the configured pool. Policy-gated by githubMutations.",
        input: Schema.Struct({
          pullRequest: Schema.Number,
          reviewer: reviewerSchema,
        }),
        output: Schema.Struct({ requested: Schema.Boolean }),
        run: ({ input }) =>
          auditedGh("request-review", input, [
            "pr",
            "edit",
            String(input.pullRequest),
            "--repo",
            repository,
            "--add-reviewer",
            input.reviewer,
          ]).pipe(Effect.as({ requested: true })),
      },
      {
        id: "coderabbit-review",
        description:
          'Comment "@coderabbit review" on a PR. Policy-gated by githubMutations.',
        input: Schema.Struct({ pullRequest: Schema.Number }),
        output: Schema.Struct({ commented: Schema.Boolean }),
        run: ({ input }) =>
          auditedGh("coderabbit-review", input, [
            "pr",
            "comment",
            String(input.pullRequest),
            "--repo",
            repository,
            "--body",
            "@coderabbit review",
          ]).pipe(Effect.as({ commented: true })),
      },
      {
        id: "dismiss-review",
        description:
          "Dismiss a stale review with a proof message after its points are verified fixed. Policy-gated by githubMutations.",
        input: Schema.Struct({
          pullRequest: Schema.Number,
          reviewId: Schema.Number,
          proof: Schema.String.pipe(Schema.minLength(20)),
        }),
        output: Schema.Struct({ dismissed: Schema.Boolean }),
        run: ({ input }) =>
          auditedGh("dismiss-review", input, [
            "api",
            "-X",
            "PUT",
            `repos/${repository}/pulls/${input.pullRequest}/reviews/${input.reviewId}/dismissals`,
            "-f",
            `message=${input.proof}`,
          ]).pipe(Effect.as({ dismissed: true })),
      },
      {
        id: "merge",
        description:
          "Merge a merge-ready PR (squash). Policy-gated by githubMutations; refuses unless the current snapshot classifies it merge-ready.",
        input: Schema.Struct({ pullRequest: Schema.Number }),
        output: Schema.Struct({ merged: Schema.Boolean }),
        run: ({ input }) =>
          snapshotFleet().pipe(
            Effect.flatMap((fleet) => {
              const target = fleet.find(
                (pullRequest) => pullRequest.number === input.pullRequest,
              )
              const classified =
                target === undefined ? undefined : classifyPullRequest(target)
              return classified?.bucket === "merge-ready"
                ? Effect.void
                : Effect.fail(
                    new Error(
                      `PR #${input.pullRequest} is not merge-ready (bucket: ${classified?.bucket ?? "not found"}).`,
                    ),
                  )
            }),
            Effect.zipRight(
              auditedGh("merge", input, [
                "pr",
                "merge",
                String(input.pullRequest),
                "--repo",
                repository,
                "--squash",
              ]),
            ),
            Effect.as({ merged: true }),
          ),
      },
    ],
    setup: ({ run, sessions, setPresentation }) =>
      setPresentation({ status: fleetWatchStatus(0) }).pipe(
        // `pollOnce` writes its own status when it succeeds — the fleet
        // rollup. The report below only ever overwrites that with bad news,
        // and hands it straight back the moment a poll works again.
        Effect.zipRight(
          run(
            supervisedLoop(pollOnce(sessions, setPresentation), {
              interval: pollInterval,
              report: ({ consecutiveFailures }) =>
                consecutiveFailures === 0
                  ? Effect.void
                  : setPresentation({
                      status: fleetWatchStatus(consecutiveFailures),
                    }),
            }),
            { label: "poll the fleet" },
          ),
        ),
      ),
  }
}
