import { boardOfRole, type GardenRole, requireStartable, type TendyParent } from "../gardens/gardens"

import { choiceRefusal, type StationModelGate } from "./model-limits"
import { answerGatedAsk, type ProgramJudgment } from "../permissions/gated-asks"
import type { GatedAsk, ProgramCall } from "../../../../packages/tend/src/program-calls"
import { keptTurn } from "../state/session-files"
import { callsignOf, takenCallsigns } from "../state/callsign"
import { findLive, linkShapeInDocument, unlinkSessionInDocument } from "../sessions/session-boards"
import { advancedInputRevisionOf, requireExpectedRevision } from "../sessions/input-revision"
import { MAIL_BUSY_STUCK_MS, MailPutToRest, type HandedMail } from "../sessions/mail-delivery"
import {
  compactOnTarget,
  modelOfValue,
  modelValueOf,
  expectConversationTransport,
  type AgentChoice,
  type SessionLanding,
  type StationLadder,
  type StationLadderSpent,
  type SpawnAnswer,
  type SkippedRung,
  type SpawnFallbackFrom,
  type AgentModel,
  type AgentProgram,
  type AgentLaunchInput,
  type AgentWear,
  type AgentFallback,
  type FallbackProbe,
  type FallbackRules,
  type ConversationAnswer,
  type ConversationAskRequest,
  type ConversationEvent,
  type ConversationForkAnswer,
  type ConversationProgramsAnswer,
  type ConversationItem,
  type ConversationPromptAnswer,
  type ConversationPart,
  type ConversationQuestionAnswer,
  type ConversationRequest,
  type ConversationSettingChange,
  type ConversationTransport,
  type ConversationRecallAnswer,
  type ConversationWithdrawAnswer,
  type ConversationWithdrawn,
  type PreparedAttachment,
  type ProgramDescription,
  type ProgramEffort,
  type ProgramFace,
  type SessionRef,
  type SessionReviveOptions,
  type SpawnLink,
  type HandoffOperations,
  type HandoffPrompt,
  type HandoffStrategy,
  type UploadedFile,
  type UsageLimit,
  type ProviderRefusal,
  refusalReturnOf,
  TurnNotRunning,
  ProgramBusy,
  SessionResting,
  type ProgramBusyReason,
  modelNameOf,
} from "../../../../packages/tend/src/index"
import { CONVERSATION_DRAFT_MAX_BYTES, STOP_GRACE_MS, isRecord, type AgentWait, type TurnEnd, type TurnStopper } from "../../../../packages/protocol/src/wire-vocabulary"
import { chmod, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink } from "node:fs/promises"
import { BOARD_FILE_NAME, ConversationReadFailure, heldBatchText, isMail, readMail, recordedTurnKey, sentTurnOf, spokenBy, spokenTurnKey, submittedWords, type ConversationReadFailureCode, type HeldMessage, type Prompter, type Said, type StationTitles, type TurnSpeaker } from "../../../../packages/protocol/src/conversation-pages"
import { constants } from "node:fs"
import { createInterface } from "node:readline"
import { Transform, type Readable } from "node:stream"
import { dirname, join, resolve, sep } from "node:path"
import type { MachineFileStore } from "../machines/machine-files"

import { createProgramAdapterPathPolicy } from "../agents/source"
import { launchFileManifest, launchFilePaths, prepareLaunchFiles, prepareReviveFiles, sourceEntriesOf, writeSources, verifyLaunchFiles, removeLaunchFiles, reconcileLaunchFiles } from "./launch-files"
import { processGroupLedger, reapProcessGroups } from "./process-groups"
import { conversationSkillsOf, launchSkillsOf, openConversationSkills } from "./conversation-skills"
import {
  CONVERSATION_RESUME_MAX_BYTES,
  isConfiguredAgentLaunch,
  isConfiguredAgentSession,
  mapConversationRun,
  NOT_RESTING,
  type ConversationRest,
  type ConfiguredAgentLaunchRecord,
  type ConversationConfigured,
  type ConversationHome,
  type ConversationLeftFrom,
  type ConversationPinnedBy,
  type ConversationHandoffRecord,
  type ConversationHeld,
  type ConversationCompactionAsk,
  type ConversationPrefixRow,
  type ConversationRunRecord,
  type RunRecord,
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
import { OwnerFileCommitUncertainError, syncOwnerDirectory } from "../state/owner-file"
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
  withRest,
  withContinueAction,
  withEffortSetting,
  withRequestAnswered,
  withSaidAfter,
  withSaidRows,
  withQueuedSaid,
  occurrencesAfter,
  speakerAt,
  saidReadingIn,
  stationTitlesOf,
  type SaidReading,
  withStop,
  NO_STOP,
  wireStatus,
  type ConversationKeptFacts,
  type HeardEvent,
  type KeptTurns,
  type ConversationQueued,
  type ConversationStop,
  type ConversationRow,
  type ConversationState,
} from "./conversation-state"
import { agentInfoOf } from "./program-palette"
import { activityStampAfter } from "./activity-stamp"
import { createProgramStatusReader, missingProgramSentence, programAvailability, resolveExecutable, type ProgramStatusRun } from "./program-availability"
import { createVersionProbeRunner } from "../stations/program-preflight-runner"
import { clipGlanceLine, textOfItem, withLimitStanding } from "./conversation-state"
import { deliveryPlanOf, firstTurnOf, type DeliveryPlan } from "./message-delivery"
import { isLongMessage, longMessageFile } from "../../../../packages/protocol/src/long-message"
import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"
import { uploadMachineFile } from "../../../../packages/protocol/src/machine-file-upload"
import {
  HANDOFF_HISTORY_FILE,
  canonicalRows,
  carriedRowsOf,
  restartedRowsOf,
  handoffHistoryText,
  handoffMessageOf,
  handoffNonce,
  backReasonOf,
  heldNoteOf,
  limitReasonOf,
  noFallbackNoteOf,
  namesAnotherModel,
  offersModel,
  resetReasonOf,
  movedNoteOf,
  refusalBackReasonOf,
  refusalMovedNoteOf,
  refusalReasonOf,
  refusedTooNoteOf,
  returnWordsOf,
  prefixRowsOf,
  stripHandoffEnvelope,
  unreadOnCardText,
  type CarriedHistory,
  type HandoffEnvelope,
  type HandoffImages,
  type HandoffNoteFacts,
  type HeldImage,
  type HandoffUnread,
  type UnreadHistory,
} from "./conversation-handoff"
import { readHandoffRows, readStrategyFile, writeHandoffFiles, writeStrategyFile } from "./handoff-file"
import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import { isHomeProgram, OWN_ACCOUNT, type CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import type { AskWait } from "../../../../packages/protocol/src/session-ask"
import { freeAt } from "./agent-availability"
import { choiceWordsOf, isExhausted, isMarkOn, isSameAccount, isSameChoice, keptEffortOf, probeOf, walkOf, type ExhaustionLedger } from "./agent-policy"
import { ALLOW_EVERYTHING, allowed, decide, homeLadderOf, markLeft, pinRefusalOf, refusalRouteOf, soonestFreeAt, type Decision, type Fence, type Ladder, type Mark, type RoutingEvent } from "./agent-routing"
import { handoffStrategyOf } from "./handoff-strategies"
import { createProbeChoices, startAgentProbes, type ProbeChoice, type ProbeOutcome } from "./agent-probes"
import { withDeadline } from "../runtime/deadline"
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
import { inform, report as defaultReport, type Report } from "../runtime/report"
import { foreignCallback } from "../runtime/foreign-work"
import type { StartedBy, WaitReason } from "../machines/memory-admission"
import type { AgentAdmitted, StartMemory } from "../machines/start-memory"
import type { ScopedLaunch, SessionMemory } from "../machines/session-memory"
import type { Clock, Timers } from "../runtime/timers"
import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import { speakably, messageOf } from "../../../../packages/protocol/src/errors"
import type { ConversationAgentInfoAnswer, LaunchSkills, MessageDelivery, SendWhen, Skills, StoredSkills } from "../../../../packages/tend/src/index"

const LOCAL_MACHINE_ID = "local"
const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_INLINE_IMAGES_BYTES = 4 * MAX_INLINE_IMAGE_BYTES
const MAX_INLINE_IMAGES_PER_PROMPT = 4
export const RESTING_TRANSCRIPT_MAX_BYTES = TRANSCRIPT_MAX_BYTES
const TRANSCRIPT_PAGE_ROWS = 1_000
export { TRANSCRIPT_MAX_ROWS }
const DEFAULT_TRANSCRIPT_FILE = "session.jsonl"

export { CONVERSATION_COMPACTION_TIMEOUT_MS } from "./timeouts"

const isDirectlyInside = (path: string, directory: string): boolean =>
  path !== "" && resolve(dirname(path)) === resolve(directory) && resolve(path) !== resolve(directory)

const SWITCH_TARGET_DIRECTORY = /^(sess-[A-Za-z0-9-]+)-[0-9a-f]{12}$/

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

const removeRetiredAll = async (paths: readonly string[] | undefined, store: string): Promise<unknown[]> => {
  const settled = await Promise.allSettled((paths ?? []).map(path => removeRetired(path, store)))
  return settled.flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : [])
}

const faceOfRun = (run: Pick<ConversationRunRecord, "program" | "programLabel" | "programIcon">): ProgramFace => ({
  program: run.program,
  label: programLabelOf(run),
  ...(run.programIcon === undefined ? {} : { icon: run.programIcon }),
})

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

const keptFactsOf = (summary: ConversationSummary): ConversationKeptFacts => ({
  ...(summary.model === undefined ? {} : { model: summary.model }),
  ...(summary.thinkingLevel === undefined ? {} : { thinkingLevel: summary.thinkingLevel }),
})

const accountWordsOf = (account: string | undefined): string =>
  account === undefined || account === OWN_ACCOUNT ? "your own account" : account

const limitLabelOf = (program: string, choice: AgentChoice, window: string): string =>
  window === SIGNED_OUT_WINDOW ? `${program} (${accountWordsOf(choice.account)})` : program

