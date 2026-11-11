import { NO_FALLBACKS } from "./provider-retry"

import { MINUTE, SECOND, testClock } from "tend/testing"
import { REQUEST_ID_PATTERN, SessionNotFound } from "tend"
import { expect, test } from "bun:test"

import type { RosterEntry } from "./roster-entry"
import { createSupervisorMail, NEVER_STARTED_GRACE_MS, supervisorsAway, type WaitingMonitor } from "./supervisor-mail"
import type { WorkerSession, WorkerTend } from "./worker-tend"
import { CONTINUE_INSTRUCTION } from "./worker-diagnostics"
import { CONTINUE_INSTRUCTION as DAEMON_CONTINUE_INSTRUCTION } from "../../../../apps/daemon/src/conversations/conversation-host"

const at = testClock({ startsAt: Date.parse("2026-09-21T15:28:00.000Z") }).at
const isoAt = (offset: number) => new Date(at(offset)).toISOString()
const CLOCK = isoAt(0)
const HERE_ONLY: ReadonlySet<string> = new Set()

const background = (over: Partial<RosterEntry> = {}): RosterEntry => ({
  slot: "sub",
  role: "background",
  origin: { kind: "session", sessionId: "sess-boss" },
  supervisor: "sess-boss",
  root: "boss",
  goal: "Fix the thing.",
  sessionId: "sess-sub",
  workspace: { mode: "isolated", cwd: "/work/sub", repository: "tend", branch: "main" },
  createdAt: isoAt(-28 * MINUTE),
  ...over,
})

const rosterHolding = (initial: RosterEntry[]) => {
  let entries = initial
  return {
    read: () => entries,
    roster: {
      entries: async () => entries,
      mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => {
        const next = change(entries)
        entries = next.entries
        return next.result
      },
      patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => {
        entries = entries.map((entry) => (entry.slot === slot ? change(entry) : entry))
      },
    },
  }
}

const resting = (id: string): WorkerSession => ({ id, displayName: id, alive: false })
const running = (id: string): WorkerSession => ({ id, displayName: id, alive: true })
const sessionsOf = (...sessions: WorkerSession[]): Map<string, WorkerSession> =>
  new Map(sessions.map((session) => [session.id, session]))

type Mail = { id: string; revision: number; from: { kind: string; sessionId?: string; stationId?: string }; body: string; createdAt: string }

const tendOver = (mailbox: Mail[] = [], items: readonly unknown[] = [], { gone = [], status = "exited" }: { gone?: string[]; status?: string } = {}) => {
  const sent: { id: string; body: string; delivery: string; when: string; requestId: string; tags?: string[] }[] = []
  const tend = {
    sessions: {
      messages: async ({ id }: { id?: string }) => {
        if (id !== undefined && gone.includes(id)) throw new SessionNotFound(id)
        return { messages: mailbox, nextRevision: mailbox.length }
      },
      transcript: async () => ({ items, status }),
      send: async (input: { id: string; body: string; delivery: string; when: string; requestId: string; tags?: string[] }) => {
        if (!REQUEST_ID_PATTERN.test(input.requestId)) throw new Error("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
        sent.push(input)
      },
    },
  } as unknown as WorkerTend
  return { tend, sent }
}

test("a background lane that mailed its own supervisor rests as reported — the success envelope, never the without-reporting alarm", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done; PR #12.", createdAt: isoAt(-8 * SECOND) },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ slot: "sub", sessionId: "sess-sub", reported: true })
  expect(scans[0]!.result?.summary).toBe("Worker reported and returned.")

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  expect(claimed).toHaveLength(1)
  expect(claimed[0]!.result?.summary).toBe("Worker reported and returned.")

  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)
  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("the same lane with no mail of its own keeps the alarm, tagged a rest notice and with no result attached", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: false })
  expect(scans[0]!.result?.summary).toBe("Worker came to rest without reporting.")

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "steer", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("came to rest without reporting")
  expect(sent[0]!.body).not.toContain("reported and returned")
  expect(sent[0]!.body).not.toContain("{")
})

