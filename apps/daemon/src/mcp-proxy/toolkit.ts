import { MCP_PROXY_RESULT, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineToolkit, type Toolkit } from "../../../../packages/tend/src/toolkit"
import { thrownWords } from "../../../../packages/world/src/index"
import type { McpProxy, Proxying } from "./index"

const parsedArguments = (text: string): { readonly kind: "read"; readonly value: Json } | { readonly kind: "unread"; readonly why: string } => {
  try {
    return { kind: "read", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "unread", why: thrownWords(error) }
  }
}

const answerOf = <T>(read: Proxying<T>, field: string, value: (answer: T) => Json): Answer => (read.kind === "refused" ? refused("unreachable", read.why) : done(field, value(read.value)))

export const mcpProxyToolkit = (proxying: McpProxy): Toolkit =>
  defineToolkit({
    id: "mcp_proxy",
    name: "MCP proxy",
    settings: [],
    secrets: [],
    tools: {
      search: {
        says: "Search the MCP servers Tend signs in to on this machine for their tools, by words in a tool's name or description; every word must match, and an empty query lists them all, at most 50. Each is named <server>.<tool>: read its input with mcp_proxy.describe, then call it with mcp_proxy.call. A server that cannot answer is listed under unavailable, with why.",
        input: { query: "string" },
        onlyReads: true,
        call: async (_tend, input) => answerOf(await proxying.search(input.query), "found", (found) => found as unknown as Json),
      },
      describe: {
        says: "Describe one tool found with mcp_proxy.search, by its <server>.<tool> name: what it does and the input it takes.",
        input: { name: "string" },
        onlyReads: true,
        call: async (_tend, input) => answerOf(await proxying.describe(input.name), "tool", (tool) => tool as unknown as Json),
      },
      call: {
        says: "Call one tool of an MCP server Tend signs in to, by its <server>.<tool> name as target, with its arguments as a JSON object written out as text. The server's answer comes back as it gave it.",
        input: { target: "string", arguments: "string" },
        onlyReads: false,
        call: async (_tend, input) => {
          const read = parsedArguments(input.arguments)
          if (read.kind === "unread") return refused("invalid", `the arguments of ${input.target} are a JSON object written out as text, and these do not read: ${read.why}`)
          return answerOf(await proxying.call(input.target, read.value), MCP_PROXY_RESULT, (result) => result)
        },
      },
    },
    listens: [],
    publishes: {},
    base: "withProgramTools",
    supervises: null,
    parts: {},
    skills: [],
    components: {},
    ended: async () => {},
  })
