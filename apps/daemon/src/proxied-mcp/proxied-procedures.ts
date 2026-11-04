import { speakably } from "../../../../packages/protocol/src/errors"
import { CREDENTIAL_CANNOT_REACH } from "../../../../packages/protocol/src/station-refusals"
import { PROXIED_RESULT } from "../../../../packages/protocol/src/proxied-servers"
import { AGENT_TOOL_RESOURCE } from "../../../../packages/tend/src/catalogue"
import { PROXIED_CALL } from "../../../../packages/tend/src/proxied"
import type { SessionGrant } from "../sessions/grant-store"
import type { SessionHost } from "../sessions/session-host"
import type { Procedure, ProcedureExecutionContext } from "../transport/daemon-server"
import type { ProxiedMcp, ProxiedTool } from "./proxied-mcp"

export type ProxiedCatalogueEntry = { readonly name: string; readonly description: string; readonly input: Record<string, unknown> }

type GrantScope = Pick<SessionGrant, "for" | "operations" | "resources">

const NO_PROXIED_GRANT = `This session may not use proxied MCP tools: its station grants none (${PROXIED_CALL}).`

const SEARCH: ProxiedCatalogueEntry = {
  name: "proxied.search",
  description: "Search the MCP servers Tend proxies on this machine for tools, by words in their name or description; an empty query lists them all. Each answer is named <server>.<tool>: read its input with proxied.describe, then call it by that name. A server that cannot answer is listed under unavailable with what to do.",
  input: { type: "object", additionalProperties: false, properties: { query: { type: "string", maxLength: 200 } } },
}

const DESCRIBE: ProxiedCatalogueEntry = {
  name: "proxied.describe",
  description: "Describe one proxied MCP tool found with proxied.search: its description and the input schema to call it with, by its <server>.<tool> name.",
  input: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 3, maxLength: 200 } } },
}

