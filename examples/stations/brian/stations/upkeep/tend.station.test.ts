import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, LogGroup, Report, ReportFiling, Tend } from "tend"
import { conversationTestKit, requestTestKit } from "tend/testing"

import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import type { ManagedWorkspaces } from "./lib/managed-workspaces"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { WATCH_EVERY_MS } from "./memory"
import type { Settings } from "./settings"
import { createUpkeepStation, type UpkeepDraw } from "./station"

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const NOW = Date.parse("2026-10-09T12:00:00.000Z")
const ADR = "#3820 is an ADR: its Push is your own, from its desk."

const agentFiling = (id: string, callsign: string): ReportFiling => ({
  by: "agent", at: "2026-10-09T11:59:00.000Z",
  session: { id, callsign, displayName: "#3820 fixer", stationId: "prs", stationVersion: "7621", program: "claude-code", model: "claude-opus-5-5" },
  calls: [{ operation: "actions.prs.choose", input: { pr: 3820, option: 0 }, outcome: "unknown", answer: ADR, at: "2026-10-09T11:58:00.000Z" }],
  title: "Push refused on an ADR", tried: "Brian pressed Push on my question.", happened: `Tend refused: ${ADR}`, expected: "His Push approves the held commit.", evidence: [],
})

const reportOf = (number: number, filings: readonly ReportFiling[], machine = "brian@dev-brian"): Report =>
  ({ machine, number, revision: number, title: "Push refused on an ADR", build: "0.0.1-alpha.89", fold: "call:x", count: filings.length, filings })

const group = (key: string, message: string): LogGroup => ({ key, kind: "git", message, detail: [], count: 3, firstAt: "a", lastAt: "b" })

const OFFERED: Readonly<Record<string, readonly string[]>> = {
  "claude-code": ["claude-opus-5-5", "claude-haiku-4-5"],
  pi: ["openai-codex/gpt-6.1-sol", "openai-codex/gpt-6-luna", "litellm/anthropic/us/claude-opus-5-5"],
}

