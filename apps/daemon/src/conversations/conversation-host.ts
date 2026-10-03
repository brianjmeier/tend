/**
 * The conversation host: agent programs held as direct daemon children,
 * beside the terminal registry — same document, same writer, different
 * custody — and spoken to in Tend's own verbs through each program's
 * transport (SDK-03). The host knows no program's vocabulary: it folds
 * `ConversationEvent`, encodes `ConversationRequest`, and reads a resting
 * transcript through the transport's own `transcript`.
 *
 * Custody rules (ruling 3 of the chat-surface plan):
 *   - The program is a child of the owning daemon. The owning daemon
 *     stopping stops its conversations; the state directory is the durable
 *     home, so a revive resumes the conversation whole. Only an in-flight
 *     turn is lost.
 *   - Daemon restart marks conversation records resting (`bootReconcile`)
 *     and stamps them `restedByDaemon`; the sidecar's boot sweep
 *     (`boot-revive.ts`) revives exactly those, in the background:
 *     alive false, status exited, pending asks dropped — the asker died
 *     with the child, and an ask nobody is waiting on is not pending.
 *   - Revive re-mints the credential token and bumps the epoch — the child
 *     incarnation counter every stream consumer keys its cache on.
 *
 * Ordering law: **the record commits before the child stands.** pi's
 * extension resolves its credential against the durable document at boot,
 * so a child spawned before its token is published would discover no Tend
 * tools — the credential-publication race, closed here by construction. A
 * child that then fails to stand takes its record back (spawn) or rests it
 * (revive).
 *
 * Verbs on one session are serialized through a per-id gate: a rest cannot
 * interleave a revive's publish-then-adopt, and stop() drains every gate
 * before it takes the children.
 *
 * Summary writes are COARSE-TRANSITION-ONLY: the run pill moving, an ask
 * raised or answered, exit, revive. Never per delta — the board snapshot is
 * a glance, not a feed. Transcript bodies live here in memory and in the
 * program's own files under the state directory; the state document never
 * carries them.
 *
 * Time is injected (`timers`, `now`): the summary heartbeat, the diagnostic
 * throttle, the record's clocks and every deadline beneath run on it.
 */

import { findLive, linkShapeInDocument, unlinkSessionInDocument } from "../sessions/session-boards"
import { requireExpectedRevision } from "../sessions/input-revision"
import {
  compactOnTarget,
  modelOfValue,
  modelValueOf,
  expectConversationTransport,
  type AgentChoice,
  type AgentModel,
  type AgentProgram,
  type AgentWear,
  type AgentFallback,
  type FallbackRules,
  type ConversationAnswer,
  type ConversationAskRequest,
  type ConversationEvent,
  type ConversationForkAnswer,
  type ConversationProgramsAnswer,
  type ConversationPart,
  type ConversationQuestionAnswer,
  type ConversationRequest,
  type ConversationSettingChange,
  type ConversationTransport,
  type PreparedAttachment,
  type ProgramDescription,
  type ProgramFace,
  type SessionRef,
  type SessionReviveOptions,
  type SpawnLink,
  type HandoffOperations,
  type HandoffPrompt,
  type HandoffStrategy,
  type UploadedFile,
  type UsageLimit,
} from "../../../../packages/tend/src/index"
import { CONVERSATION_DRAFT_MAX_BYTES, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink } from "node:fs/promises"
import { ConversationReadFailure, type ConversationReadFailureCode } from "../../../../packages/protocol/src/conversation-pages"
import { constants } from "node:fs"
import { createInterface } from "node:readline"
import { Transform, type Readable } from "node:stream"
import { dirname, join, resolve, sep } from "node:path"
import type { MachineFileStore } from "../machines/machine-files"

import { createProgramAdapterPathPolicy } from "../agents/source"
import { launchFileManifest, launchFilePaths, prepareLaunchFiles, verifyLaunchFiles, removeLaunchFiles, reconcileLaunchFiles } from "./launch-files"
import { processGroupLedger, reapProcessGroups } from "./process-groups"
import { conversationSkillsOf, launchSkillsOf, prepareReviveSkills, readPinnedSkills, writeSkills } from "./conversation-skills"
import {
  CONVERSATION_RESUME_MAX_BYTES,
  isConfiguredAgentLaunch,
  isConfiguredAgentSession,
  mapConversationRun,
  type ConfiguredAgentLaunchRecord,
  type ConversationConfigured,
  type ConversationFallbackFrom,
  type ConversationHandoffRecord,
  type ConversationPrefixRow,
  type ConversationRunRecord,
  CONVERSATION_RETIRED_MAX,
  programFaceOf,
  programLabelOf,
  TRANSCRIPT_MAX_BYTES,
  TRANSCRIPT_MAX_ROWS,
  type ConversationSummary,
  type LaunchRecord,
  type SessionLifecycleOwner,
  type SessionRecord,
  type StateDocument,
  type TranscriptAccessRecord,
} from "../state/state-document"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { Effect } from "effect"
import type { StateWriter } from "../state/state-writer"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { createHash } from "node:crypto"
import {
  EMPTY_PROGRAM_DESCRIPTION,
  RESERVED_SETTINGS,
  settingOf,
  initialConversationState,
  sentAfter,
  reduceConversationEvent,
  contextPercentOf,
  summarizeConversation,
  withExit,
  withItems,
  withRequestAnswered,
  withStop,
  type ConversationKeptFacts,
  type ConversationStop,
  type ConversationRow,
  type ConversationState,
} from "./conversation-state"
import { agentInfoOf } from "./program-palette"
import { activityStampAfter } from "./activity-stamp"
import { createProgramStatusReader, missingProgramSentence, programAvailability, resolveExecutable, type ProgramStatusRun } from "./program-availability"
import { createVersionProbeRunner } from "../stations/program-preflight-runner"
import { textOfItem } from "./conversation-state"
import {
  HANDOFF_HISTORY_FILE,
  canonicalRows,
  carriedRowsOf,
  handoffHistoryText,
  handoffMessageOf,
  handoffNonce,
  limitReasonOf,
  noFallbackNoteOf,
  resetReasonOf,
  prefixRowsOf,
  stripHandoffEnvelope,
  type CarriedHistory,
  type HandoffEnvelope,
  type HandoffImages,
  type HandoffNoteFacts,
  type HeldImage,
  type HandoffUnread,
  type UnreadHistory,
} from "./conversation-handoff"
import { readHandoffRows, readStrategyFile, writeHandoffFiles, writeStrategyFile } from "./handoff-file"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import { exhaustedUntilOf, fallbackLadderOf, isSameAccount, nextFallback, returnDueAt, type ExhaustionLedger } from "./agent-policy"
import { handoffStrategyOf } from "./handoff-strategies"
import type { ConversationProgressEvent } from "../../../../packages/protocol/src/conversation-wire"
import { DEFAULT_REQUEST_TIMEOUT_MS, ProgramRefusal, spawnTransport, type CommandOutcome, type DecodedFrame, type TransportClient, type TransportClientOptions } from "./transport-client"
import { CONVERSATION_COMPACTION_TIMEOUT_MS } from "./timeouts"
import {
  captureTranscriptAccess,
  carriesLexicalDotSegment,
  expectTranscriptRootPaths,
  grantedExternalRootOf,
  intendedTranscriptRoots,
  verifyGrantedAnchor,
  verifyGrantedFile,
  type GrantedExternalRoot,
} from "./transcript-access"
import { report as defaultReport, type Report } from "../runtime/report"
import { foreignCallback } from "../runtime/foreign-work"
import type { Clock, Timers } from "../runtime/timers"
import { speakably, messageOf } from "../../../../packages/protocol/src/errors"
import type { ConversationAgentInfoAnswer, LaunchSkills, MessageDelivery, Skills, StoredSkills } from "../../../../packages/tend/src/index"

const LOCAL_MACHINE_ID = "local"
const MAX_ATTACHMENTS_PER_PROMPT = 8
/** How many image bytes a prompt inlines for a transport that takes
 *  images inline — the same 4 × 8 MiB the first program allowed; past it
 *  an image rides by path alone, and the transport says what it does with
 *  that. */
const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_INLINE_IMAGES_BYTES = 4 * MAX_INLINE_IMAGE_BYTES
/** How many inline images one prompt carries: the fewest any shipped
 *  encoder takes, so a handoff that re-attaches earlier images never makes
 *  a message the program refuses. */
const MAX_INLINE_IMAGES_PER_PROMPT = 4
export const RESTING_TRANSCRIPT_MAX_BYTES = TRANSCRIPT_MAX_BYTES
/** A resting read pages through the transport's `select` this many rows
 *  at a time; a live reconcile pages through `history` until the program
 *  says there is no more — and no further than this many rows either way. */
const TRANSCRIPT_PAGE_ROWS = 1_000
export { TRANSCRIPT_MAX_ROWS }
/** The file every program keeps its transcript in when its transport does
 *  not say otherwise — where an older record's file is moved to. */
const DEFAULT_TRANSCRIPT_FILE = "session.jsonl"
/** The filename shape `launch-files.ts` accepts for a program's prepared
 *  sources, copied here verbatim: a program switch writes the target's
 *  sources into the source's own launch-file directory, so it must apply
 *  the same rule before any directory or file is written. */
const SWITCH_LAUNCH_FILENAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/
const switchLaunchFilesRefusal = () =>
  new Error("Program files need simple filenames and UTF-8 source strings (at most 16 files and 256 KiB total).")

export { CONVERSATION_COMPACTION_TIMEOUT_MS } from "./timeouts"

/** Whether `path` names an entry directly inside `directory` — by name,
 *  before any stat: the guard a program-named transcript passes before the
 *  daemon reads it, and a forked file before pi is told to open it. */
const isDirectlyInside = (path: string, directory: string): boolean =>
  path !== "" && resolve(dirname(path)) === resolve(directory) && resolve(path) !== resolve(directory)

/** A switch target's directory: the session's id and twelve hex digits of
 *  its nonce, minted only from daemon-owned values. */
const SWITCH_TARGET_DIRECTORY = /^(sess-[A-Za-z0-9-]+)-[0-9a-f]{12}$/

/** Remove one place a switch retired, only inside Tend's own store: a
 *  directory standing on a real directory, or an older record's session
 *  file — never a link, never anything outside the store. Gone already is
 *  done. */
const removeRetired = async (path: string, store: string): Promise<void> => {
  if (!isDirectlyInside(path, store)) throw new Error(`A retired conversation source "${path}" is outside Tend's conversation store.`)
  const standing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  if (standing === undefined) return
  if (standing.isDirectory()) { await rm(path, { recursive: true, force: true }); return }
  if (standing.isFile()) { await unlink(path); return }
  throw new Error(`A retired conversation source "${path}" is not a directory or a file of Tend's conversation store.`)
}

/** Every retired place removed, each attempted even when one fails; the
 *  failures, for the caller to report or throw. */
const removeRetiredAll = async (paths: readonly string[] | undefined, store: string): Promise<unknown[]> => {
  const settled = await Promise.allSettled((paths ?? []).map(path => removeRetired(path, store)))
  return settled.flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : [])
}

/** A record's program as a switch note names it: catalog id, name, mark. */
const faceOfRun = (run: Pick<ConversationRunRecord, "program" | "programLabel" | "programIcon">): ProgramFace => ({
  program: run.program,
  label: programLabelOf(run),
  ...(run.programIcon === undefined ? {} : { icon: run.programIcon }),
})

/** Both sides of a switch as its note names them: the program the record
 *  runs, wearing the model and effort its glance last kept, and the program
 *  taking it — named with the model and effort the switch dresses it in,
 *  and the program alone when it names none, since what it wears is not
 *  known until it describes itself. */
const switchFacesOf = (
  run: Pick<ConversationRunRecord, "program" | "programLabel" | "programIcon" | "summary">,
  target: AgentProgram,
  wear: AgentWear,
): { from: ProgramFace; to: ProgramFace } => ({
  from: {
    ...faceOfRun(run),
    ...(run.summary.model === undefined ? {} : { model: run.summary.model }),
    ...(run.summary.thinkingLevel === undefined ? {} : { effort: run.summary.thinkingLevel }),
  },
  to: { ...faceOfRun({ program: target.id, ...programFaceOf(target) }), ...wear },
})

/** The model and effort a summary kept, for the next incarnation's glance
 *  to stand on until its program names its own. */
const keptFactsOf = (summary: ConversationSummary): ConversationKeptFacts => ({
  ...(summary.model === undefined ? {} : { model: summary.model }),
  ...(summary.thinkingLevel === undefined ? {} : { thinkingLevel: summary.thinkingLevel }),
})

/** An account by the name a record keeps: the program's own sign-in is
 *  no name at all. */
const accountNamed = (account: string | undefined): string | undefined =>
  account === undefined || account === OWN_ACCOUNT ? undefined : account

/** The file a handoff strategy is handed the carried conversation in. */
const CARRIED_FILE = "tend-carried.md"

const HANDOFF_UNCONFIRMED = "The conversation's retained history was handed to its program but the handoff was not confirmed; switch the program again before sending another message."
const HANDOFF_UNDER_WAY = "The conversation is moving to another agent after a usage limit; wait for the move to finish."

/** Of two limits heard in one turn, the one the policy acts on: a spent
 *  limit outranks a warning heard after it; otherwise the latest stands. */
const graverLimit = (held: UsageLimit | undefined, heard: UsageLimit): UsageLimit =>
  held?.exhausted === true && !heard.exhausted ? held : heard

/** The last words the agent said, as text: what a handoff prompt answers. */
const lastReplyOf = (rows: readonly ConversationRow[]): string => {
  const reply = rows.filter(row => row.item.role === "agent").at(-1)
  return reply === undefined ? "" : textOfItem(reply.item)
}

/** The words of the last message the person sent, when the host did not
 *  see them go (a spawn's first prompt). */
const lastUserPromptOf = (rows: readonly ConversationRow[]): HandoffPrompt | undefined => {
  const sent = rows.filter(row => row.item.role === "user").at(-1)
  return sent === undefined ? undefined : { message: textOfItem(sent.item) }
}

/** A summary at rest: the child is gone, and so is anything waiting on
 *  it — including the hand-line and the question it was asking; a dead
 *  agent narrates nothing and asks nothing. */
const restingSummary = (summary: ConversationSummary): ConversationSummary => {
  const { statusLine: _statusLine, question: _question, ask: _ask, ...rest } = summary
  return { ...rest, status: "exited", pendingRequests: 0 }
}

/** Move exactly one stored path the daemon itself relocated — the legacy
 *  session file that became a state directory's transcript — inside a raw
 *  recorded launch. Only a value equal to the old path is rewritten; no
 *  derived argv or environment is added. */
const rebaseLaunchPath = (launch: LaunchRecord, from: string, to: string): LaunchRecord => ({
  ...launch,
  ...(launch.args === undefined
    ? {}
    : { args: launch.args.map((argument) => (argument === from ? to : argument)) }),
  ...(launch.env === undefined
    ? {}
    : {
        env: Object.fromEntries(
          Object.entries(launch.env).map(([name, value]) => [name, value === from ? to : value]),
        ),
      }),
})

// ---------------------------------------------------------------------------
// Resting history: the program's own transcript, read by the daemon and
// shaped by the transport (SDK-03 design §3)
// ---------------------------------------------------------------------------

/** Where a record's transcript lives: the transport's word for a record
 *  with a state directory, the recorded file for an older one. */
export type TranscriptSource = {
  readonly stateDir?: string
  readonly sessionFile?: string
  /** The Tend-owned places a switch retired, removed with the record. */
  readonly retired?: readonly string[]
  readonly resume?: unknown
  /** The program's id — the key a host without the program at hand
   *  answers a resting read from, through a transport it has seen. */
  readonly program?: string
  /** The captured read roots for this incarnation, when the record carries
   *  a grant. Absent means the state directory alone. */
  readonly transcriptAccess?: TranscriptAccessRecord
  /** The record's authoritative epoch, for the grant's own epoch check. */
  readonly summary?: { readonly epoch: number }
  readonly handoff?: ConversationHandoffRecord
}

type TranscriptFile =
  | { readonly kind: "absent" }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "file"; readonly path: string; readonly root?: string }
  | { readonly kind: "granted"; readonly path: string; readonly granted: GrantedExternalRoot }

const transcriptFileOf = (
  source: TranscriptSource,
  transport: ConversationTransport,
  intended: readonly string[] | undefined,
): TranscriptFile => {
  if (source.stateDir === undefined) {
    if (source.sessionFile === undefined) return { kind: "absent" }
    if (carriesLexicalDotSegment(source.sessionFile)) {
      return { kind: "refused", message: "Conversation history names a path with a . or .. segment" }
    }
    return { kind: "file", path: resolve(source.sessionFile) }
  }
  const file =
    intended === undefined
      ? transport.transcript?.file(source.stateDir, source.resume)
      : transport.transcript?.file(source.stateDir, source.resume, intended)
  if (file === undefined) return { kind: "absent" }
  /* A `.` or `..` segment is resolved by the kernel through any symbolic
     link before it, so the lexical check and the raw open would name
     different files. Refuse it before any filesystem call and use one
     canonical lexical path for the check, the lstat and the open. */
  if (carriesLexicalDotSegment(file)) {
    return { kind: "refused", message: "Conversation history names a path with a . or .. segment" }
  }
  const canonical = resolve(file)
  /* The cheap gate: a name that does not sit directly under the directory
     Tend owns is refused, never read. It is lexical — the canonical
     resolution in `readRestingTranscript` is what holds the read inside. */
  if (canonical.startsWith(`${resolve(source.stateDir)}${sep}`)) {
    return { kind: "file", path: canonical, root: source.stateDir }
  }
  if (intended !== undefined && source.transcriptAccess !== undefined) {
    const granted = grantedExternalRootOf(canonical, source.transcriptAccess, source.stateDir)
    if (granted !== undefined) return { kind: "granted", path: canonical, granted }
  }
  return { kind: "refused", message: "Conversation history names a file outside its permitted roots" }
}

/** A page from either transcript source: rows, and the cursor the program
 *  says to continue from when it says there is more. */
type TranscriptPage = {
  readonly items: readonly ConversationRow[]
  readonly next?: string
}

type PageDecision =
  | { readonly kind: "complete"; readonly rows: ConversationRow[]; readonly dropped?: number }
  | { readonly kind: "more"; readonly rows: ConversationRow[]; readonly cursor: string; readonly dropped?: number }
  | { readonly kind: "refused"; readonly code: ConversationReadFailureCode; readonly message: string }

/** The one rule both transcript reads share: a read ends only when the
 *  program itself says there is no more (`next` absent). A page that would
 *  carry the read past the row budget, a malformed page, a continuation
 *  that names the cursor it was given or one already travelled, and an
 *  empty page that still claims more all refuse whole — no prefix ever
 *  stands for a transcript that did not finish. */
const advancePages = (
  rows: readonly ConversationRow[],
  cursor: string | undefined,
  seen: ReadonlySet<string>,
  page: TranscriptPage | undefined,
  maxRows: number,
  tail = false,
): PageDecision => {
  if (!isRecord(page) || !Array.isArray(page.items) || (page.next !== undefined && typeof page.next !== "string")) {
    return { kind: "refused", code: "invalid-cursor", message: "Conversation history returned a malformed page" }
  }
  const combined = rows.length + page.items.length
  /* The budget is judged before the page is copied: a page that would land
     exactly on the cap is complete only when the program says it is done;
     one that claims more at the cap is already over it. A tail read — a
     carry that says what it could not read — keeps the most recent rows
     instead and counts the oldest it let go. */
  if (!tail && (combined > maxRows || (combined === maxRows && page.next !== undefined))) {
    return { kind: "refused", code: "resource-limit", message: `Conversation history exceeds the ${String(maxRows)}-row budget` }
  }
  const dropped = Math.max(0, combined - maxRows)
  const kept = dropped === 0 ? [...rows, ...page.items] : [...rows, ...page.items].slice(dropped)
  const counted = dropped === 0 ? {} : { dropped }
  if (page.next === undefined) return { kind: "complete", rows: kept, ...counted }
  if (page.items.length === 0 || page.next === cursor || seen.has(page.next)) {
    return { kind: "refused", code: "invalid-cursor", message: "Conversation history could not be paged to its end" }
  }
  return { kind: "more", rows: kept, cursor: page.next, ...counted }
}

const isAbsentSource = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === "ENOENT"

const refusedHistory = (message: string): ConversationReadFailure => new ConversationReadFailure("resource-limit", message)

/** A granted-root refusal spoken through the ordinary read failure, so a
 *  replaced anchor or a symlink escape reads as a refusal, never as empty. */
const refusedGranted = (error: unknown): never => {
  if (error instanceof ConversationReadFailure) throw error
  throw refusedHistory(messageOf(error))
}

/** The internal cancellation of an owned resting read: not a refusal the
 *  card speaks, and never a replacement of the last complete history. */
export class TranscriptReadCancelled extends Error {
  constructor() {
    super("Conversation history read was cancelled.")
    this.name = "TranscriptReadCancelled"
  }
}

export type TranscriptFileStat = {
  readonly dev: number
  readonly ino: number
  readonly size: number
  readonly isFile: boolean
}

export type TranscriptFileHandle = {
  stat(): Promise<TranscriptFileStat>
  stream(): Readable
  close(): Promise<void>
}

/** The narrow filesystem seam this read runs on. Production uses the real
 *  `node:fs`; a test injects ops to place a swap between the check and the
 *  open without touching a real path. */
export type TranscriptFileOps = {
  lstat(path: string): Promise<TranscriptFileStat>
  realpath(path: string): Promise<string>
  openNoFollow(path: string): Promise<TranscriptFileHandle>
}

const nodeTranscriptOps = (): TranscriptFileOps => ({
  lstat: async (path) => {
    const standing = await lstat(path)
    return { dev: standing.dev, ino: standing.ino, size: standing.size, isFile: standing.isFile() }
  },
  realpath: (path) => realpath(path),
  openNoFollow: async (path) => {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    return {
      stat: async () => {
        const opened = await handle.stat()
        return { dev: opened.dev, ino: opened.ino, size: opened.size, isFile: opened.isFile() }
      },
      stream: () => handle.createReadStream({ autoClose: false }),
      close: () => handle.close(),
    }
  },
})

const isInside = (path: string, root: string): boolean => path.startsWith(`${root}${sep}`)

const canonicalOf = async (ops: TranscriptFileOps, path: string, message: string): Promise<string> => {
  try {
    return await ops.realpath(path)
  } catch {
    throw refusedHistory(message)
  }
}

/** Open the named file read-only with the final component not followed,
 *  then prove the opened descriptor is the very file the check saw: a
 *  swapped symlink is ELOOP, a swapped regular file is a dev/ino
 *  mismatch, and a swapped ancestor fails canonical containment again
 *  after the open. The descriptor is closed on every failure. This is
 *  still a resolve-then-open, not an `openat` anchor: a same-user writer
 *  of this directory can race it. */
const openVerified = async (
  ops: TranscriptFileOps,
  file: string,
  root: string | undefined,
  standing: TranscriptFileStat,
): Promise<TranscriptFileHandle> => {
  let handle: TranscriptFileHandle | undefined
  try {
    let canonicalRoot: string | undefined
    if (root !== undefined) {
      canonicalRoot = await canonicalOf(ops, root, "Conversation history's state directory could not be resolved")
      const canonical = await canonicalOf(ops, file, "Conversation history could not be resolved")
      if (!isInside(canonical, canonicalRoot)) throw refusedHistory("Conversation history resolves outside its state directory")
    }
    handle = await ops.openNoFollow(file).catch(() => {
      throw refusedHistory("Conversation history could not be opened")
    })
    const opened = await handle.stat().catch(() => {
      throw refusedHistory("Conversation history could not be examined")
    })
    if (!opened.isFile || opened.dev !== standing.dev || opened.ino !== standing.ino) {
      throw refusedHistory("Conversation history changed while it was being opened")
    }
    if (canonicalRoot !== undefined) {
      const revalidated = await canonicalOf(ops, file, "Conversation history could not be resolved")
      if (!isInside(revalidated, canonicalRoot)) throw refusedHistory("Conversation history resolves outside its state directory")
    }
    return handle
  } catch (error) {
    if (handle === undefined) throw error
    /* The descriptor is closed exactly once; a close that fails is not
       swallowed beside the primary refusal. */
    try {
      await handle.close()
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Conversation history could not be opened and its descriptor did not close.")
    }
    throw error
  }
}

/** Observe one stream through its terminal close: `destroy()` only starts
 *  teardown, so `destroyed` is not `closed` and a `close` that lands after an
 *  asynchronous `_destroy` failure must still reach an observer. The listener
 *  is removed on that close, after the failure is handed on. Production reads
 *  and transforms emit `close`; the seam contract is that one event. */
const terminalClose = (stream: Readable | Transform, onFailure: (error: unknown) => void): Promise<void> =>
  new Promise((settle) => {
    let failure: unknown
    const onError = (error: unknown) => {
      failure = error
    }
    const onClose = () => {
      stream.removeListener("error", onError)
      stream.removeListener("close", onClose)
      if (failure !== undefined) onFailure(failure)
      settle()
    }
    stream.on("error", onError)
    stream.on("close", onClose)
  })

/** Read `source` as lines under a raw-byte budget. This function owns both
 *  streams through their terminal close: it keeps an error observer on each
 *  until destruction actually settles, then removes the listeners it
 *  installed. A byte-bound refusal or an I/O failure is the read's primary
 *  failure; a stream that fails to close — even on an otherwise finished
 *  read — is a teardown failure, and the two are reported together. A
 *  teardown observer that sees the very error the read already carries
 *  reports it once, not twice. */
