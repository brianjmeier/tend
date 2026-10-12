
import { MINUTE, SECOND, testClock } from "tend/testing"
import { expect, test } from "bun:test"

import type { RosterEntry } from "./roster-entry"
import { createSupervisorMail, NEVER_STARTED_GRACE_MS, type WaitingMonitor } from "./supervisor-mail"
import type { WorkerSession, WorkerTend } from "./worker-tend"

const at = testClock({ startsAt: Date.parse("2026-09-21T15:28:00.000Z") }).at
const isoAt = (offset: number) => new Date(at(offset)).toISOString()
const CLOCK = isoAt(0)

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

const tendOver = (mailbox: Mail[] = [], items: readonly unknown[] = []) => {
  const sent: { id: string; body: string; delivery: string; tags?: string[] }[] = []
  const tend = {
    sessions: {
      messages: async () => ({ messages: mailbox, nextRevision: mailbox.length }),
      transcript: async () => ({ items, status: "exited" }),
      send: async (input: { id: string; body: string; delivery: string; tags?: string[] }) => {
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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ slot: "sub", sessionId: "sess-sub", reported: true })
  expect(scans[0]!.result?.summary).toBe("Worker reported and returned.")

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  expect(claimed).toHaveLength(1)
  expect(claimed[0]!.result?.summary).toBe("Worker reported and returned.")

  await mail.mailCompletions(tend, sessions, claimed)
  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("the same lane with no mail of its own keeps the alarm, tagged a rest notice and with no result attached", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: false })
  expect(scans[0]!.result?.summary).toBe("Worker came to rest without reporting.")

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  await mail.mailCompletions(tend, sessions, claimed)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "queue", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("came to rest without reporting")
  expect(sent[0]!.body).not.toContain("reported and returned")
  expect(sent[0]!.body).not.toContain("{")
})

test("a lane that rests with a last message mails it to its supervisor as the report", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: false, finalMessage: "Opened draft PR #12" })

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  await mail.mailCompletions(tend, sessions, claimed)

  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "queue", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("finished")
  expect(sent[0]!.body).toContain("Opened draft PR #12")
  expect(sent[0]!.body).not.toContain("came to rest without reporting")
})

test("a rest claimed before a restart and mailed after it still carries the lane's last message", async () => {
  const { roster, read } = rosterHolding([background({ restNotifiedAt: isoAt(-2 * MINUTE), restNotifiedRevision: 4, completionReported: false })])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, [])
  expect(claimed).toHaveLength(1)
  await mail.mailCompletions(tend, sessions, claimed)

  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toContain("finished")
  expect(sent[0]!.body).toContain("Opened draft PR #12")
  expect(read()[0]!.completionMailedAt).toBe(CLOCK)
})

test("a lane that failed still gets the failure envelope, never the finished form", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "It broke." }], detail: { role: "assistant", stopReason: "error", errorMessage: "503: model unavailable" } } }])
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  await mail.mailCompletions(tend, sessions, claimed)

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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans[0]).toMatchObject({ reported: true })
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  await mail.mailCompletions(tend, sessions, claimed)

  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("mail from anyone but the lane's own session is no report", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend } = tendOver([
    { id: "m1", revision: 1, from: { kind: "station", stationId: "workers" }, body: "Done.", createdAt: isoAt(-8 * SECOND) },
    { id: "m2", revision: 2, from: { kind: "agent", sessionId: "sess-other" }, body: "Done.", createdAt: isoAt(-7 * SECOND) },
  ])
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans[0]).toMatchObject({ reported: false })
})