const fixture = () => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "tend-upkeep-state-")))
  garbage.push(state)
  const settings: Settings = { statePath: join(state, "upkeep.json"), workspaceRepo: "tend", setupStations: "/setup/stations" }
  let now = NOW
  const profile = createWorkflowProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, machine: "local", namingModel: "", guidedModel: "", agentShell: "" }, stationIoFixture().io)
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  const make = () => createUpkeepStation(profile, settings, { now: () => now, environment: { XDG_STATE_HOME: state }, workers: { workspacesFor: () => workspaces } })
  let station = make()
  const kit = conversationTestKit()
  const draws: UpkeepDraw[] = []
  const mail: { id: string; body: string }[] = []
  const rested: string[] = []
  let reports: Report[] = []
  let groups: LogGroup[] = []
  let groupReads = 0
  const requests = requestTestKit({ stations: ["upkeep"] })
  let failing = 0
  let holding: { reached: () => void; release: Promise<void>; open: () => void } | null = null
  let reached = Promise.resolve()
  let releaseHeld = () => {}
  const spawn = async (input: Parameters<typeof kit.sessions.spawn>[0]) => {
    if (failing > 0) { failing -= 1; throw new Error("no room") }
    if (holding !== null) { const held = holding; holding = null; held.reached(); await held.release }
    return kit.sessions.spawn(input)
  }
  const tend = {
    requests: requests.handle("upkeep"),
    draw: async (draw: UpkeepDraw) => { draws.push(draw) },
    manage: () => ({ retire: async () => {} }),
    reports: { list: async () => ({ hosts: [{ machine: "brian@dev-brian", local: false, reports }], unreachable: [] }), file: async () => { throw new Error("Upkeep files no reports") } },
    stations: { models: async ({ program }: { program: string }) => ({ status: "ok", models: { models: (OFFERED[program] ?? []).map((value) => ({ value, name: value })) } }) },
    logs: { groups: async () => { groupReads += 1; return { hosts: [{ machine: "local", local: true, groups }], unreachable: [] } } },
    sessions: {
      ...kit.sessions,
      spawn,
      send: async (input: { id: string; body: string; delivery: "queue" }) => { mail.push({ id: input.id, body: input.body }); if (input.id.startsWith("sess-test")) await kit.sessions.send(input) },
      rest: async (id: string) => { rested.push(id); kit.rest(id) },
      restore: async (id: string) => { kit.get(id) },
      await: async ({ session }: { session: { id: string } }) => (kit.props().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
    },
  } as unknown as Tend<UpkeepDraw, WorkerCard>
  const ctx = (caller: ActionProps["caller"], from?: { page: string }): ActionProps => ({ ...(from === undefined ? {} : { from }), machine: "local", id: "upkeep", title: "Upkeep", sessions: kit.props().map((session) => ({ ...session, machine: "local" })), ...requests.props("upkeep"), fallback: null, signal: new AbortController().signal, caller, agentChoice: { kind: "not-requested" }, checked: null })
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }, from?: { page: string }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller, from)))
  }
  const as = (sessionId: string): ActionProps["caller"] => ({ kind: "agent", sessionId, stationId: "upkeep" } as ActionProps["caller"])
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const uplifter = () => kit.props().find((session) => session.displayName.startsWith("R-"))!
  const lastDraw = () => draws.at(-1)!
  const tierOf = (id: string) => lastDraw().tiers.find((tier) => tier.cases.some((drawn) => drawn.id === id))?.label
  const spec = { title: "Push on an ADR question refused although Brian pressed it", problem: "p", cause: "c", change: "ch", tests: "t", size: "reload" }
  return {
    station, reactivate: () => { station = make() }, kit, mail, rested, invoke, as, loop, uplifter, lastDraw, tierOf, spec,
    file: (...next: Report[]) => { reports = next },
    failNextSpawn: () => { failing = 1 },
    failSpawns: (count: number) => { failing = count },
    holdNextSpawn: () => {
      let open!: () => void
      let arrive!: () => void
      const release = new Promise<void>((resolve) => { open = resolve })
      reached = new Promise<void>((resolve) => { arrive = resolve })
      holding = { reached: arrive, release, open }
      releaseHeld = open
    },
    spawnHeld: () => reached,
    releaseSpawn: () => { releaseHeld() },
    log: (...next: LogGroup[]) => { groups = next },
    groupReads: () => groupReads,
    later: (ms: number) => { now += ms },
  }
}

test("Upkeep stands on this Mac; Brian's presses are his, the uplifter's words are its own, and the watcher switch is a press agents can be granted", () => {
  const f = fixture()
  expect(f.station.machine.transport).toBe("local")
  expect(Object.fromEntries(Object.entries(f.station.actions ?? {}).map(([name, action]) => [name, [action.access ?? "station", action.delegable === true]]))).toEqual({
    report: ["user", true], writeSpec: ["station", false], notTend: ["station", false], goAhead: ["user", false], dismiss: ["user", false],
    landed: ["station", false], installed: ["user", false], uplifters: ["user", true], watcherModel: ["user", true], watch: ["user", true],
  })
  const programs = [f.station.machine.agent!, ...(f.station.machine.agents ?? [])]
  expect(programs.every((program) => program.skills?.uplifter?.includes("You are here to improve Tend, inside Tend.") === true)).toBe(true)
})

test("a new report starts its uplifter on Claude Code with Brian's own account, briefed with the report, named for it, and drawn as writing the spec", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const uplifter = f.uplifter()
  expect(uplifter.displayName).toBe("R-1 · spec · Push refused on an ADR")
  expect(f.kit.get(uplifter.id).details).toMatchObject({ program: "claude-code", account: "own" })
  const brief = f.kit.get(uplifter.id).prompts[0]!.message
  expect(brief).toContain("you are here to improve Tend, inside Tend")
  expect(brief).toContain(`actions.prs.choose {"pr":3820,"option":0} → unknown: ${ADR}`)
  expect(f.tierOf("R-1")).toBe("Writing the spec")
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ source: "agent", count: 1, uplifter: uplifter.id, byline: "Reported by #3820 fixer (Claude Code)" })
  await f.loop()
  expect(f.kit.props()).toHaveLength(1)
})

