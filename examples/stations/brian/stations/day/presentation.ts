
import { NOTICE_HEADLINE_MAX, NOTICES_MAX, type ContextMenuEntry, type StationNotice, type StationPresenter, type IconName, type LifeState, type RailBounds } from "tend/kit"

import type { CalendarScreen } from "./calendar/screen"
import { clip, countWord } from "./lib/text"
import type { Scope } from "./north"
import type { LaneRow } from "./ordering"
import { laneCountsOf } from "./page"
import type { DrawnReach } from "./assistant-reach"

export type Tone = "bad" | "warn" | "ok" | "none"

export type DrawnPress = { readonly action: string; readonly label: string; readonly icon: IconName; readonly reason?: string; readonly elsewhere?: DrawnElsewhere }
export type DrawnElsewhere = { readonly station: string; readonly confirm?: { readonly field: string; readonly question: string }; readonly after?: string }
export type DrawnChoice = { readonly field: string; readonly options: readonly { readonly value: string; readonly label: string }[] }
export type DrawnTarget = { readonly kind: "block" | "later" | "north" | "goal" | "report" | "worker" | "proposal" | "goalProposal" | "catchUp" | "lastNight"; readonly id: string }
export type DrawnMenuItem = { readonly label: string; readonly action: string; readonly danger?: boolean; readonly href?: string; readonly choice?: DrawnChoice; readonly picks?: DrawnPicks; readonly opens?: DrawnTarget; readonly reason?: string; readonly subject?: string; readonly elsewhere?: { readonly station: string; readonly input: Readonly<Record<string, unknown>> } }
export type DrawnPicks = DrawnChoice & { readonly verb: string }

type DrawnRow = {
  readonly id: string
  readonly title: string
  readonly span: { readonly start: number; readonly end: number } | null
  readonly spanLabel: string
  readonly state: LifeState
  readonly word: string
  readonly headline: string
  readonly headlineTone: Tone
  readonly chips: readonly string[]
  readonly age: string
  readonly press: DrawnPress | null
  readonly menu: readonly DrawnMenuItem[]
}

export type DrawnBlock = DrawnRow & {
  readonly purpose?: "afk"
  readonly needsYou?: boolean
  readonly span: { readonly start: number; readonly end: number }
  readonly children: readonly DrawnChild[]
}
export type DrawnChild = { readonly id: string; readonly title: string; readonly state: LifeState; readonly word: string; readonly age: string; readonly menu?: readonly DrawnMenuItem[] }

export type DrawnLater = DrawnRow & { readonly span: null }

export type DrawnWorker = DrawnRow & Omit<LaneRow, "children"> & {
  readonly sessionId?: string
  readonly blockId?: string
  readonly children: DrawnWorker[]
}

export type DrawnName = { readonly kind: "ticket" | "project"; readonly id: string; readonly key: string; readonly title: string; readonly lead: string }

export type DrawnCorner = { readonly key: string; readonly words: string; readonly reason: string; readonly press: DrawnPress; readonly fades?: boolean }

export const CORNER_FADES_MS = 15_000

export const NO_CORNER: DrawnCorner = { key: "", words: "", reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" } }

export type DrawnWrapUp = {
  readonly span: { readonly start: number; readonly end: number }
  readonly isOnRail: boolean
  readonly timeLabel: string
  readonly state: LifeState
  readonly headline: string
  readonly press: DrawnPress
  readonly menu: readonly DrawnMenuItem[]
}

export type DrawnDoubled = { readonly title: string; readonly fromLabel: string; readonly span: { readonly start: number; readonly end: number } | null; readonly headline: string; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[] }

export const BACK_PRESS: DrawnPress = { action: "back", label: "Back", icon: "home" }

export const NOT_DOUBLED: DrawnDoubled = { title: "", fromLabel: "", span: null, headline: "", press: BACK_PRESS, menu: [] }

export const LOG_FILTERS = ["all", "answered", "held", "declined", "nothing needed"] as const
export type LogFilter = (typeof LOG_FILTERS)[number]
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
  readonly state: "answered" | "held" | "declined" | "waiting" | "provisional" | "folded" | "not needed"
  readonly escalation?: "pending" | "observing" | "sent" | "suppressed" | "answered"
  readonly initialOutcome?: "held" | "declined"
  readonly window?: string
  readonly doubleId?: string
  readonly checkerId?: string
  readonly hop?: DrawnHop
  readonly change?: Hop
  readonly ticket?: { readonly proposalId: string; readonly title: string; readonly key: string }
}

