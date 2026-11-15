import { describe, expect, test } from "bun:test"

import { ModelId, ProgramName } from "../../../protocol/src/index"
import { CredentialName, Effort, NONE, resumeToken, tendGuidance, type LaunchPlan } from "../index"
import { launchArgs, launchEnv, mcpConfig, refusal, serverName, toolsAt } from "./launch"

const SECRET = "0123456789abcdef0123456789abcdef"
const SERVER = "tend_00112233445566ff"

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: tendGuidance(),
  skills: [],
  route: { program: ProgramName.spelled("claude-code"), credential: { kind: "own" }, model: null, effort: null },
  mcp: { command: "/usr/local/bin/bun", args: ["/tend/helper/main.ts", "mcp", "--socket", "/under/tend.sock"], env: { TEND_TENDY_TOKEN: SECRET } },
  hook: null,
  resume: null,
  ...change,
})

describe("a launch's argument list", () => {
  test("is the tracer's launch line with Tend's server named for the launch", () => {
    const args = launchArgs(plan({}), SERVER)
    expect(args.slice(0, 7)).toEqual(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--replay-user-messages"])
    expect(args[7]).toBe("--append-system-prompt")
    expect(args[8]).toContain(toolsAt(SERVER))
    expect(args.slice(9)).toEqual(["--mcp-config", mcpConfig(SERVER, plan({}).mcp), "--strict-mcp-config", "--allowedTools", `mcp__${SERVER}`])
  })

  test("names the route's model and effort, and a resume or a fork of the plan", () => {
    const route = { ...plan({}).route, model: ModelId.spelled("claude-haiku-5-5"), effort: Effort.spelled("low") }
    const resumed = launchArgs(plan({ route, resume: { kind: "continue", token: resumeToken("conversation-1") } }), SERVER)
    expect(resumed.slice(-6)).toEqual(["--model", "claude-haiku-5-5", "--effort", "low", "--resume", "conversation-1"])
    const forked = launchArgs(plan({ resume: { kind: "fork", token: resumeToken("conversation-1") } }), SERVER)
    expect(forked.slice(-3)).toEqual(["--resume", "conversation-1", "--fork-session"])
  })

  test("never carries a credential or a secret, nor skips Claude Code's own permissions", () => {
    const args = launchArgs(plan({}), SERVER).join("\n")
    expect(args).not.toContain(SECRET)
    expect(args).not.toContain("dangerously")
    expect(args).not.toContain("--settings")
  })
})

describe("the MCP config", () => {
  test("names the helper as one stdio server that is always loaded, its variables by reference", () => {
    expect(JSON.parse(mcpConfig(SERVER, plan({}).mcp))).toEqual({
      mcpServers: {
        [SERVER]: {
          type: "stdio",
          command: "/usr/local/bin/bun",
          args: ["/tend/helper/main.ts", "mcp", "--socket", "/under/tend.sock"],
          env: { TEND_TENDY_TOKEN: "${TEND_TENDY_TOKEN}" },
          alwaysLoad: true,
        },
      },
    })
  })
})

describe("the server's name", () => {
  test("is tend_ and sixteen hex digits drawn for each launch", () => {
    let drawn = 0
    const random = { fill: (bytes: Uint8Array) => { bytes.fill((drawn += 17)) } }
    const first = serverName(random)
    expect(first).toMatch(/^tend_[0-9a-f]{16}$/)
    expect(serverName(random)).not.toBe(first)
  })
})

describe("the environment of a launch", () => {
  const daemon: Readonly<Record<string, string>> = {
    PATH: "/usr/bin:/bin",
    HOME: "/Users/person",
    USER: "person",
    CLAUDE_CONFIG_DIR: "/Users/person/.claude",
    ANTHROPIC_API_KEY: "sk-ant-not-for-the-program",
    AWS_SECRET_ACCESS_KEY: "aws-not-for-the-program",
    TEND_TENDY_TOKEN: "the-daemon's-own",
  }

  test("holds what Claude Code needs to run and find the person's sign-in, then the plan's own, and nothing else", () => {
    expect(Object.fromEntries(launchEnv(plan({}), (name) => daemon[name] ?? null))).toEqual({
      PATH: "/usr/bin:/bin",
      HOME: "/Users/person",
      USER: "person",
      CLAUDE_CONFIG_DIR: "/Users/person/.claude",
      TEND_TENDY_TOKEN: SECRET,
    })
  })
})

describe("a plan the tracer refuses", () => {
  const can = { ...NONE, fork: true }

  test("carries a hook, a credential other than the person's own, or folders that overlap", () => {
    const hook = { command: "/tend/helper", args: ["hook"], env: {} }
    expect(refusal(can, plan({ hook }))?.kind).toBe("invalid")
    const tagged = { ...plan({}).route, credential: { kind: "tag" as const, name: CredentialName.spelled("spare") } }
    expect(refusal(can, plan({ route: tagged }))?.kind).toBe("invalid")
    expect(refusal(can, plan({ folder: "/work/tendy/run" }))?.kind).toBe("invalid")
    expect(refusal(can, plan({ folder: "runs/run-1" }))?.kind).toBe("invalid")
    expect(refusal(can, plan({ mcp: { ...plan({}).mcp, command: "bun" } }))?.kind).toBe("invalid")
    expect(refusal(can, plan({}))).toBeNull()
  })
})
