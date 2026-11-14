import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { decodeAgentPolicy, type AgentPolicyRecord } from "../../../apps/daemon/src/state/state-document"
import { decide, ladderCrossing, markLeft, type Fence, type Standing } from "../../../apps/daemon/src/conversations/agent-routing"
import { stationLadderNamed, type ExhaustionLedger } from "../../../apps/daemon/src/conversations/agent-policy"
import { ALLOW_EVERYTHING } from "../../../apps/daemon/src/conversations/agent-fence"
import { credentialKindOf, OWN_ACCOUNT, type CredentialAvailability } from "../../../packages/tend/src/program-accounts"
import { BUDGET_WINDOW, REST_OF_STATIONS, namedStationsOf, type AgentChoice } from "tend"
import { laddersEdited } from "../../../packages/protocol/src/agents-wire"
import { prAgentsOf } from "./lib/pr-station/side"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { stationIoFixture } from "./testing/station-io"
import { UPKEEP_AGENTS } from "./stations/upkeep/station"

const PRS_AGENTS = prAgentsOf("workers")

const DEVBOX = "brian@dev-example"
const MAC = "local"

type Credentials = Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, readonly CredentialAvailability[]>>>>>>

const read = (name: string): unknown => JSON.parse(readFileSync(join(import.meta.dir, name), "utf8"))
const policies = read("agent-policy.json") as Readonly<Record<string, unknown>>
const credentials = read("agent-credentials.json") as Credentials
const policyOf = (machine: string): AgentPolicyRecord => decodeAgentPolicy(policies[machine], machine)
const ladderOf = (machine: string, name: string) => policyOf(machine).ladders![name]!
const availabilityOf = (machine: string, route: AgentChoice): readonly CredentialAvailability[] => credentials[machine]![route.program]![route.account!]!

const BUDGET_SPENT = { window: BUDGET_WINDOW, exhausted: true, detail: "429 budget_exceeded" }
const SPENT_AT = Date.parse("2026-10-28T17:05:40Z")
const RESET = Date.parse("2026-10-29T00:00:00Z")
const WEEK_AHEAD = "2026-11-04T00:00:00.000Z"

test("every machine's policy decodes as the agent policy agents.configure writes, and names only credentials the machine declares", () => {
  expect(Object.keys(policies)).toEqual([MAC, DEVBOX])
  expect(Object.keys(credentials)).toEqual([MAC, DEVBOX])
  for (const machine of Object.keys(policies)) {
    const ladders = policyOf(machine).ladders!
    const routes = Object.values(ladders).flatMap((ladder) => [...ladder.rungs, ...(ladder.onRefusal === undefined ? [] : [ladder.onRefusal])])
    for (const route of routes) {
      if (route.account === undefined || route.account === OWN_ACCOUNT) continue
      expect(credentials[machine]![route.program], `${machine}: ${route.program} ${route.account}`).toHaveProperty([route.account])
    }
  }
})

test("the devbox declares the Claude Code homes and the Pi key tags, each tag reset by its budget at 00:00 UTC", () => {
  const devbox = credentials[DEVBOX]!
  expect(Object.keys(devbox["claude-code"]!)).toEqual(["work"])
  expect(credentialKindOf("claude-code", "work")).toBe("home")
  expect(Object.keys(devbox.pi!)).toEqual(["tend-prs", "tend-base", "tend-backup"])
  expect(credentialKindOf("pi", "tend-prs")).toBe("tag")
  for (const availability of Object.values(devbox.pi!)) {
    expect(availability).toEqual([{ kind: "scheduled", window: BUDGET_WINDOW, at: "00:00", zone: "UTC" }])
  }
})

