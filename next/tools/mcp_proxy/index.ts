import { defineTool, refused, type Json } from "tend"

const parsedArguments = (text: string): { readonly kind: "read"; readonly value: Json } | { readonly kind: "unread"; readonly why: string } => {
  try {
    return { kind: "read", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "unread", why: error instanceof Error ? error.message : String(error) }
  }
}

export default defineTool({
  id: "mcp_proxy",
  settings: [],
  secrets: [],
  actions: {
    search: {
      says: "Search the MCP servers Tend signs in to on this machine for their tools, by words in a tool's name or description; every word must match, and an empty query lists them all, at most 50. Each is named <server>.<tool>: read its input with mcp_proxy.describe, then call it with mcp_proxy.call. A server that cannot answer is listed under unavailable, with why.",
      input: { query: "string" },
      onlyReads: true,
      call: (tend, input) => tend.mcpProxy({ kind: "search", query: input.query }),
    },
    describe: {
      says: "Describe one tool found with mcp_proxy.search, by its <server>.<tool> name: what it does and the input it takes.",
      input: { name: "string" },
      onlyReads: true,
      call: (tend, input) => tend.mcpProxy({ kind: "describe", name: input.name }),
    },
    call: {
      says: "Call one tool of an MCP server Tend signs in to, by its <server>.<tool> name as target, with its arguments as a JSON object written out as text. The server's answer comes back as it gave it.",
      input: { target: "string", arguments: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const read = parsedArguments(input.arguments)
        if (read.kind === "unread") return refused("invalid", `the arguments of ${input.target} are a JSON object written out as text, and these do not read: ${read.why}`)
        return tend.mcpProxy({ kind: "call", name: input.target, arguments: read.value })
      },
    },
  },
  listens: [],
  publishes: {},
  base: true,
  supervises: null,
  ended: async () => {},
})
