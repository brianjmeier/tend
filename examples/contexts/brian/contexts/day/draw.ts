// draw.ts — the store as the daemon draws it, and the rail a hand's move is held to: the norths with when each was agreed, the norths workers proposed under them — when each came, from which block, the ticket it suggests and where filing it stands, ✓ to agree, Edit, File the ticket and Dismiss behind its ⋯ — the rail over now's planning day in the working hours, the hour labels and the now-stamp in Day's zone, today's blocks with their span and their name's words as the published items now stand — the one in progress leading with Park, one not begun with Start (one whose block resolves no repository says `Start needs a repository` on its second line instead, its Start disabled saying so), a block whose worker Workers is asked for, or accepted into a slot, reading `Starting…` with no Start, one Workers refused saying why — each with Later, Re-plan, Delegate to a worker (live while its workspace resolves and no worker is starting), Attach a repository (while it resolves none), Open the ticket (where the source gave a link), Open in Calendar and Drop behind its ⋯, the ones a later story owns disabled naming what is missing — Later's rows leading with Plan, each wearing its count, its key or when it was parked, with Park, Plan with a worker (waiting on a repository where the row places none), File as a ticket (an idea), Open the ticket (where the source gave a link) and Drop behind its ⋯, the source by the label it published (its age once it is older than half an hour), every published item ready for the name field, the Wrap up band at the Wrap up time — on the rail when its hour fits there, under the rail otherwise, its headline naming the closure list and what the press writes (or, once it ran, what it did), its worded pill with the moon, Skip tonight, Change the time and the report B9 owns behind its ⋯ — and the corner line naming the act or step just done with the press that walks back from it (a refused step's reason on the rows it touched). The workers' lane holds the blocks set on the back burner — never on the clock, each with its live dot, `back-burner`, how long since it left focus, Bring back to lead and Open the session and Open the ticket behind its ⋯ — and a block in progress whose worker runs keeps Park and Later waiting, since Later holds only work that is not running; the rest of that lane arrives with later slices. The AFK rail reads on while a window is open, and then the band says since when, leads with Back and waits behind its ⋯ on the stories that fill it. Log draws one planning day of the record — today unless an earlier one was asked for, so a long history ships one day —: its lines `time · what` oldest first, today's count, the filters across the top, the days either side one press away, and each line's ⋯ opening what it refers to where it still stands on today's page, waiting with the reason where it does not. Imports afk, block, focus, log, names, presentation, repository, start, undo, wrap-up; types from later, lib/published-items, memory, north, settings, time.

import { doubledFrom, isAfkOn } from "./afk"
import { blockStateOf, blockWordsOf, type BlockStateWord, chipsOf, isNameDone, overlaps, projectChipOf, titleOf, type Block, type BlockName } from "./block"
import { focusOf, isBackBurner, type FocusStamp } from "./focus"
import type { LaterRow } from "./later"
import type { Item, Items } from "./lib/published-items"
import { logPageOf, northKeyOf, type LogLine } from "./log"
import type { State } from "./memory"
import { latestName, linkOf } from "./names"
import type { North } from "./north"
import { blockTitleOf, hasTicket, type NorthProposal, type SuggestedTicket } from "./proposal"
import { isResolved, workspaceOf, type DayRepositories } from "./repository"
import { isStarting, startOf, type WorkerStart } from "./start"
import { BACK_PRESS, LOG_FILTERS, NO_CORNER, NOT_DOUBLED, OPEN_REPORT, type DayDrawLike, type DrawnBlock, type DrawnCorner, type DrawnDoubled, type DrawnLater, type DrawnLog, type DrawnLogLine, type DrawnLogStep, type DrawnMenuItem, type DrawnName, type DrawnNorth, type DrawnPress, type DrawnProposal, type DrawnTicket, NO_DRAWN_TICKET, type DrawnWorker, type DrawnWrapUp, type LogFilter } from "./presentation"
import type { WorkingHours } from "./settings"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"
import { PAST, type Direction, type Last } from "./undo"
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