test("the devbox ladders: Workers and Backlog walk Claude Code on work then the machine's own sign-in then the Pi tags, PRs runs on tend-prs alone, us-only serves no station", () => {
  const { ladders } = policyOf(DEVBOX)
  expect(Object.keys(ladders!)).toEqual(["workers", "us-only", "prs", "safety", "default"])
  const rungsOf = (name: string) => ladders![name]!.rungs.map((rung) => `${rung.program}/${rung.account}`)
  expect(rungsOf("workers")).toEqual(["claude-code/work", "claude-code/own", "pi/tend-base", "pi/tend-backup"])
  expect(ladders!.workers!.stations).toEqual(["workers", "backlog"])
  expect(ladders!.workers!.onRefusal).toEqual({ program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } })
  expect(rungsOf("us-only")).toEqual(["pi/tend-base", "pi/tend-backup"])
  expect(ladders!["us-only"]!.stations).toEqual([])
  expect(rungsOf("prs")).toEqual(["pi/tend-prs"])
  expect(ladders!.prs!.stations).toEqual(["fixers", "reviewers"])
  for (const name of ["workers", "us-only", "prs"]) {
    for (const rung of ladders![name]!.rungs) expect(rung).toMatchObject({ model: { modelId: rung.program === "pi" ? "anthropic/us/claude-opus-5-5" : "claude-opus-5-5" }, effort: "medium" })
  }
})

test("every devbox ladder walking a Pi key probes that key, so a key whose budget is back returns before its reset", () => {
  const { ladders } = policyOf(DEVBOX)
  const probe = (account: string) => ({ program: "pi", account, model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, effort: "off", everyMinutes: 10 })
  expect(ladders!.workers!.rules.probes).toEqual([probe("tend-base"), probe("tend-backup")])
  expect(ladders!["us-only"]!.rules.probes).toEqual([probe("tend-base"), probe("tend-backup")])
  expect(ladders!.prs!.rules.probes).toEqual([probe("tend-prs")])
  for (const machine of [MAC, DEVBOX]) {
    for (const [name, ladder] of Object.entries(policyOf(machine).ladders!)) {
      const isKey = (choice: AgentChoice) => choice.program === "pi" && choice.account?.startsWith("tend-") === true
      expect(ladder.rules.probes.filter(isKey).map((probe) => probe.account), `${machine} ${name}`).toEqual(ladder.rungs.filter(isKey).map((rung) => rung.account))
    }
  }
})

