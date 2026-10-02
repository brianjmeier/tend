/**
 * Reading a meeting's transcript into proposals (DAY-04), the piece every
 * meeting flow shares — DAY-03's Sprint Grooming adopts it: the meeting as
 * the calendar names it, whether it recurs, which ended, the words that find
 * its Fireflies transcript, the monitor that waits for a slow one, what to
 * take out of it, and the one table of where each action point goes.
 */

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { describe, expect, test } from "bun:test"

import { compileMonitor, runMonitorOnce, type MonitorPrevious } from "./monitor-runtime"
import { ACTION_POINT_KINDS, actionPointLines, dayRoutesOf, endedMeetingsOf, EXTRACT_LINES, findTranscriptLines, heldMeetingOf, isRecurring, transcriptBriefOf, transcriptWaitMonitor, waitLines, type CalendarMeeting } from "./meeting-transcript"

const HOUR = 3_600_000
const at = (time: string): number => Date.parse(`2026-10-01T${time}:00Z`)

const meeting = (changes: Partial<CalendarMeeting> = {}): CalendarMeeting => ({
  uid: "standup@google.com", eventId: "abc", originalStart: at("10:00"), title: "Platform sync", start: at("10:00"), end: at("10:30"), ...changes,
})

const IDS = { day: "day", backlog: "backlog", workers: "workers" }

describe("the meeting as the calendar names it", () => {
  test("its series is the calendar's uid and its key the occurrence's, the same every time", () => {
    expect(heldMeetingOf(meeting())).toEqual({ title: "Platform sync", start: at("10:00"), end: at("10:30"), series: "standup@google.com", key: JSON.stringify(["standup@google.com", at("10:00")]) })
  })

  test("it recurs when the calendar holds another occurrence of its series, or names it a recurring instance", () => {
    expect(isRecurring(meeting(), [meeting()])).toBe(false)
    expect(isRecurring(meeting(), [meeting(), meeting({ originalStart: at("10:00") + 7 * 24 * HOUR })])).toBe(true)
    expect(isRecurring(meeting({ eventId: "abc_20261001T100000Z" }), [])).toBe(true)
    expect(isRecurring(meeting({ eventId: "abc_20261001" }), [])).toBe(true)
    expect(isRecurring(meeting({ eventId: "team_sync" }), [])).toBe(false)
  })

  test("the meetings that ended by now and not longer ago than the window, earliest first", () => {
    const early = meeting({ uid: "a", start: at("08:00"), end: at("08:30") })
    const late = meeting({ uid: "b", start: at("09:00"), end: at("09:30") })
    const running = meeting({ uid: "c", start: at("09:45"), end: at("10:15") })
    expect(endedMeetingsOf([late, running, early], at("10:00"), 24 * HOUR).map((each) => each.uid)).toEqual(["a", "b"])
    expect(endedMeetingsOf([early, late], at("09:00") + 24 * HOUR, 24 * HOUR).map((each) => each.uid)).toEqual(["b"])
  })
})

describe("the transcript, found and waited for", () => {
  test("it is found by the meeting's title and start with the reader's Fireflies tools", () => {
    const lines = findTranscriptLines(heldMeetingOf(meeting())).join("\n")
    expect(lines).toContain('"Platform sync"')
    expect(lines).toContain("2026-10-01T10:00:00.000Z")
    expect(lines).toContain("Fireflies")
  })

  test("the wait is one monitor named for it, told on every alert, given to the reader with its exact input", () => {
    const monitor = transcriptWaitMonitor(heldMeetingOf(meeting()))
    expect(monitor).toMatchObject({ name: "fireflies-transcript", notify: "alert" })
    const lines = waitLines(heldMeetingOf(meeting()), "workers").join("\n")
    expect(lines).toContain("actions.workers.addMonitor")
    expect(lines).toContain(JSON.stringify(monitor.source))
    expect(lines).toContain("actions.workers.removeMonitor")
  })

  const runAt = async (now: number, previous: MonitorPrevious | undefined) => {
    const clock = testClock({ now })
    const checker = compileMonitor(transcriptWaitMonitor(heldMeetingOf(meeting())).source)
    const tools = { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }), previous, clock: { now: clock.now, ...clock.timers }, fetch: (async () => { throw new Error("The transcript monitor makes no HTTP call.") }) as unknown as typeof fetch }
    return (await runMonitorOnce(checker, tools, 1_000)).report
  }

  test("the monitor compiles and stays quiet within a ten-minute round, alerting once when the next round begins", async () => {
    const first = await runAt(at("10:31"), undefined)
    expect(first.status).toBe("ok")
    const same = await runAt(at("10:32"), { status: "ok", summary: first.summary, data: first.data, at: "" })
    expect(same.status).toBe("ok")
    const next = await runAt(at("10:41"), { status: "ok", summary: same.summary, data: same.data, at: "" })
    expect(next.status).toBe("alert")
    expect(next.summary).toContain("Platform sync")
    const after = await runAt(at("10:42"), { status: "alert", summary: next.summary, data: next.data, at: "" })
    expect(after.status).toBe("ok")
  })

  test("six hours after the meeting it alerts once that the wait is over, then stays quiet", async () => {
    const over = await runAt(at("16:31"), { status: "ok", summary: "", data: { round: 1 }, at: "" })
    expect(over.status).toBe("alert")
    expect(over.summary).toContain("no transcript")
    const quiet = await runAt(at("16:32"), { status: "alert", summary: over.summary, data: over.data, at: "" })
    expect(quiet.status).toBe("ok")
  })
})

describe("what is taken out of it, and where each action point goes", () => {
  test("decisions and action points are taken out; others' only when they are about a ticket", () => {
    const words = EXTRACT_LINES.join("\n")
    expect(words).toContain("decisions")
    expect(words).toContain("action point")
    expect(words).toContain("someone else")
  })

  test("every kind of action point has one route, and the routes are listed in the kinds' order", () => {
    const routes = dayRoutesOf(IDS)
    expect(Object.keys(routes).sort()).toEqual(Object.keys(ACTION_POINT_KINDS).sort())
    const lines = actionPointLines(routes)
    expect(lines.slice(1)).toHaveLength(Object.keys(ACTION_POINT_KINDS).length)
    expect(lines.join("\n")).toContain("actions.day.proposeLater")
    expect(lines.join("\n")).toContain("actions.day.proposeBlock")
    expect(lines.join("\n")).toContain("actions.day.fileAndSpec")
    expect(lines.join("\n")).toContain('station "backlog", action "comment", input {"id": "<ticket>", "text"')
    expect(lines.join("\n")).toContain('station "workers", action "replyToWorker"')
  })

  test("the reader's brief: find it, wait for it, take out what matters, propose each, and nothing outward of its own", () => {
    const brief = transcriptBriefOf(heldMeetingOf(meeting()), IDS)
    expect(brief).toContain("Platform sync")
    expect(brief).toContain("actions.workers.addMonitor")
    expect(brief).toContain("actions.day.proposeLater")
    expect(brief).toContain("From Platform sync:")
    expect(brief).toContain("Never")
  })
})
