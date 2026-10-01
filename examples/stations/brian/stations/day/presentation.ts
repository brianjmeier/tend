// presentation.ts — the one drawn shape the page reads (`DayDrawLike`) — a worker's proposed north among it —, the words on it (the crumb, the lane headers, the legend), and what the shell reads of Day (the subtitle — Night's while it is on —, the icon — the sun, or the moon at night —, Day's entries in the station's one ⋯, the badge — Needs you's one number — and every row of it as a standing notice). Imports page, lib/text; types from ordering and tend/kit. Safe in a view bundle: nothing here reaches node or Tend's values.

import { NOTICE_HEADLINE_MAX, NOTICES_MAX, type ContextMenuEntry, type StationNotice, type StationPresenter, type IconName, type LifeState, type RailBounds } from "tend/kit"

import type { CalendarScreen } from "./calendar/screen"
import { clip, countWord } from "./lib/text"
import type { Scope } from "./north"
import type { LaneRow } from "./ordering"
import { laneCountsOf } from "./page"
import type { DrawnReach } from "./assistant-reach"

export type Tone = "bad" | "warn" | "ok" | "none"

/** A row's lead press, drawn as a bare glyph: the action it dispatches with the row's id, the word in its tooltip — or, with `reason`, drawn in its place but disabled, the reason naming what is missing. With `elsewhere` it presses another station's action as Brian — its input the row's, its `confirm` field set only after the page asked — and then dispatches `after` here with the row's id. */
export type DrawnPress = { readonly action: string; readonly label: string; readonly icon: IconName; readonly reason?: string; readonly elsewhere?: DrawnElsewhere }
/** Another station's own action, pressed as Brian (ADR 2026-10-01, one action seam): `question` is what the page asks first when the action declares `confirm`. */
export type DrawnElsewhere = { readonly station: string; readonly confirm?: { readonly field: string; readonly question: string }; readonly after?: string }
/** A choice a ⋯ entry makes in place: the input field the value chosen goes under, and the values with the word each wears. */
export type DrawnChoice = { readonly field: string; readonly options: readonly { readonly value: string; readonly label: string }[] }
/** Something on the page a ⋯ entry brings into view: a block in the day or on the back burner, a row of Later, a north by its scope. */
export type DrawnTarget = { readonly kind: "block" | "later" | "north" | "goal" | "report" | "worker" | "proposal" | "goalProposal" | "catchUp" | "lastNight"; readonly id: string }
/** One entry of a row's ⋯: an action dispatched with the row's id — or `subject`'s, when it names another —, or — with `href` — a link opened outside Tend, or — with `choice` — a choice made in place, dispatched with the row's id and the value chosen, or — with `opens` — that thing on the page selected and brought into view, the daemon asked nothing; with `reason`, drawn disabled, the reason naming what is missing. */
export type DrawnMenuItem = { readonly label: string; readonly action: string; readonly danger?: boolean; readonly href?: string; readonly choice?: DrawnChoice; readonly picks?: DrawnPicks; readonly opens?: DrawnTarget; readonly reason?: string; readonly subject?: string; readonly elsewhere?: { readonly station: string; readonly input: Readonly<Record<string, unknown>> } }
/** Several picked in place (DAY-03): the input field the values picked go under, the verb that takes them, and the values with the word each wears. */
export type DrawnPicks = DrawnChoice & { readonly verb: string }

type DrawnRow = {
  readonly id: string
  readonly title: string
  /** The row's span, two instants; null for work never placed on the clock. */
  readonly span: { readonly start: number; readonly end: number } | null
  /** The span as the page prints it, `11:00 – 13:00`, in Day's zone. */
  readonly spanLabel: string
  readonly state: LifeState
  /** The lowercase word beside the title: `needs you`, `back-burner`, `outside`, `flexible`; empty for none. */
  readonly word: string
  /** The second line: `State · fact · fact`. */
  readonly headline: string
  readonly headlineTone: Tone
  readonly chips: readonly string[]
  readonly age: string
  readonly press: DrawnPress | null
  readonly menu: readonly DrawnMenuItem[]
}

