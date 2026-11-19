import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { NONE, renderGuidance, resumeToken, type Capabilities, type Launch, type LaunchPlan, type LaunchRefusal, type Program } from "../index"
import { FOUR_IMAGES } from "../attachments"
import { MODELS_CWD } from "../models"
import { serverName } from "../server"
import { ownCall } from "./hook"
import { ACP, admitted, CONFIG, hookEnv, launchEnv, mcpServers, passedOn, prepared, toolsAt } from "./launch"
import { chosenModel, MODELS_ARGS, opencodeModels } from "./models"
import type { Answered, Rpc } from "./rpc"
import { conversation } from "./running"
import { fieldsOf, type Fields } from "../fields"
import { translate } from "./translate"

export const OPENCODE = ProgramName.spelled("opencode")

const CAN: Capabilities = { ...NONE, ownApprovalAsks: true, compact: true }

export const CLIENT = { name: "tend", version: "0.1.0" }

export const INITIALIZE = {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: CLIENT,
}

export type OpencodeOptions = { readonly name: ProgramName; readonly executable: string; readonly passes: readonly string[] }

type Opened = { readonly kind: "opened"; readonly conversation: string } | LaunchRefusal

const missing = (why: string): LaunchRefusal => ({ kind: "missing", why })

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
    return { kind: "opened", conversation: token }
  }
  const made = got(who, "open a conversation", await rpc.request("session/new", { cwd: plan.cwd, mcpServers: servers }).answered)
  if (made.kind === "refused") return missing(`${who} would not open a conversation: ${made.why}`)
  if (made.kind !== "got") return made
  const id = made.result.sessionId
  return typeof id === "string" && id !== "" ? { kind: "opened", conversation: id } : missing(`${who} opened a conversation it did not name`)
}

export const opencode = (world: World, options: OpencodeOptions): Program => ({
  name: options.name,
  kind: "opencode",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(plan)
    if (admission.kind !== "admitted") return admission
    const read = (name: string): string | null => world.env.var(name)
    const env = launchEnv(plan, read, options.passes)
    if (env.kind !== "env") return env
    const server = serverName(world.random)
    const written = await prepared(world, plan, server)
    if (written !== null) return written
    const started = await world.processes.pipe({ program: options.executable, args: [ACP], cwd: plan.cwd, env: env.env, stdin: new Uint8Array() })
    if (started.kind === "not-found") return missing(`OpenCode is not at ${started.program}`)
    if (started.kind === "denied") return missing(`OpenCode at ${started.program} may not be run`)
    if (started.kind === "other") return missing(started.why)
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: admission.hook }
    const asking = { world, hook: admission.hook, env: hookEnv(admission.hook, read, options.passes), cwd: plan.cwd }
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
  home: () => null,
  models: (signal) => {
    const passed = passedOn((name) => world.env.var(name), options.passes)
    const chosen = chosenModel(passed.find(([name]) => name === CONFIG)?.[1] ?? null)
    return opencodeModels(world, { program: options.executable, args: MODELS_ARGS, cwd: MODELS_CWD, env: passed, stdin: new Uint8Array() }, chosen, signal)
  },
})
