// A pure meeting-start decision. The caller persists the returned state with
// Day's store and applies requestAfkOn through Day's AFK action. No timer here
// can close AFK: only Back can do that.

import type { Instant } from "../time"
import { calendarFreshness, eligibleMeetings, occurrenceKeyOf, type CalendarOccurrence } from "./occurrence"

type PromptIdentity = { key: string; title: string; meetingStart: Instant; openedAt: Instant }
export type PendingMeetingPrompt =
  | (PromptIdentity & { mode: "countdown"; expiresAt: Instant })
  | (PromptIdentity & { mode: "manual" })
export type MeetingPromptState = { consumed: string[]; refused: string[]; pending?: PendingMeetingPrompt }
export const EMPTY_PROMPT_STATE: MeetingPromptState = { consumed: [], refused: [] }

export type MeetingPromptAction =
  | { kind: "tick" }
  | { kind: "not-now" }
  | { kind: "skip"; key: string }
  | { kind: "back" }
  | { kind: "take-over-now"; key?: string }
  /** Only a live timer may send this; an ordinary tick after reconnect may not. */
  | { kind: "expire"; key: string; expiresAt: Instant }

export type MeetingPromptInput = {
  now: Instant
  occurrences: readonly CalendarOccurrence[]
  selectedCalendarIds: readonly string[]
  syncedAt: Instant | null
  afkOn: boolean
  countdownSeconds?: number
  action?: MeetingPromptAction
}

export type MeetingPromptStep = {
  state: MeetingPromptState
  prompt: ((Extract<PendingMeetingPrompt, { mode: "countdown" }> & { remainingSeconds: number }) | (Extract<PendingMeetingPrompt, { mode: "manual" }> & { remainingSeconds: null })) | null
  requestAfkOn?: { occurrence: string; at: Instant; calendarStale: boolean }
}

const withKey = (keys: readonly string[], key: string): string[] => [...new Set([...keys, key])].sort()

export const stepMeetingPrompt = (previous: MeetingPromptState, input: MeetingPromptInput): MeetingPromptStep => {
  const { now, action = { kind: "tick" } } = input
  const countdownSeconds = input.countdownSeconds ?? 18
  if (!Number.isInteger(countdownSeconds) || countdownSeconds < 1) throw new Error("The meeting prompt countdown must be a positive number of seconds.")

  let consumed = previous.consumed
  let refused = previous.refused
  let pending = previous.pending
  const standing = eligibleMeetings(input.occurrences, input.selectedCalendarIds, refused)
  // Presses are observed before the live timer. A cached countdown found after
  // reconnect cannot count as consent merely because its wall time has passed.
  if (action.kind === "skip") {
    if (!standing.some((meeting) => occurrenceKeyOf(meeting) === action.key)) throw new Error("That meeting is no longer on a selected calendar.")
    refused = withKey(refused, action.key)
    if (pending?.key === action.key) pending = undefined
  } else if (action.kind === "not-now" && pending !== undefined) {
    for (const meeting of standing.filter((entry) => entry.start <= now && now < entry.end)) refused = withKey(refused, occurrenceKeyOf(meeting))
    refused = withKey(refused, pending.key)
    pending = undefined
  } else if (action.kind === "back") {
    pending = undefined
  }

  const meetings = eligibleMeetings(input.occurrences, input.selectedCalendarIds, refused)
  const due = meetings.filter((meeting) => meeting.start <= now && !consumed.includes(occurrenceKeyOf(meeting)))
  for (const meeting of due) consumed = withKey(consumed, occurrenceKeyOf(meeting))

  if (input.afkOn || action.kind === "back") return { state: { consumed, refused }, prompt: null }

  // A cancellation, changed eligibility, or move while the prompt is open
  // withdraws its cached consent. The identity stays consumed for this start.
  const cached = pending
  const current = cached === undefined ? undefined : meetings.find((meeting) => occurrenceKeyOf(meeting) === cached.key && meeting.start === cached.meetingStart && now < meeting.end)
  if (pending !== undefined && current === undefined) pending = undefined

  if (action.kind === "take-over-now" && action.key !== undefined) {
    const chosen = meetings.find((meeting) => occurrenceKeyOf(meeting) === action.key && now < meeting.end)
    if (chosen === undefined) throw new Error("That meeting is no longer available for Take over.")
    return {
      state: { consumed: withKey(consumed, action.key), refused }, prompt: null,
      requestAfkOn: { occurrence: action.key, at: now, calendarStale: calendarFreshness(input.syncedAt, now).stale },
    }
  }

  const liveExpiry = pending?.mode === "countdown" && action.kind === "expire" && action.key === pending.key && action.expiresAt === pending.expiresAt && now >= pending.expiresAt
  if (pending !== undefined && (action.kind === "take-over-now" || liveExpiry)) {
    return {
      state: { consumed, refused }, prompt: null,
      requestAfkOn: { occurrence: pending.key, at: now, calendarStale: calendarFreshness(input.syncedAt, now).stale },
    }
  }

  if (pending?.mode === "countdown" && now >= pending.expiresAt) {
    const { key, title, meetingStart, openedAt } = pending
    pending = { key, title, meetingStart, openedAt, mode: "manual" }
  }

  if (pending === undefined) {
    const first = due.find((meeting) => now < meeting.end && !refused.includes(occurrenceKeyOf(meeting)))
    if (first !== undefined) {
      const identity = { key: occurrenceKeyOf(first), title: first.title, meetingStart: first.start, openedAt: now }
      const deadline = first.start + countdownSeconds * 1_000
      pending = now < deadline ? { ...identity, mode: "countdown", expiresAt: deadline } : { ...identity, mode: "manual" }
    }
  }

  return {
    state: { consumed, refused, ...(pending === undefined ? {} : { pending }) },
    prompt: pending === undefined ? null : pending.mode === "manual"
      ? { ...pending, remainingSeconds: null }
      : { ...pending, remainingSeconds: Math.max(0, Math.ceil((pending.expiresAt - now) / 1_000)) },
  }
}