/** A block in Brian's lane, positioned on the clock; its tickets, or a Land block's pull requests, are its children. `needsYou` marks a Held land; only a draw from before the Needs you list counts it. */
export type DrawnBlock = DrawnRow & {
  readonly purpose?: "afk"
  readonly needsYou?: boolean
  readonly span: { readonly start: number; readonly end: number }
  readonly children: readonly DrawnChild[]
}
/** A block's child: a ticket of its project, or a member of a Land block's pull requests with its own ⋯. */
export type DrawnChild = { readonly id: string; readonly title: string; readonly state: LifeState; readonly word: string; readonly age: string; readonly menu?: readonly DrawnMenuItem[] }

/** A row of Later: on the radar, not today, never placed on the clock. */
export type DrawnLater = DrawnRow & { readonly span: null }

/** A Worker row: its session opens in the shell, and a block id, when known, nests it under Day's own block instead of drawing that block twice. */
export type DrawnWorker = DrawnRow & Omit<LaneRow, "children"> & {
  readonly sessionId?: string
  readonly blockId?: string
  readonly children: DrawnWorker[]
}

/** An item another station published, as the name field lists it: its kind and opaque id, the key and title it is matched on, and what leads its row — its key, or `Project · <source>`. */
export type DrawnName = { readonly kind: "ticket" | "project"; readonly id: string; readonly key: string; readonly title: string; readonly lead: string }

/** The line in the corner after an act or a step: what it was, with the press that walks the history back from it — or, once a step was refused, the press that tries it again and the reason; `key` tells one act from the next, and is empty when nothing was just done. */
export type DrawnCorner = { readonly key: string; readonly words: string; readonly reason: string; readonly press: DrawnPress; readonly fades?: boolean }

/** The needs-you rulings: an ended land's corner line leaves by itself after this; the row it raised stays in Needs you. */
export const CORNER_FADES_MS = 15_000

