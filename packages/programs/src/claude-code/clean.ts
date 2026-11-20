export type Identity = { readonly home: string; readonly user: string; readonly host: string }

type Fields = { readonly [key: string]: unknown }

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const TEMPORARY = /(?:\/private)?\/tmp\/[^"\s\\]+|\/var\/folders\/[^"\s\\]+|-(?:private-)?tmp-[^/"\s\\]+|-var-folders-[^/"\s\\]+/g

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/

const INSTRUCTIONS = ["CLAUDE.md", "AGENTS.md"] as const

export const temporaryPaths = (messages: readonly string[]): ReadonlySet<string> => new Set(messages.flatMap((message) => message.match(TEMPORARY) ?? []))

const parsed = (message: string): Fields | null => {
  try {
    const value: unknown = JSON.parse(message)
    return isFields(value) ? value : null
  } catch {
    return null
  }
}

const nameOf = (entry: unknown): string => (isFields(entry) && typeof entry.name === "string" ? entry.name : JSON.stringify(entry))

const loaded = (init: Fields, servers: readonly string[]): readonly string[] => [
  ...listOf(init.mcp_servers).map(nameOf).filter((name) => !servers.includes(name)).map((name) => `the init line lists MCP server ${name}`),
  ...listOf(init.skills).map((skill) => `the init line lists skill ${String(skill)}`),
  ...listOf(init.slash_commands).map((command) => `the init line lists slash command ${String(command)}`),
  ...listOf(init.plugins).filter((plugin) => !isFields(plugin) || plugin.path !== "builtin").map((plugin) => `the init line lists installed plugin ${nameOf(plugin)}`),
]

const named = (message: string, at: number, identity: Identity): readonly string[] => {
  const line = `line ${at + 1}`
  const words: readonly (readonly [boolean, string])[] = [
    [message.includes(identity.home), "the home folder"],
    [message.includes(identity.user), "the user name"],
    [message.includes(identity.host), "the host name"],
    [EMAIL.test(message), "an e-mail address"],
    ...INSTRUCTIONS.map((file): readonly [boolean, string] => [message.includes(file), file]),
    [(message.match(TEMPORARY) ?? []).length > 0, "a temporary path"],
  ]
  return words.flatMap(([found, what]) => (found ? [`${line} names ${what}`] : []))
}

export const uncleanness = (messages: readonly string[], servers: readonly string[], identity: Identity): readonly string[] => {
  const inits = messages.flatMap((message) => {
    const frame = parsed(message)
    return frame !== null && frame.type === "system" && frame.subtype === "init" ? [frame] : []
  })
  const setup = inits.length === 0 ? ["no init line shows what Claude Code loaded"] : inits.flatMap((init) => loaded(init, servers))
  return [...setup, ...messages.flatMap((message, at) => named(message, at, identity))]
}
