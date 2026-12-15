import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, resumeToken, type Capabilities, type Launch, type LaunchPlan, type LaunchRefusal, type Program } from "../index"
import { FOUR_IMAGES } from "../attachments"
import { onDaemon } from "../environment"
import { ownCall } from "./hook"
import { ACP, admitted, CONFIG, hookEnv, launchEnv, mcpServers, prepared, toolsAt } from "./launch"
import { chosenModel, opencodeModels } from "./models"
import type { Answered, Rpc } from "../rpc"
import { conversation } from "./running"
import { fieldsOf, type Fields } from "../fields"
import { translate } from "./translate"
import { generationOf, UNKNOWN, VERSION_ARGS } from "./generation"
import { missing } from "../launch-refusals"

export const OPENCODE = ProgramName.spelled("opencode")

const CAN: Capabilities = { ...NONE, ownApprovalAsks: true, compact: true }

export const CLIENT = { name: "tend", version: "0.1.0" }

export const INITIALIZE = {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, session: { compaction: {} } },
  clientInfo: CLIENT,
}

export type OpencodeOptions = { readonly name: ProgramName; readonly executable: string }

type Opened = { readonly kind: "opened"; readonly conversation: string } | LaunchRefusal

type Got = { readonly kind: "got"; readonly result: Fields } | { readonly kind: "refused"; readonly why: string } | LaunchRefusal

const got = (who: string, doing: string, answered: Answered): Got => {
  if (answered.kind === "gone") return missing(`${who} ended before it would ${doing}`)
  if (answered.kind === "error") return { kind: "refused", why: answered.why }
  return { kind: "got", result: answered.result }
}

export const versionOf = (initialized: Fields): string | null => {
  const version = fieldsOf(initialized.agentInfo).version
  return typeof version === "string" && version !== "" ? version : null
}

const modelOptionOf = (result: Fields): string | null => {
  if (!Array.isArray(result.configOptions)) return null
  const option = result.configOptions.map(fieldsOf).find((entry) => entry.id === "model")
  return option !== undefined && typeof option.currentValue === "string" ? option.currentValue : null
}

const alignedModel = async (rpc: Rpc, who: string, conversation: string, result: Fields, wanted: string | null): Promise<Opened> => {
  if (wanted === null) return { kind: "opened", conversation }
  const current = modelOptionOf(result)
  if (current === null || current === wanted) return { kind: "opened", conversation }
  const switched = got(who, `select model ${wanted}`, await rpc.request("session/set_config_option", { sessionId: conversation, configId: "model", value: wanted }).answered)
  if (switched.kind === "refused") return missing(`${who} could not use model ${wanted}: ${switched.why}`)
  if (switched.kind !== "got") return switched
  return { kind: "opened", conversation }
}

const opened = async (rpc: Rpc, plan: LaunchPlan, server: string): Promise<Opened> => {
  const hello = got("OpenCode", "start", await rpc.request("initialize", INITIALIZE).answered)
  if (hello.kind === "refused") return missing(`OpenCode would not start: ${hello.why}`)
  if (hello.kind !== "got") return hello
  const version = versionOf(hello.result)
  const who = version === null ? "OpenCode" : `OpenCode ${version}`
  const servers = mcpServers(plan, server)
  if (plan.resume?.kind === "continue") {
    const token = plan.resume.token
    const loaded = got(who, `reopen its conversation ${token}`, await rpc.request("session/load", { sessionId: token, cwd: plan.cwd, mcpServers: servers }).answered)
    if (loaded.kind === "refused") return missing(`${who} could not reopen its conversation ${token}: ${loaded.why}`)
    if (loaded.kind !== "got") return loaded
    return alignedModel(rpc, who, token, loaded.result, plan.route.model)
  }
  const made = got(who, "open a conversation", await rpc.request("session/new", { cwd: plan.cwd, mcpServers: servers }).answered)
  if (made.kind === "refused") return missing(`${who} would not open a conversation: ${made.why}`)
  if (made.kind !== "got") return made
  const id = made.result.sessionId
  if (typeof id !== "string" || id === "") return missing(`${who} opened a conversation it did not name`)
  return alignedModel(rpc, who, id, made.result, plan.route.model)
}

export const opencode = (world: World, options: OpencodeOptions): Program => ({
  name: options.name,
  kind: "opencode",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(plan)
    if (admission.kind !== "admitted") return admission
    const daemon = world.env.vars()
    let generation = UNKNOWN
    if (plan.withoutMcp.length > 0) {
      const version = await world.processes.run({ program: options.executable, args: VERSION_ARGS, cwd: plan.cwd, env: onDaemon(daemon), stdin: new Uint8Array() }, signal)
      if (version.exit.kind === "code" && version.exit.code === 0) generation = generationOf(new TextDecoder().decode(version.stdout))
      if (generation.major === null) return missing("OpenCode did not identify its version. Tend could not turn off its duplicate MCP connection.")
    }
    const env = launchEnv(plan, daemon, generation)
    if (env.kind !== "env") return env
    const server = plan.server
    const written = await prepared(world, plan, server)
    if (written !== null) return written
    const started = await world.processes.pipe({ program: options.executable, args: [ACP], cwd: plan.cwd, env: env.env, stdin: new Uint8Array() })
    if (started.kind === "not-found") return missing(`OpenCode is not at ${started.program}`)
    if (started.kind === "denied") return missing(`OpenCode at ${started.program} may not be run`)
    if (started.kind === "other") return missing(started.why)
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: admission.hook }
    const asking = { world, hook: admission.hook, env: hookEnv(admission.hook, daemon), cwd: plan.cwd, runFolder: plan.folder }
    const talk = conversation(started.piped, launched, asking, signal)
    const named = await opened(talk.rpc, plan, server)
    if (named.kind !== "opened") {
      talk.end()
      return named
    }
    const running = talk.running(named.conversation)
    talk.opened(resumeToken(named.conversation))
    return { kind: "running", running }
  },
  translate,
  ownCall,
  models: (signal) => {
    const daemon = world.env.vars()
    return opencodeModels(world, options.executable, onDaemon(daemon), chosenModel(daemon[CONFIG] ?? null), signal)
  },
})
