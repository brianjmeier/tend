import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, spyOn, test } from "bun:test"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, LogGroup, Report, ReportFiling, SessionAsk, SessionAskRequest, StationHealth, StationLoadInput, Tend } from "tend"
import { agentCaller, conversationTestKit, requestTestKit } from "tend/testing"

import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { CLONE_SWEEP_EVERY_MS } from "./clones"
import { FIX_HOLD_MS } from "./fixes"
import type { ManagedCommandResult } from "./lib/managed-command"
import { CLONE_RETENTION, type CloneRetention } from "./lib/clone-retention"
import { WorkspacePreservedError, type ManagedWorkspaces } from "./lib/managed-workspaces"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { BUILDER_IDLE_MS, RETRY_START_MS, STOPPED as BUILDER_STOPPED, WATCH_EVERY_MS } from "./memory"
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
  calls: [{ operation: "actions.fixers.choose", input: { pr: 3820, option: 0 }, outcome: "unknown", answer: ADR, at: "2026-10-09T11:58:00.000Z" }],
  title: "Push refused on an ADR", tried: "Brian pressed Push on my question.", happened: `Tend refused: ${ADR}`, expected: "His Push approves the held commit.", evidence: [],
})

const reportOf = (number: number, filings: readonly ReportFiling[], machine = "brian@dev-brian"): Report =>
  ({ machine, number, revision: number, title: "Push refused on an ADR", build: "0.0.1-alpha.89", fold: "call:x", count: filings.length, filings })

type OlderGroup = Omit<LogGroup, "subjects" | "moreSubjects">

const group = (key: string, message: string, lastAt = NOW): OlderGroup =>
  ({ key, kind: "git", message, detail: [], count: 3, firstAt: new Date(NOW - 60 * 60 * 1000).toISOString(), lastAt: new Date(lastAt).toISOString() })

const DEVBOX = "brian@dev-brian"
const STOPPED = "Stopped: its code failed again after a restart, with nobody listening: Cannot read properties of undefined (reading 'head')"

const healthOf = (stationId: string, title: string, fingerprint: string | null, conditions: StationHealth["conditions"] = [], stack: readonly string[] = []): StationHealth =>
  ({ stationId, title, destinationName: stationId, activation: fingerprint === null ? null : { fingerprint }, conditions, stack })

const STACK = ["at head (prs/queue.ts:12:18)", "at pass (prs/station.ts:88:5)"]
const stoppedPrs = healthOf("prs", "Pull requests", null, [{ kind: "stopped-after-failure", detail: STOPPED }], STACK)

type Ran = { argv: readonly string[]; cwd: string }

const OFFERED: Readonly<Record<string, readonly string[]>> = {
  "claude-code": ["opus", "claude-haiku-4-5"],
  pi: ["openai-codex/gpt-6.1-sol", "openai-codex/gpt-6-luna", "litellm/anthropic/us/claude-opus-5-5"],
}

const fixture = (seams: { asks: boolean; buildersAtOnce?: number; withdraws?: boolean } = { asks: true }) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "tend-upkeep-state-")))
  garbage.push(state)
  const settings: Settings = { statePath: join(state, "upkeep.json"), fixesPath: join(state, "fixes.json"), workspaceRepo: "tend",
    setup: { repository: "ai-sharing", checkout: "/setup", root: "brian-setup/tend", stations: "contexts" }, tendCheckout: "/tend", buildersAtOnce: seams.buildersAtOnce ?? 6 }
  let now = NOW
  const profile = createWorkflowProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, machine: "local", namingModel: "", guidedModel: "", agentShell: "" }, stationIoFixture().io)
  const cloned: string[] = []
  const onDisk = new Set<string>()
  const keeps = new Map<string, CloneRetention>()
  const prepared: string[] = []
  const workspaces: ManagedWorkspaces = {
    prepare: async ({ slot, repository, branch }) => { cloned.push(repository); prepared.push(slot); onDisk.add(slot); return { slot, repository, branch: branch ?? "main", checkout: `/work/${slot}/checkout`, head: "0000000", created: false } },
    remove: async (slot) => {
      const kept = keeps.get(slot)
      if (kept !== undefined) throw new WorkspacePreservedError({ slot, checkout: `/work/${slot}/checkout`, status: "preserved", reason: kept.sentence, fragment: kept.fragment })
      onDisk.delete(slot)
    },
    list: async () => [...onDisk],
    pruneSpares: async () => {},
  }
  const managed: Promise<unknown>[] = []
  const ran: Ran[] = []
  const answers = new Map<string, ManagedCommandResult>([
    ["git -C /setup/brian-setup/tend branch --show-current", { exitCode: 0, stdout: "main\n", stderr: "" }],
    ["git rev-parse HEAD", { exitCode: 0, stdout: "abc1234def5678\n", stderr: "" }],
    ["git rev-parse abc1234def5678~1", { exitCode: 0, stdout: "abc1234def5678\n", stderr: "" }],
    ["git rev-list --left-right --count", { exitCode: 0, stdout: "0\t0\n", stderr: "" }],
    ["git merge-base", { exitCode: 0, stdout: "base0000\n", stderr: "" }],
    ["du -sk", { exitCode: 0, stdout: "1887437\t/clone\n", stderr: "" }],
  ])
  const killed: (readonly string[])[] = []
  const waiting = new Set<string>()
  const slow = new Map<string, number>()
  const runner = { run: async (argv: readonly string[], options?: { cwd?: string; signal?: AbortSignal }) => {
    ran.push({ argv, cwd: options?.cwd ?? "" })
    const line = argv.join(" ")
    if ([...waiting].some((prefix) => line.startsWith(prefix))) {
      return new Promise<ManagedCommandResult>((_, reject) => options?.signal?.addEventListener("abort", () => { killed.push(argv); reject(new Error(`${argv[0]} was cancelled.`)) }, { once: true }))
    }
    now += [...slow].find(([prefix]) => line.startsWith(prefix))?.[1] ?? 0
    const key = [...answers.keys()].filter((prefix) => argv.join(" ").startsWith(prefix)).sort((a, b) => b.length - a.length)[0]
    return key === undefined ? { exitCode: 0, stdout: "", stderr: "" } : answers.get(key)!
  } }
  let overrun: (() => void)[] = []
  const wait = (_ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) { resolve(); return }
    signal.addEventListener("abort", () => resolve(), { once: true })
    overrun.push(resolve)
  })
  const make = () => createUpkeepStation(profile, settings, { now: () => now, wait, environment: { XDG_STATE_HOME: state }, workers: { workspacesFor: () => workspaces }, commands: () => runner })
  let station = make()
  const kit = conversationTestKit()
  const draws: UpkeepDraw[] = []
  const mail: { id: string; body: string }[] = []
  const rested: string[] = []
  const withdrawn: { session: string; ask: string; why: string }[] = []
  const archived: string[] = []
  let reports: Report[] = []
  let listsSince = false
  let devboxAway: string | null = null
  const listed: unknown[] = []
  const listReports = async (input?: { since?: Record<string, number> }) => {
    listed.push(input)
    if (devboxAway !== null) return { hosts: [], unreachable: [{ machineId: DEVBOX, detail: devboxAway }] }
    if (!listsSince) return { hosts: [{ machine: DEVBOX, local: false, reports }], unreachable: [] }
    const after = input?.since?.[DEVBOX] ?? 0
    return { hosts: [{ machine: DEVBOX, local: false, reports: reports.filter((report) => report.revision > after), newest: Math.max(0, ...reports.map((report) => report.revision)) }], unreachable: [] }
  }
  let groups: LogGroup[] = []
  let devboxGroups: LogGroup[] = []
  const transcripts = new Map<string, { status: string; items: unknown[] }>()
  let groupReads = 0
  let healthReads = 0
  let local: StationHealth[] = []
  let devbox: StationHealth[] = []
  const loads: StationLoadInput[] = []
  let refuseLoad: string | null = null
  const requests = requestTestKit({ stations: ["upkeep"] })
  let failing = 0
  let running: string | null = null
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
    manage: (make?: () => { result?: Promise<unknown> }) => {
      const job = typeof make === "function" ? make() : undefined
      if (job?.result !== undefined) managed.push(job.result.catch(() => undefined))
      return { retire: async () => {} }
    },
    reports: { list: listReports, file: async () => { throw new Error("Upkeep files no reports") } },
    stations: {
      models: async ({ program }: { program: string }) => ({ status: "ok", models: { models: (OFFERED[program] ?? []).map((value) => ({ value, name: value })) } }),
      health: async () => { healthReads += 1; return { hosts: [{ machine: "local", local: true, stations: local }, { machine: DEVBOX, local: false, stations: devbox }], unreachable: [] } },
      source: async ({ stationId }: { stationId: string }) => ({ stationId, destinationName: stationId, sourceDigest: "d-0", manifest: { version: 1, files: [] } }),
      history: async ({ stationId }: { stationId: string }) => ({ stationId, changes: [{ at: "2026-10-09T11:00:00.000Z", requestId: "r", stationId, from: "a", to: "b", files: { added: [], changed: ["queue.ts"], removed: [], omitted: 0 }, author: { kind: "user" }, subject: "Read the head of the queue", body: "" }] }),
      load: async (input: StationLoadInput) => {
        if (refuseLoad !== null) throw new Error(refuseLoad)
        loads.push(input)
        return { requestId: input.requestId, stationId: "prs", sourceDigest: `d-${loads.length}`, destinationName: input.destinationName, activation: { machine: DEVBOX, fingerprint: `fp-${loads.length}`, revision: 3 }, viewStatus: "absent" }
      },
    },
    updates: { status: async () => { if (running === null) throw new Error("The Tend app has not said its update state yet."); return { line: running } } },
    logs: { groups: async () => { groupReads += 1; return { hosts: [{ machine: "local", local: true, groups }, { machine: DEVBOX, local: false, groups: devboxGroups }], unreachable: [] } } },
    sessions: {
      ...kit.sessions,
      spawn,
      send: async (input: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string }) => { const bytes = new TextEncoder().encode(input.body).length; if (bytes > 16 * 1024) throw new Error(`A message body is at most 16 KiB; this one is ${bytes} bytes.`); mail.push({ id: input.id, body: input.body }); if (input.id.startsWith("sess-test")) await kit.sessions.send(input) },
      rest: async (id: string) => { rested.push(id); if (id.startsWith("sess-test")) kit.rest(id) },
      archive: async (id: string) => {
        const session = kit.props().find((standing) => standing.id === id)
        await kit.sessions.archive(id)
        archived.push(id)
        if (session !== undefined) await station.sessionLifecycle!.remove!(tend, { reason: "archive", session } as never, ctx({ kind: "user" }))
      },
      transcript: async ({ id }: { id: string }) => {
        const held = transcripts.get(id)
        if (held === undefined) throw new Error(`No transcript for ${id}`)
        return held
      },
      restore: async (id: string) => { kit.get(id) },
      ...(seams.asks ? { ask: async (id: string, input: SessionAskRequest): Promise<SessionAsk> => {
        const raised: SessionAsk = { id: `ask:${kit.get(id).asks.length + 1}`, askedAt: new Date(now).toISOString(), raisedBy: { kind: "station", stationId: "upkeep" }, context: input.context,
          questions: input.questions.map((asked) => ({ ...asked, answer: { kind: "words" as const } })), wait: input.waits ? { waits: true } : { waits: false, assumption: input.assumption! }, answer: null }
        kit.get(id).asks.push(raised)
        return raised
      } } : { ask: undefined }),
      ...(seams.withdraws === false ? {} : { withdrawAsk: async (id: string, input: { ask: string; why: string }) => {
        const asks = kit.get(id).asks
        const at = asks.findIndex((ask) => ask.id === input.ask)
        if (at < 0 || asks[at]!.answer !== null) throw new Error("That question is no longer open.")
        withdrawn.push({ session: id, ask: input.ask, why: input.why })
        asks[at] = { ...asks[at]!, answer: { at: new Date(now).toISOString(), by: { kind: "asker" }, values: asks[at]!.questions.map(() => input.why), delivery: { kind: "delivered", at: new Date(now).toISOString() } } }
      } }),
      await: async ({ session }: { session: { id: string } }) => (kit.props().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
    },
  } as unknown as Tend<UpkeepDraw, WorkerCard>
  let stop = new AbortController()
  const ctx = (caller: ActionProps["caller"], from?: { page: string }): ActionProps => ({ ...(from === undefined ? {} : { from }), machine: "local", id: "upkeep", title: "Upkeep", sessions: kit.props().map((session) => ({ ...session, machine: "local" })), ...requests.props("upkeep"), fallback: null, signal: stop.signal, caller, agentChoice: { kind: "not-requested" }, checked: null })
  const drain = async () => { while (managed.length > 0) await managed.shift() }
  const call = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }, from?: { page: string }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller, from)))
  }
  const invoke = async (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }, from?: { page: string }) => {
    const answer = await call(name, input, caller, from)
    await drain()
    return answer
  }
  const as = (sessionId: string): ActionProps["caller"] => agentCaller(sessionId)
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const heard = async () => station.stationHealth!.run(tend, await tend.stations.health(), ctx({ kind: "user" }))
  const keeper = () => kit.props().find((session) => session.displayName === "Upkeep keeper")!
  const builders = () => kit.props().filter((session) => session.displayName.startsWith("R-"))
  const wordsTo = (id: string) => { const lane = kit.get(id); return [...lane.prompts.map((prompt) => prompt.message), ...lane.sends.map((sent) => sent.body)].join("\n") }
  const lastDraw = () => draws.at(-1)!
  const tierOf = (id: string) => lastDraw().tiers.find((tier) => tier.cases.some((drawn) => drawn.id === id))?.label
  const spec = { report: "R-1", title: "Push on an ADR question refused although Brian pressed it", problem: "p", cause: "c", change: "ch", tests: "t", size: "reload" }
  return {
    station, reactivate: () => { station = make() }, kit, mail, rested, withdrawn, archived, onDisk, keeps, prepared, invoke, call,
    drain, as, loop, heard, keeper, builders, wordsTo, lastDraw, tierOf, spec,
    answer: (id: string, text: string) => {
      const asked = mail.filter((sent) => sent.id === id).at(-1)?.body ?? "nothing asked"
      transcripts.set(id, { status: "idle", items: [{ item: { role: "agent", parts: [{ kind: "text", text: "An old final message." }] } }, { item: { role: "user", parts: [{ kind: "text", text: asked }] } }, { item: { role: "agent", parts: [{ kind: "text", text }] } }] })
    },
    stale: (id: string) => { transcripts.set(id, { status: "idle", items: [{ item: { role: "agent", parts: [{ kind: "text", text: "An old final message." }] } }] }) },
    file: (...next: Report[]) => { reports = next },
    listsSince: () => { listsSince = true },
    devboxAway: (detail: string | null) => { devboxAway = detail },
    listed,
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
    stepLimitPassed: () => { const due = overrun; overrun = []; for (const resolve of due) resolve() },
    releaseSpawn: () => { releaseHeld() },
    log: (...next: OlderGroup[]) => { groups = next as LogGroup[] },
    logDevbox: (...next: OlderGroup[]) => { devboxGroups = next as LogGroup[] },
    health: (here: StationHealth[], there: StationHealth[]) => { local = here; devbox = there },
    stoppable: () => { stop = new AbortController(); return stop },
    waitOn: (prefix: string) => { waiting.add(prefix) },
    slowOn: (prefix: string, ms: number) => { slow.set(prefix, ms) },
    killed,
    loads, ran, cloned, answers, updateLine: (line: string | null) => { running = line }, refuseLoad: (why: string | null) => { refuseLoad = why },
    fixer: () => kit.props().find((session) => session.displayName.startsWith("F-"))!,
    row: (key: string) => draws.at(-1)!.stations.find((row) => row.key === key),
    groupReads: () => groupReads,
    healthReads: () => healthReads,
    later: (ms: number) => { now += ms },
    settings,
  }
}