const boundedLines = async (source: Readable, maxBytes: number, lines: unknown[], signal?: AbortSignal, tail = false): Promise<number> => {
  let consumed = 0
  /* A tail read keeps the most recent lines within the budget and counts
     the oldest it let go: its memory stays bounded by the same budget. */
  const sizes: number[] = []
  let windowBytes = 0
  let start = 0
  let dropped = 0
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      consumed += chunk.length
      if (!tail && consumed > maxBytes) {
        callback(refusedHistory(`Conversation history grew beyond its ${String(maxBytes)}-byte source-file budget`))
        return
      }
      callback(null, chunk)
    },
  })
  const failures: unknown[] = []
  const recordFailure = (error: unknown) => {
    if (error === undefined || failures.includes(error)) return
    failures.push(error)
  }
  /* The error the read itself turns into a refusal. Teardown observers that
     see this same error must not report it a second time. */
  let cause: unknown
  let cancellation: TranscriptReadCancelled | undefined
  const onAbort = () => {
    cancellation = new TranscriptReadCancelled()
    counted.destroy(cancellation)
  }
  const onSourceError = (error: unknown) => {
    counted.destroy(error instanceof Error ? error : refusedHistory("Conversation history could not be read"))
  }
  source.on("error", onSourceError)
  /* Attached before either destruction starts: a close during teardown is
     never missed, and an asynchronous `_destroy` failure still finds an
     observer. */
  const countedClosed = terminalClose(counted, recordFailure)
  const sourceClosed = terminalClose(source, recordFailure)
  let primary: unknown
  source.pipe(counted)
  const reader = createInterface({ input: counted, crlfDelay: Infinity })
  if (signal !== undefined) {
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) onAbort()
  }
  try {
    for await (const line of reader) {
      if (cancellation !== undefined || signal?.aborted === true) throw cancellation ?? new TranscriptReadCancelled()
      if (line.trim() === "") continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        /* the program's file, the program's business */
        continue
      }
      lines.push(parsed)
      if (!tail) continue
      const size = Buffer.byteLength(line) + 1
      sizes.push(size)
      windowBytes += size
      while (windowBytes > maxBytes && start < lines.length) {
        windowBytes -= sizes[start]!
        start += 1
        dropped += 1
      }
      if (start > 4_096 && start * 2 > lines.length) {
        lines.splice(0, start)
        sizes.splice(0, start)
        start = 0
      }
    }
  } catch (error) {
    cause = error
    if (error instanceof ConversationReadFailure) primary = error
    else if (error instanceof TranscriptReadCancelled) primary = error
    else primary = refusedHistory("Conversation history could not be read")
  } finally {
    /* Admission is over: stop the reader, unhook the pipe, then destroy
       both streams and join their terminal closes before returning. The
       explicit source listener lives until that join, so no late error
       lands on nobody. */
    if (signal !== undefined) signal.removeEventListener("abort", onAbort)
    reader.close()
    source.unpipe(counted)
    counted.destroy()
    source.destroy()
    await Promise.all([countedClosed, sourceClosed])
    source.removeListener("error", onSourceError)
  }
  const teardown = failures.filter((failure) => failure !== cause)
  if (teardown.length === 0) {
    if (primary !== undefined) throw primary
    if (start > 0) lines.splice(0, start)
    return dropped
  }
  if (primary === undefined && teardown.length === 1) throw teardown[0]
  throw new AggregateError(
    primary === undefined ? teardown : [primary, ...teardown],
    "Conversation history could not be read and its streams did not close.",
  )
}

/**
 * Read a resting session's transcript straight from the program's file:
 * every byte of I/O here — the check, the canonical containment, the
 * verified descriptor, the raw-byte budget, the tolerant per-line parse —
 * and every meaning in the transport's pure `select`. An absent file or an
 * absent transcript reads empty; a lexical escape, a final symlink, a
 * non-regular file, a canonical escape, a permission or an I/O failure
 * refuses rather than passing for an empty history. The byte budget is
 * counted on the raw chunks before a line is assembled, so a transcript
 * that grows past it cannot buffer without bound.
 */
export type RestingTranscriptReadOptions = {
  readonly ops?: TranscriptFileOps
  readonly maxBytes?: number
  /** Internal-only cancellation owned by a live read's scope: a cancelled
   *  read destroys and joins its streams, closes its descriptor exactly
   *  once, and refuses as cancelled at every await boundary. */
  readonly signal?: AbortSignal
  /** Internal-only deadline checkpoint, invoked at every await boundary so
   *  a withheld timer delivery cannot extend the read. */
  readonly checkpoint?: () => void
  /** A carry's read: a source past the byte or row bound is read for its
   *  most recent lines and rows, and the answer counts what it let go —
   *  never a refusal, never a partial passed off as whole. */
  readonly tail?: boolean
}



/** A resting read's answer: the rows, or that the program keeps no file
 *  for this record at all — which a caller that must not mistake "never
 *  written" for "nothing said" tells apart from an empty file. */
type RestingHistory =
  | { readonly kind: "absent" }
  | { readonly kind: "rows"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }

const ABSENT: RestingHistory = { kind: "absent" }

export const readRestingTranscript = async (
  source: TranscriptSource,
  transport: ConversationTransport,
  options?: RestingTranscriptReadOptions,
): Promise<ConversationRow[]> => {
  const read = await readRestingHistory(source, transport, options)
  return read.kind === "absent" ? [] : read.rows
}

/** A carry's resting read (`tail`, the default): the most recent rows
 *  within the transcript's bounds, and what could not be read past them,
 *  counted and located. With `tail` false it is the whole-or-refuse read. */
export const readRestingTail = async (
  source: TranscriptSource,
  transport: ConversationTransport,
  options?: Omit<RestingTranscriptReadOptions, "tail">,
  tail = true,
): Promise<{ readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }> => {
  const read = await readRestingHistory(source, transport, { ...options, tail })
  return read.kind === "absent" ? { rows: [] } : read
}

const readRestingHistory = async (
  source: TranscriptSource,
  transport: ConversationTransport,
  options?: RestingTranscriptReadOptions,
): Promise<RestingHistory> => {
  const signal = options?.signal
  const checkpoint = options?.checkpoint
  const assertLive = (): void => {
    if (checkpoint !== undefined) checkpoint()
    if (signal?.aborted === true) throw new TranscriptReadCancelled()
  }
  assertLive()
  const transcript = transport.transcript
  if (transcript === undefined) return ABSENT
  const access = source.transcriptAccess
  /* Epoch first: a grant is usable only against the authoritative epoch it
     was captured for. A grant whose source carries no epoch is never used —
     absence of the check is not permission. */
  if (access !== undefined && (source.summary === undefined || access.epoch !== source.summary.epoch)) {
    throw refusedHistory("Conversation history's read grant belongs to another incarnation")
  }
  const intended =
    access === undefined || source.stateDir === undefined ? undefined : intendedTranscriptRoots(access, source.stateDir)
  const chosen = transcriptFileOf(source, transport, intended)
  if (chosen.kind === "absent") return ABSENT
  if (chosen.kind === "refused") throw refusedHistory(chosen.message)
  const ops = options?.ops ?? nodeTranscriptOps()
  const maxBytes = options?.maxBytes ?? RESTING_TRANSCRIPT_MAX_BYTES
  const tail = options?.tail === true
  if (chosen.kind === "granted") {
    const observed = await verifyGrantedFile(chosen.path, chosen.granted).catch(refusedGranted)
    assertLive()
    if (observed === "absent") return ABSENT
  }
  const standing = await ops.lstat(chosen.path).catch((error: unknown) => {
    if (isAbsentSource(error)) return undefined
    throw refusedHistory("Conversation history could not be examined")
  })
  assertLive()
  if (standing === undefined) return ABSENT
  if (!standing.isFile) throw refusedHistory("Conversation history is not a regular file")
  if (!tail && standing.size > maxBytes) {
    throw refusedHistory(`Conversation history exceeds its ${String(maxBytes)}-byte source-file budget`)
  }
  const handle = await openVerified(ops, chosen.path, chosen.kind === "granted" ? undefined : chosen.root, standing)
  const lines: unknown[] = []
  let droppedLines = 0
  let primary: unknown
  /* One finalizer owns the descriptor from here: every post-open
     revalidation and the whole stream consumption run inside the owned
     outcome, so a failure before the first byte still closes once — and an
     abort after the open still closes exactly once. */
  try {
    assertLive()
    if (chosen.kind === "granted") {
      /* Anchor and containment are revalidated after the open and before a
         byte is consumed; a change in the window refuses. */
      const revalidated = await verifyGrantedFile(chosen.path, chosen.granted).catch(refusedGranted)
      assertLive()
      if (revalidated === "absent") {
        primary = refusedHistory("Conversation history changed while it was being opened")
      }
    }
    if (primary === undefined) {
      droppedLines = await boundedLines(handle.stream(), maxBytes, lines, signal, tail)
      assertLive()
    }
  } catch (error) {
    primary = error
  }
  /* Closed exactly once on every path, and never swallowed: a close that
     fails on an otherwise finished read refuses rather than passing for a
     history that was never let go, and a primary failure keeps precedence
     with the cleanup failure retained beside it. `boundedLines` has already
     joined the stream teardown, so this close runs after it; a teardown
     aggregate it reported is flattened into this one. */
  let cleanupFailure: unknown
  try {
    await handle.close()
  } catch (error) {
    cleanupFailure = error
  }
  if (primary !== undefined && cleanupFailure !== undefined) {
    const primaryFailures = primary instanceof AggregateError ? primary.errors : [primary]
    throw new AggregateError([...primaryFailures, cleanupFailure], "Conversation history could not be read and its descriptor did not close.")
  }
  if (cleanupFailure !== undefined) {
    throw refusedHistory("Conversation history could not be closed")
  }
  if (primary !== undefined) {
    throw primary
  }
  assertLive()
  let rows: ConversationRow[] = []
  let droppedRows = 0
  const seen = new Set<string>()
  let cursor: string | undefined
  for (;;) {
    const page = transcript.select(lines, { ...(cursor === undefined ? {} : { cursor }), limit: TRANSCRIPT_PAGE_ROWS })
    assertLive()
    const decision = advancePages(rows, cursor, seen, page, TRANSCRIPT_MAX_ROWS, tail)
    if (decision.kind === "refused") throw new ConversationReadFailure(decision.code, decision.message)
    droppedRows += decision.dropped ?? 0
    if (decision.kind === "complete") {
      return droppedLines === 0 && droppedRows === 0
        ? { kind: "rows", rows: decision.rows }
        : { kind: "rows", rows: decision.rows, unread: { lines: droppedLines, rows: droppedRows, source: chosen.path } }
    }
    seen.add(decision.cursor)
    cursor = decision.cursor
    rows = decision.rows
  }
}

// ---------------------------------------------------------------------------
// The authoring-side spawn shape (S6's AgentProgram plugs in here verbatim)
// ---------------------------------------------------------------------------

export type AgentProgramSpawn = AgentProgram

type ConversationRun = ConversationRunRecord

/** The runtime-only launch values a child is started with. Never stored:
 *  the record keeps the program id and the author's explicit overrides. */
type ReviveRuntime = {
  executable: string
  args: string[]
  cwd: string
  env: Record<string, string>
  /** The PATH the executable is looked up on before any daemon overlay —
   *  a shim is not the program. */
  lookupPath: string | undefined
}

/** What a revive derived: the record's durable launch (configured, or a raw
 *  one rebased only along the daemon's own owned paths), the run it becomes,
 *  and the runtime-only command the child stands on. `storage` is the arm,
 *  so the writer can put back exactly the shape the record wears. */
type ReviveDerivation =
  | {
      storage: "configured"
      launch: ConfiguredAgentLaunchRecord
      run: ConversationRunRecord
      transport: ConversationTransport | undefined
      runtime: ReviveRuntime
      access: TranscriptAccessRecord | undefined
    }
  | {
      storage: "raw"
      launch: LaunchRecord
      run: ConversationRunRecord
      transport: ConversationTransport | undefined
      runtime: ReviveRuntime
      access: TranscriptAccessRecord | undefined
    }

/** What a fork (or a switch) hands a new lane: the canonical history it
 *  carries, the program it came from, and what the carry's note says. */
export type PortableHandoff = {
  readonly from: string
  readonly history: readonly ConversationPrefixRow[]
  readonly note: Omit<HandoffNoteFacts, "images" | "produced" | "history" | "left">
}

export type ConversationSpawnInput = {
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  program: AgentProgramSpawn
  /** Sent as the first prompt once the child stands. */
  prompt?: string
  /** The unsent composer words the new lane opens on. */
  draft?: string
  /** A portable history the new lane opens with: carried into a file of
   *  its own state directory, displayed ahead of the new program's own rows,
   *  and handed to the program once, with the first prompt. */
  handoff?: PortableHandoff
  cwd?: string
  env?: Record<string, string>
  /** Skills the conversation carries beside its program's, on whichever program it runs. */
  skills?: Skills
  /** Worn before the first prompt, recorded, and re-worn at every revive —
   *  the one way a lane carries an explicit model. */
  model?: AgentModel
  thinkingLevel?: string
  /** The account the conversation runs under, recorded and re-worn at
   *  every revive; absent = the person's own home. */
  account?: string
  /** The model and effort a source's record kept, for a branch of it that
   *  launches the same program: on the glance from the record's first
   *  write until the program names its own. */
  kept?: ConversationKeptFacts
  lifecycleOwner?: SessionLifecycleOwner
  /** Runs inside the record commit — the caller's lease/authority recheck
   *  at the exact moment the document accepts the session. */
  guard?: () => void
  /** The whiteboard shape this session stands for (Q13): linked in the
   *  record's own commit, unlinked if the child never stands. */
  link?: SpawnLink
  /** The delegating session (same station), recorded as `parentId`. */
  parent?: string
  /** Kept out of every list the person reads until shown. */
  unlisted?: true
}

/** What a stream consumer hears. S5 wraps these in the wire envelope.
 *  Subscriptions outlive child incarnations: a revive re-greets every
 *  standing subscriber with the new epoch's hello + snapshot. `progress`
 *  carries Tend's own event — the paint and the coarse moves — never a
 *  program's frame. */
export type ConversationStreamLine =
  | { type: "hello"; epoch: number }
  | { type: "snapshot"; state: ConversationState }
  | { type: "progress"; revision: number; event: ConversationProgressEvent }
  /** The conversation was deleted: the stream is over, not idle. */
  | { type: "end" }

/** Which of the daemon's events ride the stream as progress: the paint
 *  (`item`, `delta`), the run pill, and the coarse moves a consumer must
 *  not wait a settle for. The rest — a page the host correlates, a cursor
 *  it persists, an outcome the driver took, a description or a widget the
 *  snapshot carries whole — is snapshot truth and arrives as one. */
const progressOf = (event: ConversationEvent): ConversationProgressEvent | undefined => {
  switch (event.kind) {
    case "status":
    case "settled":
    case "item":
    case "delta":
    case "request":
    case "answered":
    case "statusLine":
    case "chips":
    case "draft":
    case "queue":
    case "exited":
      return event
    default:
      return undefined
  }
}

/** What a launch hands the program's command line of the configuration it
 *  wears: the model by its id, the effort as recorded. */
const wearOf = (configured: ConversationConfigured): AgentWear => ({
  ...(configured.model === undefined ? {} : { model: configured.model.modelId }),
  ...(configured.thinkingLevel === undefined ? {} : { effort: configured.thinkingLevel }),
})

/** The home an agent account runs under, as environment laid beneath the
 *  author's own — the `AgentAccounts` registry's half the host reads. */
export type AccountHomes = {
  overlayOf(program: string, account?: string): Readonly<Record<string, string>>
}

/** The environment an account runs under, where a daemon keeps none. */
const NO_ACCOUNTS: AccountHomes = Object.freeze({
  overlayOf: (_program: string, account?: string) =>
    account === undefined ? {} : speakably(`This daemon keeps no agent accounts, so "${account}" cannot be worn.`),
})

/** The recorded configuration as the setting changes a standing child is
 *  asked to wear, in a fixed order: the model, the effort, then every other
 *  worn setting as the record holds them. */
const wornChanges = (configured: ConversationConfigured): ConversationSettingChange[] => [
  ...(configured.model === undefined ? [] : [{ setting: RESERVED_SETTINGS.model, value: modelValueOf(configured.model) }]),
  ...(configured.thinkingLevel === undefined ? [] : [{ setting: RESERVED_SETTINGS.effort, value: configured.thinkingLevel }]),
  ...Object.entries(configured.settings ?? {}).map(([setting, value]) => ({ setting, value })),
]

/** What of a setting change the lane wears across revives: the two
 *  reserved choices the record always keeps, and any other setting the
 *  program's description declares `worn` (SDK-03 §1.5) — its permission
 *  mode, say. A setting declared without the flag, or an action, is the
 *  program's for this incarnation alone. */
const wornRecordOf = (change: ConversationSettingChange, program: ProgramDescription): ConversationConfigured | undefined => {
  if (typeof change.value !== "string") return undefined
  if (change.setting === RESERVED_SETTINGS.model) {
    return { model: modelOfValue(change.value) }
  }
  if (change.setting === RESERVED_SETTINGS.effort) return { thinkingLevel: change.value }
  const declared = program.settings.find(setting => setting.id === change.setting)
  if (declared === undefined || declared.kind === "action" || declared.worn !== true) return undefined
  return { settings: { [change.setting]: change.value } }
}

/** The record's configuration with one worn change folded in. */
const wearing = (configured: ConversationConfigured | undefined, worn: ConversationConfigured): ConversationConfigured => ({
  ...configured,
  ...worn,
  ...(worn.settings === undefined ? {} : { settings: { ...configured?.settings, ...worn.settings } }),
})

/** The answer to one single ask or one question, resolved against its own
 *  shape: a choice names exactly one of its options by value; `choices`
 *  names several where a select takes several. Nothing resolves by a label,
 *  by the label as the glance clipped it, or by position — a permission's
 *  verdicts are the program's own options, in the program's own words and
 *  order, and a bare "yes" is a verdict only where the program lists an
 *  option whose value is "yes". An option value two options share is
 *  ambiguous and refused. Words go only where the ask takes them — a text,
 *  a secret, or a freeform select — and a choice that names no option is
 *  refused, never taken as words. The refusal facts never carry an answer's
 *  words. */
const namedOne = (where: string, options: readonly { readonly value: string }[], value: string): string => {
  const named = options.filter(option => option.value === value)
  if (named.length === 1) return named[0]!.value
  if (named.length > 1) speakably(`The ${where} has ${String(named.length)} options with the value "${value}"; answer with one option's value.`)
  return speakably(`The ${where} takes one of its options.`)
}

const namedMany = (where: string, options: readonly { readonly value: string }[], values: readonly string[]): string[] => {
  if (values.length === 0) speakably(`The ${where} takes one or more of its options.`)
  const seen = new Set<string>()
  return values.map(value => {
    const named = namedOne(where, options, value)
    if (seen.has(named)) speakably(`The ${where} names the option "${named}" twice; answer with each option once.`)
    seen.add(named)
    return named
  })
}

type AnswerShape = {
  readonly kind: ConversationAskRequest["kind"]
  readonly options?: readonly { readonly value: string }[]
  readonly allowFreeform?: boolean
  readonly multiple?: boolean
}

const leafAnswer = (where: string, shape: AnswerShape, given: ConversationQuestionAnswer): ConversationQuestionAnswer => {
  const takesWords = shape.kind === "text" || shape.kind === "secret" || (shape.kind === "select" && shape.allowFreeform === true)
  const takesSeveral = shape.kind === "select" && shape.multiple === true
  if (given.kind === "choices") {
    if (!takesSeveral) speakably(`The ${where} takes one of its options.`)
    return { kind: "choices", values: namedMany(where, shape.options ?? [], given.values) }
  }
  if (given.kind === "choice") {
    if (takesSeveral) speakably(`The ${where} takes one or more of its options.`)
    return { kind: "choice", value: namedOne(where, shape.options ?? [], given.value) }
  }
  if (!takesWords) speakably(`The ${where} takes one of its options.`)
  return given
}

/** The desk's closed answer, resolved against the ask it answers. A single
 *  ask resolves to one leaf; a `questions` ask resolves to one leaf per
 *  question, reordered into the program's own question order. A group is
 *  cancelled whole and never leaf by leaf. */
export const answerOf = (ask: ConversationAskRequest, given: ConversationAnswer): ConversationAnswer => {
  if (ask.kind === "questions") {
    const where = `dialog "${ask.requestId}"`
    if (given.kind === "cancelled") return given
    if (given.kind !== "answers") speakably(`The ${where} asks its questions; answer each one.`)
    const questions = ask.questions ?? []
    const byId = new Map(questions.map(question => [question.id, question]))
    const seen = new Set<string>()
    for (const entry of given.answers) {
      if (seen.has(entry.questionId)) speakably(`The ${where} answers the question "${entry.questionId}" more than once.`)
      seen.add(entry.questionId)
      if (!byId.has(entry.questionId)) speakably(`The ${where} asks no question "${entry.questionId}".`)
    }
    if (given.answers.length !== questions.length) speakably(`The ${where} asks ${String(questions.length)} questions; answer each one.`)
    return {
      kind: "answers",
      answers: questions.map(question => {
        const entry = given.answers.find(candidate => candidate.questionId === question.id)!
        return { questionId: question.id, answer: leafAnswer(`question "${question.id}"`, question, entry.answer) }
      }),
    }
  }
  if (given.kind === "cancelled") return given
  if (given.kind === "answers") return speakably(`The dialog "${ask.requestId}" asks one question; answer it alone.`)
  return leafAnswer(`dialog "${ask.requestId}"`, ask, given)
}

/** What a revive or a fork may be handed: the program the record was
 *  spawned on, live from its station, so the launch can be derived again
 *  with the program's `resume` — and an older record moved into a state
 *  directory. Without it the recorded launch is re-run verbatim. */
export type ProgramAtHand = { program?: AgentProgram }

/** What the host consults when a program reports a usage limit
 *  (docs/adr/2026-09-30-agent-policy.md): the account registry with its
 *  exhaustion ledger, the programs a station offers, and the handoff
 *  strategies running stations supply. Without one a limit is shown on the
 *  lane and never acted on. */
export type ConversationPolicy = {
  /** The registry's half the host reads (`agent-accounts.ts`). */
  readonly accounts: AccountHomes & {
    markExhausted(program: string, account: string | undefined, exhaustion: { readonly window: string; readonly until: string }): Promise<void>
    exhaustedAt(at: Date): readonly { readonly program: string; readonly account: string; readonly until: string }[]
  }
  programOf(stationId: string, programId: string): AgentProgram | undefined
  strategies(): readonly HandoffStrategy[]
}
/** A revive's options: its program at hand, and the input revision it is
 *  admitted only against, checked in the write that publishes it. */
export type ReviveOptions = ProgramAtHand & SessionReviveOptions
/** How a relaunch dresses its target, beyond the program itself. */
export type RelaunchOptions = {
  guard?: (record: SessionRecord, ownerStationId: string) => void
  /** The program the record runs now, when its station has it at hand. */
  source?: AgentProgram
  /** The exact model value the target wears, checked against its own
   *  options before the record moves. */
  targetModel?: { value: string }
  /** The effort the target wears. */
  effort?: string
  /** The account the target runs under; absent is the program's own
   *  sign-in. */
  account?: string
  /** Why Tend moved the conversation itself; the switch note leads with
   *  it. Absent for a move the person made. */
  reason?: string
  /** The choice a usage-limit fallback moves the conversation off, kept on
   *  the record so it can go back once that limit resets. Absent keeps the
   *  standing one, whoever moves the conversation, until it lands back on
   *  that choice's program and account. */
  fallbackFrom?: ConversationFallbackFrom
}