export type DrawnCatchUpWindow = { readonly id: string; readonly spanLabel: string; readonly from: number }

export type DrawnCatchUp = {
  readonly waiting: readonly DrawnCatchUpRow[]
  readonly answered: readonly DrawnCatchUpRow[]
  readonly nothingNeeded: number
  readonly windows?: readonly DrawnCatchUpWindow[]
}

export const EMPTY_CATCH_UP: DrawnCatchUp = { waiting: [], answered: [], nothingNeeded: 0 }

export type DrawnLogLine = { readonly key: string; readonly timeLabel: string; readonly what: string; readonly settlement: Settlement; readonly menu: readonly DrawnMenuItem[]; readonly reading?: string; readonly checkerReason?: string }
export type DrawnLogStep = { readonly day: string; readonly label: string; readonly reason?: string }
export type DrawnLog = {
  readonly count: number
  readonly day: string
  readonly dayLabel: string
  readonly filters: readonly { readonly value: LogFilter; readonly label: string; readonly empty: string }[]
  readonly lines: readonly DrawnLogLine[]
  readonly earlier: DrawnLogStep
  readonly later: DrawnLogStep
}

export type DrawnNorth = { readonly scope: Scope; readonly line: string; readonly agreedLabel: string; readonly revision: number }
export type DrawnGoal = { readonly id: string; readonly line: string; readonly repository?: string; readonly agreedLabel: string; readonly revision: number }

export type DrawnTicket = { readonly title: string; readonly word: string; readonly tone: Tone }
export const NO_DRAWN_TICKET: DrawnTicket = { title: "", word: "", tone: "none" }
export type DrawnProposal = { readonly id: string; readonly scope: Scope; readonly line: string; readonly facts: string; readonly ticket: DrawnTicket; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[]; readonly kind?: "ticket" }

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

export type DrawnDayProposal = { readonly id: string; readonly title: string; readonly word: string; readonly headline: string; readonly span: { readonly start: number; readonly end: number } | null; readonly spanLabel: string; readonly press: DrawnPress; readonly menu: readonly DrawnMenuItem[]; readonly at?: number; readonly input?: Readonly<Record<string, unknown>> }
export type DrawnAssistant = { readonly isWired: boolean; readonly proposals: readonly DrawnDayProposal[]; readonly reach?: DrawnReach }
export const NO_DRAWN_ASSISTANT: DrawnAssistant = { isWired: false, proposals: [] }
export const TAKE_PRESS: DrawnPress = { action: "takeDayProposal", label: "Take", icon: "check" }
export const DROP_PROPOSAL: DrawnMenuItem = { label: "Drop", action: "dropDayProposal", danger: true }

export type DrawnTonight = { readonly id: string; readonly title: string; readonly state: LifeState; readonly headline: string; readonly headlineTone: Tone; readonly menu: readonly DrawnMenuItem[] }
export type DrawnNight = { readonly mode: "day" | "night"; readonly untilLabel: string; readonly subtitle: string; readonly rows: readonly DrawnTonight[]; readonly goodNight: DrawnPress }
export const NO_DRAWN_NIGHT: DrawnNight = { mode: "day", untilLabel: "", subtitle: "", rows: [], goodNight: { action: "night", label: "Good night", icon: "moon" } }

export type HopTo =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "double"; readonly sessionId: string; readonly claimId: string }
  | { readonly kind: "day" }
  | { readonly kind: "page"; readonly target: DrawnTarget }
  | { readonly kind: "desk"; readonly station: string; readonly desk: string }
  | { readonly kind: "href"; readonly href: string }
  | { readonly kind: "station"; readonly stationId: string }
export type Hop = { readonly label: string; readonly to: HopTo; readonly compose: string; readonly reason?: string }
export type DrawnHop = { readonly lead: Hop; readonly others: readonly Hop[] }

