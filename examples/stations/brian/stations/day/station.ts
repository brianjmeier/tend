// station.ts — Day's Tend boundary. DAY-05 (ADR 2026-10-01, one action seam): every press of Day's page is an agent-callable action, What the assistant may do picks which other stations' actions the assistant holds under one reviewed reach grant — an unticked one is its proposal, which Brian's Take presses as his own on the page — and the assistant works in the main checkout and stages station changes behind his Allow. The loop carries publisher and Workers requests through tend.requests, reads their answers, and draws the day. A worker on Day's roster may propose a north; Brian approves or dismisses it and may file its suggested ticket. Store writes take turns so a waiting calendar or request cannot lose another act. Day's one assistant (2026-09-30) is spawned when first needed, reads through verbs only it may call, reads and mails every worker in Workers' feed under grants that follow it, a chunk of at most 128 each, and changes the day only through proposals Brian takes; folders and tidies go to Workers as one `tidy` request — filing and folders applied there at once, a fresh start, an archive and a clone's deletion confirmed by Brian — and a ticket goes to Backlog to file and spec once Brian takes the proposal, and a land goes to PRs only on Brian's press. Night (slice 8) runs, all at once, only what Brian put on tonight's list — started by Day's code through Workers' delegate request under AFK, told to leave each pull request open — and ends itself at its hour, or on Day or Back. Every draw carries Needs you (needs-you.ts): what needs Brian, read from what Day and the stations it reads already hold, with Day's own presses over it — seen, Dismiss, Snooze —, the hop to the agent on each row, and Talk to Day pre-filled; every Take undoes, a spec's by asking Backlog to withdraw it. A ticket a worker suggests while Brian is away is its double's to file through Day's own press, under a grant for that one proposal; Catch up says what Backlog filed and Change withdraws it; after Back, Talk to the double re-grants it for one claim so it can undo its own decision; a double retires once its worker did and every answer it gave was marked. The refusal audit: a hard-coded refusal that is no safety gate is no dead end — what holds a thing on tonight's list back is a Needs you row Brian decides with Day's assistant, which reads Backlog's tickets and proposes running it anyway, a repository, or Backlog removing a blocker for him to take — Remove the blocker is his own press too, and undo asks Backlog to put it back; merges, reviews and Night's never-land stay `if`s. DAY-06: the agents in Day's flows note friction by their own judgment, Day's facts attached as evidence; the assistant may propose a retrospective on one station's friction, which Brian takes into a `retrospect` request to the Retrospective — his undo of that Take, confirmed first, asks it to stop the run and archive it; any of them may stage a fix behind Brian's Allow, and what the Retrospective found stands under the station it is about.

import { randomUUID } from "node:crypto"
import { pi } from "tend/agents"
import { dirname, join } from "node:path"

import { defineStation, local, ssh, type ActionProps, type AgentProgram, type MachineDeclaration, type StationRequest, type InferActionInput, type ManagedWork, type SessionSummary, type SettingsSchema, type StationActionListing, type Tend } from "tend"

import { afkInput, allowAssistantInput, askFirstMeetingInput, meetingInput, noteFrictionInput, proposeRetrospectiveInput, retrospectiveInput, proposeActionInput, agreeNorthInput, agreeProposalInput, approveGoalInput, arrangeInput, assistantGoalInput, attachGoalInput, attachInput, changeInput, completeCalendarAuthorizationInput, createGoalInput, cutInput, doubleBriefInput, doubleDecisionInput, fileAndSpecInput, listCalendarsInput, logDayInput, needInput, proposalInput, proposeCutInput, proposedBlockFields, proposeLandInput, proposeLaterInput, proposeNorthInput, proposeRepositoryInput, proposeTidyInput, proposeTonightInput, proposeUnblockInput, removeBlockerInput, readReportInput, rememberInput, reportApplyInput, reportDraftInput, reportEditInput, reportRunInput, reviseGoalInput, rowInput, seeNeedsInput, selectCalendarsInput, skipMeetingInput, snoozeInput, standDoubleInput, takeOverMeetingInput, talkInput, talkToDoubleInput, tonightInput, undoInput, undoStepInput } from "./action-inputs"
import { back, isAfkOn, turnAfkOn, turnAfkOnFromMeeting } from "./afk"
import { allowedAfterAll, allowRefusalOf, drawnReachOf, isJudgedAct, isWithinReach, parsedActionInput, reachOperationsOf, reachPlanOf, reachProseOf } from "./assistant-reach"
import { replacementOperationsOf } from "./lib/replacement-verbs"
import { inSeries } from "./lib/in-series"
import { withSkill } from "./lib/launch-files"
import { asksRecord } from "./lib/asks-record"
import type { Ask } from "./lib/asks"
import { ASSISTANT_NAME, ASSISTANT_REF_KIND, reachOf, ASSISTANT_PROGRAM, assistantSkillOf, assistantOperationsOf, assistantScopesOf, dayProseOf, grantedChunksOf, grantPlanOf, isAssistantCaller, isAssistantSession, MORNING_PLAN_RULE, morningPlanOf, ONLY_THE_ASSISTANT, PLAN_SUGGESTION, PLAN_SUGGESTION_RULE, standingAssistant, workersProseOf, WRAP_UP_TIDY_RULE, wrapUpTidyOf } from "./assistant"
import { assistantMemoryAt } from "./assistant-memory"
import { actionTaken, drawnProposalOf, dropProposal, proposeAction, proposalLineOf, proposeBlock, proposeCut, proposeGoalLine, proposeLand, proposeLater, proposeRepository, proposeSpec, proposeTonight, proposeUnblock, takeAllProposals, takeProposal, type FilingPorts, type TakingPorts } from "./assistant-proposal"
import { dismissNeed, isSnoozeFor, seeNeeds, snoozedUntil, snoozeNeed, wakeSnoozes } from "./need-memory"
import { talkToDayOf } from "./need-hops"
import { meetingTranscripts } from "./meeting-transcripts-station"
import { dayFriction } from "./friction-station"
import { factsOf, factsProseOf } from "./friction"
import { NO_RETROSPECTS, RETROSPECTS_FILE, type Retrospects } from "./lib/friction"
import { readRetrospects } from "./lib/retrospects-file"
import { DOUBLE_REF_KIND } from "./doubles/dispatch"
import type { DrawnNeedStation } from "./presentation"
import { knowsOf, needIn, needsYouOf, withCatchUpHops, type AssistantAsking, type FlowAuthor, type NeedStations, type ReplacementAsk, type ReportShelf } from "./needs-you"
import type { Asked, Opening } from "./asked"
import { arrangeBlock, cutBlock, readName, titleOf, type Block } from "./block"
import { beginCalendarStep, calendarStepReady, clearCalendarStep, enqueueCalendarWrites, failedCalendarWrite, retireCalendarWrites, sentCalendarWrite, type CalendarWrite } from "./calendar/outbox"
import { receiveCalendarSnapshot, selectCalendars, stepCalendar } from "./calendar/state"
import type { DayCalendar } from "./calendar/port"
import { eligibleMeetings, occurrenceKeyOf, type CalendarOccurrence } from "./calendar/occurrence"
import type { MeetingPromptAction, MeetingPromptStep } from "./calendar/prompt"
import { dropBlock, dropRow, filedState, fileRow, isKeptForRow, parkBlock, parkRow, planRow, toLater, type Moved, type Planned } from "./later"
import { dayDrawOf, dayLogOf, railOf, railSpansOf, shownRailOf } from "./draw"
import { backBurner, bringBack, closedState } from "./focus"
import { attachGoal as attachedGoalState, createGoal as createGoalRecord, goalOf, reviseGoal as reviseGoalRecord } from "./goal"
import { approveGoalProposal, askGoalTicket, askSuggestedGoalTicket, dismissGoalProposal, hearGoalTicketAnswers, proposeGoal as proposeGoalRecord, type GoalApproval, type WorkerSeat } from "./goal-proposal"
import { migrateLegacyGoals } from "./goal-migration"
import { advanceWorkerStarts } from "./lifecycle"
import { callerOf } from "./lib/caller"
import { delegations } from "./lib/delegate-requests"
import { doubleBriefOf } from "./doubles/brief"
import { markDoubleChanged, setAsideProposalsOf } from "./doubles/claims"
import { isDoubleOf } from "./doubles/dispatch"
import { REVIEW_BUDGET_MS } from "./doubles/gate"
import { createDoubles } from "./doubles/runtime"
import { changeDoubleBook, dayDoubleRoot, readDoubleClaimBook, recordDoubleDecision, standDoubleAnswers } from "./doubles/store"
import { hearTicketFilings, hearTicketWithdraws, ticketFilingOf } from "./doubles/tickets"
import { openUndoGrant, recordUndo, undoPlanOf, undoTicketClaimOf } from "./doubles/undo-grant"
import { messageOf, quietly } from "./lib/errors"
import { countWord, oneLine } from "./lib/text"
import { carriedEachPass, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"
import { managedRepositoryOf } from "./lib/managed-repositories"
import { FILE_AND_SPEC, FILE_TICKET, itemsPath, readItems, readSpecs, REBLOCK, RESOLVE_NAME, specsPath, UNBLOCK, WITHDRAW_TICKET, type Items } from "./lib/published-items"
import { CLEAR_LAND, LAND } from "./lib/land-requests"
import { NO_PR_ITEMS, prItemsPath, readPrItems, type PrFeed } from "./lib/pr-items"
import { TIDY } from "./lib/tidy-requests"
import { askClearLand, askLand, endedLands, heardLands, landDrawnOf } from "./land"
import { addTonight, againDelegationOf, askBySlotOf, endNight, heldNightItemsOf, isNightEndDue, isNightOn, isStartedTonight, keyOf, landRefusalOf, lastNightLinesOf, lastNightOf, nightDoublesOf, nightDrawnOf, nightStartsOf, pressedRefOf, removeTonight, runTonightAnyway, STARTED_TONIGHT, tonightDecisionsOf, tonightLinesOf, turnNightOn, withTonight, workBySlotOf, type Eligibility, type NightEnd } from "./night"
import { askRowSpec, heardSpecs, heardWithdraws, withdrawOpeningsOf } from "./spec"
import { heardUnblocks, unblockOpeningsOf, unblockTaken } from "./unblock"
import { tidyAskOf, tidyHeardOf } from "./tidy"
import { refuseUnread, type RequestPass } from "./lib/request-pass"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { createWorkerRoster, defaultRosterRoot } from "./lib/worker-roster"
import { dayWorkerFeedRoot, readDayWorkerFeed, type DayWorkerFeed } from "./lib/day-worker-feed"
import { lineOf, refersTo, refersToGoal, refersToNorth, refersToReport } from "./log"
import { pickedName, textNameOf } from "./names"
import { agreeNorth } from "./north"
import { agreedProposalState, dismissedState, proposedState, ticketAskedState, ticketsFiledState, type Seat } from "./proposal"
import { EMPTY_CATCH_UP, NO_NEEDS, type DayDrawLike, type DrawnNeed, type DrawnNeedsYou } from "./presentation"
import { hasRunOn, ranOn, type State } from "./memory"
import { attachRepository, type DayRepositories } from "./repository"
import { resolvedState } from "./resolving"
import { claimReport, EMPTY_REPORT_BOOK, editReportDraft as editedReportDraft, finishReport, isStandupTitle, proposedChangesOf, reportInputsOf, resumeReport, withSweepSession, type ProposedBacklogChange, type ReportBook, type ReportDraft, type ReportInputs, type ReportRun, type ReportSignal, type ReportTrigger } from "./report"
import { dayReportRoot, readReportBook, saveReportBook } from "./report-store"
import { EMPTY_REPORT_APPLY_BOOK, finishReportApply, pendingReportApplies, queueReportApply, type DayReportApply } from "./report-apply"
import { readReportApplyBook, saveReportApplyBook } from "./report-apply-store"
import { APPLY_REPORT, decodeApplyReportResult } from "./lib/report-apply"
import { DAY_CORE_SETTINGS, type DaySettings } from "./settings"
import { askStart, delegationOf, heardStarts, refusedAgain, type StartAsk } from "./start"
import { createDayStore } from "./store"
import { isPlanningDay, planningClockOf, type Instant, type PlanningDay } from "./time"
import { acted, isRetrospectRedone, outboundOf, refusedStep, retrospectsUndoneBy, stepOf, steppedState, NO_STEP, type Direction, type Outbound, type RetrospectTake, type Step } from "./undo"
import { isWrapUpDue, skipTonight, wrapUp } from "./wrap-up"
import { readRefinement, refinementPath, type Refinement } from "./lib/refinement-items"
import { PREPARE_PRESS, prepareRefinementInput } from "./refinement"
import { refinementStation } from "./refinement-station"

export type DayDraw = DayDrawLike

/** A session as a station's props carry it, with its conversation. */
type StationSessions = ActionProps["sessions"]

const ASSISTANT_AUTHOR: FlowAuthor = { who: "Day's assistant", talk: "Talk to Day's assistant" }
const DOUBLE_AUTHOR: FlowAuthor = { who: "A double", talk: "Talk to the double" }
const RETROSPECTIVE_AUTHOR: FlowAuthor = { who: "The Retrospective", talk: "Talk to the Retrospective's worker" }
const isDoubleSession = (session: { refs?: readonly { kind: string }[] }): boolean => session.refs?.some((ref) => ref.kind === DOUBLE_REF_KIND) === true

const PROPOSED = "Proposed to Brian. He agrees it, edits it or dismisses it on Day; read the north again once he has."
const ASSISTANT_PROPOSED = "Proposed to Brian on the Day page; he takes it or drops it. Read the day again to see what he did."
const GOAL_PROPOSED = "Suggested to Brian on Day. The Goal and its ticket stay suggestions until Brian chooses what to do."

/** What an act left: the day after it, the blocks it cut into the day and the ones it took out. */
type Done = { state: State; cut: Block[]; dropped: Block[]; moved?: Block[] }

const outOfTheDay = (moved: Moved): Done => ({ ...moved, cut: [] })
const intoTheDay = (planned: Planned): Done => ({ ...planned, dropped: [] })
const withinDay = (state: State): Done => ({ state, cut: [], dropped: [] })

const isBlock = (state: State, id: string): boolean => state.blocks.some((block) => block.id === id)
const isRow = (state: State, id: string): boolean => state.later.some((row) => row.id === id)

/** A press that reads the same on a block and on a row of Later: the block's act, else the row's. */
const onEither = (id: string, onBlock: (state: State, at: Instant) => Moved, onRow: (state: State, at: Instant) => State) => (state: State, at: Instant): Done => {
  if (isBlock(state, id)) return outOfTheDay(onBlock(state, at))
  if (isRow(state, id)) return withinDay(onRow(state, at))
  throw new Error(`There is no block or row ${id}.`)
}

/** Where Day's names come from: the items the publisher last wrote. Words that matched none of them are asked of the publisher through tend.requests. */
export type DayNames = { read: () => Promise<Items> }
/** The evening report Wrap up triggers (B9). Until it is built none is wired, and the band does not promise one. */
export type DayReport = { isWired: boolean; evening: (day: PlanningDay) => Promise<void> }
/** A real sweep owns the interpretation of transcripts and returns words and
 * proposals. Its `run.key` must resolve to the same sweep session on retry. */
export type DayReportSweep = { run: (input: { tend: Tend<DayDraw>; run: ReportRun; inputs: ReportInputs; sessions: readonly SessionSummary[]; onSession: (id: string) => Promise<void> }) => Promise<{ sessionId: string; recap: string; changes: readonly ProposedBacklogChange[] }> }

const NO_WORKERS: DayWorkerFeed = { status: "missing", at: null, workers: [] }

const NO_REPORT: DayReport = { isWired: false, evening: async () => {} }

const sleepFor = (ms: number): ManagedWork<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const result = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  return { result, teardown: () => clearTimeout(timer) }
}

/** Day's authored integrations and replaceable test ports. A station author
 * may pass any DayCalendar here instead of configuring the gog example. */