const recordOf = (value: unknown, where: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : speakably(`${where} takes an object.`)

const stringIn = (body: Record<string, unknown>, key: string, where: string): string =>
  typeof body[key] === "string" ? body[key] : speakably(`${where} takes ${key}: a string.`)

const onlyKeys = (body: Record<string, unknown>, keys: readonly string[], where: string): void => {
  for (const key of Object.keys(body)) if (!keys.includes(key)) speakably(`${where} does not know the key "${key}".`)
}

const reachOf = (grants: readonly GrantScope[]): { readonly any: boolean; readonly named: readonly string[] } => {
  const resources = grants.filter((grant) => grant.for === "session" && grant.operations.includes(PROXIED_CALL)).flatMap((grant) => grant.resources)
  return { any: resources.includes(AGENT_TOOL_RESOURCE), named: [...new Set(resources.filter((resource) => resource !== AGENT_TOOL_RESOURCE))] }
}

const entryOf = (tool: ProxiedTool): ProxiedCatalogueEntry => ({ name: tool.name, description: tool.description, input: tool.input })

export type ProxiedProcedures = {
  readonly procedures: Readonly<Record<string, Procedure>>
  /** What a session reaches: search, describe, and a `<server>.<tool>` name whose server is proxied here. */
  resolve(name: string): Procedure | undefined
  /** What a session's tools/list carries: search and describe with the
   *  capability, and the tools its station or the policy pins. */
  catalogue(grants: readonly GrantScope[]): Promise<ProxiedCatalogueEntry[]>
  listingKey(): string
  /** Drops a removed server's sign-in from this machine. */
  forget(server: string): Promise<void>
}

export const createProxiedProcedures = (options: {
  readonly proxied: ProxiedMcp
  readonly sessions: Pick<SessionHost, "agentReach" | "admitGrantedCall">
  /** The `<server>.<tool>` names the policy pins into every capable session's list. */
  readonly pinned: () => readonly string[]
}): ProxiedProcedures => {
  const { proxied, sessions } = options

  const agentOf = (execution: ProcedureExecutionContext | undefined) => {
    const caller = execution?.caller
    if (caller === undefined || caller.kind === "user") return undefined
    if (caller.kind !== "agent" || "forwarded" in caller) return speakably(CREDENTIAL_CANNOT_REACH)
    return caller
  }

  const personOn = (input: unknown, execution: ProcedureExecutionContext | undefined, where: string, keys: readonly string[]): Record<string, unknown> => {
    if (agentOf(execution) !== undefined || execution?.caller?.kind === "device") speakably(CREDENTIAL_CANNOT_REACH)
    const body = recordOf(input, where)
    onlyKeys(body, ["machine", ...keys], where)
    const machine = stringIn(body, "machine", where)
    if (machine !== proxied.machine) speakably(`This daemon holds the proxied MCP sign-ins of "${proxied.machine}", not "${machine}".`)
    return body
  }

  const reachFor = async (execution: ProcedureExecutionContext | undefined) => {
    const agent = agentOf(execution)
    if (agent === undefined) return undefined
    const reach = await sessions.agentReach(agent.sessionId, agent.stationId, execution?.signal)
    return { agent, ...reachOf(reach.grants) }
  }

  const requireSearch = async (execution: ProcedureExecutionContext | undefined): Promise<void> => {
    const reach = await reachFor(execution)
    if (reach !== undefined && !reach.any) speakably(NO_PROXIED_GRANT)
  }

  const procedures: Record<string, Procedure> = {
    "proxied.search": async (input, execution) => {
      const body = recordOf(input, "proxied.search")
      onlyKeys(body, ["query"], "proxied.search")
      await requireSearch(execution)
      return proxied.search(body.query === undefined ? "" : stringIn(body, "query", "proxied.search"))
    },
    "proxied.describe": async (input, execution) => {
      const body = recordOf(input, "proxied.describe")
      onlyKeys(body, ["name"], "proxied.describe")
      await requireSearch(execution)
      return proxied.describe(stringIn(body, "name", "proxied.describe"))
    },
    "proxied.signIn.begin": async (input, execution) => {
      const body = personOn(input, execution, "proxied.signIn.begin", ["server"])
      return proxied.beginSignIn(stringIn(body, "server", "proxied.signIn.begin"))
    },
    "proxied.signIn.complete": async (input, execution) => {
      const body = personOn(input, execution, "proxied.signIn.complete", ["key", "landing"])
      return proxied.completeSignIn(stringIn(body, "key", "proxied.signIn.complete"), stringIn(body, "landing", "proxied.signIn.complete"))
    },
    "proxied.signOut": async (input, execution) => {
      const body = personOn(input, execution, "proxied.signOut", ["server"])
      await proxied.signOut(stringIn(body, "server", "proxied.signOut"))
      return {}
    },
  }

  const callFor = (name: string): Procedure => async (input, execution) => {
    const args = recordOf(input, name)
    const run = async () => ({ [PROXIED_RESULT]: await proxied.call(name, args) })
    const reach = await reachFor(execution)
    if (reach === undefined) return run()
    const resource = reach.named.includes(name) ? name : reach.any ? AGENT_TOOL_RESOURCE : speakably(NO_PROXIED_GRANT)
    return sessions.admitGrantedCall({
      sessionId: reach.agent.sessionId,
      issuer: reach.agent.stationId,
      for: "session",
      operation: PROXIED_CALL,
      resource,
      input: { tool: name, arguments: args },
      policy: null,
    }, run)
  }

  const resolve = (name: string): Procedure | undefined => {
    if (name === SEARCH.name || name === DESCRIBE.name) return procedures[name]
    return proxied.serverOf(name) === undefined ? undefined : callFor(name)
  }

  const catalogue = async (grants: readonly GrantScope[]): Promise<ProxiedCatalogueEntry[]> => {
    const reach = reachOf(grants)
    const shown = [...new Set([...reach.named, ...(reach.any ? options.pinned() : [])])]
    const tools = shown.length === 0 ? [] : (await proxied.tools(shown)).map(entryOf)
    return [...(reach.any ? [SEARCH, DESCRIBE] : []), ...tools]
  }

  return { procedures, resolve, catalogue, listingKey: proxied.listingKey, forget: proxied.signOut }
}
