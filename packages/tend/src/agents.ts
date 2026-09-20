/**
 * `tend/agents` — the default agent program (chat-surface §5), the
 * conversation counterpart of `tend/terminals`.
 *
 * `pi()` speaks pi's documented RPC mode: `pi --mode rpc --session <file>`.
 * The daemon owns the session file's path and the child's custody; this
 * module owns only the argv for one file. Like the terminal adapters, it is
 * implemented purely against the public interface — copy it into your
 * configuration and edit it into whatever agent you actually run, so long
 * as it speaks the same JSONL surface.
 *
 * The daemon probes every spawned agent for the required command set and
 * refuses speakably on one that is too old (pi before
 * @earendil-works/pi-coding-agent 0.84 lacks `agent_settled` and
 * `get_entries`). No compat layer — upgrade the pi.
 */

import type { AgentProgram } from "./index"
import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"
import { speakably } from "./refusals"
export { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"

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
    files,
    command: ({ sessionFile, files: prepared }: Parameters<AgentProgram["command"]>[0]) => {
      if (prepared === undefined) {
        if (selection !== undefined) speakably("Custom Pi guidance needs prepared program files; launch through the context's agent program.")
        return { executable, args: ["--mode", "rpc", "--session", sessionFile, ...extra] }
      }
      const skills = Object.keys(files).flatMap(name => {
        const path = prepared[name]
        if (!path) speakably(`Pi guidance source "${name}" was not prepared.`)
        return ["--skill", path]
      })
      return {
      executable,
      args: ["--mode", "rpc", "--session", sessionFile, ...skills, ...extra],
      env: { TEND_PI_GUIDANCE_SUPPLIED: "1" },
      }
    },
  })
}