test("Upkeep stands on this Mac; Brian's presses are his, the keeper's and builders' words are their own, and the watcher switch is a press agents can be granted", () => {
  const f = fixture()
  expect(f.station.machine.transport).toBe("local")
  expect(Object.fromEntries(Object.entries(f.station.actions ?? {}).map(([name, action]) => [name, [action.access ?? "station", action.delegable === true]]))).toEqual({
    switchProgram: ["user", true], report: ["user", true], keeper: ["user", true], merge: ["station", false], ask: ["station", false], askReporter: ["station", false],
    writeSpec: ["station", false], notTend: ["station", false], hold: ["station", false], dismiss: ["user", false], landed: ["station", false], 
    uplifters: ["user", true], watcherModel: ["user", true], fix: ["user", false], landFix: ["station", false], cannotFix: ["station", false], letGo: ["user", true], watch: ["user", true],
  })
  expect(f.station.offers).toEqual({ stationFailure: "fix" })
  expect(f.station.agents).toEqual({ programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } })
  const programs = [f.station.machine.agent!, ...(f.station.machine.agents ?? [])]
  expect(programs.every((program) => program.skills?.uplifter?.includes("You are here to improve Tend, inside Tend.") === true)).toBe(true)
})

test("the keeper alone holds the grants to reach every session and read every machine's reports and logs; builders and strangers do not", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", { ...f.spec, report: "R-1" }, f.as(keeper))
  const scopesOf = async (id: string) => f.station.sessionCapabilities!.forSession({ id, displayName: "someone", alive: true }, { machine: "local", id: "upkeep", title: "Upkeep", sessions: [] } as never)
  const reach = { operations: ["sessions.send", "sessions.transcript"], resources: ["@sessions"] }
  const listings = { operations: ["reports.list", "logs.groups"], resources: ["@tool"] }
  expect(await scopesOf(keeper)).toEqual(expect.arrayContaining([reach, listings]))
  for (const other of [f.builders()[0]!.id, "stranger"]) {
    expect(await scopesOf(other)).not.toContainEqual(reach)
    expect(await scopesOf(other)).not.toContainEqual(listings)
  }
  expect(f.wordsTo(keeper)).toContain("never ssh")
})

test("the keeper alone holds the grant to install and switch Tend updates; builders and strangers do not", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", { ...f.spec, report: "R-1" }, f.as(keeper))
  const scopesOf = async (id: string) => f.station.sessionCapabilities!.forSession({ id, displayName: "someone", alive: true }, { machine: "local", id: "upkeep", title: "Upkeep", sessions: [] } as never)
  const installs = { operations: ["updates.install", "updates.switch"], resources: ["@tool"] }
  expect(await scopesOf(keeper)).toContainEqual(installs)
  expect(await scopesOf(f.builders()[0]!.id)).not.toContainEqual(installs)
  expect(await scopesOf("stranger")).not.toContainEqual(installs)
})

test("new reports start no agent of their own: one keeper on Claude Code, on the account the machine resolves rather than its own sign-in, hears them, and they read as the keeper reading", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  expect(f.kit.props().map((session) => session.displayName)).toEqual(["Upkeep keeper"])
  const keeper = f.keeper()
  expect(f.kit.get(keeper.id).details).toMatchObject({ program: "claude-code" })
  expect(f.kit.get(keeper.id).details).not.toHaveProperty("account")
  const words = f.wordsTo(keeper.id)
  expect(words).toContain("you own Tend's backlog")
  expect(words).toContain("2 reports for the backlog")
  expect(words).toContain(`actions.fixers.choose {"pr":3820,"option":0} → unknown: ${ADR}`)
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ source: "agent", count: 1, session: keeper.id })
  await f.loop()
  expect(f.kit.props()).toHaveLength(1)
})

test("the keeper hears at most eight reports at a time, and the next ones only once its turn is done", async () => {
  const f = fixture()
  f.file(...Array.from({ length: 10 }, (_, index) => reportOf(index + 1, [agentFiling(`fixer-${index}`, "lucky-otter")])))
  await f.loop()
  const keeper = f.keeper().id
  expect(f.wordsTo(keeper)).toContain("8 reports for the backlog")
  await f.loop()
  expect(f.wordsTo(keeper)).not.toContain("2 reports for the backlog")
  f.kit.settle(keeper)
  await f.loop()
  expect(f.wordsTo(keeper)).toContain("2 reports for the backlog")
})

const bulkyFiling = (index: number): ReportFiling => ({
  ...agentFiling(`fixer-${index}`, "steady-whale"), by: "agent", happened: "x".repeat(3000), evidence: ["e".repeat(2000)],
  calls: Array.from({ length: 5 }, () => ({ operation: "board.read", input: { board: "b".repeat(2000) }, outcome: "succeeded", answer: null, at: "2026-10-09T11:58:00.000Z" })),
}) as ReportFiling

