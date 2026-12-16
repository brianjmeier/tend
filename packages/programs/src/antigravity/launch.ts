import { FileError, type World } from "../../../world/src/index"
import { onDaemon, type Daemon, type Vars } from "../environment"
import { fieldsOf, isFields, type Fields } from "../fields"
import { renderGuidance, type Hook, type LaunchPlan, type LaunchRefusal, type Takes } from "../index"
import { invalid, missing, placesRefusal } from "../launch-refusals"
import { userGeminiHome } from "./mcp"

export const ACP = "acp"

export const DISABLE_TELEMETRY = "--disable-telemetry"

export const GEMINI_DIR_FLAG = "--gemini-dir"

export const MIN_VERSION = [1, 5, 1] as const

export const GATED_ASK = [
  "read_file(*)",
  "write_file(*)",
  "read_url(*)",
  "execute_url(*)",
  "command(*)",
  "mcp(*)",
] as const

export const toolsAt = (server: string): string => `\`mcp_${server}_<tool>\``

export const TAKES: Takes = { kind: "none" }

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook }

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null) return invalid("Antigravity is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook")
  if (plan.route.credential.kind !== "own") {
    const kind = plan.route.credential.kind === "home" ? "account home" : "key tag"
    return invalid(`Antigravity signs in in its own keyring, so it runs on its own sign-in, not on the ${kind} ${plan.route.credential.name}`)
  }
  return placesRefusal(plan, plan.hook) ?? { kind: "admitted", hook: plan.hook }
}

export const geminiDir = (plan: LaunchPlan): string => `${plan.folder}/gemini`

export const skillsFolder = (plan: LaunchPlan): string => `${plan.folder}/skills`

export const appDataDir = (homes: string): string => `${homes}/antigravity/app-data`

export const launchArgs = (plan: LaunchPlan): readonly string[] => [ACP, DISABLE_TELEMETRY, GEMINI_DIR_FLAG, geminiDir(plan)]

export const launchEnv = (plan: LaunchPlan, daemon: Daemon): Vars =>
  onDaemon(daemon, [
    ["GEMINI_HOME", geminiDir(plan)],
    ["AGY_CLI_DISABLE_AUTO_UPDATE", "true"],
  ])

export const hookEnv = (hook: Hook, daemon: Daemon): Vars => onDaemon(daemon, Object.entries(hook.env))

export const mcpServers = (plan: LaunchPlan, server: string): readonly Fields[] => [
  {
    name: server,
    command: plan.mcp.command,
    args: [...plan.mcp.args],
    env: Object.entries(plan.mcp.env).map(([name, value]) => ({ name, value })),
  },
]

export const parseVersion = (version: string | null): readonly [number, number, number] | null => {
  if (version === null) return null
  const found = /^(?:v|agy_acp_server_)?(\d+)\.(\d+)\.(\d+)\b/.exec(version.trim())
  return found === null ? null : [Number(found[1]), Number(found[2]), Number(found[3])]
}

export const versionRefusal = (version: string | null): LaunchRefusal | null => {
  const parsed = parseVersion(version)
  if (parsed === null) return null
  const differs = parsed.findIndex((part, at) => part !== MIN_VERSION[at])
  if (differs >= 0 && parsed[differs]! < MIN_VERSION[differs]!) {
    return missing(`Antigravity ${parsed.join(".")} is older than ${MIN_VERSION.join(".")}, which ACP sessions need; update Antigravity CLI`)
  }
  return null
}

export const supportsSystemPromptAppend = (initialized: Fields): boolean => {
  const antigravity = fieldsOf(fieldsOf(fieldsOf(initialized.agentCapabilities)._meta).antigravity)
  return fieldsOf(antigravity.systemPrompt).append === true
}

export const supportsResume = (initialized: Fields): boolean => {
  const caps = fieldsOf(initialized.agentCapabilities)
  const sessions = fieldsOf(caps.sessionCapabilities ?? caps.session_capabilities)
  return isFields(sessions.resume)
}

export const sessionMeta = (initialized: Fields, plan: LaunchPlan, server: string): Fields => {
  const append = supportsSystemPromptAppend(initialized)
    ? { systemPrompt: { append: renderGuidance(plan.guidance, toolsAt(server)) } }
    : {}
  return { antigravity: { ...append, eagerMcpServers: [server] } }
}

const readJsonObject = async (world: World, path: string): Promise<Fields> => {
  try {
    if ((await world.files.size(path)) === null) return {}
    const raw = new TextDecoder().decode(await world.files.read(path)).trim()
    if (raw === "") return {}
    const parsed: unknown = JSON.parse(raw)
    return isFields(parsed) ? parsed : {}
  } catch (error) {
    if (error instanceof FileError || error instanceof SyntaxError) return {}
    throw error
  }
}

const written = async (world: World, path: string, text: string): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(text))
    return null
  } catch (error) {
    if (error instanceof FileError) return missing(`Antigravity's launch could not write ${path}: ${error.message}`)
    throw error
  }
}

