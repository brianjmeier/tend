import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, type Capabilities, type Launch, type LaunchPlan, type LaunchRefusal, type Program } from "../index"
import { FOUR_IMAGES } from "../attachments"
import { ownCall } from "./hook"
import { serverName } from "../server"
import { prepareHome, type Home } from "../home"
import { HOME, launchArgs, launchEnv, passedOn, pluginFiles, refusal, toolsAt, versionRefusal } from "./launch"
import { exchanged, MODELS_CWD } from "../models"
import { heardModels, MODELS_ARGS, modelsAsked } from "./models"
import { runningOver } from "./running"
import { translate } from "./translate"

export const CLAUDE_CODE = ProgramName.spelled("claude-code")

const CAN: Capabilities = { ...NONE, fork: true, blockingHook: true, compact: true }

export type ClaudeCodeOptions = { readonly name: ProgramName; readonly executable: string; readonly homes: string }

const printedVersion = async (world: World, options: ClaudeCodeOptions, plan: LaunchPlan, home: Home | null, signal: AbortSignal): Promise<LaunchRefusal | null> => {
  const env = launchEnv(plan, (name) => world.env.var(name), home)
  const ran = await world.processes.run({ program: options.executable, args: ["--version"], cwd: plan.cwd, env, stdin: new Uint8Array() }, signal)
  if (ran.exit.kind === "not-started") return { kind: "missing", why: `Claude Code at ${options.executable} did not start: ${ran.exit.why}` }
  return versionRefusal(new TextDecoder().decode(ran.stdout))
}

const skillsWritten = async (world: World, plan: LaunchPlan): Promise<LaunchRefusal | null> => {
  for (const [path, body] of pluginFiles(plan)) {
    try {
      await world.files.writeAtomic(path, new TextEncoder().encode(body))
    } catch (error) {
      return { kind: "missing", why: `the skills could not be written to ${path}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  return null
}

export const claudeCode = (world: World, options: ClaudeCodeOptions): Program => ({
  name: options.name,
  kind: "claude-code",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const refusing = refusal(CAN, plan)
    if (refusing !== null) return refusing
    const prepared = await prepareHome(HOME, plan.route.program, plan.route.credential, options.homes, world)
    if (prepared.kind === "missing" || prepared.kind === "invalid") return prepared
    const home = prepared.kind === "home" ? prepared.home : null
    const refused = (await printedVersion(world, options, plan, home, signal)) ?? (await skillsWritten(world, plan))
    if (refused !== null) return refused
    const server = serverName(world.random)
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan, server),
      cwd: plan.cwd,
      env: launchEnv(plan, (name) => world.env.var(name), home),
      stdin: new Uint8Array(),
    })
    if (started.kind === "not-found") return { kind: "missing", why: `Claude Code is not at ${started.program}` }
    if (started.kind === "denied") return { kind: "missing", why: `Claude Code at ${started.program} may not be run` }
    if (started.kind === "other") return { kind: "missing", why: started.why }
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: plan.hook }
    return { kind: "running", running: runningOver(started.piped, launched, signal) }
  },
  translate,
  ownCall,
  models: (signal) =>
    exchanged(
      world,
      {
        who: "Claude Code",
        command: { program: options.executable, args: MODELS_ARGS, cwd: MODELS_CWD, env: passedOn((name) => world.env.var(name)), stdin: new Uint8Array() },
        asked: [modelsAsked()],
        hear: heardModels,
      },
      signal,
    ),
})