test("an oversized batch goes to the keeper in mails that fit, the rest on later passes, and the loop never fails on it", async () => {
  const f = fixture()
  f.file(reportOf(1, [agentFiling("fixer-0", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.kit.settle(keeper)
  f.file(reportOf(1, [agentFiling("fixer-0", "lucky-otter")]), ...Array.from({ length: 8 }, (_, index) => reportOf(index + 2, Array.from({ length: 5 }, (_, filing) => bulkyFiling(filing)))))
  await f.loop()
  const first = f.mail.filter((sent) => sent.id === keeper).map((sent) => sent.body).join("\n")
  expect(first).toContain("## R-2")
  expect(first).not.toContain("## R-9")
  for (let turn = 0; turn < 8 && !f.mail.some((sent) => sent.id === keeper && sent.body.includes("## R-9")); turn += 1) {
    f.kit.settle(keeper)
    await f.loop()
  }
  expect(f.mail.some((sent) => sent.id === keeper && sent.body.includes("## R-9"))).toBe(true)
})

test("only the keeper works the backlog; a written spec starts a builder at once on its own clone, with no Go ahead", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await expect(f.invoke("writeSpec", f.spec)).rejects.toThrow("Only Upkeep's keeper writes a spec.")
  await expect(f.invoke("writeSpec", f.spec, f.as("stranger"))).rejects.toThrow("Only Upkeep's keeper works the backlog.")
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!
  expect(builder.displayName).toBe("R-1 · build · Push on an ADR question refused although Brian pressed it")
  expect(f.kit.get(builder.id).details).toMatchObject({ program: "claude-code" })
  const brief = f.wordsTo(builder.id)
  expect(brief).toContain("No one presses Go ahead")
  expect(brief).toContain("Cause: c")
  expect(brief).toContain("scripts/sync-setup.ts /setup/brian-setup/tend/contexts`")
  expect(f.tierOf("R-1")).toBe("Building")
  expect(f.lastDraw().needs).toBe(0)
})

test("six builders run at once by default; the seventh spec waits until one lands", async () => {
  const f = fixture()
  const ids = [1, 2, 3, 4, 5, 6, 7]
  f.file(...ids.map((number) => reportOf(number, [agentFiling(`fixer-${number}`, "lucky-otter")])))
  await f.loop()
  const keeper = f.keeper().id
  for (const number of ids) await f.invoke("writeSpec", { ...f.spec, report: `R-${number}` }, f.as(keeper))
  expect(f.builders()).toHaveLength(6)
  expect(f.tierOf("R-7")).toBe("Queued for a builder")
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(f.builders()[0]!.id))
  expect(f.builders()).toHaveLength(7)
  expect(f.tierOf("R-7")).toBe("Building")
})

test("the setup's buildersAtOnce caps how many builders run at once", async () => {
  const f = fixture({ asks: true, buildersAtOnce: 2 })
  f.file(...[1, 2, 3].map((number) => reportOf(number, [agentFiling(`fixer-${number}`, "lucky-otter")])))
  await f.loop()
  const keeper = f.keeper().id
  for (const id of ["R-1", "R-2", "R-3"]) await f.invoke("writeSpec", { ...f.spec, report: id }, f.as(keeper))
  expect(f.builders()).toHaveLength(2)
  expect(f.tierOf("R-3")).toBe("Queued for a builder")
})

test("a builder that cannot start on the uplifters' pick waits half an hour before it is tried again, on that same pick", async () => {
  const f = fixture()
  await f.loop()
  await f.invoke("uplifters", { pick: { program: "claude-code", model: "opus" } })
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.failSpawns(1)
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  expect(f.builders()).toHaveLength(0)
  expect(f.lastDraw().tiers.find((tier) => tier.phase === "queued")!.cases[0]!.meta).toContain("no builder could start: No uplifter could start on Claude Code · opus: no room")
  await f.loop()
  expect(f.builders()).toHaveLength(0)
  f.later(30 * 60 * 1000)
  await f.loop()
  expect(f.builders()).toHaveLength(1)
  expect(f.kit.get(f.builders()[0]!.id).details).toMatchObject({ program: "claude-code" })
})

test("Brian picks the one model uplifters start on from what this Mac offers, never LiteLLM, and the keeper starts on it", async () => {
  const f = fixture()
  await f.loop()
  expect(f.lastDraw().agents.offered.map((pick) => pick.id)).toEqual(["claude-code:opus", "claude-code:claude-haiku-4-5", "pi:openai-codex/gpt-6.1-sol", "pi:openai-codex/gpt-6-luna"])
  expect(f.lastDraw().agents.uplifter.label).toBe("Claude Code · opus")
  await expect(f.invoke("uplifters", { pick: { program: "pi", model: "litellm/anthropic/us/claude-opus-5-5" } })).rejects.toThrow("never runs on LiteLLM")
  await expect(f.invoke("uplifters", { pick: { program: "codex", model: "gpt-6" } })).rejects.toThrow("not offered on this Mac")
  await f.invoke("uplifters", { pick: { program: "pi", model: "openai-codex/gpt-6.1-sol" } })
  expect(f.lastDraw().agents.uplifter.label).toBe("Pi · openai-codex/gpt-6.1-sol")
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  expect(f.kit.get(f.keeper().id).details).toMatchObject({ program: "pi", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" } })
})

test("a new watcher model rests the watcher running now; the next one starts on the new model", async () => {
  const f = fixture()
  f.log(group("git\nfatal", "fatal: not a git repository"))
  await f.loop()
  const first = f.lastDraw().watcher.session!
  await f.invoke("watcherModel", { pick: { program: "claude-code", model: "claude-haiku-4-5" } })
  expect(f.rested).toEqual([first])
  f.log(group("error\nrelay", "a source publication relay pass failed:", NOW + 1))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  const second = f.kit.props().find((session) => session.displayName === "Log watcher · Claude Code · claude-haiku-4-5")!
  expect(f.kit.get(second.id).details).toMatchObject({ program: "claude-code" })
})

test("a joined report leaves the page into the other; a station fix lands done, every reporter of both hears once, the keeper hears, and the builder may stop", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await expect(f.invoke("merge", { report: "R-2", into: "R-2" }, f.as(keeper))).rejects.toThrow("cannot join itself")
  await f.invoke("merge", { report: "R-2", into: "R-1" }, f.as(keeper))
  expect(f.tierOf("R-2")).toBeUndefined()
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ id: "R-1", count: 3 })
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  await expect(f.invoke("landed", { commit: "abc1234def", size: "reload" })).rejects.toThrow()
  const answer = await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  expect(answer).toMatchObject({ waiting: "nothing: you can stop" })
  expect(f.tierOf("R-1")).toBe("Done")
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toEqual([
    { id: "fixer-1", body: "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend abc1234def; the station has reloaded, so it should work now." },
    { id: "fixer-2", body: "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend abc1234def; the station has reloaded, so it should work now." },
  ])
  expect(f.wordsTo(keeper)).toContain("R-1 landed in tend abc1234def.")
})

test("a keeper who reported the trouble hears its landing once, in the keeper's words", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling(keeper, "steady-whale")]))
  await f.loop()
  await f.invoke("writeSpec", { ...f.spec, report: "R-2" }, f.as(keeper))
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(f.builders()[0]!.id))
  const words = f.wordsTo(keeper)
  expect(words).toContain("R-2 landed in tend abc1234def.")
  expect(words).not.toContain("Upkeep fixed what you reported")
})

test("a report the keeper filed and Upkeep closes is not also mailed to the keeper as its reporter", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling(keeper, "steady-whale")]))
  await f.loop()
  await f.invoke("notTend", { report: "R-2", reason: "dev-brian ran out of disk." }, f.as(keeper))
  expect(f.mail.filter((sent) => sent.id === keeper && sent.body.includes("dev-brian ran out of disk."))).toEqual([])
})

test("a reload landing is refused, naming the files, while the setup checkout holds station files nobody committed; the report stays building", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  f.answers.set("git status --porcelain --untracked-files=all -- brian-setup/tend", { exitCode: 0, stdout: "?? brian-setup/tend/lib/reviewer-requests.ts\n", stderr: "" })
  await expect(f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))).rejects.toThrow("ai-sharing holds station files nobody committed: lib/reviewer-requests.ts; commit and push them, then call landed again.")
  expect(f.tierOf("R-1")).toBe("Building")
  expect(f.ran.find((one) => one.argv.join(" ").startsWith("git status --porcelain --untracked-files=all -- brian-setup/tend"))?.cwd).toBe("/setup")
  f.answers.delete("git status --porcelain --untracked-files=all -- brian-setup/tend")
  await expect(f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))).resolves.toMatchObject({ report: "R-1" })
})

test("an install landing does not read the setup checkout", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  await f.invoke("writeSpec", f.spec, f.as(f.keeper().id))
  f.answers.set("git status --porcelain --untracked-files=all -- brian-setup/tend", { exitCode: 0, stdout: "?? brian-setup/tend/lib/x.ts\n", stderr: "" })
  await expect(f.invoke("landed", { commit: "abc1234def", size: "install" }, f.as(f.builders()[0]!.id))).resolves.toMatchObject({ report: "R-1" })
})

test("a second landed call for the same case and commit sends no notice again", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  const first = f.wordsTo(keeper)
  const mailed = f.mail.length
  await expect(f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))).resolves.toMatchObject({ report: "R-1" })
  expect(f.wordsTo(keeper)).toBe(first)
  expect(f.mail.length).toBe(mailed)
  expect(first.split("R-1 landed in tend abc1234def.").length).toBe(2)
  await expect(f.invoke("landed", { commit: "fff9999", size: "reload" }, f.as(builder))).rejects.toThrow()
})

const twoInstalling = async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", { ...f.spec, size: "install" }, f.as(keeper))
  await f.invoke("writeSpec", { ...f.spec, report: "R-2", size: "install" }, f.as(keeper))
  const builderOf = (id: string) => f.builders().find((session) => session.displayName.startsWith(`${id} · `))!.id
  await f.invoke("landed", { commit: "aaa1111", size: "install" }, f.as(builderOf("R-1")))
  await f.invoke("landed", { commit: "bbb2222", size: "install" }, f.as(builderOf("R-2")))
  return f
}

const tagged = (f: { answers: Map<string, { exitCode: number; stdout: string; stderr: string }> }) => {
  f.answers.set("git tag --list v*-alpha.131", { exitCode: 0, stdout: "v0.0.1-alpha.131\n", stderr: "" })
  f.answers.set("git rev-parse v0.0.1-alpha.131^{commit}", { exitCode: 0, stdout: "built131\n", stderr: "" })
}

test("an app fix waits for the next install on its own, needing nothing from Brian", async () => {
  const f = await twoInstalling()
  expect(f.tierOf("R-1")).toBe("In the next install")
  expect(f.lastDraw().needs).toBe(0)
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toEqual([])
})

test("the running build whose tagged built commit carries a fix moves it to done and tells its reporters once; a fix it does not carry waits", async () => {
  const f = await twoInstalling()
  f.updateLine("alpha.131 is running")
  tagged(f)
  f.answers.set("git merge-base --is-ancestor aaa1111 built131", { exitCode: 0, stdout: "", stderr: "" })
  f.answers.set("git merge-base --is-ancestor bbb2222 built131", { exitCode: 1, stdout: "", stderr: "" })
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Done")
  expect(f.tierOf("R-2")).toBe("In the next install")
  expect(f.ran.filter((run) => run.cwd === "/tend").map((run) => run.argv[1])).toEqual(["fetch", "tag", "rev-parse", "merge-base", "merge-base"])
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toEqual([
    { id: "fixer-1", body: "Upkeep fixed what you reported (Push on an ADR question refused although Brian pressed it) in tend aaa1111, and Brian has installed it, so it should work now." },
  ])
  await f.loop()
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toHaveLength(1)
  expect(f.tierOf("R-2")).toBe("In the next install")
})

test("nothing moves while the daemon will not say what runs, while an update only waits, or when no tag names the running version's build", async () => {
  const f = await twoInstalling()
  f.answers.set("git merge-base --is-ancestor", { exitCode: 0, stdout: "", stderr: "" })
  await f.loop()
  f.updateLine("alpha.132 ready")
  await f.loop()
  expect(f.ran.filter((run) => run.cwd === "/tend")).toEqual([])
  f.updateLine("alpha.131 is running")
  f.answers.set("git tag --list v*-alpha.131", { exitCode: 0, stdout: "", stderr: "" })
  await f.loop()
  f.answers.set("git fetch --quiet --tags origin", { exitCode: 128, stdout: "", stderr: "fatal: not a git repository" })
  await f.loop()
  expect(f.tierOf("R-1")).toBe("In the next install")
  expect(f.tierOf("R-2")).toBe("In the next install")
  expect(f.mail.filter((sent) => sent.id.startsWith("fixer"))).toEqual([])
})

