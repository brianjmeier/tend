import type { AgentProgram, ProgramEffort } from "../machines"
import { PI_PRESENCE, TEND_SKILL } from "../agent-guidance"
import { skillsOf } from "./instructions"
import { piSessionFileOf, piTransport } from "../pi-transport"
import { speakably } from "../refusals"
import { skillFoldersOf, type LaunchSkills } from "../skills"
import { PI_MCP_SERVERS_ENV } from "../mcp-registration"

export const PI_INSTALL = "install a current pi (@earendil-works/pi-coding-agent) where your shell finds it"
const PI_KEYS = ["executable", "args", "guidance", "extensions"]
const PI_PRESENCE_FILE = "tend-pi.md"
const PI_THINKING_LEVELS: readonly string[] = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh"])

/**
 * The pi coding agent over `--mode rpc`. Options:
 * - `executable`: the binary to run (default `"pi"`, resolved on PATH —
 *   the daemon's program-adapter shim applies, so the Tend extension rides
 *   along exactly as it does in a terminal).
 * - `args`: extra argv appended after the session flags, e.g.
 *   `["--model-profile", "sub"]`.
 * - `guidance`: an optional authored skill, added beside Tend's required skill.
 * - `extensions`: pi extensions by file name, each its TypeScript source,
 *   loaded beside pi's own tools.
 * Tend's presence is appended to pi's system prompt from a prepared file.
 */
export const pi = (options?: {
  executable?: string
  args?: string[]
  guidance?: false | { source: string }
  extensions?: Readonly<Record<string, string>>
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
  const extensions = given.extensions ?? {}
  if (typeof extensions !== "object" || extensions === null || Object.entries(extensions).some(([name, source]) => !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(name) || typeof source !== "string")) {
    speakably("pi(...) extensions are TypeScript sources by simple file name.")
  }
  if (Object.hasOwn(extensions, PI_PRESENCE_FILE)) speakably(`pi(...) keeps "${PI_PRESENCE_FILE}" for Tend's presence; name the extension otherwise.`)
  const skills = skillsOf("pi", given.guidance, TEND_SKILL)
  return Object.freeze({
    id: "pi",
    label: "Pi",
    install: PI_INSTALL,
    effort: { kind: "live", levels: PI_THINKING_LEVELS } satisfies ProgramEffort,
    files: Object.freeze({ ...extensions, [PI_PRESENCE_FILE]: PI_PRESENCE }),
    skills,
    transport: piTransport(),
    modelDiscovery: {
      protocol: "pi-rpc" as const,
      command: ({ files }: Parameters<NonNullable<AgentProgram["modelDiscovery"]>["command"]>[0]) => ({
        executable,
        args: ["--mode", "rpc", "--no-session", "--no-context-files", "--no-skills", ...piExtensionArgsOf(Object.keys(extensions), files), ...extra],
      }),
    },
    command: ({ stateDir, resume, files: prepared, skills: carried, gated = false, mcpServers }: Parameters<AgentProgram["command"]>[0]) => {
      const presence = prepared?.[PI_PRESENCE_FILE]
      if (presence === undefined) speakably("pi() needs its prepared presence file; launch it through the station's agent program.")
      const env = { ...(carried === undefined ? {} : { TEND_PI_GUIDANCE_SUPPLIED: "1" }), ...(gated ? { TEND_PERMISSION_GATE: "pi" } : {}),
        ...(mcpServers === undefined || Object.keys(mcpServers).length === 0 ? {} : { [PI_MCP_SERVERS_ENV]: JSON.stringify(mcpServers) }),
      }
      return {
        executable,
        args: ["--mode", "rpc", "--session", piSessionFileOf(stateDir, resume), "--append-system-prompt", presence!, ...piSkillArgsOf(carried), ...piExtensionArgsOf(Object.keys(extensions), prepared), ...extra],
        ...(Object.keys(env).length === 0 ? {} : { env }),
      }
    },
  })
}

const piExtensionArgsOf = (names: readonly string[], prepared: Readonly<Record<string, string>> | undefined): string[] =>
  names.flatMap((name) => {
    const path = prepared?.[name]
    if (path === undefined) speakably(`The pi extension "${name}" was not prepared; launch pi through the station's agent program.`)
    return ["--extension", path!]
  })

const piSkillArgsOf = (skills: LaunchSkills | undefined): string[] =>
  skillFoldersOf(skills).flatMap((folder) => ["--skill", folder])
