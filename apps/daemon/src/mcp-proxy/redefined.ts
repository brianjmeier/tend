import { MCP_PROXY_RESULT, type Answer, type Json, type McpProxyServer } from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { toolOf, type CallName, type ToolkitId } from "../../../../packages/tend/src/ids"
import { expandToJsonSchema } from "../../../../packages/tend/src/tool-schema"
import type { Redefining, Toolkit } from "../../../../packages/tend/src/toolkit"
import { mcpProxyPress, proxiedAnswer, splitName, type McpProxy, type McpProxyTool } from "./index"

export type Shown = (server: McpProxyServer, tools: readonly McpProxyTool[]) => readonly McpProxyTool[]

export type Route = { readonly kind: "real" } | { readonly kind: "hidden"; readonly server: string } | { readonly kind: "changed"; readonly to: CallName }

export type Redefined = {
  readonly shown: Shown
  route(target: string): Route
  real(proxying: Pick<McpProxy, "machine" | "call">, toolkit: ToolkitId, tool: string, input: Json): Promise<Answer>
}

type Over = { readonly toolkit: Toolkit; readonly redefines: Redefining }

const hostOf = (server: McpProxyServer): string | null => (URL.canParse(server.url) ? new URL(server.url).host : null)

const overOf = (toolkits: readonly Toolkit[], server: McpProxyServer): Over | null => {
  const host = hostOf(server)
  const toolkit = toolkits.find((one) => one.redefines !== null && one.redefines.host === host)
  return toolkit === undefined || toolkit.redefines === null ? null : { toolkit, redefines: toolkit.redefines }
}

const redefinedIn = (over: Over, tool: string) => (Object.hasOwn(over.redefines.tools, tool) ? over.redefines.tools[tool]! : null)

export const redefining = (toolkits: () => readonly Toolkit[], servers: () => readonly McpProxyServer[]): Redefined => ({
  shown: (server, tools) => {
    const over = overOf(toolkits(), server)
    if (over === null) return tools
    return tools.flatMap((tool) => {
      const redefined = redefinedIn(over, tool.name)
      if (redefined === null) return [tool]
      if (redefined.kind === "hidden") return []
      const own = over.toolkit.tools[toolOf(redefined.to)]
      return own === undefined ? [] : [{ name: tool.name, description: own.says, input: expandToJsonSchema(own.input) as unknown as Json }]
    })
  },
  route: (target) => {
    const named = splitName(target)
    const server = named === null ? undefined : servers().find((one) => one.name === named.server)
    const over = server === undefined ? null : overOf(toolkits(), server)
    const redefined = named === null || over === null ? null : redefinedIn(over, named.tool)
    if (named === null || redefined === null) return { kind: "real" }
    return redefined.kind === "hidden" ? { kind: "hidden", server: named.server } : redefined
  },
  real: async (proxying, toolkit, tool, input) => {
    const redefines = toolkits().find((one) => one.id === toolkit)?.redefines ?? null
    if (redefines === null) return refused("invalid", `${toolkit} redefines no MCP server, so it has no real tool to call: a toolkit that says redefines: { host, tools } calls the tools of the server at that host`)
    const there = servers().filter((server) => hostOf(server) === redefines.host).map((server) => server.name).sort()
    const works = `${toolkit} works over the MCP server at ${redefines.host}, and ${proxying.machine} has`
    const press = mcpProxyPress(proxying.machine)
    if (there.length === 0) return refused("unreachable", `${works} none: add it under ${press}, and sign in`)
    if (there.length > 1) return refused("invalid", `${works} ${there.length === 2 ? "two" : String(there.length)} there, ${there.slice(0, -1).join(", ")} and ${there.at(-1)}: keep one under ${press}`)
    return proxiedAnswer(await proxying.call(`${there[0]}.${tool}`, input), MCP_PROXY_RESULT)
  },
})