const ADR_OPTIONS = [{ label: "Yes", consequence: "Leads land ADRs" }, { label: "No", consequence: "Only Brian presses Push on an ADR" }]

test("a product question goes on the keeper's board, the report waits on Brian until he answers there, then the keeper reads it again", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  const result = await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper))
  const [ask] = f.kit.get(keeper).asks
  expect(ask).toMatchObject({ id: (result as { ask: string }).ask, raisedBy: { kind: "station", stationId: "upkeep" }, answer: null, questions: [{ question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }] })
  expect(ask!.context).toContain("R-1")
  expect(ask!.wait.waits).toBe(false)
  expect(f.tierOf("R-1")).toBe("Needs your answer")
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Needs your answer")
  f.kit.get(keeper).asks[0] = { ...ask!, answer: { at: "2026-10-09T12:05:00.000Z", by: { kind: "person" }, values: ["No"], delivery: { kind: "delivered", at: "2026-10-09T12:05:00.000Z" } } }
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.lastDraw().needs).toBe(0)
})

test("on a Tend without board asks, the keeper is told to raise the question with sessions.ask itself", async () => {
  const f = fixture({ asks: false })
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  const result = await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper))
  expect(JSON.stringify(result)).toContain("sessions.ask")
  expect(f.tierOf("R-1")).toBe("Needs your answer")
})

test("Brian's open question on a report closes by itself once its spec is written, and stays closed when the fix lands", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  const asked = await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper)) as { ask: string }
  await f.loop()
  expect(f.withdrawn).toEqual([])
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(f.builders()[0]!.id))
  await f.loop()
  await f.loop()
  expect(f.withdrawn).toEqual([{ session: keeper, ask: asked.ask, why: "R-1 landed in abc1234def; this question no longer applies." }])
})

test("Brian's open question on a report closes by itself when the keeper closes the report as not a Tend problem", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  const asked = await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper)) as { ask: string }
  await f.invoke("notTend", { report: "R-1", reason: "The PR merged already." }, f.as(keeper))
  await f.loop()
  expect(f.withdrawn).toEqual([{ session: keeper, ask: asked.ask, why: "R-1 was closed: The PR merged already." }])
  expect(f.kit.get(keeper).asks[0]!.answer).not.toBeNull()
})

test("Brian's open question on a report closes by itself when the report joins another", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  const asked = await f.invoke("ask", { report: "R-2", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper)) as { ask: string }
  await f.invoke("merge", { report: "R-2", into: "R-1" }, f.as(keeper))
  await f.loop()
  expect(f.withdrawn).toEqual([{ session: keeper, ask: asked.ask, why: "R-2 joined R-1; this question no longer applies." }])
})

test("on a Tend without withdrawAsk, a closed report's question stays open and the pass goes on", async () => {
  const f = fixture({ asks: true, withdraws: false })
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper))
  await f.invoke("notTend", { report: "R-1", reason: "The PR merged already." }, f.as(keeper))
  await f.loop()
  expect(f.kit.get(keeper).asks[0]!.answer).toBeNull()
  expect(f.tierOf("R-1")).toBe("Not a Tend problem")
})

test("a product question needs Brian's answer on the page and on the keeper's board; the spec he settles is built", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("ask", { report: "R-1", question: "Should a lead press Push on an ADR?", options: ADR_OPTIONS }, f.as(keeper))
  expect(f.tierOf("R-1")).toBe("Needs your answer")
  expect(f.lastDraw().needs).toBe(1)
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ question: "Should a lead press Push on an ADR?", session: keeper })
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  expect(f.tierOf("R-1")).toBe("Building")
})

test("the keeper asks the reporting agent; its reply reaches the keeper, and no reply in two hours is said too", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  f.kit.settle(keeper)
  await f.invoke("askReporter", { report: "R-1", question: "Which PR were you on?" }, f.as(keeper))
  await f.invoke("askReporter", { report: "R-2", question: "Which branch?" }, f.as(keeper))
  expect(f.mail.find((sent) => sent.id === "fixer-1")!.body).toContain("Which PR were you on?")
  expect(f.tierOf("R-1")).toBe("Asking the reporter")
  f.answer("fixer-1", "It was #3820, on its fix lane.")
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Asking the reporter")
  f.later(60 * 1000)
  await f.loop()
  expect(f.wordsTo(keeper)).toContain("R-1: fixer-1, which reported it, answered your question:\n\nIt was #3820, on its fix lane.")
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  f.later(2 * 60 * 60 * 1000)
  await f.loop()
  expect(f.wordsTo(keeper)).toContain("R-2: the agents that reported it did not answer in two hours.")
  expect(f.tierOf("R-2")).toBe("Keeper reading")
})

test("a builder that holds goes back to the keeper; the spec written again goes to the same builder", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  await expect(f.invoke("hold", { reason: "x" }, f.as("stranger"))).rejects.toThrow("No report Upkeep is building belongs to this session.")
  await f.invoke("hold", { reason: "The cause is in the daemon, not the station." }, f.as(builder))
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.wordsTo(keeper)).toContain("R-1: its builder holds — The cause is in the daemon, not the station.")
  f.kit.settle(builder)
  await f.invoke("writeSpec", { ...f.spec, size: "install" }, f.as(keeper))
  expect(f.builders()).toHaveLength(1)
  expect(f.wordsTo(builder)).toContain("R-1: the keeper settled what you held on.")
  expect(f.tierOf("R-1")).toBe("Building")
})

test("Not a Tend problem closes the report and the reporters are told why; the keeper may close it the same way", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("dismiss", { report: "R-1", reason: "The refusal was right: an agent pressed it." })
  expect(f.tierOf("R-1")).toBe("Not a Tend problem")
  expect(f.wordsTo(keeper)).toContain("Brian closed R-1: not a Tend problem")
  expect(f.mail).toContainEqual({ id: "fixer-1", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — The refusal was right: an agent pressed it.." })
  await f.invoke("notTend", { report: "R-2", reason: "dev-brian ran out of disk." }, f.as(keeper))
  expect(f.tierOf("R-2")).toBe("Not a Tend problem")
  expect(f.mail).toContainEqual({ id: "fixer-2", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — dev-brian ran out of disk.." })
})

test("the same trouble after a fix landed goes back to the keeper; after Brian's Not a Tend problem it stays closed and the new reporter hears why", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(f.builders()[0]!.id))
  await f.invoke("dismiss", { report: "R-2", reason: "Looked right." })
  f.kit.settle(keeper)
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "quiet-wren")]), reportOf(15, [agentFiling("fixer-2", "brave-heron"), agentFiling("fixer-4", "pale-moth")]))
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.wordsTo(keeper)).toContain("Where it stands: It came back: the same trouble was reported again after its fix landed.")
  expect(f.tierOf("R-2")).toBe("Not a Tend problem")
  expect(f.wordsTo(keeper).split("## R-2")).toHaveLength(2)
  expect(f.mail.filter((sent) => sent.id === "fixer-4")).toEqual([{ id: "fixer-4", body: "Upkeep closed what you reported (Push refused on an ADR): not a Tend problem — Looked right.." }])
})

test("a keeper that could not start on the uplifters' pick is started on it at the next pass: Upkeep walks no ladder of its own", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  f.failNextSpawn()
  await expect(f.loop()).rejects.toThrow("No uplifter could start on Claude Code · opus: no room")
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.kit.props()).toHaveLength(0)
  await f.loop()
  expect(f.wordsTo(f.keeper().id)).toContain("One report for the backlog")
  expect(f.kit.get(f.keeper().id).details).toMatchObject({ program: "claude-code", model: { modelId: "opus" } })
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
  expect(f.keeper().displayName).toBe("Upkeep keeper")
})

test("Report a problem hands Brian's report to the keeper, carrying the page he pressed it from, and opens the keeper", async () => {
  const f = fixture()
  const answer = await f.invoke("report", {}, { kind: "user" }, { page: "Pull requests · #3851" }) as { report: string; session: string; open: { session: string } }
  expect(answer.report).toBe("R-1")
  expect(answer.session).toBe(f.keeper().id)
  expect(answer.open).toEqual({ session: answer.session })
  expect(f.wordsTo(answer.session)).toContain("He pressed Report a problem on this page: Pull requests · #3851.")
  expect(f.lastDraw().tiers[0]!.cases[0]!.facts).toEqual([{ k: "Page", v: "Pull requests · #3851" }])
  expect(f.lastDraw().tiers[0]!.cases[0]).toMatchObject({ id: "R-1", source: "you", said: { kind: "conversation" }, byline: "Started by you", phase: "asking" })
  await f.loop()
  expect(f.wordsTo(answer.session).split("R-1 — a report from Brian")).toHaveLength(2)
})

test("Open the keeper opens the one standing, or starts it", async () => {
  const f = fixture()
  const first = await f.invoke("keeper", {}) as { session: string }
  const again = await f.invoke("keeper", {}) as { session: string }
  expect(again.session).toBe(first.session)
  expect(f.kit.props()).toHaveLength(1)
})

test("the uplifters of an older Upkeep rest, and their reports go to the keeper", async () => {
  const f = fixture()
  writeFileSync(f.settings.statePath, JSON.stringify({
    version: 1, next: 3,
    cases: [
      { id: "R-1", origin: { kind: "report", machine: "brian@dev-brian", number: 14 }, title: "Push refused on an ADR", phase: "speccing", uplifter: "sess-old-1", spec: null, outcome: { kind: "open" }, filings: 1, told: [] },
      { id: "R-2", origin: { kind: "report", machine: "brian@dev-brian", number: 15 }, title: "Done one", phase: "done", uplifter: "sess-old-2", spec: null, outcome: { kind: "landed", commit: "abc", size: "reload" }, filings: 1, told: [] },
    ],
    watcher: { on: false, session: null, seen: [], lastPassAt: null, filtered: 0, sent: 0 },
    agents: { uplifters: [{ program: "claude-code", model: "opus" }], watcher: { program: "pi", model: "openai-codex/gpt-6-luna" } },
  }))
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  expect(f.rested).toEqual(["sess-old-1", "sess-old-2"])
  expect(f.wordsTo(f.keeper().id)).toContain("One report for the backlog")
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.tierOf("R-2")).toBe("Done")
  await f.loop()
  expect(f.rested).toEqual(["sess-old-1", "sess-old-2"])
})

