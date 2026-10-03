import type { AgentProgram, AgentWear } from "../machines"
import { claudeCodeTransport, claudeConfigDirOf, claudeProjectDirOf, claudeResumeOf, hasClaudeHome } from "../claude-code-transport"
import { TEND_CLI_PRESENCE } from "../cli-guidance"
import { speakably } from "../refusals"
import { cliSkillsOf } from "./instructions"
import { expectArgs, expectExecutable, expectOptions } from "./options"

export const CLAUDE_CODE_INSTALL = "install Claude Code (https://code.claude.com/docs/en/setup) where your shell finds it"

/* Claude Code has no status command Tend may run: `claude auth status`
 * writes into the person's Claude home on every run (it creates or touches
 * `~/.claude.json`, a backup of it and a lock directory; seen with claude
 * 2.1.280 against an empty scratch HOME, 2026-09-23). Checking would change
 * the person's provider setup (C3), so the row only says "installed". */

/** The captured environment a Claude launch may read, refusing one that
 *  names no home. The process's own environment is never a fallback: a
 *  caller that wants one hands it in. */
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
 * - `bare`: `--bare` — no hooks, no CLAUDE.md discovery, no keychain: the
 *   program then authenticates strictly through `ANTHROPIC_API_KEY`
 *   (verified: a subscription login is not read). Default false.
 * - `guidance`: `{ source }` selects a pairing SKILL.md; omitted or
 *   `false` adds none. Tend's own CLI and board skills remain.
 *
 * The program keeps your own home — the login and settings you already use:
 * an explicit `CLAUDE_CONFIG_DIR` in the captured environment wins, else
 * `HOME/.claude`. Tend reads the transcript it writes there through one
 * declared read root scoped to this session's project directory alone; see
 * `docs/agents/claude-code.md` for the legacy record that kept its home
 * private, and what a revive owes it.
 */
export const claudeCode = (options?: {
  executable?: string
  args?: string[]
  model?: string
  permissionMode?: string
  effort?: string
  bare?: boolean
  guidance?: false | { source: string }
}): AgentProgram => {
  expectOptions("claudeCode", options, ["executable", "args", "model", "permissionMode", "effort", "bare", "guidance"])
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
  const bare = options?.bare ?? false
  if (typeof bare !== "boolean") speakably("claudeCode(...) bare must be a boolean.")
  const skills = Object.freeze(cliSkillsOf("claudeCode", options?.guidance))
  const files = Object.freeze({ "tend-claude-code.md": TEND_CLI_PRESENCE })
  return Object.freeze({
    id: "claude-code",
    label: "Claude Code",
    install: CLAUDE_CODE_INSTALL,
    efforts: CLAUDE_EFFORTS,
    files,
    skills,
    transport: claudeCodeTransport({ ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }),
    /* This is a separate no-prompt CLI connection. Safe mode retains the
     * ordinary Claude sign-in while skipping user hooks, plugins, MCP and
     * project instructions. Bare mode uses different authentication; opaque
     * extra flags could select a different provider or model universe. */
    modelDiscovery: !bare && extra.length === 0 ? {
      protocol: "claude-initialize" as const,
      command: () => ({ executable, args: [
        "-p", "--safe-mode", "--no-session-persistence",
        "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      ] }),
    } : undefined,
    command: ({ files: prepared, resume, environment, wear = NO_WEAR, skills: carried }: Parameters<AgentProgram["command"]>[0]) => {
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
          /* How Claude Code takes skills: the skills root is a plugin root as it stands. */
          ...(carried === undefined ? [] : ["--plugin-dir", carried.root]),
          ...(wornModel === undefined ? [] : ["--model", wornModel]),
          ...(permissionMode === undefined ? [] : ["--permission-mode", permissionMode]),
          ...(wornEffort === undefined ? [] : ["--effort", wornEffort]),
          /* A first launch names the session; a revive resumes the one the
             program spoke through `resume`. */
          ...(named === undefined ? ["--session-id", crypto.randomUUID()] : ["--resume", named.sessionId]),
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
