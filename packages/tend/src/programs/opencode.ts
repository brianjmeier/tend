import type { AgentProgram } from "../machines"
import { opencodeTransport } from "../opencode-transport"
import { TEND_CLI_PRESENCE } from "../cli-guidance"
import { speakably } from "../refusals"
import { skillsFolderOf, type LaunchSkills } from "../skills"
import { cliSkillsOf } from "./instructions"
import { expectArgs, expectExecutable, expectOptions } from "./options"

export const OPENCODE_INSTALL = "install OpenCode (https://opencode.ai/docs) where your shell finds it"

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

/** How OpenCode takes skills: the inherited `skills` block with the launch's folder added to its paths. */
const opencodeSkillsOf = (inherited: unknown, folder: string): Record<string, unknown> => {
  if (inherited !== undefined && (typeof inherited !== "object" || inherited === null || Array.isArray(inherited))) {
    speakably("opencode(...) inherited OPENCODE_CONFIG_CONTENT skills must be an object; refusing to replace the program's configuration.")
  }
  const block = (inherited ?? {}) as Record<string, unknown>
  if (block.paths !== undefined && (!Array.isArray(block.paths) || block.paths.some((path) => typeof path !== "string"))) {
    speakably("opencode(...) inherited OPENCODE_CONFIG_CONTENT skills.paths must be an array of strings; refusing to replace the program's configuration.")
  }
  const paths = (block.paths ?? []) as string[]
  return { ...block, paths: [...paths, folder] }
}

/** The configuration this launch hands the program: every inherited key
 *  retained, Tend's presence appended to the instructions in order, and
 *  only an explicitly supplied model or agent replacing one. The agent is
 *  OpenCode's `default_agent` (a name); its `agent` key is the map of agent
 *  definitions, which stays exactly as inherited. */
const opencodeConfigOf = (
  presence: string,
  model: string | undefined,
  agent: string | undefined,
  environment: Readonly<Record<string, string>> | undefined,
  skills: LaunchSkills | undefined,
): string => {
  const raw = environment?.OPENCODE_CONFIG_CONTENT
  const inherited = raw === undefined || raw.trim() === "" ? {} : opencodeInheritedConfig(raw)
  const existing = inherited.instructions === undefined ? [] : inherited.instructions as string[]
  const layered: Record<string, unknown> = { ...inherited, instructions: [...existing, presence] }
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
 * `tend` CLI on its PATH, named in a short presence file. Standing
 * instructions ride the native skills path in `OPENCODE_CONFIG_CONTENT`. Options:
 * - `executable`: the binary to run (default `"opencode"`, on PATH).
 * - `args`: extra argv appended after `acp` byte-for-byte, e.g.
 *   `["--pure"]`. A flag that approves every permission is the user's own
 *   decision in their own context; Tend carries it and decides no policy.
 * - `model`: the model to launch on, as `provider/model`; the lane's worn
 *   `model` setting re-applies over it at every revive.
 * - `agent`: the program's agent to run (`"build"`, `"plan"`, one of your
 *   own); the lane's worn `permissionMode` setting re-applies over it.
 * - `guidance`: `{ source }` selects a pairing SKILL.md; omitted or
 *   `false` adds none. Tend's own CLI and board skills remain.
 *
 * The launch preserves the program's configuration. Any
 * `OPENCODE_CONFIG_CONTENT` already in the environment is read at launch,
 * kept whole — permission rules, plugins and provider settings included —
 * with Tend's presence appended to its instructions; only a `model` or an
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
  const files = Object.freeze({ "tend-opencode.md": TEND_CLI_PRESENCE })
  return Object.freeze({
    id: "opencode",
    label: "OpenCode",
    /* No status command: every opencode CLI run writes its own log, so
       none is known to be free of side effects. It is said to be installed. */
    install: OPENCODE_INSTALL,
    files,
    skills: Object.freeze(cliSkillsOf("opencode", options?.guidance)),
    transport: opencodeTransport(),
    /* Extra ACP flags are opaque: do not claim this catalog describes a
       differently configured ACP launch. --pure disables external plugins;
       plugin-provided models may therefore be absent from this inventory. */
    modelDiscovery: extra.length === 0 ? {
      protocol: "opencode-models" as const,
      command: () => ({ executable, args: ["--pure", "models"] }),
    } : undefined,
    command: ({ files: prepared, environment, skills }: Parameters<AgentProgram["command"]>[0]) => {
      const presence = prepared?.["tend-opencode.md"]
      if (presence === undefined) speakably("opencode() needs its prepared presence file; launch it through the station's agent program.")
      return {
        executable,
        args: ["acp", ...extra],
        env: { OPENCODE_CONFIG_CONTENT: opencodeConfigOf(presence!, model, agent, environment, skills) },
      }
    },
  })
}
