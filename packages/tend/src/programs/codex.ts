import type { AgentProgram, ProgramEffort, TranscriptRootsInput } from "../machines"
import { codexTranscriptRootsOf, codexTransport, REASONING_EFFORTS } from "../codex-transport"
import { DIRECT_CALLS, presenceFor, tendSkillFor } from "../agent-guidance"
import { codexMcpOverrides } from "../mcp-registration"
import { speakably } from "../refusals"
import { skillsOf } from "./instructions"
import { expectArgs, expectExecutable, expectOptions } from "./options"

export const CODEX_INSTALL = "install Codex (npm install -g @openai/codex) where your shell finds it"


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
 * - `guidance`: `{ source }` adds an authored skill beside Tend's required
 *   skill; `false` leaves only Tend's skill.
 *
 * The program keeps its own home — the launch environment's `CODEX_HOME`,
 * else `$HOME/.codex` — and Tend reads the rollout from there at rest,
 * granted only the program's `sessions` and `archived_sessions` subtrees.
 * See `docs/agents/codex.md` for what that means and for the private home
 * inside the state directory that records written before it still read.
 */
const CODEX_GATED_CONFIG = ["-c", 'approval_policy="untrusted"', "-c", 'sandbox_mode="read-only"']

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
    effort: { kind: "live", levels: REASONING_EFFORTS } satisfies ProgramEffort,
    launchWear: { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) },
    skills: Object.freeze(skillsOf("codex", options?.guidance, tendSkillFor(DIRECT_CALLS))),
    transport: codexTransport({
      guidance: presenceFor(DIRECT_CALLS),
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
    command: ({ gated = false, mcpServers }: Parameters<AgentProgram["command"]>[0]) => {
      if (gated && (approvalPolicy !== undefined || sandbox !== undefined)) speakably("A gated Codex takes its approval policy and sandbox from Tend; drop approvalPolicy and sandbox from codex(...).")
      return { executable, args: ["app-server", ...codexMcpOverrides(mcpServers), ...(gated ? CODEX_GATED_CONFIG : []), ...extra] }
    },
  })
}
