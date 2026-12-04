import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, type Capabilities, type Launch, type LaunchPlan, type LaunchRefusal, type Program } from "../index"
import { CODEX_LIMITS } from "../attachments"
import { prepareHome } from "../home"
import { MODELS_CWD } from "../models"
import { serverName } from "../server"
import { onDaemon } from "../environment"
import { ownCall } from "./hook"
import { admitted, APP_SERVER, CONFIG_CWD, HOME, hookEnv, instructions, launchArgs, launchEnv, looser, prepared, skillsFolder, threadAsk, toolsAt, turnFacts } from "./launch"
import { CLIENT, codexModels } from "./models"
import type { Answered, Rpc } from "../rpc"
import { conversation } from "./running"
import { fieldsOf, type Fields } from "../fields"
import { translate } from "./translate"
import { missing } from "../launch-refusals"

export const CODEX = ProgramName.spelled("codex")

const CAN: Capabilities = { ...NONE, steer: true, ownApprovalAsks: true, compact: true }

export type CodexOptions = { readonly name: ProgramName; readonly executable: string; readonly homes: string }

type Opened = { readonly kind: "thread"; readonly thread: string } | LaunchRefusal

type Got = { readonly kind: "got"; readonly result: Fields } | { readonly kind: "refused"; readonly why: string } | LaunchRefusal

const got = (who: string, doing: string, answered: Answered): Got => {
  if (answered.kind === "gone") return missing(`${who} ended before it would ${doing}`)
  if (answered.kind === "error") return { kind: "refused", why: answered.why }
  return { kind: "got", result: answered.result }
}

const VERSION = /^[^/\s]+\/(\S+)/

export const versionOf = (initialized: Fields): string | null => {
  const agent = initialized.userAgent
  return typeof agent === "string" ? (VERSION.exec(agent)?.[1] ?? null) : null
}

const opened = async (rpc: Rpc, plan: LaunchPlan, server: string): Promise<Opened> => {
  const hello = got("Codex", "start", await rpc.request("initialize", { clientInfo: CLIENT, capabilities: {} }).answered)
  if (hello.kind === "refused") return missing(`Codex would not start: ${hello.why}`)
  if (hello.kind !== "got") return hello
  const version = versionOf(hello.result)
  const who = version === null ? "Codex" : `Codex ${version}`
  if (!(await rpc.notify("initialized", null))) return missing(`${who} ended before it would start`)
  if (plan.skills.length > 0) {
    const took = got(who, "take Tend's skills", await rpc.request("skills/extraRoots/set", { extraRoots: [skillsFolder(plan)] }).answered)
    if (took.kind === "refused") return missing(`${who} would not take Tend's skills: ${took.why}`)
    if (took.kind !== "got") return took
  }
  const config = got(who, "read its configuration", await rpc.request("config/read", { cwd: CONFIG_CWD }).answered)
  if (config.kind === "refused") return missing(`${who} could not read its configuration, so Tend did not start a thread that would replace your developer instructions: ${config.why}`)
  if (config.kind !== "got") return config
  const configuration = fieldsOf(config.result.config)
  const loose = looser(configuration)
  if (loose !== null) return missing(`${who} runs looser than Tend's gate, so Tend did not start it: ${loose}`)
  const configured = configuration.developer_instructions
  const ask = threadAsk(plan, instructions(plan, server, typeof configured === "string" ? configured : null))
  const resuming = plan.resume?.kind === "continue" ? plan.resume.token : null
  const thread = got(who, resuming === null ? "open a conversation" : `resume its thread ${resuming}`, await rpc.request(ask.method, ask.params).answered)
  if (thread.kind === "refused") return missing(resuming === null ? `${who} would not open a conversation: ${thread.why}` : `${who} could not resume its thread ${resuming}: ${thread.why}`)
  if (thread.kind !== "got") return thread
  const id = fieldsOf(thread.result.thread).id
  return typeof id === "string" && id !== "" ? { kind: "thread", thread: id } : missing(`${who} opened a conversation it did not name`)
}

export const codex = (world: World, options: CodexOptions): Program => ({
  name: options.name,
  kind: "codex",
  can: () => CAN,
  limits: () => CODEX_LIMITS,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(plan)
    if (admission.kind !== "admitted") return admission
    const home = await prepareHome(HOME, plan.route.program, plan.route.credential, options.homes, world)
    if (home.kind === "missing" || home.kind === "invalid") return home
    const written = await prepared(world, plan)
    if (written !== null) return written
    const daemon = world.env.vars()
    const server = serverName(world.random)
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan, server),
      cwd: plan.cwd,
      env: launchEnv(plan, daemon, home.kind === "home" ? home.home : null),
      stdin: new Uint8Array(),
    })
    if (started.kind === "not-found") return missing(`Codex is not at ${started.program}`)
    if (started.kind === "denied") return missing(`Codex at ${started.program} may not be run`)
    if (started.kind === "other") return missing(started.why)
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: admission.hook }
    const asking = { world, hook: admission.hook, env: hookEnv(admission.hook, daemon), cwd: plan.cwd }
    const talk = conversation(started.piped, launched, asking, signal)
    const thread = await opened(talk.rpc, plan, server)
    if (thread.kind !== "thread") {
      talk.end()
      return thread
    }
    return { kind: "running", running: talk.running(thread.thread, turnFacts(plan)) }
  },
  translate,
  ownCall,
  models: (signal) =>
    codexModels(world, { program: options.executable, args: [APP_SERVER], cwd: MODELS_CWD, env: onDaemon(world.env.vars()), stdin: new Uint8Array() }, signal),
})