test("a builder that is gone frees its slot and its spec gets a new builder; one resting two hours goes back to the keeper, and may still land", async () => {
  const f = fixture()
  f.file(reportOf(1, [agentFiling("fixer-1", "lucky-otter")]), reportOf(2, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.invoke("writeSpec", { ...f.spec, report: "R-2" }, f.as(keeper))
  const [first, second] = f.builders()
  await f.loop()
  await f.kit.sessions.delete(first!.id)
  f.kit.settle(second!.id)
  await f.loop()
  expect(f.builders().map((session) => session.id)).not.toContain(first!.id)
  expect(f.builders()).toHaveLength(2)
  expect(f.tierOf("R-1")).toBe("Building")
  expect(f.tierOf("R-2")).toBe("Building")
  f.later(60 * 60 * 1000)
  await f.loop()
  expect(f.tierOf("R-2")).toBe("Building")
  f.later(60 * 60 * 1000)
  await f.loop()
  expect(f.tierOf("R-2")).toBe("Keeper reading")
  expect(f.wordsTo(keeper)).toContain("R-2: its builder holds — Its builder has rested two hours without landing or holding.")
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(second!.id))
  expect(f.tierOf("R-2")).toBe("Done")
})

const revivedFor = (body: string): string | null => /^(R-\d+) — .*\nUpkeep woke you: you stopped mid-build\./.exec(body)?.[1] ?? null

test("a builder that exits or rests mid-build is woken with its case and the brief it was started with", async () => {
  const f = fixture()
  f.file(reportOf(1, [agentFiling("fixer-1", "lucky-otter")]), reportOf(2, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", { ...f.spec, title: "Revive carries the brief", change: "Send the build brief again when Upkeep wakes a builder." }, f.as(keeper))
  await f.invoke("writeSpec", { ...f.spec, report: "R-2", title: "Rest carries the brief", change: "Name the case when a resting builder is woken." }, f.as(keeper))
  const [exiting, resting] = f.builders().map((session) => session.id)
  f.kit.rest(exiting!)
  f.kit.settle(resting!)
  await f.loop()
  const revivedTo = (id: string) => f.mail.filter((sent) => sent.id === id && revivedFor(sent.body) !== null).map((sent) => sent.body)
  const [exited] = revivedTo(exiting!)
  expect(revivedFor(exited!)).toBe("R-1")
  expect(exited).toContain("If your conversation still has this build, carry on from your checkout; if it doesn't, start from this brief.")
  expect(exited).toContain("Revive carries the brief")
  expect(exited).toContain("Send the build brief again when Upkeep wakes a builder.")
  const [rested] = revivedTo(resting!)
  expect(revivedFor(rested!)).toBe("R-2")
  expect(rested).toContain("Rest carries the brief")
  expect(rested).toContain("Name the case when a resting builder is woken.")
})

test("a builder whose conversation exits mid-build is woken once per stop and shows as stopped until it runs again; one that landed or held is left resting", async () => {
  const f = fixture()
  f.file(reportOf(1, [agentFiling("fixer-1", "lucky-otter")]), reportOf(2, [agentFiling("fixer-2", "brave-heron")]), reportOf(3, [agentFiling("fixer-3", "calm-finch")]))
  await f.loop()
  const keeper = f.keeper().id
  for (const report of ["R-1", "R-2", "R-3"]) await f.invoke("writeSpec", { ...f.spec, report }, f.as(keeper))
  const [building, landed, holding] = f.builders().map((session) => session.id)
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(landed!))
  await f.invoke("hold", { reason: "Needs a product call." }, f.as(holding!))
  const woken = (id: string) => f.mail.filter((sent) => sent.id === id && revivedFor(sent.body) !== null).length
  for (const id of [building!, landed!, holding!]) f.kit.rest(id)
  await f.loop()
  expect(woken(building!)).toBe(1)
  expect(woken(landed!)).toBe(0)
  expect(woken(holding!)).toBe(0)
  expect(f.lastDraw().tiers.flatMap((tier) => tier.cases).find((drawn) => drawn.id === "R-1")?.meta).toStartWith("builder stopped mid-build")
  await f.loop()
  expect(woken(building!)).toBe(1)
  f.kit.settle(building!)
  await f.loop()
  expect(f.lastDraw().tiers.flatMap((tier) => tier.cases).find((drawn) => drawn.id === "R-1")?.meta).toStartWith("builder building")
  f.kit.rest(building!)
  await f.loop()
  expect(woken(building!)).toBe(2)
  expect(f.tierOf("R-1")).toBe("Building")
})

test("a builder that comes back resting mid-build is woken once at once, even across a reload; resting again it goes back to the keeper after two hours", async () => {
  const f = fixture()
  f.file(reportOf(1, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  const woken = () => f.mail.filter((sent) => sent.id === builder && revivedFor(sent.body) === "R-1").length
  await f.loop()
  expect(woken()).toBe(0)
  f.kit.settle(builder)
  await f.loop()
  expect(woken()).toBe(1)
  expect(f.tierOf("R-1")).toBe("Building")
  await f.loop()
  f.reactivate()
  await f.loop()
  expect(woken()).toBe(1)
  f.later(BUILDER_IDLE_MS)
  await f.loop()
  expect(woken()).toBe(1)
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  expect(f.wordsTo(keeper)).toContain(`R-1: its builder holds — ${BUILDER_STOPPED}`)
})

test("a reply read after Brian closed the report changes nothing, and a transcript without Upkeep's question is no answer", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("askReporter", { report: "R-1", question: "Which PR?" }, f.as(keeper))
  await f.invoke("askReporter", { report: "R-2", question: "Which branch?" }, f.as(keeper))
  await f.invoke("dismiss", { report: "R-1", reason: "Fixed elsewhere." })
  f.answer("fixer-1", "#3820")
  f.stale("fixer-2")
  f.later(60 * 1000)
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Not a Tend problem")
  expect(f.wordsTo(keeper)).not.toContain("answered your question")
  expect(f.tierOf("R-2")).toBe("Asking the reporter")
})

test("a spec written while a pass starts builders starts one builder for it", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.holdNextSpawn()
  const writing = f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.spawnHeld()
  const pass = f.loop()
  f.releaseSpawn()
  await Promise.all([writing, pass])
  expect(f.builders()).toHaveLength(1)
})

test("a new keeper hears every report the one before it held, and closing a held report rests its builder", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const first = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(first))
  const builder = f.builders()[0]!.id
  await f.invoke("hold", { reason: "Needs a product call." }, f.as(builder))
  await f.invoke("dismiss", { report: "R-1", reason: "Brian decided against it." })
  expect(f.rested).toContain(builder)
  await f.kit.sessions.delete(first)
  await f.loop()
  const second = f.keeper().id
  expect(second).not.toBe(first)
  expect(f.wordsTo(second)).toContain("## R-2")
  expect(f.wordsTo(second)).not.toContain("## R-1")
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
  f.log(group("git\nfatal", "fatal: not a git repository"), group("error\nrelay", "a source publication relay pass failed:", NOW + WATCH_EVERY_MS + 1))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  const latest = f.kit.get(watcher.id).prompts.slice(told).map((prompt) => prompt.message).join("\n")
  expect(latest).toContain("a source publication relay pass failed:")
  expect(latest).not.toContain("not a git repository")
})

test("a group naming its sessions reaches the watcher as its count across them and each session's own count (R-267)", async () => {
  const f = fixture()
  const at = new Date(NOW).toISOString()
  f.log({
    ...group("error\nmail", '[tend] mail could not be delivered to "sess-2d37149b-f53a":'),
    subjects: [{ id: "sess-2d37149b-f53a", count: 2, firstAt: at, lastAt: at }, { id: "sess-481fd624-aaaa", count: 1, firstAt: at, lastAt: at }],
    moreSubjects: 0,
  } as OlderGroup)
  await f.loop()
  const told = f.kit.get(f.lastDraw().watcher.session!).prompts.map((prompt) => prompt.message).join("\n")
  expect(told).toContain("3 times across 2 sessions since")
  expect(told).toContain(`sess-2d37149b-f53a 2 times, last at ${at}; sess-481fd624-aaaa 1 time, last at ${at}`)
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
  expect(f.tierOf("R-1")).toBe("Keeper reading")
  await f.invoke("watch", { on: true })
  await f.loop()
  expect(f.groupReads()).toBe(2)
})

test("a new activation keeps the reports, the keeper and the switch: nothing starts twice", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  await f.invoke("watch", { on: false })
  f.reactivate()
  await f.loop()
  expect(f.kit.props().map((session) => session.displayName)).toEqual(["Upkeep keeper"])
  expect(f.lastDraw().watcher.on).toBe(false)
  expect(f.lastDraw().tiers.map((tier) => tier.label)).toEqual(["Keeper reading"])
})

const landedOnce = async (f: ReturnType<typeof fixture>) => {
  f.health([], [stoppedPrs])
  const opened = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  await f.invoke("landFix", { summary: "Read the queue's head only when the queue holds one" }, f.as(opened.session))
  return opened.session
}

test("a failing station on either machine stands under Stations with Fix in Upkeep; a healthy one does not, and Upkeep never offers to fix itself", async () => {
  const f = fixture()
  f.health([healthOf("alpha", "Alpha", "fp-a"), healthOf("upkeep", "Upkeep", "fp-u", [{ kind: "loop-failing", detail: "It threw." }])], [stoppedPrs])
  await f.heard()
  expect(f.lastDraw().stations).toEqual([{ key: `${DEVBOX}/prs`, stationId: "prs", machine: DEVBOX, title: "Pull requests", phase: "failing",
    failure: { kind: "stopped-after-failure", detail: STOPPED, stack: STACK }, fix: null, fixer: null, meta: `${DEVBOX} · ${STOPPED}` }])
  expect(f.lastDraw().needs).toBe(1)
  await expect(f.invoke("fix", { stationId: "upkeep", machine: "local" })).rejects.toThrow("Upkeep does not fix itself")
  await expect(f.invoke("fix", { stationId: "alpha", machine: "local" })).rejects.toThrow("Alpha on local is not failing.")
})

const pantryFailing = (count: number, fingerprint = "fp-p") => healthOf("pantry", "Pantry", fingerprint,
  [{ kind: "loop-failing", detail: `requests.progress.note is ${count} characters; it keeps at most 1000` }],
  ["at progress (pantry/leases.ts:41:9)", "at pass (pantry/station.ts:120:3)"])
const failureMails = (f: ReturnType<typeof fixture>) => {
  const keeper = f.keeper()
  return keeper === undefined ? 0 : f.wordsTo(keeper.id).split("Pantry on brian@dev-brian is failing").length - 1
}

test("a station failing in its own code on another machine mails the keeper once, with the machine, the station, the failure and its frames", async () => {
  const f = fixture()
  f.health([], [pantryFailing(1172)])
  await f.heard()
  const words = f.wordsTo(f.keeper().id)
  expect(words).toContain("Pantry on brian@dev-brian is failing in its own code (pantry)")
  expect(words).toContain("loop-failing — requests.progress.note is 1172 characters; it keeps at most 1000")
  expect(words).toContain("    at progress (pantry/leases.ts:41:9)\n    at pass (pantry/station.ts:120:3)")
  expect(words).toContain("Fix in Upkeep")
  expect(failureMails(f)).toBe(1)
})

test("the same failure heard again, or with another count in its text, is not mailed again; healthy then failing mails anew", async () => {
  const f = fixture()
  f.health([], [pantryFailing(1172)])
  await f.heard()
  await f.heard()
  f.health([], [pantryFailing(1294)])
  await f.heard()
  expect(failureMails(f)).toBe(1)
  f.health([], [healthOf("pantry", "Pantry", "fp-p")])
  await f.heard()
  f.health([], [pantryFailing(1294)])
  await f.heard()
  expect(failureMails(f)).toBe(2)
})

test("a settings refusal and Upkeep's own failure are not mailed to the keeper", async () => {
  const f = fixture()
  f.health([healthOf("upkeep", "Upkeep", "fp-u", [{ kind: "loop-failing", detail: "It threw." }])],
    [healthOf("alpha", "Alpha", null, [{ kind: "settings-refused", detail: 'The setting "login" of "alpha" is not set.' }])])
  await f.heard()
  expect(f.keeper()).toBeUndefined()
})

