// meeting-transcripts.ts — DAY-04 on Day's side (Brian's flow, 2026-10-01). A meeting on Day's calendar that ended is a suggestion in Needs you — "Check the transcript of <meeting>?" —, never a start. On his yes Day asks Workers (`delegate`) for a reader of its own: a conversation briefed with the shared brief (lib/meeting-transcript.ts) that finds the Fireflies transcript, waits for it with a monitor, and proposes what to do with each action point through Day's own proposals, which Brian takes. Checking a recurring meeting asks "Do you want me to do this automatically for all <meeting>?" each time; a yes is a per-meeting setting Day keeps and lists in its settings, revocable, and a meeting set so is read when it ends, with no suggestion. Whether a meeting ended, recurs or is set so is an `if`; the reader writes the words. No Tend value; nothing here reaches node.

import { eligibleMeetings, type CalendarOccurrence } from "./calendar/occurrence"
import type { Delegation, Standing } from "./lib/delegate-requests"
import { endedMeetingsOf, heldMeetingOf, isRecurring, transcriptBriefOf, type HeldMeeting, type StationIds } from "./lib/meeting-transcript"
import { clip } from "./lib/text"
import { hopOf } from "./need-hops"
import type { Raw } from "./needs-you"
import type { DrawnMeetings, DrawnNeedStation, DrawnPress, Hop } from "./presentation"
import { stableIdOf } from "./stable-id"
import type { Instant, PlanningClock } from "./time"

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** A meeting is suggested for a day after it ended (open question 1 of the PR: how long). */
export const SUGGEST_WITHIN = DAY
const KEPT_FOR = 7 * DAY

/** A meeting that ended, and whether its series recurs. */
export type EndedMeeting = HeldMeeting & { isRecurring: boolean }
/** One transcript read Day asked Workers for: the meeting, the request's id, whether it ran by the per-meeting setting rather than Brian's yes, and how Workers answered. */
export type MeetingRead = EndedMeeting & { id: string; isAutomatic: boolean; state: "asked" | "started" | "refused"; reason: string; at: Instant }
/** A meeting Brian said yes to reading every time, by its series. */
export type AutomaticMeeting = { series: string; title: string; at: Instant }
export type MeetingsRecord = { reads: MeetingRead[]; automatic: AutomaticMeeting[] }
export const NO_MEETINGS: MeetingsRecord = { reads: [], automatic: [] }

type CalendarView = { occurrences: readonly CalendarOccurrence[]; selectedCalendarIds: readonly string[] }

/** Brian's own meetings — accepted or organised, on the calendars Day reads — that ended in the last day. */
export const endedOf = (calendar: CalendarView, now: Instant): EndedMeeting[] =>
  endedMeetingsOf(eligibleMeetings(calendar.occurrences, calendar.selectedCalendarIds, []), now, SUGGEST_WITHIN)
    .map((occurrence) => ({ ...heldMeetingOf(occurrence), isRecurring: isRecurring(occurrence, calendar.occurrences) }))

/** The id a meeting's read is asked under, the same every time: a retried ask reopens the one Workers holds. */
export const readIdOf = (meeting: HeldMeeting): string => `meeting-read-${stableIdOf(meeting.key)}`

const isAutomatic = (record: MeetingsRecord, series: string): boolean => record.automatic.some((each) => each.series === series)
const isRead = (record: MeetingsRecord, meeting: HeldMeeting): boolean => record.reads.some((read) => read.key === meeting.key && read.state !== "refused")
const wasAsked = (record: MeetingsRecord, meeting: HeldMeeting): boolean => record.reads.some((read) => read.key === meeting.key)

/* ——— asking Workers for a reader ——— */

export type ReadOpening = { id: string; delegation: Delegation }

export const delegationOf = (meeting: HeldMeeting, ids: StationIds): Delegation => ({
  role: "frontline", goal: transcriptBriefOf(meeting, ids), refs: [{ kind: "meeting", id: clip(meeting.title, 200) }], workspace: { mode: "conversation" },
})

