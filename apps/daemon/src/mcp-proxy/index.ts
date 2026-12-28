import {
  auth,
  Client,
  OAuthError,
  OAuthErrorCode,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type FetchLike,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";

import {
  isRecord,
  MCP_PROXY_REGISTERS,
  mcpProxyHost,
  pinnedToolsOf,
  sameMcpProxySignIn,
  SettingId,
  type Answer,
  type Json,
  type McpProxyClientTarget,
  type McpProxySecret,
  type McpProxyServer,
  type McpProxyServerRow,
  type McpProxySignIn,
  type McpProxySignInStarted,
  type McpProxyToolListed,
} from "../../../../packages/protocol/src/index";
import type { ToolJsonSchema } from "../../../../packages/tend/src/tool-schema";
import { done, refused } from "../../../../packages/tend/src/answers";
import { CallName } from "../../../../packages/tend/src/ids";
import { mcpName, type Listed } from "../registry/index";
import {
  thrownWords,
  type Http,
  type Method,
} from "../../../../packages/world/src/index";
import { saidOutside } from "../outside-words";
import { serially } from "../scope/serial";
import type { SecretStore } from "../settings/index";

export const MCP_PROXY_SEARCH_AT_MOST = 50;

const SEARCH_SERVERS_AT_ONCE = 4;

export const MCP_PROXY_LIST_PAGES_AT_MOST = 20;

export { MCP_PROXY_REDIRECT_URL } from "../../../../packages/protocol/src/index";

export const noToolWords = (server: string, name: string): string =>
  `The MCP server "${server}" has no tool "${name}": find one with mcp_proxy.search.`;

export const mcpProxyPress = (machine: string): string =>
  `MCP servers in ${machine}'s settings`;

export type McpProxyTool = {
  readonly name: string;
  readonly description: string;
  readonly input: Json;
};

export type McpProxyFound = {
  readonly name: string;
  readonly description: string;
};

export type McpProxySearch = {
  readonly tools: readonly McpProxyFound[];
  readonly more: number;
  readonly unavailable: readonly {
    readonly server: string;
    readonly reason: string;
  }[];
};

export type Proxying<T> =
  | { readonly kind: "answered"; readonly value: T }
  | { readonly kind: "refused"; readonly why: string };

export const proxiedAnswer = (read: Proxying<Json>, field: string): Answer =>
  read.kind === "refused"
    ? refused("unreachable", read.why)
    : done(field, read.value);

export type McpProxy = {
  readonly machine: string;
  names(): readonly string[];
  rows(): Promise<Proxying<readonly McpProxyServerRow[]>>;
  listing(server: string): Promise<Proxying<readonly McpProxyToolListed[]>>;
  beginSignIn(server: string): Promise<Proxying<McpProxySignInStarted>>;
  completeSignIn(
    key: string,
    landing: string,
  ): Promise<Proxying<McpProxyServerRow>>;
  signInWaits(key: string): boolean;
  /** Calls then with why, if the proxy lets go of the sign-in under this key before it finished: signed out, or begun again. */
  whenLetGo(key: string, then: (why: string) => void): void;
  endSignIn(key: string): void;
  signOut(server: string): Promise<Proxying<string>>;
  keepSecret(
    server: string,
    secret: string,
    expected: McpProxyClientTarget | null,
  ): Promise<Proxying<string>>;
  forget(server: string): Promise<void>;
  search(query: string): Promise<Proxying<McpProxySearch>>;
  describe(name: string): Promise<Proxying<McpProxyTool>>;
  tools(names: readonly string[]): Promise<readonly McpProxyTool[]>;
  call(name: string, args: Json): Promise<Proxying<Json>>;
  listedFor(held: readonly CallName[]): Promise<readonly Listed[]>;
};

export type SecretCarrier = FetchLike;

export type McpProxyOptions = {
  readonly machine: string;
  readonly servers: () => readonly McpProxyServer[];
  readonly shown: (
    server: McpProxyServer,
    tools: readonly McpProxyTool[],
  ) => readonly McpProxyTool[];
  readonly secrets: SecretStore;
  readonly fetch: FetchLike;
  readonly secretCarrier: SecretCarrier;
  readonly randomKey: () => string;
  readonly redirectUrl: string;
  readonly clientVersion: string;
};

const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export const fetchOver =
  (http: Http): FetchLike =>
  async (url, init) => {
    const request = new Request(url, init);
    const method = METHODS.find((one) => one === request.method) ?? null;
    if (method === null)
      throw new TypeError(`Tend sends no ${request.method} request`);
    const sent = await http.send(
      {
        method,
        url: request.url,
        redirects: "follow",
        socket: null,
        headers: [...request.headers.entries()],
        body: new Uint8Array(await request.arrayBuffer()),
      },
      request.signal,
    );
    if (sent.kind !== "response") throw new TypeError(sent.why);
    return new Response(
      sent.status === 204 || sent.status === 304
        ? null
        : new Uint8Array(sent.body),
      {
        status: sent.status,
        headers: sent.headers.map(([name, value]): [string, string] => [
          name,
          value,
        ]),
      },
    );
  };

type Held = {
  readonly url: string;
  readonly via: McpProxySignIn;
  readonly client: StoredOAuthClientInformation | null;
  readonly tokens: StoredOAuthTokens | null;
  readonly discovery: OAuthDiscoveryState | null;
};

type Flow = {
  readonly key: string;
  readonly server: McpProxyServer;
  readonly state: string;
  verifier: string | null;
  authorizationUrl: URL | null;
  client: StoredOAuthClientInformation | null;
};

type Brought = Extract<McpProxySignIn, { readonly kind: "brought" }>;

type KeptClient = {
  readonly url: string;
  readonly clientId: string;
  readonly secret: string;
  readonly sentTo: string | null;
};

const keptClientOf = (text: string | null): KeptClient | null => {
  if (text === null) return null;
  try {
    const read: unknown = JSON.parse(text);
    if (
      !isRecord(read) ||
      typeof read.url !== "string" ||
      typeof read.clientId !== "string" ||
      typeof read.secret !== "string"
    )
      return null;
    if (read.sentTo !== null && typeof read.sentTo !== "string") return null;
    return {
      url: read.url,
      clientId: read.clientId,
      secret: read.secret,
      sentTo: read.sentTo,
    };
  } catch {
    return null;
  }
};

const WITHHELD = "•••";

const carriesSecret = (request: Request, body: string): boolean =>
  (request.headers.get("authorization") ?? "").startsWith("Basic ") ||
  new URLSearchParams(body).has("client_secret");

const withheld = async (
  response: Response,
  secret: string,
): Promise<Response> => {
  const body = [secret, encodeURIComponent(secret)].reduce(
    (text, form) => text.replaceAll(form, WITHHELD),
    await response.text(),
  );
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(body === "" ? null : body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

class Refused extends Error {}

const refuse = (why: string): never => {
  throw new Refused(why);
};

const caught = async <T>(work: () => Promise<T>): Promise<Proxying<T>> => {
  try {
    return { kind: "answered", value: await work() };
  } catch (error) {
    if (error instanceof Refused)
      return { kind: "refused", why: error.message };
    throw error;
  }
};

export const splitName = (
  name: string,
): { readonly server: string; readonly tool: string } | null => {
  const dot = name.indexOf(".");
  return dot <= 0 || dot === name.length - 1
    ? null
    : { server: name.slice(0, dot), tool: name.slice(dot + 1) };
};

const matches = (terms: readonly string[], tool: McpProxyFound): boolean => {
  const text = `${tool.name} ${tool.description}`.toLowerCase();
  return terms.every((term) => text.includes(term));
};

const parsedUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

const placeOf = (url: URL): string => `${url.origin}${url.pathname}`;

type Landing = {
  readonly code: string;
  readonly state: string | null;
  readonly iss: string | null;
  readonly at: string | null;
};

const landingOf = (landing: string): Landing => {
  const trimmed = landing.trim();
  if (trimmed.length === 0)
    refuse("Paste the address the sign-in landed on, or its code.");
  const url = parsedUrl(trimmed);
  if (url === null) return { code: trimmed, state: null, iss: null, at: null };
  const code = url.searchParams.get("code");
  if (code === null)
    refuse(
      `The address the sign-in landed on carries no code${url.searchParams.has("error") ? `: ${saidOutside(url.searchParams.get("error") ?? "")}` : ""}.`,
    );
  return {
    code: code ?? "",
    state: url.searchParams.get("state"),
    iss: url.searchParams.get("iss"),
    at: placeOf(url),
  };
};

const unheld = (server: McpProxyServer): Held => ({
  url: server.url,
  via: server.signIn,
  client: null,
  tokens: null,
  discovery: null,
});

const heldOf = (text: string): Held => ({
  via: MCP_PROXY_REGISTERS,
  ...(JSON.parse(text) as Omit<Held, "via">),
});

const sameServer = (one: McpProxyServer, other: McpProxyServer): boolean =>
  one.url === other.url && sameMcpProxySignIn(one.signIn, other.signIn);

export const MCP_PROXY_CALL = CallName.spelled("mcp_proxy.call");

const listedOf = (tool: McpProxyTool): Listed => ({
  call: MCP_PROXY_CALL,
  target: tool.name,
  mcp: mcpName(tool.name),
  says: tool.description,
  input: tool.input as unknown as ToolJsonSchema,
  upfront: true,
});

export const mcpProxy = (options: McpProxyOptions): McpProxy => {
  const { machine } = options;
  const press = mcpProxyPress(machine);
  const held = new Map<string, Held | null>();
  const generations = new Map<string, number>();
  const generationOf = (server: string): number => generations.get(server) ?? 0;
  const flows = new Map<string, Flow>();
  const stopped = new Map<string, string>();

  const secretOf = (server: string): SettingId =>
    SettingId.spelled(`mcpProxy:${machine}:${server}`);

  const clientSecretOf = (server: string): SettingId =>
    SettingId.spelled(`mcpProxy:${machine}:${server}:client`);

  const serverNamed = (name: string): McpProxyServer | null =>
    options.servers().find((server) => server.name === name) ?? null;

  const serverOf = (name: string): McpProxyServer =>
    serverNamed(name) ??
    refuse(
      `No MCP server is named "${name}" on ${machine}: add it under ${press}.`,
    );

  const readHeld = async (server: McpProxyServer): Promise<Held> => {
    if (!held.has(server.name)) {
      const text = await options.secrets.read(secretOf(server.name));
      held.set(server.name, text === null ? null : heldOf(text));
    }
    const found = held.get(server.name) ?? null;
    return found === null ||
      found.url !== server.url ||
      !sameMcpProxySignIn(found.via, server.signIn)
      ? unheld(server)
      : found;
  };

  const writeHeld = async (
    server: string,
    next: Held,
    generation: number,
  ): Promise<void> => {
    if (generation !== generationOf(server)) return;
    held.set(server, next);
    await options.secrets.keep(secretOf(server), JSON.stringify(next));
  };

  const isSignedIn = async (server: McpProxyServer): Promise<boolean> =>
    (await readHeld(server)).tokens !== null;

  const redirectOf = (signIn: McpProxySignIn): string =>
    signIn.kind === "brought" ? signIn.callback : options.redirectUrl;

  const clientMetadataOf = (signIn: McpProxySignIn): OAuthClientMetadata => ({
    client_name: "Tend",
    redirect_uris: [redirectOf(signIn)],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method:
      signIn.kind === "brought" ? "client_secret_basic" : "none",
  });

  const unkeptWords = (server: string): string =>
    `The MCP server "${server}" brings its own client, and that client's secret is not kept on ${machine}: enter it beside ${server} under ${press}, then sign in.`;

  const unkeptSecret = (server: string): never => refuse(unkeptWords(server));

  const keptFor = async (
    server: McpProxyServer,
    signIn: Brought,
  ): Promise<KeptClient | null> => {
    const kept = keptClientOf(
      await options.secrets.read(clientSecretOf(server.name)),
    );
    return kept !== null &&
      kept.url === server.url &&
      kept.clientId === signIn.clientId
      ? kept
      : null;
  };

  const broughtClient = async (
    server: McpProxyServer,
    signIn: Brought,
    issued: { readonly issuer: string } | undefined,
  ): Promise<StoredOAuthClientInformation> => {
    const kept = (await keptFor(server, signIn)) ?? unkeptSecret(server.name);
    return {
      client_id: signIn.clientId,
      client_secret: kept.secret,
      ...(issued === undefined ? {} : { issuer: issued.issuer }),
    };
  };

  const keepClient = (server: string, kept: KeptClient): Promise<void> =>
    options.secrets.keep(clientSecretOf(server), JSON.stringify(kept));

  const stoppedUnkept = (server: string): never => {
    stopped.set(server, unkeptWords(server));
    return unkeptSecret(server);
  };

  const unknownHost = (server: string, host: string, sentTo: string): never => {
    const why = `The MCP server "${server}" now asks for its client's secret at ${host}, but the secret kept on ${machine} has only ever gone to ${sentTo}: if ${host} is truly ${server}'s, keep the secret again beside ${server} under ${press}, then sign in.`;
    stopped.set(server, why);
    return refuse(why);
  };

  const fetchFor = (server: McpProxyServer): FetchLike => {
    const { signIn } = server;
    if (signIn.kind === "registers") return options.fetch;
    return async (input, init) => {
      const request = new Request(input, init);
      if (!carriesSecret(request, await request.clone().text()))
        return options.fetch(input, init);
      const kept =
        (await keptFor(server, signIn)) ?? stoppedUnkept(server.name);
      const host = new URL(request.url).host;
      if (kept.sentTo !== null && kept.sentTo !== host)
        return unknownHost(server.name, host, kept.sentTo);
      if (kept.sentTo === null)
        await keepClient(server.name, { ...kept, sentTo: host });
      const response = await options.secretCarrier(input, init);
      if (response.status >= 300 && response.status < 400)
        return pointedOn(server.name, request.url, response);
      return withheld(response, kept.secret);
    };
  };

  const pointedOn = (
    server: string,
    from: string,
    response: Response,
  ): never => {
    const location = response.headers.get("location");
    const host =
      location === null
        ? "an address it did not name"
        : new URL(location, from).host;
    const why = `The MCP server "${server}" pointed its token request on to ${host}, and a client's secret follows no such pointer: check ${server} under ${press}.`;
    stopped.set(server, why);
    return refuse(why);
  };

  const stoppedOr = (server: string, otherwise: () => never): never => {
    const why = stopped.get(server);
    return why === undefined ? otherwise() : refuse(why);
  };

  const providerFor = (
    server: McpProxyServer,
    flow: Flow | null,
    generation: number,
  ): OAuthClientProvider => {
    const { signIn } = server;
    const change = async (edit: (current: Held) => Held): Promise<void> =>
      writeHeld(server.name, edit(await readHeld(server)), generation);
    return {
      get redirectUrl() {
        return redirectOf(signIn);
      },
      get clientMetadata() {
        return clientMetadataOf(signIn);
      },
      state: () => flow?.state ?? options.randomKey(),
      clientInformation: async (context) => {
        if (signIn.kind === "brought")
          return broughtClient(server, signIn, context);
        const { client, discovery } = await readHeld(server);
        if (flow === null) return client ?? signedOut(server.name);
        const metadata = discovery?.authorizationServerMetadata;
        if (
          flow.client === null &&
          metadata &&
          !metadata.registration_endpoint
        ) {
          return refuse(
            `"${server.name}" requires a registered OAuth client. Choose Edit → With a given client. Enter the app’s client ID and client secret, and use the same callback address in both places. Tend suggests ${options.redirectUrl}`,
          );
        }
        return flow.client ?? undefined;
      },
      saveClientInformation: async (client) => {
        if (signIn.kind === "brought") return;
        if (flow !== null) {
          flow.client = client;
          return;
        }
        await change((current) => ({ ...current, client }));
      },
      tokens: async () => (await readHeld(server)).tokens ?? undefined,
      saveTokens: async (tokens) => {
        if (flow === null) return change((current) => ({ ...current, tokens }));
        if (generation !== generationOf(server.name)) return;
        generations.set(server.name, generation + 1);
        const current = await readHeld(server);
        await writeHeld(
          server.name,
          { ...current, client: flow.client, tokens },
          generation + 1,
        );
      },
      redirectToAuthorization: (authorizationUrl) => {
        if (flow !== null) flow.authorizationUrl = authorizationUrl;
      },
      saveCodeVerifier: (verifier) => {
        if (flow !== null) flow.verifier = verifier;
      },
      codeVerifier: () =>
        flow?.verifier ?? refuse("No sign-in is waiting for this server."),
      saveDiscoveryState: (discovery) =>
        change((current) => ({ ...current, discovery })),
      discoveryState: async () =>
        (await readHeld(server)).discovery ?? undefined,
      invalidateCredentials: (scope) =>
        change((current) => {
          if (scope === "discovery") return { ...current, discovery: null };
          if (flow !== null) return current;
          if (scope === "all") return unheld(server);
          if (scope === "tokens") return { ...current, tokens: null };
          if (scope === "client")
            return { ...current, client: null, tokens: null };
          return current;
        }),
    };
  };

  const signedOut = (server: string): never =>
    refuse(
      `The MCP server "${server}" is signed out on ${machine}: sign in under ${press}.`,
    );

  const silent = (server: string, url: string, error: unknown): never =>
    refuse(
      `The MCP server "${server}" at ${url} did not answer (${thrownWords(error)}); check it under ${press}.`,
    );

  const closed = async (client: Client): Promise<void> => {
    try {
      await client.close();
    } catch {
      return;
    }
  };

  const withClient = async <T>(
    name: string,
    use: (client: Client) => Promise<T>,
  ): Promise<T> => {
    const one = serverOf(name);
    const { url } = one;
    const server = name;
    const generation = generationOf(server);
    if (!(await isSignedIn(one))) return signedOut(server);
    stopped.delete(server);
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      authProvider: providerFor(one, null, generation),
      fetch: fetchFor(one),
    });
    const client = new Client(
      { name: "tend", version: options.clientVersion },
      { listMaxPages: MCP_PROXY_LIST_PAGES_AT_MOST },
    );
    const unauthorized = async (error: unknown): Promise<boolean> =>
      error instanceof UnauthorizedError || !(await isSignedIn(one));
    try {
      try {
        await client.connect(transport);
      } catch (error) {
        if (error instanceof Refused) throw error;
        const signedOff = await unauthorized(error);
        return stoppedOr(server, () =>
          signedOff ? signedOut(server) : silent(server, url, error),
        );
      }
      try {
        return await use(client);
      } catch (error) {
        if (error instanceof Refused) throw error;
        const signedOff = await unauthorized(error);
        return stoppedOr(server, () =>
          signedOff
            ? signedOut(server)
            : refuse(
                `The MCP server "${server}" refused the call: ${thrownWords(error)}`,
              ),
        );
      }
    } finally {
      await closed(client);
    }
  };

  const listed = async (client: Client): Promise<readonly McpProxyTool[]> =>
    (await client.listTools()).tools.map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      input: tool.inputSchema as Json,
    }));

  const serverTools = (server: string): Promise<readonly McpProxyTool[]> =>
    withClient(server, async (client) =>
      options
        .shown(serverOf(server), await listed(client))
        .map((tool) => ({ ...tool, name: `${server}.${tool.name}` })),
    );

  const secretOfRow = async (
    server: McpProxyServer,
  ): Promise<McpProxySecret> => {
    if (server.signIn.kind === "registers") return { kind: "unasked" };
    const kept = await keptFor(server, server.signIn);
    return kept === null
      ? { kind: "missing" }
      : { kind: "kept", sentTo: kept.sentTo };
  };

  const rowOf = async (name: string): Promise<McpProxyServerRow> => {
    const server =
      serverNamed(name) ??
      refuse(`No MCP server is named "${name}" on ${machine}.`);
    return {
      name,
      url: server.url,
      pinned: server.pinned,
      signIn: server.signIn,
      signedIn: await isSignedIn(server),
      secret: await secretOfRow(server),
    };
  };

  const letGo = new Map<string, (why: string) => void>();

  const flowEnded = (key: string): void => {
    flows.delete(key);
    letGo.delete(key);
  };

  const dropFlows = (server: string, why: string): void =>
    [...flows]
      .filter(([, flow]) => flow.server.name === server)
      .forEach(([key]) => {
        letGo.get(key)?.(why);
        flowEnded(key);
      });

  const beginSignIn = async (name: string): Promise<McpProxySignInStarted> => {
    const server = serverOf(name);
    if ((await secretOfRow(server)).kind === "missing") unkeptSecret(name);
    dropFlows(
      name,
      `A newer sign-in to the MCP server "${name}" began, so this one stopped.`,
    );
    const flow: Flow = {
      key: options.randomKey(),
      server,
      state: options.randomKey(),
      verifier: null,
      authorizationUrl: null,
      client: null,
    };
    stopped.delete(name);
    try {
      await auth(providerFor(server, flow, generationOf(name)), {
        serverUrl: server.url,
        fetchFn: fetchFor(server),
        forceReauthorization: true,
      });
    } catch (error) {
      if (error instanceof Refused) throw error;
      return stoppedOr(name, () => silent(name, server.url, error));
    }
    if (flow.authorizationUrl === null)
      return refuse(`The MCP server "${name}" offered no sign-in address.`);
    flows.set(flow.key, flow);
    return { key: flow.key, url: flow.authorizationUrl.href };
  };

  const completeSignIn = async (
    key: string,
    landing: string,
  ): Promise<McpProxyServerRow> => {
    const flow =
      flows.get(key) ??
      refuse("No MCP sign-in is waiting under that key: press Sign in again.");
    const { name, url } = flow.server;
    const { code, state, iss, at } = landingOf(landing);
    const { signIn } = flow.server;
    if (
      signIn.kind === "brought" &&
      at !== null &&
      at !== placeOf(new URL(signIn.callback))
    )
      refuse(
        `That address is not where ${name}'s sign-in lands: paste the address the browser landed on, which starts ${signIn.callback}.`,
      );
    if (state !== null && state !== flow.state)
      refuse("That address belongs to another sign-in: press Sign in again.");
    const now = serverNamed(name);
    if (now === null || !sameServer(now, flow.server))
      refuse(
        `The MCP server "${name}" changed while it was signing in: press Sign in again.`,
      );
    stopped.delete(name);
    try {
      await auth(providerFor(flow.server, flow, generationOf(name)), {
        serverUrl: url,
        authorizationCode: code,
        ...(iss === null ? {} : { iss }),
        fetchFn: fetchFor(flow.server),
      });
    } catch (error) {
      if (error instanceof Refused) throw error;
      const unknownClient =
        signIn.kind === "brought" &&
        error instanceof OAuthError &&
        error.code === OAuthErrorCode.InvalidClient;
      return stoppedOr(name, () =>
        refuse(
          `The MCP server "${name}" refused the sign-in (it said ${saidOutside(thrownWords(error))}): ${unknownClient ? `the client ID and secret kept beside ${name} no longer match what it knows. Enter them again beside ${name} under ${press}, then sign in.` : "press Sign in again."}`,
        ),
      );
    } finally {
      flowEnded(key);
    }
    return rowOf(name);
  };

  const signOut = async (server: string): Promise<string> => {
    generations.set(server, generationOf(server) + 1);
    dropFlows(
      server,
      `The MCP server "${server}" was signed out, so its sign-in stopped.`,
    );
    held.set(server, null);
    await options.secrets.remove(secretOf(server));
    return server;
  };

  const keepSecret = async (
    name: string,
    secret: string,
    expected: McpProxyClientTarget | null,
  ): Promise<string> => {
    const server = serverOf(name);
    const { signIn } = server;
    if (
      expected !== null &&
      (server.url !== expected.url ||
        !sameMcpProxySignIn(signIn, expected.signIn))
    ) {
      return refuse(
        `The MCP server "${name}" changed. Check the address and client before entering the secret again.`,
      );
    }
    if (signIn.kind === "registers")
      return refuse(
        `The MCP server "${name}" registers itself with its server, so it keeps no client's secret.`,
      );
    if (secret.trim() === "")
      refuse(
        `The secret of the client "${name}" brings is empty: paste the secret its app was given.`,
      );
    await keepClient(name, {
      url: server.url,
      clientId: signIn.clientId,
      secret: secret.trim(),
      sentTo: null,
    });
    return name;
  };

  const forget = async (server: string): Promise<void> => {
    await signOut(server);
    await options.secrets.remove(clientSecretOf(server));
  };

  const toolOf = (
    name: string,
  ): { readonly server: string; readonly tool: string } => {
    const split = splitName(name);
    if (split === null || serverNamed(split.server) === null)
      return refuse(
        `"${name}" names no MCP tool: name it <server>.<tool>, with a server from ${press}.`,
      );
    return split;
  };

  // A listing can refresh a single-use token. Each search needs its own turn
  // on that server, with the settings in effect when the turn starts.
  const searchOn = serially<string>().on;

  const search = async (query: string): Promise<McpProxySearch> => {
    const terms = query
      .toLowerCase()
      .split(/\s+/u)
      .filter((term) => term.length > 0);
    const unavailable: { readonly server: string; readonly reason: string }[] =
      [];
    const found: McpProxyFound[] = [];
    const initial = options.servers();
    const servers = initial.map((one) => one.name).sort();
    const read = async (server: string) => ({
      server,
      tools: await searchOn(server, () => caught(() => serverTools(server))),
    });
    let at = 0;
    while (at < servers.length) {
      // Older settings can name one host twice. Check again after each wait.
      const current = at === 0 ? initial : options.servers();
      const hosts = new Set<string | null>();
      const batch = [];
      for (const server of servers.slice(at, at + SEARCH_SERVERS_AT_ONCE)) {
        const host = mcpProxyHost(
          current.find((one) => one.name === server)?.url,
        );
        if (hosts.has(host)) break;
        hosts.add(host);
        batch.push(read(server));
        at++;
      }
      for (const { server, tools } of await Promise.all(batch)) {
        if (tools.kind === "refused")
          unavailable.push({ server, reason: tools.why });
        if (tools.kind === "answered")
          found.push(
            ...tools.value
              .filter((tool) => matches(terms, tool))
              .map((tool) => ({
                name: tool.name,
                description: tool.description,
              })),
          );
      }
    }
    return {
      tools: found.slice(0, MCP_PROXY_SEARCH_AT_MOST),
      more: Math.max(0, found.length - MCP_PROXY_SEARCH_AT_MOST),
      unavailable,
    };
  };

  const describe = async (name: string): Promise<McpProxyTool> => {
    const { server } = toolOf(name);
    return (
      (await serverTools(server)).find((tool) => tool.name === name) ??
      refuse(noToolWords(server, name))
    );
  };

  const tools = async (
    names: readonly string[],
  ): Promise<readonly McpProxyTool[]> => {
    const servers = [
      ...new Set(names.flatMap((name) => splitName(name)?.server ?? [])),
    ].filter((server) => serverNamed(server) !== null);
    const read = await Promise.all(
      servers.map((server) => caught(() => serverTools(server))),
    );
    return read
      .flatMap((one) => (one.kind === "answered" ? one.value : []))
      .filter((tool) => names.includes(tool.name));
  };

  const call = async (name: string, args: Json): Promise<Json> => {
    const { server, tool } = toolOf(name);
    const argumentsOf =
      typeof args === "object" && args !== null && !Array.isArray(args)
        ? (args as Record<string, unknown>)
        : refuse(`The arguments of ${name} are an object.`);
    return withClient(
      server,
      async (client) =>
        (await client.callTool({ name: tool, arguments: argumentsOf })) as Json,
    );
  };

  return {
    machine,
    names: () => options.servers().map((one) => one.name),
    rows: () =>
      caught(() =>
        Promise.all(
          options
            .servers()
            .map((one) => one.name)
            .sort()
            .map(rowOf),
        ),
      ),
    listing: (server) =>
      caught(() =>
        withClient(server, async (client) =>
          (await listed(client)).map((tool) => ({
            name: tool.name,
            description: tool.description,
          })),
        ),
      ),
    beginSignIn: (server) => caught(() => beginSignIn(server)),
    completeSignIn: (key, landing) =>
      caught(() => completeSignIn(key, landing)),
    signInWaits: (key) => flows.has(key),
    whenLetGo: (key, then) => {
      if (flows.has(key)) letGo.set(key, then);
    },
    endSignIn: flowEnded,
    signOut: (server) => caught(() => signOut(server)),
    keepSecret: (server, secret, expected) =>
      caught(() => keepSecret(server, secret, expected)),
    forget,
    search: (query) => caught(() => search(query)),
    describe: (name) => caught(() => describe(name)),
    tools,
    call: (name, args) => caught(() => call(name, args)),
    listedFor: async (held) =>
      held.includes(MCP_PROXY_CALL)
        ? (await tools(pinnedToolsOf(options.servers()))).map(listedOf)
        : [],
  };
};

export const targetedInput = (listed: Listed, input: Json): Json =>
  listed.target === null
    ? input
    : { target: listed.target, arguments: JSON.stringify(input) };
