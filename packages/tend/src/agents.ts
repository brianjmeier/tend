/**
 * `tend/agents` — the shipped agent programs (chat-surface §5), the
 * conversation counterpart of `tend/terminals`: `pi()`, `claudeCode()`,
 * `codex()` and `opencode()`.
 *
 * `pi()` speaks pi's documented RPC mode: `pi --mode rpc --session <file>`,
 * the file being `session.jsonl` inside the state directory the daemon
 * owns for the conversation — or the file pi last named through `resume`
 * after a fork. The daemon owns the directory and the child's custody; this
 * module owns only the argv. Like the terminal adapters, it is implemented
 * purely against the public interface — copy it into your configuration and
 * edit it into whatever agent you actually run, so long as it speaks the
 * same JSONL surface.
 *
 * The daemon probes every spawned agent for the required command set and
 * refuses speakably on one that is too old (pi before
 * @earendil-works/pi-coding-agent 0.84 lacks `agent_settled` and
 * `get_entries`). No compat layer — upgrade the pi.
 *
 * The program's `transport` (SDK-03) is `piTransport()`: every pi name Tend
 * speaks or hears lives in `pi-transport.ts`, and nowhere else.
 */

import type { AgentProgram, AgentWear, LaunchSkills, MachineDeclaration, TranscriptRootsInput } from "./index"
import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"
import { speakably } from "./refusals"
import { piSessionFileOf, piTransport } from "./pi-transport"
import { claudeCodeTransport, claudeConfigDirOf, claudeProjectDirOf, claudeResumeOf, hasClaudeHome } from "./claude-code-transport"
import { TEND_CLI_GUIDANCE, TEND_CLI_PAIRING } from "./cli-guidance"
import { codexTranscriptRootsOf, codexTransport, REASONING_EFFORTS } from "./codex-transport"
import { opencodeTransport } from "./opencode-transport"
export { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"
export { piSessionFileOf, piTransport } from "./pi-transport"
export { claudeCodeTransport, claudeSessionFileOf, claudeProjectSlug, claudeProjectDirOf, PERMISSION_MODES } from "./claude-code-transport"
export { TEND_CLI_GUIDANCE, TEND_CLI_PAIRING } from "./cli-guidance"
export { APPROVAL_POLICIES, codexRolloutFileOf, codexTransport, REASONING_EFFORTS } from "./codex-transport"
export { opencodeTransport, opencodeResumeOf } from "./opencode-transport"

const PI_KEYS = ["executable", "args", "guidance"]

const isSkillSource = (value: unknown): value is { source: string } =>
  typeof value === "object" &&
  value !== null &&
  "source" in value &&
  Object.keys(value).every((key) => key === "source") &&
  typeof value.source === "string" &&
  new TextEncoder().encode(value.source).byteLength <= 128 * 1024

const hasSkillFrontmatter = (source: string): boolean => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
  const header = match === null ? "" : match[1]
  const names = [...header.matchAll(/^name: ([a-z0-9]+(?:-[a-z0-9]+)*)[ \t]*\r?$/gm)].map((found) => found[1])
  return names.length === 1 && names[0] !== "tend-board" && /^description: \S.+$/m.test(header)
}

/** How to get each shipped program — the end of the sentence its missing
 *  row and a refused spawn say. */
export const PI_INSTALL = "install a current pi (@earendil-works/pi-coding-agent) where your shell finds it"
export const CLAUDE_CODE_INSTALL = "install Claude Code (https://code.claude.com/docs/en/setup) where your shell finds it"
export const CODEX_INSTALL = "install Codex (npm install -g @openai/codex) where your shell finds it"
export const OPENCODE_INSTALL = "install OpenCode (https://opencode.ai/docs) where your shell finds it"

/* Codex has no status command Tend may run: every run of the `codex`
 * binary, `codex login status` included, prepares its arg0 aliases inside
 * the person's CODEX_HOME before any subcommand runs — it creates the home
 * if absent, creates and chmods `tmp/arg0`, removes stale alias directories
 * there and makes a `codex-arg0*` directory with a lock file and links,
 * which `login status` leaves behind because it ends in `process::exit`
 * (openai/codex `codex-rs/arg0/src/lib.rs` and `cli/src/login.rs`, read
 * 2026-09-23). Checking would change the person's provider setup (C3), and
 * a credentials file cannot stand in for it (Codex may keep credentials in
 * the OS keyring or take an API key from the environment), so the row only
 * says "installed". */

