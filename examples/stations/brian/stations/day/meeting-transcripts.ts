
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
export const SUGGEST_WITHIN = DAY
const KEPT_FOR = 7 * DAY

export type EndedMeeting = HeldMeeting & { isRecurring: boolean }
export type MeetingRead = EndedMeeting & { id: string; isAutomatic: boolean; state: "asked" | "started" | "refused"; reason: string; at: Instant }
export type AutomaticMeeting = { series: string; title: string; at: Instant }
export type MeetingsRecord = { reads: MeetingRead[]; automatic: AutomaticMeeting[] }
export const NO_MEETINGS: MeetingsRecord = { reads: [], automatic: [] }

type CalendarView = { occurrences: readonly CalendarOccurrence[]; selectedCalendarIds: readonly string[] }

export const endedOf = (calendar: CalendarView, now: Instant): EndedMeeting[] =>
  endedMeetingsOf(eligibleMeetings(calendar.occurrences, calendar.selectedCalendarIds, []), now, SUGGEST_WITHIN)
    .map((occurrence) => ({ ...heldMeetingOf(occurrence), isRecurring: isRecurring(occurrence, calendar.occurrences) }))

export const readIdOf = (meeting: HeldMeeting): string => `meeting-read-${stableIdOf(meeting.key)}`

const isAutomatic = (record: MeetingsRecord, series: string): boolean => record.automatic.some((each) => each.series === series)
const isRead = (record: MeetingsRecord, meeting: HeldMeeting): boolean => record.reads.some((read) => read.key === meeting.key && read.state !== "refused")
const wasAsked = (record: MeetingsRecord, meeting: HeldMeeting): boolean => record.reads.some((read) => read.key === meeting.key)


export type ReadOpening = { id: string; delegation: Delegation }

export const delegationOf = (meeting: HeldMeeting, ids: StationIds): Delegation => ({
  role: "frontline", goal: transcriptBriefOf(meeting, ids), refs: [{ kind: "meeting", id: clip(meeting.title, 200) }], workspace: { mode: "conversation" },
})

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

export const keptReads = (record: MeetingsRecord, now: Instant): MeetingsRecord => ({ ...record, reads: record.reads.filter((read) => now - read.end < KEPT_FOR) })

export const isReaderOf = (record: MeetingsRecord, seats: readonly { sessionId: string; requestId?: string }[], sessionId: string): boolean =>
  seats.some((seat) => seat.sessionId === sessionId && record.reads.some((read) => read.id === seat.requestId))


export const automate = (record: MeetingsRecord, readId: string, at: Instant): MeetingsRecord => {
  const read = record.reads.find((each) => each.id === readId)
  if (read === undefined) throw new Error("Day holds no read of that meeting.")
  if (isAutomatic(record, read.series)) return record
  return { ...record, automatic: [...record.automatic, { series: read.series, title: read.title, at }] }
}

export const askFirst = (record: MeetingsRecord, series: string): MeetingsRecord => ({ ...record, automatic: record.automatic.filter((each) => each.series !== series) })

export const dueAutomaticOf = (record: MeetingsRecord, ended: readonly EndedMeeting[]): EndedMeeting[] =>
  ended.filter((meeting) => record.automatic.some((each) => each.series === meeting.series && each.at <= meeting.end) && !isRead(record, meeting))

export const alwaysAsked = (record: MeetingsRecord): MeetingRead[] =>
  record.reads.filter((read) => read.isRecurring && !read.isAutomatic && read.state !== "refused" && !isAutomatic(record, read.series))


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

const refusedRowOf = (inputs: MeetingRowInputs) => (read: MeetingRead): Raw =>
  rowOf(inputs, read, { id: `meeting-refused:${read.id}:${stableIdOf(read.reason)}`, title: read.title, word: "Not read", headline: read.reason, at: read.at, target: read.id, lead: CHECK_PRESS })

export const meetingRowsOf = (inputs: MeetingRowInputs): Raw[] => [
  ...inputs.ended.filter((meeting) => !wasAsked(inputs.record, meeting) && !isAutomatic(inputs.record, meeting.series)).map(suggestionRowOf(inputs)),
  ...alwaysAsked(inputs.record).map(alwaysRowOf(inputs)),
  ...inputs.record.reads.filter((read) => read.state === "refused").map(refusedRowOf(inputs)),
]


export const drawnMeetingsOf = (record: MeetingsRecord): DrawnMeetings => ({
  automatic: record.automatic.map((each) => ({ series: each.series, title: each.title, press: ASK_FIRST_PRESS })),
})
