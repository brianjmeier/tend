import { expect, test } from "bun:test"
import { agentProgramsFor, claudeCode, codex, opencode, pi, SHIPPED_AGENT_CATALOG, withSkills } from "./agents"
import { local } from "./machines"
import { fakeAgent } from "./testing"
import { GIVE_FILES, PI_CODE_MODE, PI_PRESENCE, presenceFor, TEND_PRESENCE } from "./agent-guidance"
import { CODEX_MEMO0 } from "./codex-transport"
import type { AgentProgram } from "./index"

const programWithId = (id: string): AgentProgram => ({ ...fakeAgent(), id })

test("a new native session uses its launch identity source and a resume keeps the recorded identity", () => {
  const program = claudeCode()
  const first = "11111111-1111-4111-8111-111111111111"
  const launch = { stateDir: "/state/s", files: { "tend-claude-code.md": "/state/presence.md" }, environment: { HOME: "/home/me" }, newId: () => first }
  const started = program.command(launch)
  expect(started.args[started.args.indexOf("--session-id") + 1]).toBe(first)
  const resumed = program.command({ ...launch, resume: { sessionId: first, cwd: "/home/me" }, newId: () => { throw new Error("A resume keeps its identity.") } })
  expect(resumed.args[resumed.args.indexOf("--resume") + 1]).toBe(first)
})

const PROGRAMS = [
  { name: "pi", make: (guidance?: false | { source: string }) => pi(guidance === undefined ? undefined : { guidance }), },
  { name: "claudeCode", make: (guidance?: false | { source: string }) => claudeCode(guidance === undefined ? undefined : { guidance }), },
  { name: "codex", make: (guidance?: false | { source: string }) => codex(guidance === undefined ? undefined : { guidance }), },
  { name: "opencode", make: (guidance?: false | { source: string }) => opencode(guidance === undefined ? undefined : { guidance }), },
] as const

test.each(PROGRAMS.map((program) => [program.name, program] as const))("%s always carries Tend's skills and can add authored guidance", (_name, { make }) => {
  const custom = "---\nname: my-pairing\ndescription: My pairing preferences.\n---\nAsk before drawing.\n"
  expect(Object.keys(make().skills!)).toEqual(["tend", "tend-pages"])
  expect(Object.keys(make(false).skills!)).toEqual(["tend", "tend-pages"])
  expect(make(false).skills!.tend).toBe(make().skills!.tend)
  expect(make({ source: custom }).skills!["my-pairing"]).toBe(custom)
  expect(Object.keys(make({ source: custom }).skills!).sort()).toEqual(["my-pairing", "tend", "tend-pages"])
  expect(() => make({ source: "" })).toThrow(/frontmatter/)
  expect(() => make({ source: custom.replace("my-pairing", "tend") })).toThrow(/other than "tend" or "tend-pages"/)
  expect(() => make({ source: custom.replace("my-pairing", "tend-pages") })).toThrow(/other than "tend" or "tend-pages"/)
})

