import { expect, test } from "bun:test"
import type { Report, ReportFiling } from "tend"

import { buildBrief, groupsWords, handedMail, holdWords, rebuildWords, reporterAnswerWords, WATCHER_BRIEF, yourReportWords } from "./brief"
import type { Case, GroupSeen, Size, Spec } from "./memory"
import { STATION_SOURCE_TESTS, upkeepSkill } from "./skill"

const SETUP = "/Users/someone/dev/ai-sharing/brian-setup/tend/contexts"
const held = { id: "R-9", title: "A Worker lands" } as Case
const specOf = (size: Size): Spec => ({ problem: "p", cause: "c", change: "x", tests: "t", size })
const briefsOf = (size: Size): string[] => [buildBrief(held, specOf(size), null, SETUP), rebuildWords(held, specOf(size), SETUP)]

test("every build brief syncs the live setup with sync-setup once the fix is on tend main, and none mirrors by hand while building", () => {
  for (const brief of [...briefsOf("reload"), ...briefsOf("install")]) {
    expect(brief).toContain(`bun examples/stations/brian/scripts/sync-setup.ts ${SETUP}`)
    expect(brief).toContain("Never copy station code into the live setup while you build")
    expect(brief).not.toContain("mirror it into")
  }
})

test("every build brief tells the builder to stop and hold as already landed when its case's ticket is on origin/main", () => {
  for (const brief of [...briefsOf("reload"), ...briefsOf("install")]) {
    expect(brief).toContain("origin/main")
    expect(brief).toContain("`R-9 · UPK-`")
    expect(brief).toContain("stop at once and call `actions.upkeep.hold` with \"already landed\"")
  }
})

test("an install-size brief says station code reaches Brian before his install, so what it newly calls is feature-detected; a reload brief does not", () => {
  for (const brief of briefsOf("install")) {
    expect(brief).toContain("feature-detected")
    expect(brief).toContain("falls back to today's behaviour")
  }
  for (const brief of briefsOf("reload")) expect(brief).not.toContain("feature-detected")
})

test("the uplifter skill names the sync and the install rule, and no hand mirroring", () => {
  expect(upkeepSkill).toContain("scripts/sync-setup.ts")
  expect(upkeepSkill).toContain("feature-detected")
  expect(upkeepSkill).toContain("Never copy station code into the live setup while you build")
  expect(upkeepSkill).not.toContain("mirror it into")
})

test("the uplifter skill's gates run the repo-wide tests that read station source, which a station-only change never touches", () => {
  expect(upkeepSkill).toContain(`\`env -u CLAUDECODE bun test ${STATION_SOURCE_TESTS.join(" ")}\``)
  for (const path of ["tooling/station-vocabulary.test.ts", "tooling/visual/src/harness-browser-safe.test.ts", "packages/kit/src/optimistic-by-default.test.ts"]) {
    expect(STATION_SOURCE_TESTS).toContain(path)
  }
})

const MESSAGE_AT_MOST = 16 * 1024
const bytesOf = (text: string) => new TextEncoder().encode(text).length
const bigFiling = (index: number): ReportFiling => ({
  by: "agent", at: `2026-10-22T20:5${index % 10}:00.000Z`,
  session: { id: `sess-${index}`, callsign: "steady-whale", displayName: "Upkeep keeper", stationId: "upkeep", stationVersion: "88", program: "claude-code", model: "Opus" },
  calls: Array.from({ length: 5 }, (_, call) => ({ operation: "board.read", input: { board: "b".repeat(2000), call }, outcome: "succeeded", answer: null, at: "2026-10-22T20:58:18.485Z" })),
  title: `Filing ${index} title`, tried: "Handed reports to the keeper.", happened: "x".repeat(600), expected: "It fits.", evidence: ["e".repeat(400)],
})
const bigReport = (number: number, filings: number): Report =>
  ({ machine: "local", number, revision: number, title: `Report ${number}`, build: "0.0.1", fold: "f", count: filings, filings: Array.from({ length: filings }, (_, index) => bigFiling(index)) })
const caseOf = (number: number): Case =>
  ({ id: `R-${number}`, origin: { kind: "report", machine: "local", number }, title: `Report ${number}`, phase: "reading", builder: null, spec: null, outcome: { kind: "open" }, filings: 5, told: [], handed: false, question: null, boardAsk: null, asked: null, queuedAt: null, startFailure: null, stopped: false, revived: false })

