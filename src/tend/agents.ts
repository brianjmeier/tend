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

const speakably = (message: string): never => {
  throw new Error(message)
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
}): AgentProgram => {
  if (options !== undefined && (typeof options !== "object" || options === null)) {
    speakably("pi(...) takes an options object.")
  }
  for (const key of Object.keys(options ?? {})) {
    if (key !== "executable" && key !== "args") {
      speakably(`pi(...) does not know the key "${key}".`)
    }
  }
  const executable = options?.executable ?? "pi"
  if (typeof executable !== "string" || executable.length === 0) {
    speakably("pi(...) needs a non-empty executable.")
  }
  const extra = options?.args ?? []
  if (!Array.isArray(extra) || extra.some((arg) => typeof arg !== "string")) {
    speakably("pi(...) args must be an array of strings.")
  }
  return Object.freeze({
    id: "pi",
    command: ({ sessionFile }: { sessionFile: string }) => ({
      executable,
      args: ["--mode", "rpc", "--session", sessionFile, ...extra],
    }),
  })
}