export type DaySeams = {
  now?: () => Instant
  newId?: () => string
  newGoalId?: () => string
  names?: DayNames
  seats?: () => Promise<readonly Seat[]>
  workerFeed?: () => Promise<DayWorkerFeed>
  calendarFor?: (tend: Tend<DayDraw>) => DayCalendar
  /** Defaults to read-only. Only authored station code may opt into writes. */
  calendarMode?: "read-only" | "read-write"
  settingsSchema?: SettingsSchema
  report?: DayReport
  sweep?: DayReportSweep
  sleep?: (ms: number) => ManagedWork<void>
  /** Day's standing assistant (Q1). Off unless the station asks for it: it needs an agent on Day's machine. */
  assistant?: boolean
  /** What PRs published of its pull requests (slice 7). */
  prItems?: () => Promise<PrFeed>
  /** How long the gate's checker may take before the call is refused; inside the daemon's 120 s review bound. */
  reviewBudgetMs?: number
  /** What Backlog published of its refinement prep (DAY-03). */
  refinement?: () => Promise<Refinement>
  /** DAY-06: what the Retrospective published of its runs on friction. */
  retrospects?: () => Promise<Retrospects>
}

/** The kinds Day asks the publisher; it reads no request of its own. */
const ASKS: readonly string[] = [RESOLVE_NAME, FILE_TICKET]

/** The machine Day's sessions run on, offering the assistant's program beside the ones it already has. */
const withAssistantProgram = (machine: MachineDeclaration, program: AgentProgram): MachineDeclaration => {
  const agents = [...(machine.agents ?? []), program]
  if (machine.transport === "local") return local({ terminal: machine.terminal, agent: machine.agent, agents })
  return ssh({ host: machine.host, terminal: machine.terminal, agent: machine.agent, agents })
}

