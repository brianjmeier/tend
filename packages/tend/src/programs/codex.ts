import type { AgentProgram, TranscriptRootsInput } from "../machines"
import { codexTranscriptRootsOf, codexTransport, REASONING_EFFORTS } from "../codex-transport"
import { TEND_CLI_PRESENCE } from "../cli-guidance"
import { speakably } from "../refusals"
import { cliSkillsOf } from "./instructions"
import { expectArgs, expectExecutable, expectOptions } from "./options"

export const CODEX_INSTALL = "install Codex (npm install -g @openai/codex) where your shell finds it"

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

/**
 * Codex over `codex app-server` (AG-02): the third shipped program, spoken
 * to through `codexTransport()` — JSON-RPC over stdio, one object per
 * line. Every approval the program asks for is a Tend request on the card.
 * The provider owns its own permissions: Tend grants and limits nothing,
 * `args` pass through exactly, and `approvalPolicy`/`sandbox` are stated
 * only when the launch names them. Tend's tools reach it through the
 * credentialed `tend` CLI on its PATH. A short presence note names it in
 * developer instructions; the program's skills hold the instructions. Options:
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
 * - `guidance`: `{ source }` selects a pairing SKILL.md; omitted or
 *   `false` adds none. Tend's own CLI and board skills remain.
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
  return Object.freeze({
    id: "codex",
    label: "Codex",
    install: CODEX_INSTALL,
    efforts: REASONING_EFFORTS,
    skills: Object.freeze(cliSkillsOf("codex", options?.guidance)),
    /* Codex takes the presence as developer instructions and the skills as
       a root it reads skills from, both in its transport. */
    transport: codexTransport({
      guidance: TEND_CLI_PRESENCE,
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