test("a failure already mailed before a reload is not mailed again", async () => {
  const f = fixture()
  f.health([], [pantryFailing(1172)])
  await f.heard()
  f.reactivate()
  f.health([], [pantryFailing(1294)])
  await f.heard()
  expect(failureMails(f)).toBe(1)
})

test("a station its settings refused is left to Configure: it never stands under Stations, and Fix in Upkeep refuses it", async () => {
  const f = fixture()
  f.health([healthOf("alpha", "Alpha", null, [{ kind: "settings-refused", detail: 'The setting "login" of "alpha" is not set.' }])], [])
  await f.heard()
  expect(f.lastDraw().stations).toEqual([])
  await expect(f.invoke("fix", { stationId: "alpha", machine: "local" })).rejects.toThrow("Alpha on local is not failing.")
})

test("Fix in Upkeep starts one fixer on this Mac in a clone of the setup, briefed with the failure, the recent changes and the tests, and opens it; pressed again it opens the same fixer", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  f.logDevbox({ key: "error\nprs", kind: "error", message: `[tend] the station "prs" failed with nobody listening; restarting it:`, detail: ["TypeError: Cannot read properties of undefined (reading 'head')"], count: 2, firstAt: "2026-10-09T11:00:00.000Z", lastAt: "2026-10-09T11:59:00.000Z" })
  const answer = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { fix: string; session: string; open: { session: string } }
  expect(answer).toEqual({ fix: "F-1", session: answer.session, open: { session: answer.session } })
  expect(f.cloned).toEqual(["ai-sharing"])
  const fixer = f.kit.get(answer.session)
  expect(fixer.displayName).toBe("F-1 · fix · Pull requests")
  expect(fixer.details).toMatchObject({ program: "claude-code" })
  const brief = fixer.prompts[0]!.message
  expect(brief).toContain(`stopped-after-failure — ${STOPPED}\n\nWhere its code threw, newest frame first:\n\n    at head (prs/queue.ts:12:18)\n    at pass (prs/station.ts:88:5)`)
  expect(brief).toContain("brian-setup/tend/contexts/prs")
  expect(brief).toContain("bun test contexts/prs")
  expect(brief).toContain("Brian · Read the head of the queue (queue.ts)")
  expect(brief).toContain("TypeError: Cannot read properties of undefined (reading 'head')")
  expect(f.row("F-1")).toMatchObject({ phase: "fixing", fixer: answer.session })
  const again = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  expect(again.session).toBe(answer.session)
  expect(f.kit.props()).toHaveLength(1)
})

test("a fixer's brief carries the loop failures its machine logged for the station, named bare or quoted, and none of a station whose id only starts the same", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  f.logDevbox(
    { key: "error\nprs loop", kind: "error", message: "[tend] the prs loop failed:", detail: ["RangeError: the queue ran dry"], count: 4, firstAt: "2026-10-09T11:00:00.000Z", lastAt: "2026-10-09T11:59:00.000Z" },
    { key: "error\nprs-lead loop", kind: "error", message: "[tend] the prs-lead loop failed:", detail: ["SyntaxError: the lead's own trouble"], count: 1, firstAt: "2026-10-09T11:00:00.000Z", lastAt: "2026-10-09T11:59:00.000Z" },
  )
  const answer = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  const brief = f.kit.get(answer.session).prompts[0]!.message
  expect(brief).toContain("RangeError: the queue ran dry")
  expect(brief).not.toContain("the lead's own trouble")
})

test("presses that arrive while the fixer is still starting open the one fixer it starts", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  f.holdNextSpawn()
  const first = f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as Promise<{ fix: string; session: string }>
  await f.spawnHeld()
  const second = f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as Promise<{ fix: string; session: string }>
  const third = f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as Promise<{ fix: string; session: string }>
  f.releaseSpawn()
  const answers = await Promise.all([first, second, third])
  expect(new Set(answers.map((answer) => answer.session)).size).toBe(1)
  expect(answers.map((answer) => answer.fix)).toEqual(["F-1", "F-1", "F-1"])
  expect(f.kit.props()).toHaveLength(1)
  expect(f.cloned).toEqual(["ai-sharing"])
})

test("a fix whose fixer could not start reads Failing with Fix in Upkeep again, and the next press starts its fixer", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  f.failNextSpawn()
  await expect(f.invoke("fix", { stationId: "prs", machine: DEVBOX })).rejects.toThrow()
  await f.loop()
  expect(f.lastDraw().stations.map((row) => row.key)).toEqual(["F-1"])
  expect(f.row("F-1")).toMatchObject({ phase: "failing", fix: "F-1", fixer: null })
  const answer = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { fix: string; session: string }
  expect(answer.fix).toBe("F-1")
  expect(f.row("F-1")).toMatchObject({ phase: "fixing", fixer: answer.session })
})

test("landFix refuses while the station's tests fail in the fixer's clone, and lands nothing", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  const { session } = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  f.answers.set("bun test", { exitCode: 1, stdout: "(fail) reads the head\n 1 fail", stderr: "" })
  await expect(f.invoke("landFix", { summary: "Guard the head" }, f.as(session))).rejects.toThrow("bun test contexts/prs failed in your clone, so nothing landed:\n(fail) reads the head\n 1 fail")
  const tested = f.ran.find((call) => call.argv[0] === "bun")!
  expect(tested).toEqual({ argv: ["bun", "test", "contexts/prs"], cwd: expect.stringMatching(/^\/work\/.+\/brian-setup\/tend$/) })
  expect(f.ran.filter((call) => ["fetch", "rev-list", "add", "commit", "push"].includes(call.argv[1]!) && call.cwd === "/setup/brian-setup/tend")).toEqual([])
  expect(f.loads).toEqual([])
  expect(f.row("F-1")?.phase).toBe("fixing")
})

test("a refusal for failing tests carries the end of the run, so the fixer reads every failure it names and the count", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  const { session } = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  const failures = Array.from({ length: 12 }, (_, index) => `error: expect(received).toBe(expected)\n\nExpected: ${index}\nReceived: undefined\n\n      at queue.test.ts:${index + 1}:3\n(fail) case ${index}`)
  f.answers.set("bun test", { exitCode: 1, stdout: `${failures.join("\n")}\n 0 pass\n 12 fail`, stderr: "" })
  const refusal = await f.invoke("landFix", { summary: "Guard the head" }, f.as(session)).then(() => "", (error: Error) => error.message)
  expect(refusal).toContain("(fail) case 11")
  expect(refusal).toContain("12 fail")
})

test("landFix loads the clone's station through the guarded replace, then commits only that station's files in the live checkout and pushes main", async () => {
  const f = fixture()
  const session = await landedOnce(f)
  const clone = f.ran.find((call) => call.argv[0] === "bun")!.cwd
  expect(f.loads).toEqual([{
    requestId: expect.stringMatching(/^upkeep-F-1-/),
    source: { machine: "local", directory: `${clone}/contexts/prs` },
    destinationName: "prs",
    operation: { kind: "replace", expectedStationId: "prs", expectedSourceDigest: "d-0" },
    change: { subject: "Read the queue's head only when the queue holds one", body: expect.stringContaining(`Upkeep fixer F-1 (called-${session}) for Pull requests on ${DEVBOX}`) },
  }])
  const live = "/setup/brian-setup/tend"
  expect(f.ran.filter((call) => ["add", "commit", "push", "merge", "reset"].includes(call.argv[1]!))).toEqual([
    { argv: ["git", "add", "-A", "--", "contexts/prs"], cwd: live },
    { argv: ["git", "commit", "--quiet", "-m", "Read the queue's head only when the queue holds one", "-m", expect.stringContaining("Upkeep fixer F-1"), "--", "contexts/prs"], cwd: live },
    { argv: ["git", "push", "--quiet", "origin", "abc1234def5678:refs/heads/main"], cwd: live },
  ])
  expect(f.ran.findIndex((call) => call.argv[0] === "bun")).toBeLessThan(f.ran.findIndex((call) => call.argv[1] === "add"))
  expect(f.row("F-1")).toMatchObject({ phase: "waiting", meta: `F-1 · ${DEVBOX} · ${STOPPED} · landed d-1 · pushed abc1234de` })
})

test("a landing Tend refuses because the source moved tells the fixer to take the new source, and commits nothing", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  const { session } = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  f.refuseLoad("Station load upkeep-F-1 was refused: the source digest moved.")
  await expect(f.invoke("landFix", { summary: "Guard the head" }, f.as(session))).rejects.toThrow("take the new source into your clone, re-apply your change, and call landFix again")
  expect(f.ran.filter((call) => ["add", "commit", "push"].includes(call.argv[1]!))).toEqual([])
  expect(f.row("F-1")?.phase).toBe("fixing")
})

test("a live checkout off main refuses the landing before anything loads, and the fix stays with its fixer", async () => {
  const f = fixture()
  f.answers.set("git -C /setup/brian-setup/tend branch --show-current", { exitCode: 0, stdout: "brian/try\n", stderr: "" })
  f.health([], [stoppedPrs])
  const { session } = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  await expect(f.invoke("landFix", { summary: "Guard the head" }, f.as(session))).rejects.toThrow("The live checkout is on brian/try, not main; Brian lands contexts/prs there by hand. Nothing landed.")
  expect(f.loads).toEqual([])
  expect(f.row("F-1")?.phase).toBe("fixing")
})

test("Upkeep watches the landed version run: ten quiet minutes read Healthy, and the fixer hears it and stops", async () => {
  const f = fixture()
  const session = await landedOnce(f)
  f.health([], [healthOf("prs", "Pull requests", "fp-1")])
  await f.heard()
  expect(f.row("F-1")?.phase).toBe("watching")
  f.later(FIX_HOLD_MS - 1)
  await f.loop()
  expect(f.row("F-1")?.phase).toBe("watching")
  f.later(1)
  await f.loop()
  expect(f.row("F-1")?.phase).toBe("healthy")
  expect(f.kit.get(session).prompts.at(-1)!.message).toContain("It is fixed; you can stop.")
  expect(f.rested).toEqual([session])
  expect(f.lastDraw().stations.map((row) => row.phase)).toEqual(["healthy"])
})

test("the minute pass reads no station health: a failing station shows when a frame changes, and the pass only counts the hold window on what was heard", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  await f.loop()
  expect(f.healthReads()).toBe(0)
  expect(f.lastDraw().stations).toEqual([])
  await f.heard()
  expect(f.healthReads()).toBe(1)
  expect(f.lastDraw().stations.map((row) => row.key)).toEqual([`${DEVBOX}/prs`])
  await f.loop()
  expect(f.healthReads()).toBe(1)
})

test("a watched landing whose station the health read stops naming is never called Healthy", async () => {
  const f = fixture()
  await landedOnce(f)
  f.health([], [healthOf("prs", "Pull requests", "fp-1")])
  await f.heard()
  expect(f.row("F-1")?.phase).toBe("watching")
  f.health([], [])
  await f.heard()
  f.later(FIX_HOLD_MS)
  await f.loop()
  expect(f.row("F-1")?.phase).toBe("watching")
})

