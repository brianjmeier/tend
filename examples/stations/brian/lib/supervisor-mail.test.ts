/**
 * What the rest scan counts as a report (WC-12). A background lane's queue
 * mail to its own supervisor is authored as the station station, so the
 * supervisor's mailbox never shows the lane's own author; the roster stamp
 * stands in for it. The mailbox rule the daemon-direct path relies on stays.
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

type Mail = { id: string; revision: number; from: { kind: string; sessionId?: string }; body: string; createdAt: string }

const tendOver = (mailbox: Mail[] = []) => {
  const sent: { id: string; body: string }[] = []
  const tend = {
    sessions: {
      messages: async () => ({ messages: mailbox, nextRevision: mailbox.length }),
      transcript: async () => ({ items: [], status: "exited" }),
      send: async (input: { id: string; body: string }) => {
        sent.push(input)
      },
    },
  } as unknown as WorkerTend
  return { tend, sent }
}

test("a background lane that queue-mailed its own supervisor rests as reported — the success envelope, never the without-reporting alarm", async () => {
  const { roster, read } = rosterHolding([background({ reportedToSupervisorAt: "2026-09-21T15:27:52.000Z" })])
  const { tend, sent } = tendOver()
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

test("the same lane with no stamp and no agent mail keeps the alarm", async () => {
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
  expect(sent[0]!.body).toContain("came to rest without reporting")
  expect(sent[0]!.body).not.toContain("reported and returned")
})

test("the stamp goes with the rest cycle once the lane works again", async () => {
  const { roster, read } = rosterHolding([
    background({
      restNotifiedAt: "2026-09-21T15:20:00.000Z",
      restNotifiedRevision: 3,
      completionReported: true,
      completionMailedAt: "2026-09-21T15:21:00.000Z",
      reportedToSupervisorAt: "2026-09-21T15:19:00.000Z",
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
  expect(entry.reportedToSupervisorAt).toBeUndefined()
  expect(entry.restNotifiedAt).toBeUndefined()
  expect(entry.result).toBeUndefined()
})

test("a report the lane's own session mailed the supervisor directly still counts with no stamp", async () => {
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
