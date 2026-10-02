// Day's stored facts rendered as one timed agenda, with Later, Log and live
// Workers beside it. This code interprets only Day's own authored data.

import { afkBlockOf, afkNameOf, doubledFrom, isAfkOn } from "./afk"
import { blockStateOf, blockWordsOf, type BlockStateWord, chipsOf, isNameDone, overlaps, projectChipOf, titleOf, type Block, type BlockName } from "./block"
import { isPlacedProposal } from "./assistant-proposal"
import { calendarScreenOf, calendarSourceOf } from "./calendar/screen"
import type { DoubleLogEntry } from "./doubles/log"
import { focusOf, isBackBurner, type FocusStamp } from "./focus"
import type { Goal } from "./goal"
import type { GoalProposal, GoalTicket } from "./goal-proposal"
import { legacyGoalId } from "./goal-migration"
import { cutByPlus, hasLength } from "./cutting"
import { landCornerOf } from "./land"
import { staleLaterOf, type LaterRow } from "./later"
import type { Item, Items, SpecState } from "./lib/published-items"
import { everyWorkerOf, type DayWorkerFact, type DayWorkerFeed, type DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { logPageOf, northKeyOf, NO_REFERENCE, type LogLine } from "./log"
import type { State } from "./memory"
import { latestName, linkOf } from "./names"
import type { North } from "./north"
import { blockTitleOf, hasTicket, type NorthProposal, type SuggestedTicket } from "./proposal"
import { isResolved, workspaceOf, type DayRepositories } from "./repository"
import { specOfRow, type SpecAsk } from "./spec"
import { isStarting, startOf, type WorkerStart } from "./start"
import { BACK_PRESS, EMPTY_CATCH_UP, LOG_FILTERS, NO_CORNER, NOT_DOUBLED, OPEN_REPORT, type DayDrawLike, type DrawnBlock, type DrawnCatchUp, type DrawnCorner, type DrawnDoubled, type DrawnGoal, type DrawnGoalProposal, type DrawnGoalTarget, type DrawnLater, type DrawnLog, type DrawnLogLine, type DrawnLogStep, type DrawnMenuItem, type DrawnName, type DrawnNorth, type DrawnPress, type DrawnProposal, type DrawnTicket, NO_DRAWN_TICKET, type DrawnWorker, type DrawnWrapUp, type LogFilter } from "./presentation"
import type { WorkingHours } from "./settings"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"
import { PAST, undoQuestionOf, type Direction, type Last } from "./undo"
import { isSkippedOn, isWrappedUpOn, SKIPPED_REASON, WRAPPED_UP, wrappedUpReasonOf, wrapUpLineOf } from "./wrap-up"

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STALE_AFTER = 30 * MINUTE
const CORNER_STANDS = 30 * 1000

const edgeOf = (clock: PlanningClock, day: PlanningDay, time: LocalTime): Instant => {
  const edge = clock.instantAt(day, time)
  if (edge.kind === "gap") throw new Error(edge.reason)
  return edge.at
}

/** The rail over a planning day's working hours, two instants; working hours the clocks skip that day are refused with the reason. */
export const railOf = (clock: PlanningClock, day: PlanningDay, hours: WorkingHours): { start: Instant; end: Instant } => ({ start: edgeOf(clock, day, hours.from), end: edgeOf(clock, day, hours.to) })

type Span = { start: Instant; end: Instant }

const floorHourOf = (clock: PlanningClock, at: Instant): Instant => at - (at % MINUTE) - Number(clock.timeOf(at).slice(3, 5)) * MINUTE

const ceilHourOf = (clock: PlanningClock, at: Instant): Instant => {
  const floor = floorHourOf(clock, at)
  return floor === at ? at : floor + HOUR
}

/** What the page's rail must reach: today's blocks off the back burner, the calendar's meetings and the assistant's proposed blocks still ahead. */
export const railSpansOf = (state: State, clock: PlanningClock, now: Instant): Span[] => {
  const bounds = clock.boundsOf(clock.dayOf(now))
  const blocks = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end) && !isBackBurner(focusOf(state.focus, block.id)))
  const meetings = calendarScreenOf(state.calendar, clock, now).meetings.map((meeting) => meeting.span)
  const proposed = state.assistantProposals.filter(isPlacedProposal).filter((proposal) => proposal.end > now)
  return [...blocks, ...meetings, ...proposed].map((span) => ({ start: span.start, end: span.end }))
}

/** DAY-09: the rail over the part of the day that matters — from the hour of now, or of the first thing before it, through the end of the working hours or the last thing after it — whole hours inside the planning day, never less than one. */
export const shownRailOf = (clock: PlanningClock, hours: WorkingHours, now: Instant, spans: readonly Span[]): Span => {
  const day = clock.dayOf(now)
  const bounds = clock.boundsOf(day)
  const inDay = spans.filter((span) => span.end > bounds.start && span.start < bounds.end)
  const start = Math.max(bounds.start, floorHourOf(clock, Math.min(now, ...inDay.map((span) => span.start))))
  const end = Math.min(bounds.end, ceilHourOf(clock, Math.max(railOf(clock, day, hours).end, ...inDay.map((span) => span.end))))
  return { start, end: Math.min(bounds.end, Math.max(end, start + HOUR)) }
}


const isWritten = (words: string): boolean => words !== ""

const refusedOn = (last: Last, id: string): boolean => last.isRefused && last.ids.includes(id)

const PARK: DrawnPress = { action: "park", label: "Park", icon: "square" }
const NEEDS_REPOSITORY = "Start needs a repository"
const STARTING = "Starting…"
const START: DrawnPress = { action: "start", label: "Start", icon: "bolt" }
const RETRY: DrawnPress = { ...START, label: "Retry" }
const START_AFK: DrawnPress = { action: "afk", label: "Start AFK", icon: "bolt" }
const START_NEEDS_REPOSITORY: DrawnPress = { ...START, reason: `${NEEDS_REPOSITORY}.` }
const PLAN: DrawnPress = { action: "plan", label: "Plan", icon: "clock" }
const LATER_ITEM: DrawnMenuItem = { label: "Later", action: "later" }
const HAS_A_WORKER = "It has a worker: Later holds only work that is not running."
const PARK_HAS_A_WORKER: DrawnPress = { ...PARK, reason: HAS_A_WORKER }
const LATER_HAS_A_WORKER: DrawnMenuItem = { ...LATER_ITEM, reason: HAS_A_WORKER }
const BRING_BACK: DrawnPress = { action: "bringBack", label: "Bring back", icon: "arrow_ur" }
const OPEN_SESSION_ITEM: DrawnMenuItem = { label: "Open the session", action: "openSession" }