test.each(SHIPPED_AGENT_CATALOG.map((program) => [program.id, program] as const))("the launch's skills reach %s by its own route, and none reach it without them", (_id, program) => {
  const launch = { newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/s", files: { "tend-claude-code.md": "/g", "tend-opencode.md": "/g", "tend-pi.md": "/g" }, environment: { HOME: "/home/me" } }
  const skills = { root: "/state/s/tend-skills", names: ["day-assistant"] }
  const reached = (input: Parameters<AgentProgram["command"]>[0]) => JSON.stringify([
    program.command(input),
    program.transport.encode({ kind: "describe" }, { commandId: "tend-cmd-1", ...(input.skills === undefined ? {} : { skills: input.skills }) }),
  ])
  expect(reached({ ...launch, skills })).toContain("/state/s/tend-skills")
  expect(reached(launch)).not.toContain("tend-skills")
})

test("a program may carry more skills beside its own, whichever program it is", () => {
  const extra = { notes: "---\nname: notes\ndescription: Keep notes.\n---\nKeep notes.\n" }
  for (const program of SHIPPED_AGENT_CATALOG) {
    const skilled = withSkills(program, extra)
    expect(skilled.skills).toEqual({ ...program.skills, ...extra })
    expect(skilled.id).toBe(program.id)
  }
  expect(() => withSkills(pi(), { notes: "no frontmatter" })).toThrow(/frontmatter/)
})

test("pi opens the session file its resume names, inside its own state directory", () => {
  const ordinary = pi()
  const files = { "tend-pi.md": "/state/sess-1/presence.md" }
  expect(ordinary.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1", files }).args).toEqual(["--mode", "rpc", "--session", "/state/sess-1/session.jsonl", "--append-system-prompt", "/state/sess-1/presence.md"])
  expect(ordinary.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1", files, resume: { sessionFile: "/state/sess-1/session-fork-1.jsonl" } }).args)
    .toEqual(["--mode", "rpc", "--session", "/state/sess-1/session-fork-1.jsonl", "--append-system-prompt", "/state/sess-1/presence.md"])
  expect(ordinary.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/moved/sess-1", files, resume: { sessionFile: "/state/sess-1/session-fork-1.jsonl" } }).args[3])
    .toBe("/moved/sess-1/session-fork-1.jsonl")
  for (const resume of [{ sessionFile: "/elsewhere/session.jsonl" }, { sessionFile: "/state/sess-1/deeper/session.jsonl" }, { sessionFile: "/state/sess-1/" }, { sessionFile: ".." }, "x", null]) {
    expect(ordinary.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1", files, resume }).args[3]).toBe("/state/sess-1/session.jsonl")
  }
})

test("pi loads its extensions from their prepared files, and refuses one not prepared", () => {
  const withTools = pi({ extensions: { "tools.ts": "export default () => {}" } })
  expect(withTools.files).toEqual({ "tools.ts": "export default () => {}", "tend-pi.md": PI_PRESENCE })
  const args = withTools.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tools.ts": "/prepared/tools.ts", "tend-pi.md": "/prepared/pi" } }).args
  expect(args[args.indexOf("--extension") + 1]).toBe("/prepared/tools.ts")
  expect(() => withTools.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-pi.md": "/prepared/pi" } })).toThrow(/not prepared/)
  expect(() => pi({ extensions: { "tend-pi.md": "x" } })).toThrow(/keeps "tend-pi.md"/)
})

test("Pi inventory carries the same prepared extensions as launch without creating a session", () => {
  const configured = pi({ extensions: { "tools.ts": "export default () => {}" }, args: ["--model-profile", "sub"] })
  const files = { "tools.ts": "/private/probe/tools.ts" }
  const discovery = configured.modelDiscovery
  expect(discovery).toBeDefined()
  expect(discovery!.command({ environment: {}, files }).args).toEqual([
    "--mode", "rpc", "--no-session", "--no-context-files", "--no-skills",
    "--extension", files["tools.ts"], "--model-profile", "sub",
  ])
  expect(() => discovery!.command({ environment: {}, files: {} })).toThrow(/not prepared/)
})

test("the shipped catalog is one frozen list holding Pi, Claude Code, Codex and OpenCode", () => {
  expect(SHIPPED_AGENT_CATALOG.map((program) => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"])
  expect(SHIPPED_AGENT_CATALOG[0]!.label).toBe("Pi")
  expect(SHIPPED_AGENT_CATALOG[1]!.label).toBe("Claude Code")
  expect(SHIPPED_AGENT_CATALOG[2]!.label).toBe("Codex")
  expect(SHIPPED_AGENT_CATALOG[3]!.label).toBe("OpenCode")
  expect(Object.isFrozen(SHIPPED_AGENT_CATALOG)).toBe(true)
  expect(() => (SHIPPED_AGENT_CATALOG as AgentProgram[]).push(pi())).toThrow()
})

test("shipped no-session discovery uses each provider's read-only entry and refuses opaque launch settings", () => {
  expect(claudeCode({ executable: "/fake/claude" }).modelDiscovery?.command({ environment: {}, files: {} }))
    .toEqual({ executable: "/fake/claude", args: [
      "-p", "--safe-mode", "--no-session-persistence",
      "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    ] })
  expect(claudeCode({ bare: true }).modelDiscovery).toBeUndefined()
  expect(claudeCode({ args: ["--settings", "{}"] }).modelDiscovery).toBeUndefined()
  expect(codex({ executable: "/fake/codex", args: ["--flag"] }).modelDiscovery?.command({ environment: {}, files: {} }))
    .toEqual({ executable: "/fake/codex", args: ["app-server", "--flag"] })
  expect(opencode({ executable: "/fake/opencode" }).modelDiscovery?.command({ environment: {}, files: {} }))
    .toEqual({ executable: "/fake/opencode", args: ["--pure", "models"] })
  expect(opencode({ args: ["--pure"] }).modelDiscovery).toBeUndefined()
  expect(claudeCode().modelDiscovery?.protocol).toBe("claude-initialize")
})

test("configured programs expose their own launch wear without inventing a native effort", () => {
  expect(claudeCode({ model: "opus", effort: "high" }).launchWear).toEqual({ model: "opus", effort: "high" })
  expect(codex({ model: "gpt-configured", effort: "low" }).launchWear).toEqual({ model: "gpt-configured", effort: "low" })
  expect(opencode({ model: "provider/model" }).launchWear).toEqual({ model: "provider/model" })
  expect(opencode().effort.kind).toBe("none")
  expect(pi().effort.kind).toBe("live")
  expect(claudeCode().launchWear).toEqual({})
  expect(claudeCode().modelDiscovery?.protocol).toBe("claude-initialize")
  expect(pi({ args: ["--model-profile", "sub"] }).modelDiscovery?.command({ environment: {}, files: {} }).args)
    .toEqual(["--mode", "rpc", "--no-session", "--no-context-files", "--no-skills", "--model-profile", "sub"])
  expect(opencode().modelDiscovery?.nativeChoice?.({ environment: { OPENCODE_CONFIG_CONTENT: '{"model":"provider/from-config","permission":{"edit":"ask"}}' } }))
    .toEqual({ model: "provider/from-config" })
})

test("a gated Pi is told so through its environment, where Tend's own extension reads it; an ungated one is told nothing", () => {
  const launch = (gated: boolean) => pi().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-pi.md": "/s/presence.md" }, gated })
  expect(launch(true).env).toEqual({ TEND_PERMISSION_GATE: "pi" })
  expect(launch(false).env).toBeUndefined()
})

test("a machine with no configuration resolves to the shipped programs, Pi first", () => {
  const programs = agentProgramsFor({})
  expect(programs.map((program) => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"])
  expect(programs[0]!.label).toBe("Pi")
  expect(programs[0]).toBe(SHIPPED_AGENT_CATALOG[0])
  expect(programs[1]).toBe(SHIPPED_AGENT_CATALOG[1])
  expect(programs[2]).toBe(SHIPPED_AGENT_CATALOG[2])
  expect(Object.isFrozen(programs)).toBe(true)
})

test("a configured Pi replaces the shipped entry by identity, keeping its executable", () => {
  const configured = pi({ executable: "/custom/pi" })
  const programs = agentProgramsFor({ agent: configured })
  expect(programs[0]).toBe(configured)
  expect(programs[0]!.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/s", files: { "tend-pi.md": "/state/s/presence.md" } }).executable).toBe("/custom/pi")
})

test("unrelated custom programs append after the shipped list in authored order", () => {
  const alpha = programWithId("alpha")
  const beta = programWithId("beta")
  const programs = agentProgramsFor({ agents: [alpha, beta] })
  expect(programs.map((program) => program.id)).toEqual(["pi", "claude-code", "codex", "opencode", "alpha", "beta"])
  expect(programs[4]).toBe(alpha)
  expect(programs[5]).toBe(beta)
})

test("a custom program replaces its same-id shipped entry in place", () => {
  const customPi = { ...pi({ executable: "/custom/pi" }), label: "Custom Pi" }
  const customOpencode = { ...opencode({ executable: "/custom/opencode" }), label: "Custom OpenCode" }
  const programs = agentProgramsFor({ agents: [customPi, customOpencode] })
  expect(programs).toHaveLength(4)
  expect(programs[0]).toBe(customPi)
  expect(programs[0]!.label).toBe("Custom Pi")
  expect(programs[1]!.id).toBe("claude-code")
  expect(programs[2]!.id).toBe("codex")
  expect(programs[3]).toBe(customOpencode)
  expect(programs[3]!.label).toBe("Custom OpenCode")
  expect(programs[3]!.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/s", files: { "tend-opencode.md": "/private/tend-opencode.md" }, environment: {} }).executable).toBe("/custom/opencode")
})

test("an explicit default appends when it is neither shipped nor custom", () => {
  const gamma = programWithId("gamma")
  const programs = agentProgramsFor({ agent: gamma })
  expect(programs.map((program) => program.id)).toEqual(["pi", "claude-code", "codex", "opencode", "gamma"])
  expect(programs[4]).toBe(gamma)
})

test("a same-id custom and default refuse, and a repeated custom refuses", () => {
  expect(() => agentProgramsFor({ agent: pi(), agents: [pi()] })).toThrow(/both as its agent and in agents/)
  expect(() => agentProgramsFor({ agents: [programWithId("twin"), programWithId("twin")] })).toThrow(/twice/)
})


test("every shipped program says how to get it, in one line", () => {
  expect(Object.fromEntries(SHIPPED_AGENT_CATALOG.map((program) => [program.id, program.install]))).toEqual({
    pi: "install a current pi (@earendil-works/pi-coding-agent) where your shell finds it",
    "claude-code": "install Claude Code (https://code.claude.com/docs/en/setup) where your shell finds it",
    codex: "install Codex (npm install -g @openai/codex) where your shell finds it",
    opencode: "install OpenCode (https://opencode.ai/docs) where your shell finds it",
  })
})

test("no shipped program declares a status command: none is known to be free of side effects", () => {
  expect(pi().status).toBeUndefined()
  expect(codex().status).toBeUndefined()
  expect(opencode().status).toBeUndefined()
  expect(claudeCode().status).toBeUndefined()
  expect(claudeCode({ bare: true }).status).toBeUndefined()
})

test("a custom program's install and status are checked where they are written", () => {
  const terminal = { id: "t", spawn: () => ({ result: Promise.resolve("s"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["t"] }) }
  const custom = (extra: Record<string, unknown>) => ({ ...fakeAgent(), id: "custom", ...extra }) as unknown as AgentProgram
  expect(() => local({ terminal, agents: [custom({ install: "get it\nnow" })] })).toThrow("install sentence of one non-empty trimmed line")
  expect(() => local({ terminal, agents: [custom({ status: { args: "login status", read: () => undefined } })] })).toThrow("status needs args")
  expect(() => local({ terminal, agents: [custom({ status: { args: ["status"] } })] })).toThrow("status needs args")
  expect(() => local({ terminal, agents: [custom({ install: "get it from its site", status: { args: ["status"], read: () => "signed-in", signIn: "log in" } })] })).not.toThrow()
})

test("a custom program may bring its own mark: SVG path data only, checked where it is written", () => {
  const terminal = { id: "t", spawn: () => ({ result: Promise.resolve("s"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["t"] }) }
  const custom = (icon: unknown) => ({ ...fakeAgent(), id: "custom", icon }) as unknown as AgentProgram
  const refusal = "needs an icon of SVG path data (path commands and numbers only, at most 4096 characters)"
  expect(() => local({ terminal, agents: [custom("M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z")] })).not.toThrow()
  expect(() => local({ terminal, agents: [custom('<svg onload="x"/>')] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom("url(https://example.com/mark.svg)")] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom("")] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom(`M0 0${" L1 1".repeat(1024)}`)] })).toThrow(refusal)
  expect(() => local({ terminal, agent: custom(7) })).toThrow(refusal)
  expect(SHIPPED_AGENT_CATALOG.map((program) => program.icon)).toEqual([undefined, undefined, undefined, undefined])
})

test("every shipped program's Tend skill directs Tend operations through MCP", () => {
  for (const program of SHIPPED_AGENT_CATALOG) {
    expect(program.skills?.tend).toContain("Use the Tend MCP server")
    expect(program.skills?.tend).toContain("catalogue")
  }
})

test("Claude Code wears the resolved model and effort on its command line over its own options", () => {
  const launch = { newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: { HOME: "/home/me" } }
  const flagsOf = (args: readonly string[]) => args.filter((_, index) => ["--model", "--effort"].includes(args[index - 1] ?? ""))
  const authored = claudeCode({ model: "opus", effort: "medium" })
  expect(flagsOf(authored.command(launch).args)).toEqual(["opus", "medium"])
  expect(flagsOf(authored.command({ ...launch, wear: { model: "sonnet", effort: "high" } }).args)).toEqual(["sonnet", "high"])
  expect(flagsOf(authored.command({ ...launch, wear: { effort: "max" } }).args)).toEqual(["opus", "max"])
  expect(flagsOf(claudeCode().command({ ...launch, wear: { model: "haiku" } }).args)).toEqual(["haiku"])
  expect(() => authored.command({ ...launch, wear: { effort: "minimal" } })).toThrow(/wears effort/)
})

test("each shipped program names how it takes an effort, or none, so a picker offers them before any conversation runs", () => {
  expect(claudeCode().effort).toEqual({ kind: "relaunch", levels: ["low", "medium", "high", "xhigh", "max"] })
  expect(codex().effort).toEqual({ kind: "live", levels: ["minimal", "low", "medium", "high", "xhigh"] })
  expect(pi().effort).toEqual({ kind: "live", levels: ["off", "minimal", "low", "medium", "high", "xhigh"] })
  expect(opencode().effort).toEqual({ kind: "none" })
  for (const effort of ["low", "medium", "high", "xhigh", "max"]) expect(() => claudeCode({ effort })).not.toThrow()
  for (const effort of ["minimal", "low", "medium", "high", "xhigh"]) expect(() => codex({ effort })).not.toThrow()
})

test("a custom program's effort is { kind: \"none\" } or { kind: \"live\" | \"relaunch\", levels }, checked where it is written", () => {
  const terminal = { id: "t", spawn: () => ({ result: Promise.resolve("s"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["t"] }) }
  const custom = (effort: unknown) => ({ ...fakeAgent(), id: "custom", effort }) as unknown as AgentProgram
  const refusal = 'needs effort as { kind: "none" } or { kind: "live" | "relaunch", levels: [...] }.'
  expect(() => local({ terminal, agents: [custom({ kind: "none" })] })).not.toThrow()
  expect(() => local({ terminal, agents: [custom({ kind: "live", levels: ["low", "high"] })] })).not.toThrow()
  expect(() => local({ terminal, agents: [custom({ kind: "relaunch", levels: ["low"] })] })).not.toThrow()
  expect(() => local({ terminal, agents: [custom(undefined)] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom({ kind: "sometimes" })] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom({ kind: "live", levels: [] })] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom({ kind: "live", levels: "high" })] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom({ kind: "live", levels: ["high\nwide"] })] })).toThrow(refusal)
})



test("OpenCode keeps inherited skill sources and refuses a malformed block rather than dropping it", () => {
  const base = { newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-opencode.md": "/presence" }, skills: { root: "/session/tend-skills", names: ["notes"] } }
  const inherited = { paths: ["/my/skills"], urls: ["https://example.com/skills"] }
  const launch = opencode().command({ ...base, environment: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ skills: inherited }) } })
  expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!).skills).toEqual({ ...inherited, paths: ["/my/skills", "/session/tend-skills/skills"] })
  for (const skills of [false, [], { paths: "wrong" }, { paths: [7] }]) {
    expect(() => opencode().command({ ...base, environment: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ skills }) } })).toThrow(/skills/)
  }
})


test.each([
  ["claude-code", claudeCode], ["codex", codex], ["opencode", opencode],
] as const)("%s accepts earlier authored Markdown through the same native skill interface", (_name, make) => {
  const source = `# Workers\n\nKeep worker notes.`
  const program = make({ guidance: { source } })
  expect(program.skills?.["authored-guidance"]).toStartWith("---\nname: authored-guidance\n")
  expect(program.skills?.["authored-guidance"]).toEndWith(source)
  expect(Object.values(program.files ?? {}).join("\n")).not.toContain("Keep worker notes.")
  expect(program.skills?.tend).toContain("Use the Tend MCP server")
  expect(Object.keys(program.skills!).sort()).toEqual(["authored-guidance", "tend", "tend-pages"])
  const ruled = "---\n\n# Authored notes\n\nKeep worker notes."
  expect(make({ guidance: { source: ruled } }).skills?.["authored-guidance"]).toEndWith(ruled)
})

const PREPARED_GUIDANCE = { "tend-claude-code.md": "/prepared/claude", "tend-opencode.md": "/prepared/opencode", "tend-pi.md": "/prepared/pi" }

const deliveredGuidanceOf = (program: AgentProgram): string => {
  const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: PREPARED_GUIDANCE, environment: { HOME: "/home/me" } })
  const fileAfter = (flag: string): string => {
    const path = launch.args[launch.args.indexOf(flag) + 1]
    const name = Object.entries(PREPARED_GUIDANCE).find(([, prepared]) => prepared === path)?.[0]
    if (name === undefined) throw new Error(`${program.id} delivers no prepared guidance after ${flag}`)
    return program.files![name]!
  }
  if (program.id === "claude-code") return fileAfter("--append-system-prompt-file")
  if (program.id === "pi") return fileAfter("--append-system-prompt")
  if (program.id === "opencode") {
    const instructions = JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!).instructions as string[]
    return instructions.map((path) => program.files![Object.entries(PREPARED_GUIDANCE).find(([, prepared]) => prepared === path)![0]]!).join("\n")
  }
  const frames = program.transport.encode({ kind: "describe" }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 }) as { id?: string; method: string }[]
  const read = frames.find((frame) => frame.method === "config/read")!
  const reply = program.transport.decode({ id: read.id, result: { config: { developer_instructions: null }, origins: {} } }, program.transport.memo0).reply!
  return (reply[0] as { params: { developerInstructions: string } }).params.developerInstructions
}