test("eight large reports pack into a keeper mail under the message limit; the rest wait for the next one", () => {
  const cases = Array.from({ length: 8 }, (_, index) => ({ held: caseOf(index + 1), report: bigReport(index + 1, 5) }))
  expect(cases.map(({ report }) => bytesOf(JSON.stringify(report))).reduce((sum, bytes) => sum + bytes, 0)).toBeGreaterThan(MESSAGE_AT_MOST * 2)
  const mail = handedMail(cases)
  expect(bytesOf(mail.words)).toBeLessThanOrEqual(MESSAGE_AT_MOST)
  expect(mail.ids.length).toBeGreaterThan(0)
  expect(mail.ids.length).toBeLessThan(8)
  expect(mail.ids).toEqual(cases.slice(0, mail.ids.length).map(({ held }) => held.id))
  expect(mail.words).toContain("+4 more filings, same trouble")
  expect(mail.words).not.toContain(`"call":3`)
  expect(mail.words).not.toContain("b".repeat(400))
  const rest = handedMail(cases.slice(mail.ids.length))
  expect(bytesOf(rest.words)).toBeLessThanOrEqual(MESSAGE_AT_MOST)
  expect(rest.ids[0]).toBe(cases[mail.ids.length]!.held.id)
})

test("a single 40 KiB report is cut, and the mail names where to read it in full", () => {
  const huge = { ...bigReport(23, 1), filings: [{ ...bigFiling(0), evidence: Array.from({ length: 400 }, () => "z".repeat(100)) }] }
  const mail = handedMail([{ held: caseOf(23), report: huge }])
  expect(mail.ids).toEqual(["R-23"])
  expect(bytesOf(mail.words)).toBeLessThanOrEqual(MESSAGE_AT_MOST)
  expect(mail.words).toContain("… (cut; read report 23 on local in full)")
})

test("the keeper's and reporters' other mails built from report text fit too", () => {
  const long = "w".repeat(40 * 1024)
  for (const words of [holdWords(caseOf(1), long), reporterAnswerWords(caseOf(1), "sess-1", long), yourReportWords({ ...caseOf(1), origin: { kind: "you", at: 1, page: long } })]) {
    expect(bytesOf(words)).toBeLessThanOrEqual(MESSAGE_AT_MOST)
    expect(words).toContain("(cut")
  }
})

test("each log group the watcher hears names when it first and last logged, and a recurring one says so; the watcher puts the last time in each report", () => {
  const seen = (key: string, recurring: boolean): GroupSeen =>
    ({ key, machine: "local", kind: "error", message: `${key} failed`, count: 857, detail: [], firstAt: "2026-10-22T16:09:00.000Z", lastAt: "2026-10-26T22:58:00.000Z", recurring, subjects: [], moreSubjects: 0 })
  const words = groupsWords([seen("landing", false), seen("relay", true)])
  expect(words).toContain("1. local · error · ×857 · first 2026-10-22T16:09:00.000Z · last 2026-10-26T22:58:00.000Z\n")
  expect(words).toContain("2. local · error · ×857 · first 2026-10-22T16:09:00.000Z · last 2026-10-26T22:58:00.000Z · recurring")
  expect(WATCHER_BRIEF).toContain("last seen <time>")
})

test("a group spanning several sessions gives its count across them and each session's own count, never the group's count as one session's (R-267)", () => {
  const group: GroupSeen = {
    key: "mail", machine: "brian@dev-brian", kind: "error", message: '[tend] mail could not be delivered to "sess-2d37149b-f53a":',
    detail: ['The session "sess-2d37149b-f53a" is resting — revive it first.'], count: 344,
    firstAt: "2026-10-21T08:00:00.000Z", lastAt: "2026-10-27T21:20:46.000Z", recurring: false,
    subjects: [
      { id: "sess-2d37149b-f53a", count: 2, firstAt: "2026-10-27T21:20:45.000Z", lastAt: "2026-10-27T21:20:46.000Z" },
      { id: "sess-481fd624-aaaa", count: 6, firstAt: "2026-10-26T10:00:00.000Z", lastAt: "2026-10-26T10:05:00.000Z" },
    ],
    moreSubjects: 40,
  }
  const words = groupsWords([group])
  expect(words).toContain("1. brian@dev-brian · error · 344 times across 42 sessions since 2026-10-21T08:00:00.000Z · last 2026-10-27T21:20:46.000Z\n")
  expect(words).toContain("sess-2d37149b-f53a 2 times, last at 2026-10-27T21:20:46.000Z; sess-481fd624-aaaa 6 times, last at 2026-10-26T10:05:00.000Z; +40 more")
  expect(words).not.toContain("×344")
  expect(WATCHER_BRIEF).toContain("<N> times across <M> sessions since <first>; <session> <K> times, last at <time>")
  expect(WATCHER_BRIEF).toContain("never the group's count as one session's")
})

test("a group from a daemon that names no subjects keeps today's count line", () => {
  const group: GroupSeen = { key: "relay", machine: "local", kind: "error", message: "relay failed", detail: [], count: 3, firstAt: "a", lastAt: "b", recurring: false, subjects: [], moreSubjects: 0 }
  expect(groupsWords([group])).toContain("1. local · error · ×3 · first a · last b\n")
})
