import { isAbsolute } from "node:path"
import type { AgentProgram, AgentWear, ProgramEffort } from "../machines"
import { claudeCodeTransport, claudeConfigDirOf, claudeProjectDirOf, claudeResumeOf, hasClaudeHome } from "../claude-code-transport"
import { CLAUDE_CODE_MODE, claudeCodePresenceFor, DIRECT_CALLS, tendSkillFor } from "../agent-guidance"
import { claudeCodeMcpConfig } from "../mcp-registration"
import { speakably } from "../refusals"
import { skillsOf } from "./instructions"
import { expectArgs, expectExecutable, expectOptions } from "./options"

export const CLAUDE_CODE_INSTALL = "install Claude Code (https://code.claude.com/docs/en/setup) where your shell finds it"


const capturedHomeEnvironment = (environment: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> => {
  if (environment !== undefined && hasClaudeHome(environment)) return environment
  return speakably("Claude Code needs HOME or CLAUDE_CONFIG_DIR in the conversation's captured environment; Tend does not guess the user's home.")
}

const CLAUDE_EFFORTS: readonly string[] = Object.freeze(["low", "medium", "high", "xhigh", "max"])

const NO_WEAR: AgentWear = Object.freeze({})


/**
 * Claude Code over `claude -p --input-format stream-json --output-format
 * stream-json` (AG-01): the second shipped program, spoken to through
 * `claudeCodeTransport()`. Every approval the program asks for is a Tend
 * request on the card, and the program's permission policy stays its own:
 * Tend transports the asks and passes the policy through unchanged. Tend's
 * tools reach it through the credentialed `tend` CLI on its PATH, named in
 * the short presence file the launch appends to its system prompt;
 * instructions themselves are skills. Options:
 * - `executable`: the binary to run (default `"claude"`, on PATH).
 * - `args`: extra argv appended after Tend's flags, e.g. `["--add-dir", "/src"]`.
 *   Passed byte-for-byte as supplied, the program's own permission and
 *   sandbox flags included.
 * - `model`: the model alias or name to launch on (`--model`); the line
 *   shows it from the first describe, until the program names what runs.
 *   The lane's worn `model` setting re-applies over it at every revive.
 * - `permissionMode`: a non-empty mode, passed as given; the program answers
 *   for whether it supports it.
 * - `effort`: `low` … `max` (`--effort`), a launch fact only — the line
 *   shows it beside the model from the first describe; a mid-conversation
 *   change is refused. Omitted, nothing is shown for it: the program's own
 *   default is not guessed at.
 * - `plugins`: absolute plugin directories, each passed as `--plugin-dir`, so
 *   the session loads them whatever the home enables (a code mode plugin,
 *   for one). Where they live is the setup's to say; one Claude Code cannot
 *   load is named in the program's report, and the session starts without it.
 * - `bare`: `--bare` — no hooks, no CLAUDE.md discovery, no keychain: the
 *   program then authenticates strictly through `ANTHROPIC_API_KEY`
 *   (verified: a subscription login is not read). The plugins the home
 *   enables do not load, only those named in `plugins`, so Tend's skill
 *   teaches calling each tool directly. Default false.
 * - `guidance`: `{ source }` adds an authored skill beside Tend's required
 *   skill; `false` leaves only Tend's skill.
 *
 * The program keeps your own home — the login and settings you already use:
 * an explicit `CLAUDE_CONFIG_DIR` in the captured environment wins, else
 * `HOME/.claude`. Tend reads the transcript it writes there through one
 * declared read root scoped to this session's project directory alone; see
 * `docs/agents/claude-code.md` for the legacy record that kept its home
 * private, and what a revive owes it.
 */
const CLAUDE_GATE_SETTINGS = JSON.stringify({
  disableAllHooks: false,
  hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "tend hook claude-code || exit 2", timeout: 150 }] }] },
})

