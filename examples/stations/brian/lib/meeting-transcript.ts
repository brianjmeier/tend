// meeting-transcript.ts — reading a meeting's Fireflies transcript into proposals, the one piece every meeting flow shares (DAY-04; DAY-03's Sprint Grooming builds its planning steps on it): the meeting as Day's calendar names it, whether it recurs, which have ended, the words that find its transcript, the monitor that waits for a slow one (Fireflies takes a while to save), what to take out of it, and the one table of where each action point goes. A flow composes these with its own steps and its own routes. The model reads and judges; whether a meeting recurs or ended is an `if`. DAY-06: a reader is told to note friction and may propose a fix in the moment (friction.ts's words). Node-free; no Tend value.

import { fixBriefLineOf, frictionBriefLineOf } from "./friction"

/** A meeting as a flow names it: its title and when it starts and ends, milliseconds since the epoch. */
export type Meeting = { title: string; start: number; end: number }
/** What a meeting flow reads of a calendar occurrence (Day's `CalendarOccurrence` is one). */
export type CalendarMeeting = { uid: string; eventId: string; originalStart: number; title: string; start: number; end: number }
/** A meeting with the series it belongs to (the calendar's uid, shared by every occurrence of a recurring one) and its own occurrence key. */
export type HeldMeeting = Meeting & { series: string; key: string }

export const heldMeetingOf = (occurrence: CalendarMeeting): HeldMeeting => ({
  title: occurrence.title, start: occurrence.start, end: occurrence.end, series: occurrence.uid, key: JSON.stringify([occurrence.uid, occurrence.originalStart]),
})

/** Google names an occurrence of a recurring event `<event>_<its original start>`. */
const RECURRING_INSTANCE = /_\d{8}(T\d{6}Z?)?$/

/** Whether the meeting recurs: the calendar holds another occurrence of its series, or names it an occurrence of a recurring event. */
export const isRecurring = (meeting: CalendarMeeting, calendar: readonly CalendarMeeting[]): boolean =>
  RECURRING_INSTANCE.test(meeting.eventId) || calendar.some((other) => other.uid === meeting.uid && other.originalStart !== meeting.originalStart)

/** The meetings that ended by now, no longer ago than `within`, earliest first. */
export const endedMeetingsOf = <T extends CalendarMeeting>(meetings: readonly T[], now: number, within: number): T[] =>
  meetings.filter((meeting) => meeting.end <= now && now - meeting.end < within).sort((left, right) => left.end - right.end)

const isoOf = (at: number): string => new Date(at).toISOString()

/** Finding it: the reader's own Fireflies tools, by the meeting's title and start. */
export const findTranscriptLines = (meeting: Meeting): string[] => [
  `The meeting is "${meeting.title}", from ${isoOf(meeting.start)} to ${isoOf(meeting.end)}.`,
  "Find its transcript with your Fireflies tools: the meeting of that title on that day, starting at that time. A recurring meeting has one transcript per day; read only this one.",
]

/* ——— waiting for a slow transcript ——— */

const ROUND_MS = 10 * 60_000
const GIVE_UP_AFTER_MS = 6 * 60 * 60_000

/** A monitor as Workers' addMonitor takes it. */
export type MonitorAdd = { name: string; description: string; source: string; timeoutSeconds: number; notify: "alert" }

/** The wait, as one monitor: it alerts once at the start of every ten-minute round — each alert the moment to look again — and once more six hours after the meeting, when no transcript is coming. It only reads the clock: the look itself is the reader's, with its Fireflies tools. */
export const transcriptWaitMonitor = (meeting: Meeting): MonitorAdd => {
  const again = JSON.stringify(`Look for the "${meeting.title}" transcript again`)
  const over = JSON.stringify(`Six hours since "${meeting.title}" ended and no transcript: look once more, then stop waiting`)
  return {
    name: "fireflies-transcript",
    description: `Wakes you every ten minutes until the "${meeting.title}" transcript is in Fireflies.`,
    timeoutSeconds: 5,
    notify: "alert",
    source: [
      `const round = ${ROUND_MS};`,
      `const until = ${meeting.end + GIVE_UP_AFTER_MS};`,
      "const now = Date.now();",
      "const previous = (api.previous === undefined ? undefined : api.previous.data) || {};",
      `if (now >= until) return previous.isOver === true ? { status: "ok", summary: "Stopped waiting", data: { isOver: true } } : { status: "alert", summary: ${over}, data: { isOver: true } };`,
      "const current = Math.floor(now / round);",
      'if (previous.round === undefined || previous.round === current) return { status: "ok", summary: "Waiting for the transcript", data: { round: current } };',
      `return { status: "alert", summary: ${again}, data: { round: current } };`,
    ].join("\n"),
  }
}