/** Open the session opens the worker's session beside Day once its id is known; before, and after the worker retired, it says why it cannot. */
const openSessionItemOf = (start: WorkerStart): DrawnMenuItem => {
  if (start.state === "started") return { ...OPEN_SESSION_ITEM, opens: { kind: "worker", id: start.sessionId } }
  if (start.state === "retired") return { ...OPEN_SESSION_ITEM, reason: "The worker retired; its session is no longer on the board." }
  return { ...OPEN_SESSION_ITEM, reason: "The worker has no session yet." }
}
const REPLAN_ITEM: DrawnMenuItem = { label: "Re-plan", action: "replan", reason: "Re-planning by keyboard is not built: a drag on the block moves it, a drag on its edge resizes it." }
const DELEGATE_ITEM: DrawnMenuItem = { label: "Delegate to a worker", action: "delegate" }
const PLAN_WITH_WORKER_ITEM: DrawnMenuItem = { label: "Plan with a worker", action: "planWithWorker" }
const CALENDAR_ITEM: DrawnMenuItem = { label: "Open in Calendar", action: "openCalendar", reason: "The calendar is not built yet (slice 3)." }
const PARK_ITEM: DrawnMenuItem = { label: "Park", action: "park" }
const FILE_ITEM: DrawnMenuItem = { label: "File as a ticket", action: "file" }
const SPEC_ITEM: DrawnMenuItem = { label: "Spec with Backlog", action: "specWithBacklog" }
const OPEN_SPEC_ITEM: DrawnMenuItem = { label: "Open the spec conversation", action: "openSession" }
const DROP_ITEM: DrawnMenuItem = { label: "Drop", action: "drop", danger: true }

/** The lead is what the block is for now: Park while Brian is in it, Start before he is; nothing once it ended or is done. */
const BLOCK_PRESS: Record<BlockStateWord, DrawnPress | null> = { "In progress": PARK, "Not started": START, Ended: null, Done: null }

const openTicketOf = (link: string): DrawnMenuItem[] => (link === "" ? [] : [{ label: "Open the ticket", action: "openTicket", href: link }])

const ATTACH = { label: "Attach a repository", action: "attach" }
const CHANGE = { label: "Change repository", action: "attach" }

/** Attaching a repository by hand, chosen in place from the ones Workers manages; with none managed, disabled saying so. */
const attachItemOf = (repositories: DayRepositories): DrawnMenuItem => {
  const names = Object.keys(repositories.catalog)
  if (names.length === 0) return { ...ATTACH, reason: "Workers manages no repository to attach." }
  return { ...ATTACH, choice: { field: "repository", options: names.map((name) => ({ value: name, label: name })) } }
}

const repositoryChipOf = (repository: string, repositories: DayRepositories): string[] =>
  repository !== "" && Object.keys(repositories.catalog).length > 1 ? [repository] : []

const changeItemOf = (repository: string, repositories: DayRepositories): DrawnMenuItem[] => {
  const alternatives = Object.keys(repositories.catalog).filter((name) => name !== repository)
  return alternatives.length === 0 ? [] : [{ ...CHANGE, choice: { field: "repository", options: alternatives.map((name) => ({ value: name, label: name })) } }]
}

const goalChipOf = (goalId: string | undefined, goals: readonly Goal[]): string[] => {
  const goal = goals.find((entry) => entry.id === goalId)
  return goal === undefined ? [] : [`Goal · ${goal.line}`]
}

const goalItemOf = (goalId: string | undefined, goals: readonly Goal[]): DrawnMenuItem[] => {
  if (goals.length === 0) return []
  const options = goals.filter((goal) => goal.id !== goalId).map((goal) => ({ value: goal.id, label: goal.line }))
  return [{ label: goalId === undefined ? "Attach a Goal" : "Change Goal", action: "attachGoal", choice: { field: "goalId", options: goalId === undefined ? options : [{ value: "", label: "No Goal" }, ...options] } }]
}

/** The audit's order: the acts — Later waiting while the block has a worker, attaching a repository beside Delegate while the block resolves none — then what reads the block, then Drop. */
const blockMenuOf = (link: string, later: DrawnMenuItem, delegate: DrawnMenuItem, attach: DrawnMenuItem[], goals: DrawnMenuItem[]): DrawnMenuItem[] => [later, REPLAN_ITEM, delegate, ...attach, ...goals, ...openTicketOf(link), CALENDAR_ITEM, DROP_ITEM]

/** Where a block stands for asking a worker: on its way already, with nowhere to start, done, or free to ask. */
type Delegable = "starting" | "unplaced" | "done" | "free"

const DELEGATE_BY: Record<Delegable, DrawnMenuItem> = {
  starting: { ...DELEGATE_ITEM, reason: "A worker is already starting for this block." },
  unplaced: { ...DELEGATE_ITEM, reason: `${NEEDS_REPOSITORY}.` },
  done: { ...DELEGATE_ITEM, reason: "The block is done: nothing is left to delegate." },
  free: DELEGATE_ITEM,
}

const delegableOf = (isOnItsWay: boolean, isUnplaced: boolean, word: BlockStateWord): Delegable => {
  if (isOnItsWay) return "starting"
  if (isUnplaced) return "unplaced"
  return word === "Done" ? "done" : "free"
}

/** The lead: none for a block not begun whose worker is on its way — it asks for one — Park waiting while one is, else Start waiting on a repository, else the state's own. */
const blockPressOf = (word: BlockStateWord, needsRepository: boolean, isOnItsWay: boolean): DrawnPress | null => {
  if (isOnItsWay && word === "Not started") return null
  if (isOnItsWay && word === "In progress") return PARK_HAS_A_WORKER
  return needsRepository ? START_NEEDS_REPOSITORY : BLOCK_PRESS[word]
}

const refusalFactsOf = (start: WorkerStart): string[] => (start.state === "refused" && start.refusal !== "" ? [`Workers refused: ${start.refusal}`] : [])

const hasVisibleSession = (fact: DayWorkerLifecycleFact): fact is DayWorkerLifecycleFact & { sessionId: string } =>
  fact.sessionId !== null && ["running", "resting", "dialog-waiting", "returned"].includes(fact.lifecycle)


const knownWorkerSessions = (facts: readonly DayWorkerLifecycleFact[]): ReadonlyMap<string, string | null> => {
  const known = new Map<string, string | null>()
  for (const fact of everyWorkerOf(facts).filter(hasVisibleSession)) known.set(fact.slot, known.has(fact.slot) ? null : fact.sessionId)
  return known
}

