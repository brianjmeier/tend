/**
 * A39 / AG-02: Workers runs on any program the catalog offers, and its own
 * guidance reaches each one the way that program takes guidance at launch —
 * pi by `--skill` files, Claude Code by its appended system prompt file,
 * Codex by the thread's developer instructions, OpenCode by its launch's
 * OPENCODE_CONFIG_CONTENT layer — never a file in the person's setup.
 */

import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import type { AgentProgram } from "tend"
import { agentProgramsFor } from "../../../../../packages/tend/src/agents"
import { CODEX_MEMO0 } from "../../../../../packages/tend/src/codex-transport"

import { createWorkersStation } from "./station"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { guidedMachine, skillSection } from "./worker-program"

const SKILLS = ["board-drawing", "worker-monitors", "worker-delegation", "worker-workflows", "worker-tend-changes"]

const machineOn = (program?: string, extra: Record<string, unknown> = {}) =>
  guidedMachine(createWorkflowProfile(workersSettingsOf({ repositories: [], ...(program === undefined ? {} : { program }), ...extra })))

/** Every launch file a program declares, prepared where the daemon would. */
const prepared = (program: AgentProgram): Record<string, string> =>
  Object.fromEntries(Object.entries(program.files ?? {}).map(([name, source]) => [name, `/prepared/${createHash("sha256").update(source).digest("hex")}-${name}`]))

const launchOf = (program: AgentProgram) => program.command({
  stateDir: "/state/w1",
  files: prepared(program),
  environment: { HOME: "/home/me", PATH: "/usr/bin" },
})

/** What the program is taught, read from where its launch hands it. */
const taughtTo = (program: AgentProgram): string => {
  const launch = launchOf(program)
  const sourceAt = (path: string): string => {
    const name = Object.entries(prepared(program)).find(([, preparedPath]) => preparedPath === path)?.[0]
    return name === undefined ? "" : program.files?.[name] ?? ""
  }
  switch (program.id) {
    case "claude-code": {
      const at = launch.args.indexOf("--append-system-prompt-file")
      expect(at).toBeGreaterThan(-1)
      const name = Object.keys(program.files ?? {}).find((file) => prepared(program)[file] === launch.args[at + 1])
      return program.files![name!]!
    }
    case "codex": {
      /* The describe reads the configuration first; the thread request the
         answer starts carries the developer instructions. */
      const frames = program.transport.encode({ kind: "describe" }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 }) as { id?: string; method: string }[]
      const read = frames.find((frame) => frame.method === "config/read")
      expect(read).toBeDefined()
      const answered = program.transport.decode({ id: read!.id, result: { config: { developer_instructions: null }, origins: {} } }, program.transport.memo0)
      return (answered.reply ?? []).map((frame) => (frame as { params?: { developerInstructions?: string } }).params?.developerInstructions ?? "").join("")
    }
    case "opencode": {
      const layer = JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!) as { instructions: string[] }
      return layer.instructions.map(sourceAt).join("")
    }
    default: {
      const skills = launch.args.flatMap((arg, index) => launch.args[index - 1] === "--skill" ? [arg] : [])
      return skills.map(sourceAt).join("")
    }
  }
}

test("a station names the program new Workers start on; pi when it names none; an unknown one is refused when the station loads", () => {
  expect(machineOn().agent?.id).toBe("pi")
  expect(machineOn("claude-code").agent?.id).toBe("claude-code")
  expect(machineOn("codex").agent?.id).toBe("codex")
  expect(machineOn("opencode").agent?.id).toBe("opencode")
  expect(() => createWorkersStation(createWorkflowProfile(workersSettingsOf({ program: "gpt-cli" })), { clock: { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }, fetch: (async () => { throw new Error("no HTTP here") }) as unknown as typeof fetch, environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" } }))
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
  expect(typeof catalog[0]?.modelCatalog).toBe("function")
  for (const program of catalog) {
    const candidate = launchOf(program)
    expect(candidate.executable).toBe("/bin/sh")
    expect(candidate.args[1]).toContain("nix develop --command")
  }
  const launch = launchOf(catalog[0]!)
  expect(launch.executable).toBe("/bin/sh")
  expect(launch.args[1]).toContain("nix develop --command")
  expect(launch.args).toContain("--skill")
  const taught = taughtTo(catalog[0]!)
  for (const skill of SKILLS) expect(taught).toContain(skill)
})

test.each(["claude-code", "codex", "opencode"])("remote %s keeps its own guidance and transport inside the dev shell", (named) => {
  const catalog = agentProgramsFor(machineOn(named, { machine: "dev-brian", agentShell: "nix develop --command" }))
  expect(catalog.map(program => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"])
  for (const program of catalog) {
    const launch = launchOf(program)
    expect(launch.executable).toBe("/bin/sh")
    expect(launch.args[1]).toContain("nix develop --command")
    for (const skill of SKILLS) expect(taughtTo(program)).toContain(skill)
  }
})

test.each([undefined, "claude-code", "codex", "opencode"])("on %s, every catalog program is taught Workers' skills through its own launch", (named) => {
  const catalog = agentProgramsFor(machineOn(named))
  expect(catalog.map((program) => program.id).sort()).toEqual(["claude-code", "codex", "opencode", "pi"])
  for (const program of catalog) {
    const taught = taughtTo(program)
    for (const skill of SKILLS) expect(taught).toContain(skill)
  }
})

test("pi keeps its --skill launch files and the gcloud extension; the other programs carry none of pi's flags", () => {
  const catalog = agentProgramsFor(machineOn("claude-code", { gcloudAuth: true }))
  const piLaunch = launchOf(catalog.find((program) => program.id === "pi")!)
  expect(piLaunch.args.filter((arg) => arg === "--skill").length).toBeGreaterThanOrEqual(SKILLS.length)
  expect(piLaunch.args).toContain("--extension")
  for (const program of catalog.filter((entry) => entry.id !== "pi")) {
    const launch = launchOf(program)
    expect(launch.args).not.toContain("--skill")
    expect(launch.args).not.toContain("--extension")
  }
})

test("a skill becomes a section that keeps its name, its use and its words, its headings under the section", () => {
  const section = skillSection("---\nname: worker-monitors\ndescription: Use when waiting.\n---\n\n# Monitors\n\nAdd one.\n\n## Contract\n\nReturn a status.\n")
  expect(section).toBe("## The worker-monitors skill\n\nUse when waiting.\n\n### Monitors\n\nAdd one.\n\n#### Contract\n\nReturn a status.")
  expect(() => skillSection("# No frontmatter")).toThrow("frontmatter")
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
      const launch = program.command({ stateDir: "/state/w1", files: prepared(program), environment: { HOME: "/home/me", XDG_STATE_HOME: "/home/me/.local/state", PATH: "/usr/bin:/bin" } })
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