/** Waiting: a monitor instead of polling in the turn, with its exact input; removed once the transcript is read. */
export const waitLines = (meeting: Meeting, workersId: string): string[] => {
  const monitor = transcriptWaitMonitor(meeting)
  return [
    `Fireflies is slow to save a transcript. If it is not there yet, do not poll: add this monitor with actions.${workersId}.addMonitor, exactly — name ${JSON.stringify(monitor.name)}, notify ${JSON.stringify(monitor.notify)}, timeoutSeconds ${monitor.timeoutSeconds}, description ${JSON.stringify(monitor.description)}, source ${JSON.stringify(monitor.source)} — say what you wait for and end your turn. Each alert is the moment to look again.`,
    `Once you read the transcript, or the monitor says the wait is over, remove it with actions.${workersId}.removeMonitor.`,
  ]
}

/* ——— what to take out ——— */

export const EXTRACT_LINES: readonly string[] = [
  "Take out of the transcript the decisions made and every action point: what is to be done, who took it, and the ticket, pull request or worker it is about when one is named.",
  "The person's own action points are the ones to propose. An action point someone else took is proposed only when it is about a ticket, as a comment on that ticket naming who and what; otherwise leave it out.",
]

/** Where an action point can go, in the person's words — the one table every meeting flow routes through. */
export type ActionPointKind = "later" | "block" | "ticket" | "comment" | "reassign" | "message"
export const ACTION_POINT_KINDS: Readonly<Record<ActionPointKind, string>> = {
  later: "Something for the person to do, not today",
  block: "Something for the person to do today, at a time that fits the day",
  ticket: "New work that needs a ticket",
  comment: "Something to note on a ticket that exists, someone else's action point about it included",
  reassign: "A ticket someone else took over",
  message: "Something a worker running now should hear",
}
/** How a flow files each kind: the call and its input, in words its agent follows. */
export type ActionPointRoutes = Readonly<Record<ActionPointKind, string>>

const KIND_ORDER = Object.keys(ACTION_POINT_KINDS) as ActionPointKind[]

/** One line a kind: what it is, then how it is filed. */
export const actionPointLines = (routes: ActionPointRoutes): string[] => [
  "For each action point choose one, and file it as a proposal the person takes or drops; nothing outward happens without their press:",
  ...KIND_ORDER.map((kind) => `- ${ACTION_POINT_KINDS[kind]}: ${routes[kind]}`),
]

export type StationIds = { day: string; backlog: string; workers: string }

const proposedAction = (station: string, action: string, input: string): string =>
  `station ${JSON.stringify(station)}, action ${JSON.stringify(action)}, input ${input}`

/** DAY-04's routes: Day's proposals for the person's own, another station's own action proposed for the rest. */
export const dayRoutesOf = (ids: StationIds): ActionPointRoutes => ({
  later: `actions.${ids.day}.proposeLater with a title and a reason.`,
  block: `actions.${ids.day}.proposeBlock with a title, a start and an end inside today (read the day with actions.${ids.day}.read) and a reason.`,
  ticket: `actions.${ids.day}.fileAndSpec with a title, your notes from the meeting and a reason: once taken, Backlog files it and opens a spec conversation.`,
  comment: `actions.${ids.day}.proposeAction with ${proposedAction(ids.backlog, "comment", `{"id": "<ticket>", "text": "<who: what>"}`)} and a reason.`,
  reassign: `actions.${ids.day}.proposeAction with ${proposedAction(ids.backlog, "update", `{"id": "<ticket>", "patch": {"assignee": "<their member id>"}}`)} and a reason; read the ticket first with actions.${ids.backlog}.read.`,
  message: `actions.${ids.day}.proposeAction with ${proposedAction(ids.workers, "replyToWorker", `{"workerId": "<its session id>", "text": "<the message>"}`)} and a reason; actions.${ids.day}.workers lists the workers by session id.`,
})

/** The reader's whole brief (DAY-04): find the transcript, wait for it with a monitor, take out what matters, propose each action point through Day, and act on nothing itself. */
export const transcriptBriefOf = (meeting: HeldMeeting, ids: StationIds): string => [
  `Read the transcript of a meeting the person was in, and propose what to do with each of its action points.`,
  ...findTranscriptLines(meeting),
  ...waitLines(meeting, ids.workers),
  ...EXTRACT_LINES,
  ...actionPointLines(dayRoutesOf(ids)),
  `Start every reason with "From ${meeting.title}:" so the person sees where it came from.`,
  "Never act on an action point yourself: no message sent, no ticket written, no code changed. When every action point is proposed, say in a few lines what you proposed and what you left out, and come to rest.",
  frictionBriefLineOf(ids.day),
  fixBriefLineOf(ids.workers),
].join("\n\n")