test("a lane whose program exited mid-turn without reporting tells its supervisor it failed, not that it returned", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const crashed: WorkerSession = {
    ...resting("sess-sub"),
    conversation: { program: "pi", status: "exited", revision: 3, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, turnEnd: { kind: "exited" } },
  }
  const sessions = sessionsOf(resting("sess-boss"), crashed)

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans[0]!.result).toMatchObject({ status: "failed", summary: "program exited before reporting" })

  await mail.mailCompletions(tend, sessions, await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY), HERE_ONLY)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("program exited before reporting")
})

test("a lane that rests with a last message mails it to its supervisor as the report", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: false, finalMessage: "Opened draft PR #12" })

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)

  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "steer", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("came to rest. Its last message:")
  expect(sent[0]!.body).toContain("Opened draft PR #12")
  expect(sent[0]!.body).not.toContain("finished")
  expect(sent[0]!.body).not.toContain("came to rest without reporting")
})

test("a rest claimed before a restart and mailed after it still carries the lane's last message", async () => {
  const { roster, read } = rosterHolding([background({ restNotifiedAt: isoAt(-2 * MINUTE), restNotifiedRevision: 4, completionReported: false })])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, [], HERE_ONLY)
  expect(claimed).toHaveLength(1)
  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("came to rest. Its last message:")
  expect(sent[0]!.body).toContain("Opened draft PR #12")
  expect(read()[0]!.completionMailedAt).toBe(CLOCK)
})

test("a lane that failed still gets the failure envelope, never the finished form", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "It broke." }], detail: { role: "assistant", stopReason: "error", errorMessage: "503: model unavailable" } } }])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("failed")
  expect(sent[0]!.body).toContain("503")
  expect(sent[0]!.body).toContain('"diagnostics":"actions.workers.logs"')
  expect(sent[0]!.body).not.toContain("finished. Its last message:")
})

test("a lane that already reported is not mailed again even with a last message", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver(
    [{ id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done; PR #12.", createdAt: isoAt(-8 * SECOND) }],
    [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }],
  )
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans[0]).toMatchObject({ reported: true })
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)

  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("mail from anyone but the lane's own session is no report", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend } = tendOver([
    { id: "m1", revision: 1, from: { kind: "station", stationId: "workers" }, body: "Done.", createdAt: isoAt(-8 * SECOND) },
    { id: "m2", revision: 2, from: { kind: "agent", sessionId: "sess-other" }, body: "Done.", createdAt: isoAt(-7 * SECOND) },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans[0]).toMatchObject({ reported: false })
})

