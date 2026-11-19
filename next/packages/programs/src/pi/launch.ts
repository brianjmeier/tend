import { FileError, type World } from "../../../world/src/index"
import { gated, renderGuidance, type Capabilities, type HomeKind, type Hook, type LaunchPlan, type LaunchRefusal, type McpServer, type Takes } from "../index"
import { prepareHome } from "../home"
import { LAST_REPLY_KEY } from "./pace"
import { GATE_SAYS } from "./translate"

export const HOME: HomeKind = {
  variable: "PI_CODING_AGENT_DIR",
  under: ".pi/agent",
  shared: { kind: "all-except", names: ["auth.json", "sessions"] },
  signIn: null,
  signedIn: { file: "auth.json", elsewhere: null },
}

export const TAKES: Takes = { kind: "tag" }

export const TAG_VARIABLE = "LITELLM_KEY_TAG"

export const ADD_ON = "tend.ts"

export const ADD_ON_PATIENCE_MS = 150_000

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``

export type Prepared = {
  readonly kind: "prepared"
  readonly addOn: string
  readonly skills: readonly string[]
  readonly conversation: string
  readonly home: readonly (readonly [string, string])[]
}

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why })

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`)

const plainFolder = (path: string): boolean => path.startsWith("/") && path !== "/" && !path.split("/").includes("..")

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook }

export const admitted = (can: Capabilities, plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null || !gated(can)) return invalid("Pi's own commands wait on Tend's gate through the add-on, so every launch takes a hook")
  if (plan.resume?.kind === "fork" && !can.fork) return invalid("Pi here does not fork")
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (!plan.hook.command.startsWith("/")) return invalid(`Tend's hook is named by absolute path, not ${plan.hook.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap, and a launch clears its folder")
  return { kind: "admitted", hook: plan.hook }
}

const ADD_ON_BODY = `
export default function (pi) {
  const env = Object.fromEntries(MCP.env.map((key) => [key, process.env[key] ?? ""]))
  pi.registerMcpServer(SERVER, { command: MCP.command, args: MCP.args, env, exposure: "direct" })
  pi.on("tool_call", async (event, ctx) => {
    if (String(event.toolName).startsWith(OWN_TOOLS)) return undefined
    return judged({ tool: event.toolName, input: event.input, cwd: ctx.cwd })
  })
  let responseStartedAt = null
  pi.on("message_start", (event) => {
    if (event.message?.role === "assistant") responseStartedAt = Date.now()
  })
  pi.on("message_end", (event, ctx) => {
    if (event.message?.role !== "assistant" || responseStartedAt === null) return
    const reply = finishedReply(event.message, responseStartedAt, Date.now())
    responseStartedAt = null
    if (reply !== null) ctx.ui.setStatus(LAST_REPLY_KEY, JSON.stringify(reply))
  })
}

const finishedReply = (message, responseStartedAt, endedAt) => {
  if (message.stopReason === "aborted" || message.stopReason === "error") return null
  const output = message.usage?.output
  if (typeof output !== "number" || !Number.isSafeInteger(output)) return null
  return { outputTokens: output, responseStartedAt, endedAt }
}

const blocked = (why) => ({ block: true, reason: \`\${GATE_SAYS} could not be asked, so the call was blocked: \${why}\` })

const answerIn = (code, said, complained) => {
  if (code === 0 && said.trim() === "") return undefined
  try {
    const answer = JSON.parse(said)
    if (answer?.block === true && typeof answer.reason === "string") return { block: true, reason: answer.reason }
  } catch {}
  return blocked(complained.trim() || \`the hook exited \${code} and said nothing Tend reads\`)
}

const judged = (question) => new Promise((answer) => {
  let said = ""
  let complained = ""
  let settled = false
  let child = null
  const settle = (decision) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    answer(decision)
  }
  const timer = setTimeout(() => {
    child?.kill("SIGKILL")
    settle(blocked(\`the gate did not answer within \${PATIENCE_MS / 1000} s\`))
  }, PATIENCE_MS)
  try {
    child = spawn(HOOK.command, HOOK.args, { stdio: ["pipe", "pipe", "pipe"] })
    child.stdout.on("data", (chunk) => { said += chunk })
    child.stderr.on("data", (chunk) => { complained += chunk })
    child.stdin.on("error", () => {})
    child.on("error", (error) => settle(blocked(error.message)))
    child.on("close", (code) => settle(answerIn(code, said, complained)))
    child.stdin.end(JSON.stringify(question))
  } catch (error) {
    settle(blocked(String(error)))
  }
})
`