const workerStageOf = (start: WorkerStart, known: ReadonlyMap<string, string | null>): string => {
  if (start.state === "asked" || start.state === "accepted") return STARTING
  if (start.state === "started") return known.get(start.slot) === start.sessionId ? "Building · 1 worker" : "Worker status unknown"
  if (start.state === "failed") return `Start failed · ${start.why}`
  if (start.state === "retired") return `Worker retired · ${start.reason}`
  return ""
}

const blockDrawn = (clock: PlanningClock, now: Instant, items: Items, state: State, repositories: DayRepositories, knownWorkers: ReadonlyMap<string, string | null>) => (block: Block): DrawnBlock => {
  const named = { ...block, name: latestName(block.name, items) }
  if (block.purpose === "afk") {
    const linked = afkBlockOf(state.afk) === block.id
    const afkOn = isAfkOn(state.afk)
    const overrun = linked && now > block.end
    const title = titleOf(named.name)
    const spanLabel = `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`
    return {
      id: block.id, purpose: "afk", title, span: { start: block.start, end: block.end }, spanLabel,
      state: linked ? "working" : "resting", word: "AFK", chips: ["AFK", ...goalChipOf(block.goalId, state.goals)], age: "", children: [],
      headline: linked ? `AFK on from ${clock.timeOf(doubledFrom(state.afk))}${overrun ? " · planned end passed" : ""}` : `Planned ${spanLabel}`,
      headlineTone: overrun ? "warn" : "none",
      press: linked ? BACK_PRESS : afkOn ? { ...START_AFK, reason: "AFK is already on; Back ends it." } : START_AFK,
      menu: [linked ? { ...LATER_ITEM, reason: "Back from AFK before moving this planned break." } : LATER_ITEM, REPLAN_ITEM, ...goalItemOf(block.goalId, state.goals), CALENDAR_ITEM, linked ? { ...DROP_ITEM, reason: "Back from AFK before dropping this planned break." } : DROP_ITEM],
    }
  }
  const word = blockStateOf(named, now).word
  const workspace = workspaceOf(named, items, repositories)
  const isUnplaced = !isResolved(workspace)
  const needsRepository = isUnplaced && word === "Not started"
  const start = startOf(state.starts, block.id)
  const isOnItsWay = isStarting(start)
  const refusal = refusalFactsOf(start)
  const words = blockWordsOf(named, now, [...(needsRepository ? [NEEDS_REPOSITORY] : []), ...refusal], workerStageOf(start, knownWorkers))
  const last = state.undo.last
  const isRefused = refusedOn(last, block.id)
  const isAttachable = isUnplaced && word !== "Done"
  const repository = workspace.mode === "isolated" ? workspace.repository : ""
  const repositoryMenu = isAttachable ? [attachItemOf(repositories)] : word !== "Done" && !isOnItsWay ? changeItemOf(repository, repositories) : []
  return {
    ...words,
    chips: [...words.chips, ...repositoryChipOf(repository, repositories), ...goalChipOf(block.goalId, state.goals)],
    headline: isRefused ? `${words.headline} · ${last.reason}` : words.headline,
    headlineTone: isRefused || needsRepository || refusal.length > 0 || start.state === "failed" || start.state === "retired" ? "warn" : "none",
    id: block.id,
    span: { start: block.start, end: block.end },
    spanLabel: `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`,
    word: "",
    age: "",
    press: start.state === "failed" ? (needsRepository ? { ...RETRY, reason: `${NEEDS_REPOSITORY}.` } : RETRY) : blockPressOf(word, needsRepository, isOnItsWay),
    menu: blockMenuOf(linkOf(named.name, items), isOnItsWay ? LATER_HAS_A_WORKER : LATER_ITEM, DELEGATE_BY[delegableOf(isOnItsWay, isUnplaced, word)], repositoryMenu, goalItemOf(block.goalId, state.goals)),
  }
}

/** A block on the back burner stands at the lane's foot; its Worker stamp
 * decides whether its dot is live, unknown, failed or retired. */
const backBurnerDrawn = (now: Instant, items: Items, state: State, rail: { start: Instant; end: Instant }, known: ReadonlyMap<string, string | null>) => (stamp: FocusStamp): DrawnWorker[] => {
  const block = state.blocks.find((each) => each.id === stamp.block)
  if (block === undefined) return []
  const name = latestName(block.name, items)
  const planned = state.blocks.filter((each) => each.id !== block.id && !isBackBurner(focusOf(state.focus, each.id)))
  const press = block.end <= now && !hasLength(cutByPlus(planned, rail, now)) ? { ...BRING_BACK, reason: "No empty time remains today; the block stays beside the plan." } : BRING_BACK
  const worker = startOf(state.starts, block.id)
  const retired = worker.state === "retired"
  const failed = worker.state === "failed"
  const unknown = worker.state === "started" && known.get(worker.slot) !== worker.sessionId
  return [{
    id: block.id,
    title: titleOf(name),
    span: null,
    spanLabel: "",
    state: retired ? "gone" : failed ? "needs" : unknown ? "resting" : "working",
    word: retired ? "retired" : failed ? "start failed" : unknown ? "unknown" : "back-burner",
    headline: "",
    headlineTone: "none",
    chips: chipsOf(name),
    age: ageOf(now - stamp.leftFocusAt),
    press,
    menu: [openSessionItemOf(worker), ...openTicketOf(linkOf(name, items))],
    standing: "back-burner",
    needsYou: false,
    edges: [],
    createdAt: startOf(state.starts, block.id).at,
    children: [],
  }]
}

const countOf = (name: BlockName): string[] => {
  if (name.kind !== "project") return []
  return [`${name.tickets.filter((ticket) => ticket.isDone).length} of ${name.tickets.length}`]
}

const parkedWordOf = (clock: PlanningClock, row: LaterRow, now: Instant): string[] => {
  if (!row.isParked) return []
  return [`parked ${clock.dayOf(row.at) === clock.dayOf(now) ? clock.timeOf(row.at) : clock.dateOf(row.at)}`]
}

const PLAN_WITH_WORKER_BY: Record<"placed" | "unplaced", DrawnMenuItem> = {
  placed: PLAN_WITH_WORKER_ITEM,
  unplaced: { ...PLAN_WITH_WORKER_ITEM, reason: `${NEEDS_REPOSITORY}.` },
}

/** Whether the row, planned into today, would place its worker: preserve a repository attached to its former block. */
const isPlaced = (row: LaterRow, name: BlockName, items: Items, repositories: DayRepositories): boolean =>
  isResolved(workspaceOf({ id: row.id, name, start: row.at, end: row.at, reason: "", repository: row.repository ?? "" }, items, repositories))

