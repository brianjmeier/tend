import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, resumeToken, type Capabilities, type Launch, type Program } from "../index"
import { serverName } from "../claude-code/launch"
import { HOME, launchArgs, launchEnv, prepare, refusal, toolsAt } from "./launch"
import { runningOver } from "./running"
import { translate } from "./translate"

export const PI = ProgramName.spelled("pi")

const CAN: Capabilities = { ...NONE, steer: true, followUp: true, fork: true, toolsListChanged: true }

export type PiOptions = { readonly executable: string; readonly homes: string; readonly passes: readonly string[] }

export const pi = (world: World, options: PiOptions): Program => ({
  name: PI,
  can: () => CAN,
  launch: async (plan, signal): Promise<Launch> => {
    const refused = refusal(CAN, plan)
    if (refused !== null) return refused
    const server = serverName(world.random)
    const prepared = await prepare(world, plan, server, options.homes)
    if (prepared.kind === "missing" || prepared.kind === "invalid") return prepared
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan, server, prepared),
      cwd: plan.cwd,
      env: launchEnv(plan, (name) => world.env.var(name), options.passes, prepared),
      stdin: new Uint8Array(),
    })
    if (started.kind === "not-found") return { kind: "missing", why: `Pi is not at ${started.program}` }
    if (started.kind === "denied") return { kind: "missing", why: `Pi at ${started.program} may not be run` }
    if (started.kind === "other") return { kind: "missing", why: started.why }
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: null }
    const opening = [{ kind: "launched", launched } as const, { kind: "resumable", token: resumeToken(prepared.conversation) } as const]
    return { kind: "running", running: runningOver(started.piped, opening, signal) }
  },
  translate,
  ownCall: () => null,
  home: () => HOME,
})
