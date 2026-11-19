import { FileError, type World } from "../../../world/src/index"
import { renderGuidance, type Hook, type LaunchPlan, type LaunchRefusal, type Takes } from "../index"
import { fieldsOf, isFields, type Fields } from "../fields"

export const ACP = "acp"

export const CONFIG = "OPENCODE_CONFIG_CONTENT"

export const GATED_PERMISSIONS = { edit: "ask", bash: "ask", webfetch: "ask", external_directory: "ask" } as const

export const toolsAt = (server: string): string => `\`${server}_<tool>\``

export const TAKES: Takes = { kind: "none" }

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why })

const missing = (why: string): LaunchRefusal => ({ kind: "missing", why })

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`)

const plainFolder = (path: string): boolean => path.startsWith("/") && path !== "/" && !path.split("/").includes("..")

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook }

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null) return invalid("OpenCode is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook")
  if (plan.resume?.kind === "fork") return invalid("OpenCode has no fork before a message: it copies a whole conversation, so a branch is a new conversation")
  if (plan.route.credential.kind !== "own") return invalid(`OpenCode signs in in its own home, so it runs on its own sign-in, not on the ${plan.route.credential.kind === "home" ? "account home" : "key tag"} ${plan.route.credential.name}`)
  if (plan.route.effort !== null) return invalid(`OpenCode takes no effort level over its protocol, so its route names none, not ${plan.route.effort}`)
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (!plan.hook.command.startsWith("/")) return invalid(`Tend's hook is named by absolute path, not ${plan.hook.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap, and a launch clears its folder")
  return { kind: "admitted", hook: plan.hook }
}

export const passedOn = (read: (name: string) => string | null, passes: readonly string[]): readonly (readonly [string, string])[] =>
  passes.flatMap((name): (readonly [string, string])[] => {
    const value = read(name)
    return value === null ? [] : [[name, value]]
  })

export const guidanceFile = (plan: LaunchPlan): string => `${plan.folder}/tend-opencode.md`

export const skillsFolder = (plan: LaunchPlan): string => `${plan.folder}/skills`

export type Layer = { readonly kind: "layer"; readonly layer: Fields } | { readonly kind: "refused"; readonly why: string }

const REFUSING = "so Tend did not replace your configuration"

const strings = (value: unknown): boolean => Array.isArray(value) && value.every((entry) => typeof entry === "string")

export const personsLayer = (raw: string | null): Layer => {
  if (raw === null || raw.trim() === "") return { kind: "layer", layer: {} }
  let read: unknown = null
  try {
    read = JSON.parse(raw)
  } catch {
    return { kind: "refused", why: `the ${CONFIG} OpenCode is given does not read as JSON, ${REFUSING}` }
  }
  if (!isFields(read)) return { kind: "refused", why: `the ${CONFIG} OpenCode is given is not a JSON object, ${REFUSING}` }
  if (read.instructions !== undefined && !strings(read.instructions)) return { kind: "refused", why: `the instructions in the ${CONFIG} OpenCode is given are not a list of strings, ${REFUSING}` }
  if (read.skills !== undefined && !isFields(read.skills)) return { kind: "refused", why: `the skills in the ${CONFIG} OpenCode is given are not an object, ${REFUSING}` }
  if (fieldsOf(read.skills).paths !== undefined && !strings(fieldsOf(read.skills).paths)) return { kind: "refused", why: `the skills.paths in the ${CONFIG} OpenCode is given are not a list of strings, ${REFUSING}` }
  return { kind: "layer", layer: read }
}

const withoutPermissions = (entries: unknown): unknown => {
  if (!isFields(entries)) return entries
  return Object.fromEntries(Object.entries(entries).map(([name, entry]) => {
    if (!isFields(entry)) return [name, entry]
    const { permission: _permission, ...kept } = entry
    return [name, kept]
  }))
}

export const layered = (plan: LaunchPlan, person: Fields): Fields => {
  const instructions = [...((person.instructions ?? []) as readonly string[]), guidanceFile(plan)]
  const skills = fieldsOf(person.skills)
  return {
    ...person,
    instructions,
    ...(plan.route.model === null ? {} : { model: plan.route.model }),
    ...(plan.skills.length === 0 ? {} : { skills: { ...skills, paths: [...((skills.paths ?? []) as readonly string[]), skillsFolder(plan)] } }),
    permission: GATED_PERMISSIONS,
    ...(person.agent === undefined ? {} : { agent: withoutPermissions(person.agent) }),
    ...(person.mode === undefined ? {} : { mode: withoutPermissions(person.mode) }),
  }
}

export type Env = { readonly kind: "env"; readonly env: readonly (readonly [string, string])[] } | LaunchRefusal

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null, passes: readonly string[]): Env => {
  const passed = passedOn(read, passes)
  const person = personsLayer(passed.find(([name]) => name === CONFIG)?.[1] ?? null)
  if (person.kind === "refused") return missing(person.why)
  return { kind: "env", env: [...new Map<string, string>([...passed, [CONFIG, JSON.stringify(layered(plan, person.layer))]]).entries()] }
}

export const hookEnv = (hook: Hook, read: (name: string) => string | null, passes: readonly string[]): readonly (readonly [string, string])[] =>
  [...new Map<string, string>([...passedOn(read, passes), ...Object.entries(hook.env)]).entries()]

export const mcpServers = (plan: LaunchPlan, server: string): readonly Fields[] => [
  { name: server, command: plan.mcp.command, args: [...plan.mcp.args], env: Object.entries(plan.mcp.env).map(([name, value]) => ({ name, value })) },
]

const written = async (world: World, path: string, text: string): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(text))
    return null
  } catch (error) {
    if (error instanceof FileError) return missing(`OpenCode's launch could not write ${path}: ${error.message}`)
    throw error
  }
}

export const prepared = async (world: World, plan: LaunchPlan, server: string): Promise<LaunchRefusal | null> => {
  try {
    await world.files.remove(plan.folder)
    await world.files.createDirAll(plan.folder)
  } catch (error) {
    if (error instanceof FileError) return missing(`the run's folder ${plan.folder} could not be cleared: ${error.message}`)
    throw error
  }
  const guidance = await written(world, guidanceFile(plan), renderGuidance(plan.guidance, toolsAt(server)))
  if (guidance !== null) return guidance
  for (const skill of plan.skills) {
    const refused = await written(world, `${skillsFolder(plan)}/${skill.name}/SKILL.md`, skill.body)
    if (refused !== null) return refused
  }
  return null
}
