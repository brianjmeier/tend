import { spawn } from "node:child_process"
import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { randomUUID } from "node:crypto"
import { Duration, Effect, Schema } from "effect"
import { supervisedLoop } from "tend"
import type {
  ContextDefinition,
  ContextToolkit,
  SessionApi,
  SessionLaunch,
} from "tend"
import { MEDIC_PROGRAM_SOURCE } from "./medic-programs"

export const PR_MEDICS_CONTEXT_ID = "pr-medics"

/**
 * The one action this context answers on the presentation rail: dispatch a medic
 * to whichever PR most needs one. The board draws the invitation; the strip's
 * button is what carries it, because a drawing holds no controls.
 */
export const DISPATCH_WORST_ACTION_ID = "dispatch-worst"

// ── What this context is ───────────────────────────────────────────────────────
//
// The successor to the pr-fleet example, closing the gaps its README verdict
// named:
//
//   durability      → the fleet watcher lives in the Tend daemon, not a chat
//                     session; the transcript's improvised monitors died twice
//                     with client restarts
//   where it runs   → nowhere in particular. The context is plain local
//                     execution and installs by copy into a daemon's contexts
//                     directory — a laptop's, or a remote home's
//                     `~/.tend/contexts/`, which is how the medics end up on
//                     the devbox next to the repo clone
//   handwritten     → each medic handwrites its own status through the
//                     session's native agent capability. The daemon that
//                     spawned it minted that capability on the same machine,
//                     so there is nothing to bridge
//   wake path       → "state I cannot classify" is itself an event: repeated
//                     fleet-snapshot failures dispatch one reasoning (triage)
//                     session instead of silently retrying forever
//
// The watcher is read-only. GitHub mutations stay behind typed, audited,
// policy-gated commands exactly as in pr-fleet.

export type CiVerdict = "failing" | "pending" | "green" | "unknown"

export type PrBucket =
  | "merge-ready"
  | "needs-coderabbit"
  | "needs-human-review"
  | "needs-fix"
  | "adr-approvals"
  | "stacked-draft"
  | "waiting"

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
// Same strategy semantics as the pr-fleet example, kept self-contained so the
// directory installs by copy.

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
}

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

  const base = (bucket: PrBucket) => ({
    number: pullRequest.number,
    title: pullRequest.title,
    bucket,
    verdict,
    failingChecks: failing,
  })

  if (pullRequest.isDraft && pullRequest.baseRefName !== policy.mainBranch) {
    return base("stacked-draft")
  }
  if (pullRequest.isDraft) return base("waiting")
  if (verdict === "unknown" || verdict === "pending") return base("waiting")
  if (onlyAdrGateFailing && !changesRequested && conflictFree) {
    return base("adr-approvals")
  }
  if (verdict === "failing") return base("needs-fix")
  if (!conflictFree) return base("needs-fix")
  if (changesRequested) return base("needs-fix")
  if (humanApproved && coderabbitApproved) return base("merge-ready")
  if (humanApproved) return base("needs-coderabbit")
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

// ── Wake path: unclassifiable state is itself an event ─────────────────────────

export const DEFAULT_WAKE_THRESHOLD = 3

/**
 * The watcher wakes one reasoning session when the fleet snapshot has failed
 * this many consecutive times — the "state I cannot classify" case the
 * pr-fleet verdict noted was never wired. Exactly at the threshold, so one
 * wedged watcher wakes one triage session and not one per interval forever;
 * `supervisedLoop` keeps the count and resets it on the first good snapshot.
 */
export const shouldWakeTriage = (
  consecutiveFailures: number,
  threshold: number = DEFAULT_WAKE_THRESHOLD,
): boolean => consecutiveFailures === threshold

/**
 * What the region says when the fleet cannot be snapshotted.
 *
 * A healthy poll writes its own status — the fleet rollup — so this is only
 * the bad half. One failure is a warning. Three in a row is the default
 * threshold, and the line says so out loud, because at that point Tend has
 * woken a session about it and the person reading the chip should know a
 * decision was made on their behalf.
 */
