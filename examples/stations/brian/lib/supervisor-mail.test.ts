/**
 * What the rest scan counts as a report (WC-12, WC-19): any mail the lane's
 * own session sent its supervisor this cycle. The daemon signs mail with its
 * sender, so the mailbox alone answers; no stamp stands in for it.
 */

import { expect, test } from "bun:test"

import type { RosterEntry } from "./roster-entry"
import { createSupervisorMail } from "./supervisor-mail"
import type { WorkerSession, WorkerTend } from "./worker-tend"

const CLOCK = "2026-09-21T15:28:00.000Z"

const background = (over: Partial<RosterEntry> = {}): RosterEntry => ({
  slot: "sub",
  role: "background",
  origin: { kind: "session", sessionId: "sess-boss" },
  supervisor: "sess-boss",
  root: "boss",
  goal: "Fix the thing.",
  sessionId: "sess-sub",
  workspace: { mode: "isolated", cwd: "/work/sub", repository: "tend", branch: "main" },
  createdAt: "2026-09-21T15:00:00.000Z",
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

const tendOver = (mailbox: Mail[] = []) => {
  const sent: { id: string; body: string; delivery: string; tags?: string[] }[] = []
  const tend = {
    sessions: {
      messages: async () => ({ messages: mailbox, nextRevision: mailbox.length }),
      transcript: async () => ({ items: [], status: "exited" }),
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
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done; PR #12.", createdAt: "2026-09-21T15:27:52.000Z" },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })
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
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })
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

test("mail from anyone but the lane's own session is no report", async () => {
  const { roster, read } = rosterHolding([background()])
  const { tend } = tendOver([
    { id: "m1", revision: 1, from: { kind: "station", stationId: "workers" }, body: "Done.", createdAt: "2026-09-21T15:27:52.000Z" },
    { id: "m2", revision: 2, from: { kind: "agent", sessionId: "sess-other" }, body: "Done.", createdAt: "2026-09-21T15:27:53.000Z" },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans[0]).toMatchObject({ reported: false })
})

test("a launch that failed tells the supervisor once, tagged a launch failure", async () => {
  const { roster, read } = rosterHolding([background({ sessionId: undefined, launchFailure: { at: "2026-09-21T15:10:00.000Z", message: "no such repository" } })])
  const { tend, sent } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })

  expect(await mail.mailLaunchFailures(tend, sessionsOf(running("sess-boss")), read())).toEqual([])
  expect(sent).toEqual([{
    id: "sess-boss",
    body: 'Worker delegation "Fix the thing." (sub) failed before it started: no such repository. Failure claim 2026-09-21T15:10:00.000Z.',
    delivery: "queue",
    tags: ["launch-failure"],
  }])
  expect(read()[0]!.launchFailureMailedAt).toBe(CLOCK)
})

test("the rest cycle's facts go once the lane works again", async () => {
  const { roster, read } = rosterHolding([
    background({
      restNotifiedAt: "2026-09-21T15:20:00.000Z",
      restNotifiedRevision: 3,
      completionReported: true,
      completionMailedAt: "2026-09-21T15:21:00.000Z",
      result: { status: "succeeded", at: "2026-09-21T15:19:00.000Z", summary: "Worker reported and returned." },
    }),
  ])
  const { tend } = tendOver()
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })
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
    { id: "m1", revision: 1, from: { kind: "agent", sessionId: "sess-sub" }, body: "Done.", createdAt: "2026-09-21T15:27:52.000Z" },
  ])
  const mail = createSupervisorMail({ roster: roster as never, now: () => CLOCK })
  const sessions = sessionsOf(resting("sess-boss"), resting("sess-sub"))

  const scans = await mail.scanRests(tend, sessions, read())
  expect(scans).toHaveLength(1)
  expect(scans[0]).toMatchObject({ reported: true })
  expect(scans[0]!.result?.summary).toBe("Worker reported and returned.")
})