test("a landed version that fails goes back to its fixer once; failing again after a second landing needs Brian", async () => {
  const f = fixture()
  const session = await landedOnce(f)
  const failing = (fingerprint: string) => [healthOf("prs", "Pull requests", fingerprint, [{ kind: "restarted-after-failure", detail: "Restarted after its code failed with nobody listening: boom" }])]
  f.health([], failing("fp-1"))
  await f.heard()
  expect(f.row("F-1")?.phase).toBe("failed-again")
  const told = f.kit.get(session).prompts.filter((prompt) => prompt.message.includes("your landing runs on")).length
  expect(told).toBe(1)
  await f.heard()
  expect(f.kit.get(session).prompts.filter((prompt) => prompt.message.includes("your landing runs on"))).toHaveLength(1)
  await f.invoke("landFix", { summary: "Catch the second empty read" }, f.as(session))
  expect(f.loads[1]!.operation).toEqual({ kind: "replace", expectedStationId: "prs", expectedSourceDigest: "d-1" })
  f.health([], failing("fp-2"))
  await f.heard()
  expect(f.row("F-1")).toMatchObject({ phase: "needs-you" })
  expect(f.lastDraw().needs).toBe(1)
})

test("only a fix's fixer lands it or gives it up; cannotFix needs Brian, and Let it go closes it and stops the fixer", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  const { session } = await f.invoke("fix", { stationId: "prs", machine: DEVBOX }) as { session: string }
  await expect(f.invoke("landFix", { summary: "x" })).rejects.toThrow("Only a fix's fixer lands it.")
  await expect(f.invoke("landFix", { summary: "x" }, f.as("stranger"))).rejects.toThrow("No open fix in Upkeep belongs to this session.")
  await f.invoke("cannotFix", { reason: "The devbox lost its GitHub token; the station is right." }, f.as(session))
  expect(f.row("F-1")).toMatchObject({ phase: "needs-you", meta: `F-1 · ${DEVBOX} · The devbox lost its GitHub token; the station is right.` })
  await f.invoke("letGo", { fix: "F-1" })
  expect(f.row("F-1")?.phase).toBe("let-go")
  expect(f.rested).toEqual([session])
  await f.loop()
  expect(f.lastDraw().stations.map((row) => [row.key, row.phase])).toEqual([[`${DEVBOX}/prs`, "failing"], ["F-1", "let-go"]])
})

test("a state or fix file Upkeep did not write is refused by its name, and a fix Upkeep wrote reads back after a restart", async () => {
  const f = fixture()
  f.health([], [stoppedPrs])
  await f.invoke("fix", { stationId: "prs", machine: DEVBOX })
  f.reactivate()
  await f.loop()
  expect(f.row("F-1")).toMatchObject({ phase: "fixing" })
  writeFileSync(f.settings.fixesPath, JSON.stringify({ version: 1, next: 2, fixes: [{ id: "F-1" }] }))
  f.reactivate()
  await expect(f.invoke("fix", { stationId: "prs", machine: DEVBOX })).rejects.toThrow("fixes.json could not be read: fixes.json does not hold Upkeep's fixes.")
  const fresh = fixture()
  writeFileSync(fresh.settings.statePath, JSON.stringify({ version: 1, next: "one" }))
  await expect(fresh.loop()).rejects.toThrow("upkeep.json could not be read: upkeep.json does not hold Upkeep's state.")
})

const CLONE_BYTES = 1887437 * 1024

const building = async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const builder = f.builders()[0]!.id
  return { f, keeper, builder, slot: f.prepared.at(-1)! }
}

const sweep = async (f: ReturnType<typeof fixture>) => {
  f.later(CLONE_SWEEP_EVERY_MS)
  await f.loop()
  await f.drain()
  f.later(CLONE_SWEEP_EVERY_MS)
  await f.loop()
}

test("a landed reload case archives its resting builder and frees its clean clone, and the page says what the sweep freed", async () => {
  const { f, keeper, builder, slot } = await building()
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  await f.loop()
  expect(f.archived).toEqual([])
  f.kit.settle(builder)
  await sweep(f)
  expect(f.archived).toEqual([builder])
  expect(f.onDisk.has(slot)).toBe(false)
  expect(f.onDisk.has(f.prepared[0]!)).toBe(true)
  expect(f.kit.props().map((session) => session.id)).toEqual([keeper])
  expect(f.lastDraw().clones).toEqual({ sweep: { at: new Date(NOW + 2 * CLONE_SWEEP_EVERY_MS).toISOString(), freed: 1, bytes: CLONE_BYTES }, kept: [] })
})

test("a landed install case keeps its builder and clone until the build carrying its commit is installed", async () => {
  const { f, builder, slot } = await building()
  await f.invoke("landed", { commit: "aaa1111", size: "install" }, f.as(builder))
  f.kit.settle(builder)
  await sweep(f)
  expect(f.archived).toEqual([])
  expect(f.onDisk.has(slot)).toBe(true)
  f.updateLine("alpha.131 is running")
  tagged(f)
  f.answers.set("git merge-base --is-ancestor aaa1111 built131", { exitCode: 0, stdout: "", stderr: "" })
  await f.loop()
  expect(f.tierOf("R-1")).toBe("Done")
  await sweep(f)
  expect(f.archived).toEqual([builder])
  expect(f.onDisk.has(slot)).toBe(false)
})

test("a held case and a case still building keep their builders and clones through every sweep", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.invoke("writeSpec", { ...f.spec, report: "R-2" }, f.as(keeper))
  const [holding, still] = f.builders().map((session) => session.id)
  await f.invoke("hold", { reason: "The cause is in the daemon." }, f.as(holding!))
  f.kit.settle(holding!)
  f.kit.settle(still!)
  await sweep(f)
  await sweep(f)
  expect(f.archived).toEqual([])
  expect([...f.onDisk]).toEqual(f.prepared)
  expect(f.lastDraw().clones).toEqual({ sweep: null, kept: [] })
})

test("a finished case's clone with local commits stays on disk, listed once with why", async () => {
  const { f, builder, slot } = await building()
  f.keeps.set(slot, CLONE_RETENTION.localCommits)
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  f.kit.settle(builder)
  await sweep(f)
  await sweep(f)
  expect(f.archived).toEqual([builder])
  expect(f.onDisk.has(slot)).toBe(true)
  expect(f.lastDraw().clones).toEqual({
    sweep: null,
    kept: [{ slot, label: "R-1 · build · Push on an ADR question refused although Brian pressed it", reason: "kept: local commits outside origin" }],
  })
})

test("a closed case's builder from before this change is archived on the first sweep, even after a reload", async () => {
  const { f, keeper, builder, slot } = await building()
  await f.invoke("hold", { reason: "Not ours." }, f.as(builder))
  await f.invoke("notTend", { report: "R-1", reason: "The disk was full." }, f.as(keeper))
  f.reactivate()
  await sweep(f)
  expect(f.archived).toEqual([builder])
  expect(f.onDisk.has(slot)).toBe(false)
})

test("a slot no record or session holds is swept, and so is one whose session is gone; a dirty orphan is kept with why", async () => {
  const { f, builder, slot } = await building()
  f.onDisk.add("orphan-clean")
  f.onDisk.add("orphan-dirty")
  f.keeps.set("orphan-dirty", CLONE_RETENTION.dirty)
  await f.invoke("hold", { reason: "Not ours." }, f.as(builder))
  await f.kit.sessions.delete(builder)
  await sweep(f)
  await sweep(f)
  expect(f.onDisk.has("orphan-clean")).toBe(false)
  expect(f.onDisk.has(slot)).toBe(false)
  expect(f.onDisk.has("orphan-dirty")).toBe(true)
  expect(f.lastDraw().clones).toEqual({
    sweep: { at: new Date(NOW + 2 * CLONE_SWEEP_EVERY_MS).toISOString(), freed: 2, bytes: 2 * CLONE_BYTES },
    kept: [{ slot: "orphan-dirty", label: "orphan-dirty", reason: "kept: changed or untracked files" }],
  })
})

test("a finished case that comes back gets a new builder in a fresh clone", async () => {
  const { f, keeper, builder, slot } = await building()
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  f.kit.settle(builder)
  await sweep(f)
  f.kit.settle(keeper)
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "quiet-wren")]))
  await f.loop()
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  const again = f.builders()[0]!.id
  expect(again).not.toBe(builder)
  expect(f.prepared.at(-1)).not.toBe(slot)
  expect(f.onDisk.has(f.prepared.at(-1)!)).toBe(true)
})

test("a builder its case no longer names is still archived once that case is closed, read from its brief", async () => {
  const { f, keeper, builder, slot } = await building()
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "quiet-wren")]))
  await f.loop()
  expect(f.archived).toEqual([])
  await f.invoke("notTend", { report: "R-1", reason: "The disk was full." }, f.as(keeper))
  f.kit.settle(builder)
  await sweep(f)
  expect(f.archived).toEqual([builder])
  expect(f.onDisk.has(slot)).toBe(false)
})

const within100ms = <T>(work: Promise<T>): Promise<T | "still running"> =>
  Promise.race([work, new Promise<"still running">((resolve) => setTimeout(() => resolve("still running"), 100))])

const finishedBuilder = async () => {
  const built = await building()
  await built.f.invoke("landed", { commit: "abc1234def", size: "reload" }, built.f.as(built.builder))
  built.f.kit.settle(built.builder)
  built.f.later(CLONE_SWEEP_EVERY_MS)
  return built
}

test("a pass stopped while a command runs ends at once, kills the command, and leaves upkeep.json as the last finished step wrote it", async () => {
  const { f } = await finishedBuilder()
  f.waitOn("du -sk")
  const stop = f.stoppable()
  const draws = f.lastDraw()
  const measured = f.ran.filter((one) => one.argv[0] === "du").length
  const passing = f.loop()
  while (f.ran.filter((one) => one.argv[0] === "du").length === measured) await new Promise((resolve) => setImmediate(resolve))
  const written = readFileSync(f.settings.statePath, "utf8")
  stop.abort(new Error("the loop stopped"))
  expect(await within100ms(Promise.resolve(passing).then(() => "ended"))).toBe("ended")
  await f.drain()
  await new Promise((resolve) => setImmediate(resolve))
  expect(f.killed.map((argv) => argv[0])).toEqual(["du"])
  expect(f.archived).toEqual([])
  expect(readFileSync(f.settings.statePath, "utf8")).toBe(written)
  expect(f.lastDraw()).toBe(draws)
})

test("a pass begun after its stop runs no step and draws nothing", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  f.stoppable().abort()
  await f.loop()
  expect(f.kit.props()).toEqual([])
  expect(f.lastDraw()).toBeUndefined()
})

test("a health run stopped before it starts ends cleanly and draws nothing", async () => {
  const f = fixture()
  f.stoppable().abort()
  await f.heard()
  expect(f.lastDraw()).toBeUndefined()
})

const settled = async () => { for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => setImmediate(resolve)) }

const liveBuildersOf = (f: ReturnType<typeof fixture>, id: string) =>
  f.kit.props().filter((session) => session.alive && (session.displayName.startsWith(`${id} · `) || session.displayName.includes(`${id} — `)))

const caseOnDisk = (f: ReturnType<typeof fixture>, id: string) =>
  (JSON.parse(readFileSync(f.settings.statePath, "utf8")) as { cases: { id: string; phase: string; builder: string | null }[] }).cases.find((held) => held.id === id)!

