import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, type Capabilities, type Launch, type Program } from "../index"
import { launchArgs, launchEnv, refusal, serverName, toolsAt } from "./launch"
import { runningOver } from "./running"
import { translate } from "./translate"

export const CLAUDE_CODE = ProgramName.spelled("claude-code")

const CAN: Capabilities = { ...NONE, fork: true }

export type ClaudeCodeOptions = { readonly executable: string }

export const claudeCode = (world: World, options: ClaudeCodeOptions): Program => ({
  name: CLAUDE_CODE,
  can: () => CAN,
  launch: async (plan, signal): Promise<Launch> => {
    const refused = refusal(CAN, plan)
    if (refused !== null) return refused
    const server = serverName(world.random)
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan, server),
      cwd: plan.cwd,
      env: launchEnv(plan, (name) => world.env.var(name)),
      stdin: new Uint8Array(),
    })
    if (started.kind === "not-found") return { kind: "missing", why: `Claude Code is not at ${started.program}` }
    if (started.kind === "denied") return { kind: "missing", why: `Claude Code at ${started.program} may not be run` }
    if (started.kind === "other") return { kind: "missing", why: started.why }
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: null }
    return { kind: "running", running: runningOver(started.piped, launched, signal) }
  },
  translate,
  ownCall: () => null,
  home: () => null,
})