export type ConversationHost = {
  /** Private planned-update fence. It bars new provider work before observing
   *  active turns; an idle but alive session does not delay the update. */
  prepareUpdate(signal: AbortSignal, waitMs: number): Promise<{ lease: string; close(): boolean }>
  /** Fence new starts immediately; a service stop may interrupt an active turn. */
  prepareForcedUpdate(signal: AbortSignal): Promise<{ lease: string; close(): boolean }>
  commitUpdate(lease: string): void
  spawnInto(
    stationId: string,
    input: ConversationSpawnInput,
  ): Promise<{ id: string }>
  /** Resumes the conversation under a fresh token and the next epoch.
   *  Reviving an alive conversation is a successful no-op (§5). */
  revive(id: string, options?: ReviveOptions): Promise<void>
  /** Stops the child and rests the record in place — archive's half of
   *  custody. A resting conversation is a no-op. */
  rest(id: string): Promise<void>
  /** Permanently remove the durable resources retained by archive. */
  deleteArchived(id: string, source: TranscriptSource): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      /** One of the program's declared modes; absent = a plain prompt. */
      mode?: string
      /** The words this prompt keeps in the sent history; null keeps none. */
      recall: string | null
    },
  ): Promise<void>
  /** Speak committed mail into a standing lane: a turn of its own when the
   *  agent has settled, through the program's queued mode when one is
   *  running — or its steering mode, when the mail asked for it and the
   *  program declares one. Refuses when no child is standing — revive first. */
  deliverMail(id: string, message: string, delivery?: MessageDelivery): Promise<void>
  /** Whether the session's program declares a mode that steers a running
   *  turn: the live child's transport, else the one this daemon has seen
   *  for the record's program. */
  canSteer(id: string): boolean
  /** Replace the durable unsent composer words. Works while resting too;
   *  the next revive seeds them into the conversation stream. */
  draft(id: string, draft: string): Promise<void>
  abort(id: string): Promise<void>
  /** Relays a dialog answer and clears it from the pending queue. */
  respond(id: string, requestId: string, answer: ConversationAnswer): Promise<void>
  /** One setting change, by the id the program described. `compact` needs
   *  a live, settled child; `model` and `effort` are what the lane WEARS
   *  and land on the record alone while it rests; `fork` is its own verb. */
  configure(
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void },
  ): Promise<void>
  /** Branch the conversation before one of its user messages — the
   *  program's `fork` action, its value the row's cursor — and return that
   *  message for the composer to edit. */
  fork(id: string, cursor: string, options?: ProgramAtHand): Promise<ConversationForkAnswer>
  /** Move a settled or resting conversation onto another program: its
   *  canonical history is carried and the next explicit prompt hands it on
   *  once. `source` is the program the record runs, when its station has it
   *  at hand — what reads a resting history, revives a source whose history
   *  lives inside it, and tells a legacy launch's authored environment from
   *  its program's. */
  switchProgram(id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void>
  /** The switch generalised to a whole agent choice: the same program on
   *  another account, model or effort relaunches too. `switchProgram` is
   *  this verb. */
  relaunch(id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void>
  agentInfo(id: string): Promise<ConversationAgentInfoAnswer>
  /** Every candidate the session's machine offers, each judged against the
   *  launch the record would run: executable presence only, no child, no
   *  write. The current id is the record's own `program`. */
  programs(id: string, programs: readonly AgentProgram[]): Promise<ConversationProgramsAnswer>
  /** The same judgement for a conversation not yet spawned (AG-03): each
   *  candidate against the launch a fresh session would run — no session
   *  overrides, the daemon's own directory — with the station's declared
   *  agent as the current program. */
  stationPrograms(programs: readonly AgentProgram[], defaultProgram: string): Promise<ConversationProgramsAnswer>
  /** The in-memory snapshot — defined only while a child is running; a
   *  resting session is served from its durable transcript. */
  transcript(id: string): ConversationState | undefined
  /** The durable transcript off the program's own file, shaped by its
   *  transport (SDK-03 design §3). The transport is the program's when its
   *  station is running and declares the same program; without one the
   *  host answers through a transport it has seen for the record's program
   *  id, and a record whose program this daemon has never seen reads empty
   *  until its station loads (design §9.19) — never a failure. */
  readRestingTranscript(source: TranscriptSource, transport: ConversationTransport | undefined): Promise<ConversationRow[]>
  subscribe(
    id: string,
    listener: (line: ConversationStreamLine) => void,
  ): () => void
  /** Boot reconciliation: every conversation record claiming alive has no
   *  child in a fresh daemon — mark them resting. */
  bootReconcile(): Promise<void>
  stop(): Promise<void>
}

// ---------------------------------------------------------------------------

/** A declared mode not marked `queued` lands in the running turn instead of
 *  after it (machines.ts `modes`): the program's own steering mode. */
const steeringModeOf = (transport: ConversationTransport) =>
  (transport.modes ?? []).find(mode => mode.queued !== true)

type Running = {
  readonly scope: DaemonScope
  readonly sessionId: string
  readonly ledgerId: string
  epoch: number
  client: TransportClient
  readonly transport: ConversationTransport
  state: ConversationState
  reconcileGeneration: number
  /** A stop the person asked for that has not landed: the glance says
   *  stopping until it does. */
  stop: ConversationStop
  /** A switched conversation's durable display prefix, ahead of the
   *  standing provider's own rows. Empty for a conversation that never
   *  switched. */
  prefix: readonly ConversationPrefixRow[]
  /** The portable handoff the record carries while one is in flight. */
  handoff: ConversationHandoffRecord | undefined
  /** The state directory this incarnation runs in: where a handoff's
   *  plain-text history lives, so its envelope can be named exactly. */
  readonly stateDir: string | undefined
  /** The program's last `resume`, as persisted (or being persisted). */
  resume: unknown
  /** The model and effort the record kept from the incarnation before
   *  this one, standing in on the glance only until the program describes
   *  itself — its first describe answers before any configure can, so a
   *  kept label is never shown over a model the child was just told;
   *  empty for a first spawn and a switch's target. */
  readonly kept: ConversationKeptFacts
  /** A `history` page a reconcile asked for, by the command id it rode. */
  readonly pages: Map<string, (page: TranscriptPage) => void>
  /** When the summary last reached the writer — the heartbeat throttle's
   *  clock, so a long streaming turn still moves the durable revision. */
  summaryWrittenAt?: number
  /** A usage limit the program reported that the policy has not acted on
   *  yet: acted on once the turn it arrived in settles. */
  heardLimit?: UsageLimit
  /** Whether a limit heard since the last act refused the turn it arrived
   *  in: only then is there a prompt to re-send. */
  isTurnRefused?: boolean
  /** The person's last words to this incarnation, as sent: what a spent
   *  limit re-sends on the agent it moves to. */
  lastPrompt?: HandoffPrompt
  /** Event-driven throttle only; no timer or second lifecycle owner. */
  diagnosticReportedAt?: number
}

const CONVERSATION_DIAGNOSTIC_INTERVAL_MS = 60_000

export const reportConversationDiagnostic = (
  entry: { diagnosticReportedAt?: number },
  diagnostic: string | undefined,
  report: Report,
  now: number,
): void => {
  if (diagnostic === undefined) return
  if (entry.diagnosticReportedAt !== undefined && now - entry.diagnosticReportedAt < CONVERSATION_DIAGNOSTIC_INTERVAL_MS) return
  entry.diagnosticReportedAt = now
  report(`[tend] ${diagnostic}`)
}

const mapConversationRecord = (
  document: StateDocument,
  id: string,
  map: (session: SessionRecord) => SessionRecord,
  stamp: (before: SessionRecord, after: SessionRecord) => SessionRecord,
): { document: StateDocument; changed: boolean } => {
  let changed = false
  const next = {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => {
        if (session.id !== id) return session
        const mapped = map(session)
        if (mapped !== session) changed = true
        return stamp(session, mapped)
      }),
    })),
  }
  return { document: next, changed }
}

/** A status command through the bounded probe runner, with the candidate's
 *  own environment and directory; its refusals speak of a status command. */
const boundedStatusRun: ProgramStatusRun = async (argv, { env, cwd }) => {
  try {
    return await createVersionProbeRunner({ environment: env, cwd }).run(argv)
  } catch (failure) {
    if (failure instanceof Error) failure.message = failure.message.replace(/^The version probe/, "The status command")
    throw failure
  }
}

