import { stationIoFixture } from "../../testing/station-io";

import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import type { AgentProgram } from "tend"
import { fakeAgent } from "tend/testing"
import { shippedZellijAuthoring } from "./lib/workflow-machine-authoring"
import { agentProgramsFor } from "../../../../../packages/tend/src/agents"

import { createWorkersStation } from "./station"
import { createWorkersProfile, createWorkflowExecution } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { guidedMachine } from "./worker-program"
import { DECISIONS_LINE } from "./lib/decisions-guidance"
import { USAGE_LIMIT_LINE } from "./lib/usage-limit-guidance"
import { projectPeerGuidance } from "./lib/projects/peer-guidance"
import { R16_DRIVES_WORK } from "../../testing/r16-fence"

const SKILLS = ["worker-monitors", "worker-collaboration", "worker-station-changes", "worker-pull-requests", "worker-projects"]

const machineOn = (program?: string, extra: Record<string, unknown> = {}) =>
  guidedMachine(createWorkersProfile(workersSettingsOf({ repositories: [], ...(program === undefined ? {} : { program }), ...extra }), stationIoFixture().io))

const prepared = (program: AgentProgram): Record<string, string> =>
  Object.fromEntries(Object.entries(program.files ?? {}).map(([name, source]) => [name, `/prepared/${createHash("sha256").update(source).digest("hex")}-${name}`]))

const launchOf = (program: AgentProgram) => program.command({ newId: () => "11111111-1111-4111-8111-111111111111",
  stateDir: "/state/w1",
  files: prepared(program),
  environment: { HOME: "/home/me", PATH: "/usr/bin" },
})

const taughtTo = (program: AgentProgram): readonly string[] => Object.keys(program.skills ?? {})
const expectGeneralTendSkill = (program: AgentProgram) => {
  expect(program.skills).toHaveProperty("tend")
  expect(Object.keys(program.skills ?? {})).not.toContain("tend-board")
  expect(Object.keys(program.skills ?? {})).not.toContain("tend-pairing")
  expect(Object.keys(program.skills ?? {})).not.toContain("tend-cli")
}

test("a station names the program new Workers start on; pi when it names none; an unknown one is refused when the station loads", () => {
  expect(machineOn().agent?.id).toBe("pi")
  expect(machineOn("claude-code").agent?.id).toBe("claude-code")
  expect(machineOn("codex").agent?.id).toBe("codex")
  expect(machineOn("opencode").agent?.id).toBe("opencode")
  expect(() => createWorkersStation(createWorkersProfile(workersSettingsOf({ program: "gpt-cli" }), stationIoFixture().io), stationIoFixture().io))
    .toThrow('Workers runs on pi, claude-code, codex, opencode; "gpt-cli" is none of them.')
})

