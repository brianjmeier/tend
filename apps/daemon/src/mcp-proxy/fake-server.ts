import { createHash } from "node:crypto";

import type { FetchLike } from "@modelcontextprotocol/client";
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
} from "@modelcontextprotocol/server";

export type FakeTool = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Record<string, { readonly type: string }>;
    readonly required: readonly string[];
  };
  readonly answer: (args: Record<string, unknown>) => {
    readonly content: readonly {
      readonly type: "text";
      readonly text: string;
    }[];
    readonly isError: boolean;
  };
};

export type Paging =
  { readonly kind: "one page" } | { readonly kind: "never ends" };

export type FakeClients =
  | { readonly kind: "registered" }
  | {
      readonly kind: "given";
      readonly clientId: string;
      readonly secret: string;
      readonly callback: string;
    };

const FAR_FUTURE_SECONDS = 4_102_444_800;

type Grant = { readonly clientId: string; readonly challenge: string };

export const fakeOAuthMcpServer = (options: {
  readonly origin: string;
  readonly tools: readonly FakeTool[];
  readonly paging: Paging;
  readonly clients: FakeClients;
}) => {
  const { origin } = options;
  const mcpUrl = `${origin}/mcp`;
  let serial = 0;
  const next = (prefix: string): string =>
    `${prefix}-${String(++serial).padStart(4, "0")}-${"x".repeat(24)}`;
  const clients = new Set<string>(
    options.clients.kind === "given" ? [options.clients.clientId] : [],
  );
  const codes = new Map<string, Grant>();
  const accessTokens = new Set<string>();
  const refreshTokens = new Map<string, string>();
  const seenAuthorizations: string[] = [];
  const counts = { refreshes: 0, registrations: 0, calls: 0, pages: 0 };
  const given = options.clients.kind === "given" ? options.clients : null;
  let tokenEndpoint = `${origin}/token`;
  let echoing = false;
  let refusal: string | null = null;
  let tokensPointTo: string | null = null;

  const metadata = () => ({
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: tokenEndpoint,
    ...(given === null ? { registration_endpoint: `${origin}/register` } : {}),
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported:
      given === null ? ["none"] : ["client_secret_basic", "client_secret_post"],
  });

  const issue = (clientId: string) => {
    const access = next("access");
    const refresh = next("refresh");
    accessTokens.add(access);
    refreshTokens.set(refresh, clientId);
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      expires_in: 3600,
    };
  };

  const verifier = {
    verifyAccessToken: async (token: string) => {
      if (!accessTokens.has(token))
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "The access token is not current.",
        );
      return {
        token,
        clientId: "tend",
        scopes: [],
        expiresAt: FAR_FUTURE_SECONDS,
      };
    },
  };
  const bearer = requireBearerAuth({
    verifier,
    resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource/mcp`,
  });

  const handler = createMcpHandler(
    () => {
      const server = new McpServer(
        { name: "fake", version: "1" },
        { capabilities: { tools: {} } },
      );
      server.server.setRequestHandler("tools/list", async () => {
        counts.pages += 1;
        const listed = {
          tools: options.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema: {
              ...inputSchema,
              required: [...inputSchema.required],
            },
          })),
        };
        return options.paging.kind === "never ends"
          ? { ...listed, nextCursor: `c-${String(counts.pages)}` }
          : listed;
      });
      server.server.setRequestHandler("tools/call", async (request) => {
        counts.calls += 1;
        const tool = options.tools.find(
          (candidate) => candidate.name === request.params.name,
        );
        if (tool === undefined)
          return {
            content: [
              {
                type: "text" as const,
                text: `No tool ${request.params.name}.`,
              },
            ],
            isError: true,
          };
        const answered = tool.answer(request.params.arguments ?? {});
        return {
          content: answered.content.map((one) => ({ ...one })),
          isError: answered.isError,
        };
      });
      return server;
    },
    { legacy: "stateless" },
  );

  const form = async (request: Request): Promise<URLSearchParams> =>
    new URLSearchParams(await request.text());
  const oauthError = (error: string) =>
    Response.json({ error }, { status: 400 });
  const unknownClient = () =>
    Response.json(
      {
        error: "invalid_client",
        error_description:
          "The chat server does not know that client and secret.",
      },
      { status: 401 },
    );

  const basicOf = (
    request: Request,
  ): { readonly id: string; readonly secret: string } | null => {
    const header = request.headers.get("authorization") ?? "";
    if (!header.startsWith("Basic ")) return null;
    const [id = "", secret = ""] = atob(header.slice("Basic ".length)).split(
      ":",
    );
    return { id, secret };
  };

  const clientOf = (
    request: Request,
    body: URLSearchParams,
  ): { readonly id: string; readonly secret: string | null } =>
    basicOf(request) ?? {
      id: body.get("client_id") ?? "",
      secret: body.get("client_secret"),
    };

  const knownClient = (request: Request, body: URLSearchParams): boolean => {
    const client = clientOf(request, body);
    if (!clients.has(client.id)) return false;
    return given === null
      ? client.secret === null
      : client.id === given.clientId && client.secret === given.secret;
  };

  const echoed = (request: Request, body: URLSearchParams): Response => {
    const client = clientOf(request, body);
    return Response.json(
      {
        error: "invalid_client",
        error_description: `could not check ${client.id}:${client.secret ?? ""}`,
      },
      { status: 401 },
    );
  };

  const tokenAnswer = async (request: Request): Promise<Response> => {
    const body = await form(request);
    if (echoing) return echoed(request, body);
    if (refusal !== null)
      return Response.json(
        { error: "invalid_request", error_description: refusal },
        { status: 400 },
      );
    if (!knownClient(request, body)) return unknownClient();
    if (body.get("grant_type") === "authorization_code") {
      const code = body.get("code") ?? "";
      const grant = codes.get(code);
      codes.delete(code);
      if (grant === undefined || grant.clientId !== clientOf(request, body).id)
        return oauthError("invalid_grant");
      if (given !== null && body.get("redirect_uri") !== given.callback)
        return oauthError("invalid_grant");
      const challenge = createHash("sha256")
        .update(body.get("code_verifier") ?? "")
        .digest("base64url");
      return challenge === grant.challenge
        ? Response.json(issue(grant.clientId))
        : oauthError("invalid_grant");
    }
    if (body.get("grant_type") !== "refresh_token")
      return oauthError("unsupported_grant_type");
    counts.refreshes += 1;
    const refresh = body.get("refresh_token") ?? "";
    const clientId = refreshTokens.get(refresh);
    if (clientId === undefined) return oauthError("invalid_grant");
    refreshTokens.delete(refresh);
    return Response.json(issue(clientId));
  };

  const serve = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const authorization = request.headers.get("authorization");
    if (authorization !== null) seenAuthorizations.push(authorization);
    if (
      url.pathname === "/.well-known/oauth-protected-resource/mcp" ||
      url.pathname === "/.well-known/oauth-protected-resource"
    )
      return Response.json({
        resource: mcpUrl,
        authorization_servers: [origin],
      });
    if (
      url.pathname === "/.well-known/oauth-authorization-server" ||
      url.pathname === "/.well-known/openid-configuration"
    )
      return Response.json(metadata());
    if (
      url.pathname === "/register" &&
      request.method === "POST" &&
      given === null
    ) {
      counts.registrations += 1;
      const body = (await request.json()) as Record<string, unknown>;
      const clientId = next("client");
      clients.add(clientId);
      return Response.json(
        { ...body, client_id: clientId, client_id_issued_at: 1 },
        { status: 201 },
      );
    }
    if (
      url.pathname === "/token" &&
      request.method === "POST" &&
      tokensPointTo !== null
    )
      return new Response(null, {
        status: 302,
        headers: { location: tokensPointTo },
      });
    if (url.pathname === "/token" && request.method === "POST")
      return tokenAnswer(request);
    if (url.pathname !== "/mcp")
      return new Response("not found", { status: 404 });
    const auth = await bearer(request);
    if (auth instanceof Response) return auth;
    return handler.fetch(request, { authInfo: auth });
  };

  const approve = (authorizationUrl: string): string => {
    const url = new URL(authorizationUrl);
    const clientId = url.searchParams.get("client_id") ?? "";
    if (!clients.has(clientId))
      throw new Error(`The fake server never registered ${clientId}.`);
    if (
      given !== null &&
      url.searchParams.get("redirect_uri") !== given.callback
    )
      throw new Error(
        `The fake server's client lands on ${given.callback}, not ${url.searchParams.get("redirect_uri") ?? "nothing"}.`,
      );
    const code = next("code");
    codes.set(code, {
      clientId,
      challenge: url.searchParams.get("code_challenge") ?? "",
    });
    const landing = new URL(url.searchParams.get("redirect_uri") ?? "");
    landing.searchParams.set("code", code);
    const state = url.searchParams.get("state");
    if (state !== null) landing.searchParams.set("state", state);
    return landing.href;
  };

  return {
    mcpUrl,
    serve,
    fetch: (async (input, init) =>
      serve(new Request(input, init))) as FetchLike,
    approve,
    expireAccessTokens: () => accessTokens.clear(),
    moveTokenEndpoint: (to: string) => {
      tokenEndpoint = to;
    },
    echoCredentials: () => {
      echoing = true;
    },
    refuseTokensSaying: (words: string) => {
      refusal = words;
    },
    pointTokensTo: (to: string) => {
      tokensPointTo = to;
    },
    revokeRefreshTokens: () => refreshTokens.clear(),
    forgetClients: () => clients.clear(),
    seenAuthorizations: (): readonly string[] => [...seenAuthorizations],
    counts,
  };
};

export type FakeOAuthMcpServer = ReturnType<typeof fakeOAuthMcpServer>;

export const NO_SECRET_CARRIED: FetchLike = async () => {
  throw new TypeError("This test carries no client's secret.");
};
