

export const TEND_MCP_SERVER = Object.freeze({
  name: "tend",
  command: "tend",
  args: Object.freeze(["mcp"]),
  environment: Object.freeze(["TEND_SOCKET", "TEND_SESSION_TOKEN"]),
})

/** Claude Code's `--mcp-config` value: inline JSON, merged with the
 *  program's own servers unless the launch also says `--strict-mcp-config`. */
export const claudeCodeMcpConfig = (): string =>
  JSON.stringify({ mcpServers: { [TEND_MCP_SERVER.name]: { type: "stdio", command: TEND_MCP_SERVER.command, args: TEND_MCP_SERVER.args } } })

/** Codex's per-launch `-c` overrides. Codex starts an MCP server with a
 *  scrubbed environment, so the credential's names are forwarded by name. */
export const codexMcpOverrides = (): readonly string[] => {
  const key = `mcp_servers.${TEND_MCP_SERVER.name}`
  return [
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
