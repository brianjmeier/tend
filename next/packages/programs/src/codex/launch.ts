import { FileError, type World } from "../../../world/src/index"
import { renderGuidance, type HomeKind, type Hook, type LaunchPlan, type LaunchRefusal, type Takes } from "../index"
import type { Home } from "../home"

export const HOME: HomeKind = {
  variable: "CODEX_HOME",
  under: ".codex",
  shared: { kind: "only", names: ["config.toml", "skills", "sessions", "archived_sessions"] },
  signIn: null,
  signedIn: { file: "auth.json", elsewhere: null },
}

export const TAKES: Takes = { kind: "home", home: HOME }

export const APP_SERVER = "app-server"

export const GATED = ["-c", 'approval_policy="untrusted"', "-c", 'sandbox_mode="read-only"'] as const

export const CONFIG_CWD = "."

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why })

const missing = (why: string): LaunchRefusal => ({ kind: "missing", why })

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`)

const plainFolder = (path: string): boolean => path.startsWith("/") && path !== "/" && !path.split("/").includes("..")

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook }

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null) return invalid("Codex is gated by its own asks, which Tend's hook answers, so every launch takes a hook")
  if (plan.resume?.kind === "fork") return invalid("Codex has no fork in Tend yet: a branch is a new conversation")
  if (plan.route.credential.kind === "tag") return invalid(`Codex runs on an account home or its own sign-in, not on the key tag ${plan.route.credential.name}`)
  if (!plan.mcp.command.startsWith("/")) return invalid(`Tend's MCP server is named by absolute path, not ${plan.mcp.command}`)
  if (!plan.hook.command.startsWith("/")) return invalid(`Tend's hook is named by absolute path, not ${plan.hook.command}`)
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd)) return invalid("the run's folder and the working folder are absolute paths free of `..`")
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) return invalid("the run's folder and the working folder overlap, and a launch clears its folder")
  return { kind: "admitted", hook: plan.hook }
}

export const launchArgs = (plan: LaunchPlan, server: string): readonly string[] => {
  const key = `mcp_servers.${server}`
  const reach: readonly (readonly [string, unknown])[] = [["command", plan.mcp.command], ["args", plan.mcp.args], ["env_vars", Object.keys(plan.mcp.env)]]
  return [APP_SERVER, ...reach.flatMap(([field, value]) => ["-c", `${key}.${field}=${JSON.stringify(value)}`]), ...GATED]
}

export const passedOn = (read: (name: string) => string | null, passes: readonly string[]): readonly (readonly [string, string])[] =>
  passes.flatMap((name): (readonly [string, string])[] => {
    const value = read(name)
    return value === null ? [] : [[name, value]]
  })

const homeOf = (home: Home | null): readonly (readonly [string, string])[] => (home === null ? [] : [[home.variable, home.path]])

export const launchEnv = (plan: LaunchPlan, read: (name: string) => string | null, passes: readonly string[], home: Home | null): readonly (readonly [string, string])[] =>
  [...new Map<string, string>([...passedOn(read, passes), ...Object.entries(plan.mcp.env), ...homeOf(home)]).entries()]

export const hookEnv = (hook: Hook, read: (name: string) => string | null, passes: readonly string[]): readonly (readonly [string, string])[] =>
  [...new Map<string, string>([...passedOn(read, passes), ...Object.entries(hook.env)]).entries()]

export const skillsFolder = (plan: LaunchPlan): string => `${plan.folder}/skills`

export const prepared = async (world: World, plan: LaunchPlan): Promise<LaunchRefusal | null> => {
  try {
    await world.files.remove(plan.folder)
    await world.files.createDirAll(plan.folder)
  } catch (error) {
    if (error instanceof FileError) return missing(`the run's folder ${plan.folder} could not be cleared: ${error.message}`)
    throw error
  }
  for (const skill of plan.skills) {
    const path = `${skillsFolder(plan)}/${skill.name}/SKILL.md`
    try {
      await world.files.writeAtomic(path, new TextEncoder().encode(skill.body))
    } catch (error) {
      if (error instanceof FileError) return missing(`Codex's launch could not write ${path}: ${error.message}`)
      throw error
    }
  }
  return null
}

export const instructions = (plan: LaunchPlan, server: string, configured: string | null): string => {
  const guidance = renderGuidance(plan.guidance, toolsAt(server))
  return configured === null || configured.trim() === "" ? guidance : `${configured}\n\n${guidance}`
}

export type ThreadAsk = { readonly method: "thread/start" | "thread/resume"; readonly params: { readonly [key: string]: unknown } }

export const threadAsk = (plan: LaunchPlan, developerInstructions: string): ThreadAsk => {
  const params = plan.route.model === null ? { developerInstructions } : { developerInstructions, model: plan.route.model }
  return plan.resume?.kind === "continue" ? { method: "thread/resume", params: { threadId: plan.resume.token, ...params } } : { method: "thread/start", params }
}

export const turnFacts = (plan: LaunchPlan): { readonly [key: string]: unknown } => ({
  ...(plan.route.model === null ? {} : { model: plan.route.model }),
  ...(plan.route.effort === null ? {} : { effort: plan.route.effort }),
})
