import { FileError, type World } from "../../../world/src/index"
import { gated, renderGuidance, type Capabilities, type HomeKind, type LaunchPlan, type LaunchRefusal, type McpServer } from "../index"
import { prepareHome } from "../home"

export const HOME: HomeKind = {
  variable: "PI_CODING_AGENT_DIR",
  under: ".pi/agent",
  shared: { kind: "all-except", names: ["auth.json", "sessions"] },
  signIn: null,
}

export const TAG_VARIABLE = "LITELLM_KEY_TAG"

export const ADD_ON = "tend.ts"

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

export const refusal = (can: Capabilities, plan: LaunchPlan): LaunchRefusal | null => {
  if ((plan.hook !== null) !== gated(can)) return invalid("Pi runs ungated until Tend's Pi extension holds its commands on the gate, so a launch takes no hook")
  if (plan.resume?.kind === "fork" && !can.fork) return invalid("Pi here does not fork")
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap, and a launch clears its folder")
  return null
}

export const addOn = (server: string, mcp: McpServer): string => {
  const reach = { command: mcp.command, args: mcp.args, env: Object.keys(mcp.env) }
  return [
    `const SERVER = ${JSON.stringify(server)}`,
    `const MCP = ${JSON.stringify(reach)}`,
    "",
    "export default function (pi) {",
    "  const env = Object.fromEntries(MCP.env.map((key) => [key, process.env[key] ?? \"\"]))",
    "  pi.registerMcpServer(SERVER, { command: MCP.command, args: MCP.args, env, exposure: \"direct\" })",
    "}",
    "",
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

export const prepare = async (world: World, plan: LaunchPlan, server: string, homes: string): Promise<Prepared | LaunchRefusal> => {
  const home = await prepareHome(HOME, plan.route.credential, homes, world)
  if (home.kind === "missing" || home.kind === "invalid") return home
  const fresh = await cleared(world, plan.folder)
  if (fresh !== null) return fresh
  const extension = `${plan.folder}/${ADD_ON}`
  const wrote = await written(world, extension, addOn(server, plan.mcp))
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

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null, passes: readonly string[], prepared: Prepared): readonly (readonly [string, string])[] => {
  const tag: readonly (readonly [string, string])[] = plan.route.credential.kind === "tag" ? [[TAG_VARIABLE, plan.route.credential.name]] : []
  const kept = passes
    .filter((name) => name !== TAG_VARIABLE)
    .flatMap((name): (readonly [string, string])[] => {
      const value = read(name)
      return value === null ? [] : [[name, value]]
    })
  return [...new Map<string, string>([...kept, ...Object.entries(plan.mcp.env), ...tag, ...prepared.home]).entries()]
}