test("a launch that failed tells the supervisor once, tagged a launch failure", async () => {
  const { roster, read } = rosterHolding([background({ sessionId: undefined, launchFailure: { at: isoAt(-18 * MINUTE), message: "no such repository" } })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  expect(await mail.mailLaunchFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([{
    id: "sess-boss",
    body: `Worker delegation "Fix the thing." (sub) failed before it started: no such repository. Failure claim ${isoAt(-18 * MINUTE)}.`,
    delivery: "queue",
    tags: ["launch-failure"],
  }])
  expect(read()[0]!.launchFailureMailedAt).toBe(CLOCK)
})

test("a leaving failure mails the session that asked, once", async () => {
  const { roster, read } = rosterHolding([background({
    leaving: { at: isoAt(-20 * MINUTE), reach: "worker", by: { kind: "session", sessionId: "sess-boss" } },
    leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" },
  })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([{
    id: "sess-boss",
    body: `Worker "Fix the thing." (sub) could not leave: the clone was busy. Tend retries its archive on every pass and keeps its clone until it goes. Leaving claim ${isoAt(-18 * MINUTE)}.`,
    delivery: "queue",
    tags: ["leaving-failure"],
  }])
  expect(read()[0]!.leavingFailureMailedAt).toBe(CLOCK)

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toHaveLength(1)
})

test("a leaving failure no session asked for is mailed to nobody", async () => {
  const { roster, read } = rosterHolding([
    background({ slot: "by-user", leaving: { at: isoAt(-20 * MINUTE), reach: "worker", by: { kind: "user" } }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
    background({ slot: "no-by", leaving: { at: isoAt(-20 * MINUTE), reach: "worker" }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
    background({ slot: "gone", leaving: { at: isoAt(-20 * MINUTE), reach: "worker", by: { kind: "session", sessionId: "sess-gone" } }, leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" } }),
  ])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  expect(await mail.mailLeavingFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([])
  expect(read().map((entry) => entry.leavingFailureMailedAt)).toEqual([undefined, undefined, undefined])
})

test("a leaving failure a Worker later left anyway is mailed to nobody", async () => {
  const { roster, read } = rosterHolding([background({
    archived: true,
    leaving: { at: isoAt(-20 * MINUTE), reach: "worker", by: { kind: "session", sessionId: "sess-boss" } },
    leavingFailure: { at: isoAt(-18 * MINUTE), message: "the clone was busy" },
  })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(running("sess-boss"), running("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toEqual([])
  await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)

  const entry = read()[0]!
  expect(entry.restNotifiedAt).toBeUndefined()
  expect(entry.result).toBeUndefined()
})

test("a report sent through one of Workers' actions is signed by the lane too, and counts", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend } = tendOver([
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done.", createdAt: isoAt(-8 * SECOND) },
  ])
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: true })
  expect(scans[0]!.result?.summary).toBe("Worker reported and returned.")
})

const idleAt = (id: string, revision: number): WorkerSession => ({
  id,
  displayName: id,
  alive: true,
  conversation: { program: "pi", status: "idle", revision, epoch: 1, pendingRequests: 0 },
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
  const scans = await mail.scanRests(tend, sessions, entries)
  const claimed = await mail.claimRests({ sessions: [...sessions.values()] }, sessions, scans)
  return mail.mailCompletions(tend, sessions, claimed)
}

test("a lane archived before it reported tells its supervisor so", async () => {
  const { roster, read } = rosterHolding([background({ archived: true })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  await tick(mail, tend, sessionsOf(running("sess-boss")), read())

  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-boss", delivery: "queue", tags: ["rest-notice"] })
  expect(sent[0]!.body).toContain("was archived before reporting")
  expect(read()[0]!.completionMailedAt).toBe(CLOCK)
})

test("a lane whose session left the station tells its supervisor once", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  await tick(mail, tend, sessionsOf(running("sess-boss")), read())

  expect(sent).toEqual([])
  expect(read()[0]).toMatchObject({ completionReported: true, completionMailedAt: CLOCK })
})

test("a lane resting while its own sub-Worker works is parked; once that sub-Worker is accounted for, its rest is mailed", async () => {
  const grandchild = background({ slot: "deep", supervisor: "sess-sub", sessionId: "sess-deep", root: "boss" })
  const { roster, read } = rosterHolding([background(), grandchild])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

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
    const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [monitor] })
    await tick(mail, tend, sessionsOf(running("sess-boss"), resting("sess-sub")), read())
    expect(sent).toHaveLength(mailed)
  }
})

test("a lane idle before its first turn is mailed only once the grace has passed", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  let clock = at(0)
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => new Date(clock).toISOString(), monitors: async () => [] })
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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => new Date(clock).toISOString(), monitors: async () => [] })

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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

  await tick(mail, tend, sessionsOf(), read())

  expect(sent).toEqual([])
})

test("a lane that ran a turn and then rested mails exactly one rest notice", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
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
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })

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

const gowned = (over: Partial<RosterEntry> = {}): RosterEntry => ({
  slot: "iso",
  role: "frontline",
  origin: { kind: "user" },
  supervisor: null,
  root: "iso",
  goal: "Fix the thing.",
  sessionId: "sess-worker",
  workspace: { mode: "conversation" },
  leadRelayAt: isoAt(-3 * MINUTE),
  ...over,
})

const leadOfOn = (lead: string) => (sessions: ReadonlyMap<string, WorkerSession>) => (sessions.has(lead) ? lead : null)

const restingWorker = (id: string): WorkerSession => ({ id, displayName: "worker:iso · Fix the thing", alive: false })

test("a Worker the Lead relayed to rests: its last message is carried to the Lead once", async () => {
  const { roster, read } = rosterHolding([gowned()])
  const { tend, sent } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ leadOf: leadOfOn("sess-lead"), roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-lead"), restingWorker("sess-worker"))

  const carries = await mail.scanLeadCarries(tend, sessions, read())
  expect(carries).toHaveLength(1)
  expect(carries[0]).toMatchObject({ slot: "iso", sessionId: "sess-worker", lead: "sess-lead", relayAt: isoAt(-3 * MINUTE), finalMessage: "Opened draft PR #12" })

  const claimed = await mail.claimLeadCarries({ sessions: [...sessions.values()] }, sessions, carries)
  expect(claimed).toHaveLength(1)
  expect(read()[0]!.leadCarriedAt).toBe(CLOCK)

  await mail.mailLeadCarries(tend, claimed)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ id: "sess-lead", delivery: "queue", tags: ["lead-carry"] })
  expect(sent[0]!.body).toContain("rested after your relay")
  expect(sent[0]!.body).toContain("Opened draft PR #12")
  expect(sent[0]!.body).toContain(`Relay claim ${isoAt(-3 * MINUTE)}.`)
})

test("a second scan after the carry carries nothing", async () => {
  const { roster, read } = rosterHolding([gowned()])
  const { tend } = tendOver([], [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }])
  const mail = createSupervisorMail({ leadOf: leadOfOn("sess-lead"), roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-lead"), restingWorker("sess-worker"))

  const carries = await mail.scanLeadCarries(tend, sessions, read())
  await mail.claimLeadCarries({ sessions: [...sessions.values()] }, sessions, carries)

  expect(await mail.scanLeadCarries(tend, sessions, read())).toEqual([])
})

test("a Worker still working after the relay is not carried", async () => {
  const { roster, read } = rosterHolding([gowned()])
  const { tend } = tendOver()
  const mail = createSupervisorMail({ leadOf: leadOfOn("sess-lead"), roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-lead"), running("sess-worker"))

  expect(await mail.scanLeadCarries(tend, sessions, read())).toEqual([])
})

test("a Worker whose relay stamp is already carried is not carried again", async () => {
  const { roster, read } = rosterHolding([gowned({ leadCarriedAt: isoAt(-1 * MINUTE) })])
  const { tend } = tendOver()
  const mail = createSupervisorMail({ leadOf: leadOfOn("sess-lead"), roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-lead"), restingWorker("sess-worker"))

  expect(await mail.scanLeadCarries(tend, sessions, read())).toEqual([])
})

test("no Lead standing carries nothing and stamps nothing", async () => {
  const { roster, read } = rosterHolding([gowned()])
  const { tend } = tendOver()
  const mail = createSupervisorMail({ leadOf: () => null, roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(restingWorker("sess-worker"))

  const carries = await mail.scanLeadCarries(tend, sessions, read())
  expect(carries).toEqual([])
  const claimed = await mail.claimLeadCarries({ sessions: [...sessions.values()] }, sessions, carries)
  expect(claimed).toEqual([])
  expect(read()[0]!.leadCarriedAt).toBeUndefined()
})

test("a carry whose send throws leaves the entry unclaimed and reports a failure", async () => {
  const { roster, read } = rosterHolding([gowned()])
  const tend = {
    sessions: {
      transcript: async () => ({ items: [{ item: { role: "agent", parts: [{ kind: "text", text: "Opened draft PR #12" }] } }], status: "exited" }),
      send: async () => { throw new Error("The Lead is gone.") },
    },
  } as unknown as WorkerTend
  const mail = createSupervisorMail({ leadOf: leadOfOn("sess-lead"), roster: roster as never, now: () => CLOCK, monitors: async () => [] })
  const sessions = sessionsOf(resting("sess-lead"), restingWorker("sess-worker"))

  const carries = await mail.scanLeadCarries(tend, sessions, read())
  const claimed = await mail.claimLeadCarries({ sessions: [...sessions.values()] }, sessions, carries)
  expect(read()[0]!.leadCarriedAt).toBe(CLOCK)

  const failures = await mail.mailLeadCarries(tend, claimed)
  expect(failures).toHaveLength(1)
  expect(failures[0]).toMatchObject({ slot: "iso" })
  expect(read()[0]!.leadCarriedAt).toBeUndefined()
})