const writtenIfChanged = async (world: World, path: string, text: string): Promise<LaunchRefusal | null> => {
  try {
    if ((await world.files.size(path)) !== null) {
      const current = new TextDecoder().decode(await world.files.read(path))
      if (current === text) return null
    }
  } catch (error) {
    if (!(error instanceof FileError)) throw error
  }
  return written(world, path, text)
}

const linkIfPresent = async (world: World, target: string, at: string): Promise<void> => {
  const source = await world.files.kind(target)
  if (source.kind === "missing") return
  const existing = await world.files.kind(at)
  if (existing.kind === "symlink" && existing.to === target) return
  if (existing.kind !== "missing") await world.files.remove(at)
  await world.files.symlink(target, at)
}

const mergedSettings = (existing: Fields): Fields => {
  const currentPermissions = fieldsOf(existing.permissions)
  const deny = Array.isArray(currentPermissions.deny) ? currentPermissions.deny : []
  const currentAsk = Array.isArray(currentPermissions.ask) ? currentPermissions.ask.filter((rule): rule is string => typeof rule === "string") : []
  const ask = [...new Set([...currentAsk, ...GATED_ASK])]
  return {
    ...existing,
    showThinking: true,
    agentMode: "default",
    permissions: {
      ...currentPermissions,
      allow: [],
      ask,
      ...(deny.length === 0 ? {} : { deny }),
    },
  }
}

const mergedSkillsConfig = (existing: Fields, plan: LaunchPlan): Fields | null => {
  const hasExisting = Object.keys(existing).length > 0
  if (plan.skills.length === 0 && !hasExisting) return null
  const entries = Array.isArray(existing.entries) ? [...existing.entries] : []
  if (plan.skills.length > 0) entries.push({ path: skillsFolder(plan) })
  return { ...existing, entries }
}

const filteredMcpConfig = (existing: Fields, plan: LaunchPlan): Fields | null => {
  const servers = fieldsOf(existing.mcpServers)
  const names = Object.keys(servers)
  if (names.length === 0) return null
  const disabledNames = new Set(plan.withoutMcp.map((one) => one.name))
  const next = Object.fromEntries(names.filter((name) => !disabledNames.has(name)).map((name) => [name, fieldsOf(servers[name])]))
  return { ...existing, mcpServers: next }
}

const USER_LINKS: readonly (readonly string[])[] = [
  ["AGENTS.md"],
  ["GEMINI.md"],
  ["config", "rules"],
  ["config", "skills"],
  ["config", "plugins"],
  ["config", "config.json"],
]

const APP_DATA_LINKS: readonly string[] = ["skills", "oauth_creds.json", "credentials.json"]

export const prepared = async (world: World, plan: LaunchPlan, homes: string): Promise<LaunchRefusal | null> => {
  const gemini = geminiDir(plan)
  const data = appDataDir(homes)
  try {
    await world.files.remove(plan.folder)
    await world.files.createDirAll(`${gemini}/config`)
    await world.files.createDirAll(data)
    await linkIfPresent(world, data, `${gemini}/antigravity-cli`)
  } catch (error) {
    if (error instanceof FileError) return missing(`the run's folder ${plan.folder} could not be prepared: ${error.message}`)
    throw error
  }

  for (const skill of plan.skills) {
    const failed = await written(world, `${skillsFolder(plan)}/${skill.name}/SKILL.md`, skill.body)
    if (failed !== null) return failed
  }

  const userGemini = userGeminiHome(world)
  try {
    if (userGemini !== null) {
      for (const parts of USER_LINKS) {
        const joined = parts.join("/")
        await linkIfPresent(world, `${userGemini}/${joined}`, `${gemini}/${joined}`)
      }
      for (const name of APP_DATA_LINKS) {
        await linkIfPresent(world, `${userGemini}/antigravity-cli/${name}`, `${data}/${name}`)
      }
    }
  } catch (error) {
    if (error instanceof FileError) return missing(`Antigravity's user configuration could not be linked: ${error.message}`)
    throw error
  }

  const userSettings = userGemini === null ? {} : await readJsonObject(world, `${userGemini}/antigravity-cli/settings.json`)
  const wroteSettings = await writtenIfChanged(world, `${data}/settings.json`, `${JSON.stringify(mergedSettings(userSettings), null, 2)}\n`)
  if (wroteSettings !== null) return wroteSettings

  const userSkills = userGemini === null ? {} : await readJsonObject(world, `${userGemini}/config/skills.json`)
  const skillsConfig = mergedSkillsConfig(userSkills, plan)
  if (skillsConfig !== null) {
    const wroteSkills = await written(world, `${gemini}/config/skills.json`, `${JSON.stringify(skillsConfig, null, 2)}\n`)
    if (wroteSkills !== null) return wroteSkills
  }

  const userMcp = userGemini === null ? {} : await readJsonObject(world, `${userGemini}/config/mcp_config.json`)
  const mcpConfig = filteredMcpConfig(userMcp, plan)
  if (mcpConfig !== null) {
    const wroteMcp = await written(world, `${gemini}/config/mcp_config.json`, `${JSON.stringify(mcpConfig, null, 2)}\n`)
    if (wroteMcp !== null) return wroteMcp
  }

  return null
}
