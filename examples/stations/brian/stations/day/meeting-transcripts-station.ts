// meeting-transcripts-station.ts — DAY-04 as Day's station runs it: the rows and settings drawn each draw, Brian's Check transcript, Always and Ask first, Workers' answers to each read heard and forgotten, the meetings set to be read every time asked for as they end, and whether a caller is one of Day's readers. station.ts wires these in; the decisions are meeting-transcripts.ts's. Imports meeting-transcripts, meetings-store, lib/*.

import type { delegations } from "./lib/delegate-requests"
import type { StationIds } from "./lib/meeting-transcript"
import type { RequestPass } from "./lib/request-pass"
import { askFirst, askRead, automate, drawnMeetingsOf, dueAutomaticOf, endedOf, heardReads, isReaderOf, keptReads, meetingRowsOf, readIdOf, type EndedMeeting, type MeetingsRecord } from "./meeting-transcripts"
import { meetingsStore } from "./meetings-store"
import type { CalendarOccurrence } from "./calendar/occurrence"
import type { Raw } from "./needs-you"
import type { DrawnMeetings, DrawnNeedStation, Hop } from "./presentation"
import type { Instant, PlanningClock } from "./time"

export type MeetingsWorld = {
  path: string
  ids: StationIds
  now: () => Instant
  clock: PlanningClock
  delegated: ReturnType<typeof delegations>
  /** Workers' roster as Day reads it: whose session stands for which of Day's requests. */
  seats: () => Promise<readonly { sessionId: string; requestId?: string }[]>
  /** A line in Day's Log. */
  log: (words: string) => Promise<void>
}

/** Where the meetings are read from: Day's calendar as it stands. */
export type MeetingCalendar = { occurrences: readonly CalendarOccurrence[]; selectedCalendarIds: readonly string[] }

const inSeries = () => {
  let turn: Promise<unknown> = Promise.resolve()
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run, run)
    turn = next.catch(() => undefined)
    return next
  }
}

export const meetingTranscripts = (world: MeetingsWorld) => {
  const store = meetingsStore(world.path)
  const inTurn = inSeries()
  const changing = <T>(change: (record: MeetingsRecord) => { record: MeetingsRecord; result: T }): Promise<T> => inTurn(async () => {
    const changed = change(await store.read())
    await store.save(changed.record)
    return changed.result
  })

  const rows = async (calendar: MeetingCalendar, station: DrawnNeedStation, talkToDay: (compose: string) => Hop): Promise<Raw[]> =>
    meetingRowsOf({ ended: endedOf(calendar, world.now()), record: await store.read(), station, clock: world.clock, talkToDay })

  const drawn = async (): Promise<DrawnMeetings> => drawnMeetingsOf(await store.read())

  /** The meeting a read id names: one that ended, else the read Day holds of it. */
  const meetingOf = (calendar: MeetingCalendar, record: MeetingsRecord, id: string): EndedMeeting => {
    const meeting = endedOf(calendar, world.now()).find((each) => readIdOf(each) === id) ?? record.reads.find((read) => read.id === id)
    if (meeting === undefined) throw new Error("That meeting is no longer among the ones that ended on Day's calendar.")
    return meeting
  }

  /** A read asked of Workers, saved first so a retry reopens the same request. */
  const reading = async (pass: RequestPass, meeting: EndedMeeting, isAutomatic: boolean): Promise<string> => {
    const opening = await changing((record) => {
      const asked = askRead(record, meeting, world.now(), isAutomatic, world.ids)
      return { record: asked.record, result: asked.opening }
    })
    await world.delegated.open(pass, opening.id, opening.delegation)
    await world.log(`Asked Workers to read the transcript of ${meeting.title}`)
    return opening.id
  }

  /** Brian's Check transcript: a reader for that meeting. */
  const check = async (pass: RequestPass, calendar: MeetingCalendar, id: string): Promise<{ asked: string }> =>
    ({ asked: await reading(pass, meetingOf(calendar, await store.read(), id), false) })

  /** Brian's Always on the question: that meeting's series read every time. */
  const always = (id: string): Promise<{ series: string }> => changing((record) => {
    const automated = automate(record, id, world.now())
    return { record: automated, result: { series: record.reads.find((read) => read.id === id)!.series } }
  })

  /** Ask first: the series is suggested again. */
  const ask = (series: string): Promise<{ series: string }> => changing((record) => ({ record: askFirst(record, series), result: { series } }))

  /** One tick: Workers' answers read in and forgotten, a lost ask opened again, then each meeting set so that ended is read. */
  const tick = async (pass: RequestPass, calendar: MeetingCalendar): Promise<void> => {
    const heard = await changing((record) => {
      const read = heardReads(keptReads(record, world.now()), world.delegated.standing(pass, []), world.now(), world.ids)
      return { record: read.record, result: read }
    })
    for (const id of heard.answered) await world.delegated.forget(pass, id)
    for (const opening of heard.again) await world.delegated.open(pass, opening.id, opening.delegation)
    for (const meeting of dueAutomaticOf(heard.record, endedOf(calendar, world.now()))) await reading(pass, meeting, true)
  }

  const isReader = async (sessionId: string): Promise<boolean> => isReaderOf(await store.read(), await world.seats(), sessionId)

  return { rows, drawn, check, always, ask, tick, isReader }
}