export const NO_CORNER: DrawnCorner = { key: "", words: "", reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" } }

/** The Wrap up band across both lanes: the hour from the Wrap up time, whether it stands on the rail (else under it, covering no block), the time it runs at in Day's zone, its dot, its headline, its worded pill — disabled saying why once the day is wrapped up — and its ⋯. */
export type DrawnWrapUp = {
  readonly span: { readonly start: number; readonly end: number }
  readonly isOnRail: boolean
  readonly timeLabel: string
  readonly state: LifeState
  readonly headline: string
  readonly press: DrawnPress
  readonly menu: readonly DrawnMenuItem[]
}

/** The band while AFK is on: its actual open span grows to now; Back is the sole end. Off, there is none. */
export type DrawnDoubled = { readonly title: string; readonly fromLabel: string; readonly span: { readonly start: number; readonly end: number } | null; readonly headline: string; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[] }

export const BACK_PRESS: DrawnPress = { action: "back", label: "Back", icon: "home" }

export const NOT_DOUBLED: DrawnDoubled = { title: "", fromLabel: "", span: null, headline: "", press: BACK_PRESS, menu: [] }

export const LOG_FILTERS = ["all", "answered", "held", "declined", "nothing needed"] as const
export type LogFilter = (typeof LOG_FILTERS)[number]
/** How a double's call settled, the filters a line stands under besides all; empty for the day's own events. */
export type Settlement = Exclude<LogFilter, "all"> | ""

export type DrawnCatchUpRow = {
  readonly id: string
  readonly workerId: string
  readonly workerTitle: string
  readonly timeLabel: string
  readonly ageLabel: string
  readonly question: string
  readonly answer: string
  readonly reason: string
  readonly undo: string
  readonly reading?: string
  readonly reach: "local" | "shared" | "product" | "architecture"
  /** `waiting`: nothing reached the worker — refused by the gate, never sent, or reported by the double with no call to show — so the question is Brian's. */
  readonly state: "answered" | "held" | "declined" | "waiting" | "provisional" | "folded" | "not needed"
  readonly escalation?: "pending" | "observing" | "sent" | "suppressed" | "answered"
  readonly initialOutcome?: "held" | "declined"
  /** The AFK window it was answered in, by its epoch. */
  readonly window?: string
  /** Who else was on it: the double that answered, the gate's checker that judged its call — each a session, when known. */
  readonly doubleId?: string
  readonly checkerId?: string
  /** Every agent on it; Change opens `change`, the worker with the question and the answer quoted and nothing sent. */
  readonly hop?: DrawnHop
  readonly change?: Hop
  /** A ticket the Worker suggested and its double filed: Change asks Backlog to withdraw it by its key, once Backlog printed one. */
  readonly ticket?: { readonly proposalId: string; readonly title: string; readonly key: string }
}

/** An AFK window Catch up holds answers from, by its epoch, with its span in Day's zone. */
export type DrawnCatchUpWindow = { readonly id: string; readonly spanLabel: string; readonly from: number }

export type DrawnCatchUp = {
  readonly waiting: readonly DrawnCatchUpRow[]
  readonly answered: readonly DrawnCatchUpRow[]
  readonly nothingNeeded: number
  /** The windows its answered rows came from, oldest first; absent on a draw from before windows. */
  readonly windows?: readonly DrawnCatchUpWindow[]
}

export const EMPTY_CATCH_UP: DrawnCatchUp = { waiting: [], answered: [], nothingNeeded: 0 }

/** A line of Log: `time · what`, in Day's zone; no lead press — nothing in Log is pending — and a ⋯ that opens what it refers to. */
export type DrawnLogLine = { readonly key: string; readonly timeLabel: string; readonly what: string; readonly settlement: Settlement; readonly menu: readonly DrawnMenuItem[]; readonly reading?: string; readonly checkerReason?: string }
/** A press to another planning day of Log: the day it shows, the word in its tooltip; with `reason`, drawn disabled. */
export type DrawnLogStep = { readonly day: string; readonly label: string; readonly reason?: string }
/** Log, the record: today's count on the plate, one planning day's lines, the filters across the top with what each says when it holds none, and the presses to the days either side. */
export type DrawnLog = {
  readonly count: number
  readonly day: string
  /** `Mon 21 Sep`, in Day's zone. */
  readonly dayLabel: string
  readonly filters: readonly { readonly value: LogFilter; readonly label: string; readonly empty: string }[]
  /** Oldest first. */
  readonly lines: readonly DrawnLogLine[]
  readonly earlier: DrawnLogStep
  readonly later: DrawnLogStep
}

/** A north under the title: its scope, its line, `agreed 09:05` in Day's zone, and the revision an edit builds on. */
export type DrawnNorth = { readonly scope: Scope; readonly line: string; readonly agreedLabel: string; readonly revision: number }
/** An independent Goal: its own id and revision; a repository is optional station, never its key. */
export type DrawnGoal = { readonly id: string; readonly line: string; readonly repository?: string; readonly agreedLabel: string; readonly revision: number }

/** A ticket a proposal suggests: its words and the word beside them — suggested, filing…, filed with its key, or not filed with the reason; none, all empty. */
export type DrawnTicket = { readonly title: string; readonly word: string; readonly tone: Tone }
export const NO_DRAWN_TICKET: DrawnTicket = { title: "", word: "", tone: "none" }
/** A north a worker proposed, under the norths: its scope, its line, when it came and from which block, the ticket it suggests, ✓ to agree and its ⋯ — Edit, filing the ticket, Dismiss. */
export type DrawnProposal = { readonly id: string; readonly scope: Scope; readonly line: string; readonly facts: string; readonly ticket: DrawnTicket; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[]; readonly kind?: "ticket" }

/** A durable Worker Goal proposal. Pending rows retain the Worker intent and source block for an explicit approval decision; approved rows remain until their suggested ticket is filed or dismissed. */
export type DrawnGoalTarget = { readonly kind: "new"; readonly repository?: string } | { readonly kind: "existing"; readonly goalId: string }
export type DrawnGoalProposal =
  | {
      readonly id: string
      readonly status: "pending"
      readonly line: string
      readonly sourceBlock: string
      readonly target: DrawnGoalTarget
      readonly ticket: DrawnTicket | null
    }
  | {
      readonly id: string
      readonly status: "approved"
      readonly line: string
      readonly sourceBlock: string
      readonly attachedToBlock: boolean
      readonly ticket: DrawnTicket
    }

/** A proposal of Day's assistant on the page: its words, the kind word beside them, `span · reason` under them, Take as its lead press — disabled with the reason once what it names is gone — and Drop in its ⋯. */
export type DrawnDayProposal = { readonly id: string; readonly title: string; readonly word: string; readonly headline: string; readonly spanLabel: string; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[]; readonly at?: number; readonly input?: Readonly<Record<string, unknown>> }
/** Day's assistant as the page sees it: whether this Day has one, and what it proposed. */
/** `reach`: what Brian lets the assistant call directly, per station action (DAY-05); absent without an assistant. */
export type DrawnAssistant = { readonly isWired: boolean; readonly proposals: readonly DrawnDayProposal[]; readonly reach?: DrawnReach }
export const NO_DRAWN_ASSISTANT: DrawnAssistant = { isWired: false, proposals: [] }
export const TAKE_PRESS: DrawnPress = { action: "takeDayProposal", label: "Take", icon: "check" }
export const DROP_PROPOSAL: DrawnMenuItem = { label: "Drop", action: "dropDayProposal", danger: true }

/** A thing on tonight's list: its title, its state word leading the line with why after it, and its ⋯. */
export type DrawnTonight = { readonly id: string; readonly title: string; readonly state: LifeState; readonly headline: string; readonly headlineTone: Tone; readonly menu: readonly DrawnMenuItem[] }
/** Night as the page sees it (slice 8): the rail's side, the hour it ends, what the shell's subtitle says while it is on, tonight's list, and Good night — Wrap up's second pill. */
export type DrawnNight = { readonly mode: "day" | "night"; readonly untilLabel: string; readonly subtitle: string; readonly rows: readonly DrawnTonight[]; readonly goodNight: DrawnPress }
export const NO_DRAWN_NIGHT: DrawnNight = { mode: "day", untilLabel: "", subtitle: "", rows: [], goodNight: { action: "night", label: "Good night", icon: "moon" } }

/** Where a hop lands: an agent's session, Day's assistant, a thing on this page, another station's desk, or a page outside Tend. */
export type HopTo =
  | { readonly kind: "session"; readonly sessionId: string }
  /** A double, by the one claim he talks to it about: after Back, opening it re-grants it for that claim alone (needs-you rulings). */
  | { readonly kind: "double"; readonly sessionId: string; readonly claimId: string }
  | { readonly kind: "day" }
  | { readonly kind: "page"; readonly target: DrawnTarget }
  | { readonly kind: "desk"; readonly station: string; readonly desk: string }
  | { readonly kind: "href"; readonly href: string }
  /** Another station's page, by its id (stage.openStation, 2026-10-01). */
  | { readonly kind: "station"; readonly stationId: string }
/** One way to the agent involved (v3 §3): the words on its entry, where it lands, the words its composer opens holding — never sent —, and, for an agent that is gone, why it cannot be opened. */
export type Hop = { readonly label: string; readonly to: HopTo; readonly compose: string; readonly reason?: string }
/** ↗ — the agent whose words are on the row, else the thing — and every other agent involved, Talk to Day last. */
export type DrawnHop = { readonly lead: Hop; readonly others: readonly Hop[] }

/** The station an item comes from, as its group wears it. */
export type DrawnNeedStation = { readonly id: string; readonly title: string; readonly icon: IconName }
/** One thing that needs Brian (needs-you rulings): its stable id, the station it comes from, its words — the state word Capitalised, the reason after it —, when it arose, whether it is new to him and whether someone waits on it; its own lead press and ⋯ dispatched with `target`, `input` riding the lead; the hop to the agent on it; and whether Dismiss and Snooze may take it off the list. */
export type DrawnNeed = {
  readonly id: string
  readonly station: DrawnNeedStation
  readonly title: string
  readonly word: string
  readonly headline: string
  readonly age: string
  readonly at: number
  readonly isNew: boolean
  readonly isBlocked: boolean
  readonly target: string
  readonly lead: DrawnPress | null
  readonly input?: Readonly<Record<string, unknown>>
  readonly menu: readonly DrawnMenuItem[]
  readonly opens?: DrawnTarget
  readonly hop: DrawnHop
  readonly canDismiss: boolean
  readonly canSnooze: boolean
  /** How its notice stands in the shell: `needs` until pressed, `info` fading — a Landed land. */
  readonly severity: "needs" | "info"
  /** A row that raises no notice: any row while Night is on, or raised during it (Night is configuration, 2026-10-01). */
  readonly isQuiet?: boolean
}
export type DrawnNeedGroup = { readonly station: DrawnNeedStation; readonly rows: readonly DrawnNeed[]; readonly newCount: number }
/** Needs you: the one number, how many are new, and the groups in the order the rulings set. */
export type DrawnNeedsYou = { readonly total: number; readonly newCount: number; readonly groups: readonly DrawnNeedGroup[] }
export const NO_NEEDS: DrawnNeedsYou = { total: 0, newCount: 0, groups: [] }
/** The two fixed snoozes (needs-you rulings): an hour from now, or tomorrow at 08:00 in Day's zone; never on a row someone waits on. */
export const SNOOZES = ["hour", "morning"] as const
export type SnoozeFor = (typeof SNOOZES)[number]
export const SNOOZE_WORDS: Readonly<Record<SnoozeFor, string>> = { hour: "Snooze · 1h", morning: "Snooze · tomorrow 08:00" }
/** A station group shows this many rows before `+ N more` (v2). */
export const NEEDS_FOLD_AT = 6
/** A recurring meeting Brian set to be read every time (DAY-04), with Ask first. */
export type DrawnAutomaticMeeting = { readonly series: string; readonly title: string; readonly press: DrawnPress }
/** The meetings Day reads by itself, in Day's settings. */
export type DrawnMeetings = { readonly automatic: readonly DrawnAutomaticMeeting[] }

/** Something he should know as it happens, and nothing to do: a notice that fades, and a Log line. */
export type DrawnKnow = { readonly id: string; readonly headline: string; readonly at: number; readonly sessionId?: string }

export type DayDrawLike = {
  readonly day: {
    /** `Mon 21 Sep`, in Day's zone. */
    readonly label: string
    readonly now: number
    readonly nowLabel: string
    readonly rail: RailBounds
    /** One label per hour row, top to bottom. */
    readonly hours: readonly string[]
  }
  readonly zone: string
  readonly calendar: CalendarScreen
  readonly calendarMode: "read-only" | "read-write"
  readonly retiredCalendarWrites: number
  /** An optional authored connection's name. It is presentation, not auth state. */
  readonly calendarConnection?: string | null
  /** Workers' managed repository names, offered as optional Goal station. */
  readonly repositories: readonly string[]
  /** Independent Goals; any number may share one repository. */
  readonly goals: readonly DrawnGoal[]
  /** One per scope, in the order each was first agreed. */
  readonly norths: readonly DrawnNorth[]
  /** The norths workers proposed, in the order they came. */
  readonly proposals: readonly DrawnProposal[]
  /** Durable Worker Goal proposals, pending approval or approved with a ticket to resolve. */
  readonly goalProposals: readonly DrawnGoalProposal[]
  /** Each source by the label it published, its age once it is old. */
  readonly sources: readonly string[]
  /** What a block, or a project's north, can be named by: every item published, in the published order. */
  readonly names: readonly DrawnName[]
  readonly afk: "off" | "on"
  readonly doubled: DrawnDoubled
  readonly catchUp: DrawnCatchUp
  readonly blocks: readonly DrawnBlock[]
  /** Later, in the order each row came. */
  readonly later: readonly DrawnLater[]
  readonly workers: readonly DrawnWorker[]
  readonly wrapUp: DrawnWrapUp
  readonly corner: DrawnCorner
  /** What the page asks before the next undo — one that stops a retrospective's run (Brian, 2026-10-01) —; empty, or absent on a draw from before, when undo asks nothing. */
  readonly undoAsks?: string
  readonly log: DrawnLog
  /** Absent on a draw from before the assistant (Q1). */
  readonly assistant?: DrawnAssistant
  /** Absent on a draw from before Night (slice 8). */
  readonly night?: DrawnNight
  /** Absent on a draw from before the Needs you list. */
  readonly needsYou?: DrawnNeedsYou
  /** DAY-04: the meetings Day reads by itself; absent on a draw from before. */
  readonly meetings?: DrawnMeetings
  readonly knows?: readonly DrawnKnow[]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/** Whether a station's draw is Day's. */
export const dayDrawOf = (draw: unknown): DayDrawLike | null => {
  if (!isRecord(draw) || !isRecord(draw.day) || !Array.isArray(draw.norths) || !Array.isArray(draw.blocks) || !Array.isArray(draw.workers)) return null
  return draw as DayDrawLike
}

export const LEGEND = "↑↓ move · ↵ open ⌥↵ open beside · double-click a block: Open its workers · ⌘Z undo ⌘⇧Z redo · P park · L later · T take over · ⌘⇧W wrap up"

export const AFK_MODES: readonly { readonly value: "off" | "on"; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]

export const NIGHT_MODES: readonly { readonly value: DrawnNight["mode"]; readonly label: string }[] = [{ value: "day", label: "Day" }, { value: "night", label: "Night" }]

/** The words a count earns, none when it is zero. */
const unlessNone = (count: number, words: string): string[] => (count === 0 ? [] : [words])
const needYouWord = (count: number): string[] => unlessNone(count, countWord(count, "needs you", "need you"))

/** The lane headers' counts, apart: the total, then each non-zero count in the comparator's order. */
const workersHeaderOf = (workers: readonly DrawnWorker[]): string[] => {
  const counts = laneCountsOf(workers)
  return [String(counts.total), ...needYouWord(counts.needYou), ...unlessNone(counts.working, `${counts.working} working`), ...unlessNone(counts.backBurner, `${counts.backBurner} back-burner`), ...unlessNone(counts.outside, `${counts.outside} outside`)]
}

const isNeeding = (block: DrawnBlock): boolean => block.needsYou === true

/** The one number (needs-you rulings): the Needs you list's total — the crumb, the Today lane, ⌘K and the sidebar badge all read it; a draw from before the list counts as it did. */
export const needsCountOf = (draw: DayDrawLike): number =>
  draw.needsYou === undefined ? laneCountsOf(draw.workers).needYou + draw.proposals.length + draw.goalProposals.length + draw.blocks.filter(isNeeding).length : draw.needsYou.total

/** `Mon 21 Sep · 10:12 · <each source's label> · 2 workers · 1 needs you`, and each lane header's counts. */
export const crumbOf = (draw: DayDrawLike): { readonly crumb: string; readonly lanes: { readonly you: string[]; readonly workers: string[] } } => {
  const counts = laneCountsOf(draw.workers)
  return {
    crumb: [draw.day.label, draw.day.nowLabel, ...draw.sources, ...unlessNone(counts.total, countWord(counts.total, "worker")), ...needYouWord(needsCountOf(draw))].join(" · "),
    lanes: { you: [String(draw.blocks.length)], workers: workersHeaderOf(draw.workers) },
  }
}

export const OPEN_REPORT: DrawnMenuItem = { label: "Open last night's report", action: "openReport", reason: "Open reports from Log; a direct last-night shortcut is not built yet." }

/** What Day's entries in the station's one ⋯ ask the view to open (q41, q42); the assistant opens beside the page. */
export const DAY_OPENS = { calendars: "calendars", settings: "settings", assistant: "assistant", planWithDay: "planWithDay" } as const

/** Day's entries in the station's one ⋯ (q41): talking to the assistant first where this Day has one — Talk to Day, and Plan with Day in Re-cut's old place —, then what Day does — Wrap up now, shut with the band press's reason once it would not run (ruling 8) —, then what it reads, opened in place. Last night's report stands nowhere until built (q43). */
export const dayMenuOf = (wrapUp: DrawnPress, hasAssistant = false): ContextMenuEntry[] => [
  ...(hasAssistant ? [
    { id: "assistant", label: "Talk to Day", opens: DAY_OPENS.assistant, group: "assistant" },
    { id: "planWithDay", label: "Plan with Day", opens: DAY_OPENS.planWithDay, group: "assistant" },
  ] : []),
  { id: "wrapUp", label: "Wrap up now", action: wrapUp.action, group: "acts", ...(wrapUp.reason === undefined ? {} : { disabled: { reason: wrapUp.reason } }) },
  { id: "calendars", label: "Calendars", opens: DAY_OPENS.calendars, group: "reads" },
  { id: "settings", label: "Settings", opens: DAY_OPENS.settings, group: "reads" },
]

/* Q10: Day wears the sun, and the moon while Night is on. */
export const NIGHT_ICON: Readonly<Record<DrawnNight["mode"], IconName>> = { day: "sun", night: "moon" }

const subtitleOf = (drawn: DayDrawLike, night: DrawnNight): string => (night.mode === "night" ? night.subtitle : crumbOf(drawn).crumb)

const noticeHeadlineOf = (need: DrawnNeed): string => clip([need.station.title, need.title, need.word].filter(isWrittenWord).join(" · "), NOTICE_HEADLINE_MAX)

const isWrittenWord = (words: string): boolean => words !== ""

const opensOf = (hop: Hop): Pick<StationNotice, "opens"> => (hop.to.kind === "session" && hop.reason === undefined ? { opens: { sessionId: hop.to.sessionId } } : {})

const needNoticeOf = (need: DrawnNeed): StationNotice => ({ id: need.id, headline: noticeHeadlineOf(need), severity: need.severity, ...opensOf(need.hop.lead) })

const knowNoticeOf = (know: DrawnKnow): StationNotice => ({ id: know.id, headline: clip(know.headline, NOTICE_HEADLINE_MAX), severity: "info", ...(know.sessionId === undefined ? {} : { opens: { sessionId: know.sessionId } }) })

/** Every row of Needs you as a standing notice — its own severity —, then what he should know, newest first; as many as a presentation may stand. */
export const noticesOf = (drawn: DayDrawLike): StationNotice[] => {
  const rows = (drawn.needsYou ?? NO_NEEDS).groups.flatMap((group) => group.rows).filter((row) => row.isQuiet !== true)
  const knows = [...(drawn.knows ?? [])].sort((left, right) => right.at - left.at)
  return [...rows.map(needNoticeOf), ...knows.map(knowNoticeOf)].slice(0, NOTICES_MAX)
}

export const presentDay: StationPresenter = ({ draw }) => {
  const drawn = dayDrawOf(draw)
  if (drawn === null) return {}
  const night = drawn.night ?? NO_DRAWN_NIGHT
  return { subtitle: subtitleOf(drawn, night), icon: NIGHT_ICON[night.mode], menu: dayMenuOf(drawn.wrapUp.press, (drawn.assistant ?? NO_DRAWN_ASSISTANT).isWired), count: needsCountOf(drawn), notices: noticesOf(drawn) }
}