test("remote Pi in the dev shell replaces the shipped Pi in one provider slot", () => {
  const machine = machineOn(undefined, { machine: "dev-brian", agentShell: "nix develop --command" })
  const catalog = agentProgramsFor(machine)
  if (machine.agent === undefined) throw new Error("The remote Workers machine has no Pi program.")
  expect(machine.agent?.id).toBe("pi")
  expect(catalog.map((program) => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"])
  expect(catalog[0]).toBe(machine.agent)
  expect(catalog[0]?.label).toBe("Pi")
  expect(catalog[0]?.modelCatalog).toBeUndefined()
  expect(catalog[0]?.modelDiscovery?.protocol).toBe("pi-rpc")
  for (const program of catalog) {
    const candidate = launchOf(program)
    expect(candidate.executable).toBe("/bin/sh")
    expect(candidate.args[1]).toContain("nix develop --command")
  }
  const taught = taughtTo(catalog[0]!)
  expectGeneralTendSkill(catalog[0]!)
  for (const skill of SKILLS) expect(taught).toContain(skill)
})

test.each(["claude-code", "codex", "opencode"])("remote %s keeps its own guidance and transport inside the dev shell", (named) => {
  const catalog = agentProgramsFor(machineOn(named, { machine: "dev-brian", agentShell: "nix develop --command" }))
  expect(catalog.map(program => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"])
  for (const program of catalog) {
    const launch = launchOf(program)
    expect(launch.executable).toBe("/bin/sh")
    expect(launch.args[1]).toContain("nix develop --command")
    expectGeneralTendSkill(program)
    for (const skill of SKILLS) expect(taughtTo(program)).toContain(skill)
  }
})

test.each([undefined, "claude-code", "codex", "opencode"])("on %s, every catalog program is taught Workers' skills through its own launch", (named) => {
  const catalog = agentProgramsFor(machineOn(named))
  expect(catalog.map((program) => program.id).sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
  for (const program of catalog) {
    const taught = taughtTo(program)
    expectGeneralTendSkill(program)
    for (const skill of SKILLS) expect(taught).toContain(skill)
  }
})

test("every offered program teaches Claude Code delegation through a supervised Tend Worker", () => {
  for (const program of agentProgramsFor(machineOn())) {
    const guidance = program.skills?.["worker-collaboration"] ?? ""
    expect(guidance).toContain('program: "claude-code"')
    expect(guidance).toContain('role: "background"')
    expect(guidance).toContain("models({ program: \"claude-code\" })")
    expect(guidance).toContain("Do not launch Claude Code through a shell")
    expect(guidance).toContain("claudeCode command action is unavailable")
    expect(guidance).toContain("inspect, logs, wait, cancel, and retry")
  }
})

test("every offered program learns, once, to check the decisions Brian saved before asking him to repeat himself", () => {
  for (const program of agentProgramsFor(machineOn())) {
    const guidance = program.skills?.["worker-collaboration"] ?? ""
    expect(guidance.split(DECISIONS_LINE)).toHaveLength(2)
  }
})

test("every offered program learns, once, that Tend moves it on a usage limit and back at the reset, so it never stops to wait", () => {
  for (const program of agentProgramsFor(machineOn())) {
    const guidance = program.skills?.["worker-collaboration"] ?? ""
    expect(guidance.split(USAGE_LIMIT_LINE)).toHaveLength(2)
  }
})

test("every offered program learns that an open PR belongs to PRs: hand it over or say done, never watch, restack, undraft or plan its merges", () => {
  for (const program of agentProgramsFor(machineOn())) {
    const guidance = program.skills?.["worker-pull-requests"] ?? ""
    expect(guidance).toContain("then on Fixers owns it")
    expect(guidance).toContain("watch CI, sleep and check again")
    expect(guidance).toContain("rebase, restack or retarget")
    expect(guidance).toContain("mark a PR ready, convert it to a draft, or merge it")
    expect(guidance).toContain("Fixers takes the PR from there")
    expect(guidance).toContain("It does not say what will happen next")
  }
})

test("Workers gets its terminal and programs from the authoring owner, not an overridden compatibility facade", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: [] }), stationIoFixture().io)
  const changed = { ...profile, execution: { ...profile.execution, machine: () => { throw new Error("A facade must not drive Workers.") } } }
  expect(guidedMachine(changed).agent?.id).toBe("pi")
  expect(guidedMachine(changed).terminal.id).toBe("zellij")
})

test("Workers teaches an unfamiliar program without knowing its identity or instruction flags", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: [] }), stationIoFixture().io)
  const original = profile.execution.machine()
  const future = { ...fakeAgent(), id: "future-program", skills: { "future-own": "---\nname: future-own\ndescription: Read first.\n---\nMy instructions." } }
  const extended = { ...profile, execution: createWorkflowExecution(shippedZellijAuthoring({ host: "local", agent: future, agents: [original.agent!, ...(original.agents ?? [])], environmentDirectory: null, runner: null }), profile.execution) }
  const machine = guidedMachine(extended)
  expect(machine.agent?.id).toBe("future-program")
  expect(machine.agent?.skills?.["future-own"]).toBe(future.skills["future-own"])
  for (const program of agentProgramsFor(machine)) {
    for (const skill of SKILLS) expect(program.skills).toHaveProperty(skill)
  }
})

