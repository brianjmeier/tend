export const TEND_MCP_SERVER = Object.freeze({
  name: "tend",
  command: "tend",
  args: Object.freeze(["mcp"]),
  environment: Object.freeze(["TEND_SOCKET", "TEND_SESSION_TOKEN"]),
})

/** One MCP server a machine's agent policy declares for every program Tend
 *  launches: a remote server by `url`, or a stdio server by `command`. Each
 *  program connects to it and signs in to it itself; Tend never holds its
 *  tokens. */
export type McpServer =
  | { readonly url: string }
  | { readonly command: string; readonly args?: readonly string[] }

/** Declared MCP servers by name. */
export type McpServers = Readonly<Record<string, McpServer>>

const NO_SERVERS: McpServers = Object.freeze({})

const isRemote = (server: McpServer): server is { readonly url: string } => "url" in server

/** Claude Code's `--mcp-config` value: inline JSON, merged with the
 *  program's own servers unless the launch also says `--strict-mcp-config`. */
export const claudeCodeMcpConfig = (declared: McpServers = NO_SERVERS): string => {
  const servers: Record<string, unknown> = {}
  for (const [name, server] of Object.entries(declared)) {
    servers[name] = isRemote(server)
      ? { type: "http", url: server.url }
      : { type: "stdio", command: server.command, args: server.args ?? [] }
  }
  servers[TEND_MCP_SERVER.name] = { type: "stdio", command: TEND_MCP_SERVER.command, args: TEND_MCP_SERVER.args }
  return JSON.stringify({ mcpServers: servers })
}

/** Codex's per-launch `-c` overrides. Codex starts an MCP server with a
 *  scrubbed environment, so the credential's names are forwarded by name. */
export const codexMcpOverrides = (declared: McpServers = NO_SERVERS): readonly string[] => {
  const key = `mcp_servers.${TEND_MCP_SERVER.name}`
  return [
    ...Object.entries(declared).flatMap(([name, server]) => isRemote(server)
      ? ["-c", `mcp_servers.${name}.url=${JSON.stringify(server.url)}`]
      : ["-c", `mcp_servers.${name}.command=${JSON.stringify(server.command)}`, "-c", `mcp_servers.${name}.args=${JSON.stringify(server.args ?? [])}`]),
    "-c", `${key}.command=${JSON.stringify(TEND_MCP_SERVER.command)}`,
    "-c", `${key}.args=${JSON.stringify(TEND_MCP_SERVER.args)}`,
    "-c", `${key}.env_vars=${JSON.stringify(TEND_MCP_SERVER.environment)}`,
  ]
}

/** The Agent Client Protocol's `mcpServers` entry for `session/new` and
 *  `session/load`. */
export const acpMcpServers = (): readonly Record<string, unknown>[] => [
  { name: TEND_MCP_SERVER.name, command: TEND_MCP_SERVER.command, args: [...TEND_MCP_SERVER.args], env: [] },
]

/** OpenCode's `mcp` configuration block for the declared servers. Tend's
 *  own server reaches OpenCode through the ACP session instead. */
export const opencodeMcp = (declared: McpServers): Record<string, unknown> =>
  Object.fromEntries(Object.entries(declared).map(([name, server]) => [name, isRemote(server)
    ? { type: "remote", url: server.url }
    : { type: "local", command: [server.command, ...server.args ?? []] }]))

/** The environment variable that hands the declared servers to Tend's pi
 *  extension, which registers each one with pi. */
export const PI_MCP_SERVERS_ENV = "TEND_MCP_SERVERS"