const refusedOn = (last: Last, id: string): boolean => last.isRefused && last.ids.includes(id)

const PARK: DrawnPress = { action: "park", label: "Park", icon: "square" }
const NEEDS_REPOSITORY = "Start needs a repository"
const STARTING = "Starting…"
const START: DrawnPress = { action: "start", label: "Start", icon: "bolt" }
const START_NEEDS_REPOSITORY: DrawnPress = { ...START, reason: `${NEEDS_REPOSITORY}.` }
const PLAN: DrawnPress = { action: "plan", label: "Plan", icon: "clock" }
const LATER_ITEM: DrawnMenuItem = { label: "Later", action: "later" }
const HAS_A_WORKER = "It has a worker: Later holds only work that is not running."
const PARK_HAS_A_WORKER: DrawnPress = { ...PARK, reason: HAS_A_WORKER }
const LATER_HAS_A_WORKER: DrawnMenuItem = { ...LATER_ITEM, reason: HAS_A_WORKER }
const BRING_BACK: DrawnPress = { action: "bringBack", label: "Bring back", icon: "arrow_ur" }
const OPEN_SESSION_ITEM: DrawnMenuItem = { label: "Open the session", action: "openSession", reason: "The session opens once Workers' roster lists the worker (B2)." }
const REPLAN_ITEM: DrawnMenuItem = { label: "Re-plan", action: "replan", reason: "Re-planning by keyboard is not built: a drag on the block moves it, a drag on its edge resizes it." }
const DELEGATE_ITEM: DrawnMenuItem = { label: "Delegate to a worker", action: "delegate" }
const PLAN_WITH_WORKER_ITEM: DrawnMenuItem = { label: "Plan with a worker", action: "planWithWorker" }
const CALENDAR_ITEM: DrawnMenuItem = { label: "Open in Calendar", action: "openCalendar", reason: "The calendar is not built yet (slice 3)." }
const PARK_ITEM: DrawnMenuItem = { label: "Park", action: "park" }
const FILE_ITEM: DrawnMenuItem = { label: "File as a ticket", action: "file" }
const DROP_ITEM: DrawnMenuItem = { label: "Drop", action: "drop", danger: true }

/** The lead is what the block is for now: Park while Brian is in it, Start before he is; nothing once it ended or is done. */
const BLOCK_PRESS: Record<BlockStateWord, DrawnPress | null> = { "In progress": PARK, "Not started": START, Ended: null, Done: null }

const openTicketOf = (link: string): DrawnMenuItem[] => (link === "" ? [] : [{ label: "Open the ticket", action: "openTicket", href: link }])

const ATTACH = { label: "Attach a repository", action: "attach" }

/** Attaching a repository by hand, chosen in place from the ones Workers manages; with none managed, disabled saying so. */
const attachItemOf = (repositories: DayRepositories): DrawnMenuItem => {
  const names = Object.keys(repositories.catalog)
  if (names.length === 0) return { ...ATTACH, reason: "Workers manages no repository to attach." }
  return { ...ATTACH, choice: { field: "repository", options: names.map((name) => ({ value: name, label: name })) } }
}

/** The audit's order: the acts — Later waiting while the block has a worker, attaching a repository beside Delegate while the block resolves none — then what reads the block, then Drop. */
const blockMenuOf = (link: string, later: DrawnMenuItem, delegate: DrawnMenuItem, attach: DrawnMenuItem[]): DrawnMenuItem[] => [later, REPLAN_ITEM, delegate, ...attach, ...openTicketOf(link), CALENDAR_ITEM, DROP_ITEM]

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