export type DrawnNeedStation = { readonly id: string; readonly title: string; readonly icon: IconName }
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
  readonly severity: "needs" | "info"
  readonly isQuiet?: boolean
}
export type DrawnNeedGroup = { readonly station: DrawnNeedStation; readonly rows: readonly DrawnNeed[]; readonly newCount: number }
export type DrawnNeedsYou = { readonly total: number; readonly newCount: number; readonly groups: readonly DrawnNeedGroup[] }
export const NO_NEEDS: DrawnNeedsYou = { total: 0, newCount: 0, groups: [] }
export const SNOOZES = ["hour", "morning"] as const
export type SnoozeFor = (typeof SNOOZES)[number]
export const SNOOZE_WORDS: Readonly<Record<SnoozeFor, string>> = { hour: "Snooze · 1h", morning: "Snooze · tomorrow 08:00" }
export const NEEDS_FOLD_AT = 6
export type DrawnAutomaticMeeting = { readonly series: string; readonly title: string; readonly press: DrawnPress }
export type DrawnMeetings = { readonly automatic: readonly DrawnAutomaticMeeting[] }

export type DrawnKnow = { readonly id: string; readonly headline: string; readonly at: number; readonly sessionId?: string }

export type DayDrawLike = {
  readonly day: {
    readonly label: string
    readonly now: number
    readonly nowLabel: string
    readonly rail: RailBounds
    readonly firstHourAt: number
    readonly hours: readonly string[]
  }
  readonly zone: string
  readonly calendar: CalendarScreen
  readonly calendarMode: "read-only" | "read-write"
  readonly retiredCalendarWrites: number
  readonly calendarConnection?: string | null
  readonly calendarAuthorizationMode?: "poll" | "paste" | null
  readonly repositories: readonly string[]
  readonly goals: readonly DrawnGoal[]
  readonly norths: readonly DrawnNorth[]
  readonly proposals: readonly DrawnProposal[]
  readonly goalProposals: readonly DrawnGoalProposal[]
  readonly sources: readonly string[]
  readonly names: readonly DrawnName[]
  readonly afk: "off" | "on"
  readonly doubled: DrawnDoubled
  readonly catchUp: DrawnCatchUp
  readonly blocks: readonly DrawnBlock[]
  readonly later: readonly DrawnLater[]
  readonly workers: readonly DrawnWorker[]
  readonly wrapUp: DrawnWrapUp
  readonly corner: DrawnCorner
  readonly undoAsks?: string
  readonly log: DrawnLog
  readonly assistant?: DrawnAssistant
  readonly night?: DrawnNight
  readonly needsYou?: DrawnNeedsYou
  readonly meetings?: DrawnMeetings
  readonly knows?: readonly DrawnKnow[]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

export const dayDrawOf = (draw: unknown): DayDrawLike | null => {
  if (!isRecord(draw) || !isRecord(draw.day) || !Array.isArray(draw.norths) || !Array.isArray(draw.blocks) || !Array.isArray(draw.workers)) return null
  return draw as DayDrawLike
}

export const AFK_MODES: readonly { readonly value: "off" | "on"; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]

export const NIGHT_MODES: readonly { readonly value: DrawnNight["mode"]; readonly label: string }[] = [{ value: "day", label: "Day" }, { value: "night", label: "Night" }]

const unlessNone = (count: number, words: string): string[] => (count === 0 ? [] : [words])
const needYouWord = (count: number): string[] => unlessNone(count, countWord(count, "needs you", "need you"))

const workersHeaderOf = (workers: readonly DrawnWorker[]): string[] => {
  const counts = laneCountsOf(workers)
  return [String(counts.total), ...needYouWord(counts.needYou), ...unlessNone(counts.working, `${counts.working} working`), ...unlessNone(counts.backBurner, `${counts.backBurner} back-burner`), ...unlessNone(counts.outside, `${counts.outside} outside`)]
}

const isNeeding = (block: DrawnBlock): boolean => block.needsYou === true

export const needsCountOf = (draw: DayDrawLike): number =>
  draw.needsYou === undefined ? laneCountsOf(draw.workers).needYou + draw.proposals.length + draw.goalProposals.length + draw.blocks.filter(isNeeding).length : draw.needsYou.total

export const crumbOf = (draw: DayDrawLike): { readonly crumb: string; readonly lanes: { readonly you: string[]; readonly workers: string[] } } => {
  const counts = laneCountsOf(draw.workers)
  return {
    crumb: [draw.day.label, draw.day.nowLabel, ...draw.sources, ...unlessNone(counts.total, countWord(counts.total, "worker"))].join(" · "),
    lanes: { you: [String(draw.blocks.length)], workers: workersHeaderOf(draw.workers) },
  }
}

export const OPEN_REPORT: DrawnMenuItem = { label: "Open last night's report", action: "openReport", reason: "Open reports from Log; a direct last-night shortcut is not built yet." }

/** What Day's entries in the station's one ⋯ — and Settings › Stations › Day — ask the view to open (q41, q42); the assistant opens in a normal session tab, `calendars` is Day's settings opened at its calendars. */
export const DAY_OPENS = { calendars: "calendars", settings: "settings", assistant: "assistant", planning: "review-planning", catchup: "review-catchup", wrapup: "review-wrapup" } as const

/** Day's entries in the station's one ⋯ (q41): Talk to Day first where this Day has one — the one way in to the assistant; planning is the first words its composer offers (DAY-09) —, then an explicit wrap-up review when an assistant is configured, or the existing bounded wrap-up action otherwise, then Settings, which holds the calendars too. Last night's report stands nowhere until built (q43). */
export const dayMenuOf = (wrapUp: DrawnPress, hasAssistant = false): ContextMenuEntry[] => [
  ...(hasAssistant ? [{ id: "assistant", label: "Talk to Day", opens: DAY_OPENS.assistant, group: "assistant" }] : []),
  hasAssistant
    ? { id: "wrapUp", label: "Wrap up together", opens: DAY_OPENS.wrapup, group: "acts" }
    : { id: "wrapUp", label: "Wrap up now", action: wrapUp.action, group: "acts", ...(wrapUp.reason === undefined ? {} : { disabled: { reason: wrapUp.reason } }) },
  { id: "settings", label: "Settings", opens: DAY_OPENS.settings, group: "reads" },
]

export const NIGHT_ICON: Readonly<Record<DrawnNight["mode"], IconName>> = { day: "sun", night: "moon" }

const subtitleOf = (drawn: DayDrawLike, night: DrawnNight): string => (night.mode === "night" ? night.subtitle : crumbOf(drawn).crumb)

const noticeHeadlineOf = (need: DrawnNeed): string => clip([need.station.title, need.title, need.word].filter(isWrittenWord).join(" · "), NOTICE_HEADLINE_MAX)

const isWrittenWord = (words: string): boolean => words !== ""

const opensOf = (hop: Hop): Pick<StationNotice, "opens"> => (hop.to.kind === "session" && hop.reason === undefined ? { opens: { sessionId: hop.to.sessionId } } : {})

const needNoticeOf = (need: DrawnNeed): StationNotice => ({ id: need.id, headline: noticeHeadlineOf(need), severity: need.severity, ...opensOf(need.hop.lead) })

const knowNoticeOf = (know: DrawnKnow): StationNotice => ({ id: know.id, headline: clip(know.headline, NOTICE_HEADLINE_MAX), severity: "info", ...(know.sessionId === undefined ? {} : { opens: { sessionId: know.sessionId } }) })

export const noticesOf = (drawn: DayDrawLike): StationNotice[] => {
  const rows = (drawn.needsYou ?? NO_NEEDS).groups.flatMap((group) => group.rows).filter((row) => row.isQuiet !== true)
  const knows = [...(drawn.knows ?? [])].sort((left, right) => right.at - left.at)
  return [...rows.map(needNoticeOf), ...knows.map(knowNoticeOf)].slice(0, NOTICES_MAX)
}

export const presentDay: StationPresenter = ({ draw }) => {
  const drawn = dayDrawOf(draw)
  if (drawn === null) return {}
  const night = drawn.night ?? NO_DRAWN_NIGHT
  return { subtitle: subtitleOf(drawn, night), icon: NIGHT_ICON[night.mode], menu: dayMenuOf(drawn.wrapUp.press, (drawn.assistant ?? NO_DRAWN_ASSISTANT).isWired), configure: { opens: DAY_OPENS.calendars }, count: needsCountOf(drawn), notices: noticesOf(drawn) }
}
