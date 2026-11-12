import { afterEach, expect, test } from "bun:test"
import { lstat, rm } from "node:fs/promises"
import { join } from "node:path"
import type { ReportInput, ReportSession } from "../../../../packages/tend/src/index"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { openReports, reportSessionOf } from "./reports"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { sessionRecordOf, stateDocumentOf, stationRecordOf } from "../test-support/documents"

const temporary = temporaryDirectories()

const directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))) })

const SESSIONS: Record<string, ReportSession> = {
  fixer: { id: "fixer", callsign: "lucky-otter", displayName: "#3820 fixer", stationId: "prs", stationVersion: "7621", program: "claude-code", model: "claude-opus-5-5" },
  other: { id: "other", callsign: "brave-heron", displayName: "#3820 reviewer", stationId: "prs", stationVersion: "7621", program: "pi", model: "openai-codex/gpt-6.1-sol" },
  quiet: { id: "quiet", callsign: "calm-finch", displayName: "Worker", stationId: "workers", stationVersion: null, program: "pi", model: null },
}

const world = async () => {
  const root = await temporary.create("tend-reports-")
  directories.push(root)
  let n = 0
  const journal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, path: join(root, "grant-calls.json"), id: () => `call-${++n}` })
  let now = Date.parse("2026-10-09T12:00:00.000Z")
  const open = () => openReports({
    directory: join(root, "reports"),
    machine: "local",
    build: "0.0.1-alpha.89",
    clock: { now: () => now },
    journal,
    sessionOf: (id) => SESSIONS[id] ?? (() => { throw new Error(`No session ${id}.`) })(),
    stationVersionOf: (stationId) => stationId === "retrospective" ? "9001" : null,
  })
  const refused = async (sessionId: string, answer: string) => {
    const call = await journal.admit({ grantId: "g", sessionId, operation: "actions.prs.choose", resource: "3820", input: { pr: 3820, option: 0 }, at: "2026-10-09T11:59:00.000Z" })
    await journal.finish(call.id, "unknown", answer)
  }
  return { root, journal, open, refused, later: (ms: number) => { now += ms } }
}

const said = (title: string, evidence: readonly string[] = []): ReportInput => ({
  title, tried: "Brian pressed Push on my question.", happened: "Tend refused it.", expected: "His Push approves the held commit.", evidence,
})
const ADR_REFUSAL = "#3820 is an ADR: its Push is your own, from its desk."
const quoting = (title: string): ReportInput => ({ ...said(title), happened: `Tend answered: ${ADR_REFUSAL}` })

test("an agent's report carries the facts the daemon attaches: its session, station version, program, model, build, machine and latest calls", async () => {
  const { open, refused } = await world()
  await refused("fixer", ADR_REFUSAL)
  const reports = await open()
  expect(await reports.fileByAgent("fixer", said("Push on an ADR question refused although Brian pressed it"))).toEqual({
    machine: "local", number: 1, title: "Push on an ADR question refused although Brian pressed it", joined: 0,
  })
  const [report] = await reports.list()
  expect(report).toMatchObject({ machine: "local", number: 1, build: "0.0.1-alpha.89", title: "Push on an ADR question refused although Brian pressed it" })
  expect(report!.filings).toEqual([{
    by: "agent", at: "2026-10-09T12:00:00.000Z", session: SESSIONS.fixer!, ...said("Push on an ADR question refused although Brian pressed it"),
    calls: [{ operation: "actions.prs.choose", input: { pr: 3820, option: 0 }, outcome: "unknown", answer: ADR_REFUSAL, at: "2026-10-09T11:59:00.000Z" }],
  }])
})

test("reports of the same refusal fold into one, keeping every session that met it", async () => {
  const { open, refused, later } = await world()
  await refused("fixer", ADR_REFUSAL)
  await refused("other", ADR_REFUSAL)
  const reports = await open()
  await reports.fileByAgent("fixer", quoting("Push refused on an ADR"))
  later(60_000)
  expect(await reports.fileByAgent("other", quoting("ADR push refused though the person pressed it"))).toEqual({ machine: "local", number: 1, title: "Push refused on an ADR", joined: 1 })
  const listed = await reports.list()
  expect(listed).toHaveLength(1)
  expect(listed[0]!.filings.map((filing) => filing.by === "agent" ? filing.session.callsign : filing.by)).toEqual(["lucky-otter", "brave-heron"])
  expect(listed[0]!.revision).toBe(2)
})