/** Brian's yes, or the per-meeting setting: the read saved as asked and the request to open; a meeting asked already is refused saying so, one Workers refused is asked again. */
export const askRead = (record: MeetingsRecord, meeting: EndedMeeting, at: Instant, isAutomatic: boolean, ids: StationIds): { record: MeetingsRecord; opening: ReadOpening } => {
  if (isRead(record, meeting)) throw new Error(`Day already asked for the transcript of ${meeting.title}.`)
  const id = readIdOf(meeting)
  const read: MeetingRead = { ...meeting, id, isAutomatic, state: "asked", reason: "", at }
  return { record: { ...record, reads: [...record.reads.filter((each) => each.id !== id), read] }, opening: { id, delegation: delegationOf(meeting, ids) } }
}

const ANSWERED: Readonly<Record<Standing["state"], (read: MeetingRead, standing: Standing, at: Instant) => MeetingRead>> = {
  pending: (read) => read,
  launched: (read, _standing, at) => ({ ...read, state: "started", at }),
  refused: (read, standing, at) => ({ ...read, state: "refused", reason: "refusal" in standing ? standing.refusal : "", at }),
}

/** Workers' answers read into the reads: the ids answered, to forget; and the asks the daemon no longer holds, to open again under their ids. */
export const heardReads = (record: MeetingsRecord, standings: readonly Standing[], at: Instant, ids: StationIds): { record: MeetingsRecord; answered: string[]; again: ReadOpening[] } => {
  const byId = new Map(standings.map((standing) => [standing.id, standing]))
  const asked = record.reads.filter((read) => read.state === "asked")
  const answered = asked.flatMap((read) => {
    const standing = byId.get(read.id)
    return standing === undefined || standing.state === "pending" ? [] : [read.id]
  })
  const reads = record.reads.map((read) => {
    const standing = byId.get(read.id)
    return read.state === "asked" && standing !== undefined ? ANSWERED[standing.state](read, standing, at) : read
  })
  const again = asked.filter((read) => !byId.has(read.id))
  return { record: { ...record, reads }, answered, again: again.map((read) => ({ id: read.id, delegation: delegationOf(read, ids) })) }
}

/** Reads of meetings past a week are let go. */
export const keptReads = (record: MeetingsRecord, now: Instant): MeetingsRecord => ({ ...record, reads: record.reads.filter((read) => now - read.end < KEPT_FOR) })

/** Whether a session is a reader Day asked for: the Worker Workers seated for one of Day's read requests. */
export const isReaderOf = (record: MeetingsRecord, seats: readonly { sessionId: string; requestId?: string }[], sessionId: string): boolean =>
  seats.some((seat) => seat.sessionId === sessionId && record.reads.some((read) => read.id === seat.requestId))

/* ——— every one of them, automatically ——— */

/** Brian's yes to the question: the series of the read it was asked on, read every time from now. */
export const automate = (record: MeetingsRecord, readId: string, at: Instant): MeetingsRecord => {
  const read = record.reads.find((each) => each.id === readId)
  if (read === undefined) throw new Error("Day holds no read of that meeting.")
  if (isAutomatic(record, read.series)) return record
  return { ...record, automatic: [...record.automatic, { series: read.series, title: read.title, at }] }
}

/** Ask first again: the series is suggested once more. */
export const askFirst = (record: MeetingsRecord, series: string): MeetingsRecord => ({ ...record, automatic: record.automatic.filter((each) => each.series !== series) })

/** The meetings set so that ended after the yes and are not read yet. */
export const dueAutomaticOf = (record: MeetingsRecord, ended: readonly EndedMeeting[]): EndedMeeting[] =>
  ended.filter((meeting) => record.automatic.some((each) => each.series === meeting.series && each.at <= meeting.end) && !isRead(record, meeting))

