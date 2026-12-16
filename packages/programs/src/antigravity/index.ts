import { ProgramName } from "../../../protocol/src/index"
import type { World } from "../../../world/src/index"
import { FOUR_IMAGES } from "../attachments"
import { fieldsOf, textOf, type Fields } from "../fields"
import { NONE, renderGuidance, resumeToken, type Capabilities, type Launch, type LaunchPlan, type LaunchRefusal, type Program } from "../index"
import { missing } from "../launch-refusals"
import type { Answered, Rpc } from "../rpc"
import { ownCall } from "./hook"
import { admitted, hookEnv, launchArgs, launchEnv, mcpServers, prepared, sessionMeta, supportsResume, supportsSystemPromptAppend, toolsAt, versionRefusal } from "./launch"
import { antigravityModels } from "./models"
import { conversation } from "./running"
import { translate } from "./translate"

export const ANTIGRAVITY = ProgramName.spelled("antigravity")

const CAN: Capabilities = { ...NONE, fork: true, ownApprovalAsks: true, compact: true }

export const CLIENT = { name: "tend", version: "0.1.0" }

export const INITIALIZE = {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } },
  clientInfo: CLIENT,
}

export type AntigravityOptions = { readonly name: ProgramName; readonly executable: string; readonly homes: string }

type Opened = { readonly kind: "opened"; readonly conversation: string } | LaunchRefusal

type Got = { readonly kind: "got"; readonly result: Fields } | { readonly kind: "refused"; readonly why: string } | LaunchRefusal

const got = (who: string, doing: string, answered: Answered): Got => {
  if (answered.kind === "gone") return missing(`${who} ended before it would ${doing}`)
  if (answered.kind === "error") return { kind: "refused", why: answered.why }
  return { kind: "got", result: answered.result }
}

export const versionOf = (initialized: Fields): string | null => textOf(fieldsOf(initialized.agentInfo).version)

const optionValueOf = (result: Fields, configId: string): string | null => {
  if (!Array.isArray(result.configOptions)) return null
  const option = result.configOptions.map(fieldsOf).find((entry) => entry.id === configId || entry.category === configId)
  return option === undefined ? null : textOf(option.currentValue)
}

const alignedOption = async (rpc: Rpc, who: string, sessionId: string, result: Fields, configId: string, label: string, wanted: string | null): Promise<Got> => {
  if (wanted === null) return { kind: "got", result }
  const current = optionValueOf(result, configId)
  if (current === wanted) return { kind: "got", result }
  const switched = got(who, `select ${label} ${wanted}`, await rpc.request("session/set_config_option", { sessionId, configId, value: wanted }).answered)
  if (switched.kind === "refused") return missing(`${who} could not use ${label} ${wanted}: ${switched.why}`)
  return switched
}

const alignedRoute = async (rpc: Rpc, who: string, sessionId: string, result: Fields, plan: LaunchPlan): Promise<Opened> => {
  const afterModel = await alignedOption(rpc, who, sessionId, result, "model", "model", plan.route.model)
  if (afterModel.kind !== "got") return afterModel.kind === "refused" ? missing(afterModel.why) : afterModel
  const afterEffort = await alignedOption(rpc, who, sessionId, afterModel.result, "thought_level", "effort", plan.route.effort)
  if (afterEffort.kind !== "got") return afterEffort.kind === "refused" ? missing(afterEffort.why) : afterEffort
  return { kind: "opened", conversation: sessionId }
}

const opened = async (rpc: Rpc, plan: LaunchPlan, server: string): Promise<Opened> => {
  const hello = got("Antigravity", "start", await rpc.request("initialize", INITIALIZE).answered)
  if (hello.kind === "refused") return missing(`Antigravity would not start: ${hello.why}`)
  if (hello.kind !== "got") return hello
  const version = versionOf(hello.result)
  const tooOld = versionRefusal(version)
  if (tooOld !== null) return tooOld
  const who = version === null ? "Antigravity" : `Antigravity ${version}`
  if (!supportsSystemPromptAppend(hello.result)) return missing(`${who} cannot receive Tend’s guidance. Update the Antigravity CLI and try again.`)
  const servers = mcpServers(plan, server)
  const _meta = sessionMeta(plan, server)

  if (plan.resume?.kind === "continue") {
    const token = plan.resume.token
    const method = supportsResume(hello.result) ? "session/resume" : "session/load"
    const resumed = got(who, `reopen its conversation ${token}`, await rpc.request(method, { sessionId: token, cwd: plan.cwd, mcpServers: servers, _meta }).answered)
    if (resumed.kind === "refused") return missing(`${who} could not reopen its conversation ${token}: ${resumed.why}`)
    if (resumed.kind !== "got") return resumed
    return alignedRoute(rpc, who, token, resumed.result, plan)
  }

  if (plan.resume?.kind === "fork") {
    const token = plan.resume.token
    const forked = got(who, `fork its conversation ${token}`, await rpc.request("session/fork", { sessionId: token, cwd: plan.cwd, mcpServers: servers, _meta }).answered)
    if (forked.kind === "refused") return missing(`${who} could not fork its conversation ${token}: ${forked.why}`)
    if (forked.kind !== "got") return forked
    const id = textOf(forked.result.sessionId)
    if (id === null) return missing(`${who} forked a conversation it did not name`)
    return alignedRoute(rpc, who, id, forked.result, plan)
  }

  const made = got(who, "open a conversation", await rpc.request("session/new", { cwd: plan.cwd, mcpServers: servers, _meta }).answered)
  if (made.kind === "refused") return missing(`${who} would not open a conversation: ${made.why}`)
  if (made.kind !== "got") return made
  const id = textOf(made.result.sessionId)
  if (id === null) return missing(`${who} opened a conversation it did not name`)
  return alignedRoute(rpc, who, id, made.result, plan)
}

export const antigravity = (world: World, options: AntigravityOptions): Program => ({
  name: options.name,
  kind: "antigravity",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(plan)
    if (admission.kind !== "admitted") return admission
    const daemon = world.env.vars()
    const written = await prepared(world, plan, options.homes)
    if (written !== null) return written
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan),
      cwd: plan.cwd,
      env: launchEnv(plan, daemon),
      stdin: new Uint8Array(),
    })
    if (started.kind === "not-found") return missing(`Antigravity is not at ${started.program}`)
    if (started.kind === "denied") return missing(`Antigravity at ${started.program} may not be run`)
    if (started.kind === "other") return missing(started.why)
    const server = plan.server
    const at = toolsAt(server)
    const launched = { guidance: renderGuidance(plan.guidance, at), toolsAt: at, mcp: plan.mcp, hook: admission.hook }
    const asking = { world, hook: admission.hook, env: hookEnv(admission.hook, daemon), cwd: plan.cwd, runFolder: plan.folder, server }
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
  ownCall: (tool, input) => ownCall(tool, input),
  models: (signal) => antigravityModels(world, options.executable, signal),
})
