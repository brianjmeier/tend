import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, resumeToken, type Capabilities, type Launch, type Program } from "../index"
import { FOUR_IMAGES } from "../attachments"
import { serverName } from "../server"
import { admitted, HOME, launchArgs, launchEnv, passedOn, prepare, toolsAt } from "./launch"
import { exchanged, MODELS_CWD } from "../models"
import { hearing, MODELS_ARGS, modelsAsked } from "./models"
import { ownCall } from "./hook"
import { runningOver } from "./running"
import { translate } from "./translate"

export const PI = ProgramName.spelled("pi")

const CAN: Capabilities = { ...NONE, steer: true, followUp: true, fork: true, blockingHook: true, toolsListChanged: true, compact: true }

export type PiOptions = { readonly name: ProgramName; readonly executable: string; readonly homes: string; readonly passes: readonly string[] }

export const pi = (world: World, options: PiOptions): Program => ({
  name: options.name,
  kind: "pi",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(CAN, plan)
    if (admission.kind !== "admitted") return admission
    const server = serverName(world.random)
    const prepared = await prepare(world, plan, admission.hook, server, options.homes)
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
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: admission.hook }
    const opening = [{ kind: "launched", launched } as const, { kind: "resumable", token: resumeToken(prepared.conversation) } as const]
    return { kind: "running", running: runningOver(started.piped, opening, prepared.skills, signal) }
  },
  translate,
  ownCall,
  home: () => HOME,
  models: (signal) =>
    exchanged(
      world,
      {
        who: "Pi",
        command: { program: options.executable, args: MODELS_ARGS, cwd: MODELS_CWD, env: passedOn((name) => world.env.var(name), options.passes), stdin: new Uint8Array() },
        asked: modelsAsked(),
        hear: hearing(),
      },
      signal,
    ),
})