const blockDrawn = (clock: PlanningClock, now: Instant, items: Items, state: State, repositories: DayRepositories) => (block: Block): DrawnBlock => {
  const named = { ...block, name: latestName(block.name, items) }
  const word = blockStateOf(named, now).word
  const isUnplaced = !isResolved(workspaceOf(named, items, repositories))
  const needsRepository = isUnplaced && word === "Not started"
  const start = startOf(state.starts, block.id)
  const isOnItsWay = isStarting(start)
  const refusal = refusalFactsOf(start)
  const words = blockWordsOf(named, now, [...(needsRepository ? [NEEDS_REPOSITORY] : []), ...refusal], isOnItsWay ? STARTING : "")
  const last = state.undo.last
  const isRefused = refusedOn(last, block.id)
  const isAttachable = isUnplaced && word !== "Done"
  return {
    ...words,
    headline: isRefused ? `${words.headline} · ${last.reason}` : words.headline,
    headlineTone: isRefused || needsRepository || refusal.length > 0 ? "warn" : "none",
    id: block.id,
    span: { start: block.start, end: block.end },
    spanLabel: `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`,
    word: "",
    age: "",
    press: blockPressOf(word, needsRepository, isOnItsWay),
    menu: blockMenuOf(linkOf(named.name, items), isOnItsWay ? LATER_HAS_A_WORKER : LATER_ITEM, DELEGATE_BY[delegableOf(isOnItsWay, isUnplaced, word)], isAttachable ? [attachItemOf(repositories)] : []),
  }
}