test("a launch that failed tells the supervisor once, tagged a launch failure", async () => {
  const { roster, read } = rosterHolding([background({ sessionId: undefined, launchFailure: { at: isoAt(-18 * MINUTE), message: "no such repository" } })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  expect(await mail.mailLaunchFailures(tend, sessionsOf(running("sess-boss")), read(), HERE_ONLY)).toEqual([])
  expect(sent).toEqual([{
    id: "sess-boss",
    body: `Worker delegation "Fix the thing." (sub) failed before it started: no such repository. Failure claim ${isoAt(-18 * MINUTE)}.`,
    delivery: "steer",
    when: "now",
    tags: ["launch-failure"],
    requestId: `launch-failure-sub-${Date.parse(isoAt(-18 * MINUTE))}`,
  }])
  expect(read()[0]!.launchFailureMailedAt).toBe(CLOCK)
})

test("a leaving failure mails the session that asked, once", async () => {
  const { roster, read } = rosterHolding([background({
    leaving: { at: isoAt(-20 * MINUTE), reach: "worker", end: "archive", by: { kind: "session", sessionId: "sess-boss" } },
    leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" },
  })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([{
    id: "sess-boss",
    body: `Worker "Fix the thing." (sub) could not leave: the clone was busy. Tend retries its archive on every pass and keeps its clone until it goes. Leaving claim ${isoAt(-18 * MINUTE)}.`,
    delivery: "steer",
    when: "now",
    tags: ["leaving-failure"],
    requestId: `leaving-failure-sub-${Date.parse(isoAt(-18 * MINUTE))}`,
  }])
  expect(read()[0]!.leavingFailureMailedAt).toBe(CLOCK)

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toHaveLength(1)
})

test("a leaving failure no session asked for is mailed to nobody", async () => {
  const { roster, read } = rosterHolding([
    background({ slot: "by-user", leaving: { at: isoAt(-20 * MINUTE), reach: "worker", end: "archive", by: { kind: "user" } }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
    background({ slot: "no-by", leaving: { at: isoAt(-20 * MINUTE), reach: "worker", end: "archive" }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
    background({ slot: "gone", leaving: { at: isoAt(-20 * MINUTE), reach: "worker", end: "archive", by: { kind: "session", sessionId: "sess-gone" } }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
  ])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([])
  expect(read().map((entry) => entry.leavingFailureMailedAt)).toEqual([undefined, undefined, undefined])
})

test("a leaving failure a Worker later left anyway is mailed to nobody", async () => {
  const { roster, read } = rosterHolding([background({
    archived: true,
    leaving: { at: isoAt(-20 * MINUTE), reach: "worker", end: "archive", by: { kind: "session", sessionId: "sess-boss" } },
    leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" },
  })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([])
  expect(read()[0]!.leavingFailureMailedAt).toBeUndefined()
})

test("the rest cycle's facts go once the lane works again", async () => {
  const { roster, read } = rosterHolding([
    background({
      restNotifiedAt: isoAt(-8 * MINUTE),
      restNotifiedRevision: 3,
      completionReported: true,
      completionMailedAt: isoAt(-7 * MINUTE),
      result: { status: "succeeded", at: isoAt(-9 * MINUTE), summary: "Worker reported and returned." },
    }),
  ])
  const { tend } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(running("sess-boss"), running("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans).toEqual([])
  await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)

  const entry = read()[0]!
  expect(entry.restNotifiedAt).toBeUndefined()
  expect(entry.result).toBeUndefined()
})

test("a report sent through one of Workers' actions is signed by the lane too, and counts", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend } = tendOver([
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done.", createdAt: isoAt(-8 * SECOND) },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read(), HERE_ONLY)
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: true })
  expect(scans[0]!.result?.summary).toBe("Worker reported and returned.")
})

const idleAt = (id: string, revision: number): WorkerSession => ({
  id,
  displayName: id,
  alive: true,
  conversation: { program: "pi", status: "idle", revision, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

const monitorOn = (sessionId: string, over: Partial<WaitingMonitor> = {}): WaitingMonitor => ({
  sessionId,
  enabled: true,
  when: "change",
  ...over,
})

const tick = async (
  mail: ReturnType<typeof createSupervisorMail>,
  tend: WorkerTend,
  sessions: Map<string, WorkerSession>,
  entries: RosterEntry[],
) => {
  const scans = await mail.scanRests(tend, sessions, entries, HERE_ONLY)
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, HERE_ONLY)
  return mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)
}

test("a lane archived before it reported tells its supervisor so", async () => {
  const { roster, read } = rosterHolding([background({ archived: true })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss")), read())

  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "steer", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("was archived before reporting")
  expect(read()[0]!.completionMailedAt).toBe(CLOCK)
})

test("a lane whose session Tend confirms gone tells its supervisor once that it left", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [], { gone: ["sess-sub"] })
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(running("sess-boss"))

  await tick(mail, tend, sessions, read())
  await tick(mail, tend, sessions, read())

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("left this station before reporting")
})

test("a lane that reported and then was archived sends nothing more", async () => {
  const { roster, read } = rosterHolding([background({ archived: true })])
  const { tend, sent } = tendOver([
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done; PR #12.", createdAt: isoAt(-8 * SECOND) },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss")), read())

  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("a lane resting while its own sub-Worker works is parked; once that sub-Worker is accounted for, its rest is mailed", async () => {
  const grandchild = background({ slot: "deep", supervisor: "sess-sub", sessionId: "sess-deep", root: "boss" })
  const { roster, read } = rosterHolding([background(), grandchild])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub"), running("sess-deep")), read())
  expect(sent).toEqual([])

  await roster.patch("deep", (entry) => ({ ...entry, completionMailedAt: CLOCK }))
  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub"), running("sess-deep")), read())
  expect(sent.map((mailed) => mailed.id)).toEqual(["sess-boss"])
})

test("a sub-Worker's own rest goes up to the parked lane, not past it", async () => {
  const grandchild = background({ slot: "deep", supervisor: "sess-sub", sessionId: "sess-deep", root: "boss" })
  const { roster, read } = rosterHolding([background(), grandchild])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub"), resting("sess-deep")), read())

  expect(sent.map((mailed) => mailed.id)).toEqual(["sess-sub"])
})

test("an armed monitor parks a resting lane, one that acts included; a paused or silent one does not", async () => {
  const cases: [WaitingMonitor, number][] = [
    [monitorOn("sess-sub"), 0],
    [monitorOn("sess-sub", { when: "turns-alert" }), 0],
    [monitorOn("sess-sub", { paused: { at: CLOCK, reason: "three failures" } }), 1],
    [monitorOn("sess-sub", { when: "never" }), 1],
    [monitorOn("sess-sub", { enabled: false }), 1],
    [monitorOn("sess-other"), 1],
  ]
  for (const [monitor, mailed] of cases) {
    const { roster, read } = rosterHolding([background()])
    const { tend, sent } = tendOver()
    const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [monitor], fallbacks: NO_FALLBACKS })
    await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())
    expect(sent).toHaveLength(mailed)
  }
})

test("a lane idle before its first turn is mailed only once the grace has passed", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  let clock = at(0)
  const mail = createSupervisorMail({ roster: roster as never, now: () => new Date(clock).toISOString(), monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(running("sess-boss"), idleAt("sess-sub", 0))

  await tick(mail, tend, sessions, read())
  clock = at(NEVER_STARTED_GRACE_MS - SECOND)
  await tick(mail, tend, sessions, read())
  expect(sent).toEqual([])

  clock = at(NEVER_STARTED_GRACE_MS)
  await tick(mail, tend, sessions, read())
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("has not started its first turn")
})

test("a lane that starts its first turn within the grace is never mailed as unstarted", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  let clock = at(0)
  const mail = createSupervisorMail({ roster: roster as never, now: () => new Date(clock).toISOString(), monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), idleAt("sess-sub", 0)), read())
  clock = at(MINUTE)
  await tick(mail, tend, sessionsOf(running("sess-boss"), running("sess-sub")), read())
  clock = at(NEVER_STARTED_GRACE_MS + MINUTE)
  await tick(mail, tend, sessionsOf(running("sess-boss"), running("sess-sub")), read())

  expect(sent).toEqual([])
})

test("nothing is mailed to a supervisor that is no longer on the board", async () => {
  const { roster, read } = rosterHolding([background({ archived: true })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(), read())

  expect(sent).toEqual([])
})

test("a lane that ran a turn and then rested mails exactly one rest notice", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(running("sess-boss"), idleAt("sess-sub", 5))

  await tick(mail, tend, sessions, read())
  await tick(mail, tend, sessions, read())

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("came to rest without reporting")
})

test("the rest notice names the lane by its title, never by its goal", async () => {
  const goal = "Fix the thing.\n\nThen report back with the details and open a PR."
  const { roster, read } = rosterHolding([background({ goal })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(
    mail,
    tend,
    sessionsOf(running("sess-boss"), { id: "sess-sub", displayName: "worker:sub · Fix the thing", alive: false }),
    read(),
  )

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain('Worker lane "Fix the thing"')
  expect(sent[0]!.body).not.toContain("Then report back")
})

test("a lane interrupted by a daemon restart says so, never that it rested without reporting, and carries no failure", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [
    { item: { role: "agent", parts: [{ kind: "text", text: "working" }] } },
    { item: { role: "user", parts: [{ kind: "text", text: CONTINUE_INSTRUCTION }] } },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("was interrupted by a daemon restart and has not resumed; send it mail to continue it")
  expect(sent[0]!.body).not.toContain("without reporting")
  expect(sent[0]!.body).not.toContain("failed")
  expect(sent[0]!.body).not.toContain("{")
})

test("an unreported progress ping is mailed as a rest with its last message, never as finished", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "CI is still running" }] } }])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("CI is still running")
  expect(sent[0]!.body).not.toContain("finished")
})

test("a lane missing from Workers' sessions but still standing in Tend mails nothing", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "still going" }] } }], { status: "running" })
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss")), read())
  await tick(mail, tend, sessionsOf(running("sess-boss")), read())

  expect(sent).toEqual([])
  expect(read()[0]!.restNotifiedAt).toBeUndefined()
})

