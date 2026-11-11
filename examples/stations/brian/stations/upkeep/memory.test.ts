import { expect, test } from "bun:test"
import type { LogGroup, LogGroupListing } from "tend"

import { STATE_FILE, WATCH_EVERY_MS, watcherPassed, type State } from "./memory"

const PASS = Date.parse("2026-10-26T23:00:00.000Z")
const MINUTE = 60 * 1000

const olderGroup = (key: string, count: number, lastAt: number) =>
  ({ key, kind: "error" as const, message: `${key} failed`, detail: [], count, firstAt: "2026-10-22T16:09:00.000Z", lastAt: new Date(lastAt).toISOString() })

const group = (key: string, count: number, lastAt: number): LogGroup => ({ ...olderGroup(key, count, lastAt), subjects: [], moreSubjects: 0 }) as LogGroup

const listing = (...groups: LogGroup[]): LogGroupListing => ({ hosts: [{ machine: "local", local: true, groups }], unreachable: [] })

const passedAt = (lastPassAt: number | null, seen: readonly string[] = []): State => {
  const empty = STATE_FILE.empty
  return { ...empty, watcher: { ...empty.watcher, seen, lastPassAt } }
}

test("a never-seen group whose last line is older than the previous pass is not fresh", () => {
  const { fresh, state } = watcherPassed(passedAt(PASS), PASS + WATCH_EVERY_MS, listing(group("landing", 8, PASS - 4 * 24 * 60 * MINUTE)))
  expect(fresh).toEqual([])
  expect(state.watcher.seen).toEqual([])
})

test("a never-seen group with a line after the previous pass is fresh and carries its first and last time", () => {
  const { fresh } = watcherPassed(passedAt(PASS), PASS + WATCH_EVERY_MS, listing(group("relay", 2, PASS + MINUTE)))
  expect(fresh).toEqual([{ key: "local\nrelay", machine: "local", kind: "error", message: "relay failed", count: 2, detail: [], firstAt: "2026-10-22T16:09:00.000Z", lastAt: new Date(PASS + MINUTE).toISOString(), recurring: false, subjects: [], moreSubjects: 0 }])
})

test("a seen group that logged again after the previous pass is sent again as recurring; one that stayed quiet is not", () => {
  const { fresh } = watcherPassed(passedAt(PASS, ["local\nrelay", "local\nquiet"]), PASS + WATCH_EVERY_MS, listing(group("relay", 9, PASS + MINUTE), group("quiet", 3, PASS - MINUTE)))
  expect(fresh.map((seen) => [seen.key, seen.recurring])).toEqual([["local\nrelay", true]])
})

test("with no previous pass only groups that logged in the last watch interval and its margin are fresh", () => {
  const at = PASS
  const { fresh } = watcherPassed(passedAt(null), at, listing(group("recent", 1, at - WATCH_EVERY_MS), group("old", 857, at - 3 * 24 * 60 * MINUTE)))
  expect(fresh.map((seen) => seen.key)).toEqual(["local\nrecent"])
})

test("a group carries the subjects it names, and a daemon that names none gives the watcher none (R-267)", () => {
  const subjects = [{ id: "sess-a", count: 3, firstAt: "2026-10-26T23:00:30.000Z", lastAt: new Date(PASS + MINUTE).toISOString() }]
  const named = { ...olderGroup("mail", 5, PASS + MINUTE), subjects, moreSubjects: 2 } as LogGroup
  const older = olderGroup("relay", 2, PASS + MINUTE) as unknown as LogGroup
  const { fresh } = watcherPassed(passedAt(PASS), PASS + WATCH_EVERY_MS, listing(named, older))
  expect(fresh.map((seen) => [seen.key, seen.subjects, seen.moreSubjects])).toEqual([["local\nmail", subjects, 2], ["local\nrelay", [], 0]])
})

test("uplifters start on the name Claude Code offers, and a file still holding the old default's full id reads as that name; a chosen pick is kept", () => {
  expect(STATE_FILE.empty.agents.uplifter).toEqual({ program: "claude-code", model: "opus" })
  const stored = (uplifter: { program: string; model: string }) => STATE_FILE.decode({ ...(STATE_FILE.encode(STATE_FILE.empty) as object), agents: { uplifter, watcher: STATE_FILE.empty.agents.watcher } })
  expect(stored({ program: "claude-code", model: "claude-opus-5-5" }).agents.uplifter).toEqual({ program: "claude-code", model: "opus" })
  expect(stored({ program: "claude-code", model: "sonnet" }).agents.uplifter).toEqual({ program: "claude-code", model: "sonnet" })
})