const isIdea = (row: LaterRow): boolean => row.purpose !== "afk" && row.name.kind === "text"

/** Ruling 6: how far Backlog has the row's ticket specced — its item's word, else Speccing while the conversation Day asked for stands — and the session the spec is written in, "" when there is none to open. */
type SpecStanding = { word: "Speccing" | "Specced" | ""; sessionId: string }
const NOT_SPECCING: SpecStanding = { word: "", sessionId: "" }
const SPEC_WORD: Readonly<Record<SpecState, SpecStanding["word"]>> = { none: "", speccing: "Speccing", specced: "Specced" }

const specStandingOf = (name: BlockName, items: Items, spec: SpecAsk | undefined): SpecStanding => {
  const item = name.kind === "ticket" ? items.items.find((each) => each.kind === "ticket" && each.id === name.id) : undefined
  const published = item?.kind === "ticket" ? item : undefined
  const asked = spec?.state === "speccing" ? spec.sessionId : ""
  if (published?.spec === undefined) return asked === "" ? NOT_SPECCING : { word: "Speccing", sessionId: asked }
  return { word: SPEC_WORD[published.spec], sessionId: published.specSessionId ?? asked }
}

const OPEN_THE_SPEC: Record<Exclude<SpecStanding["word"], "">, DrawnMenuItem> = { Speccing: OPEN_SPEC_ITEM, Specced: { label: "Open the spec", action: "openSession" } }

/** Spec with Backlog while the row is an idea not being filed; waiting while Backlog answers; once Backlog specs it, the spec — its conversation while Speccing, what it wrote once Specced — opens beside the page. */
const specItemsOf = (row: LaterRow, spec: SpecAsk | undefined, standing: SpecStanding): DrawnMenuItem[] => {
  if (standing.word !== "") return standing.sessionId === "" ? [] : [{ ...OPEN_THE_SPEC[standing.word], opens: { kind: "worker", id: standing.sessionId } }]
  if (!isIdea(row) || row.isFiling) return []
  if (spec?.state === "asked") return [{ ...SPEC_ITEM, reason: "Backlog is filing it and opening the conversation." }]
  return [SPEC_ITEM]
}

/** Park, then Plan with a worker, then filing an idea while it is not already asked, then speccing it with Backlog, then Open where the source gave a link, then Drop. */
const laterMenuOf = (row: LaterRow, link: string, planWithWorker: DrawnMenuItem, spec: SpecAsk | undefined, standing: SpecStanding): DrawnMenuItem[] => [
  PARK_ITEM,
  ...(row.purpose === "afk" ? [] : [planWithWorker]),
  ...(isIdea(row) && !row.isFiling ? [FILE_ITEM] : []),
  ...specItemsOf(row, spec, standing),
  ...openTicketOf(link),
  DROP_ITEM,
]

const specWordOf = (spec: SpecAsk | undefined): string[] => (spec?.state === "asked" ? ["speccing"] : [])
const specRefusalOf = (spec: SpecAsk | undefined): string[] => (spec?.state === "refused" ? [`Backlog did not spec it: ${spec.reason}`] : [])

const laterDrawn = (clock: PlanningClock, now: Instant, items: Items, repositories: DayRepositories, specs: readonly SpecAsk[]) => (row: LaterRow): DrawnLater => {
  const name = latestName(row.name, items)
  const workspace = workspaceOf({ id: row.id, name, start: row.at, end: row.at, reason: "", repository: row.repository ?? "" }, items, repositories)
  const spec = specOfRow(specs, row.id)
  const standing = specStandingOf(name, items, spec)
  const warnings = [row.reason, ...specRefusalOf(spec)].filter(isWritten)
  const headline = [standing.word, ...warnings].filter(isWritten).join(" · ")
  return {
    id: row.id,
    title: titleOf(name),
    span: null,
    spanLabel: "",
    state: isNameDone(name) ? "settled" : "resting",
    word: [...countOf(name), ...parkedWordOf(clock, row, now), ...(row.isFiling ? ["filing"] : []), ...specWordOf(spec)].join(" · "),
    headline,
    headlineTone: warnings.length === 0 ? "none" : "warn",
    chips: [...chipsOf(name), ...repositoryChipOf(workspace.mode === "isolated" ? workspace.repository : "", repositories)],
    age: "",
    press: PLAN,
    menu: laterMenuOf(row, linkOf(name, items), PLAN_WITH_WORKER_BY[isPlaced(row, name, items, repositories) ? "placed" : "unplaced"], spec, standing),
  }
}

const PRESSES: Record<Direction, DrawnPress> = {
  undo: { action: "undo", label: "Undo", icon: "chevron_l" },
  redo: { action: "redo", label: "Redo", icon: "chevron_r" },
}
const BACK_FROM: Record<Last["kind"], Direction> = { act: "undo", undo: "redo", redo: "undo" }

const cornerWordsOf = (last: Last): string => {
  if (last.kind === "act") return last.what
  if (last.isRefused) return `${last.what} · not ${PAST[last.kind]}`
  return `${PAST[last.kind]} · ${last.what}`
}

/** The act or step just done, for half a minute after it: its words and the press that walks back from it, or a refused step's own press again. */
const cornerOf = (last: Last, now: Instant): DrawnCorner => {
  if (last.what === "" || now - last.at >= CORNER_STANDS) return NO_CORNER
  const direction = last.isRefused && last.kind !== "act" ? last.kind : BACK_FROM[last.kind]
  return { key: `${last.kind}:${last.at}`, words: cornerWordsOf(last), reason: last.reason, press: PRESSES[direction] }
}

const escalationCorner = (catchUp: DrawnCatchUp, otherwise: DrawnCorner): DrawnCorner => {
  const unresolved = catchUp.waiting.find((row) => row.escalation === "pending" || row.escalation === "observing" || row.escalation === "sent")
  return unresolved === undefined ? otherwise : {
    key: `double:${unresolved.id}`, words: `${unresolved.workerTitle} asks: ${unresolved.question}`,
    reason: "Open Catch up to answer through the Worker.",
    press: { action: "showHandovers", label: "Open Catch up", icon: "chevron_r" },
  }
}

const whenOf = (clock: PlanningClock, at: Instant, now: Instant): string => (clock.dayOf(at) === clock.dayOf(now) ? clock.timeOf(at) : clock.dateOf(at))

const agreedLabelOf = (clock: PlanningClock, agreedAt: Instant, now: Instant): string => `agreed ${whenOf(clock, agreedAt, now)}`