/* Claude Code has no status command Tend may run: `claude auth status`
 * writes into the person's Claude home on every run (it creates or touches
 * `~/.claude.json`, a backup of it and a lock directory; seen with claude
 * 2.1.280 against an empty scratch HOME, 2026-09-23). Checking would change
 * the person's provider setup (C3), so the row only says "installed". */

/** The checks every shipped program's options get: an object with only
 *  the keys it knows, a non-empty executable, args as strings. */
const expectOptions = (name: string, options: unknown, keys: readonly string[]): void => {
  if (options !== undefined && (typeof options !== "object" || options === null)) speakably(`${name}(...) takes an options object.`)
  for (const key of Object.keys(options ?? {})) {
    if (!keys.includes(key)) speakably(`${name}(...) does not know the key "${key}".`)
  }
}
const expectExecutable = (name: string, executable: unknown): string => {
  if (typeof executable !== "string" || executable.length === 0) speakably(`${name}(...) needs a non-empty executable.`)
  return executable as string
}
const expectArgs = (name: string, args: unknown): string[] => {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) speakably(`${name}(...) args must be an array of strings.`)
  return args as string[]
}

/**
 * The pi coding agent over `--mode rpc`. Options:
 * - `executable`: the binary to run (default `"pi"`, resolved on PATH —
 *   the daemon's program-adapter shim applies, so the Tend extension rides
 *   along exactly as it does in a terminal).
 * - `args`: extra argv appended after the session flags, e.g.
 *   `["--model-profile", "sub"]`.
 */
export const pi = (options?: {
  executable?: string
  args?: string[]
  /** Default pairing preferences, replacement skill source, or false to omit preferences. */
  guidance?: false | { source: string }
}): AgentProgram => {
  if (options !== undefined && (typeof options !== "object" || options === null)) {
    speakably("pi(...) takes an options object.")
  }
  const given = options === undefined ? {} : options
  const unknown = Object.keys(given).find((key) => !PI_KEYS.includes(key))
  if (unknown !== undefined) {
    speakably(`pi(...) does not know the key "${unknown}".`)
  }
  const executable = given.executable === undefined ? "pi" : given.executable
  if (typeof executable !== "string" || executable.length === 0) {
    speakably("pi(...) needs a non-empty executable.")
  }
  const extra = given.args === undefined ? [] : given.args
  if (!Array.isArray(extra) || extra.some((arg) => typeof arg !== "string")) {
    speakably("pi(...) args must be an array of strings.")
  }
  const selection = given.guidance
  if (selection !== undefined && selection !== false) {
    if (!isSkillSource(selection)) {
      speakably("pi(...) guidance needs a Markdown skill source with name and description frontmatter (at most 128 KiB).")
    }
    if (!hasSkillFrontmatter(selection.source)) {
      speakably("pi(...) guidance needs name and description in its frontmatter; name must be unique and cannot be tend-board.")
    }
  }
  const files = Object.freeze({
    "tend-board.md": TEND_BOARD_SKILL,
    ...(selection === false ? {} : { "tend-pairing.md": selection === undefined ? TEND_PAIRING_SKILL : selection.source }),
  })
  return Object.freeze({
    id: "pi",
    label: "Pi",
    install: PI_INSTALL,
    files,
    transport: piTransport(),
    command: ({ stateDir, files: prepared, resume, skills: carried }: Parameters<AgentProgram["command"]>[0]) => {
      const sessionFile = piSessionFileOf(stateDir, resume)
      const conversationSkills = skillFoldersOf(carried).flatMap(folder => ["--skill", folder])
      if (prepared === undefined) {
        if (selection !== undefined) speakably("Custom Pi guidance needs prepared program files; launch through the station's agent program.")
        return { executable, args: ["--mode", "rpc", "--session", sessionFile, ...conversationSkills, ...extra] }
      }
      const skills = Object.keys(files).flatMap(name => {
        const path = prepared[name]
        if (!path) speakably(`Pi guidance source "${name}" was not prepared.`)
        return ["--skill", path]
      })
      return {
      executable,
      args: ["--mode", "rpc", "--session", sessionFile, ...skills, ...conversationSkills, ...extra],
      env: { TEND_PI_GUIDANCE_SUPPLIED: "1" },
      }
    },
  })
}