test("Brian picks the uplifters' models from what this Mac offers, never LiteLLM, and the next uplifter starts on the first", async () => {
  const f = fixture()
  await f.loop()
  expect(f.lastDraw().agents.offered.map((pick) => pick.id)).toEqual(["claude-code:claude-opus-5-5", "claude-code:claude-haiku-4-5", "pi:openai-codex/gpt-6.1-sol", "pi:openai-codex/gpt-6-luna"])
  await expect(f.invoke("uplifters", { ladder: [{ program: "pi", model: "litellm/anthropic/us/claude-opus-5-5" }] })).rejects.toThrow("never runs on LiteLLM")
  await expect(f.invoke("uplifters", { ladder: [{ program: "codex", model: "gpt-6" }] })).rejects.toThrow("not offered on this Mac")
  await f.invoke("uplifters", { ladder: [{ program: "pi", model: "openai-codex/gpt-6.1-sol" }] })
  expect(f.lastDraw().agents.uplifters.map((pick) => pick.label)).toEqual(["Pi · openai-codex/gpt-6.1-sol"])
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  expect(f.kit.get(f.uplifter().id).details).toMatchObject({ program: "pi", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" } })
})

test("when the first model cannot start an uplifter, the next one in the ladder does", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  f.failNextSpawn()
  await f.loop()
  expect(f.kit.get(f.uplifter().id).details).toMatchObject({ program: "pi", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" } })
})

test("a new watcher model rests the watcher running now; the next one starts on the new model", async () => {
  const f = fixture()
  f.log(group("git\nfatal", "fatal: not a git repository"))
  await f.loop()
  const first = f.lastDraw().watcher.session!
  await f.invoke("watcherModel", { pick: { program: "claude-code", model: "claude-haiku-4-5" } })
  expect(f.rested).toEqual([first])
  f.log(group("error\nrelay", "a source publication relay pass failed:"))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  const second = f.kit.props().find((session) => session.displayName === "Log watcher · Claude Code · claude-haiku-4-5")!
  expect(f.kit.get(second.id).details).toMatchObject({ program: "claude-code", account: "own" })
})

test("the uplifter's spec waits for Brian's go-ahead; only its own uplifter writes it, and only Brian goes ahead", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const uplifter = f.uplifter().id
  await expect(f.invoke("writeSpec", f.spec)).rejects.toThrow("Only the report's uplifter writes its spec.")
  await expect(f.invoke("writeSpec", f.spec, f.as("stranger"))).rejects.toThrow("No report in Upkeep belongs to this session.")
  await expect(f.invoke("goAhead", { report: "R-1" })).rejects.toThrow("has no spec waiting for your go-ahead")
  await f.invoke("writeSpec", f.spec, f.as(uplifter))
  expect(f.tierOf("R-1")).toBe("Needs your go-ahead")
  expect(f.lastDraw().needs).toBe(1)
  expect(f.kit.get(uplifter).displayName).toBe("R-1 · spec · Push on an ADR question refused although Brian pressed it")
  await f.invoke("goAhead", { report: "R-1" })
  expect(f.tierOf("R-1")).toBe("Building")
  expect(f.kit.get(uplifter).displayName).toBe("R-1 · build · Push on an ADR question refused although Brian pressed it")
  expect(f.kit.get(uplifter).prompts.at(-1)!.message).toContain("Go ahead with R-1")
  expect(f.kit.get(uplifter).prompts.at(-1)!.message).toContain("/setup/stations/<station>/")
})

test("a station fix lands done and every reporting session hears once; the watcher is never told", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-2", "brave-heron"), agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const uplifter = f.uplifter().id
  await f.invoke("writeSpec", f.spec, f.as(uplifter))
  await f.invoke("goAhead", { report: "R-1" })
  await expect(f.invoke("landed", { commit: "abc1234def", size: "reload" })).rejects.toThrow()
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(uplifter))
  expect(f.tierOf("R-1")).toBe("Done")
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toEqual([
    { id: "fixer-1", body: "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend abc1234def; the station has reloaded, so it should work now." },
    { id: "fixer-2", body: "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend abc1234def; the station has reloaded, so it should work now." },
  ])
})