const firstAgreed = (north: North): Instant => north.history[0]!.at

const goalDrawn = (clock: PlanningClock, now: Instant) => (goal: Goal): DrawnGoal => ({
  id: goal.id,
  line: goal.line,
  ...(goal.repository === undefined ? {} : { repository: goal.repository }),
  agreedLabel: agreedLabelOf(clock, goal.agreedAt, now),
  revision: goal.revision,
})

const goalTicketDrawn = (ticket: GoalTicket): DrawnTicket => ({
  title: ticket.title,
  word: ticket.filing === "asked" ? "filing…" : ticket.note === "" ? "suggested" : `not filed · ${ticket.note}`,
  tone: ticket.filing === "asked" ? "none" : ticket.note === "" ? "none" : "warn",
})

const goalProposalDrawn = (state: State) => (proposal: GoalProposal): DrawnGoalProposal => {
  const block = state.blocks.find((entry) => entry.id === proposal.source.block)
  const sourceBlock = block === undefined ? "Source block removed" : titleOf(block.name)
  if (proposal.status === "pending") {
    let target: DrawnGoalTarget
    let line: string
    if (proposal.intent.kind === "new") {
      target = { kind: "new", ...(proposal.intent.repository === undefined ? {} : { repository: proposal.intent.repository }) }
      line = proposal.intent.line
    } else {
      const goalId = proposal.intent.goalId
      target = { kind: "existing", goalId }
      line = proposal.intent.line ?? state.goals.find((goal) => goal.id === goalId)?.line ?? ""
    }
    return { id: proposal.id, status: "pending", line, sourceBlock, target, ticket: proposal.ticket === null ? null : goalTicketDrawn(proposal.ticket) }
  }
  const goal = state.goals.find((entry) => entry.id === proposal.approvedGoalId)
  return {
    id: proposal.id,
    status: "approved",
    line: goal?.line ?? "Goal removed",
    sourceBlock,
    attachedToBlock: proposal.attachedToBlock,
    ticket: goalTicketDrawn(proposal.ticket),
  }
}

const northDrawn = (clock: PlanningClock, now: Instant) => (north: North): DrawnNorth => ({
  scope: north.scope,
  line: north.line,
  agreedLabel: agreedLabelOf(clock, north.agreedAt, now),
  revision: north.revision,
})

const AGREE_PROPOSAL: DrawnPress = { action: "agreeProposal", label: "Agree", icon: "check" }
const EDIT_PROPOSAL: DrawnMenuItem = { label: "Edit", action: "editProposal" }
const FILE_PROPOSAL_TICKET: DrawnMenuItem = { label: "File the ticket", action: "fileProposalTicket" }
const CREATE_TICKET_PRESS: DrawnPress = { action: "fileProposalTicket", label: "Create ticket", icon: "plus" }
const DISMISS_PROPOSAL: DrawnMenuItem = { label: "Dismiss", action: "dismissProposal", danger: true }
const dismissProposalOf = (proposal: NorthProposal): DrawnMenuItem => proposal.ticket.filing === "asked"
  ? { ...DISMISS_PROPOSAL, reason: "The ticket is being filed; wait for Backlog's answer." }
  : DISMISS_PROPOSAL

const TICKET_DRAWN: Record<SuggestedTicket["filing"], (ticket: SuggestedTicket) => DrawnTicket> = {
  suggested: (ticket) => ({ title: ticket.title, word: "suggested", tone: "none" }),
  asked: (ticket) => ({ title: ticket.title, word: "filing…", tone: "none" }),
  filed: (ticket) => ({ title: ticket.title, word: `filed ${ticket.note}`, tone: "ok" }),
  refused: (ticket) => ({ title: ticket.title, word: `not filed · ${ticket.note}`, tone: "warn" }),
}

const FILE_ITEM_BY: Record<SuggestedTicket["filing"], (ticket: SuggestedTicket) => DrawnMenuItem> = {
  suggested: () => FILE_PROPOSAL_TICKET,
  asked: () => ({ ...FILE_PROPOSAL_TICKET, reason: "The ticket is being filed." }),
  filed: (ticket) => ({ ...FILE_PROPOSAL_TICKET, reason: `Filed as ${ticket.note}.` }),
  refused: () => FILE_PROPOSAL_TICKET,
}

const proposalDrawn = (clock: PlanningClock, now: Instant, state: State) => (proposal: NorthProposal): DrawnProposal => {
  const isSuggesting = hasTicket(proposal)
  if (proposal.approvedAt !== undefined) {
    const ticket = TICKET_DRAWN[proposal.ticket.filing](proposal.ticket)
    return {
      kind: "ticket",
      id: proposal.id,
      scope: proposal.scope,
      line: proposal.ticket.title,
      facts: `goal approved ${whenOf(clock, proposal.approvedAt, now)} · ${ticket.word}`,
      ticket,
      press: proposal.ticket.filing === "asked" ? { ...CREATE_TICKET_PRESS, reason: "The ticket is being filed." } : CREATE_TICKET_PRESS,
      menu: [dismissProposalOf(proposal)],
    }
  }
  return {
    id: proposal.id,
    scope: proposal.scope,
    line: proposal.line,
    facts: [`proposed ${whenOf(clock, proposal.at, now)}`, blockTitleOf(state, proposal)].filter((fact) => fact !== "").join(" · "),
    ticket: isSuggesting ? TICKET_DRAWN[proposal.ticket.filing](proposal.ticket) : NO_DRAWN_TICKET,
    press: AGREE_PROPOSAL,
    menu: [EDIT_PROPOSAL, ...(isSuggesting ? [FILE_ITEM_BY[proposal.ticket.filing](proposal.ticket)] : []), dismissProposalOf(proposal)],
  }
}

const ageOf = (elapsed: number): string => {
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  return `${Math.floor(elapsed / DAY)}d`
}

/** The source as it named itself; none before it published, and its age once it is older than half an hour. */
const sourcesOf = (items: Items, now: Instant): string[] => {
  if (items.publishedAt === 0 || items.source === "") return []
  const elapsed = now - items.publishedAt
  return [elapsed > STALE_AFTER ? `${items.source} ${ageOf(elapsed)} old` : items.source]
}

const nameDrawn = (source: string) => (item: Item): DrawnName => ({
  kind: item.kind,
  id: item.id,
  key: item.key,
  title: item.title,
  lead: item.kind === "project" ? projectChipOf(source) : item.key,
})

/** What the evening holds: the local time Wrap up runs at, and whether a report is wired to run with it (B9). */
export type Evening = { time: LocalTime; isReportWired: boolean }

