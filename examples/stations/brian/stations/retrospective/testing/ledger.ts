
import type { LedgerRecord } from "../lib/ledger"

export const NOW = "2026-09-15T10:00:00Z"

const HOUR_MS = 3_600_000
const hoursAgo = (now: number, hours: number): number => now - hours * HOUR_MS

export type FixtureRecord = LedgerRecord & { window: "inside" | "tooYoung" | "tooOld" }

export const fixtureLedger = (now: number = Date.parse(NOW)): FixtureRecord[] => [
  { window: "tooOld", at: hoursAgo(now, 9 * 24), station: "backlog", lane: "spec", subject: { id: "THE-4260", url: "https://linear.app/the/issue/THE-4260", title: "Rename the relay" }, stamp: "t-4260", land: true, why: "one-line rename, the ticket named the file", session: "sess-old" },
  { window: "inside", at: hoursAgo(now, 6 * 24), station: "backlog", lane: "start", subject: { id: "THE-4290", url: "https://linear.app/the/issue/THE-4290", title: "Fold the sidebar" }, stamp: "t-4290", land: false, why: "touches the auth middleware", session: "sess-4290" },
  { window: "inside", at: hoursAgo(now, 5 * 24), station: "fixers", lane: "fix", subject: { id: "#5190", url: "https://github.com/acme/repo/pull/5190", title: "Bump the relay version" }, stamp: "a".repeat(40), land: true, why: "one-line version bump, tests green", session: "sess-5190" },
  { window: "inside", at: hoursAgo(now, 3 * 24), station: "fixers", lane: "review", subject: { id: "#5172", url: "https://github.com/acme/repo/pull/5172", title: "Move the deadline to the events table" }, stamp: "b".repeat(40), land: false, why: "touches the deadline migration", session: "sess-5172" },
  { window: "inside", at: hoursAgo(now, 2 * 24), station: "backlog", lane: "spec", subject: { id: "THE-4277", url: "", title: "Emit Deadline events" }, stamp: "t-4277", land: true, why: "one screen, the ticket named the file", session: "sess-4277" },
  { window: "tooYoung", at: hoursAgo(now, 12), station: "fixers", lane: "fix", subject: { id: "#5201", url: "https://github.com/acme/repo/pull/5201", title: "Retry the relay handshake" }, stamp: "c".repeat(40), land: true, why: "two lines, the test names the retry", session: "sess-5201" },
]

export const recordOf = ({ window: _window, ...record }: FixtureRecord): LedgerRecord => record

export const insideWindow = (records: readonly FixtureRecord[]): LedgerRecord[] => records.filter((record) => record.window === "inside").map(recordOf)