test.each(SHIPPED_AGENT_CATALOG.map((program) => [program.id, program] as const))("%s's launch delivers Tend's presence: files.give and code.save", (_id, program) => {
  const delivered = deliveredGuidanceOf(program)
  expect(delivered).toContain(GIVE_FILES)
  expect(delivered).toContain("Repeating Tend work? Save it once with code.save and rerun it by name with code.run.")
})

test("every Pi launch, whatever its model or extra args, names codemode as Tend's place and says tool_code does not reach it", () => {
  for (const program of [pi(), pi({ args: ["--model", "litellm/venice/us/deepseek-v4-1-flash"] }), pi({ args: ["--model-profile", "sub"] })]) {
    const plain = deliveredGuidanceOf(program).replace(/\s+/g, " ")
    expect(plain).toContain('Tend\'s actions (and other MCP servers) are in the `codemode` tool: start with describeNamespace("tend"). `tool_code` does not reach them.')
  }
})

test("Pi launches with Tend's presence and its code mode's rule appended to its system prompt", () => {
  expect(deliveredGuidanceOf(pi())).toBe(PI_PRESENCE)
  expect(PI_PRESENCE).toStartWith(presenceFor(PI_CODE_MODE))
  expect(PI_PRESENCE).toStartWith(TEND_PRESENCE)
  expect(() => pi().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s" })).toThrow(/prepared presence/)
})
