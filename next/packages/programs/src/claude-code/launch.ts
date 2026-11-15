import type { Random } from "../../../world/src/index"
import { gated, renderGuidance, type Capabilities, type LaunchPlan, type LaunchRefusal, type McpServer } from "../index"

export const SERVER_PREFIX = "tend_"

const SERVER_BYTES = 8

export const PASSED_ON = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CLAUDE_CONFIG_DIR"] as const

export const serverName = (random: Random): string => {
  const bytes = new Uint8Array(SERVER_BYTES)
  random.fill(bytes)
  return `${SERVER_PREFIX}${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`
}

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``

export const mcpConfig = (server: string, mcp: McpServer): string => {
  const env = Object.fromEntries(Object.keys(mcp.env).map((name) => [name, `\${${name}}`]))
  return JSON.stringify({ mcpServers: { [server]: { type: "stdio", command: mcp.command, args: mcp.args, env, alwaysLoad: true } } })
}

const resumed = (plan: LaunchPlan): readonly string[] => {
  if (plan.resume === null) return []
  if (plan.resume.kind === "fork") return ["--resume", plan.resume.token, "--fork-session"]
  return ["--resume", plan.resume.token]
}

export const launchArgs = (plan: LaunchPlan, server: string): readonly string[] => [
  "-p",
  "--input-format",
  "stream-json",
  "--output-format",
  "stream-json",
  "--verbose",
  "--replay-user-messages",
  "--append-system-prompt",
  renderGuidance(plan.guidance, toolsAt(server)),
  "--mcp-config",
  mcpConfig(server, plan.mcp),
  "--strict-mcp-config",
  "--allowedTools",
  `mcp__${server}`,
  ...(plan.route.model === null ? [] : ["--model", plan.route.model]),
  ...(plan.route.effort === null ? [] : ["--effort", plan.route.effort]),
  ...resumed(plan),
]

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null): readonly (readonly [string, string])[] => {
  const kept = PASSED_ON.flatMap((name): (readonly [string, string])[] => {
    const value = read(name)
    return value === null ? [] : [[name, value]]
  })
  const named = new Map<string, string>([...kept, ...Object.entries(plan.mcp.env)])
  return [...named.entries()]
}

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why })

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`)

const plainFolder = (path: string): boolean => path.startsWith("/") && !path.split("/").includes("..")

export const refusal = (can: Capabilities, plan: LaunchPlan): LaunchRefusal | null => {
  if ((plan.hook !== null) !== gated(can)) return invalid("Claude Code in the tracer has no gate, so a launch takes no hook")
  if (plan.resume?.kind === "fork" && !can.fork) return invalid("Claude Code here does not fork")
  if (plan.route.credential.kind !== "own") return invalid("Claude Code in the tracer runs on the person's own sign-in, not an account home or a key tag")
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap")
  return null
}