/** A program's guidance file (Claude Code, OpenCode): how Tend is reached from its shell, the
 *  board, and the pairing preferences — one file, appended to the system
 *  prompt. A custom `guidance` replaces the pairing preferences alone; the
 *  CLI and board guidance always ship, because they are how Tend's tools
 *  are reached at all. */
const cliGuidanceOf = (pairing: string | undefined): string =>
  pairing === undefined ? TEND_CLI_GUIDANCE : `${TEND_CLI_GUIDANCE}\n\n${pairing}`

/** The captured environment a Claude launch may read, refusing one that
 *  names no home. The process's own environment is never a fallback: a
 *  caller that wants one hands it in. */
const capturedHomeEnvironment = (environment: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> => {
  if (environment !== undefined && hasClaudeHome(environment)) return environment
  return speakably("Claude Code needs HOME or CLAUDE_CONFIG_DIR in the conversation's captured environment; Tend does not guess the user's home.")
}

/** The guidance Codex is handed as the thread's developer instructions: the
 *  CLI and board guidance always, the pairing preferences unless replaced
 *  or declined. */
const codexGuidanceOf = (name: string, selection: false | { source: string } | undefined): string => {
  if (selection !== undefined && selection !== false && (
    typeof selection !== "object" || selection === null || Object.keys(selection).some(key => key !== "source") ||
    typeof selection.source !== "string" || selection.source === "" || new TextEncoder().encode(selection.source).byteLength > 128 * 1024
  )) speakably(`${name}(...) guidance needs a Markdown source of at most 128 KiB, or false.`)
  const pairing = selection === false ? undefined : selection?.source ?? TEND_CLI_PAIRING
  return pairing === undefined ? TEND_CLI_GUIDANCE : `${TEND_CLI_GUIDANCE}\n\n${pairing}`
}

const CLAUDE_EFFORTS: readonly string[] = Object.freeze(["low", "medium", "high", "xhigh", "max"])

const NO_WEAR: AgentWear = Object.freeze({})

/** Each skill's own folder under a launch's skills root. */
const skillFoldersOf = (skills: LaunchSkills | undefined): readonly string[] =>
  skills === undefined ? [] : skills.names.map(name => `${skills.root}/skills/${name}`)

/** The folder of skill folders, for a program that reads skills from one. */
const skillsFolderOf = (skills: LaunchSkills): string => `${skills.root}/skills`

/**
 * Claude Code over `claude -p --input-format stream-json --output-format
 * stream-json` (AG-01): the second shipped program, spoken to through
 * `claudeCodeTransport()`. Every approval the program asks for is a Tend
 * request on the card, and the program's permission policy stays its own:
 * Tend transports the asks and passes the policy through unchanged. Tend's
 * tools reach it through the credentialed `tend` CLI on its PATH, named in
 * the guidance file the launch appends to its system prompt. Options:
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
 * - `guidance`: `false` (or omitted) ships only the neutral Tend CLI
 *   capability reference; `{ source }` is applied as supplied after it
 *   (Markdown, at most 128 KiB).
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
  const selection = options?.guidance
  if (selection !== undefined && selection !== false && (
    typeof selection !== "object" || selection === null || Object.keys(selection).some(key => key !== "source") ||
    typeof selection.source !== "string" || selection.source === "" || new TextEncoder().encode(selection.source).byteLength > 128 * 1024
  )) speakably("claudeCode(...) guidance needs a Markdown source of at most 128 KiB, or false.")
  const pairing = selection === undefined || selection === false ? undefined : selection.source
  const files = Object.freeze({
    "tend-claude-code.md": cliGuidanceOf(pairing),
  })
  return Object.freeze({
    id: "claude-code",
    label: "Claude Code",
    install: CLAUDE_CODE_INSTALL,
    efforts: CLAUDE_EFFORTS,
    files,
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
    command: ({ files: prepared, resume, environment, wear = NO_WEAR, skills }: Parameters<AgentProgram["command"]>[0]) => {
      const wornModel = wear.model ?? model
      const wornEffort = wear.effort ?? effort
      if (wornEffort !== undefined && !CLAUDE_EFFORTS.includes(wornEffort)) speakably('claudeCode() wears effort "low", "medium", "high", "xhigh" or "max".')
      const guidance = prepared?.["tend-claude-code.md"]
      if (guidance === undefined) speakably("claudeCode() needs its prepared guidance file; launch it through the station's agent program.")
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
          "--append-system-prompt-file", guidance!,
          /* The skills root is a plugin root as it stands: its skills are the conversation's own. */
          ...(skills === undefined ? [] : ["--plugin-dir", skills.root]),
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

/**
 * Codex over `codex app-server` (AG-02): the third shipped program, spoken
 * to through `codexTransport()` — JSON-RPC over stdio, one object per
 * line. Every approval the program asks for is a Tend request on the card.
 * The provider owns its own permissions: Tend grants and limits nothing,
 * `args` pass through exactly, and `approvalPolicy`/`sandbox` are stated
 * only when the launch names them. Tend's tools reach it through the
 * credentialed `tend` CLI on its PATH, named in the developer instructions
 * the thread is started with. Options:
 * - `executable`: the binary to run (default `"codex"`, on PATH).
 * - `args`: extra argv after `app-server`, passed exactly, e.g.
 *   `["-c", "model_provider=azure"]`.
 * - `model`: the model id to start the thread on; the lane's worn `model`
 *   setting re-applies over it at every revive.
 * - `approvalPolicy`: the program's own approval policy (`"on-request"`,
 *   `"untrusted"`, `"never"`, …), relayed exactly, or omitted so the
 *   program's own configuration decides.
 * - `sandbox`: the program's own sandbox mode (`"read-only"`,
 *   `"workspace-write"`, `"danger-full-access"`), relayed exactly, or
 *   omitted so the program's own configuration decides.
 * - `effort`: `minimal` … `xhigh`, worn from the first turn.
 * - `guidance`: `{ source }` replaces the pairing preferences (Markdown,
 *   at most 128 KiB); omitted or `false` ships only the neutral capability
 *   reference. The CLI and board guidance always ship.
 *
 * The program keeps its own home — the launch environment's `CODEX_HOME`,
 * else `$HOME/.codex` — and Tend reads the rollout from there at rest,
 * granted only the program's `sessions` and `archived_sessions` subtrees.
 * See `docs/agents/codex.md` for what that means and for the private home
 * inside the state directory that records written before it still read.
 */
export const codex = (options?: {
  executable?: string
  args?: string[]
  model?: string
  approvalPolicy?: string
  sandbox?: string
  effort?: string
  guidance?: false | { source: string }
}): AgentProgram => {
  expectOptions("codex", options, ["executable", "args", "model", "approvalPolicy", "sandbox", "effort", "guidance"])
  const executable = expectExecutable("codex", options?.executable ?? "codex")
  const extra = expectArgs("codex", options?.args ?? [])
  const model = options?.model
  if (model !== undefined && (typeof model !== "string" || model === "")) speakably("codex(...) model must be a non-empty string.")
  const approvalPolicy = options?.approvalPolicy
  if (approvalPolicy !== undefined && (typeof approvalPolicy !== "string" || approvalPolicy === "")) {
    speakably("codex(...) approvalPolicy must be a non-empty string.")
  }
  const sandbox = options?.sandbox
  if (sandbox !== undefined && (typeof sandbox !== "string" || sandbox === "")) speakably("codex(...) sandbox must be a non-empty string.")
  const effort = options?.effort
  if (effort !== undefined && (typeof effort !== "string" || !REASONING_EFFORTS.includes(effort))) {
    speakably(`codex(...) effort takes ${REASONING_EFFORTS.map(level => `"${level}"`).join(", ")}.`)
  }
  /* Omitted guidance means the neutral capability reference alone: the
     shared helper also serves Claude Code, whose default keeps the pairing
     preferences, so Codex asks for them only when one is chosen. */
  const guidance = codexGuidanceOf("codex", options?.guidance ?? false)
  return Object.freeze({
    id: "codex",
    label: "Codex",
    install: CODEX_INSTALL,
    efforts: REASONING_EFFORTS,
    transport: codexTransport({
      guidance,
      ...(model === undefined ? {} : { model }),
      ...(approvalPolicy === undefined ? {} : { approvalPolicy }),
      ...(sandbox === undefined ? {} : { sandbox }),
      ...(effort === undefined ? {} : { effort }),
    }),
    transcriptRoots: ({ environment, cwd }: TranscriptRootsInput) => codexTranscriptRootsOf(environment, cwd),
    modelDiscovery: {
      protocol: "codex-app-server" as const,
      command: () => ({ executable, args: ["app-server", ...extra] }),
    },
    command: () => ({
      executable,
      args: ["app-server", ...extra],
    }),
  })
}

const MODEL_ID = /^[^/\s]+\/[^\s]+$/

/** The program's inherited configuration, read from the environment at
 *  launch. Anything Tend cannot preserve whole — invalid JSON, not an
 *  object, instructions that are not strings — is refused here. */
const opencodeInheritedConfig = (raw: string): Record<string, unknown> => {
  let parsed: unknown = undefined
  try {
    parsed = JSON.parse(raw)
  } catch {
    speakably("opencode(...) cannot read the inherited OPENCODE_CONFIG_CONTENT as JSON; refusing to replace the program's configuration.")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    speakably("opencode(...) inherited OPENCODE_CONFIG_CONTENT must be a JSON object; refusing to replace the program's configuration.")
  }
  const instructions = (parsed as Record<string, unknown>).instructions
  if (instructions !== undefined && (!Array.isArray(instructions) || instructions.some(entry => typeof entry !== "string"))) {
    speakably("opencode(...) inherited OPENCODE_CONFIG_CONTENT instructions must be an array of strings; refusing to replace the program's configuration.")
  }
  return parsed as Record<string, unknown>
}

/** The inherited `skills` block with the conversation's folder added to its paths. */
const opencodeSkillsOf = (inherited: unknown, folder: string): Record<string, unknown> => {
  const block = typeof inherited === "object" && inherited !== null && !Array.isArray(inherited) ? inherited as Record<string, unknown> : {}
  const paths = Array.isArray(block.paths) ? block.paths.filter((entry): entry is string => typeof entry === "string") : []
  return { ...block, paths: [...paths, folder] }
}

/** The configuration this launch hands the program: every inherited key
 *  retained, Tend's guidance appended to the instructions in order, and
 *  only an explicitly supplied model or agent replacing one. The agent is
 *  OpenCode's `default_agent` (a name); its `agent` key is the map of agent
 *  definitions, which stays exactly as inherited. */
const opencodeConfigOf = (
  guidance: string,
  model: string | undefined,
  agent: string | undefined,
  environment: Readonly<Record<string, string>> | undefined,
  skills: LaunchSkills | undefined,
): string => {
  const raw = environment === undefined ? process.env.OPENCODE_CONFIG_CONTENT : environment.OPENCODE_CONFIG_CONTENT
  const inherited = raw === undefined || raw.trim() === "" ? {} : opencodeInheritedConfig(raw)
  const existing = inherited.instructions === undefined ? [] : inherited.instructions as string[]
  const layered: Record<string, unknown> = { ...inherited, instructions: [...existing, guidance] }
  if (model !== undefined) layered.model = model
  if (agent !== undefined) layered.default_agent = agent
  if (skills !== undefined) layered.skills = opencodeSkillsOf(inherited.skills, skillsFolderOf(skills))
  return JSON.stringify(layered)
}

/**
 * OpenCode over `opencode acp` — the Agent Client Protocol, JSON-RPC one
 * object per line on the child's stdio (AG-01): the fourth shipped program,
 * spoken to through `opencodeTransport()`. Every permission the program's
 * own rules make it ask for is a Tend request on the card; Tend neither
 * permits nor forbids one. Tend's tools reach it through the credentialed
 * `tend` CLI on its PATH, named in the guidance file the launch hands it as
 * an instructions file (`OPENCODE_CONFIG_CONTENT`). Options:
 * - `executable`: the binary to run (default `"opencode"`, on PATH).
 * - `args`: extra argv appended after `acp` byte-for-byte, e.g.
 *   `["--pure"]`. A flag that approves every permission is the user's own
 *   decision in their own context; Tend carries it and decides no policy.
 * - `model`: the model to launch on, as `provider/model`; the lane's worn
 *   `model` setting re-applies over it at every revive.
 * - `agent`: the program's agent to run (`"build"`, `"plan"`, one of your
 *   own); the lane's worn `permissionMode` setting re-applies over it.
 * - `guidance`: omitted or `false` ships the neutral capability reference
 *   alone; `{ source }` appends the supplied pairing preferences (Markdown,
 *   at most 128 KiB).
 *
 * The launch preserves the program's configuration. Any
 * `OPENCODE_CONFIG_CONTENT` already in the environment is read at launch,
 * kept whole — permission rules, plugins and provider settings included —
 * with Tend's guidance appended to its instructions; only a `model` or an
 * `agent` named here replaces those keys. Content Tend cannot preserve whole
 * is refused visibly, never dropped.
 *
 * The program keeps its sessions in its own database under its own home;
 * the conversation's identity is the session id it mints, spoken through
 * `resume`, and a revive loads that session. There is no transcript file:
 * a resting conversation reads empty until it is revived, when the program
 * replays its own history. See `docs/agents/opencode.md`.
 */
export const opencode = (options?: {
  executable?: string
  args?: string[]
  model?: string
  agent?: string
  guidance?: false | { source: string }
}): AgentProgram => {
  expectOptions("opencode", options, ["executable", "args", "model", "agent", "guidance"])
  const executable = expectExecutable("opencode", options?.executable ?? "opencode")
  const extra = expectArgs("opencode", options?.args ?? [])
  const model = options?.model
  if (model !== undefined && (typeof model !== "string" || !MODEL_ID.test(model))) speakably('opencode(...) model takes "provider/model".')
  const agent = options?.agent
  if (agent !== undefined && (typeof agent !== "string" || agent === "")) speakably("opencode(...) agent must be a non-empty string.")
  const selection = options?.guidance
  if (selection !== undefined && selection !== false && (
    typeof selection !== "object" || selection === null || Object.keys(selection).some(key => key !== "source") ||
    typeof selection.source !== "string" || selection.source === "" || new TextEncoder().encode(selection.source).byteLength > 128 * 1024
  )) speakably("opencode(...) guidance needs a Markdown source of at most 128 KiB, or false.")
  const pairing = selection === undefined || selection === false ? undefined : selection.source
  const files = Object.freeze({ "tend-opencode.md": cliGuidanceOf(pairing) })
  return Object.freeze({
    id: "opencode",
    label: "OpenCode",
    /* No status command: every opencode CLI run writes its own log, so
       none is known to be free of side effects. It is said to be installed. */
    install: OPENCODE_INSTALL,
    files,
    transport: opencodeTransport(),
    /* Extra ACP flags are opaque: do not claim this catalog describes a
       differently configured ACP launch. --pure disables external plugins;
       plugin-provided models may therefore be absent from this inventory. */
    modelDiscovery: extra.length === 0 ? {
      protocol: "opencode-models" as const,
      command: () => ({ executable, args: ["--pure", "models"] }),
    } : undefined,
    command: ({ files: prepared, environment, skills }: Parameters<AgentProgram["command"]>[0]) => {
      const guidance = prepared?.["tend-opencode.md"]
      if (guidance === undefined) speakably("opencode() needs its prepared guidance file; launch it through the station's agent program.")
      return {
        executable,
        args: ["acp", ...extra],
        env: { OPENCODE_CONFIG_CONTENT: opencodeConfigOf(guidance!, model, agent, environment, skills) },
      }
    },
  })
}

/** The programs Tend ships, in the order a machine reads them. */
export const SHIPPED_AGENT_CATALOG: readonly AgentProgram[] = Object.freeze([pi(), claudeCode(), codex(), opencode()])

/**
 * The programs a machine offers, shipped first: each entry in `agents`
 * replaces its same-id shipped program in place or appends in authored
 * order, then `agent` does the same against the shipped list. An `agent`
 * naming a program `agents` already declares is refused — a caller that
 * bypassed `local(...)`/`ssh(...)` gets the same refusal here. Configured
 * programs ride through by identity; the returned list is frozen.
 */
export const agentProgramsFor = (
  machine: Pick<MachineDeclaration, "agent" | "agents">,
): readonly AgentProgram[] => {
  const programs: AgentProgram[] = [...SHIPPED_AGENT_CATALOG]
  const customIds = new Set<string>()
  const customAgents = machine.agents === undefined ? [] : machine.agents
  for (const custom of customAgents) {
    if (customIds.has(custom.id)) {
      speakably(`machine.agents names the program "${custom.id}" twice.`)
    }
    customIds.add(custom.id)
    const index = programs.findIndex((program) => program.id === custom.id)
    if (index === -1) {
      programs.push(custom)
    } else {
      programs[index] = custom
    }
  }
  const explicit = machine.agent
  if (explicit !== undefined) {
    if (customIds.has(explicit.id)) {
      speakably(`The machine names the program "${explicit.id}" both as its agent and in agents; declare it once.`)
    }
    const index = programs.findIndex((program) => program.id === explicit.id)
    if (index === -1) {
      programs.push(explicit)
    } else {
      programs[index] = explicit
    }
  }
  return Object.freeze(programs)
}
