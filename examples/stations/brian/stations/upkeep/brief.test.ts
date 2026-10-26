import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { Glob } from "bun"
import { expect, test } from "bun:test"
import type { Report, ReportFiling } from "tend"

import { buildBrief, handedMail, holdWords, rebuildWords, reporterAnswerWords, yourReportWords } from "./brief"
import type { Case, Size, Spec } from "./memory"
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

const REPO = resolve(import.meta.dir, "../../../../..")

test("the uplifter skill's gates run the repo-wide tests that read station source, which a station-only change never touches", () => {
  expect(upkeepSkill).toContain(`\`env -u CLAUDECODE bun test ${STATION_SOURCE_TESTS.join(" ")}\``)
  for (const path of ["tooling/station-vocabulary.test.ts", "tooling/visual/src/harness-browser-safe.test.ts", "packages/kit/src/optimistic-by-default.test.ts"]) {
    expect(STATION_SOURCE_TESTS).toContain(path)
  }
  for (const path of STATION_SOURCE_TESTS) expect(existsSync(join(REPO, path))).toBe(true)
})

test("every test outside examples/ that imports station source is among the skill's station gates", async () => {
  const importers: string[] = []
  for (const root of ["tooling", "packages"]) {
    for await (const path of new Glob("**/*.test.{ts,tsx}").scan({ cwd: join(REPO, root) })) {
      if (path.includes("node_modules/")) continue
      const text = await Bun.file(join(REPO, root, path)).text()
      if (/from\s+["'][./]*examples\/stations\//.test(text)) importers.push(`${root}/${path}`)
    }
  }
  expect(importers.length).toBeGreaterThan(0)
  for (const path of importers) {
    expect(STATION_SOURCE_TESTS.some((gate) => path === gate || path.startsWith(`${gate}/`))).toBe(true)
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
  ({ id: `R-${number}`, origin: { kind: "report", machine: "local", number }, title: `Report ${number}`, phase: "reading", builder: null, spec: null, outcome: { kind: "open" }, filings: 5, told: [], handed: false, question: null, asked: null, queuedAt: null, startFailure: null })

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
