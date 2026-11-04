import { createHash } from "node:crypto"

import { createMcpHandler, McpServer, OAuthError, OAuthErrorCode, requireBearerAuth } from "@modelcontextprotocol/server"
import type { FetchLike } from "@modelcontextprotocol/client"

import type { SecretStore } from "../proxied-mcp/secret-store"

export type FakeTool = {
  readonly name: string
  readonly description: string
  readonly inputSchema: { type: "object"; properties?: Record<string, { type: string }>; required?: string[] }
  readonly answer: (args: Record<string, unknown>) => { content: { type: "text"; text: string }[]; isError?: boolean }
}

const FAR_FUTURE_SECONDS = 4_102_444_800

type Grant = { readonly clientId: string; readonly verifier: string; readonly redirectUri: string }

/** A remote Streamable-HTTP MCP server and its authorization server, served
 *  in process: discovery, dynamic client registration, PKCE, refresh. */
export const fakeOAuthMcpServer = (options: { readonly origin: string; readonly tools: readonly FakeTool[]; readonly nextCursor?: (page: number) => string | undefined }) => {
  const origin = options.origin
  const mcpUrl = `${origin}/mcp`
  let serial = 0
  const next = (prefix: string): string => `${prefix}-${String(++serial).padStart(4, "0")}-${"x".repeat(24)}`
  const clients = new Set<string>()
  const codes = new Map<string, Grant>()
  const accessTokens = new Set<string>()
  const refreshTokens = new Map<string, string>()
  const seenAuthorizations: string[] = []
  const counts = { refreshes: 0, registrations: 0, calls: 0, pages: 0 }

  const metadata = {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  }

  const issue = (clientId: string) => {
    const access = next("access")
    const refresh = next("refresh")
    accessTokens.add(access)
    refreshTokens.set(refresh, clientId)
    return { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600 }
  }

  const verifier = {
    verifyAccessToken: async (token: string) => {
      if (!accessTokens.has(token)) throw new OAuthError(OAuthErrorCode.InvalidToken, "The access token is not current.")
      return { token, clientId: "tend", scopes: [], expiresAt: FAR_FUTURE_SECONDS }
    },
  }
  const bearer = requireBearerAuth({ verifier, resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource/mcp` })

  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "fake", version: "1" }, { capabilities: { tools: {} } })
    server.server.setRequestHandler("tools/list", async () => {
      counts.pages += 1
      const nextCursor = options.nextCursor?.(counts.pages)
      return { tools: options.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })), ...(nextCursor === undefined ? {} : { nextCursor }) }
    })
    server.server.setRequestHandler("tools/call", async (request) => {
      counts.calls += 1
      const tool = options.tools.find((candidate) => candidate.name === request.params.name)
      if (tool === undefined) return { content: [{ type: "text" as const, text: `No tool ${request.params.name}.` }], isError: true }
      return tool.answer(request.params.arguments ?? {})
    })
    return server
  }, { legacy: "stateless" })

  const form = async (request: Request): Promise<URLSearchParams> => new URLSearchParams(await request.text())
  const oauthError = (error: string) => Response.json({ error }, { status: 400 })

  const serve = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const authorization = request.headers.get("authorization")
    if (authorization !== null) seenAuthorizations.push(authorization)
    if (url.pathname === "/.well-known/oauth-protected-resource/mcp" || url.pathname === "/.well-known/oauth-protected-resource") {
      return Response.json({ resource: mcpUrl, authorization_servers: [origin] })
    }
    if (url.pathname === "/.well-known/oauth-authorization-server" || url.pathname === "/.well-known/openid-configuration") return Response.json(metadata)
    if (url.pathname === "/register" && request.method === "POST") {
      counts.registrations += 1
      const body = await request.json() as { redirect_uris: string[] }
      const clientId = next("client")
      clients.add(clientId)
      return Response.json({ ...body, client_id: clientId, client_id_issued_at: 1 }, { status: 201 })
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const body = await form(request)
      if (body.get("grant_type") === "authorization_code") {
        const grant = codes.get(body.get("code") ?? "")
        codes.delete(body.get("code") ?? "")
        if (grant === undefined || grant.clientId !== body.get("client_id")) return oauthError("invalid_grant")
        const challenge = createHash("sha256").update(body.get("code_verifier") ?? "").digest("base64url")
        if (challenge !== grant.verifier) return oauthError("invalid_grant")
        return Response.json(issue(grant.clientId))
      }
      if (body.get("grant_type") === "refresh_token") {
        counts.refreshes += 1
        const clientId = refreshTokens.get(body.get("refresh_token") ?? "")
        if (clientId === undefined) return oauthError("invalid_grant")
        refreshTokens.delete(body.get("refresh_token") ?? "")
        return Response.json(issue(clientId))
      }
      return oauthError("unsupported_grant_type")
    }
    if (url.pathname === "/mcp") {
      const auth = await bearer(request)
      if (auth instanceof Response) return auth
      return handler.fetch(request, { authInfo: auth })
    }
    return new Response("not found", { status: 404 })
  }

  return {
    mcpUrl,
    fetch: (async (input, init) => serve(new Request(input, init))) as FetchLike,
    /** The person approves in the browser: the server answers the landing address. */
    approve: (authorizationUrl: string): string => {
      const url = new URL(authorizationUrl)
      const clientId = url.searchParams.get("client_id") ?? ""
      if (!clients.has(clientId)) throw new Error(`The fake server never registered ${clientId}.`)
      const code = next("code")
      codes.set(code, { clientId, verifier: url.searchParams.get("code_challenge") ?? "", redirectUri: url.searchParams.get("redirect_uri") ?? "" })
      const landing = new URL(url.searchParams.get("redirect_uri") ?? "")
      landing.searchParams.set("code", code)
      const state = url.searchParams.get("state")
      if (state !== null) landing.searchParams.set("state", state)
      return landing.href
    },
    expireAccessTokens: () => accessTokens.clear(),
    revokeRefreshTokens: () => refreshTokens.clear(),
    seenAuthorizations: () => [...seenAuthorizations],
    counts,
  }
}

export const memorySecrets = () => {
  const kept = new Map<string, string>()
  const store: SecretStore = {
    read: async (key) => kept.get(key),
    write: async (key, value) => { kept.set(key, value) },
    remove: async (key) => { kept.delete(key) },
  }
  return { store, kept }
}