const twoSpecced = async () => {
  const f = fixture({ asks: true, buildersAtOnce: 1 })
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.invoke("writeSpec", { ...f.spec, report: "R-2" }, f.as(keeper))
  return { f, keeper, builder: f.builders()[0]!.id }
}

const stoppedAfterSpawn = async (stopping: (f: ReturnType<typeof fixture>, stop: AbortController) => void) => {
  const { f, builder } = await twoSpecced()
  f.holdNextSpawn()
  const stop = f.stoppable()
  const landing = f.call("landed", { commit: "abc1234def", size: "reload" }, f.as(builder)).then(() => "answered", (error: unknown) => `refused: ${(error as Error).message}`)
  await f.spawnHeld()
  f.releaseSpawn()
  await new Promise((resolve) => setImmediate(resolve))
  stopping(f, stop)
  await landing
  await f.drain()
  await settled()
  return f
}

test("a landed call stopped while it starts the next builder answers at once, and the builder it spawned is recorded once, never left unrecorded", async () => {
  const { f, builder } = await twoSpecced()
  f.holdNextSpawn()
  const stop = f.stoppable()
  const landing = f.call("landed", { commit: "abc1234def", size: "reload" }, f.as(builder)).then(() => "answered", (error: unknown) => `refused: ${(error as Error).message}`)
  await f.spawnHeld()
  stop.abort(new Error("the activation retired"))
  expect(await within100ms(landing)).toBe("answered")
  f.releaseSpawn()
  await f.drain()
  await settled()
  expect(caseOnDisk(f, "R-1").phase).not.toBe("building")
  f.stoppable()
  await f.loop()
  const live = liveBuildersOf(f, "R-2")
  expect(live).toHaveLength(1)
  expect(caseOnDisk(f, "R-2")).toMatchObject({ phase: "building", builder: live[0]!.id })
})

test("a pass stopped after a builder spawned but before its lease is written starts no second builder for that case", async () => {
  const f = await stoppedAfterSpawn((_, stop) => stop.abort(new Error("the upkeep loop pass has run for 10 minutes")))
  f.stoppable()
  await f.loop()
  const live = liveBuildersOf(f, "R-2")
  expect(live).toHaveLength(1)
  expect(caseOnDisk(f, "R-2")).toMatchObject({ phase: "building", builder: live[0]!.id })
})

test("a station reload after a builder spawned but before its lease is written starts no second builder for that case", async () => {
  const f = await stoppedAfterSpawn((fixed, stop) => { stop.abort(new Error("the activation retired")); fixed.reactivate() })
  f.stoppable()
  await f.loop()
  const live = liveBuildersOf(f, "R-2")
  expect(live).toHaveLength(1)
  expect(caseOnDisk(f, "R-2")).toMatchObject({ phase: "building", builder: live[0]!.id })
})

test("a pass over a minute logs its slowest steps in one line", async () => {
  const { f } = await finishedBuilder()
  f.slowOn("du -sk", 70_000)
  const logged = spyOn(console, "error").mockImplementation(() => {})
  try {
    await f.loop()
    const lines = logged.mock.calls.map((call) => call.join(" ")).filter((line) => line.includes("slowest"))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("sweeping clones 70.0s")
  } finally {
    logged.mockRestore()
  }
})

test("the clone sweep runs at most once every ten minutes", async () => {
  const { f, builder } = await building()
  await f.invoke("landed", { commit: "abc1234def", size: "reload" }, f.as(builder))
  f.kit.settle(builder)
  await f.loop()
  f.later(CLONE_SWEEP_EVERY_MS - 1)
  await f.loop()
  expect(f.archived).toEqual([])
  f.later(1)
  await f.loop()
  expect(f.archived).toEqual([builder])
})

test("writeSpec answers as soon as the spec is saved, though its builder never finishes starting", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.holdNextSpawn()
  const writing = f.call("writeSpec", f.spec, f.as(keeper))
  await f.spawnHeld()
  expect(await within100ms(writing)).toEqual({ report: "R-1", queued: true })
  expect(caseOnDisk(f, "R-1")).toMatchObject({ phase: "queued", builder: null })
  f.releaseSpawn()
  await f.drain()
})

test("writeSpec stopped while its builder starts still answers, and the next pass starts the builder", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.holdNextSpawn()
  const stop = f.stoppable()
  const writing = f.call("writeSpec", f.spec, f.as(keeper)).then((answer) => answer, (error: unknown) => `refused: ${(error as Error).message}`)
  await f.spawnHeld()
  stop.abort(new Error("the upkeep loop pass has run for 10 minutes"))
  expect(await within100ms(writing)).toEqual({ report: "R-1", queued: true })
  f.releaseSpawn()
  await f.drain()
  await settled()
  f.stoppable()
  await f.loop()
  const live = liveBuildersOf(f, "R-1")
  expect(live).toHaveLength(1)
  expect(caseOnDisk(f, "R-1")).toMatchObject({ phase: "building", builder: live[0]!.id })
})

test("a builder start that fails after writeSpec answered is recorded on the case", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  f.failSpawns(1)
  expect(await f.invoke("writeSpec", f.spec, f.as(keeper))).toEqual({ report: "R-1", queued: true })
  await f.drain()
  expect(f.builders()).toHaveLength(0)
  expect(f.lastDraw().tiers.find((tier) => tier.phase === "queued")!.cases[0]!.meta).toContain("no builder could start: No uplifter could start on Claude Code · opus: no room")
})

test("a second spec for a case already building says the spec on record is the one being built", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  const keeper = f.keeper().id
  await f.invoke("writeSpec", f.spec, f.as(keeper))
  await f.drain()
  f.later(60_000)
  await expect(f.invoke("writeSpec", f.spec, f.as(keeper))).rejects.toThrow("R-1 is already building on the spec you wrote at 12:00 UTC")
})

test("a report whose recorded answers hold control characters still starts its builder, the characters written out as escapes", async () => {
  const f = fixture()
  const broken: ReportFiling = {
    ...(agentFiling("fixer-1", "lucky-otter") as Extract<ReportFiling, { by: "agent" }>),
    happened: "Refused with a line separator.",
    calls: [{ operation: "actions.backlog.report", input: { kind: "spec" }, outcome: "refused", answer: "JSON Parse error: Unrecognized token '\u0000'", at: "2026-10-09T11:58:00.000Z" }],
  }
  f.file(reportOf(14, [broken]))
  await f.loop()
  await f.invoke("writeSpec", f.spec, f.as(f.keeper().id))
  expect(f.builders()).toHaveLength(1)
  const brief = f.wordsTo(f.builders()[0]!.id)
  expect(brief).toContain("Unrecognized token '\\u0000'")
  expect(brief).toContain("a line\\u2028separator")
})

test("a pass step that hangs past its limit lets the pass go on: later passes still read new reports and skip the step until it finishes", async () => {
  const f = fixture()
  const error = spyOn(console, "error").mockImplementation(() => {})
  try {
    f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
    await f.loop()
    f.failNextSpawn()
    await f.invoke("writeSpec", f.spec, f.as(f.keeper().id))
    f.later(RETRY_START_MS)
    f.holdNextSpawn()
    const hung = f.loop()
    await f.spawnHeld()
    f.stepLimitPassed()
    await hung
    f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
    await f.loop()
    expect(f.tierOf("R-2")).toBeDefined()
    expect(f.builders()).toHaveLength(0)
    expect(error.mock.calls.flat().join("\n")).toContain("[upkeep] starting builders has run past")
    f.releaseSpawn()
    await f.drain()
    expect(f.builders()).toHaveLength(1)
    await f.loop()
    expect(f.builders()).toHaveLength(1)
  } finally {
    error.mockRestore()
  }
})

test("a listing with the devbox unreachable opens no case, logs and draws the outage once, and keeps the devbox's reports for briefs; its next listing opens what it filed meanwhile", async () => {
  const f = fixture()
  const logged = spyOn(console, "error").mockImplementation(() => {})
  try {
    f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
    await f.loop()
    const keeper = f.keeper().id
    f.devboxAway("the channel request timed out")
    f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
    f.later(WATCH_EVERY_MS)
    await f.loop()
    f.later(WATCH_EVERY_MS)
    await f.loop()
    expect(f.lastDraw().tiers.flatMap((tier) => tier.cases.map((drawn) => drawn.id))).toEqual(["R-1"])
    expect(f.lastDraw().unread).toEqual([{ machine: DEVBOX, since: new Date(NOW + WATCH_EVERY_MS).toISOString() }])
    expect(logged.mock.calls.filter(([line]) => String(line).includes(`${DEVBOX} reports unread`))).toHaveLength(1)
    expect(f.lastDraw().tiers[0]!.cases[0]!.said).toMatchObject({ kind: "report", tried: "Brian pressed Push on my question." })
    await f.invoke("writeSpec", { ...f.spec, report: "R-1" }, f.as(keeper))
    const builder = f.builders()[0]!.id
    expect(f.wordsTo(builder)).toContain(`Tend refused: ${ADR}`)
    expect(f.wordsTo(builder)).not.toContain("no longer listed")
    f.devboxAway(null)
    f.later(WATCH_EVERY_MS)
    await f.loop()
    expect(f.lastDraw().unread).toEqual([])
    expect(f.lastDraw().tiers.flatMap((tier) => tier.cases.map((drawn) => drawn.id)).sort()).toEqual(["R-1", "R-2"])
  } finally {
    logged.mockRestore()
  }
})

test("against a daemon that lists since, Upkeep asks only past the revision it holds: a pass that knows every report gets none back, and a new filing returns that report alone", async () => {
  const f = fixture()
  f.listsSince()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  await f.loop()
  expect(f.listed.at(-1)).toEqual({ since: {} })
  f.later(WATCH_EVERY_MS)
  await f.loop()
  expect(f.listed.at(-1)).toEqual({ since: { [DEVBOX]: 15 } })
  const joined = { ...reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "calm-finch")]), revision: 16 }
  f.file(joined, reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  expect(f.listed.at(-1)).toEqual({ since: { [DEVBOX]: 15 } })
  f.later(WATCH_EVERY_MS)
  await f.loop()
  expect(f.listed.at(-1)).toEqual({ since: { [DEVBOX]: 16 } })
  expect(f.lastDraw().tiers.flatMap((tier) => tier.cases).map((drawn) => [drawn.id, drawn.count]).sort()).toEqual([["R-1", 2], ["R-2", 1]])
})

test("against a daemon that answers without its newest revision, Upkeep reads the whole listing each pass as before", async () => {
  const f = fixture()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter")]))
  await f.loop()
  f.file(reportOf(14, [agentFiling("fixer-1", "lucky-otter"), agentFiling("fixer-3", "calm-finch")]), reportOf(15, [agentFiling("fixer-2", "brave-heron")]))
  f.later(WATCH_EVERY_MS)
  await f.loop()
  expect(f.listed.every((input) => JSON.stringify(input) === JSON.stringify({ since: {} }))).toBe(true)
  expect(f.lastDraw().tiers.flatMap((tier) => tier.cases).map((drawn) => [drawn.id, drawn.count]).sort()).toEqual([["R-1", 2], ["R-2", 1]])
})