const utcWordsOf = (iso: string): string => {
  const at = new Date(iso).toISOString()
  return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`
}

const skipWordsOf = (rung: SkippedRung): string => {
  const why = rung.window === SIGNED_OUT_WINDOW
    ? "signed out"
    : `${rung.until === null ? "spent" : `spent until ${utcWordsOf(rung.until)}`}, ${rung.window}`
  return `${rung.program} ${rung.account} (${why})`
}

const skippedWordsOf = (skipped: readonly SkippedRung[]): string => {
  const words = skipped.map(skipWordsOf)
  const listed = words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
  return `skipped ${listed}`
}

const accountNamed = (account: string | undefined): string | undefined =>
  account === undefined || account === OWN_ACCOUNT ? undefined : account

const CARRIED_FILE = "tend-carried.md"

const LOST_CONVERSATION = /No conversation found with session ID/

const HANDOFF_UNCONFIRMED = "The conversation's retained history was handed to its program but the program never confirmed it took it, so Tend cannot tell whether a message now would carry that history twice or not at all; switch the program again before sending another message."

const graverLimit = (held: UsageLimit | undefined, heard: UsageLimit): UsageLimit =>
  held?.exhausted === true && !heard.exhausted ? held : heard

const PENDING_BEFORE_RESET_MS = 60 * 60_000

const hasLeftWorkPending = (lastActiveAt: string | undefined, from: ConversationLeftFrom): boolean =>
  lastActiveAt !== undefined && Date.parse(lastActiveAt) >= Date.parse(from.resetsAt) - PENDING_BEFORE_RESET_MS

const lastReplyOf = (rows: readonly ConversationRow[]): string => {
  const reply = rows.filter(row => row.item.role === "agent").at(-1)
  return reply === undefined ? "" : textOfItem(reply.item)
}

const lastUserPromptOf = (rows: readonly ConversationRow[]): HandoffPrompt | undefined => {
  const sent = rows.filter(row => row.item.role === "user").at(-1)
  return sent === undefined ? undefined : { message: textOfItem(sent.item) }
}

const restingSummary = (summary: ConversationSummary): ConversationSummary => {
  const { statusLine: _statusLine, question: _question, ask: _ask, waitingForAgent: _waiting, waitingForMemory: _memory, ...rest } = summary
  return { ...rest, status: "exited", pendingRequests: 0 }
}

const agentWaitOf = (held: HeldForAgent): AgentWait =>
  held.until === null && held.limit.window === SIGNED_OUT_WINDOW ? { until: null, waitsFor: "sign-in" } : { until: held.until }

const heldSummaryOf = (summary: ConversationSummary, held: HeldForAgent | undefined): ConversationSummary => {
  const { waitingForAgent: _waiting, ...rest } = summary
  return held === undefined ? rest : { ...rest, waitingForAgent: agentWaitOf(held) }
}

const restingRunSummary = (run: ConversationRunRecord): ConversationSummary => heldSummaryOf(restingSummary(run.summary), run.held)

const begunSummary = (begins: ConversationBegins, summary: ConversationSummary): ConversationSummary =>
  begins === "resting" ? restingSummary(summary) : summary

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


export type TranscriptSource = {
  readonly stateDir?: string
  readonly sessionFile?: string
  readonly retired?: readonly string[]
  readonly resume?: unknown
  readonly program?: string
  readonly transcriptAccess?: TranscriptAccessRecord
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
  if (carriesLexicalDotSegment(file)) {
    return { kind: "refused", message: "Conversation history names a path with a . or .. segment" }
  }
  const canonical = resolve(file)
  if (canonical.startsWith(`${resolve(source.stateDir)}${sep}`)) {
    return { kind: "file", path: canonical, root: source.stateDir }
  }
  if (intended !== undefined && source.transcriptAccess !== undefined) {
    const granted = grantedExternalRootOf(canonical, source.transcriptAccess, source.stateDir)
    if (granted !== undefined) return { kind: "granted", path: canonical, granted }
  }
  return { kind: "refused", message: "Conversation history names a file outside its permitted roots" }
}

type TranscriptPage = {
  readonly items: readonly ConversationRow[]
  readonly next?: string
}

type PageDecision =
  | { readonly kind: "complete"; readonly rows: ConversationRow[]; readonly dropped?: number }
  | { readonly kind: "more"; readonly rows: ConversationRow[]; readonly cursor: string; readonly dropped?: number }
  | { readonly kind: "refused"; readonly code: ConversationReadFailureCode; readonly message: string }

const advancePages = (
  rows: readonly ConversationRow[],
  cursor: string | undefined,
  seen: ReadonlySet<string>,
  page: TranscriptPage | undefined,
  maxRows: number,
): PageDecision => {
  if (!isRecord(page) || !Array.isArray(page.items) || (page.next !== undefined && typeof page.next !== "string")) {
    return { kind: "refused", code: "invalid-cursor", message: "Conversation history returned a malformed page" }
  }
  const combined = rows.length + page.items.length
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

const refusedGranted = (error: unknown): never => {
  if (error instanceof ConversationReadFailure) throw error
  throw refusedHistory(messageOf(error))
}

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
  stream(start: number): Readable
  close(): Promise<void>
}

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
      stream: (start) => handle.createReadStream({ autoClose: false, start }),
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
    try {
      await handle.close()
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Conversation history could not be opened and its descriptor did not close.")
    }
    throw error
  }
}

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

const TAIL_READ_SLACK_BYTES = 64 * 1024

type LineRead = "tail" | "tail-mid-line"

const boundedLines = async (source: Readable, maxBytes: number, lines: unknown[], signal: AbortSignal | undefined, read: LineRead): Promise<number> => {
  const sizes: number[] = []
  let windowBytes = 0
  let start = 0
  let dropped = 0
  let isMidLine = read === "tail-mid-line"
  let consumed = 0
  let crlf = false
  const limit = maxBytes + 1 + TAIL_READ_SLACK_BYTES
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      const room = Math.max(0, limit - consumed)
      consumed += chunk.length
      const over = chunk.length > room
      const whole = over ? chunk.subarray(0, chunk.subarray(0, room).lastIndexOf(0x0a) + 1) : chunk
      if (!crlf && whole.includes("\r\n")) crlf = true
      const finish = (passed: Buffer | undefined): void => {
        if (passed === undefined) callback()
        else callback(null, passed)
        if (over) {
          source.unpipe(counted)
          counted.end()
        }
      }
      if (!isMidLine) {
        finish(whole)
        return
      }
      const lineEnd = whole.indexOf(0x0a)
      if (lineEnd === -1) {
        dropped += whole.length
        finish(undefined)
        return
      }
      isMidLine = false
      dropped += lineEnd + 1
      finish(whole.subarray(lineEnd + 1))
    },
  })
  const failures: unknown[] = []
  const recordFailure = (error: unknown) => {
    if (error === undefined || failures.includes(error)) return
    failures.push(error)
  }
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
        continue
      }
      lines.push(parsed)
      const size = Buffer.byteLength(line) + (crlf ? 2 : 1)
      sizes.push(size)
      windowBytes += size
      while (windowBytes > maxBytes && start < lines.length) {
        windowBytes -= sizes[start]!
        dropped += sizes[start]!
        start += 1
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

export type RestingTranscriptReadOptions = {
  readonly ops?: TranscriptFileOps
  readonly maxBytes?: number
  readonly signal?: AbortSignal
  readonly checkpoint?: () => void
}



type RestingHistory =
  | { readonly kind: "absent" }
  | { readonly kind: "rows"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }

const ABSENT: RestingHistory = { kind: "absent" }

export const readRestingTail = async (
  source: TranscriptSource,
  transport: ConversationTransport,
  options?: RestingTranscriptReadOptions,
): Promise<{ readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }> => {
  const read = await readRestingHistory(source, transport, options)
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
  const handle = await openVerified(ops, chosen.path, chosen.kind === "granted" ? undefined : chosen.root, standing)
  const lines: unknown[] = []
  const from = standing.size > maxBytes ? standing.size - maxBytes - 1 : 0
  let droppedBytes = 0
  let primary: unknown
  try {
    assertLive()
    if (chosen.kind === "granted") {
      const revalidated = await verifyGrantedFile(chosen.path, chosen.granted).catch(refusedGranted)
      assertLive()
      if (revalidated === "absent") {
        primary = refusedHistory("Conversation history changed while it was being opened")
      }
    }
    if (primary === undefined) {
      droppedBytes = from + await boundedLines(handle.stream(from), maxBytes, lines, signal, from === 0 ? "tail" : "tail-mid-line")
      assertLive()
    }
  } catch (error) {
    primary = error
  }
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
    const decision = advancePages(rows, cursor, seen, page, TRANSCRIPT_MAX_ROWS)
    if (decision.kind === "refused") throw new ConversationReadFailure(decision.code, decision.message)
    droppedRows += decision.dropped ?? 0
    if (decision.kind === "complete") {
      return droppedBytes === 0 && droppedRows === 0
        ? { kind: "rows", rows: decision.rows }
        : { kind: "rows", rows: decision.rows, unread: { bytes: droppedBytes, rows: droppedRows, source: chosen.path } }
    }
    seen.add(decision.cursor)
    cursor = decision.cursor
    rows = decision.rows
  }
}


export type AgentProgramSpawn = AgentProgram

type ConversationRun = ConversationRunRecord

const AS_RECORDED = "as-recorded"

type SummaryStanding = typeof AS_RECORDED | ConversationRest

const RELEASED: ConversationRest = { kind: "released" }

type ReviveRuntime = {
  executable: string
  args: string[]
  cwd: string
  env: Record<string, string>
  lookupPath: string | undefined
}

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

export type PortableHandoff = {
  readonly from: string
  readonly history: readonly ConversationPrefixRow[]
  readonly note: Omit<HandoffNoteFacts, "images" | "produced" | "history" | "left">
}

/** Who speaks a prompt Tend sends: the person's own words, or a station or
 *  Tend itself. Mail is Tend's own framing and comes another way. */
export type PromptVoice = { readonly kind: "person" } | { readonly kind: "spoken"; readonly by: Prompter }

export const PERSON: PromptVoice = Object.freeze({ kind: "person" })

export const BY_TEND: PromptVoice = Object.freeze({ kind: "spoken", by: Object.freeze({ kind: "tend" }) })

export const spokenByStation = (stationId: string): PromptVoice => ({ kind: "spoken", by: { kind: "station", stationId } })

type Voice = PromptVoice | { readonly kind: "mail" }

const MAIL: Voice = Object.freeze({ kind: "mail" })

const senderOf = (voice: Voice): string => {
  switch (voice.kind) {
    case "person": return "from the person"
    case "mail": return "mail"
    case "spoken": return voice.by.kind === "station" ? `from station "${voice.by.stationId}"` : "from Tend"
  }
}

const speakerKey = (by: TurnSpeaker): string => (by.kind === "station" ? `station:${by.stationId}` : by.kind)

const heldMessageOf = (voice: Voice, message: string): HeldMessage => {
  switch (voice.kind) {
    case "person": return { kind: "person", words: message }
    case "spoken": return { kind: "spoken", by: voice.by, words: message }
    case "mail": return { kind: "mail", text: message }
  }
}

const saidInVoice = (voice: Voice, message: string, titles: StationTitles): Said | undefined => {
  if (voice.kind === "mail") return readMail(message, titles)
  return voice.kind === "spoken" ? spokenBy(voice.by, message, titles) : undefined
}

export type ConversationSpawnInput = {
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  program: AgentProgramSpawn
  prompt?: { readonly message: string; readonly voice: PromptVoice }
  draft?: string
  handoff?: PortableHandoff
  cwd?: string
  env?: Record<string, string>
  skills?: Skills
  model?: AgentModel
  thinkingLevel?: string
  account?: string
  seat?: string
  keepAlive: boolean
  kept?: ConversationKeptFacts
  lifecycleOwner?: SessionLifecycleOwner
  /** Whose start this is, for the memory line: the person's go first. */
  by: StartedBy
  guard?: () => void
  link?: SpawnLink
  parent?: TendyParent
  unlisted?: true
}

/** How a spawned conversation begins: its program started now, or recorded
 *  resting, its program never started until a revive. */
export type ConversationBegins = "running" | "resting"

/** A conversation recorded resting carries no words to say on its own. */
export type RestingConversationSpawnInput = Omit<ConversationSpawnInput, "prompt" | "draft" | "handoff" | "kept" | "by">

export type ConversationStreamLine =
  | { type: "hello"; epoch: number }
  | { type: "snapshot"; state: ConversationState }
  | { type: "progress"; revision: number; event: ConversationProgressEvent }
  | { type: "end" }

const progressOf = (event: HeardEvent): ConversationProgressEvent | undefined => {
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

const wearOf = (configured: ConversationConfigured): AgentWear => ({
  ...(configured.model === undefined ? {} : { model: configured.model.modelId }),
  ...(configured.thinkingLevel === undefined ? {} : { effort: configured.thinkingLevel }),
})

export type AccountHomes = {
  overlayOf(program: string, account?: string): Promise<Readonly<Record<string, string>>>
  wornAccountOf(program: string, account: string | undefined): string | undefined
}

const NO_ACCOUNTS: AccountHomes = Object.freeze({
  overlayOf: async (_program: string, account?: string) =>
    account === undefined ? {} : speakably(`This daemon keeps no agent accounts, so "${account}" cannot be worn.`),
  wornAccountOf: (_program: string, account: string | undefined) => account,
})

const wornChanges = (configured: ConversationConfigured): ConversationSettingChange[] => [
  ...(configured.model === undefined ? [] : [{ setting: RESERVED_SETTINGS.model, value: modelValueOf(configured.model) }]),
  ...(configured.thinkingLevel === undefined ? [] : [{ setting: RESERVED_SETTINGS.effort, value: configured.thinkingLevel }]),
  ...Object.entries(configured.settings ?? {}).map(([setting, value]) => ({ setting, value })),
]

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

const wearing = (configured: ConversationConfigured | undefined, worn: ConversationConfigured): ConversationConfigured => ({
  ...configured,
  ...worn,
  ...(worn.settings === undefined ? {} : { settings: { ...configured?.settings, ...worn.settings } }),
})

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

export type ProgramAtHand = { program?: AgentProgram }

export type SignedOutNotice = {
  readonly sessionId: string
  readonly program: string
  readonly account: string
  readonly accountWords: string
  readonly wait: AskWait
}

export type ConversationPolicy = {
  readonly accounts: AccountHomes & {
    markExhausted(program: string, account: string | undefined, exhaustion: { readonly window: string; readonly until: string | null; readonly kind?: string; readonly reason?: string; readonly model?: string }): Promise<void>
    clearExhausted(program: string, account: string | undefined): Promise<void>
    exhaustedAt(at: Date): readonly { readonly program: string; readonly account: string; readonly window: string; readonly until: string | null; readonly reason?: string; readonly model?: string }[]
    availabilityOf(program: string, account: string | undefined): readonly CredentialAvailability[]
    has(program: string, account: string | undefined): boolean
  }
  programOf(stationId: string, programId: string): AgentProgram | undefined
  modelGate(stationId: string): StationModelGate | undefined
  fenceOf(stationId: string, seat: string | null): Fence
  seatLadderOf(stationId: string, seat: string | null): string | null
  strategies(): readonly HandoffStrategy[]
  signedOut(notice: SignedOutNotice): Promise<void>
  catalogModelOf(program: string): Promise<AgentModel | undefined>
}
const seatOfRun = (run: RunRecord | undefined): string | null => (run?.kind === "conversation" ? run.seat ?? null : null)
/** Why a station does not run a conversation on this route: its fence, a
 *  program it does not offer, or a model over its cap; nothing when it does. */
const rungRefusalOf = (policy: ConversationPolicy, stationId: string, rung: AgentChoice, seat: string | null): string | undefined => {
  const gate = policy.modelGate(stationId)
  return allowed(policy.fenceOf(stationId, seat), rung) ??
    (policy.programOf(stationId, rung.program) === undefined ? `the station does not offer ${rung.program}` : undefined) ??
    (gate === undefined ? undefined : choiceRefusal(gate, rung))
}
const isRungAllowed = (policy: ConversationPolicy, stationId: string, rung: AgentChoice, seat: string | null): boolean =>
  rungRefusalOf(policy, stationId, rung, seat) === undefined

export type ReviveOptions = ProgramAtHand & SessionReviveOptions & { by: StartedBy }
/** Where a move leaves a conversation: the ladder it walks back up, and
 *  where it left from as the lane says it. */
export type Routed = { readonly home?: ConversationHome; readonly leftFrom?: ConversationLeftFrom }

const LADDER_HOME: ConversationHome = Object.freeze({ kind: "ladder" })

/** A conversation's walk: the named ladder's rungs its station allows, and
 *  why its station refuses a route, such as a rung wearing a model over its cap. */
type Walk = Ladder & { readonly name: string; readonly refusalOf: (route: AgentChoice) => string | undefined }

/** Who chose a conversation's model or program: the person's choice takes
 *  the conversation off its ladder until they choose again. */
export type ChosenBy = "person" | "station"

export type RelaunchOptions = {
  guard?: (record: SessionRecord, ownerStationId: string) => void
  by?: ChosenBy
  source?: AgentProgram
  targetModel?: { value: string }
  effort?: string
  account?: string
  reason?: string
  routed?: Routed
  rewind?: string
  keepsDraft?: true
  restart?: true
  reopen?: true
}

/** A conversation that failed to start the same way twice: Tend stops
 *  starting it on its own, and the person is told once. */
export type StartFailedNotice = { readonly sessionId: string; readonly reason: string }

export type UpdateLease = { readonly lease: string; close(): boolean }

export type ConversationHost = {
  prepareUpdate(signal: AbortSignal, waitMs: number): Promise<UpdateLease>
  holdIfIdle(): UpdateLease | undefined
  prepareForcedUpdate(signal: AbortSignal): Promise<UpdateLease>
  commitUpdate(lease: string): void
  activeForUpdate(): number
  leaseOpen(): boolean
  spawnInto(
    stationId: string,
    input: ConversationSpawnInput,
  ): Promise<SpawnAnswer>
  landing(stationId: string, choice: Pick<ConversationSpawnInput, "program" | "model" | "thinkingLevel" | "account">, seat?: string): SessionLanding
  stationLadder(stationId: string): StationLadder | null
  spawnRestingInto(
    stationId: string,
    input: RestingConversationSpawnInput,
  ): Promise<{ id: string }>
  revive(id: string, options: ReviveOptions): Promise<void>
  rest(id: string, by: TurnStopper): Promise<void>
  deleteArchived(id: string, source: TranscriptSource): Promise<void>
  prompt(
    id: string,
    input: {
      message: string
      attachments?: UploadedFile[]
      delivery: MessageDelivery
      recall: string | null
    },
    voice: PromptVoice,
  ): Promise<ConversationPromptAnswer>
  deliverMail(id: string, message: string, delivery: MessageDelivery, when: SendWhen): Promise<HandedMail>
  markBusyStuck(id: string, reason: ProgramBusyReason): void
  markUnreachableActions(id: string, unreachable: boolean): void
  /** Shows the conversation waiting for memory while one of its commands
   *  waits in the machine's memory line. */
  holdForMemory(id: string, held: boolean): void
  /** Says something to the running agent in Tend's own voice. */
  tellFromTend(id: string, text: string): Promise<void>
  canSteer(id: string): boolean
  draft(id: string, draft: string): Promise<void>
  keepAlive(id: string, keepAlive: boolean): Promise<void>
  /** Sets the named ladder the conversation walks until it is unpinned; it
   *  moves to that ladder's best free rung at its next idle. */
  pin(id: string, ladder: string, by: ConversationPinnedBy): Promise<void>
  /** Gives the conversation back to its station's ladder; it moves to that
   *  ladder's best free rung at its next idle. */
  unpin(id: string): Promise<void>
  abort(id: string, by: TurnStopper): Promise<void>
  /** Speaks the continue instruction when the conversation is live and still
   *  carries the turn the daemon cut short; otherwise does nothing. */
  continueInterruptedTurn(id: string): Promise<void>
  withdraw(id: string, message: string | null): Promise<ConversationWithdrawAnswer>
  /** Stops the person's latest turn, answering once the interrupt is sent
   *  with his messages Tend still held. What the program still queued, and
   *  the message that started the turn while the program has given no text
   *  and no tool call since, are taken back afterwards into his draft. */
  recall(id: string, by: TurnStopper, program: AgentProgram | undefined): Promise<ConversationRecallAnswer>
  steer(id: string, message: string): Promise<void>
  respond(id: string, requestId: string, answer: ConversationAnswer): Promise<void>
  configure(
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; by?: ChosenBy },
  ): Promise<void>
  /** An agent's own compaction: it runs, with `keep` as its instruction, as
   *  soon as the turn that asked for it ends, and the agent is then told to
   *  carry on with that note. Refused when the program cannot compact or one
   *  is already set or running. */
  compactAtTurnEnd(id: string, keep: string): Promise<void>
  fork(id: string, cursor: string, options?: ProgramAtHand): Promise<ConversationForkAnswer>
  switchProgram(id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void>
  relaunch(id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void>
  /** Starts the conversation over on its own program: a fresh program
   *  session with nothing carried, the history kept on screen above a
   *  Started over note. A running turn is stopped first; a resting
   *  conversation stands again. */
  restart(id: string, program: AgentProgram, by: TurnStopper, options?: { guard?: RelaunchOptions["guard"] }): Promise<void>
  agentInfo(id: string): Promise<ConversationAgentInfoAnswer>
  programs(id: string, programs: readonly AgentProgram[]): Promise<ConversationProgramsAnswer>
  stationPrograms(programs: readonly AgentProgram[], defaultProgram: string): Promise<ConversationProgramsAnswer>
  transcript(id: string): ConversationState | undefined
  readRestingTranscript(source: TranscriptSource, transport: ConversationTransport | undefined, signal?: AbortSignal): Promise<ConversationRow[]>
  subscribe(
    id: string,
    listener: (line: ConversationStreamLine) => void,
  ): () => void
  bootReconcile(): Promise<void>
  armReleasedReturns(): void
  accountSignedIn(program: string, account: string): void
  probeNow(probe: ProbeChoice): Promise<ProbeOutcome>
  nextTryOf(program: string, account: string): number | undefined
  stop(): Promise<void>
}

export type ConversationStartingAgentLifecycle = {
  begin(token: string, identity: { sessionId: string; stationId: string }): void
  beginCommit(token: string): void
  settle(token: string): void
}

type Running = {
  readonly scope: DaemonScope
  readonly sessionId: string
  readonly ledgerId: string
  epoch: number
  client: TransportClient
  readonly transport: ConversationTransport
  readonly effort: ProgramEffort
  readonly toolsListed: Promise<void>
  wornEffort: string | undefined
  state: ConversationState
  turns: KeptTurns
  /** The next occurrence of each turn's words already handed to the
   *  program, by `recordedTurnKey`, for turns it has yet to echo. */
  claimed: Map<string, number>
  transcriptReadGeneration: number
  stop: ConversationStop
  isStopLatched: boolean
  delivering: number
  turnSequence: number
  activity: number
  isTurnOver: boolean
  reasoning: { isLastReasoningOnly: boolean; wasTurnStopped: boolean; isNudged: boolean }
  programQueue: readonly ConversationQueued[]
  continuationStop?: { readonly turn: number; accepted: boolean; settled: boolean }
  nativeContinue: boolean
  prefix: readonly ConversationPrefixRow[]
  handoff: ConversationHandoffRecord | undefined
  readonly stateDir: string | undefined
  resume: unknown
  readonly kept: ConversationKeptFacts
  readonly pages: Map<string, (page: TranscriptPage) => void>
  summaryWrittenAt?: number
  heardLimit?: UsageLimit
  isTurnRefused?: boolean
  heardRefusal?: ProviderRefusal
  heldForAgent?: HeldForAgent
  movedNote?: { readonly at: number; readonly row: ConversationRow }
  lastPrompt?: HandoffPrompt
  recallable?: Recallable
  diagnosticReportedAt?: number
}

/** The person's words that started the running turn, where the history
 *  stood when they went, and whether the program has answered them yet. */
type Recallable = { readonly words: ConversationWithdrawn; readonly rowsBefore: number; hasOutput: boolean }

const isOutput = (event: ConversationEvent): boolean => {
  if (event.kind === "item") return isReplyOrAction(event.item)
  if (event.kind === "request") return true
  return event.kind === "delta" && event.delta.op === "open" && (event.delta.body.kind === "text" || event.delta.body.kind === "tool")
}

const carryOnAfterCompaction = (keep: string): string =>
  `Tend compacted your conversation as you asked. What you asked to keep:\n${keep}\n\nCarry on.`
const compactionFailed = (keep: string, why: string): string =>
  `The compaction you asked for did not run: ${why}. Your conversation is as it was. What you asked to keep:\n${keep}\n\nCarry on.`

const EMPTY_TURN_NUDGE = "Your last turn ended with reasoning only: no reply and no action. Continue where you left off."

const isReasoningOnly = (item: ConversationItem): boolean =>
  item.role === "agent" && item.parts.length > 0 && item.parts.every(part => part.kind === "thinking")

const isReplyOrAction = (item: ConversationItem): boolean =>
  item.role === "agent" && item.parts.some(part => part.kind === "text" && part.text !== "" || part.kind === "tool")

const turnEndOf = (stop: ConversationStop, ended: TurnEnd): TurnEnd => stop.kind === "none" ? ended : { kind: "interrupted", by: stop.by }

type HeldForAgent = ConversationHeld

const CONVERSATION_DIAGNOSTIC_INTERVAL_MS = 60_000
const PROBE_PROMPT = "Reply with one word."
const PROBE_DEADLINE_MS = 5 * 60_000
export const CONTINUE_INSTRUCTION = "Continue the interrupted work."

export { STOP_GRACE_MS }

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

export const boundedStatusRun = (timers: Timers): ProgramStatusRun => async (argv, { env, cwd }) => {
  try {
    return await createVersionProbeRunner({ timers, environment: env, cwd }).run(argv)
  } catch (failure) {
    if (failure instanceof Error) failure.message = failure.message.replace(/^The version probe/, "The status command")
    throw failure
  }
}

export type ConversationChild = { readonly sessionId: string; readonly token: string }

type Dropping = { readonly kind: "failed" | "put-to-rest"; readonly why: string }

type Told = { readonly spoken: () => void; readonly dropped: (dropping: Dropping) => void }

const UNTOLD: Told = { spoken: () => {}, dropped: () => {} }

export const createConversationHost = (options: {
  scope: DaemonScope
  writer: StateWriter
  socketPath: string
  conversationsDirectory: string
  files: Pick<MachineFileStore, "machineId" | "begin" | "append" | "complete" | "discard" | "resolve" | "claim" | "claimedBy" | "releaseSession">
  machineId?: string
  programAdapterBinDirectory?: string
  spawnProcess?: TransportClientOptions["spawn"]
  replayBudget?: TransportClientOptions["replayBudget"]
  timers: Timers
  mainThread?: Pick<MainThreadWatch, "sliced">
  clock: Pick<Clock, "now">
  boot: number
  statusRun?: ProgramStatusRun
  transcriptFileOps?: TranscriptFileOps
  report?: Report
  note?: Report
  launchEnvironment: LaunchEnvironment
  randomId: () => string
  cwd?: () => string
  policy?: ConversationPolicy
  startingAgentLifecycle?: ConversationStartingAgentLifecycle
  turnBegan: (sessionId: string) => void
  personPrompted: (sessionId: string, words: string) => void
  /** Asked as each child starts: settles once that child lists its Tend
   *  tools, when its wait is given up, or when `abandon` aborts; it never
   *  rejects. Every prompt to the child waits on it. */
  toolsListed: (child: ConversationChild, abandon: AbortSignal) => Promise<void>
  /** Asked once when a revive finds the session's working directory gone:
   *  the session's lifecycle owner reprovisions it, and the revive resolves
   *  the directory again. Rejects with why the owner could not. */
  reprovisionLaunch: (sessionId: string) => Promise<void>
  /** Told once when a conversation failed to start the same way twice. */
  startFailed: (notice: StartFailedNotice) => Promise<void>
  gated: (door: string) => boolean
  judgeCall: (sessionId: string, door: string, call: ProgramCall) => Promise<ProgramJudgment>
  /** The machine's memory line: every program start waits in it, sized by
   *  what its program has been seen to use, and launches in its session's
   *  own memory share. */
  memory: Pick<StartMemory, "wait"> & Pick<SessionMemory, "launch">
  /** What a station's role makes a new Tendy's garden. */
  gardenRoleOf: (stationId: string) => GardenRole
}): ConversationHost => {
  const { writer, socketPath, conversationsDirectory, launchEnvironment, startFailed } = options
  const launchOf = (program: AgentProgram, input: AgentLaunchInput) => program.command({ ...input, gated: options.gated(program.id), mcpServers: options.writer.current().agents?.mcpServers })
  const randomId = options.randomId
  const machineFiles = options.files
  const machineId = options.machineId ?? LOCAL_MACHINE_ID
  const startingAgentLifecycle = options.startingAgentLifecycle
  const timers = options.timers
  const diagnose: Report = options.report ?? defaultReport
  const note: Report = options.note ?? inform
  const daemonCwd = options.cwd ?? (() => process.cwd())
  const now = (): number => options.clock.now()
  const programStatus = createProgramStatusReader({ run: options.statusRun ?? boundedStatusRun(options.timers), now })
  const policy = options.policy
  const pathPolicy =
    options.programAdapterBinDirectory === undefined
      ? undefined
      : createProgramAdapterPathPolicy(options.programAdapterBinDirectory)
  const accounts: AccountHomes = policy === undefined ? NO_ACCOUNTS : policy.accounts

  const accountBaseOf = async (
    inherited: Readonly<Record<string, string>>,
    program: string,
    configured: ConversationConfigured | undefined,
  ): Promise<Readonly<Record<string, string>>> => Object.freeze({ ...inherited, ...await accounts.overlayOf(program, configured?.account) })

  const namedAccountOf = (program: string, account: string | undefined): string | undefined =>
    isHomeProgram(program) ? accounts.wornAccountOf(program, account) ?? account : account

  const wornRungOf = (rung: AgentChoice): AgentChoice => {
    const account = namedAccountOf(rung.program, rung.account)
    return account === undefined ? rung : { ...rung, account }
  }

  const running = new Map<string, Running>()
  let updateLease: { id: string; committed: boolean } | undefined
  let admittedStarts = 0
  const closeUpdate = (lease: string): boolean => {
    if (updateLease?.id !== lease) return false
    if (updateLease.committed) return true
    updateLease = undefined
    return false
  }
  const commitUpdate = (lease: string): void => {
    if (updateLease?.id !== lease) speakably("The update hold is no longer active.")
    updateLease.committed = true
  }
  const assertUpdateOpen = (): void => {
    if (updateLease !== undefined) speakably("Tend is waiting to install an update; send the next message after it finishes.")
  }
  const activeForUpdate = (): number => admittedStarts + [...running.values()].filter(entry => {
    const state = entry.state
    return state.status === "starting" || state.status === "running" || state.pendingRequests.length !== 0 || state.busy !== null || state.queue.length !== 0
  }).length
  const holdIfIdle = (): UpdateLease | undefined => {
    assertOpen()
    if (activeForUpdate() !== 0 || updateLease !== undefined) return undefined
    const lease = randomId()
    updateLease = { id: lease, committed: false }
    return { lease, close: () => closeUpdate(lease) }
  }
  const prepareUpdate = async (signal: AbortSignal, waitMs: number): Promise<UpdateLease> => {
    assertOpen()
    if (updateLease !== undefined) speakably("Another update is already waiting for conversations.")
    if (signal.aborted) speakably("The update request ended before conversations settled.")
    const lease = randomId()
    updateLease = { id: lease, committed: false }
    const deadline = now() + waitMs
    try {
      while (activeForUpdate() !== 0) {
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
  const prepareForcedUpdate = async (signal: AbortSignal): Promise<UpdateLease> => {
    assertOpen()
    if (updateLease !== undefined) speakably("Another update is already waiting for conversations.")
    if (signal.aborted) speakably("The update request ended before conversations could be fenced.")
    const lease = randomId()
    updateLease = { id: lease, committed: false }
    if (signal.aborted) {
      closeUpdate(lease)
      speakably("The update request ended before conversations could be fenced.")
    }
    return { lease, close: () => closeUpdate(lease) }
  }
  const transportsById = new Map<string, ConversationTransport>()
  const remember = (program: AgentProgram | undefined): void => {
    if (program?.transport !== undefined) transportsById.set(program.id, program.transport)
  }
  const isTurnActive = (state: ConversationState): boolean => {
    const status = summarizeConversation(state).status
    return status === "running" || status === "waiting"
  }
  const takenAtShutdown = new Map<string, { epoch: number; activeTurn: boolean }>()
  const scope = options.scope.child(() => {
    updateLease = undefined
    for (const [id, entry] of running) {
      takenAtShutdown.set(id, { epoch: entry.epoch, activeTurn: isTurnActive(entry.state) && entry.stop.kind !== "turn" })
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

  const memoryWaiting = new Set<string>()

  const markWaitingForMemory = (id: string, epoch: number, reason: WaitReason): Promise<void> =>
    writer.writeIfChanged((document) => {
      const since = new Date(now()).toISOString()
      const { document: next, changed } = mapRecord(document, id, (session) =>
        session.run?.kind !== "conversation" || session.run.summary.epoch !== epoch
          ? session
          : mapConversationRun(session, (run) => ({ ...run, summary: { ...run.summary, waitingForMemory: { since, for: reason } } })))
      return changed ? next : undefined
    }).then(() => undefined)

  const startWhenMemoryAllows = async (id: string, epoch: number, program: string, by: StartedBy, inLine: () => void): Promise<AgentAdmitted> => {
    let marked: Promise<void> | undefined
    let admitted: AgentAdmitted
    try {
      admitted = await options.memory.wait({
        key: id,
        program,
        by,
        onWaiting: (reason) => {
          memoryWaiting.add(id)
          marked = markWaitingForMemory(id, epoch, reason)
          inLine()
        },
      })
    } finally {
      memoryWaiting.delete(id)
    }
    await marked
    return admitted
  }

  const answeredInLine = async <Value>(what: string, started: Promise<Value>, inLine: Promise<void>, early: Value): Promise<Value> => {
    const first = await Promise.race([started.then((value) => ({ value })), inLine.then(() => undefined)])
    if (first !== undefined) return first.value
    started.then(() => undefined, (error: unknown) => { diagnose(`[tend] ${what} did not start after waiting for memory:`, messageOf(error)) })
    return early
  }

  const withActivityStamp = (before: SessionRecord, after: SessionRecord): SessionRecord => {
    if (after === before || before.run?.kind !== "conversation" || after.run?.kind !== "conversation") return after
    const moved =
      before.run.summary.status !== after.run.summary.status ||
      before.run.summary.pendingRequests !== after.run.summary.pendingRequests
    return moved ? { ...after, lastActiveAt: activityStampAfter(before.lastActiveAt, now()) } : after
  }
  const mapRecord = (document: StateDocument, id: string, map: (session: SessionRecord) => SessionRecord) =>
    mapConversationRecord(document, id, map, withActivityStamp)

  type Subscriber = { listen(line: ConversationStreamLine): void; scope: DaemonScope }
  const subscribers = new Map<string, Set<Subscriber>>()
  const gates = new Map<string, Promise<void>>()
  const nascent = new Map<string, ConversationState>()
  const gateHeld = new Set<string>()
  const refreshing = new Set<string>()
  const reviving = new Set<string>()
  const switching = new Set<string>()
  const governing = new Set<string>()
  const warnedWindows = new Map<string, Set<string>>()
  const movedOnWarning = new Set<string>()
  const returnFailures = new Map<string, number>()
  const returnNotBefore = new Map<string, number>()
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
      refreshing.delete(id)
      reviving.delete(id)
      release()
      if (gates.get(id) === queued) gates.delete(id)
      resumeHeld(id)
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

  const unresolvedCwdWords = (named: string): string => `The working directory "${named}" could not be resolved`

  const canonicalLaunchCwd = async (parentCwd: string, authored: string | undefined): Promise<string> => {
    const named = authored === undefined ? parentCwd : authored
    const canonical = await realpath(resolve(parentCwd, named)).catch(() => {
      speakably(`${unresolvedCwdWords(named)}.`)
    })
    const standing = await stat(canonical).catch(() => {
      speakably(`The working directory "${named}" could not be examined.`)
    })
    if (!standing.isDirectory()) speakably(`The working directory "${named}" is not a directory.`)
    return canonical
  }

  const authoredOver = (
    inherited: Readonly<Record<string, string>>,
    authored: Readonly<Record<string, string>> | undefined,
  ): Readonly<Record<string, string>> => Object.freeze({ ...inherited, ...authored })

  const lookupPathOf = (
    authored: Readonly<Record<string, string>> | undefined,
    derived: Readonly<Record<string, string>> | undefined,
    inherited: Readonly<Record<string, string>>,
  ): string | undefined => authored?.PATH ?? derived?.PATH ?? inherited.PATH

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
      : pathPolicy.environmentFor(lookupPathOf(authored, derived, inherited))),
    TEND_SOCKET: socketPath,
    TEND_SESSION_TOKEN: token,
  })

  const requireInstalled = async (
    program: Pick<AgentProgram, "id" | "label" | "install">,
    executable: string,
    lookupPath: string | undefined,
    cwd: string,
  ): Promise<void> => {
    if ((await resolveExecutable(executable, lookupPath, cwd)) === undefined) speakably(missingProgramSentence(program, executable))
  }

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

  const envelopeFor = (stateDir: string | undefined, handoff: ConversationHandoffRecord | undefined): HandoffEnvelope | undefined =>
    handoff === undefined || stateDir === undefined ? undefined : { nonce: handoff.nonce, history: join(stateDir, HANDOFF_HISTORY_FILE) }
  const envelopeOf = (entry: Running): HandoffEnvelope | undefined => envelopeFor(entry.stateDir, entry.handoff)
  const carriedOf = (entry: Running): CarriedHistory | undefined => {
    const envelope = envelopeOf(entry)
    return envelope === undefined ? undefined : { prefix: entry.prefix, envelope }
  }

  /** The words of a prompt as its echo reads, with the carried history
   *  Tend wraps around a handed-over prompt taken off. */
  const heardWordsOf = (entry: Running, message: string): string =>
    textOfItem(stripHandoffEnvelope({ role: "user", parts: [{ kind: "text", text: message }] }, carriedOf(entry)))

  const stationTitles = stationTitlesOf(() => writer.current())

  const readingIn = (turns: KeptTurns, handoff: ConversationHandoffRecord | undefined): SaidReading =>
    saidReadingIn(turns, handoff, stationTitles)

  const readingOf = (entry: Running): SaidReading => readingIn(entry.turns, entry.handoff)

  /** A history read from a session's program, with who said each row. */
  const stampedHistory = async (sessionId: string, handoff: ConversationHandoffRecord | undefined, rows: readonly ConversationRow[], carried: number): Promise<ConversationRow[]> => {
    const live = running.get(sessionId)
    const turns = live === undefined ? await writer.files.sentTurns(sessionId) : live.turns
    return withSaidRows(readingIn(turns, handoff), rows, carried)
  }

  const readCarried = async (stateDir: string | undefined, handoff: ConversationHandoffRecord | undefined): Promise<ConversationPrefixRow[]> => {
    if (handoff === undefined) return []
    if (stateDir === undefined) throw new Error("The conversation's carried history has no state directory to live in.")
    return readHandoffRows(stateDir, handoff.prefix, options.mainThread ?? UNWATCHED)
  }

  const requireRunning = (id: string): Running => {
    requireConversation(id)
    const current = running.get(id)
    if (current === undefined) {
      throw new SessionResting(id)
    }
    return current
  }

  const broadcast = (id: string, line: ConversationStreamLine): void => {
    for (const listener of [...(subscribers.get(id) ?? [])]) {
      try {
        listener.listen(line)
      } catch {
      }
    }
  }

  const busyStuck = new WeakMap<Running, ProgramBusyReason>()

  const STUCK_MINUTES = String(MAIL_BUSY_STUCK_MS / 60_000)

  const STUCK_LINES: Readonly<Record<ProgramBusyReason, string>> = {
    compacting: clipGlanceLine(`Compaction has run over ${STUCK_MINUTES} minutes; mail to it waits until it ends.`),
    "switching-program": clipGlanceLine(`The program switch has run over ${STUCK_MINUTES} minutes; mail to it waits until it settles.`),
  }

  const isStillBusy = (entry: Running, reason: ProgramBusyReason): boolean =>
    reason === "compacting" ? entry.state.busy !== null : switching.has(entry.sessionId)

  const stuckOver = (entry: Running, summary: ConversationSummary): ConversationSummary => {
    const reason = busyStuck.get(entry)
    if (reason === undefined) return summary
    if (!isStillBusy(entry, reason)) {
      busyStuck.delete(entry)
      return summary
    }
    return { ...summary, statusLine: STUCK_LINES[reason] }
  }

  const unreachableActions = new Set<string>()
  const heldForMemory = new Map<string, string>()

  const UNREACHABLE_LINE = clipGlanceLine("It can't reach its station's actions: its program lists none of them.")

  const unreachableOver = (entry: Running, summary: ConversationSummary): ConversationSummary =>
    unreachableActions.has(entry.sessionId) ? { ...summary, statusLine: UNREACHABLE_LINE } : summary

  const memoryOver = (entry: Running, summary: ConversationSummary): ConversationSummary => {
    const since = heldForMemory.get(entry.sessionId)
    return since === undefined ? summary : { ...summary, waitingForMemory: { since, for: "memory" } }
  }

  const writeSummary = async (
    entry: Running,
    standing: SummaryStanding,
  ): Promise<void> => {
    const held = entry.heldForAgent
    const summarized = memoryOver(entry, unreachableOver(entry, stuckOver(entry, withStop(summarizeConversation(entry.state, entry.kept), entry.stop))))
    const summary = heldSummaryOf(summarized, held)
    await writer.writeIfChanged((document) => {
      const { document: next, changed } = mapRecord(
        document,
        entry.sessionId,
        (session) => {
          if (session.run?.kind !== "conversation") return session
          if (session.run.summary.epoch > entry.epoch) return session
          if (standing === AS_RECORDED) {
            return mapConversationRun(session, (run) => ({ ...withHeld(run, held), summary, rest: session.alive ? NOT_RESTING : run.rest }))
          }
          return mapConversationRun({ ...session, alive: false }, (run) => ({ ...withHeld(run, held), summary, rest: standing }))
        },
      )
      return changed ? next : undefined
    })
  }

  const withHeld = (run: ConversationRunRecord, held: HeldForAgent | undefined): ConversationRunRecord => {
    const { held: _recorded, ...rest } = run
    return held === undefined ? rest : { ...rest, held }
  }

  const SUMMARY_HEARTBEAT_MS = 60_000

  const writeSummaryReported = (entry: Running): void => {
    entry.summaryWrittenAt = now()
    report(entry.scope, () => writeSummary(entry, AS_RECORDED),
      `[tend] a conversation summary write failed for "${entry.sessionId}":`)
  }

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

  const request = async (entry: Running, request: ConversationRequest, options?: { timeoutMs?: number }): Promise<void> => {
    const outcome = await entry.client.send(request, options)
    if (outcome.kind === "refused") speakably(outcome.message)
  }

  type HistoryRead =
    | { readonly kind: "complete"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }
    | { readonly kind: "incomplete"; readonly failure?: string }

  const withReadFailure = (state: ConversationState, failure: string): ConversationState =>
    withSystemNote(state, `Tend can no longer re-read this conversation's transcript: ${failure} The card shows what was read last.`)

  const systemNoteRow = (text: string): ConversationRow => ({ item: { role: "note", parts: [{ kind: "note", text, note: "system" }] } })

  const withMovedNote = (entry: Running, rows: ConversationRow[]): ConversationRow[] => {
    const moved = entry.movedNote
    if (moved === undefined || rows.includes(moved.row)) return rows
    const at = Math.min(moved.at, rows.length)
    return [...rows.slice(0, at), moved.row, ...rows.slice(at)]
  }

  const withSystemNote = (state: ConversationState, text: string): ConversationState => {
    const said = state.items.some(row =>
      row.item.role === "note" && row.item.parts.some(part => part.kind === "note" && part.text === text))
    return said ? state : withItems(state, [...state.items, systemNoteRow(text)])
  }

  const historySourceOf = (entry: Running): string => {
    try {
      const file = entry.stateDir === undefined ? undefined : entry.transport.transcript?.file(entry.stateDir, entry.resume)
      if (file !== undefined) return file
    } catch {  }
    return entry.resume === undefined ? "the program's own store" : `the program's own session ${JSON.stringify(entry.resume)}`
  }

  const readHistory = async (entry: Running, runOverride?: ConversationRun): Promise<HistoryRead> => {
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
        if (now() >= deadline) {
          expired = true
          return incomplete()
        }
        if (outcome.kind === "refused") {
          return incomplete(left ? undefined : `[tend] a settle reconcile could not re-read "${entry.sessionId}": ${outcome.message}`)
        }
        const landed = await Promise.race([page.promise, stopped.promise])
        if (landed === undefined) return incomplete()
        if (controller.signal.aborted || now() >= deadline) {
          if (now() >= deadline) expired = true
          return incomplete()
        }
        const decision = advancePages(rows, cursor, seen, landed, TRANSCRIPT_MAX_ROWS)
        if (decision.kind === "refused") {
          return incomplete(`[tend] a settle reconcile read an incomplete transcript for "${entry.sessionId}": ${decision.message}`)
        }
        droppedRows += decision.dropped ?? 0
        if (decision.kind === "complete") {
          return droppedRows === 0
            ? { kind: "complete", rows: decision.rows }
            : { kind: "complete", rows: decision.rows, unread: { bytes: 0, rows: droppedRows, source: historySourceOf(entry) } }
        }
        if (seen.size >= TRANSCRIPT_MAX_ROWS) {
          return incomplete(`[tend] a settle reconcile read too many pages of "${entry.sessionId}" and stopped.`)
        }
        seen.add(decision.cursor)
        cursor = decision.cursor
        rows = decision.rows
        entry.pages.delete(sent.commandId)
        commandId = undefined
      }
    }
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
          },
        )
        if (controller.signal.aborted || now() >= deadline) {
          if (now() >= deadline) expired = true
          return incomplete()
        }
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
    if (cleanupFailure !== undefined) {
      diagnose(`[tend] the history read for "${entry.sessionId}" did not close cleanly:`, messageOf(cleanupFailure))
      return { kind: "incomplete" }
    }
    return decided ?? { kind: "incomplete" }
  }

  const refreshFacts = async (entry: Running): Promise<void> => {
    const outcome = await entry.client.send({ kind: "describe" })
    if (outcome.kind === "refused") diagnose(`[tend] a settle reconcile could not re-read the program's facts for "${entry.sessionId}": ${outcome.message}`)
  }

  type ReconcileOutcome = "replaced" | "superseded" | "incomplete"

  const invalidateTranscriptReads = (entry: Running): number => ++entry.transcriptReadGeneration

  const reconcile = async (entry: Running): Promise<ReconcileOutcome> => {
    const generation = invalidateTranscriptReads(entry)
    const [read] = await Promise.all([readHistory(entry), refreshFacts(entry)])
    if (running.get(entry.sessionId) !== entry || entry.transcriptReadGeneration !== generation) return "superseded"
    if (read.kind === "incomplete") {
      if (read.failure !== undefined) {
        entry.state = withReadFailure(entry.state, read.failure)
        broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
        await writeSummary(entry, AS_RECORDED)
      }
      return "incomplete"
    }
    const rows = read.unread === undefined ? read.rows : [systemNoteRow(unreadOnCardText(read.unread)), ...read.rows]
    entry.state = withItems(entry.state, withMovedNote(entry, withSaidRows(readingOf(entry), canonicalRows(entry.prefix, rows, envelopeOf(entry)), entry.prefix.length)))
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    await writeSummary(entry, AS_RECORDED)
    return "replaced"
  }

  const handleExit = async (
    entry: Running,
    exit: { code: number | null; reason?: string },
  ): Promise<void> => {
    if (running.get(entry.sessionId) !== entry) return
    running.delete(entry.sessionId)
    const dropped = takeHeld(entry.sessionId)
    const endsTurn = entry.state.status === "running"
    entry.state = withExit(entry.state, exit)
    if (endsTurn) entry.state = { ...entry.state, turnEnd: turnEndOf(entry.stop, { kind: "exited", code: exit.code }) }
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    try {
      await writeSummary(entry, NOT_RESTING)
    } finally {
      letGo(entry.sessionId, dropped, { kind: "failed", why: "its agent program exited" })
    }
  }

  const withoutEnvelope = (entry: Running, event: ConversationEvent): ConversationEvent =>
    event.kind === "item" && event.item.role === "user" && entry.handoff !== undefined
      ? { ...event, item: stripHandoffEnvelope(event.item, carriedOf(entry)) }
      : event

  const heardOf = (entry: Running, event: ConversationEvent): HeardEvent => {
    if (event.kind === "queue") return { ...event, queued: [...withQueuedSaid(readingOf(entry), entry.state.items, event.queued), ...heldQueueOf(entry.sessionId)] }
    if (event.kind === "item") return { kind: "item", ...withSaidAfter(readingOf(entry), entry.state.items, event) }
    if (event.kind === "request" && event.ask.timeoutMs !== undefined) {
      armAskExpiry(entry, event.ask.requestId, event.ask.timeoutMs)
      return { ...event, ask: { ...event.ask, expiresAt: new Date(now() + event.ask.timeoutMs).toISOString() } }
    }
    return event
  }

  const armAskExpiry = (entry: Running, requestId: string, timeoutMs: number): void => {
    if (!entry.scope.accepting) return
    entry.scope.runFork(foreignCallback<void>((settle) => {
      const timer = timers.setTimeout(() => { settle.succeed(undefined) }, timeoutMs)
      return () => { timers.clearTimeout(timer) }
    }).pipe(Effect.andThen(Effect.sync(() => {
      if (running.get(entry.sessionId) !== entry || !entry.state.pendingRequests.some(ask => ask.requestId === requestId)) return
      handleDecoded(entry, { events: [{ kind: "answered", requestId }] })
    }))))
  }

  const deliveredPage = (entry: Running, event: ConversationEvent): boolean => {
    if (event.kind !== "history" || event.commandId === undefined) return false
    const waiting = entry.pages.get(event.commandId)
    if (waiting === undefined) return false
    waiting({ items: event.items, ...(event.next === undefined ? {} : { next: event.next }) })
    return true
  }

  const continuationReady = (entry: Running): boolean =>
    entry.continuationStop?.turn === entry.turnSequence && entry.continuationStop.accepted && entry.continuationStop.settled &&
    entry.state.status === "idle" && entry.state.busy === null && entry.state.pendingRequests.length === 0

  const hearContinuation = (entry: Running, event: ConversationEvent): void => {
    if (event.kind === "status" && event.status === "running" && entry.state.status !== "running") {
      entry.turnSequence += 1
      entry.activity += 1
      entry.continuationStop = undefined
    }
    if (event.kind === "settled" && entry.continuationStop?.turn === entry.turnSequence) entry.continuationStop.settled = true
    if (event.kind === "described" && event.program.settings !== undefined) {
      entry.nativeContinue = event.program.settings.some(setting => setting.id === RESERVED_SETTINGS.continue && setting.kind === "action")
    }
  }

  const projectContinuation = (entry: Running): boolean => {
    const next = withEffortSetting(
      withContinueAction(entry.state, continuationReady(entry)),
      entry.effort,
      entry.wornEffort,
    )
    if (next === entry.state) return false
    entry.state = next
    return true
  }

  const publishContinuation = (entry: Running): void => {
    if (running.get(entry.sessionId) !== entry || !projectContinuation(entry)) return
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    writeSummaryReported(entry)
  }

  const consumeStoppedTurnIfCurrent = (entry: Running, stopped: Running["continuationStop"]): void => {
    if (entry.continuationStop !== stopped) return
    entry.continuationStop = undefined
    publishContinuation(entry)
  }

  const canRetryStoppedTurn = (
    entry: Running,
    stopped: NonNullable<Running["continuationStop"]>,
    refusal: Extract<CommandOutcome, { kind: "refused" }>,
  ): boolean => refusal.untaken === true && running.get(entry.sessionId) === entry &&
    entry.turnSequence === stopped.turn && entry.continuationStop === undefined

  const statusesHeard = new WeakMap<Running, number>()
  const markedRunning = new WeakSet<Running>()

  const passTurnEdge = (entry: Running, status: ConversationState["status"]): void => {
    if (status === "running" && entry.state.status !== "running") {
      entry.stop = NO_STOP
      entry.reasoning = { ...entry.reasoning, isLastReasoningOnly: false, wasTurnStopped: false }
      entry.state = { ...entry.state, turnEnd: null }
    }
    if (status !== "running" && entry.state.status === "running") entry.state = { ...entry.state, turnEnd: turnEndOf(entry.stop, { kind: "ended" }) }
  }

  const wearStatus = (entry: Running, status: "idle" | "running"): void => {
    if (status === "running") invalidateTranscriptReads(entry)
    passTurnEdge(entry, status)
    entry.state = reduceConversationEvent(entry.state, { kind: "status", status }).state
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    writeSummaryReported(entry)
  }

  const markRunning = (entry: Running): void => {
    wearStatus(entry, "running")
    markedRunning.add(entry)
    entry.activity += 1
    options.turnBegan(entry.sessionId)
  }

  const programOf = (entry: Running): string => {
    const run = requireConversation(entry.sessionId).session.run
    return run?.kind === "conversation" ? run.program : ""
  }

  const gateAsk = (entry: Running, ask: ConversationAskRequest, gated: GatedAsk): void => {
    const door = programOf(entry)
    report(entry.scope, () => answerGatedAsk({
      judge: (call) => options.judgeCall(entry.sessionId, door, call),
      answer: (value) => request(entry, { kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value }, ...(ask.detail === undefined ? {} : { detail: ask.detail }) }),
      tell: (text) => speakInto(entry.sessionId, text, entry.transport.deliveries.includes("steer") ? "steer" : "queue", "now", BY_TEND).then(() => undefined),
    }, gated), `[tend] the gate could not answer an ask in "${entry.sessionId}":`)
  }

  const handleDecoded = (entry: Running, decoded: DecodedFrame): void => {
    if (running.get(entry.sessionId) !== entry) return
    let coarse = false
    let settled = false
    let nudgeEmptyTurn = false
    let isRestopped = false
    const hadOpenAsk = entry.state.pendingRequests.length > 0
    let exited: { code: number | null; reason?: string } | undefined
    for (const echoed of decoded.events) {
      const unwrapped = withoutEnvelope(entry, echoed)
      if (deliveredPage(entry, unwrapped)) continue
      if (unwrapped.kind === "item" && unwrapped.item.role === "user") consumed(entry, textOfItem(unwrapped.item))
      if (unwrapped.kind === "resume") { persistResume(entry, unwrapped.resume); continue }
      if (unwrapped.kind === "exited") { exited = { code: unwrapped.code, ...(unwrapped.reason === undefined ? {} : { reason: unwrapped.reason }) }; continue }
      if (unwrapped.kind === "request" && unwrapped.gated !== undefined && options.gated(programOf(entry))) { gateAsk(entry, unwrapped.ask, unwrapped.gated); continue }
      const event: ConversationEvent = unwrapped.kind === "request" ? { kind: "request", ask: unwrapped.ask } : unwrapped
      const isRunningEdge = event.kind === "status" && event.status === "running" && entry.state.status !== "running"
      hearContinuation(entry, event)
      if (entry.recallable !== undefined && isOutput(event)) entry.recallable.hasOutput = true
      if (isRunningEdge) options.turnBegan(entry.sessionId)
      if (event.kind === "item" || (event.kind === "status" && event.status === "running")) invalidateTranscriptReads(entry)
      if (event.kind === "status") passTurnEdge(entry, event.status)
      if (isRunningEdge && entry.isStopLatched) {
        entry.stop = { kind: "turn", by: "person" }
        isRestopped = true
      }
      if (event.kind === "status" && event.status !== "running") entry.reasoning.wasTurnStopped = entry.stop.kind !== "none"
      if (event.kind === "status" && event.status !== "running") entry.stop = NO_STOP
      if (event.kind === "item" && event.item.role === "agent") {
        entry.reasoning.isLastReasoningOnly = isReasoningOnly(event.item)
        if (isReplyOrAction(event.item)) entry.reasoning.isNudged = false
      }
      if (event.kind === "settled") settled = true
      if (event.kind === "settled" && isEmptyTurn(entry, hadOpenAsk)) nudgeEmptyTurn = true
      if (event.kind === "settled") consumedAtSettle(entry)
      if (event.kind === "settled" || event.kind === "status") entry.isTurnOver = event.kind === "settled" || event.status !== "running"
      if (event.kind === "settled" || event.kind === "status") statusesHeard.set(entry, (statusesHeard.get(entry) ?? 0) + 1)
      if (event.kind === "status") markedRunning.delete(entry)
      if (event.kind === "queue") entry.programQueue = withQueuedSaid(readingOf(entry), entry.state.items, event.queued)
      if (event.kind === "limit") {
        entry.heardLimit = graverLimit(entry.heardLimit, event.limit)
        entry.isTurnRefused = entry.isTurnRefused === true || event.isTurnRefused === true
      }
      if (event.kind === "refusal") entry.heardRefusal = event.refusal
      const heard = heardOf(entry, event)
      const reduction = reduceConversationEvent(entry.state, heard)
      entry.state = reduction.state
      reportConversationDiagnostic(entry, reduction.diagnostic, diagnose, now())
      coarse ||= reduction.coarse
      const progress = progressOf(heard)
      if (progress !== undefined) broadcast(entry.sessionId, { type: "progress", revision: entry.state.revision, event: progress })
    }
    coarse = projectContinuation(entry) || coarse
    if (exited !== undefined) {
      const finalExit = exited
      const progress = progressOf({ kind: "exited", ...finalExit })
      if (progress !== undefined) broadcast(entry.sessionId, { type: "progress", revision: entry.state.revision, event: progress })
      report(entry.scope, () => handleExit(entry, finalExit), `[tend] a conversation exit could not be recorded for "${entry.sessionId}":`)
      return
    }
    if (coarse) {
      broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
      writeSummaryReported(entry)
    } else if (now() - (entry.summaryWrittenAt ?? 0) >= SUMMARY_HEARTBEAT_MS) {
      writeSummaryReported(entry)
    }
    if (isRestopped) report(operations, () => acknowledged(entry, interrupt(entry, "person")), `[tend] a turn "${entry.sessionId}" started after its stop could not be stopped again:`)
    if (nudgeEmptyTurn) {
      entry.reasoning.isNudged = true
      report(entry.scope, () => speakInto(entry.sessionId, EMPTY_TURN_NUDGE, "queue", "now", BY_TEND).then(() => undefined), `[tend] the empty-turn nudge could not be sent to "${entry.sessionId}":`)
    }
    if (settled && markedRunning.has(entry)) {
      markedRunning.delete(entry)
      wearStatus(entry, "idle")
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
    compactIfAsked(entry)
    drainHeld(entry)
    armRelease(entry)
  }

  const standUpChild = async (input: {
    sessionId: string
    epoch: number
    token: string
    draft: string
    sent?: readonly string[]
    transport: ConversationTransport
    effort: ProgramEffort
    wornEffort: string | undefined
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
    const turns = await writer.files.sentTurns(input.sessionId).catch((error: unknown) => {
      diagnose(`[tend] the sent turns of "${input.sessionId}" could not be read; its messages read from their text: ${messageOf(error)}`)
      return new Map()
    })
    const childScope = incarnations.child()
    const ledgerId = ledgerIdOf(input.sessionId, input.epoch)
    const abandon = new AbortController()
    childScope.own(() => abandon.abort())
    const toolsListed = options.toolsListed({ sessionId: input.sessionId, token: input.token }, abandon.signal)
    let client: TransportClient
    let launch: ScopedLaunch | undefined
    try {
      launch = await options.memory.launch(input.sessionId, { executable: input.executable, args: input.args, env: input.env })
      client = await spawnTransport({
        executable: launch.executable,
        args: launch.args,
        cwd: input.cwd,
        env: launch.env,
      }, {
        scope: childScope,
        transport: input.transport,
        ...(input.resume === undefined ? {} : { resume: input.resume }),
        ...(input.skills === undefined ? {} : { skills: input.skills }),
        spawn: options.spawnProcess,
        timers,
        now,
        report: diagnose,
        processGroup: { ledger: processGroupLedger(conversationsDirectory, ledgerId, options.boot) },
        ...(options.replayBudget === undefined ? {} : { replayBudget: options.replayBudget }),
      })
      const [spawned, scoped] = [client, launch]
      childScope.own(async () => {
        await spawned.closed.catch(() => {})
        scoped.ended()
      })
      launch.running(client.pid())
    } catch (error) {
      try { await childScope.close() }
      catch (cleanup) { throw new AggregateError([error, cleanup], "Conversation startup and cleanup failed.") }
      finally { launch?.ended() }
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
      effort: input.effort,
      toolsListed,
      wornEffort: input.wornEffort,
      state: {
        ...initialConversationState(input.epoch, input.draft, input.transport.deliveries, input.sent),
        status: "idle",
        items: withSaidRows(readingIn(turns, input.handoff), input.prefix ?? [], (input.prefix ?? []).length),
      },
      turns,
      claimed: new Map(),
      transcriptReadGeneration: 0,
      stop: NO_STOP,
      isStopLatched: false,
      delivering: 0,
      turnSequence: 0,
      activity: 0,
      isTurnOver: true,
      reasoning: { isLastReasoningOnly: false, wasTurnStopped: false, isNudged: false },
      programQueue: [],
      nativeContinue: false,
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

  const adopt = (entry: Running): void => {
    const held = conversationRunOf(entry.sessionId)?.held
    if (held !== undefined) entry.heldForAgent = held
    running.set(entry.sessionId, entry)
    entry.scope.own(entry.client.decoded(decoded => handleDecoded(entry, decoded)))
    watchExit(entry)
    forgetReturnFailures(entry.sessionId)
    routeSoon(entry)
    armRelease(entry)
  }

  type Provisional = { committed: boolean; failure: unknown }

  const provisionalDecode = (entry: Running, decoded: DecodedFrame, provisional: Provisional): void => {
    for (const echoed of decoded.events) {
      const event = withoutEnvelope(entry, echoed)
      if (deliveredPage(entry, event)) continue
      if (event.kind === "resume") { entry.resume = event.resume; continue }
      if (event.kind === "exited") { provisional.failure = new Error(`The agent program exited (${String(event.code)}) during the switch.`); continue }
      hearContinuation(entry, event)
      const reduction = reduceConversationEvent(entry.state, heardOf(entry, event))
      entry.state = reduction.state
    }
    projectContinuation(entry)
  }

  const watchProvisional = (entry: Running, provisional: Provisional): void => {
    entry.scope.own(entry.client.decoded((decoded) => {
      if (provisional.committed) { handleDecoded(entry, decoded); return }
      provisionalDecode(entry, decoded, provisional)
    }))
  }

  const seed = async (entry: Running): Promise<void> => {
    const seeded = await reconcile(entry)
    if (seeded === "incomplete") speakably(`The conversation's transcript could not be read; the session did not start.`)
    assertOpen()
  }

  const takeChild = (entry: Running): Promise<void> => entry.scope.close()

  const startLane = async (
    entry: Running,
    bring: () => Promise<void>,
    rollback: readonly ((failure: unknown) => Promise<void>)[],
  ): Promise<void> => {
    try {
      adopt(entry)
      await bring()
    } catch (error) {
      if (running.get(entry.sessionId) === entry) running.delete(entry.sessionId)
      const failures: unknown[] = [error]
      for (const step of rollback) {
        try {
          await step(error)
        } catch (cleanup) {
          failures.push(cleanup)
        }
      }
      if (failures.length === 1) throw error
      throw new AggregateError(failures, `The conversation "${entry.sessionId}" did not start and its cleanup did not finish.`)
    }
  }

  const skillFiles = openConversationSkills()
  const recheckSkillFolders = (recorded: string | undefined, id: string): void => {
    if (recorded !== undefined) skillFiles.launching(recorded)
    skillFiles.launching(stateDirOf(id))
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
    routed: Routed | undefined,
    begins: ConversationBegins,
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
    const spawnAccount = namedAccountOf(input.program.id, input.account)
    const configured: ConversationConfigured = {
      ...(input.model === undefined ? {} : { model: input.model }),
      ...(input.thinkingLevel === undefined ? {} : { thinkingLevel: input.thinkingLevel }),
      ...(spawnAccount === undefined ? {} : { account: spawnAccount }),
    }
    const displayName = input.displayName
    const subtitle = input.subtitle
    const refs = input.refs
    const cwd = input.cwd
    const parentCwd = daemonCwd()
    const authoredEnv = input.env === undefined ? undefined : Object.freeze({ ...input.env })
    const inherited = launchEnvironment.variables()
    const station = writer
      .current()
      .stations.find((candidate) => candidate.id === stationId)
    if (station === undefined) {
      speakably(`The station "${stationId}" is not on the board.`)
    }
    const actualCwd = await canonicalLaunchCwd(parentCwd, cwd)
    await mkdir(conversationsDirectory, { recursive: true, mode: 0o700 })
    await chmod(conversationsDirectory, 0o700)
    const id = `sess-${randomId().slice(0, 13)}`
    const token = mintToken()
    const stateDir = stateDirOf(id)
    const inLine = Promise.withResolvers<void>()
    const started = withGate(id, async () => {
      const prepared = await prepareLaunchFiles(conversationsDirectory, id, input.program.files, syncOwnerDirectory)
      try {
      await mkdir(stateDir, { mode: 0o700 })
      const carried = input.handoff === undefined
        ? undefined
        : carriedRowsOf(input.handoff.history, input.handoff.note, join(stateDir, HANDOFF_HISTORY_FILE), new Date(now()).toISOString())
      const handoff: ConversationHandoffRecord | undefined = input.handoff === undefined || carried === undefined
        ? undefined
        : { lifecycle: "pending", from: input.handoff.from, nonce: handoffNonce(randomId()), prefix: await writeHandoffFiles(stateDir, carried.rows, carried.whole) }
      const ownSources = conversationSkillsOf(input.skills ?? {}, input.program.skills)
      const programSkills = await skillFiles.writeSkills(stateDir, input.program.skills)
      const ownSkills = await skillFiles.writeSkills(stateDir, ownSources)
      const skills = launchSkillsOf(stateDir, programSkills, ownSkills)
      const base = await accountBaseOf(inherited, input.program.id, configured)
      const environment = authoredOver(base, authoredEnv)
      const launch = launchOf(input.program, { newId: randomId, stateDir, files: prepared.files, environment, wear: wearOf(configured), ...(skills === undefined ? {} : { skills }) })
      await requireInstalled(input.program, launch.executable, lookupPathOf(authoredEnv, launch.env, base), actualCwd)
      const recordedLaunch: ConfiguredAgentLaunchRecord = {
        kind: "configured-agent",
        ...(cwd === undefined ? {} : { cwd }),
        ...(authoredEnv === undefined ? {} : { env: { ...authoredEnv } }),
        skills: ownSkills,
      }
      const childEnv = effectiveEnv(base, launch.env, authoredEnv, token)
      const access = await captureAccess(input.program, {
        stateDir,
        cwd: actualCwd,
        environment: childEnv,
        epoch: 1,
      })
      await writer.write((document: StateDocument) => {
        input.guard?.()
        if (!document.stations.some((candidate) => candidate.id === stationId)) {
          speakably(`The station "${stationId}" is not on the board.`)
        }
        requireStartable(document, input.parent, stationId, options.gardenRoleOf)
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
                      callsign: callsignOf(id, takenCallsigns(linked)),
                      displayName,
                      ...(subtitle === undefined ? {} : { subtitle }),
                      ...(refs === undefined ? {} : { refs }),
                      identityRevision: 0,
                      alive: begins === "running",
                      machine: machineId,
                      terminal: input.program.id,
                      terminalSessionId: null,
                      token,
                      launch: recordedLaunch,
                      card: { station: null, agent: null },
                      asks: [],
                      board: boardOfRole(options.gardenRoleOf(stationId)),
                      ...(input.lifecycleOwner === undefined
                        ? {}
                        : { lifecycleOwner: input.lifecycleOwner }),
                      createdAt: spawnedAt,
                      lastActiveAt: spawnedAt,
                      ...(input.parent === undefined ? {} : { parentId: input.parent.id }),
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
                        summary: begunSummary(begins, summarizeConversation(
                          initialConversationState(1),
                          input.kept ?? {},
                        )),
                        keepAlive: input.keepAlive,
                        ...(input.seat === undefined ? {} : { seat: input.seat }),
                        rest: NOT_RESTING,
                        ...(Object.keys(configured).length === 0 ? {} : { configured }),
                        ...(routed?.home === undefined ? {} : { home: routed.home }),
                        ...(routed?.leftFrom === undefined ? {} : { leftFrom: routed.leftFrom }),
                      },
                    },
                  ],
                }
              : candidate,
          ),
        }
      })
      if (begins === "resting") {
        inLine.resolve()
        return { id }
      }
      if (handoff === undefined) nascent.set(id, initialConversationState(1, input.draft ?? "", transport.deliveries))
      const removeRecord = async (): Promise<void> => {
        await writer
          .write((document: StateDocument) => {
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
      let admitted: AgentAdmitted | undefined
      try {
        admitted = await startWhenMemoryAllows(id, 1, input.program.id, input.by, inLine.resolve)
        entry = await standUpChild({
          sessionId: id,
          epoch: 1,
          token,
          draft: input.draft ?? "",
          transport,
          effort: input.program.effort,
          wornEffort: configured.thinkingLevel ?? input.program.launchWear?.effort,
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
        admitted.running(entry.client.pid())
        if (!scope.accepting) {
          await takeChild(entry)
          speakably("The daemon is stopping.")
        }
      } catch (error) {
        admitted?.running(null)
        await removeRecord()
        throw error
      }
      if (input.prompt !== undefined && input.prompt.message !== "") markRunning(entry)
      await startLane(entry, async () => {
        const worn = await wearConfigured(entry, configured)
        if (worn !== undefined) speakably(`The conversation refused its configuration: ${worn}.`)
        await seed(entry)
        writeSummaryReported(entry)
        if (input.prompt !== undefined && input.prompt.message !== "") {
          const outcome = await sendPrompt(entry, { kind: "prompt", message: input.prompt.message, delivery: "start" }, input.prompt.voice)
          if (outcome.kind === "refused") speakably(`The conversation refused its first prompt: ${outcome.message}.`)
        }
      }, [() => takeChild(entry), () => removeRecord()])
      return { id }
      } catch (error) {
        if (!(error instanceof OwnerFileCommitUncertainError) && !writer.current().stations.some(station => station.sessions.some(session => session.id === id))) {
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
    return answeredInLine(`the conversation "${id}"`, started, inLine.promise, { id })
  }

  const wearConfigured = async (
    entry: Running,
    configured: ConversationConfigured,
  ): Promise<string | undefined> => {
    for (const change of wornChanges(configured).filter((worn) => worn.setting !== RESERVED_SETTINGS.effort || entry.effort.kind === "live")) {
      const outcome = await entry.client.send({ kind: "configure", ...change })
      if (outcome.kind === "refused") return outcome.message
    }
    return undefined
  }

  const stopResting = async (id: string, entry: Running, cause: TurnStopper | "idle"): Promise<void> => {
    const isTurnCut = entry.state.status === "running"
    running.delete(id)
    const { kept, dropped } = takeAtRest(id)
    try {
      entry.stop = { kind: "child", by: cause === "person" ? "person" : "tend" }
      await writeSummary(entry, AS_RECORDED)
      await takeChild(entry)
      entry.state = isTurnCut ? { ...withRest(entry.state), turnEnd: turnEndOf(entry.stop, { kind: "ended" }) } : withRest(entry.state)
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry, cause === "idle" ? RELEASED : NOT_RESTING)
      if (cause === "idle") armRouting()
    } finally {
      keepAtRest(id, kept)
      letGo(id, dropped, { kind: "put-to-rest", why: "it was put to rest" })
    }
  }

  const rest = async (id: string, by: TurnStopper): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      const entry = running.get(id)
      if (entry === undefined) return
      await stopResting(id, entry, by)
    })

  const isReleasable = (entry: Running): boolean =>
    entry.state.status === "idle" && entry.state.busy === null && entry.state.pendingRequests.length === 0 &&
    entry.state.backgroundTasks === 0 && entry.programQueue.length === 0 && heldQueueOf(entry.sessionId).length === 0 &&
    conversationRunOf(entry.sessionId)?.keepAlive === false

  const release = (entry: Running, activity: number): Promise<void> =>
    withGate(entry.sessionId, async () => {
      if (running.get(entry.sessionId) !== entry || entry.activity !== activity || !isReleasable(entry)) return
      await stopResting(entry.sessionId, entry, "idle")
    })

  const releaseArmed = new WeakMap<Running, number>()

  const armRelease = (entry: Running): void => {
    const minutes = writer.current().agents?.release?.afterIdleMinutes
    if (minutes === undefined || !entry.scope.accepting || !isReleasable(entry) || releaseArmed.get(entry) === entry.activity) return
    const activity = entry.activity
    releaseArmed.set(entry, activity)
    entry.scope.runFork(foreignCallback<void>((settle) => {
      const timer = timers.setTimeout(() => { settle.succeed(undefined) }, minutes * 60_000)
      return () => { timers.clearTimeout(timer) }
    }).pipe(Effect.andThen(Effect.sync(() => {
      if (releaseArmed.get(entry) === activity) releaseArmed.delete(entry)
      report(operations, () => release(entry, activity), `[tend] the idle conversation "${entry.sessionId}" could not be released:`)
    }))))
  }

  let releaseMinutes = writer.current().agents?.release?.afterIdleMinutes
  scope.own(writer.subscribe((document) => {
    const minutes = document.agents?.release?.afterIdleMinutes
    if (minutes === releaseMinutes) return
    releaseMinutes = minutes
    for (const entry of running.values()) {
      entry.activity += 1
      armRelease(entry)
    }
  }))

  const deleteArchived = async (
    id: string,
    source: TranscriptSource,
  ): Promise<void> =>
    withGate(id, async () => {
      broadcast(id, { type: "end" })
      for (const subscriber of subscribers.get(id) ?? []) void subscriber.scope.close().catch(reportClose(`a stream on the deleted conversation "${id}"`))
      subscribers.delete(id)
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
      const base = await accountBaseOf(inherited, program.id, run.configured)
      const pinned = await skillFiles.prepareReviveSkills(skillStateDir(stateDir), run.skills, launch.skills, program.skills)
      const manifest = await prepareReviveFiles(conversationsDirectory, id, run.files, program.files, syncOwnerDirectory)
      const skills = launchSkillsOf(stateDir, pinned.program, pinned.conversation)
      const derived = launchOf(program, { newId: randomId,
        stateDir,
        files: launchFilePaths(conversationsDirectory, id, manifest),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
        environment: authoredOver(base, launch.env),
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
        run: { ...run, skills: pinned.program, ...(manifest === undefined ? {} : { files: manifest }) },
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
        durableLaunch = rebaseLaunchPath(launch, run.sessionFile, target)
      }
      const { sessionFile: _file, resume: _stale, ...rest } = run
      migrated = { ...rest, stateDir }
    }
    const pinned = await skillFiles.prepareReviveSkills(skillStateDir(stateDir), migrated.skills, undefined, program.skills)
    const manifest = await prepareReviveFiles(conversationsDirectory, id, run.files, program.files, syncOwnerDirectory)
    migrated = { ...migrated, skills: pinned.program, ...(manifest === undefined ? {} : { files: manifest }) }
    const skills = launchSkillsOf(stateDir, pinned.program, pinned.conversation)
    const base = await accountBaseOf(inherited, program.id, run.configured)
    const derived = launchOf(program, { newId: randomId,
      stateDir,
      files: launchFilePaths(conversationsDirectory, id, manifest),
      ...(migrated.resume === undefined ? {} : { resume: migrated.resume }),
      environment: authoredOver(base, launch.env),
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

  const wearingOf = (choice: AgentChoice): Pick<RelaunchOptions, "targetModel" | "effort" | "account"> => ({
    ...(choice.model === undefined ? {} : { targetModel: { value: modelValueOf(choice.model) } }),
    ...(choice.effort === undefined ? {} : { effort: choice.effort }),
    account: choice.account ?? OWN_ACCOUNT,
  })

  type HomeDue = { readonly program: AgentProgram; readonly choice: AgentChoice; readonly reason: string; readonly routed: Routed }

  const homeDueOf = (id: string): HomeDue | undefined => {
    if (policy === undefined || running.has(id)) return undefined
    const found = requireConversation(id)
    const run = found.session.run
    const ladder = run?.kind === "conversation" ? ladderOf(policy, found.stationId, run) : undefined
    if (found.session.alive || run?.kind !== "conversation" || ladder === undefined) return undefined
    const decision = decisionOf(policy, ladder, run, { kind: "idle" })
    if (decision.kind !== "move") return undefined
    const program = policy.programOf(found.stationId, decision.to.program)
    if (program === undefined) return undefined
    return { program, choice: decision.to, reason: upReasonOf(run, decision.to, program.label ?? program.id), routed: routedTo(ladder, run, decision.to, undefined) }
  }

  const reviveHome = async (id: string, options: ReviveOptions, home: HomeDue): Promise<boolean> => {
    const hasMoved = await relaunch(id, home.program, {
      guard: (record) => { requireExpectedRevision(record, options.expectedInputRevision) },
      ...(options.program === undefined ? {} : { source: options.program }),
      ...wearingOf(home.choice),
      reason: home.reason,
      routed: home.routed,
    }).catch((error: unknown) => {
      diagnose(`[tend] the conversation "${id}" could not revive on the agent it came from, so it revives where it rested:`, messageOf(error))
      return false
    })
    if (hasMoved && options.then === "continue") await continueInterruptedTurn(id)
    return hasMoved
  }

  const reprovisionGoneCwd = async (id: string, ambientCwd: AmbientCwd): Promise<void> => {
    const { session } = requireConversation(id)
    if (ambientCwd.kind === "unavailable" || session.alive) return
    const named = session.launch.cwd ?? ambientCwd.cwd
    const isGone = await realpath(resolve(ambientCwd.cwd, named)).then(() => false, () => true)
    if (!isGone) return
    await options.reprovisionLaunch(id).catch((error: unknown) => {
      speakably(`${unresolvedCwdWords(named)}; its station could not reprovision it: ${messageOf(error)}`)
    })
  }

  const failedStarts = new Map<string, { readonly reason: string; readonly times: number }>()

  const failedStartOf = (id: string): string | undefined => {
    const session = writer.current().stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === id)
    const run = session?.run
    return session?.alive === false && run?.kind === "conversation" && run.rest.kind === "failed-start" ? run.rest.reason : undefined
  }

  const reopenFresh = async (id: string, options: ReviveOptions): Promise<boolean> => {
    const found = requireConversation(id)
    const run = found.session.run
    if (run?.kind !== "conversation") return false
    const program = options.program?.id === run.program ? options.program : policy?.programOf(found.stationId, run.program)
    if (program === undefined) return false
    await relaunch(id, program, { source: program, reopen: true })
    if (options.then === "continue") await continueInterruptedTurn(id)
    return true
  }

  const revive = async (id: string, options: ReviveOptions): Promise<void> => {
    const failed = failedStarts.get(id)
    if (failed !== undefined && failed.times >= 2 && options.by === "automatic" && options.refresh !== true) {
      speakably(`${failed.reason.replace(/\.+$/, "")}. It failed to start this way twice, so Tend stopped starting it on its own; start it over or switch its program.`)
    }
    try {
      await reviveOnce(id, options)
      failedStarts.delete(id)
    } catch (error) {
      const reason = options.refresh === true || !scope.accepting ? undefined : failedStartOf(id)
      if (reason === undefined) throw error
      const isFirst = failed?.reason !== reason
      if (isFirst && LOST_CONVERSATION.test(reason) && await reopenFresh(id, options).catch(() => false)) {
        failedStarts.delete(id)
        return
      }
      const times = isFirst ? 1 : failed.times + 1
      failedStarts.set(id, { reason, times })
      if (times === 2) await startFailed({ sessionId: id, reason }).catch((told: unknown) => { diagnose(`[tend] the person could not be told that "${id}" failed to start twice:`, messageOf(told)) })
      throw error
    }
  }

  const reviveOnce = async (id: string, options: ReviveOptions): Promise<void> => {
    const inherited = launchEnvironment.variables()
    const ambientCwd = captureAmbientCwd()
    await reprovisionGoneCwd(id, ambientCwd)
    const home = options.refresh === true ? undefined : homeDueOf(id)
    if (home !== undefined && await reviveHome(id, options, home)) return
    const inLine = Promise.withResolvers<void>()
    const started = withGate(id, async () => {
      if (options?.refresh === true) {
        refreshing.add(id)
        if (options.expectedInputRevision === undefined) {
          speakably("Refreshing a live conversation requires its current input revision.")
        }
        const found = requireConversation(id)
        if (!found.session.alive || running.get(id) === undefined) {
          speakably(`The conversation "${id}" is no longer live; use ordinary revive instead.`)
        }
        const entry = running.get(id)!
        if (!isSettledState(entry.state) || entry.state.queue.length > 0 || governing.has(id) || switching.has(id)) {
          speakably(`The conversation "${id}" is busy; wait for it to settle before refreshing.`)
        }
        requireExpectedRevision(found.session, options.expectedInputRevision)
        const reservedRevision = (found.session.inputRevision ?? 0) + 1
        if (reservedRevision > Number.MAX_SAFE_INTEGER) {
          speakably(`The session "${id}" input revision cannot advance further.`)
        }
        await writer.write((document: StateDocument) => {
          const { document: next, changed } = mapRecord(document, id, (session) => {
            if (!session.alive || session.run?.kind !== "conversation" || session.run.summary.epoch !== entry.epoch) {
              speakably(`The conversation "${id}" changed before refresh.`)
            }
            if (!isSettledState(entry.state) || entry.state.queue.length > 0 || governing.has(id) || switching.has(id)) {
              speakably(`The conversation "${id}" became busy before refresh.`)
            }
            requireExpectedRevision(session, options.expectedInputRevision)
            return { ...session, alive: false, inputRevision: reservedRevision }
          })
          if (!changed) speakably(`The conversation "${id}" left the board before refresh.`)
          return next
        })
        running.delete(id)
        entry.stop = { kind: "child", by: "tend" }
        const stopFailures: unknown[] = []
        try {
          await writeSummary(entry, AS_RECORDED)
        } catch (error) {
          stopFailures.push(error)
        }
        try {
          await takeChild(entry)
        } catch (error) {
          stopFailures.push(error)
        }
        entry.state = withRest(entry.state)
        broadcast(id, { type: "snapshot", state: entry.state })
        try {
          await writeSummary(entry, NOT_RESTING)
        } catch (error) {
          stopFailures.push(error)
        }
        if (stopFailures.length > 0) {
          throw new AggregateError(stopFailures, `The conversation "${id}" is resting, but refresh could not finish stopping its prior child.`)
        }
        await reviveHeld(id, { ...options, expectedInputRevision: reservedRevision }, inherited, ambientCwd, inLine.resolve, reservedRevision)
        return
      }
      return reviveHeld(id, options, inherited, ambientCwd, inLine.resolve)
    })
    return answeredInLine(`the conversation "${id}"`, started, inLine.promise, undefined)
  }

  const reviveHeld = async (
    id: string,
    options: ReviveOptions,
    inherited: Readonly<Record<string, string>>,
    ambientCwd: AmbientCwd,
    inLine: () => void,
    admittedInputRevision?: number,
  ): Promise<void> => {
      if (!scope.accepting) speakably("The daemon is stopping.")
      const found = requireConversation(id)
      if (admittedInputRevision === undefined) {
        requireExpectedRevision(found.session, options?.expectedInputRevision)
      } else if ((found.session.inputRevision ?? 0) < admittedInputRevision) {
        speakably(`The session "${id}" input revision changed before refresh could start.`)
      }
      if (found.session.alive || running.has(id)) return
      reviving.add(id)
      const run = found.session.run
      if (run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const expectedEpoch = run.summary.epoch
      const epoch = expectedEpoch + 1
      const priorAccess = run.transcriptAccess
      if (priorAccess !== undefined && priorAccess.epoch !== expectedEpoch) {
        speakably(`The conversation "${id}" carries a read grant from another incarnation; its standing history authority cannot be reissued.`)
      }
      const priorTranscript = {
        ...(run.stateDir === undefined ? {} : { stateDir: run.stateDir }),
        ...(run.sessionFile === undefined ? {} : { sessionFile: run.sessionFile }),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
      }
      const token = mintToken()
      if (ambientCwd.kind === "unavailable") throw ambientCwd.failure
      const actualCwd = await canonicalLaunchCwd(ambientCwd.cwd, found.session.launch.cwd)
      await verifyLaunchFiles(conversationsDirectory, id, run.files)
      const carried = await readCarried(run.stateDir, run.handoff).catch((error: unknown) => {
        speakably(`The conversation's carried history could not be read, so it was not revived: ${messageOf(error)}`)
      })
      remember(options?.program)
      const kept = keptFactsOf(run.summary)
      const derived = await launchForRevive(id, found.session, run, options?.program, inherited, token, epoch, actualCwd)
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
            if (admittedInputRevision === undefined) {
              requireExpectedRevision(session, options?.expectedInputRevision)
            } else if ((session.inputRevision ?? 0) < admittedInputRevision) {
              speakably(`The session "${id}" input revision changed before refresh could start.`)
            }
            const nextInputRevision = admittedInputRevision === undefined ? advancedInputRevisionOf(session) : session.inputRevision ?? 0
            const { rest: _rested, ...current } = session.run
            const { sessionFile: _oldFile, stateDir: _oldDir, resume: _oldResume, transcriptAccess: _oldAccess, ...rest } = current
            const atHand = options?.program !== undefined && options.program.id === rest.program ? options.program : undefined
            const { programLabel: _oldLabel, programIcon: _oldIcon, ...faceless } = rest
            const nextRun = {
              ...(atHand === undefined ? rest : { ...faceless, ...programFaceOf(atHand) }),
              ...(derived.run.stateDir === undefined ? { sessionFile: derived.run.sessionFile! } : { stateDir: derived.run.stateDir }),
              ...(derived.run.resume === undefined ? {} : { resume: derived.run.resume }),
              ...(derived.run.skills === undefined ? {} : { skills: derived.run.skills }),
              ...(derived.run.files === undefined ? {} : { files: derived.run.files }),
              ...(derived.access === undefined ? {} : { transcriptAccess: derived.access }),
              rest: NOT_RESTING,
              summary: {
                ...summarizeConversation(initialConversationState(epoch), kept),
                epoch,
              },
            }
            if (isConfiguredAgentSession(session)) {
              if (derived.storage !== "configured") speakably(`The session "${id}" changed mid-revive.`)
              const stateDir = derived.run.stateDir
              if (stateDir === undefined) speakably(`The conversation "${id}" has no state directory to resume.`)
              return { ...session, alive: true, inputRevision: nextInputRevision, token, launch: derived.launch, run: { ...nextRun, stateDir } }
            }
            if (derived.storage !== "raw") speakably(`The session "${id}" changed mid-revive.`)
            return { ...session, alive: true, inputRevision: nextInputRevision, token, launch: derived.launch, run: nextRun }
          },
        )
        if (!changed) speakably(`The session "${id}" left the board mid-revive.`)
        return next
      })
      const restFailedRevive = async (failure: unknown): Promise<void> => {
        const startFailure = scope.accepting ? messageOf(failure) : undefined
        await writer.writeIfChanged((document) => {
          const { document: next, changed } = mapRecord(document, id, (session) => {
            if (session.run?.kind !== "conversation" || session.run.summary.epoch !== epoch) return session
            return mapConversationRun({ ...session, alive: false }, (current) => {
              const { transcriptAccess: _failed, resume: _provisional, ...rest } = current
              const resting = restingSummary(current.summary)
              return {
                ...rest,
                ...(relocated ? derivedTranscript : priorTranscript),
                ...(priorAccess === undefined ? {} : { transcriptAccess: { ...priorAccess, epoch } }),
                rest: startFailure === undefined ? run.rest : { kind: "failed-start", reason: startFailure },
                summary: startFailure === undefined ? resting : { ...resting, statusLine: clipGlanceLine(`Did not start: ${startFailure}`) },
              }
            })
          })
          return changed ? next : undefined
        })
      }
      const workingProgram = options?.program !== undefined && options.program.id === run.program
        ? options.program
        : policy?.programOf(found.stationId, run.program)
      let entry: Running
      let admitted: AgentAdmitted | undefined
      try {
        admitted = await startWhenMemoryAllows(id, epoch, run.program, options.by, inLine)
        entry = await standUpChild({
          sessionId: id,
          epoch,
          token,
          draft: run.draft ?? "",
          ...(run.sent === undefined ? {} : { sent: run.sent }),
          transport,
          effort: workingProgram?.effort ?? { kind: "none" },
          wornEffort: run.configured?.thinkingLevel ?? workingProgram?.launchWear?.effort,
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
        admitted.running(entry.client.pid())
        if (!scope.accepting) {
          const failures: unknown[] = []
          try {
            await takeChild(entry)
          } catch (error) {
            failures.push(error)
          }
          try {
            await restFailedRevive(new Error("The daemon is stopping."))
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
        admitted?.running(null)
        try {
          await restFailedRevive(error)
        } catch (cleanup) {
          throw new AggregateError(
            [error, cleanup],
            `The conversation "${id}" did not revive and its prior authority was not restored.`,
          )
        }
        throw error
      }
      await startLane(entry, async () => {
        const worn = await wearConfigured(entry, run.configured ?? {})
        if (worn !== undefined) {
          entry.state = withExit(entry.state, { code: null })
          broadcast(id, { type: "snapshot", state: entry.state })
          speakably(`The revived conversation refused its configuration: ${worn}.`)
        }
        await seed(entry)
        broadcast(id, { type: "hello", epoch })
        broadcast(id, { type: "snapshot", state: entry.state })
        await writeSummary(entry, AS_RECORDED)
      }, [() => takeChild(entry), (failure) => restFailedRevive(failure)])
      if (run.interruptedTurn !== undefined && options.then === "continue") await continueInterrupted(entry)
  }

  const continueInterrupted = async (entry: Running): Promise<void> => {
    try {
      const outcome = await promptLive(entry, { message: CONTINUE_INSTRUCTION, delivery: "start", recall: null }, true, BY_TEND)
      if (hasStartedTurn(outcome)) entry.lastPrompt = { message: CONTINUE_INSTRUCTION }
    } catch (error) {
      noteOn(entry.sessionId, `The interrupted turn could not be continued: ${messageOf(error)}`)
      diagnose(`[tend] the interrupted turn of "${entry.sessionId}" could not be continued:`, messageOf(error))
    }
  }

  const continueInterruptedTurn = (id: string): Promise<void> => withGate(id, async () => {
    const entry = running.get(id)
    const run = requireConversation(id).session.run
    if (entry === undefined || run?.kind !== "conversation" || run.interruptedTurn === undefined) return
    await continueInterrupted(entry)
  })

  const prepareAttachments = async (id: string, attachments: readonly UploadedFile[]): Promise<PreparedAttachment[]> => {
    if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
      speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
    }
    const prepared: PreparedAttachment[] = []
    let inlined = 0
    const isLostBoardFile = async (attachment: UploadedFile): Promise<boolean> =>
      attachment.name === BOARD_FILE_NAME && !(await machineFiles.resolve(attachment).then(() => true, () => false))
    for (const attachment of attachments) {
      if (await isLostBoardFile(attachment)) continue
      const { path, note } = await machineFiles.claim(id, attachment)
      const inline = attachment.mimeType.startsWith("image/") &&
        attachment.sizeBytes <= MAX_INLINE_IMAGE_BYTES &&
        inlined + attachment.sizeBytes <= MAX_INLINE_IMAGES_BYTES
      if (inline) inlined += attachment.sizeBytes
      prepared.push({
        name: attachment.name,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        path,
        note,
        ...(inline ? { base64: (await readFile(path)).toString("base64") } : {}),
      })
    }
    return prepared
  }

  const heldImagesOf = async (id: string, except: ReadonlySet<string> = new Set()): Promise<{ readonly file: UploadedFile; readonly image: HeldImage; readonly note: string | null }[]> =>
    (await machineFiles.claimedBy(id))
      .filter(({ file }) => file.mimeType.startsWith("image/") && !except.has(file.id))
      .map(({ file, path, note }) => ({ file, image: { name: file.name, mimeType: file.mimeType, sizeBytes: file.sizeBytes, path }, note }))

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
      const { image, note } = held[index]!
      if (image.sizeBytes > MAX_INLINE_IMAGE_BYTES || inlineBytes + image.sizeBytes > MAX_INLINE_IMAGES_BYTES) continue
      const bytes = await readFile(image.path).catch(() => undefined)
      if (bytes === undefined || bytes.byteLength !== image.sizeBytes) continue
      inlineBytes += image.sizeBytes
      chosen.push({ index, attachment: { ...image, note, base64: bytes.toString("base64") } })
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
      delivery: MessageDelivery
      recall: string | null
    },
    voice: PromptVoice,
  ): Promise<ConversationPromptAnswer> => {
    const entry = running.get(id) === undefined && gates.has(id) ? undefined : requireRunning(id)
    if (input.message.trim() === "" && (input.attachments?.length ?? 0) === 0) {
      speakably("A prompt needs words or an attachment.")
    }
    if (entry !== undefined && isUnconfirmed(entry)) speakably(HANDOFF_UNCONFIRMED)
    if (entry !== undefined && governing.has(id)) {
      if (input.recall !== null) await keepTurn(entry, { ...input, recall: input.recall })
      hold(entry, { from: voice, message: input.message, recall: input.recall, ...(input.attachments === undefined ? {} : { attachments: input.attachments }), doesCarry: true, told: UNTOLD })
      return { turn: "held" }
    }
    const home = voice.kind === "person" && entry !== undefined && policy !== undefined ? refusalHomeOf(entry) : undefined
    if (home !== undefined && entry !== undefined && policy !== undefined) {
      returnAfterRefusal(policy, entry, home, { message: input.message, ...(input.attachments === undefined ? {} : { attachments: input.attachments }) })
      return { turn: "held" }
    }
    return withGate(id, async () => {
      const live = await untilNotBusy(id)
      const plan = voice.kind === "person" ? personPlanOf(live, input.delivery) : planOf(live, input.delivery)
      if (plan.kind === "hold") {
        if (input.recall !== null) await keepTurn(live, { ...input, recall: input.recall })
        hold(live, { from: voice, message: input.message, recall: input.recall, ...(input.attachments === undefined ? {} : { attachments: input.attachments }), doesCarry: true, told: UNTOLD })
        return { turn: "held" }
      }
      const rowsBefore = live.state.items.length
      const recallable: Recallable = { words: { message: input.message, recall: input.recall, attachments: [...(input.attachments ?? [])] }, rowsBefore, hasOutput: false }
      const previous = live.recallable
      if (voice.kind === "person") live.recallable = recallable
      const outcome = await promptLive(live, { ...input, delivery: plan.delivery }, true, voice)
      if (hasStartedTurn(outcome)) live.lastPrompt = { message: input.message, ...(input.attachments === undefined ? {} : { attachments: input.attachments }) }
      if (!hasStartedTurn(outcome) && live.recallable === recallable) live.recallable = previous
      if (plan.delivery === "steer" && outcome.kind === "accepted") awaitConsumption(live, { from: voice, message: input.message, recall: input.recall, ...(input.attachments === undefined ? {} : { attachments: input.attachments }), doesCarry: true })
      return promptAnswerOf(outcome)
    })
  }

  type HeldPrompt = { readonly from: Voice; readonly message: string; readonly recall: string | null; readonly attachments?: readonly UploadedFile[]; readonly doesCarry: boolean; readonly told: Told }
  const held = new Map<string, readonly HeldPrompt[]>()
  const draining = new Set<string>()
  const compactingAsked = new Set<string>()
  const acting = new Map<string, number>()

  const turnRuns = (entry: Running): boolean => entry.state.status === "running"

  const isUnconfirmed = (entry: Running): boolean => entry.handoff?.lifecycle === "sending" && entry.delivering === 0

  const planOf = (entry: Running, asked: MessageDelivery): DeliveryPlan => {
    if (entry.isStopLatched) return { kind: "hold" }
    const plan = deliveryPlanOf(asked, entry.transport.deliveries, turnRuns(entry))
    const isBehindHeld = plan.kind === "send" && plan.delivery === "start" && (held.get(entry.sessionId)?.length ?? 0) > 0
    return isBehindHeld ? { kind: "hold" } : plan
  }

  const personPlanOf = (entry: Running, asked: MessageDelivery): DeliveryPlan => {
    if (!entry.isStopLatched) return planOf(entry, asked)
    entry.isStopLatched = false
    return deliveryPlanOf(asked, entry.transport.deliveries, turnRuns(entry))
  }

  const heldQueueOf = (id: string): ConversationQueued[] =>
    (held.get(id) ?? []).map((prompt): ConversationQueued => {
      const said = saidInVoice(prompt.from, prompt.message, stationTitles)
      return said === undefined ? { delivery: "queue", message: prompt.message } : { delivery: "queue", message: prompt.message, said }
    })

  const showHeld = (entry: Running): void => {
    entry.state = { ...entry.state, revision: entry.state.revision + 1, queue: [...entry.programQueue, ...heldQueueOf(entry.sessionId)] }
    broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
  }

  const hold = (entry: Running, prompt: HeldPrompt): void => {
    held.set(entry.sessionId, [...(held.get(entry.sessionId) ?? []), prompt])
    showHeld(entry)
    drainHeld(entry)
  }

  const steered = new Map<string, readonly HeldPrompt[]>()

  const takeHeld = (id: string): readonly HeldPrompt[] => {
    const taken = [...(steered.get(id) ?? []), ...(held.get(id) ?? [])]
    steered.delete(id)
    held.delete(id)
    return taken
  }

  const toldOf = (): { readonly told: Told; readonly spoken: Promise<void> } => {
    let told: Told = UNTOLD
    const spoken = new Promise<void>((resolve, reject) => {
      told = { spoken: resolve, dropped: (dropping) => reject(dropping.kind === "put-to-rest" ? new MailPutToRest() : new Error(`The mail was not spoken because ${dropping.why}.`)) }
    })
    spoken.catch(() => undefined)
    return { told, spoken }
  }

  const awaitConsumption = (entry: Running, prompt: Omit<HeldPrompt, "told">): HandedMail => {
    const { told, spoken } = toldOf()
    steered.set(entry.sessionId, [...(steered.get(entry.sessionId) ?? []), { ...prompt, told }])
    return { spoken }
  }

  const consumed = (entry: Running, text: string): void => {
    const standing = steered.get(entry.sessionId) ?? []
    const at = standing.findIndex(prompt => prompt.message === text || submittedWords(text) === prompt.message)
    if (at === -1) return
    steered.set(entry.sessionId, standing.filter((_, index) => index !== at))
    standing[at]!.told.spoken()
  }

  const takeSteered = (id: string, message: string): HeldPrompt | undefined => {
    const standing = steered.get(id) ?? []
    const at = standing.findIndex(prompt => prompt.message === message)
    if (at === -1) return undefined
    steered.set(id, standing.filter((_, index) => index !== at))
    return standing[at]
  }

  const isEmptyTurn = (entry: Running, hadOpenAsk: boolean): boolean =>
    entry.reasoning.isLastReasoningOnly && !entry.reasoning.wasTurnStopped && !entry.reasoning.isNudged && !entry.isStopLatched &&
    !hadOpenAsk && (held.get(entry.sessionId)?.length ?? 0) === 0 && (steered.get(entry.sessionId)?.length ?? 0) === 0

  const consumedAtSettle = (entry: Running): void => {
    if (entry.transport.steersOutliveTurn === true && !entry.reasoning.wasTurnStopped) return
    const standing = steered.get(entry.sessionId) ?? []
    steered.delete(entry.sessionId)
    const isRead = entry.transport.liveHistory === "events" && !entry.reasoning.wasTurnStopped
    for (const prompt of standing) {
      if (isRead) prompt.told.spoken()
      else prompt.told.dropped({ kind: "failed", why: "the turn ended before the program read it" })
    }
  }

  const takeAtRest = (id: string): { readonly kept: readonly HeldPrompt[]; readonly dropped: readonly HeldPrompt[] } => {
    const kept = (held.get(id) ?? []).filter(prompt => prompt.from.kind !== "mail")
    const dropped = takeHeld(id).filter(prompt => !kept.includes(prompt))
    if (kept.length > 0) held.set(id, kept)
    return { kept, dropped }
  }

  const sendersOf = (prompts: readonly HeldPrompt[]): string => {
    const counts = new Map<string, number>()
    for (const prompt of prompts) counts.set(senderOf(prompt.from), (counts.get(senderOf(prompt.from)) ?? 0) + 1)
    return [...counts].map(([sender, count]) => `${String(count)} ${sender}`).join(", ")
  }

  const letGo = (id: string, dropped: readonly HeldPrompt[], dropping: Dropping): void => {
    const returning = dropping.kind === "put-to-rest" ? dropped.filter(prompt => prompt.from.kind === "mail") : []
    const discarded = dropped.filter(prompt => !returning.includes(prompt))
    if (returning.length > 0) note(`[tend] ${String(returning.length)} held message(s) for "${id}" went back to its mailbox because it was put to rest; they go when it is revived.`)
    if (discarded.length > 0) diagnose(`[tend] ${String(discarded.length)} held message(s) for "${id}" were dropped because ${dropping.why} (${sendersOf(discarded)}).`)
    for (const prompt of dropped) prompt.told.dropped(dropping)
  }

  const keepAtRest = (id: string, kept: readonly HeldPrompt[]): void => {
    if (kept.length > 0) note(`[tend] ${String(kept.length)} held message(s) for "${id}" stay queued because it was put to rest; they go when it is revived (${sendersOf(kept)}).`)
  }

  const isPersons = (prompt: HeldPrompt): boolean => prompt.from.kind === "person"

  const canDrain = (entry: Running): boolean => {
    const id = entry.sessionId
    return running.get(id) === entry && (held.get(id)?.length ?? 0) > 0 && entry.isTurnOver && !turnRuns(entry) && entry.state.busy === null && (!entry.isStopLatched || (held.get(id) ?? []).some(isPersons)) &&
      !switching.has(id) && !governing.has(id) && !acting.has(id) && !compactingAsked.has(id)
  }

  const resumeHeld = (id: string): void => {
    const entry = running.get(id)
    if (entry === undefined) return
    compactIfAsked(entry)
    if ((held.get(id)?.length ?? 0) === 0) return
    showHeld(entry)
    drainHeld(entry)
  }

  const writeCompactionAsk = async (id: string, ask: ConversationCompactionAsk | undefined): Promise<void> => {
    await writer.write((document) =>
      mapRecord(document, id, (session) => mapConversationRun(session, ({ compaction: _earlier, ...run }) => ask === undefined ? run : { ...run, compaction: ask })).document)
  }

  const canCompactAsked = (entry: Running): boolean => {
    const id = entry.sessionId
    return running.get(id) === entry && !compactingAsked.has(id) && entry.scope.accepting &&
      entry.isTurnOver && !turnRuns(entry) && entry.state.busy === null && entry.state.pendingRequests.length === 0 &&
      !entry.isStopLatched && !switching.has(id) && !governing.has(id) && !acting.has(id) && !draining.has(id) &&
      conversationRunOf(id)?.compaction !== undefined
  }

  const compactIfAsked = (entry: Running): void => {
    const id = entry.sessionId
    if (!canCompactAsked(entry)) return
    const { keep } = conversationRunOf(id)!.compaction!
    compactingAsked.add(id)
    report(entry.scope, async () => {
      let told: string
      try {
        await writeCompactionAsk(id, undefined)
        told = await configure(id, { setting: RESERVED_SETTINGS.compact, value: keep }).then(
          () => carryOnAfterCompaction(keep),
          (error: unknown) => compactionFailed(keep, messageOf(error)),
        )
      } finally {
        compactingAsked.delete(id)
      }
      await carryOn(id, told)
    }, `[tend] the compaction "${id}" asked for could not run:`)
  }

  // Order at a rest with an asked compaction: drainHeld calls compactIfAsked
  // first, which marks the conversation compacting and so keeps canDrain shut;
  // once it ends, carryOn puts the note ahead of the held mail and drains, so
  // the turn it starts hears the note before the mail that waited behind it.
  const carryOn = async (id: string, told: string): Promise<void> => {
    const entry = running.get(id)
    const waiting = held.get(id) ?? []
    if (entry === undefined || waiting.length === 0) {
      await speakInto(id, told, "queue", "now", BY_TEND)
      return
    }
    held.set(id, [{ from: BY_TEND, message: told, recall: null, doesCarry: true, told: UNTOLD }, ...waiting])
    showHeld(entry)
    drainHeld(entry)
  }

  const compactAtTurnEnd = async (id: string, keep: string): Promise<void> => {
    const entry = requireRunning(id)
    if (settingOf(entry.state.program, RESERVED_SETTINGS.compact)?.kind !== "action") {
      speakably("This conversation's program cannot compact it.")
    }
    if (compactingAsked.has(id) || entry.state.busy !== null) speakably("The conversation is compacting now; ask again once it has finished.")
    await writeCompactionAsk(id, { keep })
    const live = running.get(id)
    if (live !== undefined) compactIfAsked(live)
  }

  const drainHeld = (entry: Running): void => {
    const id = entry.sessionId
    compactIfAsked(entry)
    if (draining.has(id) || !entry.scope.accepting || !canDrain(entry)) return
    draining.add(id)
    report(entry.scope, async () => {
      try {
        await withGate(id, async () => {
          const isReleasing = entry.isStopLatched
          const standing = isReleasing ? (held.get(id) ?? []).filter(isPersons) : held.get(id) ?? []
          if (standing.length === 0 || !canDrain(entry)) return
          const count = firstTurnOf(standing.map(prompt => ({ prompt, attachments: prompt.attachments ?? [] })), entry.transport.promptLimits, turn => heldTextOf(turn.map(held => held.prompt)))
          const taken = standing.slice(0, count)
          const voice = taken.find(prompt => prompt.from.kind === "person")?.from ?? taken[0]!.from
          const { words, file } = await joinedOf(id, taken)
          if (!taken.every(prompt => (held.get(id) ?? []).includes(prompt)) || !canDrain(entry)) {
            if (file !== undefined) await machineFiles.discard(file)
            return
          }
          held.set(id, (held.get(id) ?? []).filter(prompt => !taken.includes(prompt)))
          showHeld(entry)
          if (isReleasing) entry.isStopLatched = false
          entry.isTurnOver = false
          const outcome = await promptLive(entry, { ...words, delivery: "start", recall: null }, taken.some(prompt => prompt.doesCarry), voice)
            .catch((error: unknown) => {
              noteOn(id, `The held messages could not be sent: ${messageOf(error)}`)
              return undefined
            })
          if (outcome !== undefined && hasStartedTurn(outcome)) {
            entry.lastPrompt = words
            entry.recallable = undefined
            for (const prompt of taken) prompt.told.spoken()
          } else {
            entry.isTurnOver = true
            if (isReleasing) entry.isStopLatched = true
            for (const prompt of taken) prompt.told.dropped({ kind: "failed", why: "the turn carrying it did not start" })
          }
        })
      } finally {
        draining.delete(id)
      }
      drainHeld(entry)
    }, `[tend] a held message could not be sent to "${id}":`)
  }

  const heldTextOf = (prompts: readonly HeldPrompt[]): string => heldBatchText(prompts.map(prompt => heldMessageOf(prompt.from, prompt.message)))

  const foldedOf = async (id: string, message: string, attachments: readonly UploadedFile[]): Promise<{ readonly words: HandoffPrompt; readonly file: UploadedFile | undefined }> => {
    const inline = { words: { message, ...(attachments.length === 0 ? {} : { attachments }) }, file: undefined }
    if (!isLongMessage(message)) return inline
    const folded = longMessageFile(message, randomId())
    const file = await uploadMachineFile(machineFiles, machineFiles.machineId, folded.upload).catch((error: unknown) => {
      diagnose(`[tend] the long words for "${id}" go inline; their attachment could not be made:`, error)
      return undefined
    })
    return file === undefined ? inline : { words: { message: folded.message, attachments: [...attachments, file] }, file }
  }

  const joinedOf = (id: string, prompts: readonly HeldPrompt[]): Promise<{ readonly words: HandoffPrompt; readonly file: UploadedFile | undefined }> =>
    foldedOf(id, heldTextOf(prompts), prompts.flatMap(prompt => prompt.attachments ?? []))

  const withdraw = async (id: string, message: string | null): Promise<ConversationWithdrawAnswer> => {
    const entry = requireRunning(id)
    const taken = takeOwnQueued(entry, message)
    const fromProgram = message === null ? await takeProgramQueue(entry) : []
    return { withdrawn: [...fromProgram, ...taken] }
  }

  const takeOwnQueued = (entry: Running, message: string | null): ConversationWithdrawn[] => {
    const id = entry.sessionId
    const standing = held.get(id) ?? []
    const own = standing.filter(prompt => prompt.from.kind === "person")
    const at = message === null ? -1 : own.findIndex(prompt => prompt.message === message)
    if (message !== null && at === -1 && standing.some(prompt => prompt.message === message)) speakably("Only your own queued messages can be taken back; an agent's message stays queued.")
    if (message !== null && at === -1) speakably("That message is no longer queued; it may have been sent already.")
    const taken = message === null ? own : [own[at]!]
    held.set(id, standing.filter(prompt => !taken.includes(prompt)))
    showHeld(entry)
    return taken.map(prompt => ({ message: prompt.message, recall: prompt.recall, attachments: [...(prompt.attachments ?? [])] }))
  }

  const takeProgramQueue = async (entry: Running): Promise<ConversationWithdrawn[]> => {
    const id = entry.sessionId
    const fromProgram = entry.programQueue.length > 0 ? await withdrawOwn(entry) : []
    const occurrences = occurrencesAfter(entry.state.items)
    const voiced = fromProgram.map(words => ({ words, voice: voiceAt(entry, words, occurrences.next(words)) }))
    for (const words of fromProgram) entry.claimed.delete(recordedTurnKey(words))
    const steers = new Map(voiced.flatMap(({ words }) => {
      const steer = takeSteered(id, words)
      return steer === undefined ? [] : [[words, steer.told] as const]
    }))
    for (const { words, voice } of voiced.filter(isSomebodyElses)) {
      hold(entry, { from: voice, message: words, recall: null, doesCarry: true, told: steers.get(words) ?? UNTOLD })
    }
    return voiced.filter(withdrawn => !isSomebodyElses(withdrawn)).map(({ words }) => ({ message: words, recall: null, attachments: [] }))
  }

  const steerHeld = (id: string, message: string): Promise<void> =>
    withGate(id, async () => {
      const entry = requireRunning(id)
      if (isUnconfirmed(entry)) speakably(HANDOFF_UNCONFIRMED)
      const standing = held.get(id) ?? []
      const at = standing.findIndex(prompt => prompt.message === message)
      if (at === -1) speakably("That message is no longer waiting; it may have been sent already.")
      if (governing.has(id)) return
      if (!turnRuns(entry)) speakably("No turn is running; it goes as the next turn.")
      if (!entry.transport.deliveries.includes("steer")) speakably("This program cannot take a message mid-turn; it goes when the turn ends.")
      if (entry.state.busy !== null) speakably(`Wait for the program to finish ${entry.state.busy} before steering.`)
      if (switching.has(id)) speakably("The conversation's program is being switched; wait for it to settle before steering.")
      const prompt = standing[at]!
      held.set(id, standing.filter(each => each !== prompt))
      showHeld(entry)
      entry.isStopLatched = false
      try {
        const outcome = await promptLive(entry, { message: prompt.message, ...(prompt.attachments === undefined ? {} : { attachments: prompt.attachments }), delivery: "steer", recall: prompt.recall }, prompt.doesCarry, prompt.from)
        promptAnswerOf(outcome)
      } catch (error) {
        const waiting = held.get(id) ?? []
        held.set(id, [...waiting.slice(0, at), prompt, ...waiting.slice(at)])
        showHeld(entry)
        throw error
      }
      steered.set(id, [...(steered.get(id) ?? []), prompt])
    })

  const isSomebodyElses = ({ voice }: { readonly voice: Voice }): boolean => voice.kind !== "person"

  /** Who spoke the `occurrence`-th turn of these words the program holds. */
  const voiceAt = (entry: Running, words: string, occurrence: number): Voice => {
    if (isMail(words)) return MAIL
    const by = speakerAt(readingOf(entry), words, occurrence)
    return by === undefined || by.kind === "person" ? PERSON : { kind: "spoken", by }
  }

  const withdrawOwn = async (entry: Running): Promise<readonly string[]> => {
    const outcome = await entry.client.send({ kind: "withdraw" })
    if (outcome.kind === "refused") diagnose(`[tend] the program of "${entry.sessionId}" kept its own queued messages: ${outcome.message}`)
    return outcome.kind === "withdrawn" ? outcome.messages : []
  }

  const recall = async (id: string, by: TurnStopper, program: AgentProgram | undefined): Promise<ConversationRecallAnswer> => {
    const entry = running.get(id)
    if (entry === undefined) return { stopping: false, withdrawn: [] }
    const isActive = isTurnActive(entry.state)
    const stopping = isActive || entry.delivering > 0
    const said = entry.recallable
    const sent = stopNow(entry, by)
    const taken = takeOwnQueued(entry, null)
    const usersSince = said === undefined ? 0 : entry.state.items.slice(said.rowsBefore).filter(row => row.item.role === "user").length
    const isUnanswered = isActive && said !== undefined && !said.hasOutput && usersSince <= 1 && said.words.attachments.length === 0
    if (stopping) entry.recallable = undefined
    report(entry.scope, async () => {
      if (sent !== undefined) void acknowledged(entry, sent).catch((error: unknown) => { diagnose(`[tend] "${id}" did not take its stop:`, messageOf(error)) })
      const unanswered = isUnanswered && program !== undefined ? said : undefined
      await takeBack(entry, unanswered?.words, program)
    }, `[tend] the words stopped in "${id}" could not all be taken back:`)
    return { stopping, withdrawn: taken }
  }

  const takeBack = async (entry: Running, unanswered: ConversationWithdrawn | undefined, program: AgentProgram | undefined): Promise<void> => {
    const id = entry.sessionId
    const fromProgram = await takeProgramQueue(entry)
    const rewound = unanswered !== undefined && program !== undefined && await rewindUnanswered(entry, unanswered, program)
    const words = [...(rewound ? [unanswered] : []), ...fromProgram].map(each => each.recall ?? each.message)
    if (words.length === 0) return
    await withGate(id, async () => {
      if (conversationRunOf(id) === undefined) return
      await writeDraft(id, [...words, conversationRunOf(id)?.draft ?? ""].filter(part => part.trim() !== "").join("\n\n"))
    })
  }

  const rewindUnanswered = async (entry: Running, said: ConversationWithdrawn, program: AgentProgram): Promise<boolean> => {
    const id = entry.sessionId
    if (!(await untilTurnOver(entry))) return false
    const read = await readHistory(entry)
    const rows = canonicalRows(entry.prefix, read.kind === "complete" ? read.rows : [], envelopeOf(entry))
    const row = [...rows].reverse().find(each => each.item.role === "user")
    if (row?.cursor === undefined || !textOfItem(row.item).includes(said.message)) return false
    return relaunch(id, program, { source: program, rewind: row.cursor, keepsDraft: true }).then(() => true, (error: unknown) => {
      diagnose(`[tend] the stopped message stays in "${id}"; it could not be taken out:`, messageOf(error))
      return false
    })
  }

  const untilTurnOver = async (entry: Running): Promise<boolean> => {
    const over = Promise.withResolvers<boolean>()
    const check = () => {
      if (running.get(entry.sessionId) !== entry) over.resolve(false)
      else if (!isTurnActive(entry.state) && entry.state.busy === null) over.resolve(true)
    }
    const unsubscribe = subscribe(entry.sessionId, (line) => {
      if (line.type === "end") over.resolve(false)
      check()
    })
    const waiting = scope.child(() => { over.resolve(false) })
    const timer = timers.setTimeout(() => { over.resolve(false) }, DEFAULT_REQUEST_TIMEOUT_MS)
    try {
      check()
      return await over.promise
    } finally {
      timers.clearTimeout(timer)
      unsubscribe()
      void waiting.close().catch(reportClose(`a recall waiting on the conversation "${entry.sessionId}"`))
    }
  }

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

  const promptLive = async (
    live: Running,
    input: { readonly message: string; readonly attachments?: readonly UploadedFile[]; readonly delivery: "start" | MessageDelivery; readonly recall: string | null },
    doesCarry: boolean,
    voice: Voice,
  ): Promise<CommandOutcome> => {
    live.delivering += 1
    try {
      return await deliverLive(live, input, doesCarry, voice)
    } finally {
      live.delivering -= 1
    }
  }

  const deliverLive = async (
    live: Running,
    input: { readonly message: string; readonly attachments?: readonly UploadedFile[]; readonly delivery: "start" | MessageDelivery; readonly recall: string | null },
    doesCarry: boolean,
    voice: Voice,
  ): Promise<CommandOutcome> => {
    const id = live.sessionId
    if (live.handoff?.lifecycle === "sending") speakably(HANDOFF_UNCONFIRMED)
    const attachments = input.attachments === undefined || input.attachments.length === 0
      ? undefined
      : await prepareAttachments(id, input.attachments)
    if (input.recall !== null) await keepTurn(live, { ...input, recall: input.recall })
    const handoff = live.handoff
    const envelope = envelopeOf(live)
    if (doesCarry && handoff?.lifecycle === "pending" && envelope !== undefined) {
      const own = new Set((input.attachments ?? []).map(file => file.id))
      const { images, reattached } = await handedImagesOf(id, own, attachments ?? [])
      const sending: ConversationHandoffRecord = { ...handoff, lifecycle: "sending" }
      await writeHandoff(live, sending)
      live.handoff = sending
      const handed = [...reattached, ...(attachments ?? [])]
      const outcome = await sendBehindTurn(live, {
        kind: "prompt",
        message: handoffMessageOf(live.prefix, input.message, envelope, images),
        ...(handed.length === 0 ? {} : { attachments: handed }),
        delivery: input.delivery,
      }, voice)
      if (outcome.kind === "refused") {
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
    const outcome = await sendBehindTurn(live, {
      kind: "prompt",
      message: input.message,
      ...(attachments === undefined ? {} : { attachments }),
      delivery: input.delivery,
    }, voice)
    if (outcome.kind === "refused" && outcome.busy === "compacting") throw new ProgramBusy(id, "compacting", outcome.message)
    if (outcome.kind === "refused") speakably(outcome.message)
    return outcome
  }

  const sendBehindTurn = async (live: Running, request: Extract<ConversationRequest, { kind: "prompt" }>, voice: Voice): Promise<CommandOutcome> => {
    const outcome = await sendPrompt(live, request, voice)
    if (outcome.kind !== "refused" || outcome.busy !== "processing" || !(await untilTurnOver(live))) return outcome
    return sendPrompt(live, request, voice)
  }

  const keepTurn = async (entry: Running, input: { readonly message: string; readonly recall: string; readonly attachments?: readonly UploadedFile[] }): Promise<void> => {
    const sent = sentAfter(entry.state.sent, input.recall)
    const key = recordedTurnKey(input.message)
    const turn = sentTurnOf(input.recall, input.message, input.attachments ?? [])
    await writer.change(
      (document) => {
        const { document: next, changed } = mapRecord(document, entry.sessionId, (session) =>
          session.run?.kind === "conversation" ? mapConversationRun(session, (run) => ({ ...run, sent })) : session,
        )
        return changed ? { document: next, keeps: [keptTurn(entry.sessionId, key, turn)] } : undefined
      },
      () => {
        if (running.get(entry.sessionId) !== entry) return
        entry.turns = new Map([...entry.turns, [key, turn]])
        entry.state = { ...entry.state, revision: entry.state.revision + 1, sent }
        broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
      },
    )
  }

  const keepSpoken = async (entry: Running, key: string, by: TurnSpeaker): Promise<void> => {
    const standing = entry.turns.get(key)
    if (standing !== undefined && "by" in standing && speakerKey(standing.by) === speakerKey(by)) return
    await writer.change(
      (document) => ({ document, keeps: [keptTurn(entry.sessionId, key, { by })] }),
      () => {
        if (running.get(entry.sessionId) === entry) entry.turns = new Map([...entry.turns, [key, { by }]])
      },
    )
  }

  type Claim = { readonly key: string; readonly occurrence: number }

  /** Who keeps a record of a turn: a station or Tend always; the person only
   *  over a record somebody else left at that turn and never spoke. */
  const keeperOf = (entry: Running, voice: Voice, words: string, occurrence: number): TurnSpeaker | null => {
    if (voice.kind === "spoken") return voice.by
    const standing = speakerAt(readingOf(entry), words, occurrence)
    return voice.kind === "person" && standing !== undefined && standing.kind !== "person" ? { kind: "person" } : null
  }

  /** Hands a send its turn — the next occurrence of its words after every
   *  row and every turn already handed out — and keeps who speaks it before
   *  it is sent, so every echo of it, live or read back, is theirs. */
  const claimTurn = async (entry: Running, words: string, voice: Voice): Promise<Claim> => {
    const key = recordedTurnKey(words)
    const occurrence = Math.max(occurrencesAfter(entry.state.items).next(words), entry.claimed.get(key) ?? 0)
    const claim = { key, occurrence }
    entry.claimed.set(key, occurrence + 1)
    const keeper = keeperOf(entry, voice, words, occurrence)
    try {
      if (keeper !== null) await keepSpoken(entry, spokenTurnKey(readingOf(entry).history, words, occurrence), keeper)
    } catch (error) {
      releaseClaim(entry, claim)
      throw error
    }
    return claim
  }

  const releaseClaim = (entry: Running, { key, occurrence }: Claim): void => {
    if (entry.claimed.get(key) === occurrence + 1) entry.claimed.set(key, occurrence)
  }

  /** The daemon's own echo of a prompt, for a program whose events carry
   *  none. */
  const echoOf = (entry: Running, request: Extract<ConversationRequest, { kind: "prompt" }>): ConversationItem => {
    const attachments = request.attachments ?? []
    const named = attachments.filter(file => !file.mimeType.startsWith("image/")).map(file => file.name)
    const text = [request.message, ...(named.length === 0 ? [] : [`[Attached: ${named.join(", ")}]`])].filter(part => part !== "").join("\n\n")
    const parts: ConversationPart[] = [
      ...(text === "" ? [] : [{ kind: "text" as const, text }]),
      ...attachments.filter(file => file.mimeType.startsWith("image/")).map(file => ({ kind: "image" as const, mimeType: file.mimeType })),
    ]
    return stripHandoffEnvelope({ role: "user", parts, at: new Date(now()).toISOString() }, carriedOf(entry))
  }

  /** The one place a prompt goes to the program, as one turn of the words
   *  its echo will read. */
  const sendPrompt = async (entry: Running, request: Extract<ConversationRequest, { kind: "prompt" }>, voice: Voice): Promise<CommandOutcome> => {
    await entry.toolsListed
    const echoes = entry.transport.liveHistory === "events"
    const echo = echoOf(entry, request)
    const claim = await claimTurn(entry, echoes ? textOfItem(echo) : heardWordsOf(entry, request.message), voice)
    const stopped = entry.continuationStop
    const isAlreadyMarked = markedRunning.has(entry)
    const isMarked = isAlreadyMarked || (entry.state.status === "idle" && running.get(entry.sessionId) === entry)
    if (isMarked && !isAlreadyMarked) markRunning(entry)
    const markedAt = statusesHeard.get(entry) ?? 0
    const sent = entry.client.request(request)
    if (entry.isStopLatched && isTurnActive(entry.state)) {
      diagnose(`[tend] "${entry.sessionId}" was stopped while its words were on their way; the turn they start is stopped at once.`)
      report(entry.scope, () => acknowledged(entry, interrupt(entry, "person")), `[tend] the turn stopped in "${entry.sessionId}" before it began did not take its stop:`)
    }
    if (echoes && running.get(entry.sessionId) === entry) handleDecoded(entry, { events: [{ kind: "item", item: echo, cursor: sent.commandId }] })
    const outcome = await sent.outcome
    if (isMarked && !hasStartedTurn(outcome) && (statusesHeard.get(entry) ?? 0) === markedAt && running.get(entry.sessionId) === entry) {
      markedRunning.delete(entry)
      wearStatus(entry, "idle")
    }
    if (outcome.kind === "refused") releaseClaim(entry, claim)
    if (outcome.kind === "refused" && echoes && running.get(entry.sessionId) === entry) {
      entry.state = withItems(entry.state, entry.state.items.filter(row => row.cursor !== sent.commandId))
      broadcast(entry.sessionId, { type: "snapshot", state: entry.state })
    }
    if (outcome.kind === "accepted") {
      if (hasStartedTurn(outcome) || ("disposition" in outcome && outcome.disposition === "queued")) consumeStoppedTurnIfCurrent(entry, stopped)
      if (voice.kind === "person") {
        options.personPrompted(entry.sessionId, request.message)
        if (request.delivery === "steer" && !hasStartedTurn(outcome)) options.turnBegan(entry.sessionId)
        void writer.writeIfChanged(document => {
          const { document: next, changed } = mapRecord(document, entry.sessionId, session => ({ ...session, lastPromptAt: new Date(now()).toISOString() }))
          return changed ? next : undefined
        }).catch(error => diagnose(`[tend] the prompt stamp could not be recorded for "${entry.sessionId}":`, error))
      }
      const hasOldInterruption = writer.current().stations.some(station =>
        station.sessions.some(session =>
          session.id === entry.sessionId &&
          session.run?.kind === "conversation" &&
          session.run.summary.epoch === entry.epoch &&
          session.run.interruptedTurn !== undefined,
        ),
      )
      if (hasOldInterruption) {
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

  const hasStartedTurn = (outcome: CommandOutcome): boolean =>
    outcome.kind === "accepted" && (!("disposition" in outcome) || outcome.disposition === "started")

  const promptAnswerOf = (outcome: CommandOutcome): ConversationPromptAnswer => {
    if (outcome.kind === "refused") speakably(outcome.message)
    if (outcome.kind === "withdrawn") speakably("The prompt was taken back before it was sent.")
    return { turn: "disposition" in outcome ? outcome.disposition : "started" }
  }

  const heldSpoken = (entry: Running, message: string, voice: Voice): HandedMail => {
    const { told, spoken } = toldOf()
    hold(entry, { from: voice, message, recall: null, doesCarry: true, told })
    return { spoken }
  }

  const deliverMail = (id: string, message: string, delivery: MessageDelivery, when: SendWhen): Promise<HandedMail> => speakInto(id, message, delivery, when, MAIL)

  const speakInto = async (id: string, message: string, delivery: MessageDelivery, when: SendWhen, voice: Voice): Promise<HandedMail> => {
    const admitted = (): Running => {
      const entry = requireRunning(id)
      if (isUnconfirmed(entry)) speakably(HANDOFF_UNCONFIRMED)
      if (switching.has(id)) {
        throw new ProgramBusy(id, "switching-program", "The conversation's program is being switched; wait for it to settle before sending mail.")
      }
      if (when === "running" && (wireStatus(entry.state) !== "running" || entry.isStopLatched)) throw new TurnNotRunning(id)
      return entry
    }
    const held = (entry: Running): HandedMail => {
      if (when === "running") throw new TurnNotRunning(id)
      return heldSpoken(entry, message, voice)
    }
    const work = async (): Promise<HandedMail> => {
      const entry = admitted()
      if (governing.has(id)) return held(entry)
      const plan = planOf(entry, delivery)
      if (plan.kind === "hold" || (plan.delivery === "steer" && isLongMessage(message))) return held(entry)
      const { words } = await foldedOf(id, message, [])
      const outcome = await promptLive(entry, { ...words, delivery: plan.delivery, recall: null }, true, voice)
      if (hasStartedTurn(outcome)) entry.lastPrompt = words
      if (plan.delivery === "steer" && outcome.kind === "accepted") return awaitConsumption(entry, { from: voice, message, recall: null, doesCarry: true })
      return { spoken: Promise.resolve() }
    }
    if (gateHeld.has(id) && (refreshing.has(id) || memoryWaiting.has(id) || reviving.has(id))) return withGate(id, work)
    if (gateHeld.has(id)) {
      assertOpen()
      return held(admitted())
    }
    return withGateNow(id, work)
  }

  const transportOf = (id: string): ConversationTransport | undefined => {
    const entry = running.get(id)
    if (entry !== undefined) return entry.transport
    const run = findLive(writer.current(), id)?.run
    if (run?.kind !== "conversation") return undefined
    return transportsById.get(run.program)
  }

  const markBusyStuck = (id: string, reason: ProgramBusyReason): void => {
    const entry = running.get(id)
    if (entry === undefined || !isStillBusy(entry, reason)) return
    busyStuck.set(entry, reason)
    writeSummaryReported(entry)
  }

  const markUnreachableActions = (id: string, unreachable: boolean): void => {
    if (unreachable) unreachableActions.add(id)
    else unreachableActions.delete(id)
    const entry = running.get(id)
    if (entry !== undefined) writeSummaryReported(entry)
  }

  const holdForMemory = (id: string, held: boolean): void => {
    if (held === heldForMemory.has(id)) return
    if (held) heldForMemory.set(id, new Date(now()).toISOString())
    else heldForMemory.delete(id)
    const entry = running.get(id)
    if (entry !== undefined) writeSummaryReported(entry)
  }

  const tellFromTend = async (id: string, text: string): Promise<void> => {
    const entry = running.get(id)
    if (entry === undefined) return
    await speakInto(id, text, entry.transport.deliveries.includes("steer") ? "steer" : "queue", "now", BY_TEND)
  }

  const canSteer = (id: string): boolean => {
    const transport = transportOf(id)
    return transport !== undefined && transport.deliveries.includes("steer")
  }

  const draft = async (id: string, nextDraft: string): Promise<void> =>
    withGate(id, () => writeDraft(id, nextDraft))

  const writeDraft = async (id: string, nextDraft: string): Promise<void> => {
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
  }

  const setKeepAlive = async (id: string, keepAlive: boolean): Promise<void> =>
    withGate(id, async () => {
      requireConversation(id)
      if (conversationRunOf(id)?.keepAlive === keepAlive) return
      await writer.write((document) =>
        mapRecord(document, id, (session) => mapConversationRun(session, (run) => ({ ...run, keepAlive }))).document)
      const live = running.get(id)
      if (live === undefined) return
      live.activity += 1
      armRelease(live)
    })

  const pinConversation = async (id: string, ladder: string, by: ConversationPinnedBy): Promise<void> => {
    await withGate(id, async () => {
      const found = requireConversation(id)
      const refusal = pinRefusalOf({ ladder, ladders: writer.current().agents?.ladders ?? {}, station: found.stationId, fence: policy?.fenceOf(found.stationId, seatOfRun(found.session.run)) ?? ALLOW_EVERYTHING })
      if (refusal !== undefined) speakably(refusal)
      const pinned = { ladder, by, at: new Date(now()).toISOString() }
      await writer.write((document) =>
        mapRecord(document, id, (session) => mapConversationRun(session, (run) => ({ ...run, home: LADDER_HOME, pinned }))).document)
    })
    rehome(id)
  }

  const unpinConversation = async (id: string): Promise<void> => {
    await withGate(id, async () => {
      requireConversation(id)
      if (conversationRunOf(id)?.pinned === undefined) return
      await writer.write((document) =>
        mapRecord(document, id, (session) => mapConversationRun(session, ({ pinned: _pinned, ...run }) => ({ ...run, home: LADDER_HOME }))).document)
    })
    rehome(id)
  }

  const rehome = (id: string): void => {
    forgetReturnFailures(id)
    const live = running.get(id)
    if (live === undefined) armRouting()
    else routeSoon(live)
  }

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
      derived = launchOf(source, { newId: randomId,
        stateDir: run.stateDir ?? stateDirOf(id),
        files: launchFilePaths(conversationsDirectory, id, { ...launchFileManifest(source.files), ...run.files }),
        ...(run.resume === undefined ? {} : { resume: run.resume }),
        environment: authoredOver(inherited, env),
        ...(skills === undefined ? {} : { skills }),
      }).env
    } catch {
      return whole
    }
    const authored = Object.fromEntries(Object.entries(env).filter(([name, value]) => derived?.[name] !== value))
    return { launch: Object.keys(authored).length === 0 ? base : { ...base, env: authored }, kept: false }
  }

  /** A resting conversation's whole history, each row with who said it. */
  const restingHistoryOf = async (
    sessionId: string,
    run: ConversationRun,
    program: AgentProgram | undefined,
  ): Promise<
    | { readonly kind: "rows"; readonly rows: ConversationRow[]; readonly unread?: UnreadHistory }
    | { readonly kind: "inside" }
  > => {
    const transport = program !== undefined && program.id === run.program ? program.transport : transportsById.get(run.program)
    if (transport === undefined || transport.liveHistory === "events" || transport.transcript === undefined) return { kind: "inside" }
    const native = await readRestingHistory(run, transport)
    if (native.kind === "absent" && run.resume !== undefined) return { kind: "inside" }
    const prefix = await readCarried(run.stateDir, run.handoff)
    const rows = await stampedHistory(sessionId, run.handoff, canonicalRows(prefix, native.kind === "rows" ? native.rows : [], envelopeFor(run.stateDir, run.handoff)), prefix.length)
    return native.kind === "rows" && native.unread !== undefined ? { kind: "rows", rows, unread: native.unread } : { kind: "rows", rows }
  }

  const fork = async (
    id: string,
    cursor: string,
    options?: ProgramAtHand,
  ): Promise<ConversationForkAnswer> => {
    const inherited = launchEnvironment.variables()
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
      recheckSkillFolders(run.stateDir, id)
      if (run.stateDir !== undefined) await skillFiles.readPinnedSkills(skillStateDir(run.stateDir), run.skills)
      const ownSkills = isConfiguredAgentLaunch(found.session.launch)
        ? await skillFiles.readPinnedSkills(skillStateDir(run.stateDir ?? stateDirOf(id)), found.session.launch.skills)
        : undefined
      const entry = running.get(id)
      if (entry !== undefined && (entry.state.status === "running" || entry.state.busy !== null || entry.state.pendingRequests.length > 0)) {
        speakably("Wait for the current run to settle before forking it.")
      }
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
        const read = await readHistory(entry)
        assertSourceCurrent()
        if (read.kind !== "complete") {
          speakably("The conversation's history could not be fully re-read; the conversation was not forked.")
        }
        items = withSaidRows(readingOf(entry), canonicalRows(entry.prefix, read.rows, envelopeOf(entry)), entry.prefix.length)
        unread = read.unread
      } else {
        const resting = await restingHistoryOf(id, run, program).catch((error: unknown) => {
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
      const sourceImages = await heldImagesOf(id)
      const userImages = (rows: readonly ConversationRow[]): number =>
        rows.reduce((count, row) => count + (row.item.role === "user" ? row.item.parts.filter(part => part.kind === "image").length : 0), 0)
      const branchImages = sourceImages.length === userImages(items)
        ? sourceImages.slice(0, userImages(items.slice(0, selectedIndex)))
        : sourceImages
      const created = await spawnInto(found.stationId, {
        by: "person",
        displayName: `${found.session.displayName} (fork)`,
        ...(found.session.parentId === undefined ? {} : { parent: { id: found.session.parentId, namedBy: { kind: "person" } } }),
        program,
        keepAlive: false,
        ...(run.seat === undefined ? {} : { seat: run.seat }),
        draft: text,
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
      }, undefined, "running")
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

  const prepareSwitchLaunchFiles = async (
    id: string,
    sources: Readonly<Record<string, string>> | undefined,
  ): Promise<{ files: Readonly<Record<string, string>>; manifest: Readonly<Record<string, string>> }> => {
    const entries = sourceEntriesOf(sources)
    if (entries.length === 0) return { files: {}, manifest: {} }
    const directory = join(conversationsDirectory, `${id}.launch-files`)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const written = await writeSources(directory, entries)
    return { files: written.files, manifest: written.hashes }
  }

  const relaunch = async (
    id: string,
    program: AgentProgram,
    options?: RelaunchOptions,
  ): Promise<boolean> => {
    const inherited = launchEnvironment.variables()
    const ambientCwd = captureAmbientCwd()
    switching.add(id)
    try {
      return await withGate(id, async () => {
      if (!scope.accepting) speakably("The daemon is stopping.")
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      const isStopLatched = running.get(id)?.isStopLatched === true
      const standingAccount = accountNamed(namedAccountOf(found.session.run.program, found.session.run.configured?.account))
      const isSameProgram = found.session.run.program === program.id
      const restarts = options?.restart === true
      const reopens = options?.reopen === true
      const keepsProgram = options?.rewind !== undefined || restarts || reopens
      if (options?.rewind !== undefined && !isSameProgram) speakably("The conversation's program changed before its earlier message could be prepared; edit it again.")
      if (restarts && !isSameProgram) speakably("The conversation's program changed before it could start over; start it over again.")
      const account = options?.account === undefined && isSameProgram ? standingAccount : accountNamed(namedAccountOf(program.id, options?.account))
      const wornBefore = found.session.run.configured
      const standingNamed = namedAccountOf(program.id, wornBefore?.account)
      let launchConfigured: ConversationConfigured = keepsProgram ? { ...wornBefore, ...(standingNamed === undefined ? {} : { account: standingNamed }) } : {
        ...(options?.targetModel === undefined ? {} : { model: modelOfValue(options.targetModel.value) }),
        ...(options?.effort === undefined ? {} : { thinkingLevel: options.effort }),
        ...(account === undefined ? {} : { account }),
      }
      let wear = wearOf(launchConfigured)
      const isStandingAccount = account === standingAccount
      const isWearing = Object.keys(wear).length > 0
      if (isSameProgram && isStandingAccount && !isWearing && !keepsProgram) return false
      const base = await accountBaseOf(inherited, program.id, launchConfigured)
      const transport = expectConversationTransport(program.transport, `The agent program "${program.id}"`)
      remember(program)
      const source = options?.source !== undefined && options.source.id === found.session.run.program ? options.source : undefined
      remember(source)
      let entry = running.get(id)
      if (entry !== undefined && (entry.state.status !== "idle" || entry.state.busy !== null || entry.state.pendingRequests.length > 0)) {
        speakably("Wait for the conversation to settle before switching its program.")
      }
      if (keepsProgram && entry !== undefined) {
        const model = settingOf(entry.state.program, RESERVED_SETTINGS.model)
        const effort = settingOf(entry.state.program, RESERVED_SETTINGS.effort)
        launchConfigured = {
          ...launchConfigured,
          ...(model?.kind === "choice" && typeof model.value === "string" ? { model: modelOfValue(model.value) } : {}),
          ...(effort?.kind === "choice" && typeof effort.value === "string" ? { thinkingLevel: effort.value } : {}),
        }
        wear = wearOf(launchConfigured)
      }
      if (ambientCwd.kind === "unavailable") throw ambientCwd.failure
      const actualCwd = await canonicalLaunchCwd(ambientCwd.cwd, found.session.launch.cwd)
      await verifyLaunchFiles(conversationsDirectory, id, found.session.run.files)
      recheckSkillFolders(found.session.run.stateDir, id)
      if (found.session.run.stateDir !== undefined) await skillFiles.readPinnedSkills(skillStateDir(found.session.run.stateDir), found.session.run.skills)
      const carriedSkills = isConfiguredAgentLaunch(found.session.launch)
        ? await skillFiles.readPinnedSkills(skillStateDir(found.session.run.stateDir ?? stateDirOf(id)), found.session.launch.skills)
        : undefined
      conversationSkillsOf(carriedSkills?.sources ?? {}, program.skills)
      const targetLaunch = (() => {
        try {
          const targetFiles = launchFilePaths(conversationsDirectory, id, launchFileManifest(program.files))
          const stateDir = found.session.run.stateDir ?? stateDirOf(id)
          const skills = launchSkillsOf(stateDir, Object.keys(program.skills ?? {}), carriedSkills?.manifest)
          return launchOf(program, { newId: randomId,
            stateDir,
            ...(targetFiles === undefined ? {} : { files: targetFiles }),
            environment: authoredOver(base, found.session.launch.env),
            wear,
            ...(skills === undefined ? {} : { skills }),
          })
        } catch { return undefined }
      })()
      if (targetLaunch !== undefined) {
        await requireInstalled(program, targetLaunch.executable, lookupPathOf(found.session.launch.env, targetLaunch.env, base), actualCwd)
      }
      let history: ConversationRow[] | undefined
      let unread: HandoffUnread | undefined
      const restingForModel = options?.targetModel !== undefined && entry === undefined
        ? await restingHistoryOf(id, found.session.run, source).catch((error: unknown) => {
            speakably(`The conversation's history could not be read whole (${messageOf(error)}); the program was not switched.`)
          })
        : undefined
      if (restingForModel?.kind === "inside") {
        speakably("Revive this conversation before choosing a model on another program; its history lives inside the current program.")
      }
      if (entry === undefined) {
        const resting = restingForModel ?? await restingHistoryOf(id, found.session.run, source).catch((error: unknown) => {
          speakably(`The conversation's history could not be read whole (${messageOf(error)}); the program was not switched.`)
        })
        if (resting.kind === "rows") {
          history = resting.rows
          if (resting.unread !== undefined) unread = { kind: "past-bounds", ...resting.unread }
        } else {
          const record = found.session.run
          const notLoaded = (reason: string): HandoffUnread => ({
            kind: "not-loaded",
            from: source?.label ?? record.program,
            reason,
            where: record.resume === undefined
              ? `${source?.label ?? record.program}'s own store`
              : `${source?.label ?? record.program}'s own store, under its session ${JSON.stringify(record.resume)}`,
          })
          const revived = await reviveHeld(id, { then: restarts ? "words" : "continue", by: "automatic", ...(source === undefined ? {} : { program: source }) }, inherited, ambientCwd, () => {})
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
            speakably("Wait for the conversation to settle before switching its program.")
          }
        }
      }
      if (entry !== undefined) {
        const read = await readHistory(entry)
        if (read.kind !== "complete") {
          speakably("The conversation's history could not be fully re-read; the program was not switched.")
        }
        history = withSaidRows(readingOf(entry), canonicalRows(entry.prefix, read.rows, envelopeOf(entry)), entry.prefix.length)
        if (read.unread !== undefined) unread = { kind: "past-bounds", ...read.unread }
      }
      let restoredDraft: string | undefined
      if (options?.rewind !== undefined) {
        const point = (history ?? []).findIndex(row => row.cursor === options.rewind && row.item.role === "user")
        if (point === -1) speakably(`The cursor "${options.rewind}" is not a message of this conversation to edit.`)
        if (options.keepsDraft !== true) restoredDraft = textOfItem(history![point]!.item)
        history = history!.slice(0, point)
      }
      const judged = requireConversation(id)
      if (judged.session.run?.kind !== "conversation") speakably(`The session "${id}" is not a conversation.`)
      const run = judged.session.run
      const judgedLaunch = JSON.stringify(judged.session.launch)
      const judgedAlive = judged.session.alive
      const standing = entry
      const { launch: previousLaunch, kept } = configuredLaunchOf(id, judged.session, run, source, inherited)
      recheckSkillFolders(run.stateDir, id)
      if (run.stateDir !== undefined) await skillFiles.readPinnedSkills(skillStateDir(run.stateDir), run.skills)
      const pinnedConversation = await skillFiles.readPinnedSkills(skillStateDir(run.stateDir ?? stateDirOf(id)), previousLaunch.skills)
      const carriedSources = conversationSkillsOf(pinnedConversation.sources, program.skills)
      const configuredLaunch: ConfiguredAgentLaunchRecord = { ...previousLaunch, skills: pinnedConversation.manifest }
      const epoch = run.summary.epoch + 1
      const token = mintToken()
      const targetDir = join(conversationsDirectory, `${id}-${handoffNonce(randomId()).slice(0, 12)}`)
      const held = (await heldImagesOf(id)).length
      const switchedAt = new Date(now()).toISOString()
      const restartedRows = restarts ? restartedRowsOf(prefixRowsOf(history ?? []), switchedAt) : undefined
      const carriedWearing = (worn: AgentWear) => restartedRows !== undefined ? { rows: restartedRows, whole: restartedRows } : carriedRowsOf(
        prefixRowsOf(history ?? []),
        {
          ...(options?.rewind !== undefined ? { rewound: true as const } : reopens ? { reopened: true as const } : { switched: {
            from: source?.label ?? run.program,
            faces: switchFacesOf(run, program, worn),
            ...(options?.reason === undefined ? {} : { reason: options.reason }),
            ...(account === undefined ? {} : { account }),
          } }),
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
      } | undefined
      const cleanup: unknown[] = []
      const abandonTarget = async (): Promise<void> => {
        if (target !== undefined) {
          try { await takeChild(target) } catch (error) { cleanup.push(error) }
        }
        cleanup.push(...(await removeTargetResource(targetDir)))
      }
      const provisional: Provisional = { committed: false, failure: undefined }
      let startingRegistered = false
      const settleStarting = (): void => {
        if (!startingRegistered) return
        startingRegistered = false
        startingAgentLifecycle?.settle(token)
      }
      try {
        const prepared = await prepareSwitchLaunchFiles(id, program.files)
        await mkdir(targetDir, { mode: 0o700 })
        let prefixFile = await writeHandoffFiles(targetDir, carried.rows, carried.whole)
        const authored = configuredLaunch.env
        const targetSkills = await skillFiles.writeSkills(targetDir, program.skills)
        const ownSkills = await skillFiles.writeSkills(targetDir, carriedSources)
        const skills = launchSkillsOf(targetDir, targetSkills, ownSkills)
        const environment = authoredOver(base, authored)
        const launch = launchOf(program, { newId: randomId, stateDir: targetDir, files: prepared.files, environment, wear, ...(skills === undefined ? {} : { skills }) })
        const childEnv = effectiveEnv(base, launch.env, authored, token)
        const access = await captureAccess(program, {
          stateDir: targetDir,
          cwd: actualCwd,
          environment: childEnv,
          epoch,
        })
        if (startingAgentLifecycle !== undefined) {
          startingAgentLifecycle.begin(token, { sessionId: id, stationId: found.stationId })
          startingRegistered = true
        }
        const live = await standUpChild({
          sessionId: id,
          epoch,
          token,
          draft: restoredDraft ?? run.draft ?? "",
          ...(run.sent === undefined ? {} : { sent: run.sent }),
          transport,
          effort: program.effort,
          wornEffort: launchConfigured.thinkingLevel ?? program.launchWear?.effort,
          resume: undefined,
          executable: launch.executable,
          args: launch.args,
          cwd: actualCwd,
          env: childEnv,
          stateDir: targetDir,
          skills,
          prefix: carried.rows,
        })
        live.isStopLatched = isStopLatched
        target = live
        watchProvisional(live, provisional)
        const provisionalRun: ConversationRun = {
          kind: "conversation",
          program: program.id,
          stateDir: targetDir,
          ...(access === undefined ? {} : { transcriptAccess: access }),
          summary: { ...run.summary, epoch },
          keepAlive: run.keepAlive,
          rest: NOT_RESTING,
        }
        let failure: unknown = provisional.failure
        let probe: HistoryRead = { kind: "incomplete" }
        try {
          const [read] = await Promise.all([readHistory(live, provisionalRun), refreshFacts(live)])
          probe = read
          if (keepsProgram && read.kind === "complete") {
            const refused = await wearConfigured(live, launchConfigured)
            if (refused !== undefined) speakably(`The conversation refused its settings while returning to the message: ${refused}.`)
            await refreshFacts(live)
          }
        } catch (error) {
          failure = failure ?? error
        }
        if (failure === undefined && probe.kind === "complete" && options?.targetModel !== undefined) {
          const value = options.targetModel.value
          if (!offersModel(settingOf(live.state.program, RESERVED_SETTINGS.model), value)) {
            speakably(`The target program does not offer model "${value}".`)
          }
          await request(live, { kind: "configure", setting: RESERVED_SETTINGS.model, value })
          await request(live, { kind: "describe" })
          if (namesAnotherModel(settingOf(live.state.program, RESERVED_SETTINGS.model), value)) {
            speakably(`The target program did not confirm model "${value}".`)
          }
        }
        const wornEffort = settingOf(live.state.program, RESERVED_SETTINGS.effort) === undefined ? undefined : options?.effort
        const { thinkingLevel: _unworn, ...unworn } = launchConfigured
        const configured = keepsProgram ? launchConfigured : wornEffort === undefined ? unworn : launchConfigured
        if (failure === undefined && probe.kind === "complete" && wornEffort !== undefined && live.effort.kind === "live") {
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
        live.state = withItems(live.state, withSaidRows(readingOf(live), canonicalRows(carried.rows, probe.rows, undefined), carried.rows.length))
        const {
          configured: _cleared,
          draft: _earlierDraft,
          resume: _retired,
          handoff: _retiredHandoff,
          files: _retiredFiles,
          stateDir: _retiredDir,
          sessionFile: _retiredFile,
          transcriptAccess: _retiredAccess,
          rest: _retiredRest,
          retired: _earlierRetired,
          programLabel: _retiredLabel,
          programIcon: _retiredIcon,
          home: _earlierHome,
          leftFrom: _earlierLeft,
          interruptedTurn,
          ...restRun
        } = run
        const handoff: ConversationHandoffRecord = { lifecycle: restarts ? "sent" : "pending", from: run.program, nonce: handoffNonce(randomId()), prefix: prefixFile }
        const isBackWhereItLeft = run.leftFrom !== undefined && isSameAccount(run.leftFrom.choice, { program: program.id, ...(account === undefined ? {} : { account }) })
        const routed = options?.routed ?? (isBackWhereItLeft || options?.by === "person" ? {} : routedAsIs(run))
        const source = run.stateDir ?? run.sessionFile
        const retired = [...(run.retired ?? []), ...(source !== undefined && isDirectlyInside(source, conversationsDirectory) ? [source] : [])]
        const nextRun: ConversationRunRecord = {
          ...restRun,
          ...(interruptedTurn === undefined || restarts ? {} : { interruptedTurn }),
          ...((restoredDraft ?? run.draft ?? "") === "" ? {} : { draft: restoredDraft ?? run.draft }),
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
          ...(routed.home === undefined ? {} : { home: routed.home }),
          ...(routed.leftFrom === undefined ? {} : { leftFrom: routed.leftFrom }),
          rest: NOT_RESTING,
          summary: summarizeConversation(live.state),
        }
        planned = { handoff, nextRun }
      } catch (error) {
        await abandonTarget()
        settleStarting()
        if (cleanup.length > 0) throw new AggregateError([error, ...cleanup], "Program switch startup and cleanup failed.")
        throw error
      }
      const adopted = target!
      const plan = planned!
      try {
        if (startingRegistered) startingAgentLifecycle!.beginCommit(token)
        await writer.write((document) => {
          const owner = requireConversation(id, document)
          if (owner.stationId !== found.stationId) speakably(`The session "${id}" moved to another station mid-switch.`)
          options?.guard?.(owner.session, owner.stationId)
          const { document: next, changed } = mapRecord(document, id, (session) => {
            if (
              session.run?.kind !== "conversation" ||
              session.run.summary.epoch !== run.summary.epoch ||
              session.alive !== judgedAlive ||
              JSON.stringify(session.launch) !== judgedLaunch ||
              running.get(id) !== standing
            ) {
              speakably(`The session "${id}" changed mid-switch.`)
            }
            const revived = judgedAlive ? {} : { inputRevision: advancedInputRevisionOf(session) }
            const { savedCode: _plannedCode, compaction: _plannedAsk, ...plannedRun } = plan.nextRun
            const { savedCode, compaction } = session.run
            return { ...session, ...revived, alive: true, token, launch: configuredLaunch, run: { ...plannedRun, ...(savedCode === undefined ? {} : { savedCode }), ...(compaction === undefined ? {} : { compaction }), stateDir: targetDir } }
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
          settleStarting()
          const refusal = new Error("The conversation's program switch could not be confirmed; switch again explicitly before sending.")
          if (failures.length > 0) throw new AggregateError([refusal, ...failures], "Program switch fencing did not finish.")
          throw refusal
        }
        const failures: unknown[] = []
        try { await takeChild(adopted) } catch (cleanupError) { failures.push(cleanupError) }
        failures.push(...(await removeTargetResource(targetDir)))
        settleStarting()
        if (failures.length > 0) throw new AggregateError([error, ...failures], "Program switch commit and cleanup failed.")
        throw error
      }
      settleStarting()
      provisional.committed = true
      failedStarts.delete(id)
      adopted.prefix = carried.rows
      adopted.handoff = plan.handoff
      running.delete(id)
      running.set(id, adopted)
      watchExit(adopted)
      routeSoon(adopted)
      armRelease(adopted)
      broadcast(id, { type: "hello", epoch })
      broadcast(id, { type: "snapshot", state: adopted.state })
      if (standing !== undefined) report(operations, () => takeChild(standing), `[tend] the retired program child for "${id}" did not close cleanly after the switch:`)
      await pruneRetired([requireConversation(id).session]).catch((error: unknown) => {
        diagnose(`[tend] the folders "${id}" left could not be pruned; the next boot tries again:`, error)
      })
      return true
      })
    } finally {
      switching.delete(id)
      resumeHeld(id)
    }
  }

  const relaunchOnly = async (id: string, program: AgentProgram, options?: RelaunchOptions): Promise<void> => {
    await relaunch(id, program, options)
  }

  const restart = async (id: string, program: AgentProgram, by: TurnStopper, options?: { guard?: RelaunchOptions["guard"] }): Promise<void> => {
    const entry = running.get(id)
    if (entry !== undefined && !isSettledState(entry.state)) await rest(id, by)
    await relaunch(id, program, { source: program, restart: true, ...(options?.guard === undefined ? {} : { guard: options.guard }) })
  }

  const ledgerOf = (accounts: ConversationPolicy["accounts"], walked: readonly AgentChoice[]): ExhaustionLedger => {
    const at = new Date(now())
    const spent = accounts.exhaustedAt(at).map(entry => {
      const account = accountNamed(entry.account)
      return { program: entry.program, ...(entry.until === null ? {} : { until: entry.until }), ...(account === undefined ? {} : { account }), ...(entry.model === undefined ? {} : { model: entry.model }) }
    })
    const missing = walked
      .filter(choice => !accounts.has(choice.program, choice.account))
      .map(choice => ({ program: choice.program, ...(choice.account === undefined ? {} : { account: choice.account }) }))
    return { at: at.getTime(), marks: [...spent, ...missing] }
  }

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

  const untilSettled = async (id: string, work: () => Promise<void>): Promise<void> => {
    const settled = Promise.withResolvers<void>()
    void settled.promise.catch(() => undefined)
    const waiting = scope.child(() => { settled.reject(new Error("The daemon is stopping.")) })
    const unsubscribe = subscribe(id, (line) => {
      if (line.type === "end") settled.reject(new Error("The conversation left the board before its turn settled."))
      if (line.type !== "progress") return
      if (line.event.kind === "settled") settled.resolve()
      if (line.event.kind === "status" && line.event.status === "idle" && line.event.busy === undefined) settled.resolve()
      if (line.event.kind === "status" && line.event.status === "exited") settled.reject(new Error("The agent program exited before its turn settled."))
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

  const replyTo = async (id: string, prompt: HandoffPrompt, doesCarry: boolean, voice: Voice): Promise<string> => {
    await untilSettled(id, () => withGate(id, async () => { await promptLive(requireRunning(id), { ...prompt, delivery: "start", recall: null }, doesCarry, voice) }))
    return lastReplyOf(requireRunning(id).state.items)
  }

  const contextFillOf = (state: ConversationState): { contextPercent?: number } => {
    const contextPercent = contextPercentOf(state.chips)
    return contextPercent === undefined ? {} : { contextPercent }
  }

  const walkFor = (agentPolicy: ConversationPolicy | undefined, stationId: string, seat: string | null) =>
    walkOf(writer.current().agents, stationId, agentPolicy?.fenceOf(stationId, null) ?? ALLOW_EVERYTHING, agentPolicy?.seatLadderOf(stationId, seat) ?? null)
  const fallbackOf = (stationId: string, seat: string | null): AgentFallback | undefined => walkFor(policy, stationId, seat)?.ladder

  const probesOf = (): readonly FallbackProbe[] => {
    const probes = Object.values(writer.current().agents?.ladders ?? {}).flatMap(ladder => ladder.rules.probes)
    return probes.filter((probe, index) => probes.findIndex(other => isSameAccount(other, probe)) === index)
  }

  const warnedPrefixOf = (choice: AgentChoice): string => `${choice.program}\u0000${choice.account ?? ""}\u0000`

  const conversationRunOf = (id: string): ConversationRunRecord | undefined => {
    const run = writer.current().stations.flatMap(station => station.sessions).find(session => session.id === id)?.run
    return run?.kind === "conversation" ? run : undefined
  }

  const clearWarnings = (id: string): void => {
    const run = conversationRunOf(id)
    const warned = warnedWindows.get(id)
    if (run === undefined || warned === undefined) return
    const prefix = warnedPrefixOf(choiceOfRun(run))
    const cleared = [...warned].filter(key => key.startsWith(prefix))
    cleared.forEach(key => warned.delete(key))
    if (cleared.length > 0) movedOnWarning.delete(id)
  }

  const actOnLimit = (entry: Running, after: Promise<void>): void => {
    const limit = entry.heardLimit
    const refusal = entry.heardRefusal
    entry.heardRefusal = undefined
    if (limit === undefined && entry.state.limit === undefined) clearWarnings(entry.sessionId)
    if (policy === undefined) return
    if (limit === undefined && refusal !== undefined) {
      actBeforeHeld(entry, async () => {
        await after
        await governRefusal(policy, entry, refusal)
      }, `[tend] the provider refusal of "${entry.sessionId}" could not be acted on:`)
      return
    }
    if (limit === undefined) {
      if (conversationRunOf(entry.sessionId)?.home === undefined) return
      actBeforeHeld(entry, async () => {
        await after
        await routeRunning(policy, entry)
      }, `[tend] the conversation "${entry.sessionId}" could not move up to the agent that came back:`)
      return
    }
    const isTurnRefused = entry.isTurnRefused === true
    entry.heardLimit = undefined
    entry.isTurnRefused = undefined
    actBeforeHeld(entry, async () => {
      await after
      await governLimit(policy, entry, limit, isTurnRefused)
    }, `[tend] the usage limit of "${entry.sessionId}" could not be acted on:`)
  }

  const actBeforeHeld = (entry: Running, work: () => Promise<void>, label: string): void => {
    const id = entry.sessionId
    if (!operations.accepting) return
    acting.set(id, (acting.get(id) ?? 0) + 1)
    report(operations, async () => {
      try {
        await work()
      } finally {
        const left = (acting.get(id) ?? 1) - 1
        if (left === 0) acting.delete(id)
        else acting.set(id, left)
        resumeHeld(id)
      }
    }, label)
  }

  const handOffOnLimit = async (agentPolicy: ConversationPolicy, entry: Running, move: {
    readonly stationId: string
    readonly run: ConversationRunRecord
    readonly target: AgentChoice
    readonly limit: UsageLimit
    readonly reason: string
    readonly failedPrompt?: HandoffPrompt
    readonly routed?: Routed
    readonly isReturning: boolean
    readonly refusal?: ProviderRefusal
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
        ...wearingOf(target),
        reason: movedBecause,
        ...(move.routed === undefined ? {} : { routed: move.routed }),
      })
      if (!hasMoved) throw new Error(`the conversation already runs on ${target.program} with ${target.account ?? OWN_ACCOUNT} as its account`)
      hasStood = true
    }
    const handoffOperations: HandoffOperations = {
      promptSource: async (prompt) => {
        if (limit.exhausted) speakably(`${label} cannot take a prompt: ${move.reason}.`)
        if (hasStood) speakably(`${label} no longer holds this conversation; it moved to ${targetProgram.label ?? targetProgram.id}.`)
        return replyTo(id, prompt, false, BY_TEND)
      },
      handOverToTarget: async (prompt) => { await stand(); return replyTo(id, prompt, true, BY_TEND) },
      handOverInstead: async (prompt) => {
        await stand()
        const reply = await replyTo(id, prompt, false, BY_TEND)
        const live = requireRunning(id)
        if (live.handoff?.lifecycle === "pending") {
          const sent: ConversationHandoffRecord = { ...live.handoff, lifecycle: "sent" }
          await writeHandoff(live, sent)
          live.handoff = sent
        }
        return reply
      },
      promptTarget: async (prompt) => { await stand(); return replyTo(id, prompt, false, PERSON) },
      compactTarget: async () => {
        await stand()
        await untilSettled(id, () => configure(id, { setting: RESERVED_SETTINGS.compact, value: null }))
      },
      writeFile: (name, text) => writeStrategyFile(sourceDir, name, text),
      readFile: (name) => readStrategyFile(sourceDir, name),
      note: (text) => { noteOn(id, text) },
    }
    const hadBackgroundWork = entry.state.backgroundTasks > 0
    governing.add(id)
    try {
      const historyFile = await writeStrategyFile(sourceDir, CARRIED_FILE, handoffHistoryText(prefixRowsOf(entry.state.items)))
      const outcome = await strategy.handOff({
        source: { ...current, isExhausted: limit.exhausted },
        target,
        labels: { source: agentLabelOf(label, current), target: agentLabelOf(targetProgram.label ?? targetProgram.id, target) },
        carried: { rows: entry.state.items.length, historyFile, ...contextFillOf(entry.state) },
        ...(move.failedPrompt === undefined ? {} : { failedPrompt: move.failedPrompt }),
        limit,
        ...(move.isReturning ? { isReturning: true } : {}),
        ...(move.refusal === undefined ? {} : { refusal: move.refusal }),
        rules: move.rules,
      }, handoffOperations)
      if (outcome === "moved") await stand()
      const left = move.routed?.leftFrom
      if (hasStood && left !== undefined && !move.isReturning) noteMoved(id, targetProgram, left, hadBackgroundWork)
    } catch (error) {
      noteOn(id, `${move.reason}; the move to ${target.program} did not finish: ${messageOf(error)}`)
    } finally {
      governing.delete(id)
      resumeHeld(id)
    }
    return hasStood
  }

  const agentLabelOf = (program: string, choice: AgentChoice): string =>
    choice.model === undefined ? program : `${program} · ${modelNameOf(choice.model.modelId)}`

  const noteMoved = (id: string, program: AgentProgram, from: ConversationLeftFrom, hadBackgroundWork: boolean): void => {
    const live = running.get(id)
    if (live === undefined) return
    const model = summarizeConversation(live.state, live.kept).model
    const label = program.label ?? program.id
    const row = systemNoteRow(from.refusal === undefined
      ? movedNoteOf({ from: programLabelOf({ program: from.choice.program }), until: from.resetsAt }, label, model, hadBackgroundWork)
      : refusalMovedNoteOf(label, model, hadBackgroundWork))
    live.movedNote = { at: live.state.items.length, row }
    live.state = withItems(live.state, [...live.state.items, row])
    broadcast(id, { type: "snapshot", state: live.state })
  }

  const governLimit = async (agentPolicy: ConversationPolicy, entry: Running, limit: UsageLimit, isTurnRefused: boolean): Promise<void> => {
    if (running.get(entry.sessionId) !== entry || governing.has(entry.sessionId)) return
    await moveOnLimit(agentPolicy, entry, limit, isTurnRefused)
  }

  const rungUnderPickOf = (agentPolicy: ConversationPolicy, stationId: string, run: ConversationRunRecord, current: AgentChoice): AgentChoice | undefined => {
    const rung = ladderOf(agentPolicy, stationId, run)?.rungs.find(candidate => isSameAccount(candidate, current))
    if (rung?.model === undefined || current.model === undefined || isSameChoice(rung, current)) return undefined
    return current.effort === undefined ? rung : { ...rung, effort: current.effort }
  }

  const governRefusal = async (agentPolicy: ConversationPolicy, entry: Running, refusal: ProviderRefusal): Promise<void> => {
    const id = entry.sessionId
    if (running.get(id) !== entry || governing.has(id)) return
    const found = requireConversation(id)
    const fallback = fallbackOf(found.stationId, seatOfRun(found.session.run))
    if (found.session.run?.kind !== "conversation" || fallback === undefined) return
    const run = found.session.run
    const current = choiceOfRun(run)
    const target = rungUnderPickOf(agentPolicy, found.stationId, run, current) ??
      (fallback.onRefusal === undefined ? undefined : refusalRouteOf(fallback.onRefusal, current))
    if (target === undefined || !isRungAllowed(agentPolicy, found.stationId, target, seatOfRun(found.session.run))) return
    const label = agentLabelOf(programLabelOf(run), current)
    if (isSameChoice(current, target)) {
      noteOn(id, refusedTooNoteOf(label))
      writeSummaryReported(entry)
      return
    }
    const reason = refusalReasonOf(label)
    const failedPrompt = entry.lastPrompt ?? lastUserPromptOf(entry.state.items)
    await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target,
      limit: { window: refusal.reason, exhausted: false, detail: reason },
      reason,
      ...(failedPrompt === undefined ? {} : { failedPrompt }),
      routed: run.leftFrom === undefined
        ? { leftFrom: { choice: current, window: refusal.reason, resetsAt: new Date(now()).toISOString(), refusal } }
        : routedAsIs(run),
      isReturning: false,
      refusal,
      rules: fallback.rules,
    })
  }

  const refusalHomeOf = (entry: Running): { readonly from: ConversationLeftFrom & { readonly refusal: ProviderRefusal }; readonly rules: FallbackRules } | undefined => {
    const id = entry.sessionId
    const from = conversationRunOf(id)?.leftFrom
    const fallback = from?.refusal === undefined ? undefined : fallbackOf(requireConversation(id).stationId, seatOfRun(requireConversation(id).session.run))
    if (from?.refusal === undefined || fallback === undefined || refusalReturnOf(fallback.rules) !== "on-next-prompt") return undefined
    if (governing.has(id) || switching.has(id) || gateHeld.has(id) || !isSettledState(entry.state)) return undefined
    return { from: { ...from, refusal: from.refusal }, rules: fallback.rules }
  }

  const returnAfterRefusal = (agentPolicy: ConversationPolicy, entry: Running, home: NonNullable<ReturnType<typeof refusalHomeOf>>, prompt: HandoffPrompt): void => {
    const id = entry.sessionId
    actBeforeHeld(entry, async () => {
      const found = requireConversation(id)
      const run = found.session.run
      const homeProgram = agentPolicy.programOf(found.stationId, home.from.choice.program)
      const hasStood = run?.kind === "conversation" && homeProgram !== undefined && await handOffOnLimit(agentPolicy, entry, {
        stationId: found.stationId,
        run,
        target: home.from.choice,
        limit: { window: home.from.window, exhausted: false, detail: home.from.refusal.reason },
        reason: refusalBackReasonOf(homeProgram.label ?? homeProgram.id),
        failedPrompt: prompt,
        isReturning: true,
        refusal: home.from.refusal,
        rules: home.rules,
      })
      const live = running.get(id)
      if (hasStood || live === undefined) return
      await withGate(id, async () => { await promptLive(live, { ...prompt, delivery: "start", recall: null }, true, PERSON) })
    }, `[tend] the conversation "${id}" could not go back to the agent whose provider refused:`)
  }

  const ladderOf = (agentPolicy: ConversationPolicy, stationId: string, run: Pick<ConversationRunRecord, "pinned" | "seat"> | undefined): Walk | undefined => {
    const agents = writer.current().agents
    const seat = run?.seat ?? null
    const walked = homeLadderOf({ pinned: run?.pinned?.ladder, station: walkFor(agentPolicy, stationId, seat)?.name, ladders: agents?.ladders ?? {} })
    if (walked === undefined) return undefined
    const rungs = walked.ladder.rungs.filter(rung => isRungAllowed(agentPolicy, stationId, rung, seat)).map(wornRungOf)
    return { name: walked.name, rungs, rules: walked.ladder.rules, refusalOf: route => rungRefusalOf(agentPolicy, stationId, route, seat) }
  }

  const decisionOf = (agentPolicy: ConversationPolicy, ladder: Walk, run: ConversationRunRecord, event: RoutingEvent): Decision =>
    decide({
      standing: { route: choiceOfRun(run), home: run.home === undefined ? undefined : { kind: "ladder", ladder: ladder.name } },
      event,
      ladder,
      fence: ALLOW_EVERYTHING,
      ledger: ledgerOf(agentPolicy.accounts, [...ladder.rungs, choiceOfRun(run)]),
      refusalOf: ladder.refusalOf,
    })

  const routedAsIs = (run: ConversationRunRecord): Routed => ({
    ...(run.home === undefined ? {} : { home: run.home }),
    ...(run.leftFrom === undefined ? {} : { leftFrom: run.leftFrom }),
  })

  const routedTo = (ladder: Ladder, run: ConversationRunRecord, target: AgentChoice, left: ConversationLeftFrom | undefined): Routed => {
    if (ladder.rungs.findIndex(rung => isSameAccount(rung, target)) === 0) return {}
    const kept = run.leftFrom !== undefined && !isSameAccount(run.leftFrom.choice, target) ? run.leftFrom : left
    return kept === undefined ? { home: LADDER_HOME } : { home: LADDER_HOME, leftFrom: kept }
  }

  const commitMark = async (agentPolicy: ConversationPolicy, id: string, mark: Mark): Promise<void> => {
    const { program, account, ...exhaustion } = mark
    await agentPolicy.accounts.markExhausted(program, account, exhaustion)
      .catch((error: unknown) => diagnose(`[tend] the spent limit of "${id}" could not be written to the ledger:`, messageOf(error)))
    probes?.wake()
  }

  const standLimit = (entry: Running, standing: Pick<UsageLimit, "account" | "meanwhile">): void => {
    const state = withLimitStanding(entry.state, standing)
    if (state === entry.state) return
    entry.state = state
    broadcast(entry.sessionId, { type: "snapshot", state })
  }

  const moveOnLimit = async (agentPolicy: ConversationPolicy, entry: Running, limit: UsageLimit, isTurnRefused: boolean): Promise<void> => {
    const id = entry.sessionId
    const found = requireConversation(id)
    if (found.session.run?.kind !== "conversation") return
    const run = found.session.run
    const current = choiceOfRun(run)
    const label = limitLabelOf(programLabelOf(run), current, limit.window)
    const reason = limitReasonOf(label, limit)
    const mark = markLeft(current, limit, now(), agentPolicy.accounts.availabilityOf(current.program, current.account), probeOf(probesOf(), current) !== undefined)
    if (limit.exhausted) {
      movedOnWarning.delete(id)
      await commitMark(agentPolicy, id, mark)
    }
    const ladder = ladderOf(agentPolicy, found.stationId, run)
    const decision: Decision = ladder === undefined ? { kind: "stay" } : decisionOf(agentPolicy, ladder, run, { kind: "limit", limit })
    const failedPrompt = isTurnRefused ? entry.lastPrompt ?? lastUserPromptOf(entry.state.items) : undefined
    const heldPrompt = failedPrompt ?? null
    const isSignedOut = current.program === "claude-code" && limit.window === SIGNED_OUT_WINDOW
    const raiseSignIn = (wait: AskWait): void => {
      if (!isSignedOut) return
      report(operations, () => agentPolicy.signedOut({ sessionId: id, program: current.program, account: current.account ?? OWN_ACCOUNT, accountWords: accountWordsOf(current.account), wait }),
        `[tend] the sign-in question of "${id}" could not be raised:`)
    }
    if (decision.kind === "hold") {
      entry.heldForAgent = { limit, failedPrompt: heldPrompt, until: decision.until === null ? null : new Date(decision.until).toISOString() }
      standLimit(entry, { account: accountWordsOf(current.account), meanwhile: { kind: "held", until: entry.heldForAgent.until } })
      armRouting()
      noteOn(id, heldNoteOf(label, limit))
      writeSummaryReported(entry)
      raiseSignIn({ waits: true })
      return
    }
    if (decision.kind === "stay" || ladder === undefined) {
      standLimit(entry, { account: accountWordsOf(current.account) })
      if (limit.exhausted) noteOn(id, noFallbackNoteOf(label, limit))
      raiseSignIn({ waits: true })
      return
    }
    const target = decision.to
    const movedBecause = decision.modelChanged === undefined ? reason : `${reason}; ${decision.modelChanged}`
    const warned = `${warnedPrefixOf(current)}${limit.window}`
    const warnings = warnedWindows.get(id) ?? new Set<string>()
    if (!limit.exhausted && warnings.has(warned)) return
    if (!limit.exhausted) warnedWindows.set(id, warnings.add(warned))
    if (!limit.exhausted && movedOnWarning.has(id)) return
    const hasStood = await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target,
      limit,
      reason: movedBecause,
      ...(failedPrompt === undefined ? {} : { failedPrompt }),
      routed: routedTo(ladder, run, target, { choice: current, window: limit.window, resetsAt: mark.until ?? new Date(now()).toISOString() }),
      isReturning: false,
      rules: ladder.rules,
    })
    if (hasStood && !limit.exhausted) {
      movedOnWarning.add(id)
      await commitMark(agentPolicy, id, mark)
    }
    armRouting()
    const rung = agentPolicy.programOf(found.stationId, target.program)
    const next = limitLabelOf(rung?.label ?? target.program, target, SIGNED_OUT_WINDOW)
    if (hasStood) standLimit(entry, { account: accountWordsOf(current.account), meanwhile: { kind: "moved", to: next } })
    raiseSignIn(hasStood ? { waits: false, assumption: `Work goes on with ${next}.` } : { waits: true })
  }

  type LandingChoice = Pick<ConversationSpawnInput, "program" | "model" | "thinkingLevel" | "account">
  type ChoiceLanding = { readonly choice: LandingChoice; readonly routed: Routed | undefined; readonly skipped: readonly SkippedRung[]; readonly modelChanged?: string }
  type SpawnLanding = { readonly input: ConversationSpawnInput; readonly routed: Routed | undefined; readonly skipped: readonly SkippedRung[]; readonly modelChanged?: string }

  const skippedRungsOf = (asked: AgentChoice, ladder: Walk, target: AgentChoice, ledger: ExhaustionLedger, at: Date): SkippedRung[] => {
    const passed = [asked, ...ladder.rungs.slice(0, ladder.rungs.findIndex(rung => isSameAccount(rung, target)))]
      .filter((rung, index, rungs) => !isSameAccount(rung, target) && isExhausted(rung, ledger) && rungs.findIndex(earlier => isSameAccount(earlier, rung)) === index)
    const spent = policy?.accounts.exhaustedAt(at) ?? []
    return passed.map(rung => {
      const mark = spent.find(entry => isMarkOn(entry, rung))
      return {
        program: rung.program,
        account: rung.account ?? OWN_ACCOUNT,
        model: rung.model ?? null,
        window: mark?.window ?? SIGNED_OUT_WINDOW,
        until: mark?.until ?? null,
      }
    })
  }

  const choiceLandingOf = (stationId: string, choice: LandingChoice, seat: string | undefined): ChoiceLanding => {
    const unmoved: ChoiceLanding = { choice, routed: undefined, skipped: [] }
    const ladder = policy === undefined ? undefined : ladderOf(policy, stationId, seat === undefined ? undefined : { seat })
    if (policy === undefined || ladder === undefined) return unmoved
    const account = accountNamed(choice.account)
    const resolved: AgentChoice = {
      program: choice.program.id,
      ...(choice.model === undefined ? {} : { model: choice.model }),
      ...(choice.thinkingLevel === undefined ? {} : { effort: choice.thinkingLevel }),
      ...(account === undefined ? {} : { account }),
    }
    const at = new Date(now())
    const spent = policy.accounts.exhaustedAt(at).find(entry => isMarkOn(entry, resolved))
    if (spent === undefined && policy.accounts.has(resolved.program, resolved.account)) return unmoved
    const ledger = ledgerOf(policy.accounts, [...ladder.rungs, resolved])
    const decision = decide({ standing: { route: resolved, home: undefined }, event: { kind: "wake" }, ladder, fence: ALLOW_EVERYTHING, ledger, refusalOf: ladder.refusalOf })
    if (decision.kind !== "move") return unmoved
    const target = decision.to
    const program = policy.programOf(stationId, target.program)!
    const rung = ladder.rungs.find(candidate => isSameAccount(candidate, target))
    const thinkingLevel = keptEffortOf(program.effort, choice.thinkingLevel, rung?.effort)
    const left: Routed = spent === undefined ? {} : { leftFrom: { choice: resolved, window: spent.window, resetsAt: spent.until ?? new Date(now()).toISOString() } }
    return {
      ...(decision.modelChanged === undefined ? {} : { modelChanged: decision.modelChanged }),
      choice: {
        program,
        ...(target.model === undefined ? {} : { model: target.model }),
        ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
        ...(target.account === undefined ? {} : { account: target.account }),
      },
      routed: ladder.rungs.findIndex(rung => isSameAccount(rung, target)) === 0 ? left : { home: LADDER_HOME, ...left },
      skipped: skippedRungsOf(resolved, ladder, target, ledger, at),
    }
  }

  const landingOf = (stationId: string, input: ConversationSpawnInput): SpawnLanding => {
    const landed = choiceLandingOf(stationId, input, input.seat)
    if (landed.routed === undefined) return { input, routed: undefined, skipped: [] }
    const { model: _model, thinkingLevel: _thinkingLevel, account: _account, ...kept } = input
    return { input: { ...kept, ...landed.choice }, routed: landed.routed, skipped: landed.skipped, ...(landed.modelChanged === undefined ? {} : { modelChanged: landed.modelChanged }) }
  }

  const fallbackAnswerOf = (from: ConversationLeftFrom, landed: Pick<ChoiceLanding, "skipped" | "modelChanged">): SpawnFallbackFrom =>
    ({ program: from.choice.program, window: from.window, resetsAt: from.resetsAt, skipped: [...landed.skipped], ...(landed.modelChanged === undefined ? {} : { modelChanged: landed.modelChanged }) })

  const landing = (stationId: string, choice: LandingChoice, seat?: string): SessionLanding => {
    const landed = choiceLandingOf(stationId, choice, seat)
    const left = landed.routed?.leftFrom
    return {
      program: landed.choice.program.id,
      ...(landed.choice.model === undefined ? {} : { model: landed.choice.model }),
      ...(landed.choice.thinkingLevel === undefined ? {} : { thinkingLevel: landed.choice.thinkingLevel }),
      ...(left === undefined ? {} : { fallbackFrom: fallbackAnswerOf(left, landed) }),
    }
  }

  const spentOf = (mark: { readonly window: string; readonly until: string | null; readonly reason?: string } | undefined): StationLadderSpent =>
    mark === undefined ? { window: SIGNED_OUT_WINDOW, until: null, reason: null } : { window: mark.window, until: mark.until, reason: mark.reason ?? null }

  const stationLadder = (stationId: string): StationLadder | null => {
    const ladder = policy === undefined ? undefined : ladderOf(policy, stationId, undefined)
    if (policy === undefined || ladder === undefined) return null
    const ledger = ledgerOf(policy.accounts, ladder.rungs)
    const marks = policy.accounts.exhaustedAt(new Date(now()))
    return {
      name: ladder.name,
      rungs: ladder.rungs.map(rung => ({
        program: rung.program,
        account: rung.account ?? OWN_ACCOUNT,
        model: rung.model ?? null,
        spent: isExhausted(rung, ledger) ? spentOf(marks.find(mark => isMarkOn(mark, rung))) : null,
      })),
    }
  }

  const fallbackLineOf = (landed: ConversationSpawnInput, from: ConversationLeftFrom, skipped: readonly SkippedRung[], modelChanged: string | undefined): string => {
    const runsOn = choiceWordsOf({
      program: landed.program.id,
      ...(landed.model === undefined ? {} : { model: landed.model }),
      ...(landed.thinkingLevel === undefined ? {} : { effort: landed.thinkingLevel }),
    })
    const account = accountNamed(landed.account)
    return `You were asked to run on ${choiceWordsOf(from.choice)}; you run on ${runsOn}${account === undefined ? "" : ` with the ${account} account`} instead: ${skippedWordsOf(skipped)}${modelChanged === undefined ? "" : `; ${modelChanged}`}.`
  }

  const toldOfFallback = (landing: SpawnLanding, from: ConversationLeftFrom | undefined): ConversationSpawnInput => {
    const landed = landing.input
    return from === undefined || landed.prompt === undefined || landed.prompt.message === ""
      ? landed
      : { ...landed, prompt: { ...landed.prompt, message: `${fallbackLineOf(landed, from, landing.skipped, landing.modelChanged)}\n\n${landed.prompt.message}` } }
  }

  const spawnOnLiveAgent = async (stationId: string, input: ConversationSpawnInput): Promise<SpawnAnswer> => {
    const landed = landingOf(stationId, input)
    const left = landed.routed?.leftFrom
    const spawned = await spawnInto(stationId, toldOfFallback(landed, left), landed.routed, "running")
    return left === undefined ? spawned : { ...spawned, fallbackFrom: fallbackAnswerOf(left, landed) }
  }

  const spawnRestingOnLiveAgent = (stationId: string, input: RestingConversationSpawnInput): Promise<{ id: string }> => {
    const landed = landingOf(stationId, { ...input, by: "automatic" })
    return spawnInto(stationId, landed.input, landed.routed, "resting")
  }

  const isSettledState = (state: ConversationState): boolean =>
    state.status === "idle" && state.busy === null && state.pendingRequests.length === 0

  const LONGEST_WAIT_MS = 2_147_483_647
  const RETURN_RETRY_FIRST_MS = 60_000
  const RETURN_RETRY_LONGEST_MS = 30 * 60_000
  const MOVES_AT_ONCE = 2
  const UNNAMED_WINDOW = "usage"

  const upReasonOf = (run: ConversationRunRecord, target: AgentChoice, label: string): string => {
    const left = run.leftFrom
    return left !== undefined && left.refusal === undefined && isSameAccount(left.choice, target)
      ? resetReasonOf(limitLabelOf(label, target, left.window), left.window)
      : backReasonOf(label)
  }

  const moveUp = async (agentPolicy: ConversationPolicy, entry: Running): Promise<void> => {
    const id = entry.sessionId
    const run = conversationRunOf(id)
    if (running.get(id) !== entry || run?.home === undefined || entry.heldForAgent !== undefined) return
    if (governing.has(id) || switching.has(id) || gateHeld.has(id) || !isSettledState(entry.state) || (returnNotBefore.get(id) ?? 0) > now()) return
    const found = requireConversation(id)
    const ladder = ladderOf(agentPolicy, found.stationId, run)
    const decision = ladder === undefined ? undefined : decisionOf(agentPolicy, ladder, run, { kind: "idle" })
    if (ladder === undefined || decision?.kind !== "move") return
    const target = decision.to
    const targetProgram = agentPolicy.programOf(found.stationId, target.program)
    if (targetProgram === undefined) return
    const reason = upReasonOf(run, target, targetProgram.label ?? targetProgram.id)
    const left = run.leftFrom
    const hasStood = await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target,
      limit: { window: left?.window ?? UNNAMED_WINDOW, ...(left === undefined ? {} : { resetsAt: left.resetsAt }), exhausted: false, detail: reason },
      reason,
      routed: routedTo(ladder, run, target, undefined),
      isReturning: true,
      rules: ladder.rules,
    })
    if (!hasStood) {
      const failures = (returnFailures.get(id) ?? 0) + 1
      returnFailures.set(id, failures)
      returnNotBefore.set(id, now() + cappedExponentialDelay(failures - 1, RETURN_RETRY_FIRST_MS, 2, RETURN_RETRY_LONGEST_MS))
      return
    }
    forgetReturnFailures(id)
    const landed = running.get(id)
    const refusal = landed?.state.limit
    if (landed === undefined || refusal?.exhausted !== true) return
    await moveOnLimit(agentPolicy, landed, refusal, false)
  }

  const forgetReturnFailures = (id: string): void => {
    returnFailures.delete(id)
    returnNotBefore.delete(id)
  }

  const wakeHeld = async (agentPolicy: ConversationPolicy, entry: Running): Promise<void> => {
    const id = entry.sessionId
    const held = entry.heldForAgent
    const run = conversationRunOf(id)
    if (running.get(id) !== entry || held === undefined || run === undefined) return
    const found = requireConversation(id)
    const ladder = ladderOf(agentPolicy, found.stationId, run)
    if (ladder === undefined) return
    const decision = decisionOf(agentPolicy, ladder, run, { kind: "wake" })
    if (decision.kind === "hold") {
      entry.heldForAgent = { ...held, until: decision.until === null ? null : new Date(decision.until).toISOString() }
      writeSummaryReported(entry)
      return
    }
    entry.heldForAgent = undefined
    entry.summaryWrittenAt = now()
    await writeSummary(entry, AS_RECORDED)
    if (decision.kind === "stay") {
      const prompt = held.failedPrompt
      if (prompt !== null) await withGate(id, async () => { await promptLive(entry, { ...prompt, delivery: "start", recall: null }, false, PERSON) })
      return
    }
    const target = decision.to
    const current = choiceOfRun(run)
    const freesAt = freeAt(current, ledgerOf(agentPolicy.accounts, []))
    const hasStood = await handOffOnLimit(agentPolicy, entry, {
      stationId: found.stationId,
      run,
      target,
      limit: held.limit,
      reason: backReasonOf(agentPolicy.programOf(found.stationId, target.program)?.label ?? target.program),
      ...(held.failedPrompt === null ? {} : { failedPrompt: held.failedPrompt }),
      routed: routedTo(ladder, run, target, { choice: current, window: held.limit.window, resetsAt: new Date(freesAt ?? now()).toISOString() }),
      isReturning: false,
      rules: ladder.rules,
    })
    const landed = running.get(id)
    const refusal = landed?.state.limit
    if (!hasStood || landed === undefined || refusal?.exhausted !== true) return
    await moveOnLimit(agentPolicy, landed, refusal, true)
  }

  const routeSoon = (entry: Running): void => {
    const run = conversationRunOf(entry.sessionId)
    const ladder = policy === undefined || run?.home === undefined ? undefined : ladderOf(policy, requireConversation(entry.sessionId).stationId, run)
    if (policy !== undefined && run !== undefined && ladder !== undefined && decisionOf(policy, ladder, run, { kind: "idle" }).kind === "move") isSweepDue = true
    armRouting()
  }

  const releasedRecordOf = (id: string) => {
    const found = writer.current().stations
      .flatMap(station => station.sessions.map(session => ({ session, stationId: station.id })))
      .find(each => each.session.id === id)
    const run = found?.session.run
    if (found === undefined || found.session.alive || running.has(id) || run?.kind !== "conversation" || run.rest.kind !== "released" || run.home === undefined) return undefined
    return { session: found.session, stationId: found.stationId, run }
  }

  const reviveReleased = async (agentPolicy: ConversationPolicy, id: string): Promise<void> => {
    const released = releasedRecordOf(id)
    const ladder = released === undefined ? undefined : ladderOf(agentPolicy, released.stationId, released.run)
    if (released === undefined || ladder === undefined) return
    const { session, stationId, run } = released
    const decision = decisionOf(agentPolicy, ladder, run, { kind: "idle" })
    if (decision.kind !== "move" || run.leftFrom === undefined || !hasLeftWorkPending(session.lastActiveAt, run.leftFrom)) return
    const target = decision.to
    const home = agentPolicy.programOf(stationId, target.program)
    if (home === undefined) return
    const atHand = agentPolicy.programOf(stationId, run.program)
    await admittedStart(revive)(id, { by: "automatic", then: "words", ...(atHand === undefined ? {} : { program: atHand }) })
    const landed = conversationRunOf(id)
    if (!running.has(id) || landed === undefined || !isSameAccount(choiceOfRun(landed), target)) return
    await speakInto(id, returnWordsOf(home.label ?? home.id), "queue", "now", BY_TEND)
  }

  const moveQueues = new Map<string, { active: number; readonly waiting: (() => void)[] }>()

  const inMoveQueue = async (key: string, work: () => Promise<void>): Promise<void> => {
    const queue = moveQueues.get(key) ?? { active: 0, waiting: [] }
    moveQueues.set(key, queue)
    if (queue.active < MOVES_AT_ONCE) queue.active += 1
    else await new Promise<void>(resolve => { queue.waiting.push(resolve) })
    try {
      await work()
    } finally {
      const next = queue.waiting.shift()
      if (next !== undefined) next()
      else queue.active -= 1
      if (queue.active === 0) moveQueues.delete(key)
    }
  }

  const credentialKeyOf = (route: AgentChoice): string => `${route.program}\u0000${route.account ?? OWN_ACCOUNT}`

  const routing = new Set<string>()

  const routeInQueue = async (id: string, key: string | undefined, work: () => Promise<void>): Promise<void> => {
    if (key === undefined || routing.has(id)) return
    routing.add(id)
    try {
      await inMoveQueue(key, work)
    } finally {
      routing.delete(id)
      armRouting()
    }
  }

  const routeRunning = (agentPolicy: ConversationPolicy, entry: Running): Promise<void> => {
    const id = entry.sessionId
    const run = conversationRunOf(id)
    const stationId = run === undefined ? undefined : requireConversation(id).stationId
    const ladder = stationId === undefined || run === undefined ? undefined : ladderOf(agentPolicy, stationId, run)
    if (run === undefined || ladder === undefined) return Promise.resolve()
    if (entry.heldForAgent !== undefined) {
      const decision = decisionOf(agentPolicy, ladder, run, { kind: "wake" })
      return routeInQueue(id, credentialKeyOf(decision.kind === "move" ? decision.to : choiceOfRun(run)), () => wakeHeld(agentPolicy, entry))
    }
    if (run.home === undefined || (returnNotBefore.get(id) ?? 0) > now()) return Promise.resolve()
    const decision = decisionOf(agentPolicy, ladder, run, { kind: "idle" })
    return routeInQueue(id, decision.kind === "move" ? credentialKeyOf(decision.to) : undefined, () => moveUp(agentPolicy, entry))
  }

  const routeReleased = (agentPolicy: ConversationPolicy, id: string): Promise<void> => {
    const released = releasedRecordOf(id)
    const ladder = released === undefined ? undefined : ladderOf(agentPolicy, released.stationId, released.run)
    if (released === undefined || ladder === undefined) return Promise.resolve()
    const decision = decisionOf(agentPolicy, ladder, released.run, { kind: "idle" })
    return routeInQueue(id, decision.kind === "move" ? credentialKeyOf(decision.to) : undefined, () => reviveReleased(agentPolicy, id))
  }

  const releasedHere = () =>
    writer.current().stations
      .flatMap(station => station.sessions.map(session => ({ session, stationId: station.id })))
      .flatMap(({ session, stationId }) => session.machine === machineId && !session.alive && !running.has(session.id) && session.run?.kind === "conversation" && session.run.rest.kind === "released"
        ? [{ id: session.id, stationId, run: session.run }]
        : [])

  const releasedWithHome = (): readonly string[] =>
    releasedHere().filter(released => released.run.home !== undefined).map(released => released.id)

  const releasedHeld = () => releasedHere().filter(released => released.run.held !== undefined)

  const wakeReleased = async (agentPolicy: ConversationPolicy, id: string): Promise<void> => {
    const released = releasedHeld().find(each => each.id === id)
    const ladder = released === undefined ? undefined : ladderOf(agentPolicy, released.stationId, released.run)
    if (released === undefined || ladder === undefined || decisionOf(agentPolicy, ladder, released.run, { kind: "wake" }).kind === "hold") return
    const atHand = agentPolicy.programOf(released.stationId, released.run.program)
    await admittedStart(revive)(id, { by: "automatic", then: "words", ...(atHand === undefined ? {} : { program: atHand }) })
    const entry = running.get(id)
    if (entry?.heldForAgent === undefined) return
    await wakeHeld(agentPolicy, entry)
  }

  const routeReleasedHeld = (agentPolicy: ConversationPolicy, released: ReturnType<typeof releasedHeld>[number]): Promise<void> => {
    const ladder = ladderOf(agentPolicy, released.stationId, released.run)
    if (ladder === undefined) return Promise.resolve()
    const decision = decisionOf(agentPolicy, ladder, released.run, { kind: "wake" })
    if (decision.kind === "hold") return Promise.resolve()
    return routeInQueue(released.id, credentialKeyOf(decision.kind === "move" ? decision.to : choiceOfRun(released.run)), () => wakeReleased(agentPolicy, released.id))
  }

  let isSweepDue = false

  const sweepRoutes = (): void => {
    isSweepDue = false
    if (policy === undefined || !operations.accepting) return
    for (const entry of [...running.values()]) {
      report(operations, () => routeRunning(policy, entry),
        `[tend] the conversation "${entry.sessionId}" could not move to the agent that came back:`)
    }
    for (const released of releasedHeld()) {
      report(operations, () => routeReleasedHeld(policy, released),
        `[tend] the released conversation "${released.id}" could not wake for the agent that came back:`)
    }
    for (const id of releasedWithHome()) {
      report(operations, () => routeReleased(policy, id),
        `[tend] the released conversation "${id}" could not go back to the agent that came back:`)
    }
    armRouting()
  }

  let routingTimer: { readonly at: number; readonly stop: () => void } | undefined

  const nextRoutingAt = (): number | undefined => {
    if (policy === undefined || Object.keys(writer.current().agents?.ladders ?? {}).length === 0) return undefined
    const held = releasedHeld()
    const isWatched = [...running.values()].some(entry => entry.heldForAgent !== undefined || conversationRunOf(entry.sessionId)?.home !== undefined) || releasedWithHome().length > 0 || held.length > 0
    if (!isWatched) return undefined
    const ledger = ledgerOf(policy.accounts, [])
    const frees = soonestFreeAt(ledger.marks.map(({ program, account }) => ({ program, ...(account === undefined ? {} : { account }) })), ledger)
    const retries = [...returnNotBefore.values()].filter(at => at > ledger.at)
    const heldDue = held.flatMap(released => {
      const until = released.run.held?.until
      return typeof until === "string" && Date.parse(until) > ledger.at ? [Date.parse(until)] : []
    })
    const due = [...(frees === null ? [] : [frees]), ...retries, ...heldDue, ...(isSweepDue ? [ledger.at] : [])]
    return due.length === 0 ? undefined : Math.min(...due)
  }

  const armRouting = (): void => {
    const at = nextRoutingAt()
    if (routingTimer?.at === at) return
    routingTimer?.stop()
    routingTimer = undefined
    if (at === undefined || !operations.accepting) return
    const delay = Math.min(LONGEST_WAIT_MS, Math.max(0, at - now()))
    const armed = { stop: (): void => {} }
    operations.runFork(foreignCallback<boolean>((settle) => {
      const timer = timers.setTimeout(() => { settle.succeed(true) }, delay)
      armed.stop = () => {
        timers.clearTimeout(timer)
        settle.succeed(false)
      }
      return () => { timers.clearTimeout(timer) }
    }).pipe(Effect.andThen((fired) => Effect.sync(() => {
      if (!fired) return
      routingTimer = undefined
      sweepRoutes()
    }))))
    routingTimer = { at, stop: () => { armed.stop() } }
  }

  const probeProgramOf = (agentPolicy: ConversationPolicy, probe: ProbeChoice): AgentProgram =>
    writer.current().stations.map(station => agentPolicy.programOf(station.id, probe.program)).find(program => program !== undefined) ??
    speakably(`No station offers ${probe.program}, so its probe cannot run.`)

  const probeOutcomeOf = (client: TransportClient, signal: AbortSignal): Promise<ProbeOutcome> => {
    const outcome = Promise.withResolvers<ProbeOutcome>()
    let isRefused = false
    let isAnswered = false
    const aborted = (): void => { outcome.reject(signal.reason) }
    signal.addEventListener("abort", aborted, { once: true })
    const stop = client.events((event) => {
      if (event.kind === "limit" && event.limit.exhausted) isRefused = true
      if (event.kind === "item" && event.item.role === "agent" && event.item.parts.some(part => part.kind === "text" && part.text.trim() !== "")) isAnswered = true
      if (event.kind === "settled" || event.kind === "exited") outcome.resolve(isAnswered && !isRefused ? "answered" : "refused")
    })
    return outcome.promise.finally(() => {
      stop()
      signal.removeEventListener("abort", aborted)
    })
  }

  const probeTurn = async (agentPolicy: ConversationPolicy, probe: ProbeChoice, signal: AbortSignal): Promise<ProbeOutcome> => {
    const program = probeProgramOf(agentPolicy, probe)
    const transport = expectConversationTransport(program.transport, `The agent program "${program.id}"`)
    const id = `sess-probe-${randomId().slice(0, 13)}`
    const stateDir = stateDirOf(id)
    const configured: ConversationConfigured = { model: probe.model, ...(program.effort.kind !== "none" && probe.effort !== undefined ? { thinkingLevel: probe.effort } : {}), ...(probe.account === undefined ? {} : { account: probe.account }) }
    await mkdir(stateDir, { recursive: true, mode: 0o700 })
    try {
      const prepared = await prepareLaunchFiles(conversationsDirectory, id, program.files, syncOwnerDirectory)
      const base = await accountBaseOf(launchEnvironment.variables(), program.id, configured)
      const launch = launchOf(program, { newId: randomId, stateDir, files: prepared.files, environment: authoredOver(base, undefined), wear: wearOf(configured) })
      const entry = await standUpChild({
        sessionId: id, epoch: 1, token: mintToken(), draft: "", transport,
        effort: program.effort, wornEffort: configured.thinkingLevel ?? program.launchWear?.effort, resume: undefined,
        executable: launch.executable, args: launch.args, cwd: stateDir,
        env: effectiveEnv(base, launch.env, undefined, mintToken()), stateDir, skills: undefined,
      })
      try {
        const worn = await wearConfigured(entry, configured)
        if (worn !== undefined) speakably(`${program.label ?? program.id} refused the probe's model: ${worn}.`)
        const outcome = probeOutcomeOf(entry.client, signal)
        const sent = await entry.client.send({ kind: "prompt", message: PROBE_PROMPT, delivery: "start" })
        if (sent.kind === "refused") return "refused"
        return await withDeadline(outcome, { ms: PROBE_DEADLINE_MS, timers, expired: () => "refused" as const })
      } finally {
        await takeChild(entry)
      }
    } finally {
      await Promise.all([removeLaunchFiles(conversationsDirectory, id), rm(stateDir, { recursive: true, force: true })])
    }
  }

  const followClear = (): void => {
    sweepRoutes()
  }

  const probes = policy === undefined ? undefined : startAgentProbes({
    scope: operations,
    timers,
    now,
    probes: probesOf,
    choiceOf: createProbeChoices({ ladders: () => Object.values(writer.current().agents?.ladders ?? {}), catalogModelOf: policy.catalogModelOf }),
    accounts: policy.accounts,
    probeTurn: (probe, signal) => probeTurn(policy, probe, signal),
    onCleared: () => { followClear() },
    report: diagnose,
  })

  const probeNow = async (probe: ProbeChoice): Promise<ProbeOutcome> => {
    if (probes === undefined) speakably("This daemon keeps no agent policy, so no probe can run.")
    return probes.probeNow(probe)
  }

  const accountSignedIn = (program: string, account: string): void => {
    if (policy === undefined) return
    followClear()
  }

  const abort = async (id: string, by: TurnStopper): Promise<void> => {
    const entry = requireRunning(id)
    latch(entry, by)
    await acknowledged(entry, interrupt(entry, by))
  }

  const latch = (entry: Running, by: TurnStopper): void => {
    if (by === "person" && (isTurnActive(entry.state) || entry.delivering > 0)) entry.isStopLatched = true
  }

  const stopNow = (entry: Running, by: TurnStopper): Promise<CommandOutcome> | undefined => {
    latch(entry, by)
    return isTurnActive(entry.state) ? interrupt(entry, by) : undefined
  }

  const interrupt = (entry: Running, by: TurnStopper): Promise<CommandOutcome> => {
    const sent = entry.client.send({ kind: "abort" })
    const stopped = entry.state.status === "running"
      ? entry.continuationStop?.turn === entry.turnSequence ? entry.continuationStop : { turn: entry.turnSequence, accepted: false, settled: false }
      : undefined
    if (stopped !== undefined) entry.continuationStop = stopped
    const previousStop = entry.stop
    if (isTurnActive(entry.state)) entry.stop = { kind: "turn", by }
    if (entry.isStopLatched) armStopGrace(entry, false)
    writeSummaryReported(entry)
    return sent.then((outcome) => {
      if (outcome.kind === "accepted" && entry.continuationStop === stopped && stopped !== undefined && stopped.turn === entry.turnSequence) stopped.accepted = true
      if (outcome.kind === "refused" && entry.continuationStop === stopped && stopped?.accepted === false) entry.continuationStop = undefined
      if (outcome.kind === "refused" && !entry.isStopLatched) entry.stop = previousStop
      if (outcome.kind === "refused") writeSummaryReported(entry)
      publishContinuation(entry)
      return outcome
    })
  }

  const acknowledged = async (entry: Running, sent: Promise<CommandOutcome>): Promise<void> => {
    const outcome = await sent
    if (outcome.kind !== "refused") return
    if (entry.isStopLatched) diagnose(`[tend] "${entry.sessionId}" did not acknowledge its stop (${outcome.message}); the stop stands and is sent again if the turn keeps running.`)
    speakably(outcome.message)
  }

  const armStopGrace = (entry: Running, isResent: boolean): void => {
    const turn = entry.turnSequence
    entry.scope.runFork(foreignCallback<void>((settle) => {
      const timer = timers.setTimeout(() => { settle.succeed(undefined) }, STOP_GRACE_MS)
      return () => { timers.clearTimeout(timer) }
    }).pipe(Effect.andThen(Effect.sync(() => {
      if (running.get(entry.sessionId) !== entry || !entry.isStopLatched || entry.turnSequence !== turn || !isTurnActive(entry.state)) return
      const seconds = String(STOP_GRACE_MS / 1000)
      if (!isResent) {
        diagnose(`[tend] "${entry.sessionId}" kept running ${seconds} seconds after its stop; the stop is sent again.`)
        void entry.client.send({ kind: "abort" }).then((outcome) => {
          if (outcome.kind === "refused") diagnose(`[tend] "${entry.sessionId}" did not acknowledge its second stop: ${outcome.message}`)
        }, (error: unknown) => { diagnose(`[tend] "${entry.sessionId}" could not be sent its second stop:`, messageOf(error)) })
        armStopGrace(entry, true)
        return
      }
      diagnose(`[tend] "${entry.sessionId}" kept running ${seconds} seconds after its second stop; it is put to rest.`)
      report(operations, () => putDown(entry), `[tend] "${entry.sessionId}" could not be put to rest after its stop:`)
    }))))
  }

  const putDown = async (entry: Running): Promise<void> => {
    if (running.get(entry.sessionId) !== entry) return
    await stopResting(entry.sessionId, entry, "person")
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
      await request(entry, { kind: "respond", requestId, answer, ...(ask.detail === undefined ? {} : { detail: ask.detail }) })
      if (running.get(id) !== entry) return
      entry.state = withRequestAnswered(entry.state, requestId)
      broadcast(id, { type: "snapshot", state: entry.state })
      await writeSummary(entry, AS_RECORDED)
    })()
    responds.set(key, attempt)
    try { await attempt } finally { responds.delete(key) }
  }

  const relaunchForEffort = async (
    id: string,
    entry: Running,
    change: ConversationSettingChange,
    guard?: (record: SessionRecord, ownerStationId: string) => void,
  ): Promise<void> => {
    const found = requireConversation(id)
    guard?.(found.session, found.stationId)
    if (entry.state.status !== "idle" || entry.state.busy !== null || entry.state.pendingRequests.length > 0) {
      speakably("Wait for the conversation to settle before changing its effort.")
    }
    if (typeof change.value !== "string" || change.value === "") {
      speakably("The effort setting takes one of its levels.")
    }
    const run = found.session.run
    const program = policy === undefined || run?.kind !== "conversation" ? undefined : policy.programOf(found.stationId, run.program)
    if (program === undefined) speakably("The conversation's program is no longer offered on this machine.")
    await relaunchOnly(id, program, { effort: change.value })
    await recordConfigured(id, { thinkingLevel: change.value }, guard)
  }

  const configure = async (
    id: string,
    change: ConversationSettingChange,
    options?: { guard?: (record: SessionRecord, ownerStationId: string) => void; by?: ChosenBy },
  ): Promise<void> => {
    const detaches = options?.by === "person" && change.setting === RESERVED_SETTINGS.model
    const effortEntry = running.get(id)
    if (change.setting === RESERVED_SETTINGS.effort && effortEntry?.effort.kind === "relaunch") {
      await relaunchForEffort(id, effortEntry, change, options?.guard)
      return
    }
    return withGate(id, async () => {
    const guardCurrent = () => {
      const found = requireConversation(id)
      options?.guard?.(found.session, found.stationId)
    }
    guardCurrent()
    if (change.setting === RESERVED_SETTINGS.fork) {
      speakably("A branch is its own verb: fork the conversation before one of its messages.")
    }
    const entry = running.get(id)
    const worn = wornRecordOf(change, entry?.state.program ?? EMPTY_PROGRAM_DESCRIPTION)
    if (entry === undefined && worn !== undefined) {
      const found = requireConversation(id)
      if (found.session.run?.kind !== "conversation") {
        speakably(`The session "${id}" is not a conversation.`)
      }
      await recordConfigured(id, worn, options?.guard, detaches)
      return
    }
    const live = requireRunning(id)
    if (change.setting === RESERVED_SETTINGS.continue) {
      if (change.value !== null || !continuationReady(live) ||
          settingOf(live.state.program, RESERVED_SETTINGS.continue)?.kind !== "action") {
        speakably("There is no manually interrupted turn to continue.")
      }
      guardCurrent()
      const stopped = live.continuationStop!
      const native = live.nativeContinue
      const wasLatched = live.isStopLatched
      live.continuationStop = undefined
      live.isStopLatched = false
      publishContinuation(live)
      const outcome = native
        ? await live.client.send({ kind: "configure", setting: RESERVED_SETTINGS.continue, value: null })
        : await sendPrompt(live, { kind: "prompt", message: CONTINUE_INSTRUCTION, delivery: "start" }, BY_TEND)
      if (outcome.kind === "refused") {
        live.isStopLatched = wasLatched
        if (canRetryStoppedTurn(live, stopped, outcome)) {
          live.continuationStop = stopped
          publishContinuation(live)
        }
        speakably(outcome.message)
      }
      if (hasStartedTurn(outcome)) live.lastPrompt = { message: CONTINUE_INSTRUCTION }
      drainHeld(live)
      return
    }
    if (change.setting === RESERVED_SETTINGS.effort && live.effort.kind === "none") {
      const found = requireConversation(id)
      const label = found.session.run?.kind === "conversation" ? programLabelOf(found.session.run) : live.sessionId
      speakably(`${label} has no effort setting.`)
    }
    if (change.setting !== RESERVED_SETTINGS.compact) {
      await request(live, { kind: "configure", ...change })
      if (worn !== undefined) await recordConfigured(id, worn, undefined, detaches)
      if (change.setting === RESERVED_SETTINGS.effort && typeof change.value === "string") live.wornEffort = change.value
      return
    }

    if (live.state.status !== "idle" || live.state.busy !== null || live.state.pendingRequests.length > 0) {
      speakably("Wait for the conversation to settle before compacting it.")
    }
    guardCurrent()
    await request(live, { kind: "configure", setting: RESERVED_SETTINGS.compact, value: change.value }, { timeoutMs: CONVERSATION_COMPACTION_TIMEOUT_MS })
    })
  }

  const recordConfigured = async (
    id: string,
    worn: ConversationConfigured,
    guard?: (record: SessionRecord, ownerStationId: string) => void,
    detaches = false,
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
          return mapConversationRun(session, ({ home, leftFrom, ...run }) => ({
            ...run,
            ...(detaches || home === undefined ? {} : { home }),
            ...(detaches || leftFrom === undefined ? {} : { leftFrom }),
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
    const inherited = launchEnvironment.variables()
    const actualCwd = await canonicalLaunchCwd(daemonCwd(), input.cwd)
    const pathFor = (derived: Readonly<Record<string, string>> | undefined) => lookupPathOf(env, derived, inherited)
    const rows = await programAvailability({ newId: randomId,
      root: conversationsDirectory,
      sessionId: input.sessionId,
      programs: input.candidates,
      currentProgram: input.currentProgram,
      stateDir: input.stateDir,
      ...(input.resume === undefined ? {} : { resume: input.resume }),
      cwd: actualCwd,
      launchEnvironment: authoredOver(inherited, env),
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

  const reportedRetired = new Set<string>()
  const withoutRemoved = (session: SessionRecord, removed: ReadonlySet<string>): SessionRecord =>
    mapConversationRun(session, (run) => {
      const { retired: earlier, ...rest } = run
      const retired = (earlier ?? []).filter(path => !removed.has(path))
      return retired.length === 0 ? rest : { ...rest, retired }
    })

  const pruneRetired = async (sessions: readonly SessionRecord[]): Promise<void> => {
    const removed = new Set<string>()
    for (const session of sessions) {
      if (session.run?.kind !== "conversation") continue
      for (const path of (session.run.retired ?? []).slice(0, -1)) {
        try {
          await removeRetired(path, conversationsDirectory)
          removed.add(path)
        } catch (error) {
          if (reportedRetired.has(path)) continue
          reportedRetired.add(path)
          diagnose(`[tend] a folder "${session.id}" left could not be removed; the next boot tries again:`, error)
        }
      }
    }
    if (removed.size === 0) return
    await writer.write(document => ({
      ...document,
      stations: document.stations.map(station => ({ ...station, sessions: station.sessions.map(session => withoutRemoved(session, removed)) })),
      archived: document.archived.map(entry => ({ ...entry, session: withoutRemoved(entry.session, removed) })),
    }))
  }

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
              if (session.run.summary.waitingForAgent === undefined || session.run.held !== undefined) return session
              changed = true
              return mapConversationRun(session, (run) => ({ ...run, summary: restingRunSummary(run) }))
            }
            if (running.has(session.id)) return session
            changed = true
            const interrupted = session.run.summary.status === "running" || session.run.summary.status === "waiting"
            return mapConversationRun({ ...session, alive: false }, (run) => ({
              ...run,
              summary: restingRunSummary(run),
              rest: RELEASED,
              ...(interrupted ? { interruptedTurn: { kind: "lost-host" as const, epoch: run.summary.epoch, observedAt: new Date(now()).toISOString() } } : {}),
            }))
          }),
        })),
      }
      return changed ? next : undefined
    })
    const before = writer.current()
    await pruneRetired([...before.stations.flatMap(station => station.sessions), ...before.archived.map(entry => entry.session)].filter(session => session.machine === machineId)).catch((error: unknown) => {
      diagnose("[tend] the folders conversations left could not be pruned; the next boot tries again:", error)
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
    if (!scope.accepting) return
    probes?.wake()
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

  const armReleasedReturns = (): void => {
    sweepRoutes()
  }

  scope.own(async () => {
    const results = await Promise.allSettled([operations.close(), incarnations.close(), subscriptions.close()])
    const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    if (failures.length) return
    await writer.writeIfChanged(document => {
      let changed = false
      const next = {
        ...document,
        stations: document.stations.map(station => ({
          ...station,
          sessions: station.sessions.map(session => {
            const taken = takenAtShutdown.get(session.id)
            if (taken === undefined || session.machine !== machineId || session.run?.kind !== "conversation" || session.run.summary.epoch !== taken.epoch) return session
            if (!session.alive && session.run.summary.status === "exited" && session.run.rest.kind === "released") return session
            changed = true
            return mapConversationRun({ ...session, alive: false }, run => ({
              ...run,
              summary: restingRunSummary(run),
              rest: RELEASED,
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
    holdIfIdle,
    prepareForcedUpdate,
    commitUpdate,
    activeForUpdate,
    leaseOpen: () => updateLease !== undefined,
    spawnInto: admittedStart(spawnOnLiveAgent),
    landing,
    stationLadder,
    spawnRestingInto: admittedStart(spawnRestingOnLiveAgent),
    revive: admittedStart(revive),
    rest: admitted(rest),
    deleteArchived: admitted(deleteArchived),
    prompt: admittedStart(prompt),
    deliverMail: admittedStart(deliverMail),
    markBusyStuck,
    markUnreachableActions,
    holdForMemory,
    tellFromTend,
    canSteer,
    draft: admitted(draft),
    keepAlive: admitted(setKeepAlive),
    pin: admitted(pinConversation),
    unpin: admitted(unpinConversation),
    fork: admittedStart(fork),
    switchProgram: admittedStart(relaunchOnly),
    relaunch: admittedStart(relaunchOnly),
    restart: admittedStart(restart),
    readRestingTranscript: admitted(async (source: TranscriptSource, transport: ConversationTransport | undefined, signal?: AbortSignal) => {
      const shaping = transport ?? (source.program === undefined ? undefined : transportsById.get(source.program))
      const read = shaping === undefined ? { rows: [] } : await readRestingTail(source, shaping, signal === undefined ? undefined : { signal })
      const handoff = source.handoff
      const native = read.unread === undefined ? read.rows : [systemNoteRow(unreadOnCardText(read.unread)), ...read.rows]
      if (handoff === undefined) return native
      const prefix = await readCarried(source.stateDir, handoff).catch((error: unknown) => {
        throw new ConversationReadFailure("resource-limit", messageOf(error))
      })
      return canonicalRows(prefix, native, envelopeFor(source.stateDir, handoff))
    }),
    abort: admitted(abort),
    continueInterruptedTurn: admittedStart(continueInterruptedTurn),
    withdraw: admitted(withdraw),
    recall: admitted(recall),
    steer: admitted(steerHeld),
    respond: admitted(respond),
    configure: admittedStart(configure),
    compactAtTurnEnd: admittedStart(compactAtTurnEnd),
    agentInfo: admitted(agentInfo),
    programs: admitted(programs),
    stationPrograms: admitted(stationPrograms),
    transcript,
    subscribe,
    bootReconcile: admitted(bootReconcile),
    armReleasedReturns,
    accountSignedIn,
    probeNow: admitted(probeNow),
    nextTryOf: (program, account) => probes?.nextTryOf(program, account),
    stop,
  }
}