/** The reads of a recurring meeting Brian checked himself whose series is not set so: each asks the question once. */
export const alwaysAsked = (record: MeetingsRecord): MeetingRead[] =>
  record.reads.filter((read) => read.isRecurring && !read.isAutomatic && read.state !== "refused" && !isAutomatic(record, read.series))

/* ——— Needs you ——— */

export type MeetingRowInputs = { ended: readonly EndedMeeting[]; record: MeetingsRecord; station: DrawnNeedStation; clock: PlanningClock; talkToDay: (compose: string) => Hop }

export const CHECK_PRESS: DrawnPress = { action: "checkTranscript", label: "Check transcript", icon: "file" }
export const ALWAYS_PRESS: DrawnPress = { action: "automateMeeting", label: "Always", icon: "refresh" }
export const ASK_FIRST_PRESS: DrawnPress = { action: "askFirstMeeting", label: "Ask first", icon: "x" }

const spanOf = (clock: PlanningClock, meeting: HeldMeeting): string => `${clock.timeOf(meeting.start)}–${clock.timeOf(meeting.end)}`
const quoteOf = (inputs: MeetingRowInputs, meeting: HeldMeeting): string => `About the meeting "${meeting.title}" (${spanOf(inputs.clock, meeting)}): `

const rowOf = (inputs: MeetingRowInputs, meeting: HeldMeeting, row: Pick<Raw, "id" | "title" | "word" | "headline" | "at" | "target" | "lead">): Raw => ({
  ...row, station: inputs.station, isBlocked: false, menu: [],
  hop: hopOf(inputs.talkToDay(quoteOf(inputs, meeting)), [], inputs.talkToDay("")),
  canDismiss: true, canSnooze: true, severity: "needs",
})

const suggestionRowOf = (inputs: MeetingRowInputs) => (meeting: EndedMeeting): Raw =>
  rowOf(inputs, meeting, { id: `meeting-suggest:${readIdOf(meeting)}`, title: `Check the transcript of ${meeting.title}?`, word: "Meeting ended", headline: spanOf(inputs.clock, meeting), at: meeting.end, target: readIdOf(meeting), lead: CHECK_PRESS })

const alwaysRowOf = (inputs: MeetingRowInputs) => (read: MeetingRead): Raw =>
  rowOf(inputs, read, { id: `meeting-always:${read.id}`, title: `Do you want me to do this automatically for all ${read.title}?`, word: "Recurring", headline: "Each one's transcript read when it ends · Ask first in Day's settings takes it back", at: read.at, target: read.id, lead: ALWAYS_PRESS })

/** A read Workers refused (the refusal audit): its reason, and Check transcript to ask again. */
const refusedRowOf = (inputs: MeetingRowInputs) => (read: MeetingRead): Raw =>
  rowOf(inputs, read, { id: `meeting-refused:${read.id}:${stableIdOf(read.reason)}`, title: read.title, word: "Not read", headline: read.reason, at: read.at, target: read.id, lead: CHECK_PRESS })

/** Day's meeting rows: a suggestion for each meeting that ended, not read and not set so; the question for each recurring one Brian checked; a refusal for each read Workers did not start. */
export const meetingRowsOf = (inputs: MeetingRowInputs): Raw[] => [
  ...inputs.ended.filter((meeting) => !wasAsked(inputs.record, meeting) && !isAutomatic(inputs.record, meeting.series)).map(suggestionRowOf(inputs)),
  ...alwaysAsked(inputs.record).map(alwaysRowOf(inputs)),
  ...inputs.record.reads.filter((read) => read.state === "refused").map(refusedRowOf(inputs)),
]

/* ——— Day's settings ——— */

/** The meetings Day reads by itself, each with Ask first. */
export const drawnMeetingsOf = (record: MeetingsRecord): DrawnMeetings => ({
  automatic: record.automatic.map((each) => ({ series: each.series, title: each.title, press: ASK_FIRST_PRESS })),
})