export const createDayStation = (profile: WorkflowProfile, settings: DaySettings, seams: DaySeams = {}) => {
  const clock = planningClockOf(settings)
  const store = createDayStore(settings.statePath)
  const now = seams.now ?? Date.now
  const newId = seams.newId ?? (() => `b-${randomUUID()}`)
  const newGoalId = seams.newGoalId ?? (() => `g-${randomUUID()}`)
  const dayId = profile.state.stationId("day")
  const backlogId = profile.state.stationId("backlog")
  const workersId = profile.state.stationId("workers")
  const names = seams.names ?? { read: () => readItems(itemsPath(process.env, backlogId)) }
  const calendarEnabled = seams.calendarFor !== undefined
  const calendarMode = seams.calendarMode ?? "read-only"
  const calendarWritable = calendarMode === "read-write"
  const calendarFor = (tend: Tend<DayDraw>): DayCalendar => {
    if (seams.calendarFor === undefined) throw new Error("Day has no calendar connection configured.")
    return seams.calendarFor(tend)
  }
  const report = seams.report ?? NO_REPORT
  const sweep = seams.sweep
  const reportRoot = dayReportRoot(process.env, profile.state.namespace("day"))
  const doubleRoot = dayDoubleRoot(process.env, profile.state.namespace("day"))
  const sleep = seams.sleep ?? sleepFor
  const evening = { time: settings.wrapUp, isReportWired: report.isWired || sweep !== undefined }
  const delegated = delegations(workersId)
  const catalog = profile.repositories.catalog
  const seats = seams.seats ?? (() => createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("workers")), catalog }).entries())
  const proposalSeats = async (): Promise<WorkerSeat[]> => (await seats()).flatMap((seat) =>
    seat.sessionId === undefined ? [] : [{ slot: seat.slot, sessionId: seat.sessionId, ...(seat.requestId === undefined ? {} : { requestId: seat.requestId }) }])
  const workerFeed = seams.workerFeed ?? (() => readDayWorkerFeed(dayWorkerFeedRoot(process.env, profile.state.namespace("workers")), now()))
  const currentWorkers = async (): Promise<DayWorkerFeed> => (await quietly(workerFeed())) ?? NO_WORKERS
  const prsId = profile.state.stationId("prs")
  const retrospectiveId = profile.state.stationId("retrospective")
  const retrospects = seams.retrospects ?? (() => readRetrospects(join(defaultRosterRoot(process.env, profile.state.namespace("retrospective")), RETROSPECTS_FILE)))
  const prFeed = seams.prItems ?? (() => readPrItems(prItemsPath(process.env, profile.state.namespace("prs")), now()))
  /** PRs' list as Day reads it each tick: one that will not read is missing, said so where it is drawn. */
  const currentPrs = async (): Promise<PrFeed> => (await quietly(prFeed())) ?? { ...NO_PR_ITEMS, status: "missing" }
  /* The backlog refinement (DAY-03): the meeting by Day's title setting, Backlog's prep as it publishes it, what Day asked of it, and the presenting agent's action points filed as Later proposals. */
  const refinement = refinementStation({
    backlogId, title: settings.refinementMeeting, asksPath: join(dirname(settings.statePath), "day.refinement.json"), now, clock,
    feed: seams.refinement ?? (() => readRefinement(refinementPath(process.env, backlogId))),
    fileLater: (points) => inTurn(async () => {
      let state = await store.load()
      const ports = await filingPorts()
      for (const point of points) state = proposeLater(state, point, ports).state
      await store.save(state)
      return points.length
    }),
  })
  const repositories: DayRepositories = { catalog, fallback: settings.repository === "" ? "" : managedRepositoryOf(settings.repository, "Day's repository setting", catalog) }
  const eligibility = async (): Promise<Eligibility> => ({ items: await names.read(), repositories })
  const goalApproval = (input: InferActionInput<typeof approveGoalInput>, state: State): GoalApproval => {
    if (input.targetKind === "existing") {
      return { target: { kind: "existing", id: input.goalId ?? "", expectedRevision: input.expectedRevision ?? 0 }, attachToBlock: input.attachToBlock, ...(input.line === undefined ? {} : { editedLine: input.line }) }
    }
    const proposal = state.goalProposals.find((entry) => entry.id === input.id)
    const suggested = proposal?.intent.kind === "new" ? proposal.intent.repository : undefined
    const repository = input.repository || suggested
    const managed = repository === undefined ? undefined : managedRepositoryOf(repository, "Goal repository", catalog)
    return { target: { kind: "new", id: newGoalId(), ...(managed === undefined ? {} : { repository: managed }) }, attachToBlock: input.attachToBlock, ...(input.line === undefined ? {} : { editedLine: input.line }) }
  }
  const inTurn = inSeries()
  const doubles = createDoubles({
    dayId, workersId, backlogId, root: doubleRoot, clock, isOn: sweep !== undefined, reviewBudgetMs: seams.reviewBudgetMs ?? REVIEW_BUDGET_MS,
    now, sleep, inTurn, currentWorkers, eligibility, loadState: () => store.load(), readItems: () => names.read(),
    logging: (words) => logging(words), drawn: (tend) => drawn(tend),
    noteFriction: async ({ by, ...note }) => { await friction.note(note, by, []) },
  })
  const reportWords: Record<ReportTrigger, string> = { "wrap-up": "Wrap up report", morning: "08:00 report", standup: "Standup report", "on-demand": "On-demand report" }
  /** A finished report and its Log line live in separate durable files. A
   * restart repairs the line if it stopped between those two saves. */
  const recordFinishedReportLogs = async (book: ReportBook): Promise<void> => {
    const state = await store.load()
    const missing = book.runs.filter((run) => run.status === "finished" && !state.log.some((line) =>
      line.at === run.finishedAt && line.what === reportWords[run.trigger] && line.refers.kind === "report" && line.refers.id === run.draftId))
    if (missing.length === 0) return
    await store.save({ ...state, log: [...state.log, ...missing.map((run) => lineOf(run.finishedAt!, reportWords[run.trigger], refersToReport(run.draftId)))] })
  }
  const recoverReportLogs = (): Promise<void> => inTurn(async () => {
    if (sweep !== undefined) await recordFinishedReportLogs(await readReportBook(reportRoot))
  })
  type ReportRequest = ReportSignal | { kind: "resume"; key: string }
  const collectReport = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], signal: ReportRequest): Promise<ReportDraft | null> => {
    if (sweep === undefined) return null
    const claim = await inTurn(async () => {
      const book = await readReportBook(reportRoot)
      const decision = signal.kind === "resume" ? resumeReport(book, signal.key) : claimReport(book, clock, now(), signal)
      if (decision.kind === "start") await saveReportBook(reportRoot, decision.book)
      return decision
    })
    if (claim.kind === "wait") return null
    if (claim.kind === "done") {
      await recoverReportLogs()
      return claim.book.drafts.find((draft) => draft.id === claim.run.draftId) ?? null
    }
    const inputs = reportInputsOf(await currentWorkers(), await names.read())
    const lastNight = claim.run.trigger === "morning" ? await lastNightLines(tend, await store.load(), await currentWorkers()) : []
    const supplied = await sweep.run({ tend, run: claim.run, inputs, sessions, onSession: async (sessionId) => inTurn(async () => {
      const book = await readReportBook(reportRoot)
      const attached = withSweepSession(book, claim.run.key, sessionId)
      if (attached !== book) await saveReportBook(reportRoot, attached)
    }) })
    return inTurn(async () => {
      const book = await readReportBook(reportRoot)
      const attached = withSweepSession(book, claim.run.key, supplied.sessionId)
      if (attached !== book) await saveReportBook(reportRoot, attached)
      const finished = finishReport(attached, claim.run.key, now(), { recap: supplied.recap, changes: supplied.changes, inputs, lastNight })
      if (finished.book !== attached) await saveReportBook(reportRoot, finished.book)
      await recordFinishedReportLogs(finished.book)
      return finished.draft
    })
  }
  const inReportTurn = inSeries()
  const runReport = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], signal: ReportRequest): Promise<ReportDraft | null> =>
    inReportTurn(() => collectReport(tend, sessions, signal))
  const noPendingCalendarStep = (state: State): void => {
    if (!calendarWritable) return
    if (state.calendarOutbox.step !== null) throw new Error("An undo or redo is waiting for Calendar; Day will retry it on the next tick.")
  }
  const retirePendingCalendar = (state: State, at: Instant): State => {
    const pending = state.calendarOutbox
    if (pending.writes.length === 0 && pending.step === null) return state
    const lines = pending.writes.map((write) => lineOf(at, `Calendar change unconfirmed · ${write.id} · Day is read-only; no retry`, refersTo(write.blockId)))
    if (pending.step !== null) lines.push(lineOf(at, `Calendar ${pending.step.direction} not applied locally · external result unconfirmed`))
    return { ...state, calendarOutbox: retireCalendarWrites(pending), log: [...state.log, ...lines] }
  }
  const calendarFailure = (error: unknown): string => oneLine(messageOf(error)).slice(0, 200) || "Calendar write failed."
  const finishCalendarStep = async (state: State): Promise<void> => {
    const pending = state.calendarOutbox.step!
    if (state.undo.position !== pending.position) throw new Error("A pending Calendar step no longer matches Day's edit history.")
    const walked = stepOf(state.undo, pending.direction)
    if (walked === NO_STEP) throw new Error("A pending Calendar step has no Day edit to finish.")
    await store.save(steppedState({ ...state, calendarOutbox: clearCalendarStep(state.calendarOutbox) }, walked, now()))
  }
  const recordCalendarFailure = async (state: State, write: CalendarWrite, error: unknown): Promise<void> => {
    const at = now()
    const reason = calendarFailure(error)
    const outbox = state.calendarOutbox
    let next: State = { ...state, calendarOutbox: failedCalendarWrite(outbox, write.id, reason, at) }
    if (outbox.step?.writeIds.includes(write.id)) {
      const walked = stepOf(state.undo, outbox.step.direction)
      if (walked !== NO_STEP) next = refusedStep(next, walked, reason, at)
    } else if (write.lastError !== reason) {
      next = { ...next, log: [...next.log, lineOf(at, `Calendar write waiting · ${write.blockId} · ${reason}`, refersTo(write.blockId))] }
    }
    await store.save(next)
  }
  /** Read-only mode retires old intents before any provider call. A separately
   * reviewed write-mode connector owns idempotent replay. */
  const drainCalendar = async (tend: Tend<DayDraw>): Promise<void> => {
    if (!calendarWritable) {
      const state = await store.load()
      const retired = retirePendingCalendar(state, now())
      if (retired !== state) await store.save(retired)
      return
    }
    if (!calendarEnabled) return
    while (true) {
      const state = await store.load()
      const outbox = state.calendarOutbox
      const write = outbox.writes[0]
      if (write === undefined) {
        if (!calendarStepReady(outbox)) return
        await finishCalendarStep(state)
        continue
      }
      try {
        const provider = calendarFor(tend)
        if (provider.apply === undefined) throw new Error("This calendar connection cannot write Day events.")
        await provider.apply(write)
      }
      catch (error) {
        await recordCalendarFailure(state, write, error)
        return
      }
      const retried = write.lastError !== undefined && !outbox.step?.writeIds.includes(write.id)
      await store.save({
        ...state,
        calendarOutbox: sentCalendarWrite(outbox, write.id),
        ...(retried ? { log: [...state.log, lineOf(now(), `Calendar synced · ${write.blockId}`, refersTo(write.blockId))] } : {}),
      })
    }
  }
  const saveWithCalendar = async (tend: Tend<DayDraw>, state: State, calls: readonly Outbound[], at: Instant): Promise<void> => {
    if (!calendarWritable) {
      await store.save(retirePendingCalendar(state, at))
      return
    }
    const hasUnsentCalendarWork = state.calendarOutbox.writes.length > 0
    const hasCalendarHistory = state.calendarOutbox.next > 1
    const next = calendarEnabled || hasUnsentCalendarWork || hasCalendarHistory ? { ...state, calendarOutbox: enqueueCalendarWrites(state.calendarOutbox, calls, at) } : state
    await store.save(next)
    await drainCalendar(tend)
  }
  /** The sessions Day's props last carried: which of its doubles, checkers and assistant stand, for a draw made outside the loop. */
  let lastSessions: StationSessions = []
  const seeSessions = (sessions: StationSessions): void => { lastSessions = sessions }
  /** Needs you as Day last drew it: what Dismiss and Snooze are checked against. */
  let lastNeeds: DrawnNeedsYou = NO_NEEDS
  const standingNeed = (id: string): DrawnNeed => {
    const need = needIn(lastNeeds, id)
    if (need === undefined) throw new Error("That is no longer in Needs you.")
    return need
  }
  const needStations = (): NeedStations => ({
    day: { id: dayId, title: "Day", icon: "sun" },
    workers: { id: workersId, title: "Workers", icon: "users" },
    prs: { id: prsId, title: "Pull Requests", icon: "git" },
    backlog: { id: backlogId, title: "Backlog", icon: "list" },
  })
  const reportShelf = async (): Promise<ReportShelf> => {
    if (sweep === undefined) return { drafts: [], runs: [], sent: new Set() }
    const book = (await quietly(readReportBook(reportRoot))) ?? EMPTY_REPORT_BOOK
    const applies = (await quietly(readReportApplyBook(reportRoot))) ?? EMPTY_REPORT_APPLY_BOOK
    return { drafts: book.drafts, runs: book.runs, sent: new Set(applies.applies.map((apply) => `${apply.reportId}:${apply.revision}`)) }
  }
  /** The assistant while its chat puts a question to Brian. */
  const assistantAsking = (sessions: StationSessions): AssistantAsking => {
    const session = sessions.find((each) => isAssistantSession(each) && each.alive && (each.conversation?.question ?? "") !== "")
    if (session === undefined) return null
    return { sessionId: session.id, question: session.conversation!.question!, at: session.lastActiveAt === undefined ? now() : Date.parse(session.lastActiveAt) }
  }
  /** Every running station's agent-callable actions, as the loop last read them (DAY-05). */
  let listings: readonly StationActionListing[] = []
  const readListings = async (tend: Tend<DayDraw>): Promise<readonly StationActionListing[]> => {
    listings = await tend.stations.actions()
    return listings
  }
  /** The asks record as the page draws it: an unreadable one costs the rows this draw, never the page. */
  const openAsksOrNone = (): Ask[] => {
    try {
      return asksRecord().openAsks()
    } catch {
      return []
    }
  }
  /** DAY-06: Needs you groups a row under the station it is about — the four Day reads by name, the Retrospective, and any other running station by the title it lists. */
  const needStationOf = (id: string): DrawnNeedStation => {
    const known = [...Object.values(needStations()), { id: retrospectiveId, title: "Retrospective", icon: "clock" as const }].find((station) => station.id === id)
    return known ?? { id, title: listings.find((listing) => listing.station === id)?.stationTitle ?? id, icon: "shapes" }
  }
  /** Who in Day's flows staged a station change, by session: the assistant, a double, a friction run of the Retrospective's (DAY-06: any agent in a flow may propose a fix). */
  const flowAuthors = async (state: State): Promise<ReadonlyMap<string, FlowAuthor>> => {
    const standing = assistantOn ? standingAssistant(lastSessions, state.assistant, now()) : null
    const doublesNow = lastSessions.filter(isDoubleSession).map((session) => [session.id, DOUBLE_AUTHOR] as const)
    const runs = [...await friction.runSessions()].map((session) => [session, RETROSPECTIVE_AUTHOR] as const)
    return new Map([...runs, ...doublesNow, ...(standing === null ? [] : [[standing.id, ASSISTANT_AUTHOR] as const])])
  }
  /** The station changes agents in Day's flows staged, still waiting on Brian's Allow, from the asks record Workers keeps — each under the station it changes. */
  const replacementAsks = async (state: State): Promise<ReplacementAsk[]> => {
    const authors = await flowAuthors(state)
    return openAsksOrNone().flatMap((ask) => {
      if (ask.from.kind !== "session" || ask.about?.kind !== "station" || ask.kind !== "confirm") return []
      const author = authors.get(ask.from.id)
      if (author === undefined) return []
      return [{ askId: ask.id, sessionId: ask.from.id, question: ask.question, at: Date.parse(ask.askedAt), station: needStationOf(ask.about.id), ...author }]
    })
  }
  const drawn = async (tend: Tend<DayDraw>, workers?: DayWorkerFeed): Promise<void> => {
    const state = await store.load()
    const feed = workers ?? await currentWorkers()
    const record = await doubles.recordFor(tend, state, feed)
    const at = now()
    const ports = await eligibility()
    const prs = await currentPrs()
    const rail = railOf(clock, clock.dayOf(at), settings.hours)
    const standing = new Set(lastSessions.filter((session) => session.alive).map((session) => session.id))
    const catchUp = withCatchUpHops(record.catchUp, feed, standing)
    const base = dayDrawOf(state, clock, settings.hours, at, ports.items, repositories, evening, "", feed, catchUp, record.log, record.logDays, record.hasHandover, calendarMode)
    const stations = needStations()
    const prep = await refinement.drawing(state.calendar, ports.items, stations, talkToDayOf)
    const blocks = base.blocks.map(landDrawnOf(state, prs, at)).map(withTonight(state, "block", ports)).map(prep.block)
    const dayProposals = state.assistantProposals.map(drawnProposalOf(state, clock, { rail, at }, ports.items))
    const needsYou = needsYouOf({
      state, clock, now: at, stations, blocks, proposals: base.proposals, goalProposals: base.goalProposals, dayProposals, wrapUp: base.wrapUp,
      catchUp, feed, items: ports.items, prs, reports: await reportShelf(), assistant: assistantAsking(lastSessions), standing, setAside: setAsideProposalsOf(await readDoubleClaimBook(doubleRoot)),
      tonight: tonightDecisionsOf(state, ports), repositories: Object.keys(repositories.catalog), refinement: prep.rows, replacements: await replacementAsks(state),
      meetings: await meetings.rows(state.calendar, stations.day, talkToDayOf),
      friction: await friction.rows(talkToDayOf),
    })
    lastNeeds = needsYou
    await tend.draw({ ...base, blocks,
      later: base.later.map(withTonight(state, "later", ports)),
      calendarConnection: calendarEnabled ? calendarFor(tend).authorization?.label ?? null : null,
      assistant: { isWired: assistantOn, proposals: dayProposals, ...(assistantOn ? { reach: drawnReachOf(listings, reachOf(state.assistant).allowed, { dayId, workersId }) } : {}) },
      night: nightDrawnOf(state, clock, ports, workBySlotOf(feed)),
      meetings: await meetings.drawn(),
      needsYou,
      knows: knowsOf({ state, items: ports.items, prs, now: at }) })
  }
  /** A fresh Workers publication moves only stamps it explicitly accounts for. */
  const observeWorkers = (): Promise<DayWorkerFeed> => inTurn(async () => {
    const workers = await currentWorkers()
    const state = await store.load()
    const advanced = advanceWorkerStarts(state, workers, now())
    if (advanced.state !== state) await store.save(advanced.state)
    return workers
  })
  /** One change over the store in its turn, saved only when it changed the day. */
  const changing = (change: (state: State) => Promise<State> | State): Promise<void> => inTurn(async () => {
    const state = await store.load()
    const changed = await change(state)
    if (changed !== state) await store.save(changed)
  })
  const migrateGoals = (): Promise<void> => changing(async (state) => migrateLegacyGoals(state, await names.read()))
  /** Wrap up in its turn: the day after it saved, what it took out of the day told to the calendar, the evening report triggered, the day drawn again. */
  const wrappingUp = async (tend: Tend<DayDraw>, at: Instant): Promise<void> => {
    const state = await store.load()
    noPendingCalendarStep(state)
    const wrapped = wrapUp(state, clock, await names.read(), at)
    await saveWithCalendar(tend, wrapped.state, wrapped.dropped.map((block) => ({ kind: "blockDropped", block })), at)
    await quietly(report.evening(clock.dayOf(at)))
    await drawn(tend)
  }
  const wrapUpIfDue = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    const wrapped = await inTurn(async () => {
      const at = now()
      const state = await store.load()
      if (state.calendarOutbox.step !== null || !isWrapUpDue(state, clock, settings.wrapUp, at)) return false
      await wrappingUp(tend, at)
      return true
    })
    if (wrapped && sweep !== undefined) {
      startManagedReport(tend, sessions, { kind: "wrap-up" })
    }
    if (wrapped) await quietly(tidyAfterWrapUp(tend, sessions))
  }
  const withMeetingStep = (state: State, step: ReturnType<typeof stepCalendar>, at: Instant): State => {
    const calendared = { ...state, calendar: step.calendar }
    if (step.requestAfkOn === undefined) return calendared
    const title = eligibleMeetings(state.calendar.occurrences, state.calendar.selectedCalendarIds, [])
      .find((meeting) => occurrenceKeyOf(meeting) === step.requestAfkOn?.occurrence)?.title ?? state.calendar.prompt.pending?.title ?? "Meeting"
    return turnAfkOnFromMeeting(calendared, clock, at, step.requestAfkOn.occurrence, title, step.requestAfkOn.calendarStale)
  }
  const saveMeetingChange = async (state: State, step: ReturnType<typeof stepCalendar>, at: Instant): Promise<void> => {
    const next = withMeetingStep(state, step, at)
    if (JSON.stringify(next.calendar) !== JSON.stringify(state.calendar) || next.afk !== state.afk) await store.save(next)
  }
  const meetingChoice = (tend: Tend<DayDraw>, action: MeetingPromptAction): Promise<Record<string, never>> => inTurn(async () => {
    const at = now()
    const state = await store.load()
    if (action.kind === "take-over-now") noPendingCalendarStep(state)
    // An elapsed countdown during a pending undo becomes the ordinary
    // missed-countdown prompt; it must not add an AFK act ahead of the step.
    const heldExpiry = action.kind === "expire" && state.calendarOutbox.step !== null
    const step = stepCalendar(state.calendar, { now: at, afkOn: isAfkOn(state.afk), ...(heldExpiry ? {} : { action }) })
    if (action.kind === "take-over-now" && step.requestAfkOn === undefined) throw new Error("That meeting is no longer available for Take over.")
    await saveMeetingChange(state, step, at)
    await drawn(tend)
    return {}
  })
  let armedMeeting = ""
  const armMeeting = (tend: Tend<DayDraw>, prompt: MeetingPromptStep["prompt"]): void => {
    if (prompt?.mode !== "countdown") return
    const token = `${prompt.key}:${prompt.expiresAt}`
    if (armedMeeting === token) return
    armedMeeting = token
    void tend.manage(() => sleep(Math.max(0, prompt.expiresAt - now()))).then(
      () => quietly(meetingChoice(tend, { kind: "expire", key: prompt.key, expiresAt: prompt.expiresAt })),
      () => undefined,
    )
  }
  let armedMeetingStart = ""
  const advanceMeetingAtStart = async (tend: Tend<DayDraw>, key: string, start: Instant): Promise<void> => {
    const prompt = await inTurn(async () => {
      const at = now()
      const state = await store.load()
      const stillEligible = eligibleMeetings(state.calendar.occurrences, state.calendar.selectedCalendarIds, state.calendar.prompt.refused)
        .some((meeting) => occurrenceKeyOf(meeting) === key && meeting.start === start && at >= start)
      if (!stillEligible) return undefined
      const step = stepCalendar(state.calendar, { now: at, afkOn: isAfkOn(state.afk) })
      await saveMeetingChange(state, step, at)
      return step.prompt
    })
    if (prompt === undefined) return
    armMeeting(tend, prompt)
    await armNextMeetingStart(tend)
    await drawn(tend)
  }
  const armNextMeetingStart = async (tend: Tend<DayDraw>): Promise<void> => {
    const state = await store.load()
    const at = now()
    const next = eligibleMeetings(state.calendar.occurrences, state.calendar.selectedCalendarIds, state.calendar.prompt.refused)
      .filter((meeting) => meeting.start > at && !state.calendar.prompt.consumed.includes(occurrenceKeyOf(meeting)))
      .sort((left, right) => left.start - right.start)[0]
    if (next === undefined) { armedMeetingStart = ""; return }
    const key = `${occurrenceKeyOf(next)}:${next.start}`
    if (key === armedMeetingStart) return
    armedMeetingStart = key
    void tend.manage(() => sleep(next.start - at)).then(
      () => {
        if (armedMeetingStart !== key) return
        armedMeetingStart = ""
        return quietly(advanceMeetingAtStart(tend, occurrenceKeyOf(next), next.start))
      },
      () => undefined,
    )
  }
  /** A reconnect only ticks: it never manufactures a consent timer from an elapsed deadline. */
  type CalendarSnapshot = Awaited<ReturnType<NonNullable<DayCalendar["meetings"]>>>
  let calendarSelectionEpoch = 0
  const sameCalendarSelection = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length && left.every((id, index) => id === right[index])
  const calendarReadKey = (ids: readonly string[], start: Instant, end: Instant): string =>
    JSON.stringify([calendarSelectionEpoch, ids, start, end])
  let lastSavedCalendarPull: { key: string; at: Instant } | undefined
  let pendingCalendarPull: { key: string; task: Promise<CalendarSnapshot> } | undefined
  const observeMeetings = async (tend: Tend<DayDraw>, force = false): Promise<void> => {
    if (!calendarEnabled) return
    const before = await store.load()
    const { start, end } = clock.boundsOf(clock.dayOf(now()))
    const cal = calendarFor(tend)
    const calendarIds = before.calendar.selectedCalendarIds
    const key = calendarReadKey(calendarIds, start, end)
    let snapshot: CalendarSnapshot | undefined
    if (cal.meetings === undefined || calendarIds.length === 0) snapshot = undefined
    else if (!force && lastSavedCalendarPull?.key === key && now() - lastSavedCalendarPull.at < 120_000) snapshot = undefined
    else {
      const pending = pendingCalendarPull?.key === key ? pendingCalendarPull : {
        key, task: cal.meetings({ calendarIds, priorOccurrences: before.calendar.occurrences, window: { from: start, to: end } }),
      }
      pendingCalendarPull = pending
      snapshot = await quietly(pending.task)
      if (pendingCalendarPull === pending) pendingCalendarPull = undefined
    }
    const prompt = await inTurn(async () => {
      const at = now()
      const state = await store.load()
      const selected = state.calendar
      const bounds = clock.boundsOf(clock.dayOf(at))
      const stillCurrent = key === calendarReadKey(selected.selectedCalendarIds, bounds.start, bounds.end)
      const current = snapshot === undefined || !stillCurrent ? selected : receiveCalendarSnapshot(selected, snapshot.occurrences, snapshot.syncedAt, snapshot.allDay)
      const step = stepCalendar(current, { now: at, afkOn: isAfkOn(state.afk) })
      await saveMeetingChange(state, step, at)
      if (snapshot !== undefined && stillCurrent) lastSavedCalendarPull = { key, at }
      if (snapshot?.checkpoint !== undefined && stillCurrent && current !== state.calendar) await cal.acknowledge?.(snapshot.checkpoint)
      return step.prompt
    })
    armMeeting(tend, prompt)
    await armNextMeetingStart(tend)
  }
  let armedFor: Instant = 0
  /** Today's Wrap up time as an instant, waited on as managed work so the activation's end lets it go; armed once, and none once the time has passed. */
  const armWrapUp = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): void => {
    const at = now()
    const due = clock.timerAt(clock.dayOf(at), settings.wrapUp)
    if (due <= at || due === armedFor) return
    armedFor = due
    void tend.manage(() => sleep(due - at)).then(() => quietly(wrapUpIfDue(tend, sessions)), () => undefined)
  }
  /** What Day asked the publisher, as this pass's props carry it. */
  const askedOf = (pass: RequestPass): StationRequest[] => pass.ctx.asked.filter((request) => request.to === backlogId && ASKS.includes(request.kind))
  /* The old queue's carry-over: the same pass never asks again for a block the old queue already asked about. */
  const carryOld = carriedEachPass(dayId, () => legacyQueue(backlogId, legacyRequestsRoot()), ASKS)
  /** One tick's hearing: the publisher's answers make the state they made, saved, and each answered request is forgotten — but a file-ticket answer its row has not read yet, which the next press on that row reads back. Answers the requests still to open: every resolving block not asked yet. */
  const heard = (pass: RequestPass): Promise<Opening[]> => inTurn(async () => {
    const mine = askedOf(pass)
    const asked: Asked = new Map(mine.map((request) => [request.id, request.outcome]))
    const answered = mine.filter((request) => request.outcome.state !== "pending")
    const resolved = resolvedState(await store.load(), asked)
    if (answered.length === 0) return resolved.open
    await changeDoubleBook(doubleRoot, (book) => hearTicketFilings(book, asked))
    const filed = filedState(resolved.state, asked, now())
    const tickets = ticketsFiledState(filed.state, asked, now())
    const goals = hearGoalTicketAnswers(tickets, asked, now())
    await store.save(goals)
    const kept = (request: StationRequest) => request.kind === FILE_TICKET && (
      (!filed.heard.includes(request.id) && isKeptForRow(resolved.state, request.id)) ||
      goals.proposals.some((proposal) => request.id === `file-${proposal.id}` && proposal.ticket.filing === "suggested")
    )
    for (const request of answered) if (!kept(request)) await pass.tend.requests.forget({ id: request.id })
    return resolved.open
  })
  /** The apply journal owns the exact saved revision. An answer is durable in
   * Day before its daemon request is forgotten; a missing request is reopened
   * with the same id and bytes after restart. */
  const hearReportApplies = (pass: RequestPass): Promise<void> => inTurn(async () => {
    let journal = await readReportApplyBook(reportRoot)
    for (const apply of pendingReportApplies(journal)) {
      const asked = pass.ctx.asked.find((request) => request.id === apply.applyId)
      if (asked?.outcome.state === "settled") {
        const result = decodeApplyReportResult(asked.outcome.result, apply.input)
        journal = finishReportApply(journal, apply.applyId, result === null
          ? { refusal: "Backlog returned an invalid result. Check the tickets before applying another revision." }
          : { outcomes: result.outcomes })
        await saveReportApplyBook(reportRoot, journal)
        await pass.tend.requests.forget({ id: apply.applyId })
      } else if (asked?.outcome.state === "refused") {
        journal = finishReportApply(journal, apply.applyId, { refusal: asked.outcome.refusal })
        await saveReportApplyBook(reportRoot, journal)
        await pass.tend.requests.forget({ id: apply.applyId })
      } else if (asked === undefined) {
        await pass.tend.requests.open({ to: backlogId, id: apply.applyId, kind: APPLY_REPORT, input: apply.input })
      }
    }
  })
  const ask = async (pass: RequestPass, open: readonly Opening[]): Promise<void> => {
    for (const request of open) {
      try { await pass.tend.requests.open({ to: backlogId, ...request }) }
      catch (error) {
        // A source station may be installed after Day. The unresolved name
        // stays in the store and this same request is retried next tick.
        if (messageOf(error).startsWith(`No station ${backlogId} on this daemon;`)) return
        throw error
      }
    }
  }
  /** One tick's reading of Workers' answers for each block's worker: the state they made saved, each answered request forgotten, then each request Workers never got asked again — one Workers cannot take refuses its stamp. */
  const hearStarts = (pass: RequestPass) => inTurn(async () => {
    const state = await store.load()
    const items = await names.read()
    const heard = heardStarts(state, delegated.standing(pass, []), (block, start) => againDelegationOf(state.night, start.requestId, delegationOf(block, items, state.norths, repositories, state.goals, dayId)), now())
    if (heard.state !== state) await store.save(heard.state)
    for (const id of heard.answered) await delegated.forget(pass, id)
    for (const request of heard.again) {
      try {
        await delegated.open(pass, request.id, request.delegation)
      } catch (error) {
        await store.save(refusedAgain(await store.load(), request.id, messageOf(error), now()))
      }
    }
  })
  const askedOfKind = (pass: RequestPass, to: string, kind: string): StationRequest[] => pass.ctx.asked.filter((request) => request.to === to && request.kind === kind)
  /** One tick's reading of what Day asked other stations beside names and workers: Backlog's specs, PRs' lands and Workers' tidies — each answer saved in Day, then its request forgotten. */
  const hearOtherAsks = (pass: RequestPass): Promise<void> => inTurn(async () => {
    const at = now()
    const outcomes = (to: string, kind: string) => new Map(askedOfKind(pass, to, kind).map((request) => [request.id, request.outcome]))
    const asked = heardSpecs(await store.load(), outcomes(backlogId, FILE_AND_SPEC), at)
    const specs = heardWithdraws(asked.state, outcomes(backlogId, WITHDRAW_TICKET), at)
    const unblocks = heardUnblocks(specs.state, new Map([...outcomes(backlogId, UNBLOCK), ...outcomes(backlogId, REBLOCK)]), at)
    const lands = heardLands(unblocks.state, new Map([...outcomes(prsId, LAND), ...outcomes(prsId, CLEAR_LAND)]), at)
    const answered = askedOfKind(pass, workersId, TIDY).flatMap((request) => (request.outcome.state === "pending" ? [] : [{ id: request.id, input: request.input, outcome: request.outcome }]))
    const feed = answered.length === 0 ? NO_WORKERS : await currentWorkers()
    const tidied = answered.flatMap((request) => tidyHeardOf(request, feed).map((words) => lineOf(at, words)))
    const doubleWithdraws = hearTicketWithdraws(await readDoubleClaimBook(doubleRoot), outcomes(backlogId, WITHDRAW_TICKET))
    if (doubleWithdraws.heard.length > 0) await changeDoubleBook(doubleRoot, (book) => hearTicketWithdraws(book, outcomes(backlogId, WITHDRAW_TICKET)).book)
    const heard = [...asked.heard, ...specs.heard, ...unblocks.heard, ...lands.heard, ...answered.map((request) => request.id), ...doubleWithdraws.heard]
    if (heard.length === 0) return
    await store.save({ ...lands.state, log: [...lands.state.log, ...tidied, ...doubleWithdraws.lines.map((words) => lineOf(at, words))] })
    for (const id of heard) await pass.tend.requests.forget({ id })
  })
  /** Ruling 3: each land Day asked for that PRs now publishes ended is kept with its end and logged; the corner raises it. */
  const observeLands = () => changing(async (state) => endedLands(state, await currentPrs(), now()).state)
  /** Snoozes that ran out come back to Needs you, logged. */
  const logging = (words: string): Promise<void> => changing((state) => ({ ...state, log: [...state.log, lineOf(now(), words)] }))
  /* DAY-04: a meeting that ended is a suggestion; on Brian's yes, or by the per-meeting setting, Workers starts a reader Day asked for. */
  const meetings = meetingTranscripts({
    path: join(dirname(settings.statePath), "day.meetings.json"), ids: { day: dayId, backlog: backlogId, workers: workersId }, now, clock, delegated, seats: proposalSeats, log: logging,
  })
  /* DAY-06: friction the agents in Day's flows notice, and the retrospectives the assistant proposes on it — asked of the Retrospective only on Brian's Take. */
  const friction = dayFriction({
    path: join(dirname(settings.statePath), "day.friction.json"), ids: { day: dayId, retrospective: retrospectiveId }, now, newId: () => `fr-${randomUUID()}`,
    retrospects: async () => (await quietly(retrospects())) ?? NO_RETROSPECTS, stationOf: (id) => needStationOf(id), log: logging,
  })
  /** The facts Day offers as friction's evidence: its Log of the last day, and what its doubles and assistant did under their grants. */
  const frictionFacts = async (tend: Tend<DayDraw>) => {
    const state = await store.load()
    const record = await doubles.recordFor(tend, state, await currentWorkers())
    return factsOf([...state.log, ...record.log], now())
  }
  const wakeNeeds = () => changing((state) => wakeSnoozes(state, now()))
  /** One tick's closure list: the back-burner blocks past a day, saved when the list changed. */
  const listClosures = () => changing((state) => closedState(state, now()))
  /** The stamp saved first, what the press cut into the day told to the calendar, then each request opened: a request that never reaches Workers is asked again on the tick. */
  const askWorkers = async (tend: Tend<DayDraw>, ctx: ActionProps, ask: StartAsk, cut: readonly Block[] = []): Promise<Record<string, never>> => {
    if (cut.length > 0) noPendingCalendarStep(await store.load())
    await saveWithCalendar(tend, ask.state, cut.map((block) => ({ kind: "blockCut", block })), now())
    for (const request of ask.requests) await delegated.open({ tend, ctx }, request.id, request.delegation)
    await drawn(tend)
    return {}
  }
  const startWorker = (tend: Tend<DayDraw>, ctx: ActionProps, id: string): Promise<Record<string, never>> => inTurn(async () => askWorkers(tend, ctx, askStart(await store.load(), id, await names.read(), repositories, now(), dayId)))
  const endingNight = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], by: NightEnd): Promise<Record<string, never>> =>
    inTurn(async () => store.save(endNight(await store.load(), now(), by))).then(async () => {
      await doubles.handOver(tend, sessions)
      await drawn(tend)
      return {}
    })
  /** v23: Night ends itself at its hour, read again on every tick and by its timer, so a restart past the hour still ends it — at the hour, not at the restart. */
  const endNightIfDue = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    const ended = await inTurn(async () => {
      const state = await store.load()
      if (!isNightEndDue(state.night, now())) return false
      await store.save(endNight(state, now(), "the set hour"))
      return true
    })
    if (ended) await doubles.handOver(tend, sessions)
  }
  /** Q7: every item on tonight's list not yet started this night, asked of Workers in one pass — each once per night, the stamp saved before its request opens; a request that never reached Workers is asked again by hearStarts under the same id. */
  const startTonight = (pass: RequestPass & { tend: Tend<DayDraw> }): Promise<void> => inTurn(async () => {
    const state = await store.load()
    if (!isNightOn(state.night)) return
    const ports = await eligibility()
    const started = nightStartsOf(state, { ...ports, delegation: (block) => delegationOf(block, ports.items, state.norths, repositories, state.goals, dayId), newId }, now())
    if (started.state === state) return
    await saveWithCalendar(pass.tend, started.state, started.cut.map((block) => ({ kind: "blockCut", block })), now())
    for (const request of started.requests) await quietly(delegated.open(pass, request.id, request.delegation))
  })
  let armedNight: Instant = 0
  const armNight = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    const state = await store.load()
    if (!isNightOn(state.night)) return
    const until = state.night.window!.until
    if (until === armedNight) return
    armedNight = until
    void tend.manage(() => sleep(Math.max(0, until - now()))).then(() => quietly(endNightIfDue(tend, sessions).then(() => drawn(tend))), () => undefined)
  }
  /** The morning's "last night": Night's own record, the doubles' calls verified against the grant ledger for its AFK epoch, and what PRs published; none when there was no night, or when a source will not read. */
  const lastNightLines = async (tend: Tend<DayDraw>, state: State, workers: DayWorkerFeed): Promise<string[]> => {
    const window = lastNightOf(state.night, now())
    if (window === null) return []
    const read = async (): Promise<string[]> => {
      const catchUp = window.afkEpoch === "" ? EMPTY_CATCH_UP : await doubles.catchUpOfWindow(tend, workers, window.afkEpoch)
      return lastNightLinesOf(state, clock, now(), workBySlotOf(workers), await currentPrs(), nightDoublesOf(catchUp), askBySlotOf(workers))
    }
    return (await quietly(read())) ?? []
  }
  /** An act of Brian's over the store: the day after it saved, what it cut or took out of the day told to the calendar, the day drawn again. */
  const acting = (tend: Tend<DayDraw>, act: (state: State, at: Instant) => Done): Promise<Record<string, never>> => inTurn(async () => {
    const state = await store.load()
    noPendingCalendarStep(state)
    const at = now()
    const done = act(state, at)
    const calls: Outbound[] = [
      ...done.cut.map((block) => ({ kind: "blockCut" as const, block })),
      ...done.dropped.map((block) => ({ kind: "blockDropped" as const, block })),
      ...(done.moved ?? []).map((block) => ({ kind: "blockMoved" as const, block })),
    ]
    await saveWithCalendar(tend, done.state, calls, at)
    await drawn(tend)
    return {}
  })
  /** A press that asks another station: the request opened first, then the day with it asked saved and drawn again. */
  const asking = async (tend: Tend<DayDraw>, to: string, asked: { state: State; request: Opening | null }): Promise<Record<string, never>> => {
    if (asked.request !== null) await tend.requests.open({ to, ...asked.request })
    await store.save(asked.state)
    await drawn(tend)
    return {}
  }
  /** Brian's Take: the requests it asks of Backlog opened first — a spec (ruling 11) — then the day after it saved, what it cut told to the calendar, the day drawn again. */
  const taking = (tend: Tend<DayDraw>, take: (state: State, at: Instant) => { state: State; cut: Block[]; asks: Opening[] }): Promise<Record<string, never>> => inTurn(async () => {
    const state = await store.load()
    noPendingCalendarStep(state)
    const at = now()
    const taken = take(state, at)
    for (const request of taken.asks) await tend.requests.open({ to: backlogId, ...request })
    await saveWithCalendar(tend, taken.state, taken.cut.map((block) => ({ kind: "blockCut" as const, block })), at)
    await drawn(tend)
    return {}
  })
  /** Needs-you rulings: a step over a Take outside the blocks may not land — a spec is not filed again by redo, nor a blocker removed again; a thing on tonight's list whose worker started stays. */
  const outsideRefusalOf = (state: State, walked: Step): string => {
    const { specs, tonight } = walked.entry
    if (walked.direction === "redo" && specs !== undefined && specs.after.length > 0) return "A spec is not filed again by redo: take it again from Needs you."
    if (walked.direction === "redo" && (walked.entry.unblocks?.after.length ?? 0) > 0) return "A blocker is not removed again by redo: ask again from its row."
    if (isRetrospectRedone(walked)) return "A retrospective is not asked again by redo: the assistant may propose it again."
    if (walked.direction === "undo" && tonight !== undefined && tonight.after.some((item) => isStartedTonight(state.night, keyOf(item.ref)))) return STARTED_TONIGHT
    return ""
  }
  /** What Day asks Backlog to withdraw, each once: the specs a step took back that name a ticket and are not asked yet. */
  const openWithdraws = async (tend: Tend<DayDraw>, asked: readonly StationRequest[]): Promise<void> => {
    const openings = withdrawOpeningsOf(await store.load()).filter((opening) => !asked.some((request) => request.id === opening.id))
    for (const opening of openings) await quietly(tend.requests.open({ to: backlogId, ...opening }))
  }
  /** What Day asks Backlog of the blockers it holds, each once: an unblock not answered yet, a reblock a step asked (unblock.ts). */
  const openUnblocks = async (tend: Tend<DayDraw>, asked: readonly StationRequest[]): Promise<void> => {
    const openings = unblockOpeningsOf(await store.load()).filter((opening) => !asked.some((request) => request.id === opening.id))
    for (const opening of openings) await quietly(tend.requests.open({ to: backlogId, ...opening }))
  }
  /** A step walked, and — Brian, 2026-10-01 — each retrospective whose Take it took back asked to stop once the step landed, outside the store's turn since that ask logs. */
  const step = async (tend: Tend<DayDraw>, direction: Direction, isConfirmed: boolean): Promise<Record<string, never>> => {
    const undone = await walkStep(tend, direction, isConfirmed)
    for (const take of undone) await friction.stop(tend.requests, take.id)
    if (undone.length > 0) await drawn(tend)
    return {}
  }
  const walkStep = (tend: Tend<DayDraw>, direction: Direction, isConfirmed: boolean): Promise<RetrospectTake[]> => inTurn(async () => {
    await drainCalendar(tend)
    const state = await store.load()
    const walked = stepOf(state.undo, direction)
    if (walked === NO_STEP) return []
    if (retrospectsUndoneBy(walked).length > 0 && !isConfirmed) throw new Error("Undoing this Take stops the Retrospective's run: confirm it.")
    const at = now()
    const outside = outsideRefusalOf(state, walked)
    if (outside !== "") {
      await store.save(refusedStep(state, walked, outside, at))
    } else if (state.calendarOutbox.writes.length > 0 || state.calendarOutbox.step !== null) {
      await store.save(refusedStep(state, walked, "Calendar changes are waiting to sync.", at))
    } else {
      const calls = outboundOf(state.blocks, walked)
      if (!calendarWritable || !calendarEnabled || calls.length === 0) await store.save(steppedState(state, walked, at))
      else {
        await store.save({ ...state, calendarOutbox: beginCalendarStep(state.calendarOutbox, calls, direction, state.undo.position, at) })
        await drainCalendar(tend)
      }
    }
    if (walked.entry.specs !== undefined) await openWithdraws(tend, [])
    if (walked.entry.unblocks !== undefined) await openUnblocks(tend, [])
    await drawn(tend)
    return (await store.load()).undo.position === walked.position ? retrospectsUndoneBy(walked) : []
  })
  let openingReport = true
  const scheduledReports = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    if (sweep === undefined) return
    await recoverReportLogs()
    const claimed = (await readReportBook(reportRoot)).runs.filter((run) => run.status === "claimed")
    for (const run of claimed) startManagedReport(tend, sessions, { kind: "resume", key: run.key })
    startMorning(tend, sessions, openingReport)
    openingReport = false
    const state = await store.load()
    const meetings = eligibleMeetings(state.calendar.occurrences, state.calendar.selectedCalendarIds, [])
    for (const meeting of meetings.filter((entry) => isStandupTitle(entry.title))) {
      startManagedReport(tend, sessions, { kind: "standup", occurrence: { id: occurrenceKeyOf(meeting), title: meeting.title, start: meeting.start } })
    }
  }
  const startManagedReport = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], signal: ReportRequest): void => {
    void tend.manage(() => ({ result: runReport(tend, sessions, signal), teardown: () => {} })).catch(() => {})
  }
  const assistantOn = seams.assistant === true
  const assistantProgram: AgentProgram = { ...withSkill(profile.execution.wrapProgram(pi()), "day-assistant.md", assistantSkillOf(dayId, workersId, backlogId)), id: ASSISTANT_PROGRAM, label: "Day assistant" }
  const assistantMemory = assistantMemoryAt(reportRoot)
  const inAssistantTurn = inSeries()
  /** The one assistant, found by its ref or spawned with its brief; a spawn is one at a time, so two presses never make two. */
  const ensureAssistant = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<string> =>
    inAssistantTurn(() => standingOrSpawned(tend, sessions))
  const standingOrSpawned = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<string> => {
    if (!assistantOn) throw new Error("This Day has no assistant configured.")
    const standing = standingAssistant(sessions, (await store.load()).assistant, now())
    if (standing !== null) {
      if (!standing.alive) await tend.sessions.revive(standing.id)
      return standing.id
    }
    /* Brian, 2026-10-01: the assistant works in the main checkout, a Day setting. */
    const checkout = settings.assistantCheckout.trim()
    const spawned = await tend.sessions.spawn({ displayName: ASSISTANT_NAME, refs: [{ kind: ASSISTANT_REF_KIND, id: dayId }], conversation: { program: ASSISTANT_PROGRAM, ...(checkout === "" ? {} : { cwd: checkout }) } })
    await inTurn(async () => {
      const state = await store.load()
      const at = now()
      await store.save({ ...state, assistant: { ...state.assistant, sessionId: spawned.id, spawnedAt: at }, log: [...state.log, lineOf(at, "Day's assistant started")] })
    })
    return spawned.id
  }
  /** Ruling 15: the assistant reads every worker in the feed across as many grants as that takes, each chunk's grant following its set — a fresh epoch minted, the old one revoked — the plan saved before anything is minted, so a retry after a crash mints the same ones. */
  const observeAssistant = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], workers: DayWorkerFeed): Promise<void> => {
    if (!assistantOn) return
    const plan = await inTurn(async () => {
      const state = await store.load()
      const standing = standingAssistant(sessions, state.assistant, now())
      const next = grantPlanOf(state.assistant, standing === null ? null : standing.id, grantedChunksOf(workers))
      if (next.record !== state.assistant) await store.save({ ...state, assistant: next.record })
      return next
    })
    for (const revoked of plan.revokes) await quietly(tend.grants.revoke({ sessionId: revoked.sessionId, epoch: revoked.epoch }))
    for (const grant of plan.mints) {
      await tend.grants.mint({ sessionId: grant.sessionId, for: "user", resources: [...grant.resources], operations: assistantOperationsOf(workersId), epoch: grant.epoch, review: "issuer" })
      await inTurn(async () => {
        const state = await store.load()
        if (!state.assistant.grants.some((each) => each.epoch === grant.epoch)) return
        await store.save({ ...state, assistant: { ...state.assistant, grants: state.assistant.grants.map((each) => (each.epoch === grant.epoch ? { ...each, isMinted: true } : each)) } })
      })
    }
  }
  /** DAY-05: what Brian ticked for the assistant, with Workers' replacement verbs, rides one reviewed grant that follows the ticks — the next epoch saved before it is minted, the one it replaces revoked. */
  const observeReach = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    const plan = await inTurn(async () => {
      const state = await store.load()
      const standing = standingAssistant(sessions, state.assistant, now())
      const reach = reachOf(state.assistant)
      const next = reachPlanOf(reach, standing === null ? null : standing.id, reachOperationsOf(reach.allowed, workersId))
      if (next.reach !== reach) await store.save({ ...state, assistant: { ...state.assistant, reach: next.reach } })
      return next
    })
    if (plan.revoke !== null) await quietly(tend.grants.revoke({ sessionId: plan.revoke.sessionId, epoch: plan.revoke.epoch }))
    if (plan.mint === null) return
    const minting = plan.mint
    await tend.grants.mint({ sessionId: minting.sessionId, for: "user", resources: ["@action"], operations: [...minting.operations], epoch: minting.epoch, review: "issuer" })
    await inTurn(async () => {
      const state = await store.load()
      const reach = reachOf(state.assistant)
      if (reach.grant?.epoch !== minting.epoch) return
      await store.save({ ...state, assistant: { ...state.assistant, reach: { ...reach, grant: { ...reach.grant, isMinted: true } } } })
    })
  }
  /** Q4, plan B8: once the 08:00 report stands, the assistant is asked — once per planning day, the mark and the send's request id both keyed by it — to plan today and file a cut. */
  const planTheMorning = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], draft: ReportDraft | null): Promise<void> => {
    if (draft === null) return
    await askAssistantOnce(tend, sessions, { rule: MORNING_PLAN_RULE, requestId: "day-assistant-plan", said: "Day's assistant asked to plan today" },
      async (day) => {
        const state = await store.load()
        const workers = await currentWorkers()
        return morningPlanOf(day, draft.id, await lastNightLines(tend, state, workers), heldNightItemsOf(state, now(), workBySlotOf(workers), askBySlotOf(workers)))
      })
  }
  /** Slice 6: once Wrap up ran, the assistant is asked — once per planning day — to go through what the day leaves open and propose closing it. */
  const tidyAfterWrapUp = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> =>
    askAssistantOnce(tend, sessions, { rule: WRAP_UP_TIDY_RULE, requestId: "day-assistant-tidy", said: "Day's assistant asked to close the day" }, async (day) => wrapUpTidyOf(day))
  /** A prompt the assistant gets once per planning day: the mark and the send's request id both keyed by the day, the mark saved and logged once it is sent. */
  const askAssistantOnce = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], ask: { rule: string; requestId: string; said: string }, bodyOf: (day: PlanningDay) => Promise<string>): Promise<void> => {
    if (!assistantOn) return
    const day = clock.dayOf(now())
    if (hasRunOn(await store.load(), ask.rule, day)) return
    const id = await ensureAssistant(tend, sessions)
    await tend.sessions.send({ id, body: await bodyOf(day), requestId: `${ask.requestId}-${day}`, delivery: "queue" })
    await inTurn(async () => {
      const state = await store.load()
      await store.save({ ...ranOn(state, ask.rule, day), log: [...state.log, lineOf(now(), ask.said)] })
    })
  }
  const startMorning = (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], opening: boolean): void => {
    void tend.manage(() => ({ result: runReport(tend, sessions, { kind: "morning", opening }).then((draft) => planTheMorning(tend, sessions, draft)), teardown: () => {} })).catch(() => {})
  }
  const onlyTheAssistant = (ctx: ActionProps): void => {
    if (!isAssistantCaller(ctx.caller, ctx.sessions)) throw new Error(ONLY_THE_ASSISTANT)
  }
  /** DAY-04: a meeting's reader Day asked Workers for reads the day and proposes as the assistant does; Brian takes each. */
  const isAssistantSide = async (ctx: ActionProps): Promise<boolean> =>
    isAssistantCaller(ctx.caller, ctx.sessions) || (ctx.caller.kind === "agent" && await meetings.isReader(ctx.caller.sessionId))
  const onlyTheAssistantSide = async (ctx: ActionProps): Promise<void> => {
    if (!(await isAssistantSide(ctx))) throw new Error(ONLY_THE_ASSISTANT)
  }
  /** DAY-06: a double notes friction and reads Day's facts as a session; its fixes ride a grant of their own. */
  const flowScopesOf = (session: { refs?: readonly { kind: string }[] }): { resources: string[]; operations: string[] }[] =>
    isDoubleSession(session) ? [{ operations: [`actions.${dayId}.noteFriction`, `actions.${dayId}.frictionFacts`], resources: ["@action"] }] : []
  /** DAY-06 (Brian: any agent in a flow may propose a fix): each double holds Workers' replacement verbs under an unreviewed grant of its own — a change it stages lands only on Brian's Allow, so no checker stands between. An exact mint again is the same grant. */
  const grantedFixes = new Set<string>()
  const grantDoublesTheirFixes = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    const fresh = sessions.filter((session) => session.alive && isDoubleSession(session) && !grantedFixes.has(session.id))
    for (const double of fresh) {
      await tend.grants.mint({ sessionId: double.id, for: "user", resources: ["@action"], operations: replacementOperationsOf(workersId), epoch: `day-fixes-${double.id}` })
      grantedFixes.add(double.id)
    }
  }
  /** DAY-06: who may note friction here — Brian, and any agent in Day's flows: the assistant, a meeting's reader, a double, a Worker Day started for a block or a night. A checker's note comes through its reviewer, Day's own code. */
  const isDouble = (ctx: ActionProps, sessionId: string): boolean => ctx.sessions.some((session) => session.id === sessionId && isDoubleSession(session))
  const isDayStartedWorker = async (sessionId: string): Promise<boolean> => {
    const seat = (await seats()).find((entry) => entry.sessionId === sessionId)
    if (seat === undefined) return false
    return (await store.load()).starts.some((start) => (start.state === "accepted" || start.state === "started") && (start.requestId === seat.requestId || start.slot === seat.slot))
  }
  const frictionAuthorOf = async (ctx: ActionProps): Promise<string> => {
    if (ctx.caller.kind === "user") return "person"
    if (await isAssistantSide(ctx) || isDouble(ctx, ctx.caller.sessionId) || await isDayStartedWorker(ctx.caller.sessionId)) return ctx.caller.sessionId
    throw new Error("Only an agent in one of Day's flows notes friction here: Day's assistant, a meeting's reader, a double, or a Worker Day started for a block or a night.")
  }
  const filingPorts = async (): Promise<FilingPorts> => ({ clock, now: now(), items: await names.read(), newId: () => `dp-${randomUUID()}`, repositories })
  const takingPorts = (items: Items, at: Instant): TakingPorts => ({ clock, items, newId, newGoalId, at, repositories, rail: railOf(clock, clock.dayOf(at), settings.hours) })
  /** An assistant's proposal filed in its turn and drawn: what it proposed, and what it answers the assistant. */
  const proposing = async <T>(tend: Tend<DayDraw>, ctx: ActionProps, file: (state: State, ports: FilingPorts) => { state: State } & T): Promise<T & { proposed: string }> => {
    await onlyTheAssistantSide(ctx)
    return inTurn(async () => {
      const filed = file(await store.load(), await filingPorts())
      await store.save(filed.state)
      await drawn(tend)
      const { state: _state, ...answer } = filed
      return { ...(answer as T), proposed: ASSISTANT_PROPOSED }
    })
  }
  return defineStation<DayDraw>({
    id: dayId,
    title: "Day",
    icon: "sun",
    settings: seams.settingsSchema ?? DAY_CORE_SETTINGS,
    machine: assistantOn ? withAssistantProgram(profile.execution.machine(true), assistantProgram) : profile.execution.machine(sweep !== undefined),
    /* The gate (Brian, 2026-09-30): every grant Day mints a double carries review "issuer", so each call it makes under one is judged here before it runs. */
    grantReview: {
      review: async (tend, request, ctx) => {
        const state = await store.load()
        const isReach = isWithinReach(reachOf(state.assistant), workersId, { epoch: request.grant.epoch, operation: request.call.operation })
        if (!isReach) return doubles.review(tend, request, ctx.sessions)
        /* DAY-05 answer 3: an act that reaches outside Tend or deletes still passes the assistant's standing checker; checkers are only for the doubles and the assistant. */
        const known = (await quietly(readListings(tend))) ?? listings
        return isJudgedAct(known, request.call.operation) ? doubles.reviewAct(tend, request, ctx.sessions) : { allow: true }
      },
    },
    /* The assistant reaches Day's own verbs and, by mail, exactly the workers in the feed; every other session Day owns — doubles, sweeps, checkers — declares nothing here and holds only what Day mints it. */
    sessionCapabilities: {
      forSession: (session) => (assistantOn && isAssistantSession(session) ? assistantScopesOf(dayId, backlogId) : flowScopesOf(session)),
    },
    loop: {
      every: "30s",
      run: async (tend, ctx) => {
        seeSessions(ctx.sessions)
        await migrateGoals()
        await inTurn(() => drainCalendar(tend))
        /* What Day asked on the old on-disk queue is re-opened through the
           verb, answered ones included (SDK-08 carry-over); the rest of the
           pass reads it among what Day asked. */
        const pass: RequestPass = { tend, ctx: await carryOld(tend, ctx) }
        const open = await heard(pass)
        await quietly(hearReportApplies(pass))
        await quietly(hearStarts(pass))
        await quietly(hearOtherAsks(pass))
        await quietly(refinement.hear(pass))
        await quietly(refinement.settleActionPoints(pass))
        await quietly(openWithdraws(tend, pass.ctx.asked))
        await quietly(doubles.reopenTicketWithdraws(tend, pass.ctx.asked))
        await quietly(openUnblocks(tend, pass.ctx.asked))
        await quietly(wakeNeeds())
        await quietly(observeLands())
        const workers = await observeWorkers()
        await quietly(endNightIfDue(tend, ctx.sessions))
        await quietly(startTonight({ tend, ctx: pass.ctx }))
        await quietly(armNight(tend, ctx.sessions))
        await observeMeetings(tend)
        await quietly(meetings.tick(pass, (await store.load()).calendar))
        await doubles.observe(tend, ctx.sessions, workers)
        await quietly(readListings(tend))
        await quietly(observeAssistant(tend, ctx.sessions, workers))
        await quietly(observeReach(tend, ctx.sessions))
        await quietly(grantDoublesTheirFixes(tend, ctx.sessions))
        await quietly(friction.tick(pass))
        await doubles.scheduleEscalations(tend)
        await listClosures()
        await scheduledReports(tend, ctx.sessions)
        await wrapUpIfDue(tend, ctx.sessions)
        armWrapUp(tend, ctx.sessions)
        await drawn(tend, workers)
        /* Day reads only Backlog's action points: any other request addressed to it is refused, saying so. */
        await quietly(refuseUnread(pass, refinement.reads, "Day"))
        await ask(pass, open)
      },
    },
    actions: {
      doubleBrief: {
        description: "Read what the work in one session serves: its block, the ticket and its spec as Backlog publishes them, the Goal, and the standing decisions that apply.",
        input: doubleBriefInput, title: "Read a Worker's Day brief", access: "user", delegable: true, grantResource: "workerId",
        run: async (_tend, input: InferActionInput<typeof doubleBriefInput>) => {
          const brief = doubleBriefOf(await store.load(), await currentWorkers(), input.workerId, await names.read(), await readSpecs(specsPath(process.env, backlogId)))
          if (brief === null) throw new Error(`Worker ${input.workerId} is not in Day's current projection.`)
          return brief
        },
      },
      recordDoubleDecision: {
        description: "Record one decision for a claim: a question held, a choice taken provisionally, or a suggested ticket folded or not needed — what, why, and how to revisit it.",
        input: doubleDecisionInput, title: "Record a double's decision", access: "user", delegable: true, grantResource: "workerId",
        run: async (tend, input: InferActionInput<typeof doubleDecisionInput>, ctx) => {
          if (ctx.caller.kind !== "agent") throw new Error("A double may record decisions only for its own Worker.")
          const doubleId = ctx.caller.sessionId
          if (!isDoubleOf(ctx.sessions, doubleId, input.workerId)) throw new Error("A double may record decisions only for its own Worker.")
          await recordDoubleDecision(doubleRoot, input, doubleId, new Date(now()).toISOString())
          await doubles.scheduleEscalations(tend)
          await drawn(tend)
          return { claimId: input.claimId }
        },
      },
      standDoubleAnswer: {
        description: "Mark one or all daemon-observed double answers reviewed. The answer is not sent again.",
        input: standDoubleInput, title: "Stand double answers", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof standDoubleInput>) => {
          if (input.claimId !== undefined && (await readDoubleClaimBook(doubleRoot)).reviewed.includes(input.claimId)) return { reviewed: 0 }
          const state = await store.load()
          const visible = (await doubles.recordFor(tend, state, await currentWorkers())).catchUp
          const ids = input.claimId === undefined ? visible.answered.map((row) => row.id) : [input.claimId]
          if (ids.some((id) => !visible.answered.some((row) => row.id === id))) throw new Error("That answer is not verified in Catch up.")
          if (ids.length > 0) await standDoubleAnswers(doubleRoot, ids, new Set(visible.answered.map((row) => row.id)))
          await drawn(tend)
          return { reviewed: ids.length }
        },
      },
      refresh: {
        description: calendarWritable ? "Sync connected calendars and queued Day events, refresh Workers, and draw Day now." : "Read connected calendars, refresh Workers, and draw Day now. Day calendar changes remain local.",
        input: {}, title: "Sync Day now", access: "user", delegable: true,
        run: async (tend) => {
          await migrateGoals()
          await inTurn(() => drainCalendar(tend))
          await observeMeetings(tend, true)
          await drawn(tend, await observeWorkers())
          return {}
        },
      },
      runReport: {
        description: "Run a fresh Worker sweep on Brian's press; the stable id keeps a retried press on the same report.",
        input: reportRunInput, title: "Run a report", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof reportRunInput>, ctx) => {
          if (sweep === undefined) throw new Error("Day has no report sweep configured.")
          const draft = await runReport(tend, ctx.sessions, { kind: "on-demand", requestId: input.id })
          if (draft === null) throw new Error("The report did not produce a draft.")
          await drawn(tend)
          return { id: draft.id }
        },
      },
      showReport: {
        description: "Open one saved report draft and its proposed Backlog changes.",
        input: reportDraftInput, title: "Show a report", access: "user", delegable: true,
        run: async (_tend, input: InferActionInput<typeof reportDraftInput>) => {
          const draft = (await readReportBook(reportRoot)).drafts.find((entry) => entry.id === input.id)
          if (draft === undefined) throw new Error(`No report draft ${input.id}.`)
          const apply = (await readReportApplyBook(reportRoot)).applies.find((entry) => entry.reportId === draft.id && entry.revision === draft.revision)
          return { draft, ...(apply === undefined ? {} : { apply }) }
        },
      },
      editReportDraft: {
        description: "Edit the saved recap and proposed changes; nothing is sent to Backlog.",
        input: reportEditInput, title: "Edit a report", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof reportEditInput>) => inTurn(async () => {
          const book = await readReportBook(reportRoot)
          const applies = await readReportApplyBook(reportRoot)
          if (applies.applies.some((entry) => entry.reportId === input.id && entry.revision === input.expectedRevision && entry.state === "pending")) throw new Error("Backlog is applying this report revision. Wait for its result before editing.")
          const inputs = reportInputsOf(await currentWorkers(), await names.read())
          const edited = editedReportDraft(book, input.id, input.expectedRevision, now(), { recap: input.recap, changes: proposedChangesOf(input.changes), inputs })
          await saveReportBook(reportRoot, edited)
          await drawn(tend)
          return { draft: edited.drafts.find((draft) => draft.id === input.id)! }
        }),
      },
      applyReport: {
        description: "Apply the saved report revision to Backlog once, with each outcome retained on Day.",
        input: reportApplyInput, title: "Apply report", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof reportApplyInput>) => inTurn(async () => {
          const draft = (await readReportBook(reportRoot)).drafts.find((entry) => entry.id === input.id)
          if (draft === undefined) throw new Error(`No report draft ${input.id}.`)
          if (draft.revision !== input.expectedRevision) throw new Error("This report changed since you opened it. Reload the latest saved report before applying.")
          if (draft.changes.length === 0) throw new Error("This report has no proposed ticket changes to apply.")
          const journal = await readReportApplyBook(reportRoot)
          const queued = queueReportApply(journal, draft)
          if (queued.book !== journal) await saveReportApplyBook(reportRoot, queued.book)
          if (queued.apply.state === "pending") {
            try { await tend.requests.open({ to: backlogId, id: queued.apply.applyId, kind: APPLY_REPORT, input: queued.apply.input }) }
            catch { /* The saved request is retried by Day's next tick with this same id. */ }
          }
          return { apply: queued.apply }
        }),
      },
      read: {
        description: "Read the current instant and, for a Worker Day started, only that Worker's attached Goal and block. Day's assistant reads the whole day as prose: Goals, blocks, meetings, Later, Backlog's items and its own waiting proposals. An outside agent gets the instant alone.",
        input: {}, title: "Read Day", access: "all",
        run: async (tend, _input, ctx) => {
          const at = now()
          const caller = callerOf(ctx.caller)
          if (caller.kind === "user") return { now: at }
          const state = await store.load()
          if (await isAssistantSide(ctx)) {
            const ports = await eligibility()
            const workers = await currentWorkers()
            const night = { tonight: tonightLinesOf(state, clock, ports, workBySlotOf(workers)), lastNight: await lastNightLines(tend, state, workers) }
            return { now: at, day: dayProseOf(state, clock, at, ports.items, state.assistantProposals.map((proposal) => proposalLineOf(proposal, clock)), await currentPrs(), night, Object.keys(repositories.catalog)) }
          }
          const seat = (await seats()).find((entry) => entry.sessionId === caller.sessionId)
          const start = seat === undefined ? undefined : state.starts.filter((entry) => (entry.state === "accepted" || entry.state === "started") && (entry.requestId === seat.requestId || entry.slot === seat.slot)).at(-1)
          const block = start === undefined ? undefined : state.blocks.find((entry) => entry.id === start.block)
          if (start === undefined || block === undefined) return { now: at }
          const goal = goalOf(state.goals, start.goalId ?? block.goalId ?? "")
          return {
            now: at,
            goal: goal === null ? null : { id: goal.id, line: goal.line, revision: goal.revision, agreedAt: goal.agreedAt },
            mine: { block: { id: block.id, title: titleOf(block.name), from: block.start, to: block.end } },
          }
        },
      },
      createGoal: {
        description: "Create an independent named Goal. Several Goals may share a repository; none is attached to a block without a separate press.",
        input: createGoalInput, title: "Create a Goal", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof createGoalInput>) => inTurn(async () => {
          const at = now()
          const state = await store.load()
          const id = newGoalId()
          const repository = input.repository === undefined ? undefined : managedRepositoryOf(input.repository, "Goal repository", catalog)
          const goals = createGoalRecord(state.goals, { id, line: input.line, ...(repository === undefined ? {} : { repository }), at })
          await store.save({ ...state, goals, log: [...state.log, lineOf(at, `Goal agreed · ${input.line}`, refersToGoal(id))] })
          await drawn(tend)
          return { id, revision: 1 }
        }),
      },
      reviseGoal: {
        description: "Revise one Goal by id, keeping its own history; the Day undo stack does not rewrite Goal history.",
        input: reviseGoalInput, title: "Revise a Goal", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof reviseGoalInput>) => inTurn(async () => {
          const state = await store.load()
          const goals = reviseGoalRecord(state.goals, input.id, input.line, now())
          const before = goalOf(state.goals, input.id)!
          const after = goalOf(goals, input.id)!
          if (before.revision === after.revision) return { revision: before.revision }
          await store.save({ ...state, goals, log: [...state.log, lineOf(after.agreedAt, `Goal revised · ${after.line}`, refersToGoal(input.id))] })
          await drawn(tend)
          return { revision: after.revision }
        }),
      },
      attachGoal: {
        description: "Attach one Goal to a Day block by id, or remove its attachment; this Day edit is undoable.",
        input: attachGoalInput, title: "Attach a Goal", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof attachGoalInput>) => acting(tend, (state, at) => withinDay(attachedGoalState(state, input.id, input.goalId || null, at))),
      },
      selectCalendars: {
        description: "Choose which calendars Day watches for meeting starts; an empty list turns meeting prompts off.",
        input: selectCalendarsInput, title: "Choose Day calendars", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof selectCalendarsInput>) => {
          await inTurn(async () => {
            const state = await store.load()
            const selected = selectCalendars(state.calendar, input.calendarIds)
            await store.save({ ...state, calendar: selected })
            if (!sameCalendarSelection(selected.selectedCalendarIds, state.calendar.selectedCalendarIds)) calendarSelectionEpoch += 1
          })
          await observeMeetings(tend, true)
          await drawn(tend)
          return {}
        },
      },
      listCalendars: {
        description: "List calendars available from Day's configured calendar connection.",
        input: listCalendarsInput, title: "List Day calendars", access: "user", delegable: true,
        run: async (tend) => {
          if (!calendarEnabled) throw new Error("No calendar is connected yet: enter your Google Calendar account in Day's settings and save.")
          const provider = calendarFor(tend)
          if (provider.listCalendars === undefined) throw new Error("This calendar connection cannot list calendars.")
          const calendars = await provider.listCalendars()
          return { calendars }
        },
      },
      beginCalendarAuthorization: {
        description: "Begin this authored calendar connection on Day's machine and return its transient browser URL.",
        input: {}, title: "Connect Google Calendar", access: "user",
        run: async (tend) => {
          const authorization = calendarFor(tend).authorization
          if (authorization === undefined) throw new Error("This calendar connection cannot authorize from Day.")
          return authorization.begin()
        },
      },
      completeCalendarAuthorization: {
        description: "Complete calendar consent on Day's machine using the pasted browser redirect; never save it in Day.",
        input: completeCalendarAuthorizationInput, title: "Finish Google Calendar connection", access: "user",
        run: async (tend, input: InferActionInput<typeof completeCalendarAuthorizationInput>) => {
          const authorization = calendarFor(tend).authorization
          if (authorization === undefined) throw new Error("This calendar connection cannot authorize from Day.")
          return authorization.complete(input.redirect)
        },
      },
      skipMeeting: {
        description: "Skip one upcoming meeting's AFK prompt.",
        input: skipMeetingInput, title: "Skip meeting AFK", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof skipMeetingInput>) => meetingChoice(tend, { kind: "skip", key: input.key }),
      },
      takeOverMeeting: {
        description: "Start AFK for the meeting currently asking, until Back.",
        input: takeOverMeetingInput, title: "Take over meeting", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof takeOverMeetingInput>) => meetingChoice(tend, { kind: "take-over-now", ...(input.key === undefined ? {} : { key: input.key }) }),
      },
      notNowMeeting: {
        description: "Decline this meeting's AFK prompt without turning AFK on.",
        input: {}, title: "Not now", access: "user", delegable: true,
        run: (tend) => meetingChoice(tend, { kind: "not-now" }),
      },
      proposeGoal: {
        description: "Suggest a new Goal, an existing Goal revision or attachment, and optionally a ticket. Day stamps the authenticated Worker and its source block; only Brian can approve. Day's assistant proposes a new Goal line or a revised one, with its reason, and no ticket.",
        input: assistantGoalInput, title: "Suggest a Goal", access: "all",
        run: (tend, input: InferActionInput<typeof assistantGoalInput>, ctx) => isAssistantCaller(ctx.caller, ctx.sessions) ? proposing(tend, ctx, (state, ports) => {
          if (input.ticket !== undefined) throw new Error("Day's assistant proposes Goals without tickets; propose the ticket as a Later row.")
          return proposeGoalLine(state, { line: input.line ?? "", ...(input.kind === "existing" && input.goalId !== undefined ? { goalId: input.goalId } : {}), ...(input.repository === undefined ? {} : { repository: input.repository }), reason: input.reason ?? "" }, ports)
        }) : inTurn(async () => {
          const caller = callerOf(ctx.caller)
          if (caller.kind === "user") throw new Error("Create or revise your Goal directly; suggestions come from Workers.")
          const state = await store.load()
          const at = now()
          const id = `gp-${randomUUID()}`
          const intent = input.kind === "new"
            ? { kind: "new" as const, line: input.line ?? "", ...(input.repository === undefined ? {} : { repository: input.repository }) }
            : { kind: "existing" as const, goalId: input.goalId ?? "", ...(input.line === undefined ? {} : { line: input.line }) }
          const proposed = proposeGoalRecord(state, caller.sessionId, await proposalSeats(), { id, intent, ...(input.ticket === undefined ? {} : { ticket: input.ticket }) }, at)
          await store.save({ ...proposed, log: [...proposed.log, lineOf(at, `Goal suggested · ${input.line ?? input.goalId ?? ""}`)] })
          await drawn(tend)
          return { id, proposed: GOAL_PROPOSED }
        }),
      },
      approveGoalProposal: {
        description: "Review a Worker's Goal suggestion: explicitly choose a new or existing Goal and whether its source block attaches. A suggested ticket remains separate.",
        input: approveGoalInput, title: "Approve Goal suggestion", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof approveGoalInput>) => inTurn(async () => {
          const state = await store.load()
          const at = now()
          const decision = goalApproval(input, state)
          if (decision.attachToBlock) noPendingCalendarStep(state)
          const approved = approveGoalProposal(state, input.id, decision, at)
          const goal = goalOf(approved.goals, decision.target.id)
          await store.save({ ...approved, log: [...approved.log, lineOf(at, `Goal suggestion approved · ${goal?.line ?? input.id}`)] })
          await drawn(tend)
          return { goalId: goal?.id ?? "", revision: goal?.revision ?? 0 }
        }),
      },
      dismissGoalProposal: {
        description: "Dismiss a pending Goal suggestion or an approved ticket suggestion; a filing in progress must finish first.",
        input: proposalInput, title: "Dismiss Goal suggestion", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof proposalInput>) => inTurn(async () => {
          const at = now()
          const dismissed = dismissGoalProposal(await store.load(), input.id)
          await store.save({ ...dismissed, log: [...dismissed.log, lineOf(at, `Goal suggestion dismissed · ${input.id}`)] })
          await drawn(tend)
          return {}
        }),
      },
      fileGoalTicket: {
        description: "Ask Backlog to create the ticket an approved Goal suggestion carries. A refusal stays visible for retry. A Worker's double, granted this one suggestion, may file it before the Goal is decided; the Goal suggestion stays a suggestion.",
        input: proposalInput, title: "Create suggested ticket", effect: "outside", access: "user", delegable: true, grantResource: "id",
        run: (tend, input: InferActionInput<typeof proposalInput>, ctx) => inTurn(async () => {
          const state = await store.load()
          const asked = ctx.caller.kind === "user" ? askGoalTicket(state, input.id) : askSuggestedGoalTicket(state, input.id)
          await doubles.fileForDouble(ctx, "goal", input.id, asked.request.id)
          await tend.requests.open({ to: backlogId, id: asked.request.id, kind: FILE_TICKET, input: { title: asked.request.title } })
          await store.save({ ...asked.state, log: [...asked.state.log, lineOf(now(), `filing as a ticket · ${asked.request.title}`)] })
          await drawn(tend)
          return {}
        }),
      },
      agreeNorth: {
        description: "Agree a scope's north: its one line, a new revision when it changed.",
        input: agreeNorthInput, title: "Agree the north", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof agreeNorthInput>, ctx) => inTurn(async () => {
          const at = now()
          const state = await store.load()
          const agreed = agreeNorth(state.norths, { scope: input.scope, line: input.line, steer: input.steer ?? [], approver: callerOf(ctx.caller), at })
          if (agreed.approval === null) return {}
          await store.save({
            ...state,
            norths: agreed.norths,
            approvals: [...state.approvals, agreed.approval],
            log: [...state.log, lineOf(at, `north agreed · ${input.scope.name} · ${input.line}`, refersToNorth(input.scope))],
          })
          await drawn(tend)
          return { revision: agreed.approval.revision }
        }),
      },
      proposeNorth: {
        description: "Propose the north for your block's scope: one line saying what the work is for, and the ticket you suggest creating for it. Brian agrees it, edits it or dismisses it; the north is his to write.",
        input: proposeNorthInput, title: "Propose a north", access: "all",
        run: (tend, input: InferActionInput<typeof proposeNorthInput>, ctx) => inTurn(async () => {
          const state = await store.load()
          await store.save(proposedState(state, callerOf(ctx.caller), input, await seats(), await names.read(), now()))
          await drawn(tend)
          return { proposed: PROPOSED }
        }),
      },
      agreeProposal: {
        description: "Agree a north a worker proposed — its line, or Brian's edit of it — as the scope's next revision, keeping who proposed it.",
        input: agreeProposalInput, title: "Agree the proposed north", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof agreeProposalInput>) => inTurn(async () => {
          const state = await store.load()
          const agreed = agreedProposalState(state, input.id, input.line ?? "", now())
          await store.save(agreed)
          await drawn(tend)
          return agreed.approvals.length === state.approvals.length ? {} : { revision: agreed.approvals.at(-1)!.revision }
        }),
      },
      dismissProposal: {
        description: "Dismiss a north a worker proposed; the scope's north stands as it was.",
        input: proposalInput, title: "Dismiss the proposed north", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof proposalInput>) => acting(tend, (state, at) => withinDay(dismissedState(state, input.id, at))),
      },
      fileProposalTicket: {
        description: "File the ticket a proposal suggests: a request to the station that publishes Day's items, which files it with its own source. A Worker's double, granted this one proposal, may file it.",
        input: proposalInput, title: "File the suggested ticket", effect: "outside", access: "user", delegable: true, grantResource: "id",
        run: (tend, input: InferActionInput<typeof proposalInput>, ctx) => inTurn(async () => {
          const asked = ticketAskedState(await store.load(), input.id, now())
          await doubles.fileForDouble(ctx, "north", input.id, asked.request.id)
          return asking(tend, backlogId, asked)
        }),
      },
      withdrawFiledTicket: {
        description: "Take back a ticket a Worker's double filed: Backlog is asked to withdraw it by its key. Change in Catch up does this; a double re-granted for that claim may, to undo its own filing.",
        input: proposalInput, title: "Withdraw the filed ticket", effect: "deletes", access: "user", delegable: true, grantResource: "id",
        run: async (tend, input: InferActionInput<typeof proposalInput>, ctx) => {
          const caller = ctx.caller
          const book = await readDoubleClaimBook(doubleRoot)
          const claim = caller.kind === "user"
            ? book.claims.find((entry) => entry.ticket?.proposalId === input.id && (ticketFilingOf(book, entry.id)?.key ?? "") !== "")
            : undoTicketClaimOf(book, caller.sessionId, input.id, now())
          if (claim === undefined) throw new Error("No ticket a double filed for that proposal can be taken back here.")
          await doubles.withdrawing(tend, claim.id)
          await drawn(tend)
          return { withdrawing: "Asked Backlog to withdraw it; Day's Log says when it has." }
        },
      },
      cut: {
        description: "Cut a block in Brian's lane where he dropped it, named by an item he picked from what was published, or by his own words as a line of text.",
        input: cutInput, title: "Cut a block", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof cutInput>) => inTurn(async () => {
          const words = readName(input.name)
          const items = await names.read()
          if (input.purpose === "afk" && input.item !== undefined) throw new Error("A planned AFK event is named by your own words.")
          const name = input.purpose === "afk" ? { kind: "text" as const, line: words, isResolving: false } : input.item === undefined ? textNameOf(words, items.items) : pickedName(items, input.item)
          const state = await store.load()
          noPendingCalendarStep(state)
          const block: Block = { id: newId(), name, start: input.start, end: input.end, reason: "", repository: "", ...(input.purpose === undefined ? {} : { purpose: input.purpose }) }
          const at = now()
          await saveWithCalendar(tend, cutBlock(state, block, clock, at), [{ kind: "blockCut", block }], at)
          await drawn(tend)
          return { id: block.id }
        }),
      },
      arrange: {
        description: "Move a block Brian carried, or one of its edges, to its two new instants.",
        input: arrangeInput, title: "Move a block", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof arrangeInput>) => inTurn(async () => {
          const at = now()
          const state = await store.load()
          const rail = shownRailOf(clock, settings.hours, at, railSpansOf(state, clock, at))
          noPendingCalendarStep(state)
          const arranged = arrangeBlock(state, input.id, { start: input.start, end: input.end }, rail, clock, at)
          if (arranged.moved.length === 0) {
            await drainCalendar(tend)
            return {}
          }
          await saveWithCalendar(tend, arranged.state, arranged.moved.map((block) => ({ kind: "blockMoved", block })), at)
          await drawn(tend)
          return {}
        }),
      },
      later: {
        description: "Move a block out of today into Later: on the radar, not today.",
        input: rowInput, title: "Move a block to Later", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => outOfTheDay(toLater(state, input.id, at))),
      },
      park: {
        description: "Set aside the block in progress into Later, stamped with the time; on a row already in Later, stamp it parked now.",
        input: rowInput, title: "Park", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, onEither(input.id, (state, at) => parkBlock(state, input.id, clock, at), (state, at) => parkRow(state, input.id, at))),
      },
      plan: {
        description: "Plan a row of Later into today: a block with an end at the first empty time from now.",
        input: rowInput, title: "Plan into today", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => intoTheDay(planRow(state, input.id, railOf(clock, clock.dayOf(at), settings.hours), clock, at))),
      },
      drop: {
        description: "Drop a block from the day, or a row from Later.",
        input: rowInput, title: "Drop", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, onEither(input.id, (state, at) => dropBlock(state, input.id, at), (state, at) => dropRow(state, input.id, at))),
      },
      specWithBacklog: {
        description: "Spec an idea in Later with Backlog: a request that files it as a ticket and opens a spec conversation with Brian about it; Day opens that conversation beside the page once Backlog answers.",
        input: rowInput, title: "Spec with Backlog", effect: "outside", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => inTurn(async () => asking(tend, backlogId, askRowSpec(await store.load(), input.id, now()))),
      },
      land: {
        description: "Land a Land block's pull request — or the stack from it when it is a stack's root — on Brian's press: a request to PRs, which lands it in order or refuses saying why.",
        input: rowInput, title: "Land", effect: "outside", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => inTurn(async () => {
          const state = await store.load()
          const refusal = landRefusalOf(state.night, ctx.caller.kind)
          if (refusal !== "") throw new Error(refusal)
          return asking(tend, prsId, askLand(state, input.id, await currentPrs(), now()))
        }),
      },
      clearLand: {
        description: "Clear a Land block's ended land — Landed, Held or Cancelled — on Brian's press: a request to PRs, which clears it and its merged pull requests from its page; Day then forgets the land. One PRs lists no more is forgotten at once.",
        input: rowInput, title: "Clear", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => inTurn(async () => asking(tend, prsId, askClearLand(await store.load(), input.id, await currentPrs(), now()))),
      },
      file: {
        description: "File an idea in Later as a ticket: a request to the station that publishes Day's items, which files it with its own source.",
        input: rowInput, title: "File as a ticket", effect: "outside", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => inTurn(async () => asking(tend, backlogId, fileRow(await store.load(), input.id, now()))),
      },
      attach: {
        description: "Attach or change the repository of a block, or of a row of Later, from the ones Workers manages, so its next worker — tonight's included — starts there; opens nothing.",
        input: attachInput, title: "Attach a repository", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof attachInput>) => acting(tend, (state, at) => withinDay(attachRepository(state, input.id, input.repository, catalog, at))),
      },
      start: {
        description: "Ask Workers for a worker on a block: a durable delegate request whose goal is the block's brief. The block reads Starting… until Workers answers with the slot the worker stands in.",
        input: rowInput, title: "Start a worker", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => startWorker(tend, ctx, input.id),
      },
      delegate: {
        description: "Hand a block to a worker: the same ask as Start, from the block's ⋯.",
        input: rowInput, title: "Delegate to a worker", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => startWorker(tend, ctx, input.id),
      },
      planWithWorker: {
        description: "Plan a row of Later into today, as Plan does, and ask Workers for its worker in the same press; refused before anything is planned when the row places no worker.",
        input: rowInput, title: "Plan with a worker", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>, ctx) => inTurn(async () => {
          const at = now()
          const planned = planRow(await store.load(), input.id, railOf(clock, clock.dayOf(at), settings.hours), clock, at)
          return askWorkers(tend, ctx, askStart(planned.state, input.id, await names.read(), repositories, at, dayId), planned.cut)
        }),
      },
      backBurner: {
        description: "Set a block whose worker runs beside the plan: it leaves today's focus, keeps its worker, and stands at the foot of the workers' lane wearing back-burner.",
        input: rowInput, title: "Back-burner", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => withinDay(backBurner(state, input.id, at))),
      },
      bringBack: {
        description: "Bring a back-burner block into today's first free time if its old time passed; otherwise restore its planned span.",
        input: rowInput, title: "Bring back", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof rowInput>) => acting(tend, (state, at) => {
          const before = state.blocks.find((block) => block.id === input.id)
          const next = bringBack(state, input.id, clock, railOf(clock, clock.dayOf(at), settings.hours), at)
          const after = next.blocks.find((block) => block.id === input.id)
          return { state: next, cut: [], dropped: [], moved: before !== undefined && after !== undefined && (before.start !== after.start || before.end !== after.end) ? [after] : [] }
        }),
      },
      wrapUp: {
        description: "Wrap up the day: what is left over — not done, not running — moves to Later, what finished is filed to the log, the evening report is triggered. Once per planning day.",
        input: {}, title: "Wrap up", access: "user", delegable: true,
        run: async (tend, _input, ctx) => {
          await inTurn(() => wrappingUp(tend, now()))
          if (sweep !== undefined) {
            await quietly(runReport(tend, ctx.sessions, { kind: "wrap-up" }))
            await drawn(tend)
          }
          await quietly(tidyAfterWrapUp(tend, ctx.sessions))
          return {}
        },
      },
      skipTonight: {
        description: "Skip tonight's Wrap up run; the press still wraps up.",
        input: {}, title: "Skip tonight", access: "user", delegable: true,
        run: (tend) => acting(tend, (state, at) => withinDay(skipTonight(state, clock, at))),
      },
      afk: {
        description: "Flip the AFK rail on: a window opens from now, optionally named, and the log says AFK on. Only Back ends it. A fresh Worker rest may then be claimed for its double; the Worker receives no presence information.",
        input: afkInput, title: "AFK on", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof afkInput>) => acting(tend, (state, at) => {
          const planned = input.id === undefined ? undefined : state.blocks.find((block) => block.id === input.id && block.purpose === "afk")
          return withinDay(turnAfkOn(state, clock, at, input.name ?? (planned === undefined ? "" : titleOf(planned.name)), input.id))
        }),
      },
      back: {
        description: "Back: the one way AFK turns off — the open window ends now and the log says back. While Night is on, Back ends Night too.",
        input: {}, title: "Back", access: "user", delegable: true,
        run: async (tend, _input, ctx) => {
          const result = await acting(tend, (state, at) => withinDay(isNightOn(state.night) ? endNight(state, at, "Back") : back(state, at)))
          await doubles.handOver(tend, ctx.sessions)
          await drawn(tend)
          return result
        },
      },
      tonight: {
        description: "Put a block or a Later row on tonight's list: only what is on it runs at Night. Brian's press stands for its spec and brief: a line of text goes on, its words the brief. Refused, saying why, when it may never run tonight: an AFK break, a Land block, done, Backlog still filing or speccing it, or its worker already running. One Backlog publishes blocked, or with no repository, goes on and waits on Brian's decision in Needs you, Day's assistant a hop away. While Night is on it starts at once when nothing holds it back.",
        input: tonightInput, title: "Tonight", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof tonightInput>, ctx) => {
          const ports = await eligibility()
          await inTurn(async () => {
            const state = await store.load()
            await store.save(addTonight(state, pressedRefOf(state, input.id), "", ports, now()))
          })
          await startTonight({ tend, ctx })
          await drawn(tend)
          return {}
        },
      },
      tonightAnyway: {
        description: "Run tonight anyway: Brian's word over what Backlog says holds a thing on tonight's list back, recorded on it and in the Log. A missing repository is not set aside. While Night is on it starts at once.",
        input: tonightInput, title: "Run tonight anyway", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof tonightInput>, ctx) => {
          const ports = await eligibility()
          await inTurn(async () => store.save(runTonightAnyway(await store.load(), input.id, ports, now())))
          await startTonight({ tend, ctx })
          await drawn(tend)
          return {}
        },
      },
      untonight: {
        description: "Take something off tonight's list; one whose worker already started tonight keeps running and stays.",
        input: tonightInput, title: "Remove from Tonight", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof tonightInput>) => inTurn(async () => {
          const state = await store.load()
          await store.save(removeTonight(state, input.id, await names.read(), now()))
          await drawn(tend)
          return {}
        }),
      },
      night: {
        description: "Good night: Night on until the set hour. AFK turns on so doubles answer, and every item on tonight's list starts at once through Workers, each told to leave its pull request open. Night never merges. It ends itself at the set hour, or on Day or Back.",
        input: {}, title: "Good night", access: "user", delegable: true,
        run: async (tend, _input, ctx) => {
          await inTurn(async () => store.save(turnNightOn(await store.load(), clock, now(), settings.nightEnds, () => `n-${randomUUID()}`)))
          await startTonight({ tend, ctx })
          await armNight(tend, ctx.sessions)
          await drawn(tend)
          return {}
        },
      },
      day: {
        description: "Day: Night over now. AFK closes as Back closes it, nothing new starts, and workers already running keep running.",
        input: {}, title: "Day", access: "user", delegable: true,
        run: (tend, _input, ctx) => endingNight(tend, ctx.sessions, "Day"),
      },
      proposeTonight: {
        description: "Day's assistant only: propose something for tonight's list — a block, a Later row or a Backlog item by its kind and id — with a one-line reason, and a brief when its name is only a line of text. Day files it only when it passes Night's check — a Backlog ticket published specced and unblocked — and says why when it does not. With anyway, your one-line why, it runs over what Backlog says holds it back, listed already or not — never over a gate or a missing repository. Brian takes it or drops it; only what he takes runs.",
        input: proposeTonightInput, title: "Propose for tonight", access: "all",
        run: (tend, input: InferActionInput<typeof proposeTonightInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeTonight(state, input, ports)),
      },
      proposeRepository: {
        description: "Day's assistant only: propose the repository a block or a Later row starts its worker in — one Workers manages — with a one-line reason. Brian takes it (the same act as his Attach, undoable) or drops it.",
        input: proposeRepositoryInput, title: "Propose a repository", access: "all",
        run: (tend, input: InferActionInput<typeof proposeRepositoryInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeRepository(state, input, ports)),
      },
      proposeUnblock: {
        description: "Day's assistant only: propose that Backlog take away what makes one ticket block another — a ticket Backlog publishes blocked, both by their keys — with a one-line reason. Brian takes it (the same act as his Remove the blocker, undoable: undo asks Backlog to put the blocker back) or drops it.",
        input: proposeUnblockInput, title: "Propose removing a blocker", access: "all",
        run: (tend, input: InferActionInput<typeof proposeUnblockInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeUnblock(state, input, ports)),
      },
      removeBlocker: {
        description: "Ask Backlog to take away what makes one ticket block another, both by their keys. An act: Undo asks Backlog to put it back.",
        input: removeBlockerInput, title: "Remove the blocker", effect: "outside", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof removeBlockerInput>) => taking(tend, (state, at) => unblockTaken(state, { key: input.id, blockedBy: input.blockedBy }, at)),
      },
      undo: {
        description: `${calendarWritable ? "Walk the edit history back one act: every block it touched as it stood before, told to the calendar first and landing here only once the calendar has it." : "Walk the local Day edit history back one act; calendars are read-only."} Taking back a retrospective's Take stops the Retrospective's run, so it needs confirmed: true, once Brian said yes.`,
        input: undoStepInput, title: "Undo", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof undoStepInput>) => step(tend, "undo", input.confirmed === true),
      },
      showLogDay: {
        description: "Return one planning day of the log to this viewer without moving another viewer's page or changing the shared Day draw.",
        input: logDayInput, title: "Show a day of the log", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof logDayInput>) => {
          if (!isPlanningDay(input.day)) throw new Error(`A day of the log is a planning day, YYYY-MM-DD — got ${JSON.stringify(input.day)}.`)
          const state = await store.load()
          const record = await doubles.recordFor(tend, state, await currentWorkers(), input.day)
          return { log: dayLogOf(state, clock, now(), input.day, record.log, record.logDays) }
        },
      },
      openAssistant: {
        description: "Open Day's assistant: the one standing conversation Day owns, started with its brief if there is none or the last one is gone. Answers its session id and the words its composer opens holding — the first time each day, a suggestion to re-cut the rest of today; nothing is sent.",
        input: {}, title: "Talk to Day", access: "user", delegable: true,
        run: async (tend, _input, ctx) => {
          const id = await ensureAssistant(tend, ctx.sessions)
          const day = clock.dayOf(now())
          const isFirstToday = await inTurn(async () => {
            const state = await store.load()
            if (hasRunOn(state, PLAN_SUGGESTION_RULE, day)) return false
            await store.save(ranOn(state, PLAN_SUGGESTION_RULE, day))
            return true
          })
          return { id, compose: isFirstToday ? PLAN_SUGGESTION : "" }
        },
      },
      recall: {
        description: "Day's assistant only: read your memory, the markdown you last wrote with remember; empty the first time.",
        input: {}, title: "Recall", access: "all",
        run: async (_tend, _input, ctx) => {
          onlyTheAssistant(ctx)
          return { memory: await assistantMemory.recall() }
        },
      },
      remember: {
        description: "Day's assistant only: replace your whole memory with this markdown, at most 64 KiB.",
        input: rememberInput, title: "Remember", access: "all",
        run: async (_tend, input: InferActionInput<typeof rememberInput>, ctx) => {
          onlyTheAssistant(ctx)
          await assistantMemory.remember(input.text)
          return { remembered: "Saved. It replaced what you remembered before." }
        },
      },
      workers: {
        description: "Day's assistant and a meeting's reader only: every worker in Workers' feed, one a line — session id · title · state · Day block · needs you.",
        input: {}, title: "Read the workers", access: "all",
        run: async (_tend, _input, ctx) => {
          await onlyTheAssistantSide(ctx)
          const feed = await currentWorkers()
          return { workers: workersProseOf(feed, await store.load()) }
        },
      },
      readReport: {
        description: "Day's assistant only: read the latest report's recap, or with fresh run a new sweep of every worker first. The sweep is its own job; its words come back here.",
        input: readReportInput, title: "Read the report", access: "all",
        run: async (tend, input: InferActionInput<typeof readReportInput>, ctx) => {
          onlyTheAssistant(ctx)
          if (input.fresh === true) {
            if (sweep === undefined) throw new Error("Day has no report sweep configured.")
            await runReport(tend, ctx.sessions, { kind: "on-demand", requestId: `assistant-${randomUUID()}` })
          }
          const latest = [...(await readReportBook(reportRoot)).drafts].sort((left, right) => right.updatedAt - left.updatedAt)[0]
          if (latest === undefined) return { report: "No report yet today." }
          return { report: [`Report ${latest.id}, revision ${latest.revision}.`, latest.recap, `${countWord(latest.changes.length, "proposed ticket change")}.`].join("\n\n") }
        },
      },
      proposeBlock: {
        description: "Day's assistant only: propose one block for today — title, start and end inside today, optionally the Later row it plans, the Backlog item it is named by, the Goal it serves — with a one-line reason. Brian takes it or drops it.",
        input: proposedBlockFields, title: "Propose a block", access: "all",
        run: (tend, input: InferActionInput<typeof proposedBlockFields>, ctx) => proposing(tend, ctx, (state, ports) => proposeBlock(state, input, ports)),
      },
      proposeLater: {
        description: "Day's assistant only: propose a row for Later — on Brian's radar, not today — with a one-line reason.",
        input: proposeLaterInput, title: "Propose for Later", access: "all",
        run: (tend, input: InferActionInput<typeof proposeLaterInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeLater(state, input, ports)),
      },
      proposeCut: {
        description: "Day's assistant only: propose a whole plan for today (the morning cut), 1 to 24 blocks each with its reason. It replaces your earlier cut Brian has not taken; he takes blocks one by one or all at once.",
        input: proposeCutInput, title: "Propose a cut", access: "all",
        run: (tend, input: InferActionInput<typeof proposeCutInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeCut(state, input.blocks, ports)),
      },
      proposeLand: {
        description: "Day's assistant only: propose a Land block for today — one of PRs' pull requests by its number, a span inside today and a one-line reason. Brian takes it, then presses Land on it; you never ask for a land.",
        input: proposeLandInput, title: "Propose a Land block", access: "all",
        run: async (tend, input: InferActionInput<typeof proposeLandInput>, ctx) => {
          const prs = await currentPrs()
          return proposing(tend, ctx, (state, ports) => proposeLand(state, input, ports, prs))
        },
      },
      proposeTidy: {
        description: "Day's assistant only: tidy the workers, each proposal with a one-line reason — file a worker in a folder, make a folder or rename one, which Workers does at once; start a worker fresh, archive it or delete its clone, which Brian confirms or dismisses on Workers' page. Day asks Workers once and logs what became of each. A proposal made again is the same one.",
        input: proposeTidyInput, title: "Propose a tidy", access: "all",
        run: async (tend, input: InferActionInput<typeof proposeTidyInput>, ctx) => {
          onlyTheAssistant(ctx)
          const ask = tidyAskOf(await currentWorkers(), input.proposals)
          await tend.requests.open({ to: workersId, id: ask.requestId, kind: TIDY, input: ask.input })
          await logging(ask.words)
          await drawn(tend)
          return { asked: ask.input.proposals.length, proposed: "Asked Workers. It files and shapes folders at once and shows the rest to Brian to confirm; Day's Log says what became of each." }
        },
      },
      fileAndSpec: {
        description: "Day's assistant only: propose a ticket for Backlog to file and open a spec conversation with Brian about, seeded with your notes, with a one-line reason. Once Brian takes it Day asks Backlog, keeps the ticket's key and opens the conversation from its Log.",
        input: fileAndSpecInput, title: "Propose a spec with Backlog", access: "all",
        run: (tend, input: InferActionInput<typeof fileAndSpecInput>, ctx) => proposing(tend, ctx, (state, ports) => proposeSpec(state, input, ports)),
      },
      takeDayProposal: {
        description: "Take one of the assistant's proposals: the same act as Brian's own cut, plan, Later, Goal, Tonight, Run tonight anyway, Attach or spec press, undoable like it; undo puts the proposal back.",
        input: proposalInput, title: "Take", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof proposalInput>) => {
          const items = await names.read()
          return taking(tend, (state, at) => takeProposal(state, input.id, takingPorts(items, at)))
        },
      },
      takeAllDayProposals: {
        description: "Take every waiting proposal of the assistant in one press: all land or none, and one Undo takes them back.",
        input: {}, title: "Take all", access: "user", delegable: true,
        run: async (tend) => {
          const items = await names.read()
          return taking(tend, (state, at) => takeAllProposals(state, takingPorts(items, at)))
        },
      },
      proposeAction: {
        description: "Day's assistant only: propose one of a station's own actions that Brian has not let you call yourself — the station and action as actions lists them, its exact input as one JSON object (no confirmation field) and a one-line reason. Brian's Take presses it as his own, asking its confirmation first; Drop lets it go.",
        input: proposeActionInput, title: "Propose an action", access: "all",
        run: async (tend, input: InferActionInput<typeof proposeActionInput>, ctx) => {
          const acted = parsedActionInput(input.input)
          const listed = await readListings(tend)
          return proposing(tend, ctx, (state, ports) => proposeAction(state, { station: input.station, action: input.action, input: acted, reason: input.reason }, ports, listed))
        },
      },
      actions: {
        description: "Day's assistant only: every station action you may call directly, and every one you may only propose with proposeAction, one line each.",
        input: {}, title: "Read what the assistant may do", access: "all",
        run: async (tend, _input, ctx) => {
          onlyTheAssistant(ctx)
          return { actions: reachProseOf(await readListings(tend), reachOf((await store.load()).assistant).allowed, workersId) }
        },
      },
      tookAction: {
        description: "After Brian's Take of an action proposal ran that station's own action on the page: take the proposal off the list and log it.",
        input: proposalInput, title: "Took the proposed action", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof proposalInput>) => inTurn(async () => {
          await store.save(actionTaken(await store.load(), input.id, now()))
          await drawn(tend)
          return {}
        }),
      },
      allowAssistant: {
        description: "What the assistant may do (Day's settings): let it call station actions directly — one, or a whole group's —, under Day's reviewed grant, or leave them proposals Brian takes. It decides what an agent holds, so it stays the person's: grant authority is never delegated.",
        input: allowAssistantInput, title: "Let the assistant call an action", access: "user",
        run: async (tend, input: InferActionInput<typeof allowAssistantInput>, ctx) => {
          const listed = await readListings(tend)
          const refusal = input.operations.map((operation) => allowRefusalOf(listed, operation)).find((each) => each !== "") ?? ""
          if (refusal !== "" && input.isAllowed) throw new Error(refusal)
          await inTurn(async () => {
            const state = await store.load()
            const reach = reachOf(state.assistant)
            const words = `${input.isAllowed ? "The assistant may call" : "The assistant proposes"} · ${input.operations.join(", ")}`
            await store.save({ ...state, assistant: { ...state.assistant, reach: { ...reach, allowed: allowedAfterAll(reach.allowed, input.operations, input.isAllowed) } }, log: [...state.log, lineOf(now(), words)] })
          })
          await quietly(observeReach(tend, ctx.sessions))
          await drawn(tend)
          return { allowed: reachOf((await store.load()).assistant).allowed }
        },
      },
      dropDayProposal: {
        description: "Drop one of the assistant's proposals; the day stands as it was.",
        input: proposalInput, title: "Drop the proposal", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof proposalInput>) => inTurn(async () => {
          const state = await store.load()
          await store.save(dropProposal(state, input.id, now()))
          await drawn(tend)
          return {}
        }),
      },
      seeNeeds: {
        description: "Mark Needs you rows seen: Brian pressed or opened them. Seen is not acted — a seen row stays until its own act.",
        input: seeNeedsInput, title: "Seen", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof seeNeedsInput>) => inTurn(async () => {
          const state = await store.load()
          const seen = seeNeeds(state, input.ids, now())
          if (seen === state) return {}
          await store.save(seen)
          await drawn(tend)
          return {}
        }),
      },
      dismissNeed: {
        description: "Dismiss a Needs you row nobody is blocked on; it leaves the list, logged. A row someone waits on stays until answered.",
        input: needInput, title: "Dismiss", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof needInput>) => inTurn(async () => {
          const need = standingNeed(input.id)
          if (!need.canDismiss) throw new Error(need.isBlocked ? "Someone waits on it: it stays until answered." : "It leaves by its own act, in its ⋯.")
          await store.save(dismissNeed(await store.load(), need, now()))
          await drawn(tend)
          return {}
        }),
      },
      snoozeNeed: {
        description: "Snooze a Needs you row nobody is blocked on for an hour or until tomorrow 08:00: it leaves the list and the count, and comes back by itself, logged both ways.",
        input: snoozeInput, title: "Snooze", access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof snoozeInput>) => inTurn(async () => {
          const need = standingNeed(input.id)
          if (!need.canSnooze) throw new Error("Someone waits on it: it is not snoozed.")
          if (!isSnoozeFor(input.until)) throw new Error("Snooze for an hour or until tomorrow 08:00.")
          const at = now()
          await store.save(snoozeNeed(await store.load(), need, snoozedUntil(clock, at, input.until), clock, at))
          await drawn(tend)
          return {}
        }),
      },
      [PREPARE_PRESS]: {
        description: "Start the backlog refinement prep for the coming meeting with the projects picked: Backlog is asked to set it up — an agent per project, and the presenting agent — and Day reminds no more once it has.",
        input: prepareRefinementInput, title: "Start prep", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof prepareRefinementInput>) => {
          const asked = await refinement.prepare(tend, (await store.load()).calendar, input)
          await drawn(tend)
          return asked
        },
      },
      checkTranscript: {
        description: "Check the transcript of a meeting that ended (DAY-04): Workers starts a reader for it — it finds the Fireflies transcript, waits for it with a monitor, and proposes what to do with each action point, each a proposal Brian takes. A recurring meeting then asks whether to do this for all of them.",
        input: meetingInput, title: "Check transcript", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof meetingInput>, ctx) => {
          const asked = await meetings.check({ tend, ctx }, (await store.load()).calendar, input.id)
          await drawn(tend)
          return asked
        },
      },
      automateMeeting: {
        description: "Read every occurrence of this recurring meeting's transcript by itself, from now on, instead of suggesting it — a per-meeting Day setting that Ask first takes back.",
        input: meetingInput, title: "Always check this meeting's transcript", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof meetingInput>) => {
          const automated = await meetings.always(input.id)
          await drawn(tend)
          return automated
        },
      },
      askFirstMeeting: {
        description: "Stop reading a recurring meeting's transcript by itself: Day suggests it again when it ends.",
        input: askFirstMeetingInput, title: "Ask before checking this meeting's transcript", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof askFirstMeetingInput>) => {
          const asked = await meetings.ask(input.id)
          await drawn(tend)
          return asked
        },
      },
      noteFriction: {
        description: "Record friction you noticed in one of Day's flows (DAY-06): a step that took several tries, a confusing tool result, a flow that did not fit what was wanted, a workaround you had to invent — your judgment, not a rule. Name the flow, the step, what felt wrong and why, and attach the facts frictionFacts lists that you judge relevant. Day keeps it; its assistant may propose a retrospective on it.",
        input: noteFrictionInput, title: "Note friction", access: "all",
        run: async (tend, input: InferActionInput<typeof noteFrictionInput>, ctx) => {
          const by = await frictionAuthorOf(ctx)
          const record = await friction.note(input, by, await frictionFacts(tend))
          return { noted: record.id }
        },
      },
      frictionFacts: {
        description: "Read the facts Day holds of the last day that may bear on friction — refusals, undone Takes and Changes, dropped proposals, failed starts, held Night items, nudges, errors — each with the ref noteFriction takes as evidence, and the friction already noted.",
        input: {}, title: "Read friction facts", access: "all",
        run: async (tend, _input, ctx) => {
          await frictionAuthorOf(ctx)
          return { facts: factsProseOf(await frictionFacts(tend)), noted: await friction.prose() }
        },
      },
      proposeRetrospective: {
        description: "Day's assistant only: propose a retrospective on one station's friction when you judge it warrants one — a notable failure, or a day with friction at Wrap up. Name the station, the records (each about that station) and why. It waits in Needs you under that station's group; Brian's Take asks the Retrospective to run on those records, Drop takes it away. Never automatic.",
        input: proposeRetrospectiveInput, title: "Propose a retrospective", access: "all",
        run: async (tend, input: InferActionInput<typeof proposeRetrospectiveInput>, ctx) => {
          onlyTheAssistant(ctx)
          const id = await friction.propose(input, await frictionAuthorOf(ctx))
          await drawn(tend)
          return { proposed: id, words: ASSISTANT_PROPOSED }
        },
      },
      takeRetrospective: {
        description: "Take a proposed retrospective: Day asks the Retrospective to run on that station's friction records; its findings and the improvements it stages come back under the station's group in Needs you, each improvement landing only on your Allow. An act: Undo, confirmed first, asks the Retrospective to stop the run and archive it.",
        input: retrospectiveInput, title: "Take a retrospective", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof retrospectiveInput>) => {
          const { asked, title } = await friction.take(tend.requests, input.id)
          await changing((state) => acted(state, state, { what: `Take · retrospective on ${title}`, before: [], after: [], retrospects: { before: [], after: [{ id: asked, title }] } }, now()))
          await drawn(tend)
          return { asked }
        },
      },
      dropRetrospective: {
        description: "Drop a proposed retrospective: the proposal leaves Needs you; the friction records stay.",
        input: retrospectiveInput, title: "Drop a retrospective", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof retrospectiveInput>) => {
          const dropped = await friction.drop(input.id)
          await drawn(tend)
          return dropped
        },
      },
      talkToDayAbout: {
        description: "Open Day's assistant about something on the page: the one standing conversation, started if there is none, answered with its session id and the words its composer opens holding. Nothing is sent.",
        input: talkInput, title: "Ask Day about this", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof talkInput>, ctx) => ({ id: await ensureAssistant(tend, ctx.sessions), text: input.text }),
      },
      changeDoubleAnswer: {
        description: "Change one answer in Catch up: it is reviewed like Stands, and the page opens its worker with the question and the answer quoted for Brian to write what he wants instead. Nothing is sent. On a ticket a double filed, Change asks Backlog to withdraw it.",
        input: changeInput, title: "Change", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof changeInput>) => {
          const visible = (await doubles.recordFor(tend, await store.load(), await currentWorkers())).catchUp
          const row = visible.answered.find((each) => each.id === input.claimId)
          if (row === undefined) throw new Error("That answer is not in Catch up.")
          if (row.ticket !== undefined) await doubles.withdrawing(tend, row.id)
          await changeDoubleBook(doubleRoot, (book) => markDoubleChanged(book, row.id))
          if (!(await readDoubleClaimBook(doubleRoot)).reviewed.includes(row.id)) await standDoubleAnswers(doubleRoot, [row.id], new Set([row.id]))
          await logging(`Change · ${row.workerTitle} · ${row.question}`)
          await drawn(tend)
          return { workerId: row.workerId }
        },
      },
      talkToDouble: {
        description: "Open a double about one claim it decided. While its window's grant stands it opens as it is; after Back Day re-grants it for that one claim alone — its Worker and the proposal involved, the doors it used, a fresh epoch — until it records its undo or 30 minutes pass, and briefs it to undo or correct its own decision only. Answers its session id; nothing of Brian's is sent.",
        input: talkToDoubleInput, title: "Talk to the double", access: "user", delegable: true,
        run: async (tend, input: InferActionInput<typeof talkToDoubleInput>, ctx) => {
          const plan = undoPlanOf(await readDoubleClaimBook(doubleRoot), input.claimId, now(), { dayId, workersId })
          const double = ctx.sessions.find((session) => session.id === plan.doubleId)
          if (double === undefined) throw new Error("That double is archived.")
          if (!double.alive) await tend.sessions.revive(double.id)
          if (plan.kind === "open") return { id: plan.doubleId }
          await changeDoubleBook(doubleRoot, (book) => openUndoGrant(book, plan.grant))
          await tend.grants.mint({ sessionId: plan.doubleId, for: "user", resources: [...plan.grant.resources], operations: [...plan.grant.operations], epoch: plan.grant.epoch, review: "issuer" })
          await tend.sessions.send({ id: plan.doubleId, body: plan.brief, requestId: `double-undo-brief-${plan.grant.epoch}`, delivery: "queue" })
          await logging(`Double may undo · ${doubles.workerTitleIn(await readDoubleClaimBook(doubleRoot), plan.grant.resources[0]!)} · until ${clock.timeOf(Date.parse(plan.grant.until))}`)
          await drawn(tend)
          return { id: plan.doubleId }
        },
      },
      recordDoubleUndo: {
        description: "A double re-granted for one claim records, once, what it undid or corrected of its own decision on it — or that it stands, as it and the person reviewing it agreed. That ends its re-grant.",
        input: undoInput, title: "Record an undo", access: "user", delegable: true, grantResource: "workerId",
        run: async (tend, input: InferActionInput<typeof undoInput>, ctx) => {
          const caller = ctx.caller
          if (caller.kind !== "agent" || !isDoubleOf(ctx.sessions, caller.sessionId, input.workerId)) throw new Error("Only the re-granted double records its undo.")
          const book = await changeDoubleBook(doubleRoot, (current) => recordUndo(current, input, caller.sessionId, now()))
          await doubles.revokeUndoGrants(tend)
          await logging(`Double undid · ${doubles.workerTitleIn(book, input.workerId)} · ${input.what}`)
          await drawn(tend)
          return { recorded: "Saved. Your permission for this claim has ended." }
        },
      },
      redo: {
        description: calendarWritable ? "Walk the edit history forward one act again, told to the calendar first like any other change." : "Walk the local Day edit history forward one act; calendars are read-only.",
        input: {}, title: "Redo", access: "user", delegable: true,
        run: (tend) => step(tend, "redo", false),
      },
    },
  })
}