test("a different answer, or a report with no failing call and no evidence, stands as its own report", async () => {
  const { open, refused } = await world()
  await refused("fixer", ADR_REFUSAL)
  await refused("other", "The machine dev-brian is unreachable.")
  const reports = await open()
  await reports.fileByAgent("fixer", said("one"))
  await reports.fileByAgent("other", said("two"))
  await reports.fileByAgent("quiet", said("three"))
  await reports.fileByAgent("quiet", said("four"))
  expect((await reports.list()).map((report) => [report.number, report.title])).toEqual([[1, "one"], [2, "two"], [3, "three"], [4, "four"]])
})

test("with no failing call, reports of the same evidence fold", async () => {
  const { open } = await world()
  const reports = await open()
  const lines = ["2026-10-09T12:00:00Z error git exited 128: fatal: not a git repository"]
  await reports.fileByAgent("quiet", said("git outside a repository", lines))
  expect(await reports.fileByAgent("quiet", said("git again", lines))).toMatchObject({ number: 1, joined: 1 })
})

test("station code files as its station, with its version", async () => {
  const { open } = await world()
  const reports = await open()
  await reports.fileByStation("retrospective", said("A finding Tend should fix"))
  expect((await reports.list())[0]!.filings[0]).toMatchObject({ by: "station", stationId: "retrospective", stationVersion: "9001", title: "A finding Tend should fix" })
})

test("reports survive a restart, in private files, and numbering continues", async () => {
  const { root, open, refused } = await world()
  await refused("fixer", ADR_REFUSAL)
  const first = await open()
  await first.fileByAgent("fixer", quoting("kept"))
  const again = await open()
  expect((await again.list()).map((report) => report.title)).toEqual(["kept"])
  expect(await again.fileByAgent("fixer", quoting("folds after restart"))).toMatchObject({ number: 1, joined: 1 })
  expect(await again.fileByAgent("quiet", said("new"))).toMatchObject({ number: 2 })
  expect((await lstat(join(root, "reports"))).mode & 0o777).toBe(0o700)
  expect((await lstat(join(root, "reports", "00000001.json"))).mode & 0o777).toBe(0o600)
})

test("a report from a session the daemon does not know is refused", async () => {
  const { open } = await world()
  await expect((await open()).fileByAgent("ghost", said("x"))).rejects.toThrow("No session ghost.")
})

test("a session's report facts come from the state document and the station's running version", () => {
  const conversation = sessionRecordOf("s-1", { callsign: "lucky-otter", displayName: "#3820 fixer", run: { kind: "conversation", program: "claude-code", summary: { status: "idle", revision: 0, epoch: 0, pendingRequests: 0, model: "claude-opus-5-5" } } as never })
  const terminal = sessionRecordOf("s-2", { callsign: "calm-finch", displayName: "Shell" })
  const document = stateDocumentOf({ stations: [{ ...stationRecordOf("prs"), sessions: [conversation] }, { ...stationRecordOf("shells"), sessions: [terminal] }] })
  const versionOf = (stationId: string) => stationId === "prs" ? "7621" : null
  expect(reportSessionOf(document, "s-1", versionOf)).toEqual({ id: "s-1", callsign: "lucky-otter", displayName: "#3820 fixer", stationId: "prs", stationVersion: "7621", program: "claude-code", model: "claude-opus-5-5" })
  expect(reportSessionOf(document, "s-2", versionOf)).toEqual({ id: "s-2", callsign: "calm-finch", displayName: "Shell", stationId: "shells", stationVersion: null, program: null, model: null })
  expect(() => reportSessionOf(document, "ghost", versionOf)).toThrow("No session ghost is on this daemon.")
})