const WRAP_UP_PRESS: DrawnPress = { action: "wrapUp", label: "Wrap up", icon: "sunset" }
const SKIP_TONIGHT: DrawnMenuItem = { label: "Skip tonight", action: "skipTonight" }
const CHANGE_THE_TIME: DrawnMenuItem = { label: "Change the time", action: "settings" }

const daysWord = (days: number): string => `${days} ${days === 1 ? "day" : "days"}`

/** How many are on the closure list, then each back-burner age on it — the oldest first — with how many share it. */
const closureWordsOf = (state: State, clock: PlanningClock, now: Instant): string[] => {
  const oldLater = staleLaterOf(state, clock, now)
  const total = state.closure.length + oldLater.length
  if (total === 0) return []
  const ages = state.closure.map((entry) => Math.floor((now - entry.leftFocusAt) / DAY))
  const byAge = [...new Set(ages)].sort((a, b) => b - a).map((days) => `${ages.filter((age) => age === days).length} on the back burner, ${daysWord(days)}`)
  return [`${total} to close`, ...byAge, ...(oldLater.length === 0 ? [] : [`${oldLater.length} old in Later`])]
}

/** The band stands on the rail when the hour from its time fits there, as the design draws it; otherwise under the rail, covering no block. */
const isHourOnRail = (at: Instant, rail: { start: Instant; end: Instant }): boolean => at >= rail.start && at + HOUR <= rail.end

const wrapUpDrawn = (state: State, clock: PlanningClock, now: Instant, rail: { start: Instant; end: Instant }, evening: Evening): DrawnWrapUp => {
  const day = clock.dayOf(now)
  const at = clock.timerAt(day, evening.time)
  const placed = { span: { start: at, end: at + HOUR }, isOnRail: isHourOnRail(at, rail), timeLabel: clock.timeOf(at) }
  if (isWrappedUpOn(state, day)) {
    const line = wrapUpLineOf(state, clock, day)
    const reason = wrappedUpReasonOf(clock, line)
    return {
      ...placed,
      state: "settled",
      headline: `Wrapped up ${clock.timeOf(line.at)}${line.what.slice(WRAPPED_UP.length)}`,
      press: WRAP_UP_PRESS,
      menu: [{ ...SKIP_TONIGHT, reason }, CHANGE_THE_TIME, OPEN_REPORT],
    }
  }
  const isSkipped = isSkippedOn(state, day)
  return {
    ...placed,
    state: "resting",
    headline: [...(isSkipped ? ["Skipped tonight"] : []), ...closureWordsOf(state, clock, now), "writes the log", ...(evening.isReportWired ? ["writes tonight's report"] : [])].join(" · "),
    press: WRAP_UP_PRESS,
    menu: [isSkipped ? { ...SKIP_TONIGHT, reason: SKIPPED_REASON } : SKIP_TONIGHT, CHANGE_THE_TIME, OPEN_REPORT],
  }
}

const OPEN_REFERS = { label: "Open what it refers to", action: "openRefers" }
const NAMES_NOTHING: DrawnMenuItem = { ...OPEN_REFERS, reason: "This line names nothing to open." }
const GONE: DrawnMenuItem = { ...OPEN_REFERS, reason: "It is no longer in the day or in Later." }
const NORTH_GONE: DrawnMenuItem = { ...OPEN_REFERS, reason: "That north is no longer on the page." }
const GOAL_GONE: DrawnMenuItem = { ...OPEN_REFERS, reason: "That Goal is no longer on the page." }

/** What today's page stands, by id: the blocks drawn on the clock or on the back burner, the rows of Later, the norths by scope. */
type OnThePage = { blocks: ReadonlySet<string>; later: ReadonlySet<string>; norths: ReadonlySet<string>; goals: ReadonlySet<string> }

const dayLabelOf = (clock: PlanningClock, day: PlanningDay): string => clock.dateOf(clock.boundsOf(day).start)

/** Open what it refers to: where it stands on today's page, or waiting with where it went. */
const openRefersOf = (line: LogLine, state: State, page: OnThePage, clock: PlanningClock): DrawnMenuItem => {
  const { kind, id } = line.refers
  if (kind === "none") return NAMES_NOTHING
  if (kind === "north") {
    const migrated = legacyGoalId(id)
    if (page.goals.has(migrated)) return { ...OPEN_REFERS, opens: { kind: "goal", id: migrated } }
    return page.norths.has(id) ? { ...OPEN_REFERS, opens: { kind: "north", id } } : NORTH_GONE
  }
  if (kind === "goal") return page.goals.has(id) ? { ...OPEN_REFERS, opens: { kind: "goal", id } } : GOAL_GONE
  if (kind === "report") return { label: "Open report", action: "showReport", opens: { kind: "report", id } }
  if (kind === "session") return { label: "Open the conversation", action: "openSession", opens: { kind: "worker", id } }
  if (page.blocks.has(id)) return { ...OPEN_REFERS, opens: { kind: "block", id } }
  if (page.later.has(id)) return { ...OPEN_REFERS, opens: { kind: "later", id } }
  const block = state.blocks.find((each) => each.id === id)
  if (block === undefined) return GONE
  return { ...OPEN_REFERS, reason: `It stands on ${dayLabelOf(clock, clock.dayOf(block.start))}: the page draws today.` }
}

const EMPTY_WORDS: Record<LogFilter, (day: string) => string> = {
  all: (day) => `Nothing is logged on ${day}.`,
  answered: (day) => `Nothing answered on ${day}.`,
  held: (day) => `Nothing held on ${day}.`,
  declined: (day) => `Nothing declined on ${day}.`,
  "nothing needed": (day) => `Nothing settled as nothing needed on ${day}.`,
}

const stepOf = (clock: PlanningClock, day: PlanningDay | "", word: string, reason: string): DrawnLogStep =>
  day === "" ? { day, label: word, reason } : { day, label: `${word} · ${dayLabelOf(clock, day)}` }