export const addOn = (server: string, mcp: McpServer, hook: Hook, patienceMs: number): string => {
  const reach = { command: mcp.command, args: mcp.args, env: Object.keys(mcp.env) }
  return [
    `import { spawn } from "node:child_process"`,
    "",
    `const SERVER = ${JSON.stringify(server)}`,
    `const MCP = ${JSON.stringify(reach)}`,
    `const HOOK = ${JSON.stringify({ command: hook.command, args: hook.args })}`,
    `const OWN_TOOLS = ${JSON.stringify(`mcp__${server}__`)}`,
    `const GATE_SAYS = ${JSON.stringify(GATE_SAYS)}`,
    `const PATIENCE_MS = ${JSON.stringify(patienceMs)}`,
    `const LAST_REPLY_KEY = ${JSON.stringify(LAST_REPLY_KEY)}`,
    ADD_ON_BODY,
  ].join("\n")
}

const missing = (why: string): LaunchRefusal => ({ kind: "missing", why })

const written = async (world: World, path: string, text: string): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(text))
    return null
  } catch (error) {
    if (error instanceof FileError) return missing(`Pi's launch could not write ${path}: ${error.message}`)
    throw error
  }
}

const cleared = async (world: World, folder: string): Promise<LaunchRefusal | null> => {
  try {
    await world.files.remove(folder)
    await world.files.createDirAll(folder)
    return null
  } catch (error) {
    if (error instanceof FileError) return missing(`the run's folder ${folder} could not be cleared: ${error.message}`)
    throw error
  }
}

export const prepare = async (world: World, plan: LaunchPlan, hook: Hook, server: string, homes: string): Promise<Prepared | LaunchRefusal> => {
  const home = await prepareHome(HOME, plan.route.program, plan.route.credential, homes, world)
  if (home.kind === "missing" || home.kind === "invalid") return home
  const fresh = await cleared(world, plan.folder)
  if (fresh !== null) return fresh
  const extension = `${plan.folder}/${ADD_ON}`
  const wrote = await written(world, extension, addOn(server, plan.mcp, hook, ADD_ON_PATIENCE_MS))
  if (wrote !== null) return wrote
  const skills: string[] = []
  for (const skill of plan.skills) {
    const folder = `${plan.folder}/skills/${skill.name}`
    const failed = await written(world, `${folder}/SKILL.md`, skill.body)
    if (failed !== null) return failed
    skills.push(folder)
  }
  const conversation = plan.resume?.kind === "continue" ? plan.resume.token : world.ids.mint()
  return { kind: "prepared", addOn: extension, skills, conversation, home: home.kind === "home" ? [[home.home.variable, home.home.path]] : [] }
}

export const launchArgs = (plan: LaunchPlan, server: string, prepared: Prepared): readonly string[] => [
  "--mode",
  "rpc",
  "--append-system-prompt",
  renderGuidance(plan.guidance, toolsAt(server)),
  "--extension",
  prepared.addOn,
  ...prepared.skills.flatMap((folder) => ["--skill", folder]),
  ...(plan.route.model === null ? [] : ["--model", plan.route.model]),
  ...(plan.route.effort === null ? [] : ["--thinking", plan.route.effort]),
  ...(plan.resume?.kind === "fork" ? ["--fork", plan.resume.token] : []),
  "--session-id",
  prepared.conversation,
]

export const passedOn = (read: (name: string) => string | null, passes: readonly string[]): readonly (readonly [string, string])[] =>
  passes
    .filter((name) => name !== TAG_VARIABLE)
    .flatMap((name): (readonly [string, string])[] => {
      const value = read(name)
      return value === null ? [] : [[name, value]]
    })

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null, passes: readonly string[], prepared: Prepared): readonly (readonly [string, string])[] => {
  const tag: readonly (readonly [string, string])[] = plan.route.credential.kind === "tag" ? [[TAG_VARIABLE, plan.route.credential.name]] : []
  const kept = passedOn(read, passes)
  return [...new Map<string, string>([...kept, ...Object.entries(plan.mcp.env), ...Object.entries(plan.hook?.env ?? {}), ...tag, ...prepared.home]).entries()]
}