test("an app fix waits for Brian's install, and Installed tells the reporters", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const uplifter = f.uplifter().id
  await f.invoke("writeSpec", { ...f.spec, size: "install" }, f.as(uplifter))
  await f.invoke("goAhead", { report: "R-1" })
  await f.invoke("landed", { commit: "abc1234def", size: "install" }, f.as(uplifter))
  expect(f.tierOf("R-1")).toBe("Needs your install")
  expect(f.mail.filter((sent) => sent.id === "fixer-1")).toEqual([])
  await f.invoke("installed", { report: "R-1" })
  expect(f.tierOf("R-1")).toBe("Done")
  expect(f.mail.filter((sent) => sent.id === "fixer-1").map((sent) => sent.body)).toEqual([
    "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend abc1234def, and Brian has installed it, so it should work now.",
  ])
})

test("Not a Tend problem closes the report, stops its uplifter, and the reporters are told why; the uplifter may close it the same way", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const [first, second] = f.kit.props().filter((session) => session.displayName.startsWith("R-"))
  await f.invoke("dismiss", { report: "R-1", reason: "The refusal was right: an agent pressed it." })
  expect(f.tierOf("R-1")).toBe("Not a Tend problem")
  expect(f.kit.get(first!.id).prompts.at(-1)!.message).toContain("Brian closed R-1: not a Tend problem")
  expect(f.mail).toContainEqual({ id: "fixer-1", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — The refusal was right: an agent pressed it.." })
  await f.invoke("notTend", { reason: "dev-brian ran out of disk." }, f.as(second!.id))
  expect(f.tierOf("R-2")).toBe("Not a Tend problem")
  expect(f.mail).toContainEqual({ id: "fixer-2", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — dev-brian ran out of disk.." })
})

test("the same trouble after a fix landed reopens it with the same uplifter; after Brian's Not a Tend problem it stays closed and the new reporter hears why", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const [fixed, refused] = f.kit.props().filter((session) => session.displayName.startsWith("R-"))
  await f.invoke("writeSpec", f.spec, f.as(fixed!.id))
  await f.invoke("goAhead", { report: "R-1" })
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(fixed!.id))
  await f.invoke("dismiss", { report: "R-2", reason: "Looked right." })
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "quiet-wren")]), reportOf(15, [agentFiling("fixer-2", "brave-heron"), agentFiling("fixer-4", "pale-moth")]))
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Writing the spec")
  expect(f.kit.get(fixed!.id).prompts.at(-1)!.message).toContain("R-1 came back")
  expect(f.tierOf("R-2")).toBe("Not a Tend problem")
  expect(f.kit.get(refused!.id).prompts.map((prompt) => prompt.message).join("\n")).not.toContain("R-2 came back")
  expect(f.mail.filter((sent) => sent.id === "fixer-4")).toEqual([{ id: "fixer-4", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — Looked right.." }])
  expect(f.kit.props().filter((session) => session.displayName.startsWith("R-"))).toHaveLength(2)
})

test("a report whose uplifter could not start gets one on the next pass", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  f.failSpawns(2)
  await expect(f.loop()).rejects.toThrow("no room")
  expect(f.tierOf("R-1")).toBe("Writing the spec")
  expect(f.kit.props()).toHaveLength(0)
  await f.loop()
  expect(f.uplifter().displayName).toBe("R-1 · spec · Push refused on an ADR")
})