/** Log as the page draws it: one planning day — today unless an earlier one was asked for — and nothing past it, so a long history ships one day. */
const logDrawn = (state: State, clock: PlanningClock, now: Instant, asked: PlanningDay | "", page: OnThePage, doubleLog: readonly DoubleLogEntry[] = [], doubleDays: readonly { day: PlanningDay; count: number }[] = []): DrawnLog => {
  const extra = doubleLog.map((entry): LogLine => ({ at: entry.at, what: entry.what, refers: NO_REFERENCE }))
  const fromDouble = new Map(extra.map((line, index) => [line, doubleLog[index]!] as const))
  const selected = asked === "" || asked > clock.dayOf(now) ? clock.dayOf(now) : asked
  const shown = logPageOf([...state.log, ...extra], clock, asked, now, doubleDays.filter((entry) => entry.day !== selected))
  const dayLabel = dayLabelOf(clock, shown.day)
  const lines: DrawnLogLine[] = shown.lines.map((line, index) => {
    const call = fromDouble.get(line)
    return { key: call === undefined ? `${line.at}:${index}` : `grant:${call.id}`, timeLabel: clock.timeOf(line.at), what: line.what,
      settlement: call?.settlement ?? "", menu: call === undefined ? [openRefersOf(line, state, page, clock)] : [{ label: "Open the Worker", action: "openWorker", opens: { kind: "worker", id: call.workerId } }],
      ...(call?.reading === undefined ? {} : { reading: call.reading }),
      ...(call?.checkerReason === undefined ? {} : { checkerReason: call.checkerReason }) }
  })
  const countOf = (filter: LogFilter): number => (filter === "all" ? lines.length : lines.filter((line) => line.settlement === filter).length)
  return {
    count: shown.today,
    day: shown.day,
    dayLabel,
    filters: LOG_FILTERS.map((filter) => ({ value: filter, label: `${filter} ${countOf(filter)}`, empty: EMPTY_WORDS[filter](dayLabel) })),
    lines,
    earlier: stepOf(clock, shown.earlier, "Earlier day", `Nothing is logged before ${dayLabel}.`),
    later: stepOf(clock, shown.later, "Later day", "This is today."),
  }
}

const DOUBLED_MENU: readonly DrawnMenuItem[] = [
  { label: "Show every handover", action: "showHandovers" },
  { label: "Show the record", action: "showRecord" },
]

const doubledDrawn = (state: State, clock: PlanningClock, now: Instant, hasHandovers: boolean, hasRecord: boolean): DrawnDoubled => {
  if (!isAfkOn(state.afk)) return NOT_DOUBLED
  const from = doubledFrom(state.afk)
  const fromLabel = clock.timeOf(from)
  const hasMeeting = state.afk.some((window) => window.to === undefined && window.startedBy === "meeting, unrefused")
  const available = DOUBLED_MENU.map((item) => {
    if (item.action === "showHandovers") return hasHandovers ? item : { ...item, reason: "No double handover has landed yet." }
    return hasRecord ? item : { ...item, reason: "No double call has been recorded yet." }
  })
  const menu = hasMeeting ? [...available, { label: "Open the meeting", action: "openMeeting", reason: "Meeting opening is not built yet (slice 3)." }] : available
  return { title: afkNameOf(state.afk) || "AFK on", fromLabel, span: { start: from, end: Math.max(from, now) }, headline: `AFK on since ${fromLabel} · Back ends it`, press: BACK_PRESS, menu }
}

const needingFactsOf = (fact: DayWorkerFact): DayWorkerFact[] => [
  ...(fact.ownNeeds ? [fact] : []),
  ...fact.children.flatMap(needingFactsOf),
]

const workerRowOf = (fact: DayWorkerFact, clock: PlanningClock, now: Instant, block?: Block): DrawnWorker => {
  const span = block === undefined ? null : { start: block.start, end: block.end }
  const needsYou = fact.ownNeeds
  const at = fact.at === null ? 0 : Date.parse(fact.at)
  const needing = fact.children.length === 0 ? [] : needingFactsOf(fact)
  const oldestAt = Math.min(...needing.map((worker) => worker.at === null ? Number.NaN : Date.parse(worker.at)).filter(Number.isFinite))
  const needsWord = needing.length === 0 ? "" : `${needing.length} ${needing.length === 1 ? "needs" : "need"} you${Number.isFinite(oldestAt) ? ` · oldest ${ageOf(Math.max(0, now - oldestAt))}` : ""}`
  return {
    id: fact.slot,
    ...(fact.sessionId === null ? {} : { sessionId: fact.sessionId }),
    ...(block === undefined ? {} : { blockId: block.id }),
    title: fact.title,
    span,
    spanLabel: span === null ? "" : `${clock.timeOf(span.start)} – ${clock.timeOf(span.end)}`,
    state: fact.work === "needs" ? "needs" : fact.work === "working" ? "working" : fact.work === "done" ? "settled" : "resting",
    word: fact.word,
    headline: [fact.hand, needsWord].filter(Boolean).join(" · "),
    headlineTone: needsYou ? "warn" : "none",
    chips: [],
    age: Number.isFinite(at) && at > 0 ? ageOf(now - at) : "",
    press: null,
    menu: [],
    standing: block === undefined ? "outside" : "working",
    needsYou,
    edges: [],
    ...(Number.isFinite(at) && at > 0 ? { createdAt: at } : {}),
    children: fact.children.map((child) => workerRowOf(child, clock, now)),
  }
}

const isLinkedStart = (start: WorkerStart): start is Extract<WorkerStart, { state: "accepted" | "started" }> =>
  start.state === "accepted" || start.state === "started"

const unknownWorkerOf = (start: Extract<WorkerStart, { state: "started" }>, block: Block, clock: PlanningClock, now: Instant): DrawnWorker =>
  workerRowOf({ slot: start.slot, sessionId: start.sessionId, title: titleOf(block.name), work: "idle", ownNeeds: false, word: "unknown", hand: "Workers' latest state is unavailable", at: null, children: [] }, clock, now, block)

type LinkedBlock = { block: Block; start: Extract<WorkerStart, { state: "accepted" | "started" }> }

const linkedBlocksOf = (state: State, blocks: readonly Block[]): Map<string, LinkedBlock> =>
  new Map(blocks.flatMap((block) => {
    const start = startOf(state.starts, block.id)
    return isLinkedStart(start) ? [[start.slot, { block, start }] as const] : []
  }))

const burnedWorkerSlotsOf = (state: State): Set<string> =>
  new Set(state.focus.filter(isBackBurner).flatMap((stamp) => {
    const start = startOf(state.starts, stamp.block)
    return isLinkedStart(start) ? [start.slot] : []
  }))

const drawsLiveFact = (fact: DayWorkerLifecycleFact, linked: LinkedBlock | undefined, burned: ReadonlySet<string>): boolean => {
  if (burned.has(fact.slot) || fact.lifecycle === "failed" || fact.lifecycle === "retired") return false
  if (linked?.start.state === "started") return hasVisibleSession(fact) && fact.sessionId === linked.start.sessionId
  return linked !== undefined || fact.work === "needs" || fact.work === "working"
}