test("with gcloud sign-in on, every program is taught to ask Workers for Google Cloud access, and no program carries a pi extension for it", () => {
  for (const named of ["claude-code", "codex", "opencode", "pi"]) {
    const catalog = agentProgramsFor(machineOn(named, { gcloudAuth: true }))
    expect(catalog.map((program) => program.id).sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
    for (const program of catalog) {
      expect(taughtTo(program), program.id).toContain("worker-gcloud")
      expect(program.skills?.["worker-gcloud"], program.id).toMatch(/scope you pass to askGcloud is a promise/)
      expect(program.skills?.["worker-gcloud"], program.id).toMatch(/revokeGcloud with the same\nmode/)
      expect(launchOf(program).args, program.id).not.toContain("--extension")
    }
  }
})

test("on a Tend that cannot take a code privately, gcloud sign-in stays pi's own extension and no program is taught the Workers actions", () => {
  const profile = createWorkersProfile(workersSettingsOf({ repositories: [], program: "claude-code", gcloudAuth: true }), stationIoFixture({ stationAsks: false }).io)
  expect(profile.providers.gcloudAuth).toBe(false)
  const catalog = agentProgramsFor(guidedMachine(profile))
  expect(launchOf(catalog.find((program) => program.id === "pi")!).args).toContain("--extension")
  for (const program of catalog) expect(taughtTo(program), program.id).not.toContain("worker-gcloud")
  for (const program of catalog.filter((entry) => entry.id !== "pi")) expect(launchOf(program).args).not.toContain("--extension")
})

test("with gcloud sign-in off, no program is taught it or carries its extension", () => {
  for (const program of agentProgramsFor(machineOn("claude-code"))) {
    expect(taughtTo(program), program.id).not.toContain("worker-gcloud")
    expect(launchOf(program).args, program.id).not.toContain("--extension")
  }
})

test.each([
  ["on this machine", {}],
  ["on a devbox, through the dev shell", { machine: "dev-brian", agentShell: "nix develop --command" }],
] as const)("with the Pantry switch on %s, every program Workers launches finds the supabase shim first on its PATH and is taught the databases skill", (_where, extra) => {
  const shim = "/home/me/.local/state/tend/workers/bin"
  for (const named of [undefined, "claude-code", "codex", "opencode"]) {
    const catalog = agentProgramsFor(machineOn(named, { pantry: true, ...extra }))
    expect(catalog.map((program) => program.id).sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
    for (const program of catalog) {
      const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/w1", files: prepared(program), environment: { HOME: "/home/me", XDG_STATE_HOME: "/home/me/.local/state", PATH: "/usr/bin:/bin" } })
      expect(launch.env?.PATH, program.id).toBe(`${shim}:/usr/bin:/bin`)
      expect(launch.env?.TEND_PATH_FRONT, program.id).toBe(shim)
      expect(taughtTo(program), program.id).toContain("worker-databases")
    }
  }
})

test("with the Pantry switch off, no program carries the shim or the databases skill", () => {
  for (const program of agentProgramsFor(machineOn(undefined, { machine: "dev-brian", agentShell: "nix develop --command" }))) {
    expect(launchOf(program).env?.TEND_PATH_FRONT).toBeUndefined()
    expect(taughtTo(program)).not.toContain("worker-databases")
  }
})

test("every Worker, a builder Backlog started among them, is taught its project's other sessions and the fence, naming Backlog's ticketNote", () => {
  const skill = machineOn().agent?.skills?.["worker-projects"] ?? ""
  expect(skill).toContain(projectPeerGuidance("backlog"))
  expect(skill).toContain("description: Use when your session wears a project ref")
})

test("R16: no skill a Worker is taught chains one ticket after another or frames a project as owed; a monitor's act still runs a step", () => {
  const skills = machineOn().agent?.skills ?? {}
  expect(Object.keys(skills)).toEqual(expect.arrayContaining(SKILLS))
  for (const skill of Object.values(skills)) expect(skill).not.toMatch(R16_DRIVES_WORK)
  expect(skills["worker-monitors"]).toContain("then: { kind: \"act\", action, input }")
})

test("a Pi Worker's monitor skill names codemode as where Tend's actions are; other programs' skills do not", () => {
  const line = 'Tend\'s actions (and other MCP servers) are in the `codemode` tool: start with describeNamespace("tend"). `tool_code` does not reach them.'
  for (const named of [undefined, "claude-code"]) {
    for (const program of agentProgramsFor(machineOn(named))) {
      const monitors = program.skills?.["worker-monitors"] ?? ""
      if (program.id === "pi") expect(monitors).toContain(line)
      else expect(monitors).not.toContain("codemode")
    }
  }
})