export const createConversationHost = (options: {
  scope: DaemonScope
  writer: StateWriter
  socketPath: string
  conversationsDirectory: string
  files: Pick<MachineFileStore, "claim" | "claimedBy" | "releaseSession">
  machineId?: string
  programAdapterBinDirectory?: string
  inheritedPath?: string
  /** Foreign process boundary for lifecycle verification. */
  spawnProcess?: TransportClientOptions["spawn"]
  /** The bound on the frames held for the transport's first subscriber.
   *  Production uses the shared replay budget; a test hands it a smaller
   *  one to reach the window between the probe and adoption. */
  replayBudget?: TransportClientOptions["replayBudget"]
  /** The clock every wait and every reading here runs on; a test drives
   *  it by hand. */
  timers: Timers
  clock: Clock
  /** The boot this machine runs under (`bootIdentity`), read at the root;
   *  process-group notes carry it so a later boot knows a note is stale. */
  boot: number
  /** Runs a candidate program's status command (C8); production runs it
   *  through the bounded probe runner (2 s, 64 KiB, stop ladder). */
  statusRun?: ProgramStatusRun
  /** Internal test seam: the filesystem ops the live on-disk transcript
   *  read runs on, passed only to `readRestingTranscript`. */
  transcriptFileOps?: TranscriptFileOps
  /** Where a failure with no caller left goes — the host's, its children's
   *  and their transport clients'. Production reports to the daemon log. */
  report?: Report
  /** Read at each launch and captured before its first await. */
  environment: () => Readonly<Record<string, string | undefined>>
  randomId: () => string
  /** The daemon's own working directory, read once per launch: the parent a
   *  relative authored cwd resolves against. Production reads the process's. */
  cwd?: () => string
  /** The agent policy: the account homes every launch runs under, and
   *  what a usage limit is handed to. */
  policy?: ConversationPolicy
}): ConversationHost => {
  const { writer, socketPath, conversationsDirectory } = options
  const randomId = options.randomId
  const machineFiles = options.files
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const timers = options.timers
  const diagnose: Report = options.report ?? defaultReport
  const daemonCwd = options.cwd ?? (() => process.cwd())
  const now = (): number => options.clock.now()
  const programStatus = createProgramStatusReader({ run: options.statusRun ?? boundedStatusRun, now })
  const policy = options.policy
  const pathPolicy =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const inheritedPath = options.inheritedPath
  const accounts: AccountHomes = policy === undefined ? NO_ACCOUNTS : policy.accounts

  /** The inherited environment with the worn account's home laid over it:
   *  beneath the program's derived values and the author's own. */
  const accountBaseOf = (
    inherited: Readonly<Record<string, string>>,
    program: string,
    configured: ConversationConfigured | undefined,
  ): Readonly<Record<string, string>> => Object.freeze({ ...inherited, ...accounts.overlayOf(program, configured?.account) })

  const running = new Map<string, Running>()
  let updateLease: { id: string; mode: "idle" | "force"; committed: boolean } | undefined
  let admittedStarts = 0
  const closeUpdate = (lease: string): boolean => {
    if (updateLease?.id !== lease) return false
    if (updateLease.committed) return true
    updateLease = undefined
    return false
  }
  const commitUpdate = (lease: string): void => {
    if (updateLease?.id !== lease) speakably("The update hold is no longer active.")
    if (updateLease.mode === "force") speakably("A forced update hold cannot be committed.")
    updateLease.committed = true
  }
  const assertUpdateOpen = (): void => {
    if (updateLease !== undefined) speakably("Tend is waiting to install an update; send the next message after it finishes.")
  }
  const activeForUpdate = (): boolean => admittedStarts !== 0 || [...running.values()].some(entry => {
    const state = entry.state
    return state.status === "starting" || state.status === "running" || state.pendingRequests.length !== 0 || state.busy !== null || state.queue.length !== 0
  })
  const prepareUpdate = async (signal: AbortSignal, waitMs: number): Promise<{ lease: string; close(): boolean }> => {
    assertOpen()
    if (updateLease !== undefined) speakably("Another update is already waiting for conversations.")
    if (signal.aborted) speakably("The update request ended before conversations settled.")
    const lease = randomId()
    updateLease = { id: lease, mode: "idle", committed: false }
    const deadline = now() + waitMs
    try {
      while (activeForUpdate()) {
        if (signal.aborted) speakably("The update request ended before conversations settled.")
        if (now() >= deadline) speakably("An active conversation has not settled; the update was postponed.")
        await new Promise<void>(resolve => { timers.setTimeout(resolve, Math.min(100, deadline - now())) })
        assertOpen()
      }
      if (signal.aborted) speakably("The update request ended before conversations settled.")
      return { lease, close: () => closeUpdate(lease) }
    } catch (error) {
      closeUpdate(lease)
      throw error
    }
  }
  const prepareForcedUpdate = async (signal: AbortSignal): Promise<{ lease: string; close(): boolean }> => {
    assertOpen()
    if (updateLease !== undefined) speakably("Another update is already waiting for conversations.")
    if (signal.aborted) speakably("The update request ended before conversations could be fenced.")
    const lease = randomId()
    updateLease = { id: lease, mode: "force", committed: false }
    if (signal.aborted) {
      closeUpdate(lease)
      speakably("The update request ended before conversations could be fenced.")
    }
    return { lease, close: () => closeUpdate(lease) }
  }
  /** The transports this daemon has seen, by program id — so a resting
   *  read can shape a record whose station has since reloaded, and a
   *  revive without its program at hand can still speak to the child. */
  const transportsById = new Map<string, ConversationTransport>()
  const remember = (program: AgentProgram | undefined): void => {
    if (program?.transport !== undefined) transportsById.set(program.id, program.transport)
  }
  /* Capture the incarnations this daemon is taking down before the child
   * scopes close. Their exit handlers cannot erase this shutdown intent. */
  const takenAtShutdown = new Map<string, { epoch: number; activeTurn: boolean }>()
  const scope = options.scope.child(() => {
    updateLease = undefined
    for (const [id, entry] of running) {
      const status = summarizeConversation(entry.state).status
      takenAtShutdown.set(id, { epoch: entry.epoch, activeTurn: status === "running" || status === "waiting" })
    }
    running.clear()
  })
  const operations = scope.child()
  const incarnations = scope.child()
  const subscriptions = scope.child()
  const assertOpen = () => { if (!scope.accepting) speakably("The daemon is stopping.") }

  const admit = <Value>(work: () => Promise<Value>): Promise<Value> => {
    const reply = Promise.withResolvers<Value>()
    const finished = Promise.withResolvers<void>()
    try {
      assertOpen()
      operations.runFork(Effect.promise(() => finished.promise).pipe(Effect.uninterruptible))
      // Register custody before entering the existing synchronous async boundary.
      Promise.resolve(work()).then(reply.resolve, reply.reject).finally(() => finished.resolve())
    } catch (error) { reply.reject(error); finished.resolve() }
    return reply.promise
  }
  const admitted = <Args extends unknown[], Value>(work: (...args: Args) => Promise<Value>) =>
    (...args: Args): Promise<Value> => admit(() => work(...args))
  const admittedStart = <Args extends unknown[], Value>(work: (...args: Args) => Promise<Value>) =>
    (...args: Args): Promise<Value> => {
      try { assertUpdateOpen() } catch (error) { return Promise.reject(error) }
      admittedStarts += 1
      return admit(() => work(...args)).finally(() => { admittedStarts -= 1 })
    }
  const reportClose = (what: string) => (error: unknown) => {
    diagnose(`[tend] ${what} did not close cleanly:`, messageOf(error))
  }
  const report = (owner: DaemonScope, work: () => Promise<void>, label: string) => {
    if (!owner.accepting) return
    const finished = Promise.withResolvers<void>()
    owner.runFork(Effect.promise(() => finished.promise).pipe(Effect.uninterruptible))
    const failed = (error: unknown) => { diagnose(label, messageOf(error)) }
    try { Promise.resolve(work()).catch(failed).finally(() => finished.resolve()) }
    catch (error) { failed(error); finished.resolve() }
  }

  /** `lastActiveAt` moves on a coarse turn of the conversation — a run
   *  started or settled, an ask raised or answered — never on a draft or a
   *  heartbeat (ledger 18 a). */
  const withActivityStamp = (before: SessionRecord, after: SessionRecord): SessionRecord => {
    if (after === before || before.run?.kind !== "conversation" || after.run?.kind !== "conversation") return after
    const moved =
      before.run.summary.status !== after.run.summary.status ||
      before.run.summary.pendingRequests !== after.run.summary.pendingRequests
    return moved ? { ...after, lastActiveAt: activityStampAfter(before.lastActiveAt, now()) } : after
  }
  const mapRecord = (document: StateDocument, id: string, map: (session: SessionRecord) => SessionRecord) =>
    mapConversationRecord(document, id, map, withActivityStamp)

  /** Subscribers by session — deliberately OUTSIDE Running, so a stream
   *  opened on a resting session hears the revive, and one opened on a
   *  running session survives its exit. */
  type Subscriber = { listen(line: ConversationStreamLine): void; scope: DaemonScope }
  const subscribers = new Map<string, Set<Subscriber>>()
  /** One verb at a time per session: spawn/rest/revive interleavings are
   *  unrepresentable rather than CAS-caught after the fact. */
  const gates = new Map<string, Promise<void>>()
  /** A spawn with nothing carried, recorded and not yet standing: a watcher
   *  reads it as the empty conversation it already is. */
  const nascent = new Map<string, ConversationState>()
  const gateHeld = new Set<string>()
  const switching = new Set<string>()
  /** Sessions a usage limit is moving: the composer and mail wait until the
   *  handoff strategy finishes. */
  const governing = new Set<string>()
  /** Each conversation's warned `(program, account, window)` keys: a
   *  warning runs its strategy once per key, until that program and
   *  account's limit clears. */
  const warnedWindows = new Map<string, Set<string>>()
  /** The conversations a warning has already moved: no other warning moves
   *  them until an exhaustion, or a limit they were warned of clears. */
  const movedOnWarning = new Set<string>()
  /** Each conversation's tries to go back, by the `(program, account,
   *  window)` it came from and that limit's reset: one try per reset, so a
   *  choice still spent cannot ping-pong a conversation. */
  const returnsTried = new Set<string>()
  /** One answer per (session, epoch, request) in flight: a second press
   *  while the program is being told joins the first attempt instead of
   *  speaking to it twice. */
  const responds = new Map<string, Promise<void>>()

  const withGate = async <Value>(
    id: string,
    work: () => Promise<Value>,
  ): Promise<Value> => {
    const previous = gates.get(id) ?? Promise.resolve()
    let release!: () => void
    const turn = new Promise<void>((resolve) => {
      release = resolve
    })
    const queued = previous.then(() => turn)
    gates.set(id, queued)
    await previous
    try {
      assertOpen()
      gateHeld.add(id)
      return await work()
    } finally {
      gateHeld.delete(id)
      release()
      if (gates.get(id) === queued) gates.delete(id)
    }
  }

  const withGateNow = async <Value>(
    id: string,
    work: () => Promise<Value>,
  ): Promise<Value> => {
    assertOpen()
    if (gateHeld.has(id)) {
      speakably(`The conversation "${id}" is busy; wait for it to settle before sending mail.`)
    }
    return withGate(id, work)
  }

  const mintToken = (): string => randomId().replaceAll("-", "")

  const ledgerIdOf = (sessionId: string, epoch: number): string => {
    const ledgerId = `${sessionId}-${String(epoch)}-${randomId().replaceAll("-", "").slice(0, 12)}`
    if (!/^sess-[a-zA-Z0-9-]+$/.test(ledgerId)) {
      throw new Error("The process group ledger identity is invalid.")
    }
    return ledgerId
  }

  /** The environment the daemon inherited, captured whole before a launch
   *  begins — so nothing that mutates `process.env` during an await or
   *  inside a program's `command` can reach this child. */
  const captureInherited = (): Readonly<Record<string, string>> =>
    Object.freeze(Object.fromEntries(Object.entries(options.environment())
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")))

  /** The one canonical directory a launch runs in: the authored cwd resolved
   *  against the captured parent, or the parent itself when none was given,
   *  resolved once through its aliases. A missing, non-directory or
   *  unresolvable path refuses here, before any command, root callback,
   *  child or durable record. */
  const canonicalLaunchCwd = async (parentCwd: string, authored: string | undefined): Promise<string> => {
    const named = authored === undefined ? parentCwd : authored
    const canonical = await realpath(resolve(parentCwd, named)).catch(() => {
      speakably(`The working directory "${named}" could not be resolved.`)
    })
    const standing = await stat(canonical).catch(() => {
      speakably(`The working directory "${named}" could not be examined.`)
    })
    if (!standing.isDirectory()) speakably(`The working directory "${named}" is not a directory.`)
    return canonical
  }

  /** The one environment snapshot a program's `command` reads: what the
   *  daemon inherited, overlaid by the author's session overrides. Frozen so
   *  the author callback cannot mutate core-owned state. */
  const launchEnvironment = (
    inherited: Readonly<Record<string, string>>,
    authored: Readonly<Record<string, string>> | undefined,
  ): Readonly<Record<string, string>> => Object.freeze({ ...inherited, ...authored })

  /** The exact precedence a child's environment is built at, from the one
   *  captured base: inherited < the program's derived `command().env` < the
   *  author's session env < the program-adapter PATH policy < the generated
   *  Tend credential. The policy's own PATH keeps the original order — the
   *  author's PATH, else the program's derived PATH, else an explicit
   *  `inheritedPath` option, else the captured ambient PATH. No read of
   *  `process.env` after the capture. */
  const effectiveEnv = (
    inherited: Readonly<Record<string, string>>,
    derived: Readonly<Record<string, string>> | undefined,
    authored: Readonly<Record<string, string>> | undefined,
    token: string,
  ): Readonly<Record<string, string>> => Object.freeze({
    ...inherited,
    ...derived,
    ...authored,
    ...(pathPolicy === undefined
      ? {}
      : pathPolicy.environmentFor(
          authored?.PATH ?? derived?.PATH ?? inheritedPath ?? inherited.PATH,
        )),
    TEND_SOCKET: socketPath,
    TEND_SESSION_TOKEN: token,
  })

  /** The PATH a launch's executable is looked up on before any daemon
   *  overlay: the author's, else the program's derived one, else the
   *  explicit inherited one, else the captured ambient one — the same order
   *  the availability read uses, so a row and a spawn never disagree. */
  const lookupPathOf = (
    authored: Readonly<Record<string, string>> | undefined,
    derived: Readonly<Record<string, string>> | undefined,
    inherited: Readonly<Record<string, string>>,
  ): string | undefined => authored?.PATH ?? derived?.PATH ?? inheritedPath ?? inherited.PATH

  /** C2: a program is optional, so a launch that needs one this machine does
   *  not have refuses on this one session, in the sentence its menu row
   *  says, before any record, directory or child — never a Tend error. */
  const requireInstalled = async (
    program: Pick<AgentProgram, "id" | "label" | "install">,
    executable: string,
    lookupPath: string | undefined,
    cwd: string,
  ): Promise<void> => {
    if ((await resolveExecutable(executable, lookupPath, cwd)) === undefined) speakably(missingProgramSentence(program, executable))
  }

  /** Capture a program's declared read roots against the one frozen final
   *  environment this incarnation will run with. An absent declaration is no
   *  grant; a malformed one refuses here, before any durable record or
   *  child. */
  const captureAccess = async (
    program: AgentProgram,
    input: { stateDir: string; cwd?: string; environment: Readonly<Record<string, string>>; epoch: number },
  ): Promise<TranscriptAccessRecord | undefined> => {
    if (program.transcriptRoots === undefined) return undefined
    const declared = expectTranscriptRootPaths(
      program.transcriptRoots({
        stateDir: input.stateDir,
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
        environment: input.environment,
      }),
      `The agent program "${program.id}"`,
    )
    return captureTranscriptAccess({ stateDir: input.stateDir, roots: declared, epoch: input.epoch })
  }

  const requireConversation = (
    id: string,
    document = writer.current(),
  ): { stationId: string; session: SessionRecord } => {
    for (const station of document.stations) {
      const session = station.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) {
        if (session.run?.kind !== "conversation") {
          speakably(`The session "${id}" is not a conversation.`)
        }
        return { stationId: station.id, session }
      }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  /** The exact envelope a handoff was (or will be) handed in. */
  const envelopeFor = (stateDir: string | undefined, handoff: ConversationHandoffRecord | undefined): HandoffEnvelope | undefined =>
    handoff === undefined || stateDir === undefined ? undefined : { nonce: handoff.nonce, history: join(stateDir, HANDOFF_HISTORY_FILE) }
  const envelopeOf = (entry: Running): HandoffEnvelope | undefined => envelopeFor(entry.stateDir, entry.handoff)
  const carriedOf = (entry: Running): CarriedHistory | undefined => {
    const envelope = envelopeOf(entry)
    return envelope === undefined ? undefined : { prefix: entry.prefix, envelope }
  }

  /** The rows an earlier handoff carried into this record, read back whole
   *  from its state directory — or none, for a record that never received
   *  one. A file that cannot be read back refuses; it never reads empty. */
  const readCarried = async (stateDir: string | undefined, handoff: ConversationHandoffRecord | undefined): Promise<ConversationPrefixRow[]> => {
    if (handoff === undefined) return []
    if (stateDir === undefined) throw new Error("The conversation's carried history has no state directory to live in.")
    return readHandoffRows(stateDir, handoff.prefix)
  }

  const requireRunning = (id: string): Running => {
    requireConversation(id)
    const current = running.get(id)
    if (current === undefined) {
      speakably(`The session "${id}" is resting — revive it first.`)
    }
    return current
  }

  const broadcast = (id: string, line: ConversationStreamLine): void => {
    for (const listener of [...(subscribers.get(id) ?? [])]) {
      try {
        listener.listen(line)
      } catch {
        /* a subscriber's bug is its own */
      }
    }
  }

  const writeSummary = async (
    entry: Running,
    aliveOverride?: boolean,
  ): Promise<void> => {
    const summary: ConversationSummary = withStop(summarizeConversation(entry.state, entry.kept), entry.stop)
    await writer.writeIfChanged((document) => {
      const { document: next, changed } = mapRecord(
        document,
        entry.sessionId,
        (session) => {
          if (session.run?.kind !== "conversation") return session
          /* A newer incarnation owns the record now — this write is stale. */
          if (session.run.summary.epoch > entry.epoch) return session
          return mapConversationRun(
            { ...session, ...(aliveOverride === undefined ? {} : { alive: aliveOverride }) },
            (run) => ({ ...run, summary }),
          )
        },
      )
      return changed ? next : undefined
    })
  }

  /** A summary write behind an event has no caller to answer — a failure is
   *  reported, never swallowed. */
  const SUMMARY_HEARTBEAT_MS = 60_000

  const writeSummaryReported = (entry: Running): void => {
    entry.summaryWrittenAt = now()
    report(entry.scope, () => writeSummary(entry),
      `[tend] a conversation summary write failed for "${entry.sessionId}":`)
  }

  /** The program's resume cursor, persisted whole on the record — bounded,
   *  never read, handed back at the next launch. */
  const persistResume = (entry: Running, resume: unknown): void => {
    const encoded = JSON.stringify(resume)
    if (encoded === undefined || Buffer.byteLength(encoded) > CONVERSATION_RESUME_MAX_BYTES) {
      reportConversationDiagnostic(entry, `A program's resume cursor was ignored because it does not serialise to JSON of at most ${String(CONVERSATION_RESUME_MAX_BYTES)} bytes.`, diagnose, now())
      return
    }
    if (JSON.stringify(entry.resume) === encoded) return
    entry.resume = resume
    report(entry.scope, async () => {
      await writer.writeIfChanged((document) => {
        const { document: next, changed } = mapRecord(document, entry.sessionId, (session) => {
          if (session.run?.kind !== "conversation" || session.run.summary.epoch > entry.epoch) return session
          if (JSON.stringify(session.run.resume) === encoded) return session
          return mapConversationRun(session, (run) => ({ ...run, resume }))
        })
        return changed ? next : undefined
      })
    }, `[tend] a conversation's resume cursor could not be recorded for "${entry.sessionId}":`)
  }

  /** A request Tend sends, with a refusal spoken in the program's own
   *  words — the whole of `assertPiSuccess`, with no program in it. */
  const request = async (entry: Running, request: ConversationRequest, options?: { timeoutMs?: number }): Promise<void> => {
    const outcome = await entry.client.send(request, options)
    if (outcome.kind === "refused") speakably(outcome.message)
  }

  type HistoryRead =
    | { readonly kind: "complete"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }
    | { readonly kind: "incomplete"; readonly failure?: string }

  /** Tend's own line on the transcript when the program's file can no
   *  longer be re-read: appended once — the same words are not repeated at
   *  every settle — and replaced whole by the next read that succeeds. */
  const withReadFailure = (state: ConversationState, failure: string): ConversationState =>
    withSystemNote(state, `Tend can no longer re-read this conversation's transcript: ${failure} The card shows what was read last.`)

  /** Tend's own line at the end of the transcript, once: the same words
   *  already standing are not said again. The next read replaces it. */
  const withSystemNote = (state: ConversationState, text: string): ConversationState => {
    const said = state.items.some(row =>
      row.item.role === "note" && row.item.parts.some(part => part.kind === "note" && part.text === text))
    return said ? state : withItems(state, [...state.items, { item: { role: "note", parts: [{ kind: "note", text, note: "system" }] } }])
  }

  /** The standing child's own transcript — paged through `history` until
   *  the program says there is no more, or read from the program's own file
   *  when it keeps one (`liveHistory: "transcript"`), or not at all when
   *  the fold's own items are the record (`liveHistory: "events"`) — under
   *  ONE overall deadline for the whole traversal, from the first
   *  acknowledgement to the last page. A read is one owned child scope: its
   *  close admission
   *  aborts the request or file read still in flight and wakes the page
   *  wait, so a shutdown or a child exit releases the read without waiting
   *  on the other. Every exit — success, refusal, exit, cancellation,
   *  timeout — releases the timer, the page correlation, the client waiter,
   *  the exit subscription and the file descriptor. Incomplete is not
   *  authoritative, so nothing replaces the last complete timeline. */
  /** Where a standing program keeps the whole of its history, for a note
   *  that says what a carry could not read: its own file when its
   *  transport names one, else its own session as the program recorded it. */
  const historySourceOf = (entry: Running): string => {
    try {
      const file = entry.stateDir === undefined ? undefined : entry.transport.transcript?.file(entry.stateDir, entry.resume)
      if (file !== undefined) return file
    } catch { /* the program's naming, the program's business */ }
    return entry.resume === undefined ? "the program's own store" : `the program's own session ${JSON.stringify(entry.resume)}`
  }

  /** `tail`: a carry's read — past the row or byte bound it keeps the most
   *  recent rows and says what it let go, rather than refusing. */
  const readHistory = async (entry: Running, runOverride?: ConversationRun, tail = false): Promise<HistoryRead> => {
    if (entry.transport.liveHistory === "events") return { kind: "complete", rows: entry.state.items.slice(entry.prefix.length) }
    const deadline = now() + DEFAULT_REQUEST_TIMEOUT_MS
    const controller = new AbortController()
    const stopped = Promise.withResolvers<undefined>()
    const onAbort = () => { stopped.resolve(undefined) }
    controller.signal.addEventListener("abort", onAbort, { once: true })
    let expired = false
    let left = false
    const incomplete = (reason?: string, failure?: string): HistoryRead => {
      if (expired) diagnose(`[tend] a settle reconcile could not re-read "${entry.sessionId}": no history page arrived within ${String(Math.round(DEFAULT_REQUEST_TIMEOUT_MS / 1000))} seconds.`)
      else if (reason !== undefined) diagnose(reason)
      return failure === undefined ? { kind: "incomplete" } : { kind: "incomplete", failure }
    }
    const checkpoint = (): void => {
      if (now() >= deadline) {
        expired = true
        controller.abort()
      }
    }
    let commandId: string | undefined
    let readScope: DaemonScope | undefined
    /** What the loop decided, before cleanup has had its say. */
    let decided: HistoryRead | undefined
    let cleanupFailure: unknown
    const runPages = async (): Promise<HistoryRead> => {
      let rows: ConversationRow[] = []
      let droppedRows = 0
      const seen = new Set<string>()
      let cursor: string | undefined
      for (;;) {
        const remaining = deadline - now()
        if (remaining <= 0) {
          expired = true
          return incomplete()
        }
        const sent = entry.client.request({ kind: "history", ...(cursor === undefined ? {} : { cursor }) }, { signal: controller.signal, timeoutMs: remaining })
        commandId = sent.commandId
        const page = Promise.withResolvers<TranscriptPage>()
        entry.pages.set(sent.commandId, page.resolve)
        const outcome = await sent.outcome
        /* The acknowledgement itself may have outlived the one deadline;
           the remaining budget is never a fresh read's. */
        if (now() >= deadline) {
          expired = true
          return incomplete()
        }
        if (outcome.kind === "refused") {
          return incomplete(left ? undefined : `[tend] a settle reconcile could not re-read "${entry.sessionId}": ${outcome.message}`)
        }
        /* Accepted before the page landed: the page is the program's next
           word — or this read is cancelled, expired or left. */
        const landed = await Promise.race([page.promise, stopped.promise])
        if (landed === undefined) return incomplete()
        /* The page itself may have landed after the one deadline passed
           (the timer's delivery may be withheld) or as a later abort won:
           a resolved page does not extend the read past either. */
        if (controller.signal.aborted || now() >= deadline) {
          if (now() >= deadline) expired = true
          return incomplete()
        }
        const decision = advancePages(rows, cursor, seen, landed, TRANSCRIPT_MAX_ROWS, tail)
        if (decision.kind === "refused") {
          return incomplete(`[tend] a settle reconcile read an incomplete transcript for "${entry.sessionId}": ${decision.message}`)
        }
        droppedRows += decision.dropped ?? 0
        if (decision.kind === "complete") {
          return droppedRows === 0
            ? { kind: "complete", rows: decision.rows }
            : { kind: "complete", rows: decision.rows, unread: { lines: 0, rows: droppedRows, source: historySourceOf(entry) } }
        }
        seen.add(decision.cursor)
        cursor = decision.cursor
        rows = decision.rows
        entry.pages.delete(sent.commandId)
        commandId = undefined
      }
    }
    /** A program that keeps its transcript on disk: read the record's own
     *  file under the same owned scope, with the authoritative source
     *  locator, grant and epoch the record carries, on the internal signal
     *  that carries both the deadline and the child's exit. A cancellation
     *  or a child that left is incomplete, never a failure notice. */
    const runTranscript = async (): Promise<HistoryRead> => {
      try {
        const { session } = requireConversation(entry.sessionId)
        const run = runOverride ?? (session.run?.kind === "conversation" ? session.run : undefined)
        if (run === undefined || run.stateDir === undefined) return incomplete()
        const read = await readRestingHistory(
          {
            stateDir: run.stateDir,
            resume: entry.resume,
            ...(run.transcriptAccess === undefined ? {} : { transcriptAccess: run.transcriptAccess }),
            summary: { epoch: run.summary.epoch },
          },
          entry.transport,
          {
            ...(options.transcriptFileOps === undefined ? {} : { ops: options.transcriptFileOps }),
            signal: controller.signal,
            checkpoint,
            tail,
          },
        )
        if (controller.signal.aborted || now() >= deadline) {
          if (now() >= deadline) expired = true
          return incomplete()
        }
        /* No file where the program's transcript should be, while this
           incarnation has already shown rows of its own: the file is not
           where Tend looks, so the absence says nothing about the history.
           Keep what the lane shows rather than wipe it. */
        if (read.kind === "absent") {
          if (entry.state.items.length > entry.prefix.length) {
            return incomplete(`[tend] a settle reconcile found no transcript file for "${entry.sessionId}" although the conversation has shown rows; its transcript was kept.`)
          }
          return { kind: "complete", rows: [] }
        }
        return read.unread === undefined ? { kind: "complete", rows: read.rows } : { kind: "complete", rows: read.rows, unread: read.unread }
      } catch (error) {
        if (error instanceof TranscriptReadCancelled) return incomplete()
        if (controller.signal.aborted || now() >= deadline) {
          if (now() >= deadline) expired = true
        } else if (error instanceof ConversationReadFailure && error.code === "resource-limit") {
          return incomplete(undefined, error.message)
        }
        diagnose(`[tend] a settle reconcile could not read the transcript of "${entry.sessionId}":`, error)
        return incomplete()
      }
    }
    const run = (): Promise<HistoryRead> =>
      entry.transport.liveHistory === "transcript" ? runTranscript() : runPages()
    try {
      readScope = entry.scope.child(() => { controller.abort() })
      const timer = timers.setTimeout(() => { expired = true; controller.abort() }, DEFAULT_REQUEST_TIMEOUT_MS)
      readScope.own(() => { timers.clearTimeout(timer) })
      let exitSubscription: (() => void) | undefined
      try {
        exitSubscription = entry.client.events((event) => {
          if (event.kind !== "exited") return
          left = true
          controller.abort()
        })
      } catch (error) {
        /* A read that cannot hear the child leave cannot be trusted to hear
           the program finish either: refuse, with what was acquired closed. */
        return incomplete(`[tend] a settle reconcile could not watch "${entry.sessionId}": ${messageOf(error)}`)
      }
      if (exitSubscription !== undefined) readScope.own(exitSubscription)
      decided = await run()
    } catch (error) {
      diagnose(`[tend] a settle reconcile could not re-read "${entry.sessionId}":`, messageOf(error))
      decided = { kind: "incomplete" }
    } finally {
      if (commandId !== undefined) entry.pages.delete(commandId)
      controller.signal.removeEventListener("abort", onAbort)
      if (readScope !== undefined) {
        try { await readScope.close() }
        catch (error) { cleanupFailure = error }
      }
    }
    /* A read is authoritative only if it released what it acquired: a
       cleanup that failed refuses rather than publishing a complete read. */
    if (cleanupFailure !== undefined) {
      diagnose(`[tend] the history read for "${entry.sessionId}" did not close cleanly:`, messageOf(cleanupFailure))
      return { kind: "incomplete" }
    }
    return decided ?? { kind: "incomplete" }
  }

  /** The program's facts, asked for again: a turn may have moved the
   *  context percentage, the model, the effort — and a program that speaks
   *  them only when asked (the first one does) would otherwise show the
   *  spawn's reading for the life of the child. `described` and `chips`
   *  land through the ordinary fold; a refusal is reported, not fatal. */
  const refreshFacts = async (entry: Running): Promise<void> => {
    const outcome = await entry.client.send({ kind: "describe" })
    if (outcome.kind === "refused") diagnose(`[tend] a settle reconcile could not re-read the program's facts for "${entry.sessionId}": ${outcome.message}`)
  }

  type ReconcileOutcome = "replaced" | "superseded" | "incomplete"

  /** The settle reconcile: progress was paint; the transcript is re-read
   *  whole from the program, and its facts with it. A failed or superseded
   *  read is NOT authoritative — nothing is broadcast then. The outcome is
   *  what the seed needs to decide whether startup may stand. */
  const reconcile = async (entry: Running): Promise<ReconcileOutcome> => {
    const generation = (entry.reconcileGeneration += 1)
    const [read] = await Promise.all([readHistory(entry), refreshFacts(entry)])
    if (running.get(entry.sessionId) !== entry || entry.reconcileGeneration !== generation) return "superseded"
    if (read.kind === "incomplete") {
      if (read.failure !== undefined) {
        entry.state = withReadFailure(entry.state, read.failure)
        broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
        await writeSummary(entry)
      }
      return "incomplete"
    }
    entry.state = withItems(entry.state, canonicalRows(entry.prefix, read.rows, envelopeOf(entry)))
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    await writeSummary(entry)
    return "replaced"
  }

  const handleExit = async (
    entry: Running,
    exit: { code: number | null; reason?: string },
  ): Promise<void> => {
    /* A rest or revive that already replaced this incarnation owns the
       record; this exit is then history, not news. */
    if (running.get(entry.sessionId) !== entry) return
    running.delete(entry.sessionId)
    entry.state = withExit(entry.state, exit)
    /* The exit snapshot goes to the subscribers standing right now; the
       state itself is not retained. A later reader takes the durable path —
       the same one a daemon restart already serves (D5): the stream greets
       from the record's epoch and `sessions.transcript` reads the program's
       own file. A long-lived daemon no longer pins every exited
       conversation's transcript in memory. */
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    await writeSummary(entry, false)
  }

  /** A program that speaks the person's message back live (Codex's
   *  `userMessage`, for one) echoes the carried
   *  envelope with it: the row shows the person's words alone from the
   *  first paint, as a settled read shows them. */
  const withoutEnvelope = (entry: Running, event: ConversationEvent): ConversationEvent =>
    event.kind === "item" && event.item.role === "user" && entry.handoff !== undefined
      ? { ...event, item: stripHandoffEnvelope(event.item, carriedOf(entry)) }
      : event

  /** A history page a waiting read asked for goes to that read, not the fold. */
  const deliveredPage = (entry: Running, event: ConversationEvent): boolean => {
    if (event.kind !== "history" || event.commandId === undefined) return false
    const waiting = entry.pages.get(event.commandId)
    if (waiting === undefined) return false
    waiting({ items: event.items, ...(event.next === undefined ? {} : { next: event.next }) })
    return true
  }

  const handleDecoded = (entry: Running, decoded: DecodedFrame): void => {
    if (running.get(entry.sessionId) !== entry) return
    let coarse = false
    let settled = false
    let exited: { code: number | null; reason?: string } | undefined
    for (const echoed of decoded.events) {
      const event = withoutEnvelope(entry, echoed)
      if (deliveredPage(entry, event)) continue
      if (event.kind === "resume") { persistResume(entry, event.resume); continue }
      if (event.kind === "exited") { exited = { code: event.code, ...(event.reason === undefined ? {} : { reason: event.reason }) }; continue }
      /* A reconcile read still in flight when the next turn starts or
         speaks must not replace what the turn delivered. */
      if (event.kind === "item" || (event.kind === "status" && event.status === "running")) entry.reconcileGeneration += 1
      if (event.kind === "status" && event.status !== "running") entry.stop = "none"
      if (event.kind === "settled") settled = true
      if (event.kind === "limit") {
        entry.heardLimit = graverLimit(entry.heardLimit, event.limit)
        entry.isTurnRefused = entry.isTurnRefused === true || event.isTurnRefused === true
      }
      const reduction = reduceConversationEvent(entry.state, event)
      entry.state = reduction.state
      reportConversationDiagnostic(entry, reduction.diagnostic, diagnose, now())
      coarse ||= reduction.coarse
      const progress = progressOf(event)
      if (progress !== undefined) broadcast(entry.sessionId, { type: "progress", revision: entry.state.revision, event: progress })
    }
    if (exited !== undefined) {
      const finalExit = exited
      /* The exit is a progress event of its own: it carries the revision the
         reductions above produced — the last state a consumer can paint
         before the snapshot handleExit writes. */
      const progress = progressOf({ kind: "exited", ...finalExit })
      if (progress !== undefined) broadcast(entry.sessionId, { type: "progress", revision: entry.state.revision, event: progress })
      report(entry.scope, () => handleExit(entry, finalExit), `[tend] a conversation exit could not be recorded for "${entry.sessionId}":`)
      return
    }
    if (coarse) {
      /* A coarse transition is snapshot truth (an ask joined the pending
         queue, the agent started): subscribers hear it as the snapshot it
         is — the progress line alone would leave a consumer that missed it
         waiting on a settle that a blocked dialog forbids. */
      broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
      /* And it lands on the board NOW — a reconcile that cannot re-read
         the transcript must not leave the glance saying running forever. */
      writeSummaryReported(entry)
    } else if (now() - (entry.summaryWrittenAt ?? 0) >= SUMMARY_HEARTBEAT_MS) {
      /* The heartbeat: a healthy turn can stream and run tools for many
         minutes without one coarse transition, and a stall watcher reading
         the durable revision must see THIS liveness — so the summary lands
         on a throttle during progress, never per delta. */
      writeSummaryReported(entry)
    }
    if (settled) {
      const reconciled = Promise.withResolvers<void>()
      report(entry.scope, async () => { try { await reconcile(entry) } finally { reconciled.resolve() } },
        `[tend] a settle reconcile failed for "${entry.sessionId}":`)
      if (!entry.scope.accepting) reconciled.resolve()
      actOnLimit(entry, reconciled.promise)
    } else if (entry.state.status === "idle") {
      actOnLimit(entry, Promise.resolve())
    }
  }

  /** Spawn the child through its transport. The record already exists (the
   *  ordering law above); adoption into the registry is the caller's next
   *  act, after which the child's first words replay to the handlers. */
  const standUpChild = async (input: {
    sessionId: string
    epoch: number
    token: string
    draft: string
    sent?: readonly string[]
    transport: ConversationTransport
    resume: unknown
    executable: string
    args: string[]
    cwd: string
    env: Record<string, string>
    prefix?: readonly ConversationPrefixRow[]
    handoff?: ConversationHandoffRecord
    stateDir: string | undefined
    skills: LaunchSkills | undefined
    kept?: ConversationKeptFacts
  }): Promise<Running> => {
    assertOpen()
    const childScope = incarnations.child()
    const ledgerId = ledgerIdOf(input.sessionId, input.epoch)
    let client: TransportClient
    try {
      client = await spawnTransport({
        executable: input.executable,
        args: input.args,
        cwd: input.cwd,
        env: input.env,
      }, {
        scope: childScope,
        transport: input.transport,
        ...(input.resume === undefined ? {} : { resume: input.resume }),
        ...(input.skills === undefined ? {} : { skills: input.skills }),
        spawn: options.spawnProcess,
        timers,
        now,
        report: diagnose,
        /* The child's process group is noted beside its launch files, so a
           boot after a crash can end what this daemon no longer holds. */
        processGroup: { ledger: processGroupLedger(conversationsDirectory, ledgerId, options.boot) },
        ...(options.replayBudget === undefined ? {} : { replayBudget: options.replayBudget }),
      })
    } catch (error) {
      try { await childScope.close() }
      catch (cleanup) { throw new AggregateError([error, cleanup], "Conversation startup and cleanup failed.") }
      if (error instanceof ProgramRefusal) speakably(error.message)
      throw error
    }
    return {
      scope: childScope,
      sessionId: input.sessionId,
      ledgerId,
      epoch: input.epoch,
      client,
      transport: input.transport,
      state: {
        ...initialConversationState(input.epoch, input.draft, input.transport.modes ?? [], input.sent),
        status: "idle",
        items: input.prefix === undefined ? [] : [...input.prefix],
      },
      reconcileGeneration: 0,
      stop: "none",
      resume: input.resume,
      kept: input.kept ?? {},
      pages: new Map(),
      prefix: input.prefix ?? [],
      handoff: input.handoff,
      stateDir: input.stateDir,
    }
  }

  const watchExit = (entry: Running): void => {
    report(entry.scope, async () => {
      try {
        const exit = await entry.client.exited
        await entry.client.closed
        await handleExit(entry, { code: exit.code })
      } finally { void entry.scope.close().catch(reportClose(`the conversation "${entry.sessionId}"`)) }
    }, `[tend] a conversation exit could not be recorded for "${entry.sessionId}":`)
  }

  /** Registry first, handlers second: the driver replays everything the
   *  child said before adoption, and the replay must find an adopted entry
   *  or boot-time asks would be dropped on the floor. */
  const adopt = (entry: Running): void => {
    running.set(entry.sessionId, entry)
    entry.scope.own(entry.client.decoded(decoded => handleDecoded(entry, decoded)))
    watchExit(entry)
    armReturn(entry)
  }

  type Provisional = { committed: boolean; failure: unknown }

  /** A provisional target's frames fold into its own state and pages without
   *  publishing or persisting anything a caller can see; once the record
   *  swap commits, the same listener becomes the ordinary one. */
  const provisionalDecode = (entry: Running, decoded: DecodedFrame, provisional: Provisional): void => {
    for (const echoed of decoded.events) {
      const event = withoutEnvelope(entry, echoed)
      if (deliveredPage(entry, event)) continue
      if (event.kind === "resume") { entry.resume = event.resume; continue }
      if (event.kind === "exited") { provisional.failure = new Error(`The agent program exited (${String(event.code)}) during the switch.`); continue }
      const reduction = reduceConversationEvent(entry.state, event)
      entry.state = reduction.state
    }
  }

  const watchProvisional = (entry: Running, provisional: Provisional): void => {
    entry.scope.own(entry.client.decoded((decoded) => {
      if (provisional.committed) { handleDecoded(entry, decoded); return }
      provisionalDecode(entry, decoded, provisional)
    }))
  }

  /** The transcript, seeded from the program itself once the lane is
   *  dressed — for a fresh session this is empty; for a revive it is the
   *  whole history, with no model call. */
  const seed = async (entry: Running): Promise<void> => {
    const seeded = await reconcile(entry)
    if (seeded === "incomplete") speakably(`The conversation's transcript could not be read; the session did not start.`)
    assertOpen()
  }

  const takeChild = (entry: Running): Promise<void> => entry.scope.close()

  /** One startup attempt over a standing child: adoption, configuration, the
   *  seed and the first word. Whichever step refuses — including the first
   *  subscription, whose replay may have refused after the probe — the
   *  registry entry leaves, every rollback step runs (a failed step never
   *  stops the next), and the primary failure is what the caller sees, with
   *  any rollback failure retained beside it. */
  const startLane = async (
    entry: Running,
    bring: () => Promise<void>,
    rollback: readonly (() => Promise<void>)[],
  ): Promise<void> => {
    try {
      adopt(entry)
      await bring()
    } catch (error) {
      if (running.get(entry.sessionId) === entry) running.delete(entry.sessionId)
      const failures: unknown[] = [error]
      for (const step of rollback) {
        try {
          await step()
        } catch (cleanup) {
          failures.push(cleanup)
        }
      }
      if (failures.length === 1) throw error
      throw new AggregateError(failures, `The conversation "${entry.sessionId}" did not start and its cleanup did not finish.`)
    }
  }

  const stateDirOf = (id: string): string => join(conversationsDirectory, id)
  const skillStateDir = (path: string): string => {
    if (carriesLexicalDotSegment(path) || !isDirectlyInside(path, conversationsDirectory)) {
      speakably("The recorded skill directory is outside Tend's conversation store.")
    }
    return path
  }

  const spawnInto = async (
    stationId: string,
    input: ConversationSpawnInput,
  ): Promise<{ id: string }> => {
    if (!scope.accepting) speakably("The daemon is stopping.")
    if (typeof input.displayName !== "string" || input.displayName === "") {
      speakably("A conversation needs a display name.")
    }
    if (input.subtitle !== undefined && typeof input.subtitle !== "string") {
      speakably("A conversation subtitle must be a string.")
    }
    if (input.refs !== undefined && !Array.isArray(input.refs)) {
      speakably("A conversation's refs must be an array.")
    }
    const transport = expectConversationTransport(input.program.transport, `The agent program "${input.program.id}"`)
    remember(input.program)
    const configured: ConversationConfigured = {
      ...(input.model === undefined ? {} : { model: input.model }),
      ...(input.thinkingLevel === undefined ? {} : { thinkingLevel: input.thinkingLevel }),
      ...(input.account === undefined ? {} : { account: input.account }),
    }
    const displayName = input.displayName
    const subtitle = input.subtitle
    const refs = input.refs
    /* The author's explicit overrides and cwd are copied and frozen here,
       together with the inherited environment, before any await and before
       the program's `command` is called. The same frozen authored env feeds
       the derived command base, the recorded launch and the child's final
       environment, so neither a caller nor an adapter callback can change
       one of them after the record is decided. */
    const cwd = input.cwd
    /* One synchronous snapshot of the daemon's own directory, beside the
       inherited environment and before any await: the parent a relative
       authored cwd resolves against. */
    const parentCwd = daemonCwd()
    const authoredEnv = input.env === undefined ? undefined : Object.freeze({ ...input.env })
    const inherited = captureInherited()
    const station = writer
      .current()
      .stations.find((candidate) => candidate.id === stationId)
    if (station === undefined) {
      speakably(`The station "${stationId}" is not on the board.`)
    }
    const actualCwd = await canonicalLaunchCwd(parentCwd, cwd)
    await mkdir(conversationsDirectory, { recursive: true, mode: 0o700 })
    const id = `sess-${randomId().slice(0, 13)}`
    const token = mintToken()
    const stateDir = stateDirOf(id)
    return withGate(id, async () => {
      const prepared = await prepareLaunchFiles(conversationsDirectory, id, input.program.files)
      try {
      /* The program's private home, before its launch is derived: what the
         program writes there is its own. */
      await mkdir(stateDir, { mode: 0o700 })
      /* A carried history lands in the new lane's own state directory before
         the record names it: the record keeps the file's pins, never the
         rows, and the note says what the carry did. */
      const carried = input.handoff === undefined
        ? undefined
        : carriedRowsOf(input.handoff.history, input.handoff.note, join(stateDir, HANDOFF_HISTORY_FILE), new Date(now()).toISOString())
      const handoff: ConversationHandoffRecord | undefined = input.handoff === undefined || carried === undefined
        ? undefined
        : { lifecycle: "pending", from: input.handoff.from, nonce: handoffNonce(randomId()), prefix: await writeHandoffFiles(stateDir, carried.rows, carried.whole) }
      /* The program's skills are pinned to this run as the program declares
         them now; the conversation's own are carried from run to run. */
      const ownSources = conversationSkillsOf(input.skills ?? {}, input.program.skills)
      const programSkills = await writeSkills(stateDir, input.program.skills)
      const ownSkills = await writeSkills(stateDir, ownSources)
      const skills = launchSkillsOf(stateDir, programSkills, ownSkills)
      const base = accountBaseOf(inherited, input.program.id, configured)
      const environment = launchEnvironment(base, authoredEnv)
      const launch = input.program.command({ stateDir, files: prepared.files, environment, wear: wearOf(configured), ...(skills === undefined ? {} : { skills }) })
      await requireInstalled(input.program, launch.executable, lookupPathOf(authoredEnv, launch.env, base), actualCwd)
      /* Only the author's explicit session overrides are durable; the
         program's executable, argv and derived environment are runtime-only. */
      const recordedLaunch: ConfiguredAgentLaunchRecord = {
        kind: "configured-agent",
        ...(cwd === undefined ? {} : { cwd }),
        ...(authoredEnv === undefined ? {} : { env: { ...authoredEnv } }),
        skills: ownSkills,
      }
      const childEnv = effectiveEnv(base, launch.env, authoredEnv, token)
      /* Capture the declared read roots against the one final environment
         this child runs with, before the record commits or the child stands. */
      const access = await captureAccess(input.program, {
        stateDir,
        cwd: actualCwd,
        environment: childEnv,
        epoch: 1,
      })
      /* Record FIRST: the program resolves its credential against the
         durable document at boot, so the token must be published before the
         child exists. A child that fails to stand takes the record back below. */
      await writer.write((document: StateDocument) => {
        /* The caller's authority is judged when the document accepts the
           record, not when the verb began — a retired activation's spawn
           refuses here. */
        input.guard?.()
        if (!document.stations.some((candidate) => candidate.id === stationId)) {
          speakably(`The station "${stationId}" is not on the board.`)
        }
        /* One accept: the record and its link enter together. */
        const linked =
          input.link === undefined
            ? document
            : linkShapeInDocument(document, input.link, { kind: "user" }, id)
        const spawnedAt = new Date(now()).toISOString()
        return {
          ...linked,
          stations: linked.stations.map((candidate) =>
            candidate.id === stationId
              ? {
                  ...candidate,
                  sessions: [
                    ...candidate.sessions,
                    {
                      id,
                      displayName,
                      ...(subtitle === undefined ? {} : { subtitle }),
                      ...(refs === undefined ? {} : { refs }),
                      alive: true,
                      machine: machineId,
                      terminal: input.program.id,
                      terminalSessionId: null,
                      token,
                      launch: recordedLaunch,
                      card: { station: null, agent: null },
                      ...(input.lifecycleOwner === undefined
                        ? {}
                        : { lifecycleOwner: input.lifecycleOwner }),
                      createdAt: spawnedAt,
                      lastActiveAt: spawnedAt,
                      /* Judged again at the commit: a parent that left the
                         station meanwhile tethers nothing. */
                      ...(input.parent !== undefined && candidate.sessions.some((session) => session.id === input.parent)
                        ? { parentId: input.parent }
                        : {}),
                      ...(input.unlisted === undefined ? {} : { unlisted: input.unlisted }),
                      run: {
                        kind: "conversation",
                        program: input.program.id,
                        ...programFaceOf(input.program),
                        stateDir,
                        ...(Object.keys(prepared.manifest).length ? { files: prepared.manifest } : {}),
                        skills: programSkills,
                        ...(access === undefined ? {} : { transcriptAccess: access }),
                        ...(input.draft === undefined || input.draft === "" ? {} : { draft: input.draft }),
                        ...(handoff === undefined ? {} : { handoff }),
                        summary: summarizeConversation(
                          initialConversationState(1),
                          input.kept ?? {},
                        ),
                        ...(Object.keys(configured).length === 0 ? {} : { configured }),
                      },
                    },
                  ],
                }
              : candidate,
          ),
        }
      })
      if (handoff === undefined) nascent.set(id, initialConversationState(1, input.draft ?? "", transport.modes ?? []))
      const removeRecord = async (): Promise<void> => {
        await writer
          .write((document: StateDocument) => {
            /* The link leaves with the record: no shape stands for a
               session that never was. */
            const unlinked = unlinkSessionInDocument(document, id)
            return {
              ...unlinked,
              stations: unlinked.stations.map((candidate) => ({
                ...candidate,
                sessions: candidate.sessions.filter(
                  (session) => session.id !== id,
                ),
              })),
            }
          })
          .catch((writeError) => {
            diagnose(
              `[tend] a failed conversation spawn could not remove "${id}":`,
              messageOf(writeError),
            )
          })
      }
      let entry: Running
      try {
        entry = await standUpChild({
          sessionId: id,
          epoch: 1,
          token,
          draft: input.draft ?? "",
          transport,
          resume: undefined,
          executable: launch.executable,
          args: launch.args,
          cwd: actualCwd,
          env: childEnv,
          stateDir,
          skills,
          ...(input.kept === undefined ? {} : { kept: input.kept }),
          ...(carried === undefined || handoff === undefined ? {} : { prefix: carried.rows, handoff }),
        })
        if (!scope.accepting) {
          await takeChild(entry)
          speakably("The daemon is stopping.")
        }
      } catch (error) {
        /* The child never stood: the record leaves with the refusal. */
        await removeRecord()
        throw error
      }
      /* A spawn that cannot wear its configuration or speak its first
         word did not happen: the child is joined and the record both leave,
         so a retry cannot pile up sessions the caller never learned the ids
         of. */
      await startLane(entry, async () => {
        /* Dressed before it speaks or is read: the lane wears its
           configuration first, so the first glance already tells the truth
           about the model. */
        const worn = await wearConfigured(entry, configured)
        if (worn !== undefined) speakably(`The conversation refused its configuration: ${worn}.`)
        await seed(entry)
        writeSummaryReported(entry)
        if (input.prompt !== undefined && input.prompt !== "") {
          const outcome = await sendPrompt(entry, { kind: "prompt", message: input.prompt })
          if (outcome.kind === "refused") speakably(`The conversation refused its first prompt: ${outcome.message}.`)
        }
      }, [() => takeChild(entry), () => removeRecord()])
      return { id }
      } catch (error) {
        // A failed durable removal keeps its source files with the retained record.
        if (!(error instanceof OwnerFileCommitUncertainError) && !writer.current().stations.some(station => station.sessions.some(session => session.id === id))) {
          /* Every cleanup is attempted even when one fails: the primary
             failure stands, with each cleanup failure retained beside it. */
          const settled = await Promise.allSettled([
            removeLaunchFiles(conversationsDirectory, id),
            rm(stateDir, { recursive: true, force: true }),
          ])
          const cleanupFailures = settled.flatMap((outcome) => outcome.status === "rejected" ? [outcome.reason] : [])
          if (cleanupFailures.length > 0) throw new AggregateError([error, ...cleanupFailures], "Program launch cleanup failed.")
        }
        throw error
      } finally {
        nascent.delete(id)
      }
    })
  }

  /** Puts the recorded configuration on a standing child — spawn's and
   *  revive's shared half. Answers the refusal instead of throwing so the
   *  callers own their distinct cleanups. */
  const wearConfigured = async (
    entry: Running,
    configured: ConversationConfigured,
  ): Promise<string | undefined> => {
    const launchOnly = entry.transport.launchOnly ?? []
    for (const change of wornChanges(configured).filter((worn) => !launchOnly.includes(worn.setting))) {
      const outcome = await entry.client.send({ kind: "configure", ...change })
      if (outcome.kind === "refused") return outcome.message
    }
    return undefined
  }

  const rest = async (id: string): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      const entry = running.get(id)
      if (entry === undefined) return
      /* Same custody order as an exit: registry first, then the child, then
         the record — the exit handler stays out because the entry left, and
         the glance says stopping until the child is gone. */
      running.delete(id)
      entry.stop = "child"
      await writeSummary(entry)
      await takeChild(entry)
      entry.state = withExit(entry.state, { code: null })
      /* Not retained — see handleExit: the durable record serves readers. */
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry, false)
    })

  const deleteArchived = async (
    id: string,
    source: TranscriptSource,
  ): Promise<void> =>
    withGate(id, async () => {
      broadcast(id, { type: "end" })
      for (const subscriber of subscribers.get(id) ?? []) void subscriber.scope.close().catch(reportClose(`a stream on the deleted conversation "${id}"`))
      subscribers.delete(id)
      /* The transcript is destroyed only inside Tend's own store: a state
         directory directly under the conversations directory that stands
         on a real directory, or an older record's file directly inside it. */
      const transcriptCleanup = async (): Promise<void> => {
        if (source.stateDir !== undefined) {
          if (!isDirectlyInside(source.stateDir, conversationsDirectory)) {
            throw new Error(`The archived state directory for "${id}" is outside Tend's conversation store.`)
          }
          const standing = await lstat(source.stateDir).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return undefined
            throw error
          })
          if (standing === undefined) return
          if (!standing.isDirectory()) throw new Error(`The archived state directory for "${id}" is not a directory of Tend's conversation store.`)
          await rm(source.stateDir, { recursive: true, force: true })
          return
        }
        if (source.sessionFile === undefined || !isDirectlyInside(source.sessionFile, conversationsDirectory)) {
          throw new Error(`The archived transcript for "${id}" is outside Tend's conversation store.`)
        }
        await unlink(source.sessionFile).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error
        })
      }
      const cleanup = await Promise.allSettled([
        transcriptCleanup(),
        machineFiles.releaseSession(id),
        removeLaunchFiles(conversationsDirectory, id),
        removeRetiredAll(source.retired, conversationsDirectory).then((failures) => {
          if (failures.length > 0) throw failures.length === 1 ? failures[0] : new AggregateError(failures, `The old program directories of "${id}" could not be removed.`)
        }),
      ])
      const failure = cleanup.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      )
      if (failure !== undefined) throw failure.reason
    })

  /** The launch a revive runs, and what the record becomes.
   *
   *  A configured-agent record carries only the program id and the author's
   *  explicit overrides; its executable, argv and environment are derived
   *  again from the one captured base, and the matching program is required
   *  — a missing or mismatched adapter refuses before anything is mutated,
   *  with the session, history, draft and resume preserved for a retry.
   *
   *  A legacy raw record runs its recorded launch verbatim when no program
   *  is at hand; with the program at hand its executable and argv are
   *  derived again for the child, but the durable launch stays exactly as
   *  recorded — except that the daemon's own session-file move may rebase
   *  the one stored path it moved. No newly derived executable, argv or
   *  environment is ever written down. */
  const launchForRevive = async (
    id: string,
    session: SessionRecord,
    run: ConversationRun,
    program: AgentProgram | undefined,
    inherited: Readonly<Record<string, string>>,
    token: string,
    epoch: number,
    actualCwd: string,
  ): Promise<ReviveDerivation> => {
    const launch = session.launch
    if (isConfiguredAgentLaunch(launch)) {
      if (program === undefined || program.id !== run.program) {
        speakably(`The program "${run.program}" for "${id}": configured program unavailable; restore its station/adapter to resume.`)
      }
      const transport = expectConversationTransport(program.transport, `The agent program "${program.id}"`)
      const stateDir = run.stateDir
      if (stateDir === undefined) {
        speakably(`The conversation "${id}" has no state directory to resume.`)
      }
      const base = accountBaseOf(inherited, program.id, run.configured)
      const pinned = await prepareReviveSkills(skillStateDir(stateDir), run.skills, launch.skills, program.skills)
      const skills = launchSkillsOf(stateDir, pinned.program, pinned.conversation)
      const derived = program.command({
        stateDir,
        files: launchFilePaths(conversationsDirectory, id, run.files),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
        environment: launchEnvironment(base, launch.env),
        wear: wearOf(run.configured ?? {}),
        ...(skills === undefined ? {} : { skills }),
      })
      const runtimeEnv = effectiveEnv(base, derived.env, launch.env, token)
      const access = await captureAccess(program, {
        stateDir,
        cwd: actualCwd,
        environment: runtimeEnv,
        epoch,
      })
      return {
        storage: "configured",
        launch: { ...launch, skills: pinned.conversation },
        run: { ...run, skills: pinned.program },
        transport,
        access,
        runtime: {
          executable: derived.executable,
          args: derived.args,
          cwd: actualCwd,
          env: runtimeEnv,
          lookupPath: lookupPathOf(launch.env, derived.env, base),
        },
      }
    }
    if (program === undefined || program.id !== run.program) {
      /* No program at hand, or another program's: the recorded launch runs
         verbatim, the transport is the one this daemon has seen for the
         record's program id, and the standing grant is preserved exactly —
         its roots unchanged, rebound to this incarnation's epoch. The
         absent-or-mismatched program's callback is never consulted. */
      return {
        storage: "raw",
        launch,
        run,
        transport: undefined,
        access: run.transcriptAccess === undefined ? undefined : { ...run.transcriptAccess, epoch },
        runtime: {
          executable: launch.executable,
          args: launch.args ?? [],
          cwd: actualCwd,
          env: effectiveEnv(inherited, undefined, launch.env, token),
          lookupPath: lookupPathOf(launch.env, undefined, inherited),
        },
      }
    }
    const transport = expectConversationTransport(program.transport, `The agent program "${program.id}"`)
    let stateDir = run.stateDir
    let durableLaunch = launch
    let migrated = run
    if (stateDir === undefined) {
      /* An older record: the file moves into the directory the daemon now
         owns for the conversation — one same-filesystem rename, no copy —
         and the record says so. A file that is not there yet is left for
         the program to create. */
      stateDir = stateDirOf(id)
      await mkdir(stateDir, { recursive: true, mode: 0o700 })
      const target = transport.transcript?.file(stateDir) ?? join(stateDir, DEFAULT_TRANSCRIPT_FILE)
      if (!isDirectlyInside(target, stateDir)) {
        speakably(`The agent program "${program.id}" names a transcript outside the conversation's state directory.`)
      }
      if (run.sessionFile !== undefined) {
        await rename(run.sessionFile, target).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error
        })
        /* The daemon moved this one file itself, so the stored path that
           named it follows into the directory the daemon owns. Nothing else
           in the recorded launch is touched. */
        durableLaunch = rebaseLaunchPath(launch, run.sessionFile, target)
      }
      /* The daemon moved the program's file itself, so whatever the program
         last remembered about where it was no longer holds: the resume is
         dropped with the old shape, and the program opens its transcript at
         the transport's own name. */
      const { sessionFile: _file, resume: _stale, ...rest } = run
      migrated = { ...rest, stateDir }
    }
    const pinned = await prepareReviveSkills(skillStateDir(stateDir), migrated.skills, undefined, program.skills)
    migrated = { ...migrated, skills: pinned.program }
    const skills = launchSkillsOf(stateDir, pinned.program, pinned.conversation)
    const base = accountBaseOf(inherited, program.id, run.configured)
    const derived = program.command({
      stateDir,
      files: launchFilePaths(conversationsDirectory, id, run.files),
      ...(migrated.resume === undefined ? {} : { resume: migrated.resume }),
      environment: launchEnvironment(base, launch.env),
      wear: wearOf(run.configured ?? {}),
      ...(skills === undefined ? {} : { skills }),
    })
    const runtimeEnv = effectiveEnv(base, derived.env, launch.env, token)
    const access = await captureAccess(program, {
      stateDir,
      cwd: actualCwd,
      environment: runtimeEnv,
      epoch,
    })
    return {
      storage: "raw",
      launch: durableLaunch,
      run: migrated,
      transport,
      access,
      /* The recorded legacy env keeps its precedence over the program's
         derived values, and stays exactly as recorded; the derived command
         is runtime-only. */
      runtime: {
        executable: derived.executable,
        args: derived.args,
        cwd: actualCwd,
        env: runtimeEnv,
        lookupPath: lookupPathOf(launch.env, derived.env, base),
      },
    }
  }

  type AmbientCwd =
    | { readonly kind: "captured"; readonly cwd: string }
    | { readonly kind: "unavailable"; readonly failure: unknown }

  const captureAmbientCwd = (): AmbientCwd => {
    try {
      return { kind: "captured", cwd: daemonCwd() }
    } catch (failure) {
      return { kind: "unavailable", failure }
    }
  }

  const revive = async (id: string, options?: ReviveOptions): Promise<void> => {
    /* One environment snapshot for this incarnation and the daemon's own
       directory, both captured synchronously here, before this entry reaches
       the gate's first await and before the program's `command` is called.
       The recorded authored cwd is resolved once against that captured
       parent: the one canonical directory this incarnation runs in. */
    const inherited = captureInherited()
    const ambientCwd = captureAmbientCwd()
    return withGate(id, () => reviveHeld(id, options, inherited, ambientCwd))
  }

  /** A revive with its session's gate already held — the verb's own, or a
   *  switch that must revive its source to read a history that lives only
   *  inside the program. */
  const reviveHeld = async (
    id: string,
    options: ReviveOptions | undefined,
    inherited: Readonly<Record<string, string>>,
    ambientCwd: AmbientCwd,
  ): Promise<void> => {
      if (!scope.accepting) speakably("The daemon is stopping.")
      const found = requireConversation(id)
      requireExpectedRevision(found.session, options?.expectedInputRevision)
      /* §5: reviving an alive session is a successful no-op. */
      if (found.session.alive || running.has(id)) return
      const run = found.session.run
      if (run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const expectedEpoch = run.summary.epoch
      const epoch = expectedEpoch + 1
      /* The standing authority this incarnation replaces whole; a failed
         revive restores it at the resulting resting epoch. A grant bound to
         a different incarnation is stale and is refused before any mutation,
         never laundered through a rebind. */
      const priorAccess = run.transcriptAccess
      if (priorAccess !== undefined && priorAccess.epoch !== expectedEpoch) {
        speakably(`The conversation "${id}" carries a read grant from another incarnation; its standing history authority cannot be reissued.`)
      }
      /* The standing transcript locator and resume, captured beside the
         authority: a failed revive puts the same locator, resume and roots
         back together, unless this attempt legitimately relocated the
         transcript into the state directory. */
      const priorTranscript = {
        ...(run.stateDir === undefined ? {} : { stateDir: run.stateDir }),
        ...(run.sessionFile === undefined ? {} : { sessionFile: run.sessionFile }),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
      }
      const token = mintToken()
      if (ambientCwd.kind === "unavailable") throw ambientCwd.failure
      const actualCwd = await canonicalLaunchCwd(ambientCwd.cwd, found.session.launch.cwd)
      /* The recorded launch is the author's word: re-run verbatim, or
         derived again through the program when its station is at hand. */
      await verifyLaunchFiles(conversationsDirectory, id, run.files)
      /* A history an earlier switch or fork carried in is read back whole
         before anything moves: a revive never stands a lane on a carried
         history it could not read. */
      const carried = await readCarried(run.stateDir, run.handoff).catch((error: unknown) => {
        speakably(`The conversation's carried history could not be read, so it was not revived: ${messageOf(error)}`)
      })
      remember(options?.program)
      /* What the record last kept of the model and the effort stands in on
         the glance from the moment the child does — the line reads both
         from first paint — and only until the child's first describe: from
         then on the line reads the program's own word, and a launch that
         names no model shows none until its init names what runs. */
      const kept = keptFactsOf(run.summary)
      const derived = await launchForRevive(id, found.session, run, options?.program, inherited, token, epoch, actualCwd)
      /* A revive that had the program at hand may have moved a legacy
         session file into the state directory this daemon owns; that
         relocation is durable and is never rolled back. The locator and
         resume this incarnation committed before any child started are
         captured beside it: a later failure keeps exactly those, clears an
         absent migrated resume, and never wears the child's provisional one. */
      const relocated =
        priorTranscript.stateDir !== derived.run.stateDir ||
        priorTranscript.sessionFile !== derived.run.sessionFile
      const derivedTranscript = {
        ...(derived.run.stateDir === undefined ? {} : { stateDir: derived.run.stateDir }),
        ...(derived.run.sessionFile === undefined ? {} : { sessionFile: derived.run.sessionFile }),
        ...(derived.run.resume === undefined ? {} : { resume: derived.run.resume }),
      }
      const transport = derived.transport ?? transportsById.get(run.program)
      if (transport === undefined) {
        speakably(`The agent program "${run.program}" that ran "${id}" is not loaded on this daemon; load its station to revive the conversation.`)
      }
      await requireInstalled(options?.program ?? { id: run.program }, derived.runtime.executable, derived.runtime.lookupPath, derived.runtime.cwd)
      /* Publish the incarnation first — the credential law again. The gate
         holds rest/revive callers out until this settles one way. */
      await writer.write((document: StateDocument) => {
        const { document: next, changed } = mapRecord(
          document,
          id,
          (session) => {
            if (
              session.run?.kind !== "conversation" ||
              session.alive ||
              session.run.summary.epoch !== expectedEpoch
            ) {
              speakably(`The session "${id}" changed mid-revive.`)
            }
            requireExpectedRevision(session, options?.expectedInputRevision)
            const inputRevision = session.inputRevision ?? 0
            if (inputRevision >= Number.MAX_SAFE_INTEGER) {
              speakably(`The session "${id}" input revision cannot advance further.`)
            }
            /* The attempt itself clears the daemon's mark: a revive that
               fails rests the record the ordinary way, and the next boot
               does not try it again. */
            const { restedByDaemon: _rested, ...current } = session.run
            const { sessionFile: _oldFile, stateDir: _oldDir, resume: _oldResume, transcriptAccess: _oldAccess, ...rest } = current
            /* A revive with its program at hand refreshes the face the glance
               names it by; without one, the record keeps the face it wore. */
            const atHand = options?.program !== undefined && options.program.id === rest.program ? options.program : undefined
            const { programLabel: _oldLabel, programIcon: _oldIcon, ...faceless } = rest
            const nextRun = {
              ...(atHand === undefined ? rest : { ...faceless, ...programFaceOf(atHand) }),
              ...(derived.run.stateDir === undefined ? { sessionFile: derived.run.sessionFile! } : { stateDir: derived.run.stateDir }),
              ...(derived.run.resume === undefined ? {} : { resume: derived.run.resume }),
              ...(derived.run.skills === undefined ? {} : { skills: derived.run.skills }),
              ...(derived.access === undefined ? {} : { transcriptAccess: derived.access }),
              summary: {
                ...summarizeConversation(initialConversationState(epoch), kept),
                epoch,
              },
            }
            /* Put back exactly the arm the record wears: a configured record
               keeps its required state directory, a raw one its verbatim
               launch. */
            if (isConfiguredAgentSession(session)) {
              if (derived.storage !== "configured") speakably(`The session "${id}" changed mid-revive.`)
              const stateDir = derived.run.stateDir
              if (stateDir === undefined) speakably(`The conversation "${id}" has no state directory to resume.`)
              return { ...session, alive: true, inputRevision: inputRevision + 1, token, launch: derived.launch, run: { ...nextRun, stateDir } }
            }
            if (derived.storage !== "raw") speakably(`The session "${id}" changed mid-revive.`)
            return { ...session, alive: true, inputRevision: inputRevision + 1, token, launch: derived.launch, run: nextRun }
          },
        )
        if (!changed) speakably(`The session "${id}" left the board mid-revive.`)
        return next
      })
      /* A revive that fails after the durable write but before adoption takes
         its provisional authority back in the same epoch-fenced write that
         rests it: the standing locator, resume and grant return together,
         bound to the resting epoch the record now wears, and no root is
         widened or provisional resume retained. A legitimate earlier
         relocation keeps the locator and resume it committed. A record
         another incarnation owns is left alone, and a write failure is
         surfaced. */
      const restFailedRevive = async (): Promise<void> => {
        await writer.writeIfChanged((document) => {
          const { document: next, changed } = mapRecord(document, id, (session) => {
            if (session.run?.kind !== "conversation" || session.run.summary.epoch !== epoch) return session
            return mapConversationRun({ ...session, alive: false }, (current) => {
              const { transcriptAccess: _failed, resume: _provisional, ...rest } = current
              return {
                ...rest,
                ...(relocated ? derivedTranscript : priorTranscript),
                ...(priorAccess === undefined ? {} : { transcriptAccess: { ...priorAccess, epoch } }),
                summary: restingSummary(current.summary),
              }
            })
          })
          return changed ? next : undefined
        })
      }
      let entry: Running
      try {
        entry = await standUpChild({
          sessionId: id,
          epoch,
          token,
          draft: run.draft ?? "",
          ...(run.sent === undefined ? {} : { sent: run.sent }),
          transport,
          resume: derived.run.resume,
          executable: derived.runtime.executable,
          args: derived.runtime.args,
          cwd: derived.runtime.cwd,
          env: derived.runtime.env,
          stateDir: derived.run.stateDir,
          skills: derived.transport !== undefined && derived.run.stateDir !== undefined
            ? launchSkillsOf(derived.run.stateDir, derived.run.skills, derived.storage === "configured" ? derived.launch.skills : undefined)
            : undefined,
          kept,
          ...(run.handoff === undefined ? {} : { prefix: carried, handoff: run.handoff }),
        })
        if (!scope.accepting) {
          const failures: unknown[] = []
          try {
            await takeChild(entry)
          } catch (error) {
            failures.push(error)
          }
          try {
            await restFailedRevive()
          } catch (error) {
            failures.push(error)
          }
          if (failures.length > 0) {
            throw new AggregateError(
              [new Error("The daemon is stopping."), ...failures],
              `The conversation "${id}" did not revive and its cleanup did not finish.`,
            )
          }
          speakably("The daemon is stopping.")
        }
      } catch (error) {
        try {
          await restFailedRevive()
        } catch (cleanup) {
          throw new AggregateError(
            [error, cleanup],
            `The conversation "${id}" did not revive and its prior authority was not restored.`,
          )
        }
        throw error
      }
      await startLane(entry, async () => {
        /* The lane wears what it was configured with — a revive that would
           silently fall back to the profile default did not happen. */
        const worn = await wearConfigured(entry, run.configured ?? {})
        if (worn !== undefined) {
          entry.state = withExit(entry.state, { code: null })
          /* Not retained — see handleExit. */
          broadcast(id, { type: "snapshot", state: entry.state })
          speakably(`The revived conversation refused its configuration: ${worn}.`)
        }
        await seed(entry)
        broadcast(id, { type: "hello", epoch })
        broadcast(id, { type: "snapshot", state: entry.state })
        await writeSummary(entry)
      }, [() => takeChild(entry), () => restFailedRevive()])
  }

  /** The attachments a prompt carries, claimed to paths the child can read
   *  and — for an image within the inline budget — read into base64, so a
   *  pure `encode` can inline one without doing I/O. */
  const prepareAttachments = async (id: string, attachments: readonly UploadedFile[]): Promise<PreparedAttachment[]> => {
    if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
      speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
    }
    const prepared: PreparedAttachment[] = []
    let inlined = 0
    for (const attachment of attachments) {
      const path = await machineFiles.claim(id, attachment)
      const inline = attachment.mimeType.startsWith("image/") &&
        attachment.sizeBytes <= MAX_INLINE_IMAGE_BYTES &&
        inlined + attachment.sizeBytes <= MAX_INLINE_IMAGES_BYTES
      if (inline) inlined += attachment.sizeBytes
      prepared.push({
        name: attachment.name,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        path,
        ...(inline ? { base64: (await readFile(path)).toString("base64") } : {}),
      })
    }
    return prepared
  }

  /** The images a session's history holds that Tend keeps: every image
   *  file the session claimed, oldest first, less `except` (the files the
   *  message being sent attaches itself). */
  const heldImagesOf = async (id: string, except: ReadonlySet<string> = new Set()): Promise<{ readonly file: UploadedFile; readonly image: HeldImage }[]> =>
    (await machineFiles.claimedBy(id))
      .filter(({ file }) => file.mimeType.startsWith("image/") && !except.has(file.id))
      .map(({ file, path }) => ({ file, image: { name: file.name, mimeType: file.mimeType, sizeBytes: file.sizeBytes, path } }))

  /** What the first message after a switch or a fork hands on of the images
   *  the history holds: every one Tend keeps, named in the envelope, and the
   *  most recent of them re-attached as images — as many as the message has
   *  room for beside the person's own attachments (the attachment count,
   *  the inline image count and the inline byte budget). An image that
   *  cannot be read back, or is past the inline size, is named only. */
  const handedImagesOf = async (
    id: string,
    except: ReadonlySet<string>,
    own: readonly PreparedAttachment[],
  ): Promise<{ readonly images: HandoffImages; readonly reattached: PreparedAttachment[] }> => {
    const held = await heldImagesOf(id, except)
    const ownInline = own.filter(attachment => attachment.base64 !== undefined)
    let inlineBytes = ownInline.reduce((total, attachment) => total + attachment.sizeBytes, 0)
    const chosen: { index: number; attachment: PreparedAttachment }[] = []
    for (let index = held.length - 1; index >= 0; index -= 1) {
      if (own.length + chosen.length >= MAX_ATTACHMENTS_PER_PROMPT) break
      if (ownInline.length + chosen.length >= MAX_INLINE_IMAGES_PER_PROMPT) break
      const { image } = held[index]!
      if (image.sizeBytes > MAX_INLINE_IMAGE_BYTES || inlineBytes + image.sizeBytes > MAX_INLINE_IMAGES_BYTES) continue
      const bytes = await readFile(image.path).catch(() => undefined)
      if (bytes === undefined || bytes.byteLength !== image.sizeBytes) continue
      inlineBytes += image.sizeBytes
      chosen.push({ index, attachment: { ...image, base64: bytes.toString("base64") } })
    }
    chosen.reverse()
    return {
      images: { held: held.map(entry => entry.image), attached: chosen.map(entry => entry.index) },
      reattached: chosen.map(entry => entry.attachment),
    }
  }

  const writeHandoff = async (entry: Running, handoff: ConversationHandoffRecord): Promise<void> => {
    await writer.writeIfChanged((document) => {
      const { document: next, changed } = mapRecord(document, entry.sessionId, (session) => {
        if (session.run?.kind !== "conversation" || session.run.summary.epoch > entry.epoch) return session
        return mapConversationRun(session, (run) => ({ ...run, handoff }))
      })
      return changed ? next : undefined
    })
  }

  const prompt = async (
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      mode?: string
      recall: string | null
    },
  ): Promise<void> => {
    /* A conversation with no program standing yet while its gate is held —
       a spawn or a revive under way — is judged when the prompt's turn
       comes, not refused as resting now. */
    const entry = running.get(id) === undefined && gates.has(id) ? undefined : requireRunning(id)
    if (input.message.trim() === "" && (input.attachments?.length ?? 0) === 0) {
      speakably("A prompt needs words or an attachment.")
    }
    if (governing.has(id)) speakably(HANDOFF_UNDER_WAY)
    if (entry?.handoff?.lifecycle === "sending") speakably(HANDOFF_UNCONFIRMED)
    return withGate(id, async () => {
      const live = await untilNotBusy(id)
      const outcome = await promptLive(live, input, true)
      if (hasStartedTurn(outcome)) live.lastPrompt = { message: input.message, ...(input.attachments === undefined ? {} : { attachments: input.attachments }) }
    })
  }

  /** The standing child once its own busy word — a compaction — has
   *  cleared: a message sent meanwhile waits here, under the caller's gate,
   *  and goes in order after it. A child that leaves first refuses it. */
  const untilNotBusy = async (id: string): Promise<Running> => {
    const free = Promise.withResolvers<void>()
    void free.promise.catch(() => undefined)
    const waiting = scope.child(() => { free.reject(new Error("The daemon is stopping.")) })
    const check = () => {
      const standing = running.get(id)
      if (standing === undefined || standing.state.busy === null) free.resolve()
    }
    const unsubscribe = subscribe(id, (line) => {
      if (line.type === "end") free.reject(new Error("The conversation left the board before its compaction finished."))
      check()
    })
    try {
      check()
      await free.promise
    } finally {
      unsubscribe()
      void waiting.close().catch(reportClose(`a message waiting on the conversation "${id}"`))
    }
    return requireRunning(id)
  }

  /** One prompt into the standing child, under the caller's gate. While a
   *  handoff is pending, `doesCarry` hands the retained history with it, once;
   *  otherwise the words go alone and the history waits for the next that
   *  carries it. */
  const promptLive = async (
    live: Running,
    input: { readonly message: string; readonly attachments?: readonly UploadedFile[]; readonly mode?: string; readonly recall: string | null },
    doesCarry: boolean,
  ): Promise<CommandOutcome> => {
    const id = live.sessionId
    if (live.handoff?.lifecycle === "sending") speakably(HANDOFF_UNCONFIRMED)
    const attachments = input.attachments === undefined || input.attachments.length === 0
      ? undefined
      : await prepareAttachments(id, input.attachments)
    if (input.recall !== null) await keepSent(live, input.recall)
    const handoff = live.handoff
    const envelope = envelopeOf(live)
    if (doesCarry && handoff?.lifecycle === "pending" && envelope !== undefined) {
      const own = new Set((input.attachments ?? []).map(file => file.id))
      const { images, reattached } = await handedImagesOf(id, own, attachments ?? [])
      const sending: ConversationHandoffRecord = { ...handoff, lifecycle: "sending" }
      await writeHandoff(live, sending)
      live.handoff = sending
      const handed = [...reattached, ...(attachments ?? [])]
      const outcome = await sendPrompt(live, {
        kind: "prompt",
        message: handoffMessageOf(live.prefix, input.message, envelope, images),
        ...(handed.length === 0 ? {} : { attachments: handed }),
        ...(input.mode === undefined ? {} : { mode: input.mode }),
      })
      if (outcome.kind === "refused") {
        /* A refusal the program provably never took (nothing written, or
           the program's own no) leaves the history still to carry: the
           lane stays open and the next message carries it. Only a refusal
           after the frames went out — a deadline, an exit — keeps it
           "sending", since the program may hold it. */
        if (outcome.untaken === true) {
          await writeHandoff(live, handoff)
          live.handoff = handoff
        }
        speakably(`The conversation refused its retained history: ${outcome.message}`)
      }
      const sent: ConversationHandoffRecord = { ...sending, lifecycle: "sent" }
      await writeHandoff(live, sent)
      live.handoff = sent
      return outcome
    }
    const outcome = await sendPrompt(live, {
      kind: "prompt",
      message: input.message,
      ...(attachments === undefined ? {} : { attachments }),
      ...(input.mode === undefined ? {} : { mode: input.mode }),
    })
    if (outcome.kind === "refused") speakably(outcome.message)
    return outcome
  }

  /** A prompt's typed words join the record's sent list and every
   *  subscriber's snapshot before the program hears them — the history is
   *  what was typed, whatever the delivery does. Runs inside the caller's
   *  gate. */
  const keepSent = async (entry: Running, words: string): Promise<void> => {
    const sent = sentAfter(entry.state.sent, words)
    if (sent === entry.state.sent) return
    await writer.writeIfChanged(
      (document) => {
        const { document: next, changed } = mapRecord(document, entry.sessionId, (session) =>
          session.run?.kind === "conversation" ? mapConversationRun(session, (run) => ({ ...run, sent })) : session,
        )
        return changed ? next : undefined
      },
      () => {
        if (running.get(entry.sessionId) !== entry) return
        entry.state = { ...entry.state, revision: entry.state.revision + 1, sent }
        broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
      },
    )
  }

  /** A prompt Tend sends, and — for a program read from its events alone
   *  (`liveHistory: "events"`), which echoes nothing back — the person's
   *  own words on the transcript as they are sent, as a user item in Tend's
   *  reading vocabulary under the request's own id: before anything the
   *  program says of them, however fast it answers. A refusal takes the
   *  words off again, since they never went. Every other program speaks
   *  the words back itself. */
  const sendPrompt = async (entry: Running, request: Extract<ConversationRequest, { kind: "prompt" }>): Promise<CommandOutcome> => {
    const echoes = entry.transport.liveHistory === "events"
    const sent = entry.client.request(request)
    if (echoes && running.get(entry.sessionId) === entry) {
      const attachments = request.attachments ?? []
      const named = attachments.filter(file => !file.mimeType.startsWith("image/")).map(file => file.name)
      const text = [request.message, ...(named.length === 0 ? [] : [`[Attached: ${named.join(", ")}]`])].filter(part => part !== "").join("\n\n")
      const parts: ConversationPart[] = [
        ...(text === "" ? [] : [{ kind: "text" as const, text }]),
        ...attachments.filter(file => file.mimeType.startsWith("image/")).map(file => ({ kind: "image" as const, mimeType: file.mimeType })),
      ]
      const item = stripHandoffEnvelope({ role: "user", parts, at: new Date(now()).toISOString() }, carriedOf(entry))
      handleDecoded(entry, { events: [{ kind: "item", item, cursor: sent.commandId }] })
    }
    const outcome = await sent.outcome
    if (outcome.kind === "refused" && echoes && running.get(entry.sessionId) === entry) {
      entry.state = withItems(entry.state, entry.state.items.filter(row => row.cursor !== sent.commandId))
      broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    }
    if (outcome.kind === "accepted") {
      const hasOldInterruption = writer.current().stations.some(station =>
        station.sessions.some(session =>
          session.id === entry.sessionId &&
          session.run?.kind === "conversation" &&
          session.run.summary.epoch === entry.epoch &&
          session.run.interruptedTurn !== undefined,
        ),
      )
      if (hasOldInterruption) {
        /* A fresh accepted turn is the person's or station's chosen next step.
         * The old interruption no longer needs its notice. Failure to clear
         * the notice cannot turn an accepted prompt into a retryable refusal:
         * replaying the prompt could repeat a tool action. */
        await writer.writeIfChanged(document => {
          const { document: next, changed } = mapRecord(document, entry.sessionId, session => {
            if (session.run?.kind !== "conversation" || session.run.summary.epoch !== entry.epoch || session.run.interruptedTurn === undefined) return session
            return mapConversationRun(session, run => {
              const { interruptedTurn: _interrupted, ...rest } = run
              return rest
            })
          })
          return changed ? next : undefined
        }).catch(error => diagnose(`[tend] the old interruption notice could not be cleared for "${entry.sessionId}":`, error))
      }
    }
    return outcome
  }

  /** Whether an accepted prompt started a turn: the program's own answer
   *  when it gives one — not when it queued the words behind the running
   *  turn or something of its own consumed them — else every prompt is
   *  taken to have started one. */
  const hasStartedTurn = (outcome: CommandOutcome): boolean =>
    outcome.kind === "accepted" && (!("disposition" in outcome) || outcome.disposition === "started")

  /** Mail delivery (§5). Committed mail is spoken into the lane by the
   *  daemon itself, never by whoever sent it: a settled agent takes it as
   *  its next turn, and one mid-turn takes it through the program's queued
   *  mode, which runs the moment that turn ends — or, when the mail asked
   *  not to wait, through its steering mode, which speaks into the turn
   *  now; a program without one takes it queued. The glance can go stale
   *  between the look and the word — a turn that started meanwhile refuses
   *  a plain prompt — so a refusal retries through the queued mode.
   *
   *  It refuses rather than swallows: a child that is not standing, one
   *  busy with an operation that takes no words, or a program that
   *  declares no queued mode while a turn runs leaves the message
   *  undelivered, and mail-delivery.ts keeps its watermark back and speaks
   *  it again on a later commit. */
  const deliverMail = (id: string, message: string, delivery: MessageDelivery = "queue"): Promise<void> =>
    withGateNow(id, async () => {
    const entry = requireRunning(id)
    if (entry.handoff !== undefined && entry.handoff.lifecycle !== "sent") {
      speakably("The conversation's retained history has not been delivered to its program yet; send a message from the composer first.")
    }
    if (switching.has(id)) {
      speakably("The conversation's program is being switched; wait for it to settle before sending mail.")
    }
    if (governing.has(id)) speakably(HANDOFF_UNDER_WAY)
    const queued = (entry.transport.modes ?? []).find(mode => mode.queued === true)
    const steering = delivery === "queue" ? undefined : steeringModeOf(entry.transport)
    const midTurn = steering ?? queued
    let refusal: string | undefined
    if (entry.state.status !== "running") {
      const outcome = await sendPrompt(entry, { kind: "prompt", message })
      if (outcome.kind === "accepted") {
        if (hasStartedTurn(outcome)) entry.lastPrompt = { message }
        return
      }
      refusal = outcome.message
    }
    if (midTurn === undefined) speakably(refusal ?? "The conversation is mid-turn and its program declares no queued delivery mode.")
    const outcome = await sendPrompt(entry, { kind: "prompt", message, mode: midTurn.id })
    if (outcome.kind === "refused") speakably(outcome.message)
    if (hasStartedTurn(outcome)) entry.lastPrompt = { message }
    })

  const transportOf = (id: string): ConversationTransport | undefined => {
    const entry = running.get(id)
    if (entry !== undefined) return entry.transport
    const run = findLive(writer.current(), id)?.run
    if (run?.kind !== "conversation") return undefined
    return transportsById.get(run.program)
  }

  const canSteer = (id: string): boolean => {
    const transport = transportOf(id)
    return transport !== undefined && steeringModeOf(transport) !== undefined
  }

  const draft = async (id: string, nextDraft: string): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      if (
        new TextEncoder().encode(nextDraft).byteLength >
        CONVERSATION_DRAFT_MAX_BYTES
      ) {
        speakably(
          `A conversation draft may be at most ${CONVERSATION_DRAFT_MAX_BYTES} UTF-8 bytes.`,
        )
      }
      await writer.writeIfChanged(
        (document) => {
          const { document: next, changed } = mapRecord(
            document,
            id,
            (session) => {
              if (session.run?.kind !== "conversation") return session
              if ((session.run.draft ?? "") === nextDraft) return session
              return mapConversationRun(session, (run) => {
                const { draft: _standing, ...rest } = run
                return nextDraft === "" ? rest : { ...rest, draft: nextDraft }
              })
            },
          )
          return changed ? next : undefined
        },
        () => {
          const live = running.get(id)
          if (live === undefined) return
          live.state = { ...live.state, revision: live.state.revision + 1, draft: nextDraft }
          broadcast(id, { type: "snapshot", state: live.state })
        },
      )
    })

  /** The durable launch a switch or a fork moves a conversation onto: the
   *  configured shape, whatever the record wore. A configured record keeps
   *  its authored `cwd` and `env` exactly. A legacy raw record (every
   *  conversation an older daemon wrote) keeps its `cwd` verbatim and its
   *  recorded environment minus exactly what its own program derives today
   *  with the same value — asked of the program itself, so no provider's
   *  name enters the host. Its argv is never carried: the next program
   *  derives its own. With no source program at hand, authored and derived
   *  values cannot be told apart, so the environment is kept whole and the
   *  carry says so. */
  const configuredLaunchOf = (
    id: string,
    session: SessionRecord,
    run: ConversationRun,
    source: AgentProgram | undefined,
    inherited: Readonly<Record<string, string>>,
  ): { launch: ConfiguredAgentLaunchRecord; kept: boolean } => {
    const recorded = session.launch
    const base: ConfiguredAgentLaunchRecord = {
      kind: "configured-agent",
      ...(recorded.cwd === undefined ? {} : { cwd: recorded.cwd }),
      ...(isConfiguredAgentLaunch(recorded) && recorded.skills !== undefined ? { skills: recorded.skills } : {}),
    }
    const env = recorded.env
    if (isConfiguredAgentLaunch(recorded) || env === undefined || Object.keys(env).length === 0) {
      return { launch: env === undefined ? base : { ...base, env: { ...env } }, kept: false }
    }
    const whole = { launch: { ...base, env: { ...env } }, kept: true }
    if (source === undefined || source.id !== run.program) return whole
    let derived: Readonly<Record<string, string>> | undefined
    try {
      const skills = launchSkillsOf(run.stateDir ?? stateDirOf(id), run.skills ?? Object.keys(source.skills ?? {}), base.skills)
      derived = source.command({
        stateDir: run.stateDir ?? stateDirOf(id),
        files: launchFilePaths(conversationsDirectory, id, run.files),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
        environment: launchEnvironment(inherited, env),
        ...(skills === undefined ? {} : { skills }),
      }).env
    } catch {
      return whole
    }
    const authored = Object.fromEntries(Object.entries(env).filter(([name, value]) => derived?.[name] !== value))
    return { launch: Object.keys(authored).length === 0 ? base : { ...base, env: authored }, kept: false }
  }

  /** A resting record's canonical history, read whole from the program's own
   *  file with any carried history in front of it — or `inside`, when the
   *  history lives only inside the program: its transport keeps no file
   *  Tend reads, no transport for it has been seen, or the record has run
   *  (it carries a resume) and still names no file. A read that refuses
   *  throws its own sentence; nothing reads as empty that is not. */
  const restingHistoryOf = async (
    run: ConversationRun,
    program: AgentProgram | undefined,
  ): Promise<
    | { readonly kind: "rows"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }
    | { readonly kind: "inside" }
  > => {
    const transport = program !== undefined && program.id === run.program ? program.transport : transportsById.get(run.program)
    if (transport === undefined || transport.liveHistory === "events" || transport.transcript === undefined) return { kind: "inside" }
    /* A carry's read: past the transcript's bounds it keeps the most recent
       rows and says what it let go, never a refusal and never a partial
       passed off as whole. */
    const native = await readRestingHistory(run, transport, { tail: true })
    if (native.kind === "absent" && run.resume !== undefined) return { kind: "inside" }
    const prefix = await readCarried(run.stateDir, run.handoff)
    const rows = canonicalRows(prefix, native.kind === "rows" ? native.rows : [], envelopeFor(run.stateDir, run.handoff))
    return native.kind === "rows" && native.unread !== undefined ? { kind: "rows", rows, unread: native.unread } : { kind: "rows", rows }
  }

  const fork = async (
    id: string,
    cursor: string,
    options?: ProgramAtHand,
  ): Promise<ConversationForkAnswer> => {
    const inherited = captureInherited()
    return withGate(id, async () => {
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const run = found.session.run
      const program = options?.program
      if (program === undefined) {
        speakably(`The program "${run.program}" for "${id}" is not at hand; load its station/adapter to fork.`)
      }
      if (run.stateDir !== undefined) await readPinnedSkills(skillStateDir(run.stateDir), run.skills)
      const ownSkills = isConfiguredAgentLaunch(found.session.launch)
        ? await readPinnedSkills(skillStateDir(run.stateDir ?? stateDirOf(id)), found.session.launch.skills)
        : undefined
      const entry = running.get(id)
      if (entry !== undefined && (entry.state.status === "running" || entry.state.busy !== null || entry.state.pendingRequests.length > 0)) {
        speakably("Wait for the current run to settle before forking it.")
      }
      /* A move commits through its own writer write, not this session's
         gate, so the source captured above can change under the fork. Judge
         it again after the history read and again inside the target's own
         record commit — a moved owner, a replaced incarnation, a revive or a
         rest, a dead record or a child that left refuses. The target's
         existing spawn cleanup removes only what it prepared; the source is
         untouched, standing or resting. */
      const sourceEpoch = run.summary.epoch
      const wasAlive = found.session.alive
      const assertSourceCurrent = (): void => {
        const current = requireConversation(id)
        const currentRun = current.session.run
        if (
          current.stationId !== found.stationId ||
          current.session.alive !== wasAlive ||
          currentRun?.kind !== "conversation" ||
          currentRun.summary.epoch !== sourceEpoch ||
          running.get(id) !== entry
        ) {
          speakably(`The session "${id}" changed while it was being forked; the conversation was not forked.`)
        }
      }
      let items: ConversationRow[]
      let unread: UnreadHistory | undefined
      if (entry !== undefined) {
        const read = await readHistory(entry, undefined, true)
        assertSourceCurrent()
        if (read.kind !== "complete") {
          speakably("The conversation's history could not be fully re-read; the conversation was not forked.")
        }
        items = canonicalRows(entry.prefix, read.rows, envelopeOf(entry))
        unread = read.unread
      } else {
        /* A resting source forks from its resting read, and stays resting:
           a fork never modifies its source, so one whose history lives only
           inside its program is revived by the person, not by the fork. */
        const resting = await restingHistoryOf(run, program).catch((error: unknown) => {
          speakably(`The conversation's history could not be read whole (${messageOf(error)}); the conversation was not forked.`)
        })
        assertSourceCurrent()
        if (resting.kind === "inside") {
          speakably(`The conversation "${id}" keeps its history inside its program; revive it to fork.`)
        }
        items = resting.rows
        unread = resting.unread
      }
      const selectedIndex = items.findIndex(row => row.cursor === cursor && row.item.role === "user")
      if (selectedIndex === -1) {
        speakably(`The cursor "${cursor}" is not a message of this conversation to branch before.`)
      }
      const text = textOfItem(items[selectedIndex]!.item)
      const { launch, kept } = configuredLaunchOf(id, found.session, run, program, inherited)
      /* The source's kept images the branch holds: when they match the
         images its whole history holds one for one, the ones before the
         selected line; otherwise every one, since which is which cannot be
         told. The branch claims them, so they outlive the source. */
      const sourceImages = await heldImagesOf(id)
      const userImages = (rows: readonly ConversationRow[]): number =>
        rows.reduce((count, row) => count + (row.item.role === "user" ? row.item.parts.filter(part => part.kind === "image").length : 0), 0)
      const branchImages = sourceImages.length === userImages(items)
        ? sourceImages.slice(0, userImages(items.slice(0, selectedIndex)))
        : sourceImages
      const created = await spawnInto(found.stationId, {
        displayName: `${found.session.displayName} (fork)`,
        program,
        draft: text,
        /* A branch of the same program opens on the model and effort the
           source's glance last read, from its first paint — until its own
           describe, from which only what its launch names is on the line
           (a launch without a model or an effort then shows none until the
           init). A branch into another program keeps nothing: its facts
           are that program's to name. */
        ...(program.id === run.program ? { kept: keptFactsOf(run.summary) } : {}),
        handoff: {
          from: run.program,
          history: prefixRowsOf(items.slice(0, selectedIndex)),
          note: { to: program.label ?? program.id, kept, held: branchImages.length, ...(unread === undefined ? {} : { unread: { kind: "past-bounds" as const, ...unread } }) },
        },
        ...(launch.cwd === undefined ? {} : { cwd: launch.cwd }),
        ...(launch.env === undefined ? {} : { env: launch.env }),
        ...(ownSkills === undefined ? {} : { skills: ownSkills.sources }),
        guard: assertSourceCurrent,
      })
      for (const { file } of branchImages) {
        await machineFiles.claim(created.id, file).catch((error: unknown) => {
          diagnose(`[tend] a fork could not keep the image "${file.name}" for "${created.id}":`, messageOf(error))
        })
      }
      return { cancelled: false, text, id: created.id }
    })
  }

  const removeTargetResource = async (targetDir: string): Promise<unknown[]> => {
    const settled = await Promise.allSettled([rm(targetDir, { recursive: true, force: true })])
    return settled.flatMap((outcome) => outcome.status === "rejected" ? [outcome.reason] : [])
  }

  /** A switch's target program shares the conversation's launch-file
   *  directory with its source, so its sources are written beside the
   *  source's content-hashed ones rather than preparing the directory
   *  again. Nothing the source wrote is removed. */
  const prepareSwitchLaunchFiles = async (
    id: string,
    sources: Readonly<Record<string, string>> | undefined,
  ): Promise<{ files: Readonly<Record<string, string>>; manifest: Readonly<Record<string, string>> }> => {
    /* The same refusal `prepareLaunchFiles` makes, before any directory or
       file write: an object of at most 16 simple filenames whose UTF-8
       sources total at most 256 KiB. A refusal leaves the source's own
       prepared files untouched. */
    if (sources !== undefined && (typeof sources !== "object" || sources === null || Array.isArray(sources))) throw switchLaunchFilesRefusal()
    const entries = Object.entries(sources ?? {})
    if (entries.length > 16 || entries.some(([name, text]) => !SWITCH_LAUNCH_FILENAME.test(name) || typeof text !== "string") ||
      entries.reduce((bytes, [, text]) => bytes + Buffer.byteLength(text), 0) > 256 * 1024) throw switchLaunchFilesRefusal()
    if (entries.length === 0) return { files: {}, manifest: {} }
    const directory = join(conversationsDirectory, `${id}.launch-files`)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const files: Record<string, string> = {}
    const manifest: Record<string, string> = {}
    for (const [name, source] of entries) {
      const hash = createHash("sha256").update(source).digest("hex")
      const path = join(directory, `${hash}-${name}`)
      await writeOwnerFile(path, source, 0o600)
      files[name] = path
      manifest[name] = hash
    }
    return { files, manifest }
  }

  const relaunch = async (
    id: string,
    program: AgentProgram,
    options?: RelaunchOptions,
  ): Promise<boolean> => {
    /* The environment and the daemon's own directory, captured before the
       gate's first await: the target's launch and a source revive both run
       on this one snapshot. */
    const inherited = captureInherited()
    const ambientCwd = captureAmbientCwd()
    switching.add(id)
    try {
      return await withGate(id, async () => {
      if (!scope.accepting) speakably("The daemon is stopping.")
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const standingAccount = accountNamed(found.session.run.configured?.account)
      const isSameProgram = found.session.run.program === program.id
      const account = options?.account === undefined && isSameProgram ? standingAccount : accountNamed(options?.account)
      const launchConfigured: ConversationConfigured = {
        ...(options?.targetModel === undefined ? {} : { model: modelOfValue(options.targetModel.value) }),
        ...(options?.effort === undefined ? {} : { thinkingLevel: options.effort }),
        ...(account === undefined ? {} : { account }),
      }
      const wear = wearOf(launchConfigured)
      const isStandingAccount = account === standingAccount
      const isWearing = Object.keys(wear).length > 0
      if (isSameProgram && isStandingAccount && !isWearing) return false
      const base = accountBaseOf(inherited, program.id, launchConfigured)
      const transport = expectConversationTransport(program.transport, `The agent program "${program.id}"`)
      remember(program)
      const source = options?.source !== undefined && options.source.id === found.session.run.program ? options.source : undefined
      remember(source)
      let entry = running.get(id)
      if (entry !== undefined && (entry.state.status !== "idle" || entry.state.busy !== null || entry.state.pendingRequests.length > 0)) {
        speakably("Wait for the conversation to settle before switching its program.")
      }
      if (ambientCwd.kind === "unavailable") throw ambientCwd.failure
      /* The launch keeps its authored cwd verbatim across the migration, so
         the directory is resolved once, before anything is read or stood. */
      const actualCwd = await canonicalLaunchCwd(ambientCwd.cwd, found.session.launch.cwd)
      await verifyLaunchFiles(conversationsDirectory, id, found.session.run.files)
      if (found.session.run.stateDir !== undefined) await readPinnedSkills(skillStateDir(found.session.run.stateDir), found.session.run.skills)
      const carriedSkills = isConfiguredAgentLaunch(found.session.launch)
        ? await readPinnedSkills(skillStateDir(found.session.run.stateDir ?? stateDirOf(id)), found.session.launch.skills)
        : undefined
      conversationSkillsOf(carriedSkills?.sources ?? {}, program.skills)
      /* The target must be on this machine before anything is read, revived
         or stood: its launch is derived as the availability read derives it
         (named files unprepared) and its executable looked up. */
      const targetLaunch = (() => {
        /* A launch that cannot be derived here is refused below, in its own
           words, where the target's files are prepared and checked. */
        try {
          const targetFiles = launchFilePaths(conversationsDirectory, id, launchFileManifest(program.files))
          const stateDir = found.session.run.stateDir ?? stateDirOf(id)
          const skills = launchSkillsOf(stateDir, Object.keys(program.skills ?? {}), carriedSkills?.manifest)
          return program.command({
            stateDir,
            ...(targetFiles === undefined ? {} : { files: targetFiles }),
            environment: launchEnvironment(base, found.session.launch.env),
            wear,
            ...(skills === undefined ? {} : { skills }),
          })
        } catch { return undefined }
      })()
      if (targetLaunch !== undefined) {
        await requireInstalled(program, targetLaunch.executable, lookupPathOf(found.session.launch.env, targetLaunch.env, base), actualCwd)
      }
      /* The source's whole history: through the standing child; at rest,
         from the program's own file; and when it lives only inside the
         program — no file Tend reads, or one the program never left for a
         record that has run — by reviving the source first, so a history
         is never carried as empty. A history past what one read admits
         carries its most recent rows, and a revive that fails carries what
         Tend itself holds; either way the note says what was not carried
         and where all of it still is, and the switch is not refused (C1). */
      let history: ConversationRow[] | undefined
      let unread: HandoffUnread | undefined
      /* A model choice may still be refused by the target after it starts.
         A source whose history lives only inside its program would need a
         durable revive merely to inspect that history. Keep the resting
         source whole until the person revives it deliberately; a file-backed
         source can be read without changing its lifecycle. */
      const restingForModel = options?.targetModel !== undefined && entry === undefined
        ? await restingHistoryOf(found.session.run, source).catch((error: unknown) => {
            speakably(`The conversation's history could not be read whole (${messageOf(error)}); the program was not switched.`)
          })
        : undefined
      if (restingForModel?.kind === "inside") {
        speakably("Revive this conversation before choosing a model on another program; its history lives inside the current program.")
      }
      if (entry === undefined) {
        const resting = restingForModel ?? await restingHistoryOf(found.session.run, source).catch((error: unknown) => {
          speakably(`The conversation's history could not be read whole (${messageOf(error)}); the program was not switched.`)
        })
        if (resting.kind === "rows") {
          history = resting.rows
          if (resting.unread !== undefined) unread = { kind: "past-bounds", ...resting.unread }
        } else {
          /* A source that cannot stand again — its program cannot load the
             session (gone, or held by another client), or is not at hand —
             does not strand the conversation: the switch carries what Tend
             itself holds (an earlier carry's rows) and the note says, in the
             program's own words, what could not be loaded and where all of
             it still is. The source's session is named, never touched. */
          const record = found.session.run
          const notLoaded = (reason: string): HandoffUnread => ({
            kind: "not-loaded",
            from: source?.label ?? record.program,
            reason,
            where: record.resume === undefined
              ? `${source?.label ?? record.program}'s own store`
              : `${source?.label ?? record.program}'s own store, under its session ${JSON.stringify(record.resume)}`,
          })
          const revived = await reviveHeld(id, source === undefined ? undefined : { program: source }, inherited, ambientCwd)
            .then(() => undefined, (error: unknown) => messageOf(error))
          entry = running.get(id)
          if (revived !== undefined || entry === undefined) {
            if (entry !== undefined) speakably(`The conversation "${id}" changed while its history was being loaded; the program was not switched.`)
            const carried = await readCarried(record.stateDir, record.handoff).catch((error: unknown) => {
              speakably(`The conversation's carried history could not be read back (${messageOf(error)}); the program was not switched.`)
            })
            history = canonicalRows(carried, [], undefined)
            unread = notLoaded(revived ?? "it did not stand again")
          } else if (entry.state.status !== "idle" || entry.state.busy !== null || entry.state.pendingRequests.length > 0) {
            /* A revived source that came back asking or busy is judged like
               a standing one: the switch cancels nothing. */
            speakably("Wait for the conversation to settle before switching its program.")
          }
        }
      }
      if (entry !== undefined) {
        const read = await readHistory(entry, undefined, true)
        if (read.kind !== "complete") {
          speakably("The conversation's history could not be fully re-read; the program was not switched.")
        }
        history = canonicalRows(entry.prefix, read.rows, envelopeOf(entry))
        if (read.unread !== undefined) unread = { kind: "past-bounds", ...read.unread }
      }
      /* What the switch was judged on: the record as it stands now, after
         any source revive. The commit refuses a record that moved from it. */
      const judged = requireConversation(id)
      if (judged.session.run?.kind !== "conversation") speakably(`The session "${id}" is not a conversation.`)
      const run = judged.session.run
      const judgedLaunch = JSON.stringify(judged.session.launch)
      const judgedAlive = judged.session.alive
      const standing = entry
      const { launch: previousLaunch, kept } = configuredLaunchOf(id, judged.session, run, source, inherited)
      if (run.stateDir !== undefined) await readPinnedSkills(skillStateDir(run.stateDir), run.skills)
      const pinnedConversation = await readPinnedSkills(skillStateDir(run.stateDir ?? stateDirOf(id)), previousLaunch.skills)
      const carriedSources = conversationSkillsOf(pinnedConversation.sources, program.skills)
      const configuredLaunch: ConfiguredAgentLaunchRecord = { ...previousLaunch, skills: pinnedConversation.manifest }
      const epoch = run.summary.epoch + 1
      const token = mintToken()
      /* The target directory's name is minted only from daemon-owned values —
         the session id and a fresh nonce — never the program id, which is an
         opaque string that may carry a separator or `..` and would otherwise
         nest the directory or escape the conversation store. */
      const targetDir = join(conversationsDirectory, `${id}-${handoffNonce(randomId()).slice(0, 12)}`)
      /* The carried rows: the whole canonical history within the transcript's
         own bounds, each image where it stood, ended by Tend's
         note of what moved and what the carry did. */
      const held = (await heldImagesOf(id)).length
      const switchedAt = new Date(now()).toISOString()
      const carriedWearing = (worn: AgentWear) => carriedRowsOf(
        prefixRowsOf(history ?? []),
        {
          switched: {
            from: source?.label ?? run.program,
            faces: switchFacesOf(run, program, worn),
            ...(options?.reason === undefined ? {} : { reason: options.reason }),
            ...(account === undefined ? {} : { account }),
          },
          to: program.label ?? program.id,
          kept,
          held,
          ...(unread === undefined ? {} : { unread }),
        },
        join(targetDir, HANDOFF_HISTORY_FILE),
        switchedAt,
      )
      let carried = carriedWearing(wear)
      let target: Running | undefined
      let planned: {
        handoff: ConversationHandoffRecord
        nextRun: ConversationRunRecord
        /** Retired places past the record's bound: removed once it commits. */
        overflow: readonly string[]
      } | undefined
      const cleanup: unknown[] = []
      const abandonTarget = async (): Promise<void> => {
        if (target !== undefined) {
          try { await takeChild(target) } catch (error) { cleanup.push(error) }
        }
        cleanup.push(...(await removeTargetResource(targetDir)))
      }
      const provisional: Provisional = { committed: false, failure: undefined }
      try {
        const prepared = await prepareSwitchLaunchFiles(id, program.files)
        await mkdir(targetDir, { mode: 0o700 })
        let prefixFile = await writeHandoffFiles(targetDir, carried.rows, carried.whole)
        const authored = configuredLaunch.env
        /* The target program's skills are pinned to its run; the
           conversation's own come along. */
        const targetSkills = await writeSkills(targetDir, program.skills)
        const ownSkills = await writeSkills(targetDir, carriedSources)
        const skills = launchSkillsOf(targetDir, targetSkills, ownSkills)
        const environment = launchEnvironment(base, authored)
        const launch = program.command({ stateDir: targetDir, files: prepared.files, environment, wear, ...(skills === undefined ? {} : { skills }) })
        const childEnv = effectiveEnv(base, launch.env, authored, token)
        const access = await captureAccess(program, {
          stateDir: targetDir,
          cwd: actualCwd,
          environment: childEnv,
          epoch,
        })
        const live = await standUpChild({
          sessionId: id,
          epoch,
          token,
          draft: run.draft ?? "",
          ...(run.sent === undefined ? {} : { sent: run.sent }),
          transport,
          resume: undefined,
          executable: launch.executable,
          args: launch.args,
          cwd: actualCwd,
          env: childEnv,
          stateDir: targetDir,
          skills,
          prefix: carried.rows,
        })
        target = live
        watchProvisional(live, provisional)
        const provisionalRun: ConversationRun = {
          kind: "conversation",
          program: program.id,
          stateDir: targetDir,
          ...(access === undefined ? {} : { transcriptAccess: access }),
          summary: { ...run.summary, epoch },
        }
        let failure: unknown = provisional.failure
        let probe: HistoryRead = { kind: "incomplete" }
        try {
          probe = await readHistory(live, provisionalRun)
          if (probe.kind === "complete") await refreshFacts(live)
        } catch (error) {
          failure = failure ?? error
        }
        /* A combined program/model gesture is dressed on the hidden target
           child before the one record swap. Its own exact option list and
           configure verdict are authoritative; the source program and model
           remain on the record if either refuses. */
        if (failure === undefined && probe.kind === "complete" && options?.targetModel !== undefined) {
          const value = options.targetModel.value
          const model = settingOf(live.state.program, RESERVED_SETTINGS.model)
          if (model?.kind !== "choice" || !model.options.some(option => option.value === value)) {
            speakably(`The target program does not offer model "${value}".`)
          }
          await request(live, { kind: "configure", setting: RESERVED_SETTINGS.model, value })
          await request(live, { kind: "describe" })
          const confirmed = settingOf(live.state.program, RESERVED_SETTINGS.model)
          if (confirmed?.kind !== "choice" || confirmed.value !== value) {
            speakably(`The target program did not confirm model "${value}".`)
          }
        }
        const wornEffort = settingOf(live.state.program, RESERVED_SETTINGS.effort) === undefined ? undefined : options?.effort
        const { thinkingLevel: _unworn, ...unworn } = launchConfigured
        const configured = wornEffort === undefined ? unworn : launchConfigured
        if (failure === undefined && probe.kind === "complete" && wornEffort !== undefined) {
          await request(live, { kind: "configure", setting: RESERVED_SETTINGS.effort, value: wornEffort })
        }
        const didTargetLeave = provisional.failure !== undefined
        const hasTargetAsked = live.state.pendingRequests.length > 0
        const isTargetBusy = live.state.busy !== null
        if (failure !== undefined || probe.kind !== "complete" || didTargetLeave || hasTargetAsked || isTargetBusy) {
          throw failure ?? provisional.failure ?? new Error("The new program's history could not be read.")
        }
        if (wornEffort === undefined && wear.effort !== undefined) {
          carried = carriedWearing(wearOf(configured))
          prefixFile = await writeHandoffFiles(targetDir, carried.rows, carried.whole)
          live.prefix = carried.rows
        }
        live.state = withItems(live.state, canonicalRows(carried.rows, probe.rows, undefined))
        const {
          configured: _cleared,
          resume: _retired,
          handoff: _retiredHandoff,
          files: _retiredFiles,
          stateDir: _retiredDir,
          sessionFile: _retiredFile,
          transcriptAccess: _retiredAccess,
          restedByDaemon: _retiredRest,
          retired: _earlierRetired,
          programLabel: _retiredLabel,
          programIcon: _retiredIcon,
          fallbackFrom: _earlierFallback,
          ...restRun
        } = run
        const handoff: ConversationHandoffRecord = { lifecycle: "pending", from: run.program, nonce: handoffNonce(randomId()), prefix: prefixFile }
        const isHome = run.fallbackFrom !== undefined && isSameAccount(run.fallbackFrom.choice, { program: program.id, ...(account === undefined ? {} : { account }) })
        const fallbackFrom = options?.fallbackFrom ?? (isHome ? undefined : run.fallbackFrom)
        /* The source's own place in Tend's store is retired with it: kept
           while the conversation stands, removed with it (A16). */
        const source = run.stateDir ?? run.sessionFile
        const allRetired = [...(run.retired ?? []), ...(source !== undefined && isDirectlyInside(source, conversationsDirectory) ? [source] : [])]
        const retired = allRetired.slice(-CONVERSATION_RETIRED_MAX)
        const nextRun: ConversationRunRecord = {
          ...restRun,
          program: program.id,
          ...(Object.keys(configured).length === 0 ? {} : { configured }),
          ...programFaceOf(program),
          stateDir: targetDir,
          ...(retired.length === 0 ? {} : { retired }),
          ...(Object.keys(prepared.manifest).length ? { files: prepared.manifest } : {}),
          skills: targetSkills,
          ...(access === undefined ? {} : { transcriptAccess: access }),
          ...(live.resume === undefined ? {} : { resume: live.resume }),
          handoff,
          ...(fallbackFrom === undefined ? {} : { fallbackFrom }),
          summary: summarizeConversation(live.state),
        }
        planned = { handoff, nextRun, overflow: allRetired.slice(0, allRetired.length - retired.length) }
      } catch (error) {
        await abandonTarget()
        if (cleanup.length > 0) throw new AggregateError([error, ...cleanup], "Program switch startup and cleanup failed.")
        throw error
      }
      const adopted = target!
      const plan = planned!
      try {
        await writer.write((document) => {
          const owner = requireConversation(id, document)
          if (owner.stationId !== found.stationId) speakably(`The session "${id}" moved to another station mid-switch.`)
          options?.guard?.(owner.session, owner.stationId)
          const { document: next, changed } = mapRecord(document, id, (session) => {
            /* The record must be the one the switch was judged on: the same
               incarnation, standing or resting as it was, its launch byte
               for byte. The committed record wears the configured launch and
               stands on the target — a resting conversation wakes on it. */
            if (
              session.run?.kind !== "conversation" ||
              session.run.summary.epoch !== run.summary.epoch ||
              session.alive !== judgedAlive ||
              JSON.stringify(session.launch) !== judgedLaunch ||
              running.get(id) !== standing
            ) {
              speakably(`The session "${id}" changed mid-switch.`)
            }
            return { ...session, alive: true, token, launch: configuredLaunch, run: { ...plan.nextRun, stateDir: targetDir } }
          })
          if (!changed) speakably(`The session "${id}" left the board mid-switch.`)
          return next
        })
      } catch (error) {
        if (error instanceof OwnerFileCommitUncertainError) {
          diagnose(`[tend] the program switch for "${id}" may or may not have committed; it is fenced.`, error)
          running.delete(id)
          const failures: unknown[] = []
          if (standing !== undefined) {
            try { await takeChild(standing) } catch (cleanupError) { failures.push(cleanupError) }
          }
          try { await takeChild(adopted) } catch (cleanupError) { failures.push(cleanupError) }
          const refusal = new Error("The conversation's program switch could not be confirmed; switch again explicitly before sending.")
          if (failures.length > 0) throw new AggregateError([refusal, ...failures], "Program switch fencing did not finish.")
          throw refusal
        }
        const failures: unknown[] = []
        try { await takeChild(adopted) } catch (cleanupError) { failures.push(cleanupError) }
        failures.push(...(await removeTargetResource(targetDir)))
        if (failures.length > 0) throw new AggregateError([error, ...failures], "Program switch commit and cleanup failed.")
        throw error
      }
      provisional.committed = true
      for (const failure of await removeRetiredAll(plan.overflow, conversationsDirectory)) {
        diagnose(`[tend] an old program directory of "${id}" past the retired bound could not be removed:`, messageOf(failure))
      }
      adopted.prefix = carried.rows
      adopted.handoff = plan.handoff
      running.delete(id)
      running.set(id, adopted)
      watchExit(adopted)
      armReturn(adopted)
      broadcast(id, { type: "hello", epoch })
      broadcast(id, { type: "snapshot", state: adopted.state })
      if (standing !== undefined) {
        try {
          await takeChild(standing)
        } catch (error) {
          diagnose(`[tend] the retired program child for "${id}" did not close cleanly after the switch:`, messageOf(error))
        }
      }
      return true
      })
    } finally {
      switching.delete(id)
    }
  }

  const relaunchOnly = async (id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void> => {
    await relaunch(id, program, options)
  }

  /** The exhaustion ledger as the fallback ladder reads it. */
  const ledgerOf = (accounts: ConversationPolicy["accounts"]): ExhaustionLedger => {
    const at = new Date(now())
    return {
      at: at.getTime(),
      marks: accounts.exhaustedAt(at).map(entry => {
        const account = accountNamed(entry.account)
        return { program: entry.program, until: entry.until, ...(account === undefined ? {} : { account }) }
      }),
    }
  }

  /** What a record runs on, as the ladder names a choice. */
  const choiceOfRun = (run: ConversationRunRecord): AgentChoice => {
    const configured = run.configured ?? {}
    const account = accountNamed(configured.account)
    return {
      program: run.program,
      ...(configured.model === undefined ? {} : { model: configured.model }),
      ...(configured.thinkingLevel === undefined ? {} : { effort: configured.thinkingLevel }),
      ...(account === undefined ? {} : { account }),
    }
  }

  const noteOn = (id: string, text: string): void => {
    const entry = running.get(id)
    if (entry === undefined) return
    entry.state = withSystemNote(entry.state, text)
    broadcast(id, { type: "snapshot", state: entry.state })
  }

  /** Runs `work` on a conversation and waits for the program's next settle
   *  after it, whenever the program acknowledged it. A child that leaves
   *  first, or a daemon that stops, refuses it. */
  const untilSettled = async (id: string, work: () => Promise<void>): Promise<void> => {
    const settled = Promise.withResolvers<void>()
    void settled.promise.catch(() => undefined)
    const waiting = scope.child(() => { settled.reject(new Error("The daemon is stopping.")) })
    const unsubscribe = subscribe(id, (line) => {
      if (line.type === "end") settled.reject(new Error("The conversation left the board before its turn settled."))
      if (line.type !== "progress") return
      if (line.event.kind === "settled") settled.resolve()
      if (line.event.kind === "exited") settled.reject(new Error("The agent program exited before its turn settled."))
    })
    try {
      await work()
      await settled.promise
    } finally {
      unsubscribe()
      void waiting.close().catch(reportClose(`a handoff turn on the conversation "${id}"`))
    }
  }

  /** One prompt as a handoff speaks it, answered with the agent's reply once
   *  the turn settles. */
  const replyTo = async (id: string, prompt: HandoffPrompt, doesCarry: boolean): Promise<string> => {
    await untilSettled(id, () => withGate(id, async () => { await promptLive(requireRunning(id), { ...prompt, recall: null }, doesCarry) }))
    return lastReplyOf(requireRunning(id).state.items)
  }

  /** The carried conversation's fill, as the glance reads it. */
  const contextFillOf = (state: ConversationState): { contextPercent?: number } => {
    const contextPercent = contextPercentOf(state.chips)
    return contextPercent === undefined ? {} : { contextPercent }
  }

  /** The fallback Settings › Agents wrote; none is no fallback. */
  const fallbackOf = (): AgentFallback | undefined => writer.current().agents?.fallback

  const warnedPrefixOf = (choice: AgentChoice): string => `${choice.program}\u0000${choice.account ?? ""}\u0000`

  const conversationRunOf = (id: string): ConversationRunRecord | undefined => {
    const run = writer.current().stations.flatMap(station => station.sessions).find(session => session.id === id)?.run
    return run?.kind === "conversation" ? run : undefined
  }

  /** A turn that heard no limit clears the warnings of the program and
   *  account it ran on. */
  const clearWarnings = (id: string): void => {
    const run = conversationRunOf(id)
    const warned = warnedWindows.get(id)
    if (run === undefined || warned === undefined) return
    const prefix = warnedPrefixOf(choiceOfRun(run))
    const cleared = [...warned].filter(key => key.startsWith(prefix))
    cleared.forEach(key => warned.delete(key))
    if (cleared.length > 0) movedOnWarning.delete(id)
  }

  /** Hand a heard usage limit to the policy, after the turn it arrived in
   *  has been read back; a turn that heard none is an idle moment a
   *  conversation a fallback moved may go back at. */
  const actOnLimit = (entry: Running, after: Promise<void>): void => {
    const limit = entry.heardLimit
    if (limit === undefined && entry.state.limit === undefined) clearWarnings(entry.sessionId)
    if (policy === undefined) return
    if (limit === undefined) {
      if (conversationRunOf(entry.sessionId)?.fallbackFrom === undefined) return
      report(operations, async () => {
        await after
        await returnWhenDue(policy, entry, false)
      }, `[tend] the conversation "${entry.sessionId}" could not go back to the agent it came from:`)
      return
    }
    const isTurnRefused = entry.isTurnRefused === true
    entry.heardLimit = undefined
    entry.isTurnRefused = undefined
    report(operations, async () => {
      await after
      await governLimit(policy, entry, limit, isTurnRefused)
    }, `[tend] the usage limit of "${entry.sessionId}" could not be acted on:`)
  }

  /** The move a limit, or its reset, decided: the configured handoff
   *  strategy decides how the target starts. Answers whether the target
   *  stood. */
  const handOffOnLimit = async (agentPolicy: ConversationPolicy, entry: Running, move: {
    readonly stationId: string
    readonly run: ConversationRunRecord
    readonly target: AgentChoice
    readonly limit: UsageLimit
    readonly reason: string
    readonly failedPrompt?: HandoffPrompt
    readonly fallbackFrom?: ConversationFallbackFrom
    readonly isReturning: boolean
    readonly rules: FallbackRules
  }): Promise<boolean> => {
    const id = entry.sessionId
    const { run, target, limit } = move
    const current = choiceOfRun(run)
    const label = programLabelOf(run)
    const agents = writer.current().agents
    const named = handoffStrategyOf(agents?.handoff, agentPolicy.strategies())
    const movedBecause = named === undefined
      ? `${move.reason} (the handoff strategy "${agents?.handoff ?? ""}" is not supplied by any running station, so compactOnTarget hands the conversation over instead)`
      : move.reason
    if (named === undefined) noteOn(id, movedBecause)
    const strategy = named ?? compactOnTarget
    const targetProgram = agentPolicy.programOf(move.stationId, target.program)!
    const sourceProgram = agentPolicy.programOf(move.stationId, run.program)
    const sourceDir = run.stateDir ?? stateDirOf(id)
    let hasStood = false
    const stand = async (): Promise<void> => {
      if (hasStood) return
      const hasMoved = await relaunch(id, targetProgram, {
        ...(sourceProgram === undefined ? {} : { source: sourceProgram }),
        ...(target.model === undefined ? {} : { targetModel: { value: modelValueOf(target.model) } }),
        ...(target.effort === undefined ? {} : { effort: target.effort }),
        account: target.account ?? OWN_ACCOUNT,
        reason: movedBecause,
        ...(move.fallbackFrom === undefined ? {} : { fallbackFrom: move.fallbackFrom }),
      })
      if (!hasMoved) throw new Error(`the conversation already runs on ${target.program} with ${target.account ?? OWN_ACCOUNT} as its account`)
      hasStood = true
    }
    const handoffOperations: HandoffOperations = {
      promptSource: async (prompt) => {
        if (limit.exhausted) speakably(`${label} cannot take a prompt: ${move.reason}.`)
        if (hasStood) speakably(`${label} no longer holds this conversation; it moved to ${targetProgram.label ?? targetProgram.id}.`)
        return replyTo(id, prompt, false)
      },
      handOverToTarget: async (prompt) => { await stand(); return replyTo(id, prompt, true) },
      handOverInstead: async (prompt) => {
        await stand()
        const reply = await replyTo(id, prompt, false)
        const live = requireRunning(id)
        if (live.handoff?.lifecycle === "pending") {
          const sent: ConversationHandoffRecord = { ...live.handoff, lifecycle: "sent" }
          await writeHandoff(live, sent)
          live.handoff = sent
        }
        return reply
      },
      promptTarget: async (prompt) => { await stand(); return replyTo(id, prompt, false) },
      compactTarget: async () => {
        await stand()
        await untilSettled(id, () => configure(id, { setting: RESERVED_SETTINGS.compact, value: null }))
      },
      writeFile: (name, text) => writeStrategyFile(sourceDir, name, text),
      readFile: (name) => readStrategyFile(sourceDir, name),
      note: (text) => { noteOn(id, text) },
    }
    governing.add(id)
    try {
      const historyFile = await writeStrategyFile(sourceDir, CARRIED_FILE, handoffHistoryText(prefixRowsOf(entry.state.items)))
      const outcome = await strategy.handOff({
        source: { ...current, isExhausted: limit.exhausted },
        target,
        carried: { rows: entry.state.items.length, historyFile, ...contextFillOf(entry.state) },
        ...(move.failedPrompt === undefined ? {} : { failedPrompt: move.failedPrompt }),
        limit,
        ...(move.isReturning ? { isReturning: true } : {}),
        rules: move.rules,
      }, handoffOperations)
      if (outcome === "moved") await stand()
    } catch (error) {
      noteOn(id, `${move.reason}; the move to ${target.program} did not finish: ${messageOf(error)}`)
    } finally {
      governing.delete(id)
    }
    return hasStood
  }

  /** A usage limit, acted on (docs/adr/2026-09-30-agent-policy.md): a spent
   *  `(program, account)` is marked on the ledger until it resets; the
   *  ladder's next unspent rung the station offers is the target; the
   *  configured handoff strategy decides how it starts. A warning runs the
   *  strategy with the source still usable, and it may stay. A conversation
   *  a limit moved goes back on its own only once that limit resets
   *  (`returnWhenDue`). */
  const governLimit = async (agentPolicy: ConversationPolicy, entry: Running, limit: UsageLimit, isTurnRefused: boolean): Promise<void> => {
    if (running.get(entry.sessionId) !== entry || governing.has(entry.sessionId)) return
    await moveOnLimit(agentPolicy, entry, limit, isTurnRefused, undefined)
  }

  /** `governLimit`'s move. `preferred`, when it is free, is tried before the
   *  ladder: where a conversation that could not go back came from. */
  const moveOnLimit = async (agentPolicy: ConversationPolicy, entry: Running, limit: UsageLimit, isTurnRefused: boolean, preferred: AgentChoice | undefined): Promise<void> => {
    const id = entry.sessionId
    const found = requireConversation(id)
    if (found.session.run?.kind !== "conversation") return
    const run = found.session.run
    const current = choiceOfRun(run)
    const label = programLabelOf(run)
    const reason = limitReasonOf(label, limit)
    if (limit.exhausted) {
      movedOnWarning.delete(id)
      await agentPolicy.accounts.markExhausted(current.program, current.account, { window: limit.window, until: exhaustedUntilOf(limit, now()) })
        .catch((error: unknown) => diagnose(`[tend] the spent limit of "${id}" could not be written to the ledger:`, messageOf(error)))
    }
    const fallback = fallbackOf()
    const ladder = [...(preferred === undefined ? [] : [preferred]), ...fallbackLadderOf(writer.current().agents)]
    const offered = ladder.filter(rung => agentPolicy.programOf(found.stationId, rung.program) !== undefined)
    const target = nextFallback(offered, current, ledgerOf(agentPolicy.accounts))
    if (target === undefined || fallback === undefined) {
      if (limit.exhausted) noteOn(id, noFallbackNoteOf(label, limit))
      return
    }
    const warned = `${warnedPrefixOf(current)}${limit.window}`
    const warnings = warnedWindows.get(id) ?? new Set<string>()
    if (!limit.exhausted && warnings.has(warned)) return
    if (!limit.exhausted) warnedWindows.set(id, warnings.add(warned))
    if (!limit.exhausted && movedOnWarning.has(id)) return
    const failedPrompt = isTurnRefused ? entry.lastPrompt ?? lastUserPromptOf(entry.state.items) : undefined
    const isGoingHome = run.fallbackFrom !== undefined && isSameAccount(run.fallbackFrom.choice, target)
    const fallbackFrom = run.fallbackFrom === undefined || isGoingHome
      ? { choice: current, window: limit.window, resetsAt: exhaustedUntilOf(limit, now()) }
      : run.fallbackFrom
    const hasStood = await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target,
      limit,
      reason,
      ...(failedPrompt === undefined ? {} : { failedPrompt }),
      fallbackFrom,
      isReturning: false,
      rules: fallback.rules,
    })
    if (hasStood && !limit.exhausted) movedOnWarning.add(id)
  }

  const isSettledState = (state: ConversationState): boolean =>
    state.status === "idle" && state.busy === null && state.pendingRequests.length === 0

  /** Ruling D7: a conversation a limit moved goes back to the choice it came
   *  from once that choice's limit has reset, at its first idle moment,
   *  through the handoff strategy. One try per recorded reset: a choice
   *  still spent keeps it where it is, marked until its next reset, and the
   *  conversation is not tried again before then. `shouldRearm` is the
   *  armed wait's own call, which waits again for a reset the ledger moved
   *  later. */
  const returnWhenDue = async (agentPolicy: ConversationPolicy, entry: Running, shouldRearm: boolean): Promise<void> => {
    const id = entry.sessionId
    const run = conversationRunOf(id)
    const from = run?.fallbackFrom
    const fallback = fallbackOf()
    if (running.get(id) !== entry || run === undefined || from === undefined || fallback === undefined || !fallback.rules.returnOnReset) return
    if (now() < returnDueAt(from, ledgerOf(agentPolicy.accounts))) {
      if (shouldRearm) armReturn(entry)
      return
    }
    if (governing.has(id) || switching.has(id) || gateHeld.has(id) || !isSettledState(entry.state)) return
    const found = requireConversation(id)
    const homeProgram = agentPolicy.programOf(found.stationId, from.choice.program)
    const tried = `${id}\u0000${warnedPrefixOf(from.choice)}${from.window}\u0000${from.resetsAt}`
    if (homeProgram === undefined || returnsTried.has(tried)) return
    returnsTried.add(tried)
    const reason = resetReasonOf(homeProgram.label ?? homeProgram.id, from.window)
    const hasStood = await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target: from.choice,
      limit: { window: from.window, resetsAt: from.resetsAt, exhausted: false, detail: reason },
      reason,
      isReturning: true,
      rules: fallback.rules,
    })
    const landed = running.get(id)
    const refusal = landed?.state.limit
    if (!hasStood || landed === undefined || refusal?.exhausted !== true) return
    await moveOnLimit(agentPolicy, landed, refusal, false, choiceOfRun(run))
  }

  /** The longest wait one timer holds; a later reset is waited for again. */
  const LONGEST_WAIT_MS = 2_147_483_647

  /** Waits, on the incarnation's own scope, for the reset of the choice a
   *  fallback moved this conversation off, then lets it go back if idle;
   *  a busy one goes back at the settle that ends its turn. */
  const armReturn = (entry: Running): void => {
    const from = conversationRunOf(entry.sessionId)?.fallbackFrom
    if (from === undefined || policy === undefined || !entry.scope.accepting) return
    const delay = Math.min(LONGEST_WAIT_MS, Math.max(0, returnDueAt(from, ledgerOf(policy.accounts)) - now()))
    entry.scope.runFork(foreignCallback<void>((settle) => {
      const timer = timers.setTimeout(() => { settle.succeed(undefined) }, delay)
      return () => { timers.clearTimeout(timer) }
    }).pipe(Effect.andThen(Effect.sync(() => {
      report(operations, () => returnWhenDue(policy, entry, true),
        `[tend] the conversation "${entry.sessionId}" could not go back to the agent it came from:`)
    }))))
  }

  const abort = async (id: string): Promise<void> => {
    const entry = requireRunning(id)
    entry.stop = "turn"
    await writeSummary(entry)
    try {
      await request(entry, { kind: "abort" })
    } catch (error) {
      entry.stop = "none"
      await writeSummary(entry)
      throw error
    }
  }

  const respond = async (
    id: string,
    requestId: string,
    given: ConversationAnswer,
  ): Promise<void> => {
    const entry = requireRunning(id)
    const ask = entry.state.pendingRequests.find((candidate) => candidate.requestId === requestId)
    if (ask === undefined) {
      speakably(
        `The dialog "${requestId}" is not pending — the program may have resolved it already.`,
      )
    }
    const key = `${id}\u0000${String(entry.epoch)}\u0000${requestId}`
    const inFlight = responds.get(key)
    if (inFlight !== undefined) return inFlight
    const attempt = (async () => {
      const answer = answerOf(ask, given)
      /* The transport answers accepted or refused; only accepted clears the
         ask. A refusal above left it standing. */
      await request(entry, { kind: "respond", requestId, answer, ...(ask.detail === undefined ? {} : { detail: ask.detail }) })
      /* Accepted: the ask leaves the queue now; the program's own `answered`
         later is a no-op. A revive that replaced this incarnation owns the
         record now — the late ack is history and must not touch it. */
      if (running.get(id) !== entry) return
      entry.state = withRequestAnswered(entry.state, requestId)
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry)
    })()
    responds.set(key, attempt)
    try { await attempt } finally { responds.delete(key) }
  }

  const configure = async (
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void },
  ): Promise<void> =>
    /* Model and effort are part of what the lane WEARS (the recorded
       configuration a revive replays) — so a resting conversation takes
       them onto the record alone, and the next revive applies them.
       Compaction needs a live child; a program's own setting needs one to
       answer. Gated: the record mutation must never interleave a revive's
       read-wear-write. */
    withGate(id, async () => {
    const guardCurrent = () => {
      const found = requireConversation(id)
      options?.guard?.(found.session, found.stationId)
    }
    guardCurrent()
    if (change.setting === RESERVED_SETTINGS.fork) {
      speakably("A branch is its own verb: fork the conversation before one of its messages.")
    }
    const entry = running.get(id)
    /* At rest the description is not at hand: the two reserved choices are
       recorded, the rest wait for a child that can say what it wears. */
    const worn = wornRecordOf(change, entry?.state.program ?? EMPTY_PROGRAM_DESCRIPTION)
    if (entry === undefined && worn !== undefined) {
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      await recordConfigured(id, worn, options?.guard)
      return
    }
    const live = requireRunning(id)
    if (change.setting !== RESERVED_SETTINGS.compact) {
      await request(live, { kind: "configure", ...change })
      // Persist the accepted change even if its caller retired while the program answered.
      if (worn !== undefined) await recordConfigured(id, worn)
      return
    }

    if (live.state.status !== "idle" || live.state.busy !== null || live.state.pendingRequests.length > 0) {
      speakably("Wait for the conversation to settle before compacting it.")
    }
    /* pi answers only once the program rewrites its context; Codex,
       OpenCode and Claude Code answer as it starts, and settle when it ends.
       What the program is doing meanwhile is its own `busy` word on the run
       pill. Model work needs the long bound. */
    guardCurrent()
    await request(live, { kind: "configure", setting: RESERVED_SETTINGS.compact, value: null }, { timeoutMs: CONVERSATION_COMPACTION_TIMEOUT_MS })
    })

  /** Folds one accepted worn change into the recorded configuration —
   *  what the next revive will wear. */
  const recordConfigured = async (
    id: string,
    worn: ConversationConfigured,
    guard?: (record: SessionRecord, ownerStationId: string) => void,
  ): Promise<void> => {
    await writer.writeIfChanged((document) => {
      if (guard !== undefined) {
        const found = requireConversation(id, document)
        guard(found.session, found.stationId)
      }
      const { document: next, changed } = mapRecord(
        document,
        id,
        (session) => {
          if (session.run?.kind !== "conversation") return session
          return mapConversationRun(session, (run) => ({
            ...run,
            configured: wearing(run.configured, worn),
          }))
        },
      )
      return changed ? next : undefined
    })
  }

  const agentInfo = async (id: string): Promise<ConversationAgentInfoAnswer> => {
    const entry = requireRunning(id)
    await request(entry, { kind: "describe" })
    return agentInfoOf(entry.state.program)
  }

  /* One judgement for both reads: each candidate against the launch the
     given session would run — its directory and environment overrides, its
     state directory and resume — with `currentProgram` as the one worn. */
  const judgePrograms = async (input: {
    readonly sessionId: string
    readonly candidates: readonly AgentProgram[]
    readonly currentProgram: string
    readonly stateDir: string
    readonly resume?: unknown
    readonly cwd: string | undefined
    readonly env: Readonly<Record<string, string>> | undefined
    readonly programSkills: StoredSkills | undefined
    readonly conversationSkills: StoredSkills | undefined
  }): Promise<ConversationProgramsAnswer> => {
    const { env } = input
    const inherited = captureInherited()
    const actualCwd = await canonicalLaunchCwd(daemonCwd(), input.cwd)
    const pathFor = (derived: Readonly<Record<string, string>> | undefined) =>
      env?.PATH ?? derived?.PATH ?? inheritedPath ?? inherited.PATH
    const rows = await programAvailability({
      root: conversationsDirectory,
      sessionId: input.sessionId,
      programs: input.candidates,
      currentProgram: input.currentProgram,
      stateDir: input.stateDir,
      ...(input.resume === undefined ? {} : { resume: input.resume }),
      cwd: actualCwd,
      launchEnvironment: launchEnvironment(inherited, env),
      skillsFor: (candidate) => {
        const isPinnedCurrent = candidate.id === input.currentProgram && input.programSkills !== undefined
        const program = isPinnedCurrent ? input.programSkills : Object.keys(candidate.skills ?? {})
        return launchSkillsOf(input.stateDir, program, input.conversationSkills)
      },
      environmentFor: (derived) => effectiveEnv(inherited, derived, env, ""),
      pathFor,
      statusEnvironmentFor: (derived) => {
        const path = pathFor(derived)
        return Object.freeze({ ...inherited, ...derived, ...env, ...(path === undefined ? {} : { PATH: path }) })
      },
      status: programStatus,
    })
    return { currentProgram: input.currentProgram, programs: rows }
  }

  const programs = async (
    id: string,
    candidates: readonly AgentProgram[],
  ): Promise<ConversationProgramsAnswer> => {
    const found = requireConversation(id)
    const run = found.session.run
    if (run?.kind !== "conversation") {
      speakably(`The session "${id}" is not a conversation.`)
    }
    return judgePrograms({
      sessionId: id,
      candidates,
      currentProgram: run.program,
      stateDir: run.stateDir ?? stateDirOf(id),
      ...(run.resume === undefined ? {} : { resume: run.resume }),
      cwd: found.session.launch.cwd,
      env: found.session.launch.env,
      programSkills: run.skills,
      conversationSkills: isConfiguredAgentLaunch(found.session.launch) ? found.session.launch.skills : undefined,
    })
  }

  /* A session that does not exist yet has no record, no launch overrides
     and no resume: the candidates are judged as a fresh spawn would launch
     them, in the daemon's own directory. The launch-file paths are computed
     under a name shaped like a session's (the launch-file store admits no
     other) that no session wears — a real id is `sess-` and thirteen hex
     characters or dashes — and nothing is written there. */
  const UNSTARTED_SESSION_ID = "sess-unstarted"
  const stationPrograms = (
    candidates: readonly AgentProgram[],
    defaultProgram: string,
  ): Promise<ConversationProgramsAnswer> =>
    judgePrograms({
      sessionId: UNSTARTED_SESSION_ID,
      candidates,
      currentProgram: defaultProgram,
      stateDir: stateDirOf(UNSTARTED_SESSION_ID),
      cwd: undefined,
      env: undefined,
      programSkills: undefined,
      conversationSkills: undefined,
    })

  const transcript = (id: string): ConversationState | undefined =>
    running.get(id)?.state

  const subscribe = (
    id: string,
    listener: (line: ConversationStreamLine) => void,
  ): (() => void) => {
    assertOpen()
    let listeners = subscribers.get(id)
    if (listeners === undefined) { listeners = new Set(); subscribers.set(id, listeners) }
    const subscription: Subscriber = { listen: listener, scope: subscriptions.child(() => {
      const standing = subscribers.get(id)
      standing?.delete(subscription)
      if (standing?.size === 0) subscribers.delete(id)
    }) }
    listeners.add(subscription)
    const unsubscribe = () => { void subscription.scope.close().catch(reportClose(`a stream on the conversation "${id}"`)) }
    const state = transcript(id) ?? nascent.get(id)
    try {
      if (state !== undefined) {
        listener({ type: "hello", epoch: state.epoch })
        listener({ type: "snapshot", state })
      }
    } catch (error) { unsubscribe(); throw error }
    return unsubscribe
  }

  /** A switch that never committed — a daemon that died between standing
   *  the target and writing the record, or an uncertain commit that did not
   *  land — leaves a `<id>-<nonce>` directory the record never named. At
   *  boot, such a directory of a conversation that still stands (live or
   *  archived) and names it nowhere — not its state directory, not a
   *  retired one — is removed. A directory whose conversation left the
   *  board is not touched. */
  const sweepAbandonedSwitchTargets = async (document: StateDocument): Promise<void> => {
    const records = [
      ...document.stations.flatMap(station => station.sessions),
      ...document.archived.map(candidate => candidate.session),
    ]
    const byId = new Map(records.map(session => [session.id, session]))
    const names = await readdir(conversationsDirectory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [] as string[]
      throw error
    })
    const failures: unknown[] = []
    for (const name of names) {
      const owner = SWITCH_TARGET_DIRECTORY.exec(name)?.[1]
      if (owner === undefined || gates.has(owner) || running.has(owner) || switching.has(owner)) continue
      const session = byId.get(owner)
      if (session?.run?.kind !== "conversation") continue
      const path = join(conversationsDirectory, name)
      const named = [session.run.stateDir, session.run.sessionFile, ...(session.run.retired ?? [])]
      if (named.some(candidate => candidate !== undefined && resolve(candidate) === resolve(path))) continue
      const standing = await lstat(path).catch(() => undefined)
      if (standing === undefined || !standing.isDirectory()) continue
      await rm(path, { recursive: true, force: true }).catch((error: unknown) => { failures.push(error) })
    }
    if (failures.length > 0) throw failures.length === 1 ? failures[0] : new AggregateError(failures, "Abandoned switch directories could not be removed.")
  }

  const bootReconcile = async (): Promise<void> => {
    await writer.writeIfChanged((document) => {
      let changed = false
      const next = {
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => {
            if (session.run?.kind !== "conversation") return session
            if (session.machine !== machineId) return session
            if (!session.alive && session.run.summary.status === "exited") {
              return session
            }
            if (running.has(session.id)) return session
            changed = true
            const interrupted = session.run.summary.status === "running" || session.run.summary.status === "waiting"
            /* The asker died with the child — pending requests go too. The
               record remembers that the DAEMON rested it, not a person: the
               next boot revives exactly these. */
            return mapConversationRun({ ...session, alive: false }, (run) => ({
              ...run,
              summary: restingSummary(run.summary),
              restedByDaemon: true as const,
              ...(interrupted ? { interruptedTurn: { kind: "lost-host" as const, epoch: run.summary.epoch, observedAt: new Date(now()).toISOString() } } : {}),
            }))
          }),
        })),
      }
      return changed ? next : undefined
    })
    const document = writer.current()
    await reconcileLaunchFiles(conversationsDirectory, new Set([
      ...gates.keys(),
      ...document.stations.flatMap(station => station.sessions.map(session => session.id)),
      ...document.archived.map(candidate => candidate.session.id),
    ])).catch((error: unknown) => {
      diagnose("[tend] program source reconciliation failed; unreferenced sources retained for retry:", error)
    })
    await sweepAbandonedSwitchTargets(document).catch((error: unknown) => {
      diagnose("[tend] abandoned switch directories could not be swept; they are retained for the next boot:", error)
    })
    /* The groups a dead daemon left behind (CS-08): every noted group whose
       child this daemon does not hold is ended, however its record stands —
       resting, archived or gone. A survivor keeps its note for the next boot.
       The sweep is a fiber of this host's scope, so a stop interrupts it; a
       host already closing owns no new work and leaves the notes to the
       next boot. */
    if (!scope.accepting) return
    await new Promise<void>(resolve => {
      scope.runFork(reapProcessGroups(conversationsDirectory, new Set([...running.values()].map(entry => entry.ledgerId)), {
        budget: { termGraceMs: 2_000, killGraceMs: 3_000 },
        boot: options.boot,
        report: diagnose,
      }).pipe(Effect.catchAll(error => Effect.sync(() => {
        diagnose("[tend] process group reaping failed; the notes are retained for retry:", error)
      })))).addObserver(() => resolve())
    })
  }

  scope.own(async () => {
    const results = await Promise.allSettled([operations.close(), incarnations.close(), subscriptions.close()])
    const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    // Unproved process custody must not be published as a successful rest.
    if (failures.length) return // The failed child scopes retain and report these outcomes.
    await writer.writeIfChanged(document => {
      let changed = false
      const next = {
        ...document,
        stations: document.stations.map(station => ({
          ...station,
          sessions: station.sessions.map(session => {
            const taken = takenAtShutdown.get(session.id)
            if (taken === undefined || session.machine !== machineId || session.run?.kind !== "conversation" || session.run.summary.epoch !== taken.epoch) return session
            if (!session.alive && session.run.summary.status === "exited" && session.run.restedByDaemon === true) return session
            changed = true
            return mapConversationRun({ ...session, alive: false }, run => ({
              ...run,
              summary: restingSummary(run.summary),
              restedByDaemon: true as const,
              ...(taken.activeTurn ? { interruptedTurn: { kind: "shutdown" as const, epoch: taken.epoch, observedAt: new Date(now()).toISOString() } } : {}),
            }))
          }),
        })),
      }
      return changed ? next : undefined
    })
    await bootReconcile()
  })
  const stop = (): Promise<void> => scope.close()

  return {
    prepareUpdate,
    prepareForcedUpdate,
    commitUpdate,
    spawnInto: admittedStart(spawnInto),
    revive: admittedStart(revive),
    rest: admitted(rest),
    deleteArchived: admitted(deleteArchived),
    prompt: admittedStart(prompt),
    deliverMail: admittedStart(deliverMail),
    canSteer,
    draft: admitted(draft),
    fork: admittedStart(fork),
    switchProgram: admittedStart(relaunchOnly),
    relaunch: admittedStart(relaunchOnly),
    readRestingTranscript: admitted(async (source: TranscriptSource, transport: ConversationTransport | undefined) => {
      const shaping = transport ?? (source.program === undefined ? undefined : transportsById.get(source.program))
      const native = shaping === undefined ? [] : await readRestingTranscript(source, shaping)
      const handoff = source.handoff
      if (handoff === undefined) return native
      /* The carried history reads back whole or refuses — never as empty. */
      const prefix = await readCarried(source.stateDir, handoff).catch((error: unknown) => {
        throw new ConversationReadFailure("resource-limit", messageOf(error))
      })
      return canonicalRows(prefix, native, envelopeFor(source.stateDir, handoff))
    }),
    abort: admitted(abort),
    respond: admitted(respond),
    configure: admittedStart(configure),
    agentInfo: admitted(agentInfo),
    programs: admitted(programs),
    stationPrograms: admitted(stationPrograms),
    transcript,
    subscribe,
    bootReconcile: admitted(bootReconcile),
    stop,
  }
}