export const snapshotFailureStatus = (
  consecutiveFailures: number,
  triageDispatched: boolean,
): { readonly text: string; readonly tone: "warning" | "critical" } => ({
  text: triageDispatched
    ? `snapshot failing ×${consecutiveFailures} — triage dispatched`
    : `snapshot failing ×${consecutiveFailures}`,
  tone: consecutiveFailures >= DEFAULT_WAKE_THRESHOLD ? "critical" : "warning",
})

// ── The fleet board (pure) ─────────────────────────────────────────────────────
//
// Tend's board vocabulary is domain-free: one drawn surface — strokes, text,
// rects, ellipses, arrows, with integer geometry and a colour — and the typed
// controls code reads back. It knows nothing about pull requests and never
// will. Everything that makes this a *fleet* board is drawn right here, in
// userland: the boxes, the inks, the column a session id sits in, and which of
// the two voices each line is written in. That is the whole claim board-api.md
// §0 makes, tested against one real workflow.
//
// A drawn board is also a recorded loss. A medic's session id is text here, not
// a live reference that renders the session's own activity — that went with the
// component vocabulary (board-api.md, 2026-07-29), and nothing in the element
// grammar brings it back.

type BoardComponents = Parameters<ContextToolkit["setBoard"]>[0]
type BoardComponent = BoardComponents[number]
type DrawnElement = Readonly<
  Record<string, NonNullable<BoardComponent["properties"]>[string]>
>

/** One classified pull request, plus the live medic on it if there is one. */
export interface FleetBoardEntry {
  readonly pullRequest: ClassifiedPullRequest
  readonly medicSessionId?: string
}

// The repo's four inks. Nothing in the grammar knows what a colour means, so the
// mapping from a bucket to an ink is this context's, like every other decision
// on the board.
const INK = "#1a1a1a"
const BRICK = "#b3372f"
const GREEN = "#2f7d44"
const BLUE = "#2a5aa8"

// A canvas holds at most 256 elements and refuses rather than truncates, and one
// PR costs up to four. The fleet is whatever GitHub returns, so the bound is
// held here — and what falls outside it is drawn out loud, because a board that
// quietly showed the first four dozen would read as the whole fleet.
const MAXIMUM_DRAWN_ROWS = 48

const BOARD_WIDTH = 800
const MARGIN = 24
const ROWS_TOP = 56
const ROW_HEIGHT = 64
const BOX_HEIGHT = 48
const MEDIC_COLUMN_X = 560
const TRAILER_HEIGHT = 26

// The hand-back rail's fixed identity. A context board is not a session
// artifact, so no marks come back through it today; the board still wears it
// because a single-canvas board is the same shape wherever it is mounted.
const CANVAS_HAND_BACK_ACTION_ID = "canvas.hand-back"

// The grammar refuses control characters and text past 300 characters, and a
// refused board is no board at all — a PR title is whatever somebody typed.
const drawable = (line: string, limit: number): string => {
  const flattened = line.replace(/[\u0000-\u001f\u007f]/g, " ").trim()
  return flattened.length <= limit ? flattened : `${flattened.slice(0, limit - 1)}…`
}

const handwritten = (
  x: number,
  y: number,
  line: string,
  size: number,
  color: string,
): DrawnElement => ({
  kind: "text",
  x,
  y,
  text: drawable(line, 120),
  size,
  color,
  author: "agent",
})

// The machine's voice: a check name is a receipt, so it prints. `mono` is an
// attribute like colour — the two voices survive the vocabulary they outlived.
const printed = (
  x: number,
  y: number,
  line: string,
  size: number,
  color: string,
): DrawnElement => ({ ...handwritten(x, y, line, size, color), mono: true })

const box = (y: number, color: string): DrawnElement => ({
  kind: "rect",
  x: MARGIN,
  y,
  w: BOARD_WIDTH - 2 * MARGIN,
  h: BOX_HEIGHT,
  color,
  author: "agent",
})

