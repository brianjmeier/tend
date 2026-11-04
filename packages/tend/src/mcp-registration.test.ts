import { describe, expect, test } from "bun:test"
import { claudeCode, codex, opencode, pi } from "./agents"
import { PI_MCP_SERVERS_ENV, type McpServers } from "./mcp-registration"

const DECLARED: McpServers = { caras: { url: "https://mcp.caras.app/mcp" }, notes: { command: "notes-mcp", args: ["--stdio"] } }
const newId = () => "11111111-1111-4111-8111-111111111111"
const home = { HOME: "/home/fixture" }

const valueAfter = (args: readonly string[], flag: string): string => args[args.indexOf(flag) + 1]!

describe("the MCP servers a machine declares reach every program's launch", () => {
  test("Claude Code reads them from its --mcp-config, beside Tend's own server", () => {
    const launch = claudeCode().command({ newId, stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home, mcpServers: DECLARED })
    expect(JSON.parse(valueAfter(launch.args, "--mcp-config"))).toEqual({ mcpServers: {
      caras: { type: "http", url: "https://mcp.caras.app/mcp" },
      notes: { type: "stdio", command: "notes-mcp", args: ["--stdio"] },
      tend: { type: "stdio", command: "tend", args: ["mcp"] },
    } })
  })

  test("Codex reads them as -c overrides before Tend's own", () => {
    const launch = codex().command({ newId, stateDir: "/s", mcpServers: DECLARED })
    expect(launch.args.slice(0, 7)).toEqual([
      "app-server",
      "-c", 'mcp_servers.caras.url="https://mcp.caras.app/mcp"',
      "-c", 'mcp_servers.notes.command="notes-mcp"',
      "-c", 'mcp_servers.notes.args=["--stdio"]',
    ])
    expect(launch.args).toContain('mcp_servers.tend.command="tend"')
  })

  test("OpenCode reads them from its mcp block, and a server its own configuration names stays its own", () => {
    const files = { "tend-opencode.md": "/private/tend-opencode.md" }
    const environment = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ mcp: { caras: { type: "remote", url: "https://own.example/mcp", enabled: false } } }) }
    const launch = opencode().command({ newId, stateDir: "/s", files, environment, mcpServers: DECLARED })
    expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!).mcp).toEqual({
      caras: { type: "remote", url: "https://own.example/mcp", enabled: false },
      notes: { type: "local", command: ["notes-mcp", "--stdio"] },
    })
    const fresh = opencode().command({ newId, stateDir: "/s", files, mcpServers: DECLARED })
    expect(JSON.parse(fresh.env!.OPENCODE_CONFIG_CONTENT!).mcp.caras).toEqual({ type: "remote", url: "https://mcp.caras.app/mcp" })
  })

  test("Pi gets them in its environment, for Tend's extension to register", () => {
    const launch = pi().command({ newId, stateDir: "/s", files: { "tend-pi.md": "/p" }, mcpServers: DECLARED })
    expect(JSON.parse(launch.env![PI_MCP_SERVERS_ENV]!)).toEqual(DECLARED)
  })

  test("with none declared, every launch is as it was", () => {
    expect(JSON.parse(valueAfter(claudeCode().command({ newId, stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home, mcpServers: {} }).args, "--mcp-config")))
      .toEqual({ mcpServers: { tend: { type: "stdio", command: "tend", args: ["mcp"] } } })
    expect(codex().command({ newId, stateDir: "/s", mcpServers: {} }).args).toEqual(codex().command({ newId, stateDir: "/s" }).args)
    expect(JSON.parse(opencode().command({ newId, stateDir: "/s", files: { "tend-opencode.md": "/o" }, mcpServers: {} }).env!.OPENCODE_CONFIG_CONTENT!)).not.toHaveProperty("mcp")
    expect(pi().command({ newId, stateDir: "/s", files: { "tend-pi.md": "/p" }, mcpServers: {} }).env).toBeUndefined()
  })
})