test("two rest cycles ending on the same last message send one notice", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Waiting on CI." }] } }])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())
  await tick(mail, tend, sessionsOf(running("sess-boss"), running("sess-sub")), read())
  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())

  expect(sent).toHaveLength(1)
  expect(read()[0]).toMatchObject({ completionMailedAt: CLOCK })
  expect(read()[0]!.restNotifiedAt).toBeDefined()
})

test("a rest cycle ending on a new last message sends a new notice", async () => {
  const { roster, read } = rosterHolding([background()])
  const items: unknown[] = [{ item: { role: "agent", parts: [{ kind: "text", text: "Waiting on CI." }] } }]
  const { tend, sent } = tendOver([], items)
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })

  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())
  await tick(mail, tend, sessionsOf(running("sess-boss"), running("sess-sub")), read())
  items.push({ item: { role: "agent", parts: [{ kind: "text", text: "CI failed on lint." }] } })
  await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())

  expect(sent.map((mailed) => mailed.body.includes("CI failed on lint."))).toEqual([false, true])
})

test("the restart continuation the daemon sends is the one rest notices recognise", () => {
  expect(DAEMON_CONTINUE_INSTRUCTION).toBe(CONTINUE_INSTRUCTION)
})

test("an interrupted rest claimed before a restart and mailed after it still says it was interrupted", async () => {
  const { roster, read } = rosterHolding([background({ restNotifiedAt: isoAt(-2 * MINUTE), restNotifiedRevision: 4, completionReported: false })])
  const { tend, sent } = tendOver([], [
    { item: { role: "agent", parts: [{ kind: "text", text: "working" }] } },
    { item: { role: "user", parts: [{ kind: "text", text: CONTINUE_INSTRUCTION }] } },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  await mail.mailCompletions(tend, sessions, await mail.claimRests({ sessions: [...sessions.values()] }, sessions, [], HERE_ONLY), HERE_ONLY)

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("was interrupted by a daemon restart")
})

test("a lane whose supervisor stands in another station but lives gets its rest notice", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const sessions = sessionsOf(resting("sess-sub"))
  const away = await supervisorsAway({ sessions: { await: async () => ({ kind: "timeout" }) } }, read(), [...sessions.values()])
  expect([...away]).toEqual(["sess-boss"])

  const scans = await mail.scanRests(tend, sessions, read(), away)
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans, away)
  await mail.mailCompletions(tend, sessions, claimed, away)

  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", tags: ["rest-notice"] })
  expect(read()[0]).toMatchObject({ supervisor: "sess-boss", completionMailedAt: CLOCK })
})

