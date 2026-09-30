// presentation.ts — the one drawn shape the page reads (`DayDrawLike`) — a worker's proposed north among it —, the words on it (the crumb, the lane headers, the legend), and what the shell reads of Day (the subtitle — Night's while it is on —, the icon — the sun, or the moon at night —, Day's entries in the station's one ⋯). Imports page, lib/text; types from ordering and tend/kit. Safe in a view bundle: nothing here reaches node or Tend's values.

import type { ContextMenuEntry, StationPresenter, IconName, LifeState, RailBounds } from "tend/kit"

import type { CalendarScreen } from "./calendar/screen"
import { countWord } from "./lib/text"
import type { Scope } from "./north"
import type { LaneRow } from "./ordering"
import { laneCountsOf } from "./page"

export type Tone = "bad" | "warn" | "ok" | "none"

/** A row's lead press, drawn as a bare glyph: the action it dispatches with the row's id, the word in its tooltip — or, with `reason`, drawn in its place but disabled, the reason naming what is missing. */
export type DrawnPress = { readonly action: string; readonly label: string; readonly icon: IconName; readonly reason?: string }
/** A choice a ⋯ entry makes in place: the input field the value chosen goes under, and the values with the word each wears. */
export type DrawnChoice = { readonly field: string; readonly options: readonly { readonly value: string; readonly label: string }[] }
/** Something on the page a ⋯ entry brings into view: a block in the day or on the back burner, a row of Later, a north by its scope. */
export type DrawnTarget = { readonly kind: "block" | "later" | "north" | "goal" | "report" | "worker"; readonly id: string }
/** One entry of a row's ⋯: an action dispatched with the row's id, or — with `href` — a link opened outside Tend, or — with `choice` — a choice made in place, dispatched with the row's id and the value chosen, or — with `opens` — that thing on the page selected and brought into view, the daemon asked nothing; with `reason`, drawn disabled, the reason naming what is missing. */
export type DrawnMenuItem = { readonly label: string; readonly action: string; readonly danger?: boolean; readonly href?: string; readonly choice?: DrawnChoice; readonly opens?: DrawnTarget; readonly reason?: string }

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

/** A block in Brian's lane, positioned on the clock; its tickets, or a Land block's pull requests, are its children. `needsYou` counts it in the crumb's needs you — a Held land, for now (ruling 3; how needs you is organized is pending, ruling 14). */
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
export type DrawnCorner = { readonly key: string; readonly words: string; readonly reason: string; readonly press: DrawnPress }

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
  readonly state: "answered" | "held" | "declined" | "unverified"
  readonly escalation?: "pending" | "observing" | "sent" | "suppressed" | "answered"
  readonly initialOutcome?: "held" | "declined"
}

export type DrawnCatchUp = {
  readonly waiting: readonly DrawnCatchUpRow[]
  readonly answered: readonly DrawnCatchUpRow[]
  readonly nothingNeeded: number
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
export type DrawnDayProposal = { readonly id: string; readonly title: string; readonly word: string; readonly headline: string; readonly spanLabel: string; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[] }
/** Day's assistant as the page sees it: whether this Day has one, and what it proposed. */
export type DrawnAssistant = { readonly isWired: boolean; readonly proposals: readonly DrawnDayProposal[] }
export const NO_DRAWN_ASSISTANT: DrawnAssistant = { isWired: false, proposals: [] }
export const TAKE_PRESS: DrawnPress = { action: "takeDayProposal", label: "Take", icon: "check" }
export const DROP_PROPOSAL: DrawnMenuItem = { label: "Drop", action: "dropDayProposal", danger: true }

/** A thing on tonight's list: its title, its state word leading the line with why after it, and its ⋯. */
export type DrawnTonight = { readonly id: string; readonly title: string; readonly state: LifeState; readonly headline: string; readonly headlineTone: Tone; readonly menu: readonly DrawnMenuItem[] }
/** Night as the page sees it (slice 8): the rail's side, the hour it ends, what the shell's subtitle says while it is on, tonight's list, and Good night — Wrap up's second pill. */
export type DrawnNight = { readonly mode: "day" | "night"; readonly untilLabel: string; readonly subtitle: string; readonly rows: readonly DrawnTonight[]; readonly goodNight: DrawnPress }
export const NO_DRAWN_NIGHT: DrawnNight = { mode: "day", untilLabel: "", subtitle: "", rows: [], goodNight: { action: "night", label: "Good night", icon: "moon" } }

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
  readonly log: DrawnLog
  /** Absent on a draw from before the assistant (Q1). */
  readonly assistant?: DrawnAssistant
  /** Absent on a draw from before Night (slice 8). */
  readonly night?: DrawnNight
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

/** `Mon 21 Sep · 10:12 · <each source's label> · 2 workers · 1 needs you`, and each lane header's counts. */
export const crumbOf = (draw: DayDrawLike): { readonly crumb: string; readonly lanes: { readonly you: string[]; readonly workers: string[] } } => {
  const counts = laneCountsOf(draw.workers)
  return {
    crumb: [draw.day.label, draw.day.nowLabel, ...draw.sources, ...unlessNone(counts.total, countWord(counts.total, "worker")), ...needYouWord(counts.needYou + draw.proposals.length + draw.goalProposals.length + draw.blocks.filter(isNeeding).length)].join(" · "),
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

export const presentDay: StationPresenter = ({ draw }) => {
  const drawn = dayDrawOf(draw)
  if (drawn === null) return {}
  const night = drawn.night ?? NO_DRAWN_NIGHT
  return { subtitle: subtitleOf(drawn, night), icon: NIGHT_ICON[night.mode], menu: dayMenuOf(drawn.wrapUp.press, (drawn.assistant ?? NO_DRAWN_ASSISTANT).isWired) }
}