test("a press during a pass is kept: the pass saves onto the newest state", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  f.holdNextSpawn()
  const pass = f.loop()
  await f.spawnHeld()
  await f.invoke("watch", { on: false })
  f.releaseSpawn()
  await pass
  expect(f.lastDraw().watcher.on).toBe(false)
  expect(f.uplifter().displayName).toBe("R-1 · spec · Push refused on an ADR")
})

test("Report a problem starts an uplifter that waits for Brian's words, carrying the page he pressed it from, and opens it", async () => {
  const f = fixture()
  const answer = await f.invoke("report", {}, { kind: "user" }, { page: "Pull requests · #3851" }) as { report: string; session: string; open: { session: string } }
  expect(answer.report).toBe("R-1")
  expect(answer.open).toEqual({ session: answer.session })
  expect(f.kit.get(answer.session).prompts[0]!.message).toContain("He pressed Report a problem on this page: Pull requests · #3851.")
  expect(f.lastDraw().tiers[0]!.cases[0]!.facts).toEqual([{ k: "Page", v: "Pull requests · #3851" }])
  expect(f.kit.get(answer.session).displayName).toBe("R-1 · spec · New report from you")
  expect(f.kit.get(answer.session).prompts[0]!.message).toContain("Brian is telling you what went wrong in this conversation.")
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ id: "R-1", source: "you", said: { kind: "conversation" }, byline: "Started by you" })
})

test("the watcher hands only new log groups to Luna, at most every five minutes", async () => {
  const f = fixture()
  f.log(group("git\nfatal", "fatal: not a git repository"))
  await f.loop()
  const watcher = f.kit.props().find((session) => session.displayName === "Log watcher · Pi · openai-codex/gpt-6-luna")!
  expect(f.kit.get(watcher.id).details).toMatchObject({ program: "pi", model: { provider: "openai-codex", modelId: "gpt-6-luna" } })
  expect(f.kit.get(watcher.id).prompts.map((prompt) => prompt.message).join("\n")).toContain("fatal: not a git repository")
  expect(f.lastDraw().watcher).toMatchObject({ on: true, filtered: 3, sent: 1, session: watcher.id })
  await f.loop()
  expect(f.groupReads()).toBe(1)
  f.later(WATCH_EVERY_MS)
  await f.loop()
  expect(f.groupReads()).toBe(2)
  const told = f.kit.get(watcher.id).prompts.length
  f.log(group("git\nfatal", "fatal: not a git repository"), group("error\nrelay", "a source publication relay pass failed:"))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  const latest = f.kit.get(watcher.id).prompts.slice(told).map((prompt) => prompt.message).join("\n")
  expect(latest).toContain("a source publication relay pass failed:")
  expect(latest).not.toContain("not a git repository")
})

test("off, the watcher reads no logs and rests Luna; reports still arrive; on again, it reads", async () => {
  const f = fixture()
  f.log(group("git\nfatal", "fatal: not a git repository"))
  await f.loop()
  const watcher = f.lastDraw().watcher.session!
  await f.invoke("watch", { on: false })
  expect(f.rested).toEqual([watcher])
  f.later(WATCH_EVERY_MS)
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  expect(f.groupReads()).toBe(1)
  expect(f.lastDraw().watcher.on).toBe(false)
  expect(f.tierOf("R-1")).toBe("Writing the spec")
  await f.invoke("watch", { on: true })
  await f.loop()
  expect(f.groupReads()).toBe(2)
})

test("a new activation keeps the reports, their uplifters and the switch: nothing starts twice", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  await f.invoke("watch", { on: false })
  f.reactivate()
  await f.loop()
  expect(f.kit.props().filter((session) => session.displayName.startsWith("R-"))).toHaveLength(1)
  expect(f.lastDraw().watcher.on).toBe(false)
  expect(f.lastDraw().tiers.map((tier) => tier.label)).toEqual(["Writing the spec"])
})
