import { expect, test } from "bun:test"
import { agentProgramsFor, claudeCode, codex, opencode, pi, SHIPPED_AGENT_CATALOG } from "./agents"
import { local } from "./machines"
import { fakeAgent } from "./testing"
import type { AgentProgram } from "./index"

const programWithId = (id: string): AgentProgram => ({ ...fakeAgent(), id })

test("Pi selects default, replacement or no pairing guidance while keeping its capability reference", () => {
  const custom = "---\nname: my-pairing\ndescription: My pairing preferences.\n---\nAsk before drawing.\n"
  const ordinary = pi()
  const replacement = pi({ guidance: { source: custom } })
  const none = pi({ guidance: false })
  expect(Object.keys(ordinary.files!)).toEqual(["tend-board.md", "tend-pairing.md"])
  expect(replacement.files?.["tend-pairing.md"]).toBe(custom)
  expect(Object.keys(none.files!)).toEqual(["tend-board.md"])
  const paths = { "tend-board.md": "/private/reference.md", "tend-pairing.md": "/private/custom.md" }
  expect(replacement.command({ stateDir: "/state/sess-1", files: paths }).args).toContain("/private/custom.md")
  expect(pi({ executable: "/absolute/pi", guidance: false }).command({ stateDir: "/state/sess-1", files: paths }).args).not.toContain("/private/custom.md")
  expect(ordinary.command({ stateDir: "/state/sess-1" }).args).toEqual(["--mode", "rpc", "--session", "/state/sess-1/session.jsonl"])
  /* A fork moved the session to a file beside the first: the resume names
     it, and the file of that NAME inside the state directory is opened —
     wherever the directory now is, since a migrated record keeps its
     resume verbatim. A name that is no file name falls back. */
  expect(ordinary.command({ stateDir: "/state/sess-1", resume: { sessionFile: "/state/sess-1/session-fork-1.jsonl" } }).args)
    .toEqual(["--mode", "rpc", "--session", "/state/sess-1/session-fork-1.jsonl"])
  expect(ordinary.command({ stateDir: "/moved/sess-1", resume: { sessionFile: "/state/sess-1/session-fork-1.jsonl" } }).args[3])
    .toBe("/moved/sess-1/session-fork-1.jsonl")
  for (const resume of [{ sessionFile: "/elsewhere/session.jsonl" }, { sessionFile: "/state/sess-1/deeper/session.jsonl" }, { sessionFile: "/state/sess-1/" }, { sessionFile: ".." }, "x", null]) {
    expect(ordinary.command({ stateDir: "/state/sess-1", resume }).args[3]).toBe("/state/sess-1/session.jsonl")
  }
  expect(() => replacement.command({ stateDir: "/state/sess-1" })).toThrow("prepared")
  expect(() => pi({ guidance: { source: "missing skill metadata" } })).toThrow("name")
  expect(() => pi({ guidance: { source: "---\nother: value\n---\nname: fake\ndescription: This is body text." } })).toThrow("frontmatter")
  expect(() => pi({ guidance: { source: custom.replace("my-pairing", "tend-board") } })).toThrow("tend-board")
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
  expect(claudeCode({ executable: "/fake/claude" }).modelDiscovery?.command({ environment: {} }))
    .toEqual({ executable: "/fake/claude", args: [
      "-p", "--safe-mode", "--no-session-persistence",
      "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    ] })
  expect(claudeCode({ bare: true }).modelDiscovery).toBeUndefined()
  expect(claudeCode({ args: ["--settings", "{}"] }).modelDiscovery).toBeUndefined()
  expect(codex({ executable: "/fake/codex", args: ["--flag"] }).modelDiscovery?.command({ environment: {} }))
    .toEqual({ executable: "/fake/codex", args: ["app-server", "--flag"] })
  expect(opencode({ executable: "/fake/opencode" }).modelDiscovery?.command({ environment: {} }))
    .toEqual({ executable: "/fake/opencode", args: ["--pure", "models"] })
  expect(opencode({ args: ["--pure"] }).modelDiscovery).toBeUndefined()
  expect(claudeCode().modelDiscovery?.protocol).toBe("claude-initialize")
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
  expect(programs[0]!.command({ stateDir: "/state/s" }).executable).toBe("/custom/pi")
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
  expect(programs[3]!.command({ stateDir: "/state/s", files: { "tend-opencode.md": "/private/tend-opencode.md" }, environment: {} }).executable).toBe("/custom/opencode")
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

/* ————— C8: how to get each program, and whether it is signed in ————— */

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
  /* Every run of the \`codex\` binary writes its arg0 aliases into CODEX_HOME. */
  expect(codex().status).toBeUndefined()
  expect(opencode().status).toBeUndefined()
  /* `claude auth status` writes into the person's Claude home on every run. */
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
  /* No shipped program carries one: their marks are the renderer's, found by id. */
  expect(SHIPPED_AGENT_CATALOG.map((program) => program.icon)).toEqual([undefined, undefined, undefined, undefined])
})

test("the tend-board skill teaches the file card and says plainly how a change made outside Tend reaches the desk (DK-12)", () => {
  const board = pi().files!["tend-board.md"]!
  /* The card, as the catalogue documents it. */
  expect(board).toContain("`file`: `{id, kind, x, y, w, h, source: {machine, root, path}, range?, revision?}`")
  expect(board).toMatch(/look before you\s+point/)
  /* Not a watcher: the desk hears on its own next ask, or on the agent's word. */
  expect(board).toContain("Tend watches no filesystem, so a change you make on disk is not seen until\nsomething next asks.")
  expect(board).toContain("not at all while nothing on the desk is looking at the tree")
  expect(board).toContain("Where the station offers an action for saying you moved the tree, call it")
})

test("Claude Code wears the resolved model and effort on its command line over its own options", () => {
  const launch = { stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: { HOME: "/home/me" } }
  const flagsOf = (args: readonly string[]) => args.filter((_, index) => ["--model", "--effort"].includes(args[index - 1] ?? ""))
  const authored = claudeCode({ model: "opus", effort: "medium" })
  expect(flagsOf(authored.command(launch).args)).toEqual(["opus", "medium"])
  expect(flagsOf(authored.command({ ...launch, wear: { model: "sonnet", effort: "high" } }).args)).toEqual(["sonnet", "high"])
  expect(flagsOf(authored.command({ ...launch, wear: { effort: "max" } }).args)).toEqual(["opus", "max"])
  expect(flagsOf(claudeCode().command({ ...launch, wear: { model: "haiku" } }).args)).toEqual(["haiku"])
  expect(() => authored.command({ ...launch, wear: { effort: "minimal" } })).toThrow(/wears effort/)
})

test("each shipped program names the efforts it accepts, or none, so a picker offers them before any conversation runs", () => {
  expect(claudeCode().efforts).toEqual(["low", "medium", "high", "xhigh", "max"])
  expect(codex().efforts).toEqual(["minimal", "low", "medium", "high", "xhigh"])
  expect(pi().efforts).toBeUndefined()
  expect(opencode().efforts).toBeUndefined()
  for (const effort of claudeCode().efforts!) expect(() => claudeCode({ effort })).not.toThrow()
  for (const effort of codex().efforts!) expect(() => codex({ effort })).not.toThrow()
})

test("a custom program's efforts are a non-empty list of one-line words, checked where they are written", () => {
  const terminal = { id: "t", spawn: () => ({ result: Promise.resolve("s"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["t"] }) }
  const custom = (efforts: unknown) => ({ ...fakeAgent(), id: "custom", efforts }) as unknown as AgentProgram
  const refusal = "needs efforts as a non-empty list of one-line words"
  expect(() => local({ terminal, agents: [custom(["quick", "deep"])] })).not.toThrow()
  expect(() => local({ terminal, agents: [custom([])] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom("deep")] })).toThrow(refusal)
  expect(() => local({ terminal, agents: [custom(["deep\nwide"])] })).toThrow(refusal)
})

test("a conversation's skills reach each program the way it takes skills, and none when it carries none", () => {
  const skills = { root: "/state/sess-1/tend-skills", names: ["day-assistant", "notes"] }
  const piArgs = pi().command({ stateDir: "/state/sess-1", files: { "tend-board.md": "/b", "tend-pairing.md": "/p" }, skills }).args
  expect(piArgs).toContain("/state/sess-1/tend-skills/skills/day-assistant")
  expect(piArgs.filter((arg) => arg.startsWith("/state/sess-1/tend-skills")).map((arg) => piArgs[piArgs.indexOf(arg) - 1])).toEqual(["--skill", "--skill"])
  expect(pi().command({ stateDir: "/state/sess-1" }).args.some((arg) => arg.includes("tend-skills"))).toBe(false)

  const claudeLaunch = { stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: { HOME: "/home/me" } }
  const claudeArgs = claudeCode().command({ ...claudeLaunch, skills }).args
  expect(claudeArgs[claudeArgs.indexOf("--plugin-dir") + 1]).toBe("/state/sess-1/tend-skills")
  expect(claudeCode().command(claudeLaunch).args).not.toContain("--plugin-dir")

  const configOf = (launch: Parameters<AgentProgram["command"]>[0]) => JSON.parse(opencode().command(launch).env!.OPENCODE_CONFIG_CONTENT!) as { skills?: { paths: string[]; urls?: string[] }; instructions: string[] }
  const inherited = JSON.stringify({ skills: { paths: ["/mine"], urls: ["https://example.com/skills/"] } })
  const opencodeLaunch = { stateDir: "/s", files: { "tend-opencode.md": "/g" }, environment: { OPENCODE_CONFIG_CONTENT: inherited } }
  expect(configOf({ ...opencodeLaunch, skills }).skills).toEqual({ paths: ["/mine", "/state/sess-1/tend-skills/skills"], urls: ["https://example.com/skills/"] })
  expect(configOf(opencodeLaunch).skills).toEqual({ paths: ["/mine"], urls: ["https://example.com/skills/"] })
})