test("a supervisor Tend answers gone is not away, so its lane is not mailed", async () => {
  const { read } = rosterHolding([background()])
  const away = await supervisorsAway({ sessions: { await: async () => ({ kind: "session", state: "gone" }) } }, read(), [resting("sess-sub")])
  expect([...away]).toEqual([])
})

const idle = (id: string, backgroundTasks?: number): WorkerSession => ({
  id, displayName: id, alive: true,
  conversation: { program: "claude-code", status: "idle", revision: 4, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, ...(backgroundTasks === undefined ? {} : { backgroundTasks }) },
})

const quietMailOf = async (sub: WorkerSession) => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [], { status: "idle" })
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK, monitors: async () => [], fallbacks: NO_FALLBACKS })
  const pass = async (lane: WorkerSession) => {
    const sessions = sessionsOf(idle("sess-boss"), lane)
    const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, await mail.scanRests(tend, sessions, read(), HERE_ONLY), HERE_ONLY)
    await mail.mailCompletions(tend, sessions, claimed, HERE_ONLY)
  }
  await pass(sub)
  return { sent, pass }
}

test("an idle Worker still running background tasks is working, not quiet: its supervisor hears once they end and it is still idle without a report", async () => {
  const { sent, pass } = await quietMailOf(idle("sess-sub", 2))
  expect(sent).toEqual([])
  await pass(idle("sess-sub", 0))
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("came to rest without reporting")
})

test("against a daemon whose session summary has no background-task count, an idle Worker without a report still mails its supervisor", async () => {
  const { sent } = await quietMailOf(idle("sess-sub"))
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("came to rest without reporting")
})
