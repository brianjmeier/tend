import type { Random } from "../../../world/src/index"
import { gated, renderGuidance, type Capabilities, type Hook, type LaunchPlan, type LaunchRefusal, type McpServer } from "../index"

export const SERVER_PREFIX = "tend_"

const SERVER_BYTES = 8

export const PASSED_ON = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CLAUDE_CONFIG_DIR"] as const

export const serverName = (random: Random): string => {
  const bytes = new Uint8Array(SERVER_BYTES)
  random.fill(bytes)
  return `${SERVER_PREFIX}${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`
}

export const GATED_FROM = [2, 1, 295] as const

export const HOOK_TIMEOUT_SECONDS = 150

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``

export const mcpConfig = (server: string, mcp: McpServer): string => {
  const env = Object.fromEntries(Object.keys(mcp.env).map((name) => [name, `\${${name}}`]))
  return JSON.stringify({ mcpServers: { [server]: { type: "stdio", command: mcp.command, args: mcp.args, env, alwaysLoad: true } } })
}

export const hookSettings = (server: string, hook: Hook): string => {
  const command = { type: "command", command: hook.command, args: hook.args, timeout: HOOK_TIMEOUT_SECONDS, onFailure: "block" }
  return JSON.stringify({ disableAllHooks: false, hooks: { PreToolUse: [{ matcher: `^(?!mcp__${server}__)`, hooks: [command] }] } })
}

const gating = (plan: LaunchPlan, server: string): readonly string[] =>
  plan.hook === null ? [] : ["--settings", hookSettings(server, plan.hook), "--dangerously-skip-permissions"]

const resumed = (plan: LaunchPlan): readonly string[] => {
  if (plan.resume === null) return []
  if (plan.resume.kind === "fork") return ["--resume", plan.resume.token, "--fork-session"]
  return ["--resume", plan.resume.token]
}

export const PLUGIN_MANIFEST = '{"name":"tend"}'

export const pluginFolder = (plan: LaunchPlan): string | null => (plan.skills.length === 0 ? null : `${plan.folder}/claude-code`)

export const pluginFiles = (plan: LaunchPlan): readonly (readonly [string, string])[] => {
  const folder = pluginFolder(plan)
  if (folder === null) return []
  return [[`${folder}/.claude-plugin/plugin.json`, PLUGIN_MANIFEST], ...plan.skills.map((skill): readonly [string, string] => [`${folder}/skills/${skill.name}/SKILL.md`, skill.body])]
}

const plugged = (plan: LaunchPlan): readonly string[] => {
  const folder = pluginFolder(plan)
  return folder === null ? [] : ["--plugin-dir", folder]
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
  ...gating(plan, server),
  ...plugged(plan),
  ...(plan.route.model === null ? [] : ["--model", plan.route.model]),
  ...(plan.route.effort === null ? [] : ["--effort", plan.route.effort]),
  ...resumed(plan),
]

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null): readonly (readonly [string, string])[] => {
  const kept = PASSED_ON.flatMap((name): (readonly [string, string])[] => {
    const value = read(name)
    return value === null ? [] : [[name, value]]
  })
  const named = new Map<string, string>([...kept, ...Object.entries(plan.mcp.env), ...Object.entries(plan.hook?.env ?? {})])
  return [...named.entries()]
}

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why })

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`)

const plainFolder = (path: string): boolean => path.startsWith("/") && !path.split("/").includes("..")

export const refusal = (can: Capabilities, plan: LaunchPlan): LaunchRefusal | null => {
  if ((plan.hook !== null) !== gated(can)) return invalid("Claude Code waits on Tend's gate through its hook, so every launch takes one")
  if (plan.resume?.kind === "fork" && !can.fork) return invalid("Claude Code here does not fork")
  if (plan.route.credential.kind !== "own") return invalid("Claude Code in the tracer runs on the person's own sign-in, not an account home or a key tag")
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (plan.hook !== null && !plan.hook.command.startsWith("/")) return invalid(`Tend's hook is named by absolute path, not ${plan.hook.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap")
  return null
}

const versionOf = (printed: string): readonly number[] | null => {
  const found = /^(\d+)\.(\d+)\.(\d+)\b/.exec(printed.trim())
  return found === null ? null : found.slice(1).map(Number)
}

const older = (version: readonly number[], than: readonly number[]): boolean => {
  const differs = version.findIndex((part, at) => part !== than[at])
  return differs >= 0 && version[differs]! < than[differs]!
}

export const versionRefusal = (printed: string): LaunchRefusal | null => {
  const needed = GATED_FROM.join(".")
  const version = versionOf(printed)
  if (version === null) return { kind: "missing", why: `Claude Code did not say its version (it printed ${JSON.stringify(printed.trim())}); a gated launch needs ${needed} or newer` }
  if (older(version, GATED_FROM)) return { kind: "missing", why: `Claude Code ${version.join(".")} is older than ${needed}, which a gated launch needs; update Claude Code` }
  return null
}