const headline = (entries: readonly FleetBoardEntry[]): string => {
  if (entries.length === 0) return "nothing open — the fleet is quiet"
  const count = (bucket: PrBucket): number =>
    entries.filter((entry) => entry.pullRequest.bucket === bucket).length
  return `${entries.length} open · ${count("needs-fix")} need a fix · ${count("merge-ready")} look mergeable`
}

const why = (pullRequest: ClassifiedPullRequest): string =>
  pullRequest.failingChecks.length > 0
    ? `${pullRequest.bucket} — ci failing`
    : `${pullRequest.bucket} — ci ${pullRequest.verdict}`

// Red is something to fix, green is ready to go, plain ink is deliberately left
// alone, and blue is somebody else's turn.
const inkFor = (bucket: PrBucket): string => {
  switch (bucket) {
    case "needs-fix":
      return BRICK
    case "merge-ready":
      return GREEN
    case "stacked-draft":
      return INK
    default:
      return BLUE
  }
}

/** One PR's row: a labelled box in its status ink, plus who is on it. */
const drawRow = (
  entry: FleetBoardEntry,
  top: number,
): readonly DrawnElement[] => {
  const { pullRequest } = entry
  const ink = inkFor(pullRequest.bucket)
  const row: DrawnElement[] = [
    box(top, ink),
    handwritten(
      MARGIN + 12,
      top + 20,
      `#${pullRequest.number} ${drawable(pullRequest.title, 56)}`,
      16,
      ink,
    ),
    pullRequest.failingChecks.length > 0
      ? printed(
          MARGIN + 12,
          top + 38,
          pullRequest.failingChecks.join(", "),
          12,
          BRICK,
        )
      : handwritten(MARGIN + 12, top + 38, why(pullRequest), 12, ink),
  ]
  if (entry.medicSessionId !== undefined) {
    row.push(
      printed(MEDIC_COLUMN_X, top + 20, `medic ${entry.medicSessionId}`, 12, INK),
    )
  }
  return row
}

/**
 * The fleet board, drawn: a handwritten headline, one boxed row per PR in the
 * ink its state earns — medics first, because a reader checks on those — with
 * failing check names printed as a receipt and the medic's session id in the
 * right-hand column. The invitation to send a medic is drawn as a question,
 * since the affordance that answers it is the presentation strip's button on the
 * same context action. Pure and deterministic, so the drawing is unit-tested
 * against the compiler that validates it.
 */
export const buildFleetBoard = (
  entries: readonly FleetBoardEntry[],
  canDispatch = false,
): BoardComponents => {
  const attended = entries.filter((entry) => entry.medicSessionId !== undefined)
  const unattended = entries.filter(
    (entry) => entry.medicSessionId === undefined,
  )
  const ordered = [...attended, ...unattended]
  const drawn = ordered.slice(0, MAXIMUM_DRAWN_ROWS)

  const elements: DrawnElement[] = [
    handwritten(MARGIN, 34, headline(entries), 20, INK),
    ...drawn.flatMap((entry, index) =>
      drawRow(entry, ROWS_TOP + index * ROW_HEIGHT),
    ),
  ]

  let trailer = ROWS_TOP + drawn.length * ROW_HEIGHT
  const say = (line: string, color: string): void => {
    elements.push(handwritten(MARGIN, trailer + 20, line, 14, color))
    trailer += TRAILER_HEIGHT
  }
  if (ordered.length > drawn.length) {
    say(`…and ${ordered.length - drawn.length} more open, not drawn`, INK)
  }
  if (attended.length === 0 && entries.length > 0) {
    say("no medic is out right now", INK)
  }
  const worst = unattended.find(
    (entry) => entry.pullRequest.bucket === "needs-fix",
  )
  if (canDispatch && worst !== undefined) {
    say(
      `#${worst.pullRequest.number} needs a fix and no medic is on it — send one?`,
      BRICK,
    )
  }

  return [
    {
      type: "canvas",
      properties: {
        elements,
        actionId: CANVAS_HAND_BACK_ACTION_ID,
        label: "the fleet",
        width: BOARD_WIDTH,
        height: Math.min(4_000, Math.max(200, trailer + MARGIN)),
      },
    },
  ]
}

