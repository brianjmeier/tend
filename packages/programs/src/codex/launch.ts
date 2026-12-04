import { FileError, type World } from "../../../world/src/index"
import { renderGuidance, type HomeKind, type Hook, type LaunchPlan, type LaunchRefusal, type Takes } from "../index"
import type { Home } from "../home"
import { onDaemon, type Daemon, type Vars } from "../environment"
import { invalid, missing, placesRefusal } from "../launch-refusals"

export const HOME: HomeKind = {
  variable: "CODEX_HOME",
  under: ".codex",
  unshared: [
    "auth.json", "models_cache.json", "installation_id", "version.json", "*.sqlite*", "sqlite", "*codex-global-state*",
    "session_index.jsonl*", "app-server-*", ".app-server-*", "ipc", "thread-writer-locks", "shell_snapshots", "cache", "log", "tmp", ".tmp",
  ],
  threads: ["sessions", "archived_sessions"],
  merged: null,
  signIn: { login: ["login", "--device-auth"], device: true },
  signedIn: { file: "auth.json", elsewhere: null },
}

export const TAKES: Takes = { kind: "home", home: HOME }

export const APP_SERVER = "app-server"

export const GATED = { approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "read-only" } as const

export const GUARD = { approval_policy: "on-request", approvals_reviewer: "user", sandbox_mode: "read-only" } as const

export const looser = (config: { readonly [key: string]: unknown }): string | null => {
  const loose = Object.entries(GUARD).filter(([key, wanted]) => config[key] !== wanted)
  return loose.length === 0 ? null : loose.map(([key, wanted]) => `${key} is ${JSON.stringify(config[key] ?? null)}, not ${JSON.stringify(wanted)}`).join("; ")
}

export const CONFIG_CWD = "."

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook }

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null) return invalid("Codex is gated by its own asks, which Tend's hook answers, so every launch takes a hook")
  if (plan.resume?.kind === "fork") return invalid("Codex has no fork in Tend yet: a branch is a new conversation")
  if (plan.route.credential.kind === "tag") return invalid(`Codex runs on an account home or its own sign-in, not on the key tag ${plan.route.credential.name}`)
  return placesRefusal(plan, plan.hook) ?? { kind: "admitted", hook: plan.hook }
}

export const launchArgs = (plan: LaunchPlan, server: string): readonly string[] => {
  const key = `mcp_servers.${server}`
  const reach: readonly (readonly [string, unknown])[] = [["command", plan.mcp.command], ["args", plan.mcp.args], ["env_vars", Object.keys(plan.mcp.env)]]
  const guard = Object.entries(GUARD).flatMap(([field, value]) => ["-c", `${field}=${JSON.stringify(value)}`])
  return [APP_SERVER, ...reach.flatMap(([field, value]) => ["-c", `${key}.${field}=${JSON.stringify(value)}`]), ...guard]
}

const homeOf = (home: Home | null): Vars => (home === null ? [] : [[home.variable, home.path]])

export const launchEnv = (plan: LaunchPlan, daemon: Daemon, home: Home | null): Vars => onDaemon(daemon, homeOf(home), Object.entries(plan.mcp.env))

export const hookEnv = (hook: Hook, daemon: Daemon): Vars => onDaemon(daemon, Object.entries(hook.env))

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
  const params = plan.route.model === null ? { ...GATED, developerInstructions } : { ...GATED, developerInstructions, model: plan.route.model }
  return plan.resume?.kind === "continue" ? { method: "thread/resume", params: { threadId: plan.resume.token, ...params } } : { method: "thread/start", params }
}

export const turnFacts = (plan: LaunchPlan): { readonly [key: string]: unknown } => ({
  ...(plan.route.model === null ? {} : { model: plan.route.model }),
  ...(plan.route.effort === null ? {} : { effort: plan.route.effort }),
})