test("the devbox's default ladder is Pi's own Kimi and serves the rest, so a workflow station has it the moment it appears", () => {
  const { ladders } = policyOf(DEVBOX)
  expect(ladders!.default).toEqual({
    rungs: [{ program: "pi", account: OWN_ACCOUNT, model: { provider: "litellm", modelId: "fireworks/global/kimi-k3" }, effort: "medium" }],
    rules: {
      onWarning: "stay",
      compactFromPercent: 20,
      returnOnReset: true,
      probes: [{ program: "pi", account: OWN_ACCOUNT, model: { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" }, effort: "off", everyMinutes: 15 }],
    },
    onRefusal: { program: "pi", account: OWN_ACCOUNT, model: { provider: "litellm", modelId: "modal/us/kimi-k3" } },
    stations: REST_OF_STATIONS,
  })
  for (const machine of [MAC, DEVBOX]) {
    expect(ladderOf(machine, "default").stations, machine).toBe(REST_OF_STATIONS)
    expect(stationLadderNamed(policyOf(machine), "wf-3f670f90-plan", ALLOW_EVERYTHING)?.name, machine).toBe("default")
    const served = Object.values(policyOf(machine).ladders!).flatMap(namedStationsOf)
    expect(new Set(served).size, machine).toBe(served.length)
  }
  expect(stationLadderNamed(policyOf(DEVBOX), "workers", ALLOW_EVERYTHING)?.name).toBe("workers")
})

test("re-applying either machine's policy over a default that lists every station, or that already serves the rest, leaves default serving the rest and no station served twice", () => {
  const stationIds = readdirSync(join(import.meta.dir, "stations"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  for (const machine of [MAC, DEVBOX]) {
    for (const stations of [[...stationIds, "wf-review"], REST_OF_STATIONS] as const) {
      const applied = laddersEdited({ default: { ...ladderOf(machine, "default"), stations } }, policyOf(machine).ladders!)
      expect(() => decodeAgentPolicy({ ...policyOf(machine), ladders: applied }, machine)).not.toThrow()
      expect(applied.default!.stations, machine).toBe(REST_OF_STATIONS)
    }
  }
  expect(() => decodeAgentPolicy({ ...policyOf(DEVBOX), ladders: { ...policyOf(DEVBOX).ladders!, spare: { ...ladderOf(DEVBOX, "us-only"), stations: REST_OF_STATIONS } } }, DEVBOX))
    .toThrow(/The ladders "default" and "spare" both serve every other station/)
})

test("the Mac keeps Pi on its own ChatGPT plan as a rung, and no ladder on either machine crosses the PRs or Upkeep fence it serves", () => {
  const mac = policyOf(MAC).ladders!
  expect(Object.values(mac).flatMap((ladder) => ladder.rungs).some((rung) => rung.program === "pi" && rung.account === undefined && rung.model !== undefined && "provider" in rung.model && rung.model.provider === "openai-codex")).toBe(true)
  const fences: Readonly<Record<string, Fence>> = { prs: PRS_AGENTS, upkeep: UPKEEP_AGENTS }
  for (const machine of [MAC, DEVBOX]) {
    for (const [station, fence] of Object.entries(fences)) {
      const serving = stationLadderNamed(policyOf(machine), station, fence)
      if (serving !== undefined) expect(ladderCrossing(fence, serving.ladder), `${machine} ${serving.name} → ${station}`).toBeUndefined()
    }
  }
  expect(stationLadderNamed(policyOf(MAC), "upkeep", UPKEEP_AGENTS)?.name).toBe("upkeep")
  expect(stationLadderNamed(policyOf(MAC), "fixers", PRS_AGENTS)).toBeUndefined()
  expect(stationLadderNamed(policyOf(DEVBOX), "fixers", PRS_AGENTS)?.name).toBe("prs")
})

test("a Workers conversation whose tend-base key spends its budget moves to tend-backup, and returns to tend-base at 00:00 UTC", () => {
  const ladder = ladderOf(DEVBOX, "workers")
  const [work, own, base, backup] = ladder.rungs
  const claudeSpent = [work!, own!].map((rung) => ({ program: rung.program, account: rung.account, window: "seven_day", until: WEEK_AHEAD }))
  const standing: Standing = { route: base!, home: { kind: "ladder", ladder: "workers" } }
  const mark = markLeft(base!, BUDGET_SPENT, SPENT_AT, availabilityOf(DEVBOX, base!), false)
  expect(mark.until).toBe(new Date(RESET).toISOString())
  const spent: ExhaustionLedger = { at: SPENT_AT, marks: [...claudeSpent, { ...mark, until: mark.until! }] }
  expect(decide({ standing, event: { kind: "limit", limit: BUDGET_SPENT }, ladder, fence: {}, ledger: spent })).toEqual({ kind: "move", to: backup!, why: { kind: "left", limit: BUDGET_SPENT } })
  const onBackup: Standing = { ...standing, route: backup! }
  expect(decide({ standing: onBackup, event: { kind: "idle" }, ladder, fence: {}, ledger: { ...spent, at: RESET - 1 } })).toEqual({ kind: "stay" })
  expect(decide({ standing: onBackup, event: { kind: "idle" }, ladder, fence: {}, ledger: { ...spent, at: RESET } })).toEqual({ kind: "move", to: base!, why: { kind: "freed" } })
})

test("a PRs conversation whose tend-prs key spends its budget holds until 00:00 UTC, and its fence keeps it off Claude Code", () => {
  const ladder = ladderOf(DEVBOX, "prs")
  const [prs] = ladder.rungs
  const standing: Standing = { route: prs!, home: { kind: "ladder", ladder: "prs" } }
  const mark = markLeft(prs!, BUDGET_SPENT, SPENT_AT, availabilityOf(DEVBOX, prs!), false)
  const spent: ExhaustionLedger = { at: SPENT_AT, marks: [{ ...mark, until: mark.until! }] }
  expect(decide({ standing, event: { kind: "limit", limit: BUDGET_SPENT }, ladder, fence: PRS_AGENTS, ledger: spent })).toEqual({ kind: "hold", until: RESET })
  const crossing = { ...ladder, rungs: [...ladder.rungs, ...ladderOf(DEVBOX, "workers").rungs] }
  expect(decide({ standing, event: { kind: "limit", limit: BUDGET_SPENT }, ladder: crossing, fence: PRS_AGENTS, ledger: spent })).toEqual({ kind: "move", to: ladderOf(DEVBOX, "workers").rungs[2]!, why: { kind: "left", limit: BUDGET_SPENT } })
  expect(ladderCrossing(PRS_AGENTS, ladderOf(DEVBOX, "workers"))).toBe('its rung 1 crosses it: the agent "claude-code" is outside its fence')
  expect(decide({ standing, event: { kind: "wake" }, ladder, fence: PRS_AGENTS, ledger: { ...spent, at: RESET } })).toEqual({ kind: "stay" })
})

test("on every machine Safety walks its own ladder: DeepSeek Flash on pi tend-prs, then on tend-backup, each key probed, never tend-base", () => {
  const flash = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" }
  for (const machine of [MAC, DEVBOX]) {
    const ladder = ladderOf(machine, "safety")
    expect(ladder.stations, machine).toEqual(["safety"])
    expect(ladder.rungs, machine).toEqual([
      { program: "pi", account: "tend-prs", model: flash },
      { program: "pi", account: "tend-backup", model: flash },
    ])
    expect(ladder.rules, machine).toEqual({ onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: ["tend-prs", "tend-backup"].map((account) => ({ program: "pi", account, model: flash, effort: "off", everyMinutes: 10 })) })
    expect(stationLadderNamed(policyOf(machine), "safety", ALLOW_EVERYTHING)?.name, machine).toBe("safety")
    const routes = [...ladder.rungs, ...ladder.rules.probes, ...(ladder.onRefusal === undefined ? [] : [ladder.onRefusal])]
    expect(routes.some((route) => route.account === "tend-base"), machine).toBe(false)
    const others = Object.entries(policyOf(machine).ladders!).filter(([name]) => name !== "safety")
    expect(others.filter(([, other]) => namedStationsOf(other).includes("safety")).map(([name]) => name), machine).toEqual([])
  }
})

test("every machine launches every program with Caras, one declaration per machine and none per program", () => {
  for (const machine of [MAC, DEVBOX]) expect(policyOf(machine).mcpServers).toEqual({ caras: { url: "https://mcp.caras.app/mcp" } })
})

test("on the devbox the leads' seat walks the Workers ladder within its fence, Fixers and Reviewers walk theirs within theirs, and neither reaches Claude Code unseated", () => {
  const fence = prAgentsOf("workers")
  const seat = fence.seats!.lead!
  expect(ladderCrossing(seat.fence, ladderOf(DEVBOX, "workers"))).toBeUndefined()
  expect(ladderCrossing(fence, ladderOf(DEVBOX, "prs"))).toBeUndefined()
  expect(ladderCrossing(fence, ladderOf(DEVBOX, "workers"))).toBeDefined()
  expect(ladderOf(DEVBOX, "workers").rungs.map((rung) => rung.program)[0]).toBe("claude-code")
  for (const station of ["fixers", "reviewers"]) expect(stationLadderNamed(policyOf(DEVBOX), station, fence)?.name).toBe("prs")
})

test("the machine both PR stations declare offers Claude Code to their lead seat", () => {
  const machine = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io).execution.machine()
  expect([machine.agent, ...(machine.agents ?? [])].map((program) => program?.id)).toContain("claude-code")
})