// ── Command runner ─────────────────────────────────────────────────────────────

export interface PrMedicsCommandRequest {
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd?: string
}

export interface PrMedicsCommandResult {
  readonly exitCode: number
  readonly stdout: string
}

export interface PrMedicsCommand {
  readonly run: (
    request: PrMedicsCommandRequest,
  ) => Effect.Effect<PrMedicsCommandResult, unknown>
}

const defaultCommand: PrMedicsCommand = {
  run: ({ executable, args, cwd }) =>
    Effect.async<PrMedicsCommandResult, unknown>((resume) => {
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

interface MedicsState {
  readonly debounce: DebounceState
  readonly medicSessions: Readonly<Record<string, string>>
  readonly triageSessionId: string | null
}

const EMPTY_MEDICS_STATE: MedicsState = {
  debounce: EMPTY_DEBOUNCE_STATE,
  medicSessions: {},
  triageSessionId: null,
}

const readMedicsState = async (statePath: string): Promise<MedicsState> => {
  try {
    const value: unknown = JSON.parse(await readFile(statePath, "utf8"))
    if (
      typeof value !== "object" ||
      value === null ||
      !("version" in value) ||
      value.version !== 1 ||
      !("debounce" in value) ||
      !("medicSessions" in value)
    ) {
      return EMPTY_MEDICS_STATE
    }
    return {
      debounce: value.debounce as DebounceState,
      medicSessions: value.medicSessions as Readonly<Record<string, string>>,
      triageSessionId:
        "triageSessionId" in value && typeof value.triageSessionId === "string"
          ? value.triageSessionId
          : null,
    }
  } catch {
    return EMPTY_MEDICS_STATE
  }
}

const writeMedicsState = async (
  statePath: string,
  state: MedicsState,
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

export interface CreatePrMedicsContextDefinitionOptions {
  readonly repository: string
  readonly author?: string
  /** Reviewers eligible for review requests. Requests never go elsewhere. */
  readonly reviewerPool: readonly string[]
  /**
   * GitHub mutations master switch. While "disabled" (the default) every
   * mutation command refuses and logs; the watcher and the default medic
   * program are read-only regardless.
   */
  readonly githubMutations?: "disabled" | "enabled"
  /** Most medic sessions allowed to run at once. */
  readonly maxMedics?: number
  /** Absolute path of the bash executable that runs the medic program. */
  readonly bashExecutable?: string
  /**
   * Builds the launch for a medic session. Defaults to the read-only diagnosis
   * program, which handwrites its status through the session's own agent
   * capability; override to run a full agent harness instead.
   */
  readonly medicLaunch?: (pullRequest: ClassifiedPullRequest) => SessionLaunch
  /**
   * Builds the launch for the triage (reasoning) session the wake path
   * dispatches after repeated snapshot failures. Defaults to `pi` with a
   * short brief.
   */
  readonly triageLaunch?: (brief: string) => SessionLaunch
  readonly wakeThreshold?: number
  readonly command?: PrMedicsCommand
  readonly pollInterval?: Duration.DurationInput
  /**
   * Where this context keeps its dispatch ledger, audit log, and installed
   * medic programs. Required: the entry file passes
   * `tend.stateDirectory("pr-medics")`, so the same source runs wherever the
   * daemon's state root happens to live.
   */
  readonly stateDirectory: string
}

const triageBrief = (repository: string, failures: number): string =>
  [
    `The Tend pr-medics watcher for ${repository} failed ${failures} consecutive fleet snapshots and cannot classify the fleet.`,
    "Diagnose why (gh auth, GitHub outage, API shape change), fix what a session can fix, and if the watcher's own code needs a patch, edit the pr-medics context — the daemon validates and hot-swaps it.",
  ].join(" ")

export const createPrMedicsContextDefinition = ({
  repository,
  author = "@me",
  reviewerPool,
  githubMutations = "disabled",
  maxMedics = 2,
  bashExecutable = "bash",
  medicLaunch,
  triageLaunch,
  wakeThreshold = DEFAULT_WAKE_THRESHOLD,
  command = defaultCommand,
  pollInterval = "150 seconds",
  stateDirectory,
}: CreatePrMedicsContextDefinitionOptions): ContextDefinition => {
  const statePath = join(stateDirectory, "medics.json")
  const auditPath = join(stateDirectory, "audit.jsonl")
  const programsDirectory = join(stateDirectory, "programs")
  const medicProgramPath = join(programsDirectory, "medic.sh")

  const installPrograms = async (): Promise<void> => {
    await mkdir(programsDirectory, { recursive: true })
    await writeFile(medicProgramPath, MEDIC_PROGRAM_SOURCE, "utf8")
  }

  const resolveMedicLaunch =
    medicLaunch ??
    ((pullRequest: ClassifiedPullRequest): SessionLaunch => ({
      executable: bashExecutable,
      args: [medicProgramPath, repository, String(pullRequest.number)],
    }))

  const resolveTriageLaunch =
    triageLaunch ??
    ((brief: string): SessionLaunch => ({
      executable: "pi",
      args: [brief],
    }))

  const runGh = (
    args: readonly string[],
  ): Effect.Effect<PrMedicsCommandResult, unknown> =>
    command
      .run({ executable: "gh", args })
      .pipe(
        Effect.timeoutFail({
          duration: "30 seconds",
          onTimeout: () => new Error("The gh command timed out."),
        }),
      )

  const disabledMessage = `GitHub mutations are disabled for the ${PR_MEDICS_CONTEXT_ID} context. Set githubMutations to "enabled" in tend.context.ts to allow this command.`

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

  const liveSessionIds = (
    sessions: SessionApi,
  ): Effect.Effect<ReadonlySet<string>, unknown> =>
    sessions
      .inspect()
      .pipe(
        Effect.map(
          (inventory) =>
            new Set(
              inventory.sessions
                .filter((session) => !session.archived)
                .map((session) => session.id),
            ),
        ),
      )

  const dispatchMedic = (
    sessions: SessionApi,
    state: MedicsState,
    classified: ClassifiedPullRequest,
    live: ReadonlySet<string>,
  ): Effect.Effect<MedicsState, unknown> =>
    Effect.gen(function* () {
      const key = String(classified.number)
      const existing = state.medicSessions[key]
      if (existing !== undefined && live.has(existing)) return state
      const created = yield* sessions.create({
        contextId: PR_MEDICS_CONTEXT_ID,
        launch: resolveMedicLaunch(classified),
      })
      yield* sessions.setDisplayName({
        sessionId: created.id,
        displayName: `medic #${classified.number}`,
      })
      yield* Effect.tryPromise(() =>
        appendAuditRecord(auditPath, {
          commandId: "dispatch-medic",
          input: { pullRequest: classified.number, bucket: classified.bucket },
          outcome: "dispatched",
          sessionId: created.id,
        }),
      )
      return {
        ...state,
        medicSessions: { ...state.medicSessions, [key]: created.id },
      }
    })

  const dispatchTriage = (
    sessions: SessionApi,
    failures: number,
  ): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const state = yield* Effect.tryPromise(() => readMedicsState(statePath))
      const live = yield* liveSessionIds(sessions)
      if (state.triageSessionId !== null && live.has(state.triageSessionId)) {
        return
      }
      const created = yield* sessions.create({
        contextId: PR_MEDICS_CONTEXT_ID,
        launch: resolveTriageLaunch(triageBrief(repository, failures)),
      })
      yield* sessions.setDisplayName({
        sessionId: created.id,
        displayName: "triage: fleet watcher",
      })
      yield* Effect.tryPromise(() =>
        appendAuditRecord(auditPath, {
          commandId: "wake-triage",
          input: { consecutiveFailures: failures },
          outcome: "dispatched",
          sessionId: created.id,
        }),
      )
      yield* Effect.tryPromise(() =>
        writeMedicsState(statePath, { ...state, triageSessionId: created.id }),
      )
    })

  type SetPresentation = (presentation: {
    status?: { text: string; tone: "neutral" | "positive" | "warning" | "critical" }
    text?: readonly string[]
    actions?: readonly {
      id: string
      label: string
      run: () => Effect.Effect<void, unknown>
    }[]
  }) => Effect.Effect<void, unknown>

  type SetBoard = ContextToolkit["setBoard"]

  const medicCapacity = (
    state: MedicsState,
    live: ReadonlySet<string>,
  ): number =>
    maxMedics -
    Object.values(state.medicSessions).filter((sessionId) => live.has(sessionId))
      .length

  /** Which live medic, if any, is on each PR — the board's whole input. */
  const fleetBoardEntries = (
    classified: readonly ClassifiedPullRequest[],
    state: MedicsState,
    onIt: ReadonlySet<string>,
  ): readonly FleetBoardEntry[] =>
    classified.map((pullRequest) => {
      const sessionId = state.medicSessions[String(pullRequest.number)]
      return sessionId !== undefined && onIt.has(sessionId)
        ? { pullRequest, medicSessionId: sessionId }
        : { pullRequest }
    })

  const pollOnce = (
    sessions: SessionApi,
    setPresentation: SetPresentation,
    presentationActions: readonly {
      id: string
      label: string
      run: () => Effect.Effect<void, unknown>
    }[],
    setBoard: SetBoard,
  ): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const fleet = yield* snapshotFleet()
      const classified = fleet.map((pullRequest) =>
        classifyPullRequest(pullRequest),
      )
      let state = yield* Effect.tryPromise(() => readMedicsState(statePath))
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
      const live = yield* liveSessionIds(sessions)
      // The medics on the fleet right now: those already alive, plus any this
      // poll just dispatched — the inventory was read before them.
      const onIt = new Set(live)
      let capacity = medicCapacity(state, live)
      for (const entry of classified) {
        if (capacity <= 0) break
        const neverDispatched =
          state.medicSessions[String(entry.number)] === undefined
        const actionable =
          entry.bucket === "needs-fix" &&
          (changedNumbers.includes(entry.number) || neverDispatched)
        if (actionable) {
          const next = yield* dispatchMedic(sessions, state, entry, live)
          if (next !== state) {
            capacity -= 1
            onIt.add(next.medicSessions[String(entry.number)]!)
          }
          state = next
        }
      }
      yield* Effect.tryPromise(() => writeMedicsState(statePath, state))
      yield* setBoard(
        buildFleetBoard(
          fleetBoardEntries(classified, state, onIt),
          capacity > 0,
        ),
      )
      const counts = new Map<PrBucket, number>()
      for (const entry of classified) {
        counts.set(entry.bucket, (counts.get(entry.bucket) ?? 0) + 1)
      }
      const attention = classified.filter(
        (entry) => entry.bucket === "needs-fix" || entry.bucket === "merge-ready",
      )
      const tone =
        (counts.get("needs-fix") ?? 0) > 0
          ? "warning"
          : (counts.get("merge-ready") ?? 0) > 0
            ? "positive"
            : "neutral"
      yield* setPresentation({
        status: {
          text: `${classified.length} open · ${counts.get("needs-fix") ?? 0} need fixes · ${counts.get("merge-ready") ?? 0} merge-ready`,
          tone,
        },
        text: attention
          .slice(0, 8)
          .map(
            (entry) =>
              `#${entry.number} ${entry.bucket} (${entry.verdict}${entry.failingChecks.length > 0 ? `: ${entry.failingChecks.slice(0, 3).join(", ")}` : ""})`,
          ),
        actions: presentationActions,
      })
    })

  const reviewerSchema = Schema.String.pipe(
    Schema.filter((value) => reviewerPool.includes(value), {
      message: () =>
        `must be one of the configured reviewers: ${reviewerPool.join(", ")}`,
    }),
  )

  return {
    id: PR_MEDICS_CONTEXT_ID,
    title: "PR Medics",
    commands: [
      {
        id: "dispatch-medic",
        description:
          "Dispatch a medic session for one PR immediately, bypassing the debounce (never bypasses the medic cap). Session creation only; no GitHub mutation.",
        input: Schema.Struct({ pullRequest: Schema.Number }),
        output: Schema.Struct({ dispatched: Schema.Boolean }),
        run: ({ input, toolkit }) =>
          Effect.gen(function* () {
            const fleet = yield* snapshotFleet()
            const target = fleet.find(
              (pullRequest) => pullRequest.number === input.pullRequest,
            )
            if (target === undefined) {
              return yield* Effect.fail(
                new Error(`PR #${input.pullRequest} is not in the open fleet.`),
              )
            }
            const state = yield* Effect.tryPromise(() =>
              readMedicsState(statePath),
            )
            const live = yield* liveSessionIds(toolkit.sessions)
            if (medicCapacity(state, live) <= 0) {
              return yield* Effect.fail(
                new Error(`All ${maxMedics} medic slots are busy.`),
              )
            }
            const next = yield* dispatchMedic(
              toolkit.sessions,
              state,
              classifyPullRequest(target),
              live,
            )
            yield* Effect.tryPromise(() => writeMedicsState(statePath, next))
            return { dispatched: next !== state }
          }),
      },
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
        id: "merge",
        description:
          "Merge a merge-ready PR (squash). Policy-gated by githubMutations; refuses unless a fresh snapshot classifies it merge-ready.",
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
    setup: ({ run, sessions, setBoard, setPresentation }) =>
      Effect.gen(function* () {
        yield* Effect.tryPromise(installPrograms)
        const dispatchWorst = (): Effect.Effect<void, unknown> =>
          Effect.gen(function* () {
            const fleet = yield* snapshotFleet()
            const classified = fleet.map((pullRequest) =>
              classifyPullRequest(pullRequest),
            )
            const target =
              classified.find((entry) => entry.bucket === "needs-fix") ??
              classified.find((entry) => entry.bucket !== "stacked-draft")
            if (target === undefined) return
            const state = yield* Effect.tryPromise(() =>
              readMedicsState(statePath),
            )
            const live = yield* liveSessionIds(sessions)
            if (medicCapacity(state, live) <= 0) return
            const next = yield* dispatchMedic(sessions, state, target, live)
            yield* Effect.tryPromise(() => writeMedicsState(statePath, next))
            // The board drew the question this answers, so it redraws now rather
            // than at the next poll two minutes away.
            const onIt = new Set(live)
            const dispatched = next.medicSessions[String(target.number)]
            if (dispatched !== undefined) onIt.add(dispatched)
            yield* setBoard(
              buildFleetBoard(
                fleetBoardEntries(classified, next, onIt),
                medicCapacity(next, onIt) > 0,
              ),
            )
          })
        const presentationActions = [
          {
            id: DISPATCH_WORST_ACTION_ID,
            label: "dispatch medic: worst PR",
            run: dispatchWorst,
          },
        ]
        yield* setPresentation({
          status: { text: "watching fleet", tone: "neutral" },
          actions: presentationActions,
        })
        // The counting used to live here, beside a `catchAll` that ate the
        // error it was counting. It is the loop's now, and what is left is
        // this context's own reading of the count: what the chip says, and
        // the one moment it is worth waking a reasoning session over.
        yield* run(
          supervisedLoop(
            pollOnce(sessions, setPresentation, presentationActions, setBoard),
            {
              interval: pollInterval,
              report: ({ consecutiveFailures }) =>
                consecutiveFailures === 0
                  ? Effect.void
                  : setPresentation({
                      status: snapshotFailureStatus(
                        consecutiveFailures,
                        shouldWakeTriage(consecutiveFailures, wakeThreshold),
                      ),
                      actions: presentationActions,
                    }).pipe(
                      Effect.zipRight(
                        shouldWakeTriage(consecutiveFailures, wakeThreshold)
                          ? dispatchTriage(sessions, consecutiveFailures)
                          : Effect.void,
                      ),
                    ),
            },
          ),
          { label: "snapshot the fleet" },
        )
      }),
  }
}