test("a report counts every filing but keeps the first twenty-five in full, and one too large to keep is refused", async () => {
  const { open, refused } = await world()
  const reports = await open()
  for (let index = 0; index < 30; index++) {
    await refused("fixer", ADR_REFUSAL)
    await reports.fileByAgent("fixer", quoting(`push refused ${index}`))
  }
  const [report] = await reports.list()
  expect([report!.count, report!.filings.length]).toEqual([30, 25])
  await expect(reports.fileByStation("retrospective", said("huge", Array.from({ length: 50 }, () => "x".repeat(2_000).repeat(30))))).rejects.toThrow("larger than Tend keeps")
})

test("a new report takes the number after the highest, so a removed file is never overwritten", async () => {
  const { root, open } = await world()
  const reports = await open()
  await reports.fileByAgent("quiet", said("one"))
  await reports.fileByAgent("quiet", said("two"))
  await rm(join(root, "reports", "00000001.json"))
  expect(await (await open()).fileByAgent("quiet", said("three"))).toMatchObject({ number: 3 })
})

test("an old refusal that is not the last call and that the report never mentions does not fold it", async () => {
  const { open, refused, journal } = await world()
  const reports = await open()
  await refused("fixer", ADR_REFUSAL)
  await reports.fileByAgent("fixer", said("Push refused on an ADR"))
  const succeeded = async () => {
    const call = await journal.admit({ grantId: "g", sessionId: "fixer", operation: "board.read", resource: "b-1", input: { board: "b-1" }, at: "2026-10-09T11:59:30.000Z" })
    await journal.finish(call.id, "succeeded", null)
  }
  await succeeded()
  await succeeded()
  expect(await reports.fileByAgent("fixer", said("The header line counts requests twice"))).toMatchObject({ number: 2, joined: 0 })
})

test("a last call that failed folds a report only when the report quotes its answer", async () => {
  const { open, refused } = await world()
  const reports = await open()
  await refused("fixer", ADR_REFUSAL)
  await reports.fileByAgent("fixer", quoting("Push refused on an ADR"))
  await refused("other", ADR_REFUSAL)
  expect(await reports.fileByAgent("other", said("The Safety checker refuses every call"))).toMatchObject({ number: 2, joined: 0 })
  expect(await reports.fileByAgent("other", said("Wall-passed retries resend every hour"))).toMatchObject({ number: 3, joined: 0 })
  expect(await reports.fileByAgent("other", { ...said("Pressed Push did nothing"), evidence: [`answer: ${ADR_REFUSAL}`] })).toMatchObject({ number: 1, joined: 1 })
})

test("a report with no failed call folds by its evidence even after an unrelated failed last call elsewhere", async () => {
  const { open, refused } = await world()
  const reports = await open()
  const lines = ["supabase start exited 1"]
  await reports.fileByAgent("quiet", said("Pantry cannot start a database", lines))
  await refused("fixer", ADR_REFUSAL)
  expect(await reports.fileByAgent("quiet", said("Pantry again", lines))).toMatchObject({ number: 1, joined: 1 })
  expect(await reports.fileByAgent("fixer", said("Pantry from the fixer", lines))).toMatchObject({ number: 1, joined: 2 })
})

test("a report that quotes the refusal's answer folds even when the refusal is not its last call", async () => {
  const { open, journal } = await world()
  const reports = await open()
  const answer = `  ${ADR_REFUSAL}\nIts desk is the PRs station.`
  const refuse = async (sessionId: string) => {
    const call = await journal.admit({ grantId: "g", sessionId, operation: "actions.prs.choose", resource: "3820", input: { pr: 3820, option: 0 }, at: "2026-10-09T11:59:00.000Z" })
    await journal.finish(call.id, "refused", answer)
  }
  await refuse("fixer")
  await reports.fileByAgent("fixer", quoting("Push refused on an ADR"))
  await refuse("other")
  const call = await journal.admit({ grantId: "g", sessionId: "other", operation: "board.read", resource: "b-1", input: { board: "b-1" }, at: "2026-10-09T11:59:30.000Z" })
  await journal.finish(call.id, "succeeded", null)
  expect(await reports.fileByAgent("other", { ...said("Pushed again"), happened: `Tend answered: ${ADR_REFUSAL}` })).toMatchObject({ number: 1, joined: 1 })
})
