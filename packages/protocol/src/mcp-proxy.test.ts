import { describe, expect, test } from "bun:test"

import { MCP_PROXY_SERVERS_LIST, mcpProxyServersRefusal } from "./mcp-proxy"
import { fieldsRefusal, kindRefusal } from "./settings"

const NOTES = { name: "notes", url: "https://notes.example/mcp", pinned: ["search"] }

describe("an MCP server's fields", () => {
  test("say what each is: a name and an address typed and trimmed, and its pinned tools offered from what the server named lists", () => {
    expect(fieldsRefusal(MCP_PROXY_SERVERS_LIST)).toBeNull()
    expect(MCP_PROXY_SERVERS_LIST.fields.map((field) => [field.path.join("."), field.label, field.control])).toEqual([
      ["name", "Name", { kind: "text", trims: true }],
      ["url", "Address", { kind: "text", trims: true }],
      ["pinned", "Pinned tools", { kind: "mcpTools", server: ["name"] }],
    ])
  })

  test("take every server kept before they were declared, and refuse pinned tools that are not a list of names by their field", () => {
    expect([kindRefusal(MCP_PROXY_SERVERS_LIST, [NOTES]), mcpProxyServersRefusal([NOTES], [])]).toEqual([null, null])
    expect(kindRefusal(MCP_PROXY_SERVERS_LIST, [{ ...NOTES, pinned: "search" }])).toBe('item 1\'s Pinned tools: pinned tools are a list of the names a server lists, and "search" is not a list')
  })
})