const unknownWorkersOf = (blocks: readonly Block[], state: State, facts: readonly DayWorkerLifecycleFact[], clock: PlanningClock, now: Instant): DrawnWorker[] => {
  const known = knownWorkerSessions(facts)
  return blocks.flatMap((block) => {
    const start = startOf(state.starts, block.id)
    if (start.state !== "started") return []
    return known.get(start.slot) === start.sessionId ? [] : [unknownWorkerOf(start, block, clock, now)]
  })
}

const liveWorkerRowsOf = (feed: DayWorkerFeed, state: State, clock: PlanningClock, now: Instant): DrawnWorker[] => {
  const facts = feed.status === "fresh" ? feed.workers : []
  const bounds = clock.boundsOf(clock.dayOf(now))
  const today = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end) && !isBackBurner(focusOf(state.focus, block.id)))
  const bySlot = linkedBlocksOf(state, today)
  const burned = burnedWorkerSlotsOf(state)
  const visible = facts.filter((fact) => drawsLiveFact(fact, bySlot.get(fact.slot), burned))
    .map((fact) => workerRowOf(fact, clock, now, bySlot.get(fact.slot)?.block))
  return [...visible, ...unknownWorkersOf(today, state, facts, clock, now)]
}

const onPageOf = (state: State, today: readonly Block[], burning: readonly FocusStamp[]): OnThePage => ({
  blocks: new Set([...today.map((block) => block.id), ...burning.map((stamp) => stamp.block)]),
  later: new Set(state.later.map((row) => row.id)),
  norths: new Set(state.norths.filter((north) => !state.goals.some((goal) => goal.id === legacyGoalId(northKeyOf(north.scope)))).map((north) => northKeyOf(north.scope))),
  goals: new Set(state.goals.map((goal) => goal.id)),
})

/** One viewer can ask for an earlier Log day without changing the shared
 * Day draw or another viewer's place in history. */
export const dayLogOf = (state: State, clock: PlanningClock, now: Instant, asked: PlanningDay, doubleLog: readonly DoubleLogEntry[] = [], doubleDays: readonly { day: PlanningDay; count: number }[] = []): DrawnLog => {
  const bounds = clock.boundsOf(clock.dayOf(now))
  const today = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end) && !isBackBurner(focusOf(state.focus, block.id)))
  const burning = state.focus.filter(isBackBurner)
  return logDrawn(state, clock, now, asked, onPageOf(state, today, burning), doubleLog, doubleDays)
}

export const dayDrawOf = (state: State, clock: PlanningClock, hours: WorkingHours, now: Instant, items: Items, repositories: DayRepositories, evening: Evening = { time: hours.to, isReportWired: false }, logDay: PlanningDay | "" = "", workerFeed: DayWorkerFeed = { status: "missing", at: null, workers: [] }, catchUp: DrawnCatchUp = EMPTY_CATCH_UP, doubleLog: readonly DoubleLogEntry[] = [], doubleDays: readonly { day: PlanningDay; count: number }[] = [], hasHandover = false, calendarMode: "read-only" | "read-write" = "read-only"): DayDrawLike => {
  const day = clock.dayOf(now)
  const bounds = clock.boundsOf(day)
  const { start, end } = shownRailOf(clock, hours, now, railSpansOf(state, clock, now))
  const rows = Math.round((end - start) / HOUR)
  const today = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end) && !isBackBurner(focusOf(state.focus, block.id)))
  const burning = state.focus.filter(isBackBurner)
  const page = onPageOf(state, today, burning)
  const workerFacts = workerFeed.status === "fresh" ? workerFeed.workers : []
  const knownWorkers = knownWorkerSessions(workerFacts)
  const calendar = calendarScreenOf(state.calendar, clock, now)
  const waitingCalendarWrites = state.calendarOutbox.writes.length
  return {
    day: {
      label: clock.dateOf(now),
      now,
      nowLabel: clock.timeOf(now),
      rail: { start, end, hours: rows },
      hours: Array.from({ length: rows }, (_, index) => clock.timeOf(start + index * HOUR)),
    },
    zone: clock.zone,
    calendar,
    calendarMode,
    retiredCalendarWrites: (state.calendarOutbox.retired?.length ?? 0) + (calendarMode === "read-only" ? waitingCalendarWrites : 0),
    repositories: Object.keys(repositories.catalog),
    goals: [...state.goals].sort((a, b) => a.history[0]!.at - b.history[0]!.at).map(goalDrawn(clock, now)),
    goalProposals: state.goalProposals.map(goalProposalDrawn(state)),
    norths: state.norths.filter((north) => !state.goals.some((goal) => goal.id === legacyGoalId(northKeyOf(north.scope)))).sort((a, b) => firstAgreed(a) - firstAgreed(b)).map(northDrawn(clock, now)),
    proposals: state.proposals.map(proposalDrawn(clock, now, state)),
    sources: [
      ...calendarSourceOf(state.calendar, calendar),
      ...(calendarMode === "read-only" || waitingCalendarWrites === 0 ? [] : [`Calendar ${waitingCalendarWrites} ${waitingCalendarWrites === 1 ? "change" : "changes"} waiting to sync`]),
      ...sourcesOf(items, now),
    ],
    names: items.items.map(nameDrawn(items.source)),
    afk: isAfkOn(state.afk) ? "on" : "off",
    doubled: doubledDrawn(state, clock, now, hasHandover || catchUp.waiting.length + catchUp.answered.length + catchUp.nothingNeeded > 0 || doubleLog.some((entry) => entry.settlement !== ""), doubleLog.length > 0 || doubleDays.some((entry) => entry.count > 0)),
    catchUp,
    blocks: today.map(blockDrawn(clock, now, items, state, repositories, knownWorkers)),
    later: state.later.map(laterDrawn(clock, now, items, repositories, state.specs)),
    workers: [...liveWorkerRowsOf(workerFeed, state, clock, now), ...burning.flatMap((stamp) => backBurnerDrawn(now, items, state, { start, end }, knownWorkers)(stamp).map((row) => {
      const start = startOf(state.starts, stamp.block)
      const fact = isLinkedStart(start) ? workerFacts.find((worker) => worker.slot === start.slot && worker.lifecycle !== "retired" && worker.lifecycle !== "failed") : undefined
      return fact === undefined ? row : { ...row, children: [workerRowOf(fact, clock, now)] }
    }))],
    wrapUp: wrapUpDrawn(state, clock, now, { start, end }, evening),
    corner: escalationCorner(catchUp, landCornerOf(state, cornerOf(state.undo.last, now))),
    undoAsks: undoQuestionOf(state.undo),
    log: logDrawn(state, clock, now, logDay, page, doubleLog, doubleDays),
  }
}