export const claudeCode = (options?: {
  executable?: string
  args?: string[]
  model?: string
  permissionMode?: string
  effort?: string
  plugins?: readonly string[]
  bare?: boolean
  guidance?: false | { source: string }
}): AgentProgram => {
  expectOptions("claudeCode", options, ["executable", "args", "model", "permissionMode", "effort", "plugins", "bare", "guidance"])
  const executable = expectExecutable("claudeCode", options?.executable ?? "claude")
  const extra = expectArgs("claudeCode", options?.args ?? [])
  const model = options?.model
  if (model !== undefined && (typeof model !== "string" || model === "")) speakably("claudeCode(...) model must be a non-empty string.")
  const permissionMode = options?.permissionMode
  if (permissionMode !== undefined && (typeof permissionMode !== "string" || permissionMode === "")) {
    speakably("claudeCode(...) permissionMode must be a non-empty string; the program answers for the modes it supports.")
  }
  const effort = options?.effort
  if (effort !== undefined && (typeof effort !== "string" || !CLAUDE_EFFORTS.includes(effort))) speakably('claudeCode(...) effort takes "low", "medium", "high", "xhigh" or "max".')
  const plugins = options?.plugins ?? []
  if (!Array.isArray(plugins) || plugins.some(plugin => typeof plugin !== "string" || !isAbsolute(plugin))) speakably("claudeCode(...) plugins are absolute directories.")
  const pluginArgs = plugins.flatMap(plugin => ["--plugin-dir", plugin])
  const bare = options?.bare ?? false
  if (typeof bare !== "boolean") speakably("claudeCode(...) bare must be a boolean.")
  const dialect = bare ? DIRECT_CALLS : CLAUDE_CODE_MODE
  const skills = Object.freeze(skillsOf("claudeCode", options?.guidance, tendSkillFor(dialect)))
  const modeArgs = permissionMode === undefined ? [] : ["--permission-mode", permissionMode]
  const files = Object.freeze({ "tend-claude-code.md": claudeCodePresenceFor(dialect) })
  return Object.freeze({
    id: "claude-code",
    label: "Claude Code",
    install: CLAUDE_CODE_INSTALL,
    effort: { kind: "relaunch", levels: CLAUDE_EFFORTS } satisfies ProgramEffort,
    opaqueModelAliases: ["default"],
    launchWear: { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) },
    files,
    skills,
    transport: claudeCodeTransport({ ...(model === undefined ? {} : { model }) }),
    modelDiscovery: !bare && extra.length === 0 ? {
      protocol: "claude-initialize" as const,
      command: () => ({ executable, args: [
        "-p", "--safe-mode", "--no-session-persistence",
        "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      ] }),
    } : undefined,
    command: ({ files: prepared, resume, environment, newId, wear = NO_WEAR, skills: carried, gated = false, mcpServers }: Parameters<AgentProgram["command"]>[0]) => {
      if (gated && bare) speakably("A gated Claude Code cannot run bare: --bare turns off the hook that hands its calls to Tend.")
      const wornModel = wear.model ?? model
      const wornEffort = wear.effort ?? effort
      if (wornEffort !== undefined && !CLAUDE_EFFORTS.includes(wornEffort)) speakably('claudeCode() wears effort "low", "medium", "high", "xhigh" or "max".')
      const presence = prepared?.["tend-claude-code.md"]
      if (presence === undefined) speakably("claudeCode() needs its prepared presence file; launch it through the station's agent program.")
      const captured = capturedHomeEnvironment(environment)
      const named = claudeResumeOf(resume)
      const recordedHome = named === undefined ? undefined : named.configDir
      const authoredHome = captured.CLAUDE_CONFIG_DIR
      const hasAuthoredHome = authoredHome !== undefined
      const recordedHomeEnv = recordedHome === undefined || hasAuthoredHome ? undefined : { CLAUDE_CONFIG_DIR: recordedHome }
      return {
        executable,
        args: [
          "-p",
          "--input-format", "stream-json",
          "--output-format", "stream-json",
          "--verbose",
          "--include-partial-messages",
          "--replay-user-messages",
          "--permission-prompts", "host",
          "--permission-prompt-tool", "stdio",
          ...(bare ? ["--bare"] : []),
          "--append-system-prompt-file", presence!,
          "--mcp-config", claudeCodeMcpConfig(mcpServers),
          ...(carried === undefined ? [] : ["--plugin-dir", carried.root]),
          ...pluginArgs,
          ...(wornModel === undefined ? [] : ["--model", wornModel]),
          ...(gated ? ["--dangerously-skip-permissions", "--settings", CLAUDE_GATE_SETTINGS] : modeArgs),
          ...(wornEffort === undefined ? [] : ["--effort", wornEffort]),
          ...(named === undefined ? ["--session-id", newId()] : ["--resume", named.sessionId]),
          ...extra,
        ],
        ...(recordedHomeEnv === undefined ? {} : { env: recordedHomeEnv }),
      }
    },
    transcriptRoots: ({ cwd, environment }: Parameters<NonNullable<AgentProgram["transcriptRoots"]>>[0]) => {
      if (cwd === undefined) return speakably("claudeCode(...) transcriptRoots needs the daemon's canonical working directory.")
      return [`${claudeConfigDirOf(environment, cwd)}/projects/${claudeProjectDirOf(environment, cwd)}`]
    },
  })
}
