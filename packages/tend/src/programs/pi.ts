import type { AgentProgram } from "../machines"
import { TEND_BOARD_SKILL, TEND_BOARD_SKILL_NAME, TEND_PAIRING_SKILL } from "../agent-guidance"
import { piSessionFileOf, piTransport } from "../pi-transport"
import { speakably } from "../refusals"
import { skillFoldersOf, type LaunchSkills } from "../skills"
import { pairingSkillsOf } from "./instructions"

export const PI_INSTALL = "install a current pi (@earendil-works/pi-coding-agent) where your shell finds it"
const PI_KEYS = ["executable", "args", "guidance", "extensions"]

/**
 * The pi coding agent over `--mode rpc`. Options:
 * - `executable`: the binary to run (default `"pi"`, resolved on PATH —
 *   the daemon's program-adapter shim applies, so the Tend extension rides
 *   along exactly as it does in a terminal).
 * - `args`: extra argv appended after the session flags, e.g.
 *   `["--model-profile", "sub"]`.
 * - `guidance`: the pairing skill — the default, a replacement `SKILL.md`,
 *   or `false` for none.
 * - `extensions`: pi extensions by file name, each its TypeScript source,
 *   loaded beside pi's own tools.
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
  const skills = Object.freeze({
    [TEND_BOARD_SKILL_NAME]: TEND_BOARD_SKILL,
    ...pairingSkillsOf("pi", given.guidance, { "tend-pairing": TEND_PAIRING_SKILL }),
  })
  return Object.freeze({
    id: "pi",
    label: "Pi",
    install: PI_INSTALL,
    effortSupported: true,
    ...(Object.keys(extensions).length === 0 ? {} : { files: Object.freeze({ ...extensions }) }),
    skills,
    transport: piTransport(),
    /** A no-session RPC reads Pi's selected model and thinking level under
     * the same configured flags, without a prompt or a saved session. An
     * authored extension file has no prepared path until a real launch, so
     * that variant cannot claim a resting inventory. */
    modelDiscovery: Object.keys(extensions).length === 0 ? {
      protocol: "pi-rpc" as const,
      command: () => ({ executable, args: ["--mode", "rpc", "--no-session", "--no-context-files", "--no-skills", ...extra] }),
    } : undefined,
    command: ({ stateDir, resume, files: prepared, skills: carried }: Parameters<AgentProgram["command"]>[0]) => ({
      executable,
      args: ["--mode", "rpc", "--session", piSessionFileOf(stateDir, resume), ...piSkillArgsOf(carried), ...piExtensionArgsOf(Object.keys(extensions), prepared), ...extra],
      ...(carried === undefined ? {} : { env: { TEND_PI_GUIDANCE_SUPPLIED: "1" } }),
    }),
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