/** A block on the back burner, as the workers' lane draws it at its foot: never on the clock, its live dot, how long since it left focus, Bring back to lead. */
const backBurnerDrawn = (now: Instant, items: Items, state: State) => (stamp: FocusStamp): DrawnWorker[] => {
  const block = state.blocks.find((each) => each.id === stamp.block)
  if (block === undefined) return []
  const name = latestName(block.name, items)
  return [{
    id: block.id,
    title: titleOf(name),
    span: null,
    spanLabel: "",
    state: "working",
    word: "back-burner",
    headline: "",
    headlineTone: "none",
    chips: chipsOf(name),
    age: ageOf(now - stamp.leftFocusAt),
    press: BRING_BACK,
    menu: [OPEN_SESSION_ITEM, ...openTicketOf(linkOf(name, items))],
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

/** Whether the row, planned into today, would place its worker: a row carries no repository of its own, so only its item's can. */
const isPlaced = (row: LaterRow, name: BlockName, items: Items, repositories: DayRepositories): boolean =>
  isResolved(workspaceOf({ id: row.id, name, start: row.at, end: row.at, reason: "", repository: "" }, items, repositories))

/** Park, then Plan with a worker, then filing an idea while it is not already asked, then Open where the source gave a link, then Drop. */
const laterMenuOf = (row: LaterRow, link: string, planWithWorker: DrawnMenuItem): DrawnMenuItem[] => [
  PARK_ITEM,
  planWithWorker,
  ...(row.name.kind === "text" && !row.isFiling ? [FILE_ITEM] : []),
  ...openTicketOf(link),
  DROP_ITEM,
]

const laterDrawn = (clock: PlanningClock, now: Instant, items: Items, repositories: DayRepositories) => (row: LaterRow): DrawnLater => {
  const name = latestName(row.name, items)
  return {
    id: row.id,
    title: titleOf(name),
    span: null,
    spanLabel: "",
    state: isNameDone(name) ? "settled" : "resting",
    word: [...countOf(name), ...parkedWordOf(clock, row, now), ...(row.isFiling ? ["filing"] : [])].join(" · "),
    headline: row.reason,
    headlineTone: row.reason === "" ? "none" : "warn",
    chips: chipsOf(name),
    age: "",
    press: PLAN,
    menu: laterMenuOf(row, linkOf(name, items), PLAN_WITH_WORKER_BY[isPlaced(row, name, items, repositories) ? "placed" : "unplaced"]),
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

const whenOf = (clock: PlanningClock, at: Instant, now: Instant): string => (clock.dayOf(at) === clock.dayOf(now) ? clock.timeOf(at) : clock.dateOf(at))

const agreedLabelOf = (clock: PlanningClock, agreedAt: Instant, now: Instant): string => `agreed ${whenOf(clock, agreedAt, now)}`

const firstAgreed = (north: North): Instant => north.history[0]!.at

const northDrawn = (clock: PlanningClock, now: Instant) => (north: North): DrawnNorth => ({
  scope: north.scope,
  line: north.line,
  agreedLabel: agreedLabelOf(clock, north.agreedAt, now),
  revision: north.revision,
})

const AGREE_PROPOSAL: DrawnPress = { action: "agreeProposal", label: "Agree", icon: "check" }
const EDIT_PROPOSAL: DrawnMenuItem = { label: "Edit", action: "editProposal" }
const FILE_PROPOSAL_TICKET: DrawnMenuItem = { label: "File the ticket", action: "fileProposalTicket" }
const DISMISS_PROPOSAL: DrawnMenuItem = { label: "Dismiss", action: "dismissProposal", danger: true }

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
  return {
    id: proposal.id,
    scope: proposal.scope,
    line: proposal.line,
    facts: [`proposed ${whenOf(clock, proposal.at, now)}`, blockTitleOf(state, proposal)].filter((fact) => fact !== "").join(" · "),
    ticket: isSuggesting ? TICKET_DRAWN[proposal.ticket.filing](proposal.ticket) : NO_DRAWN_TICKET,
    press: AGREE_PROPOSAL,
    menu: [EDIT_PROPOSAL, ...(isSuggesting ? [FILE_ITEM_BY[proposal.ticket.filing](proposal.ticket)] : []), DISMISS_PROPOSAL],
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

const WRAP_UP_PRESS: DrawnPress = { action: "wrapUp", label: "Wrap up", icon: "moon" }
const SKIP_TONIGHT: DrawnMenuItem = { label: "Skip tonight", action: "skipTonight" }
const CHANGE_THE_TIME: DrawnMenuItem = { label: "Change the time", action: "settings" }

const daysWord = (days: number): string => `${days} ${days === 1 ? "day" : "days"}`

/** How many are on the closure list, then each back-burner age on it — the oldest first — with how many share it. */
const closureWordsOf = (state: State, now: Instant): string[] => {
  if (state.closure.length === 0) return []
  const ages = state.closure.map((entry) => Math.floor((now - entry.leftFocusAt) / DAY))
  const byAge = [...new Set(ages)].sort((a, b) => b - a).map((days) => `${ages.filter((age) => age === days).length} on the back burner, ${daysWord(days)}`)
  return [`${state.closure.length} to close`, ...byAge]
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
      press: { ...WRAP_UP_PRESS, reason },
      menu: [{ ...SKIP_TONIGHT, reason }, CHANGE_THE_TIME, OPEN_REPORT],
    }
  }
  const isSkipped = isSkippedOn(state, day)
  return {
    ...placed,
    state: "resting",
    headline: [...(isSkipped ? ["Skipped tonight"] : []), ...closureWordsOf(state, now), "writes the log", ...(evening.isReportWired ? ["writes tonight's report"] : [])].join(" · "),
    press: WRAP_UP_PRESS,
    menu: [isSkipped ? { ...SKIP_TONIGHT, reason: SKIPPED_REASON } : SKIP_TONIGHT, CHANGE_THE_TIME, OPEN_REPORT],
  }
}

const OPEN_REFERS = { label: "Open what it refers to", action: "openRefers" }
const NAMES_NOTHING: DrawnMenuItem = { ...OPEN_REFERS, reason: "This line names nothing to open." }
const GONE: DrawnMenuItem = { ...OPEN_REFERS, reason: "It is no longer in the day or in Later." }
const NORTH_GONE: DrawnMenuItem = { ...OPEN_REFERS, reason: "That north is no longer on the page." }

/** What today's page stands, by id: the blocks drawn on the clock or on the back burner, the rows of Later, the norths by scope. */
type OnThePage = { blocks: ReadonlySet<string>; later: ReadonlySet<string>; norths: ReadonlySet<string> }

const dayLabelOf = (clock: PlanningClock, day: PlanningDay): string => clock.dateOf(clock.boundsOf(day).start)

/** Open what it refers to: where it stands on today's page, or waiting with where it went. */
const openRefersOf = (line: LogLine, state: State, page: OnThePage, clock: PlanningClock): DrawnMenuItem => {
  const { kind, id } = line.refers
  if (kind === "none") return NAMES_NOTHING
  if (kind === "north") return page.norths.has(id) ? { ...OPEN_REFERS, opens: { kind: "north", id } } : NORTH_GONE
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
const logDrawn = (state: State, clock: PlanningClock, now: Instant, asked: PlanningDay | "", page: OnThePage): DrawnLog => {
  const shown = logPageOf(state.log, clock, asked, now)
  const dayLabel = dayLabelOf(clock, shown.day)
  const lines: DrawnLogLine[] = shown.lines.map((line, index) => ({ key: `${line.at}:${index}`, timeLabel: clock.timeOf(line.at), what: line.what, settlement: "", menu: [openRefersOf(line, state, page, clock)] }))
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
  { label: "Show every handover", action: "showHandovers", reason: "Handovers are not built yet (slice 4)." },
  { label: "Show the record", action: "showRecord", reason: "The record of what doubles did is not built yet (slice 4)." },
  { label: "Open the meeting", action: "openMeeting", reason: "No meeting started this: the rail did." },
]

const doubledDrawn = (state: State, clock: PlanningClock): DrawnDoubled => {
  if (!isAfkOn(state.afk)) return NOT_DOUBLED
  const fromLabel = clock.timeOf(doubledFrom(state.afk))
  return { fromLabel, headline: `Doubled from ${fromLabel} · questions go to each worker's double · only Back ends it`, press: BACK_PRESS, menu: DOUBLED_MENU }
}

export const dayDrawOf = (state: State, clock: PlanningClock, hours: WorkingHours, now: Instant, items: Items, repositories: DayRepositories, evening: Evening = { time: hours.to, isReportWired: false }, logDay: PlanningDay | "" = ""): DayDrawLike => {
  const day = clock.dayOf(now)
  const bounds = clock.boundsOf(day)
  const { start, end } = railOf(clock, day, hours)
  const rows = Math.round((end - start) / HOUR)
  const today = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end) && !isBackBurner(focusOf(state.focus, block.id)))
  const burning = state.focus.filter(isBackBurner)
  const page: OnThePage = {
    blocks: new Set([...today.map((block) => block.id), ...burning.map((stamp) => stamp.block)]),
    later: new Set(state.later.map((row) => row.id)),
    norths: new Set(state.norths.map((north) => northKeyOf(north.scope))),
  }
  return {
    day: {
      label: clock.dateOf(now),
      now,
      nowLabel: clock.timeOf(now),
      rail: { start, end, hours: rows },
      hours: Array.from({ length: rows }, (_, index) => clock.timeOf(start + index * HOUR)),
    },
    zone: clock.zone,
    norths: [...state.norths].sort((a, b) => firstAgreed(a) - firstAgreed(b)).map(northDrawn(clock, now)),
    proposals: state.proposals.map(proposalDrawn(clock, now, state)),
    sources: sourcesOf(items, now),
    names: items.items.map(nameDrawn(items.source)),
    afk: isAfkOn(state.afk) ? "on" : "off",
    doubled: doubledDrawn(state, clock),
    blocks: today.map(blockDrawn(clock, now, items, state, repositories)),
    later: state.later.map(laterDrawn(clock, now, items, repositories)),
    workers: burning.flatMap(backBurnerDrawn(now, items, state)),
    wrapUp: wrapUpDrawn(state, clock, now, { start, end }, evening),
    corner: cornerOf(state.undo.last, now),
    log: logDrawn(state, clock, now, logDay, page),
  }
}
