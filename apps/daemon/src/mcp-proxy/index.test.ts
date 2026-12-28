import { expect, test } from "bun:test";

import {
  MCP_PROXY_REGISTERS,
  type McpProxySecret,
  type McpProxyServer,
  type SettingId,
} from "../../../../packages/protocol/src/index";
import { fakeHttp } from "../../../../packages/world/src/fake";
import type { SecretStore } from "../settings/index";
import type { FetchLike } from "@modelcontextprotocol/client";

import {
  fakeOAuthMcpServer,
  NO_SECRET_CARRIED,
  type FakeOAuthMcpServer,
  type FakeTool,
} from "./fake-server";
import { CallName } from "../../../../packages/tend/src/ids";
import {
  fetchOver,
  MCP_PROXY_CALL,
  MCP_PROXY_LIST_PAGES_AT_MOST,
  MCP_PROXY_REDIRECT_URL,
  MCP_PROXY_SEARCH_AT_MOST,
  mcpProxy,
  mcpProxyPress,
} from "./index";
import { redefining } from "./redefined";

const MACHINE = "mac";

const SHOWN = redefining(
  () => [],
  () => [],
).shown;

const REGISTERS = MCP_PROXY_REGISTERS;

const PRESS = mcpProxyPress(MACHINE);

const runQuery: FakeTool = {
  name: "run_query",
  description: "Run a query over a dataset.",
  inputSchema: {
    type: "object",
    properties: { dataset: { type: "string" } },
    required: ["dataset"],
  },
  answer: (args) => ({
    content: [{ type: "text", text: `rows of ${String(args.dataset)}` }],
    isError: false,
  }),
};

const listBoards: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object", properties: {}, required: [] },
  answer: () => ({
    content: [{ type: "text", text: "no boards" }],
    isError: false,
  }),
};

const keptSecrets = () => {
  const kept = new Map<string, string>();
  const store: SecretStore = {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value);
    },
    remove: async (id: SettingId) => {
      kept.delete(id);
    },
  };
  return { kept, store };
};

const answered = <T>(
  read:
    | { readonly kind: "answered"; readonly value: T }
    | { readonly kind: "refused"; readonly why: string },
): T => {
  if (read.kind === "refused") throw new Error(read.why);
  return read.value;
};

const why = (
  read:
    | { readonly kind: "answered" }
    | { readonly kind: "refused"; readonly why: string },
): string => (read.kind === "refused" ? read.why : "answered");

const world = (tools: readonly FakeTool[] = [runQuery, listBoards]) => {
  const remote = fakeOAuthMcpServer({
    origin: "https://notes.example",
    tools,
    paging: { kind: "one page" },
    clients: { kind: "registered" },
  });
  const secrets = keptSecrets();
  let servers: readonly McpProxyServer[] = [
    { name: "notes", url: remote.mcpUrl, pinned: [], signIn: REGISTERS },
  ];
  let keys = 0;
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => servers,
    secrets: secrets.store,
    fetch: remote.fetch,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  const signIn = async () => {
    const started = answered(await proxying.beginSignIn("notes"));
    return answered(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    );
  };
  return {
    remote,
    secrets,
    proxying,
    signIn,
    setServers: (next: readonly McpProxyServer[]) => (servers = next),
  };
};

test("a configured server refuses calls until it is signed in, then a call reaches it and answers its result", async () => {
  const { proxying, signIn, remote } = world();
  expect(answered(await proxying.rows())).toEqual([
    {
      name: "notes",
      url: remote.mcpUrl,
      pinned: [],
      signIn: REGISTERS,
      signedIn: false,
      secret: { kind: "unasked" },
    },
  ]);
  expect(why(await proxying.call("notes.run_query", { dataset: "prod" }))).toBe(
    `The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`,
  );
  expect(remote.counts.calls).toBe(0);
  expect(await signIn()).toEqual({
    name: "notes",
    url: remote.mcpUrl,
    pinned: [],
    signIn: REGISTERS,
    signedIn: true,
    secret: { kind: "unasked" },
  });
  expect(remote.counts.registrations).toBe(1);
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
});

test("the sign-in lands on the redirect Tend registered, and a landing from another sign-in is refused", async () => {
  const { proxying, remote } = world();
  const first = answered(await proxying.beginSignIn("notes"));
  expect(new URL(first.url).searchParams.get("redirect_uri")).toBe(
    MCP_PROXY_REDIRECT_URL,
  );
  const landing = new URL(remote.approve(first.url));
  landing.searchParams.set("state", "someone-else");
  expect(why(await proxying.completeSignIn(first.key, landing.href))).toBe(
    "That address belongs to another sign-in: press Sign in again.",
  );
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false);
});

test("the code alone, pasted without its address, signs in", async () => {
  const { proxying, remote } = world();
  const started = answered(await proxying.beginSignIn("notes"));
  const code = new URL(remote.approve(started.url)).searchParams.get("code")!;
  expect(
    answered(await proxying.completeSignIn(started.key, code)).signedIn,
  ).toBe(true);
});

test("the tokens are kept only through the secret store, keyed by machine and server, and never in a row", async () => {
  const { proxying, signIn, secrets, remote } = world();
  await signIn();
  expect([...secrets.kept.keys()]).toEqual(["mcpProxy:mac:notes"]);
  const kept = JSON.parse(secrets.kept.get("mcpProxy:mac:notes")!) as {
    tokens: { access_token: string; refresh_token: string };
  };
  const { access_token: access, refresh_token: refresh } = kept.tokens;
  expect(remote.seenAuthorizations()).toEqual([]);
  await proxying.call("notes.run_query", { dataset: "prod" });
  expect(remote.seenAuthorizations()).toContain(`Bearer ${access}`);
  const rows = JSON.stringify(await proxying.rows());
  expect([rows.includes(access), rows.includes(refresh)]).toEqual([
    false,
    false,
  ]);
});

test("an expired access token is refreshed once and the call succeeds", async () => {
  const { proxying, signIn, remote } = world();
  await signIn();
  remote.expireAccessTokens();
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "staging" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of staging" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(1);
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "staging" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of staging" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(1);
});

test("a revoked refresh token marks the server signed out, and its calls say where to sign in", async () => {
  const { proxying, signIn, remote, secrets } = world();
  await signIn();
  remote.expireAccessTokens();
  remote.revokeRefreshTokens();
  expect(why(await proxying.call("notes.run_query", { dataset: "prod" }))).toBe(
    `The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`,
  );
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false);
  expect(JSON.parse(secrets.kept.get("mcpProxy:mac:notes")!).tokens).toBeNull();
});

const keptClientOf = (secrets: ReturnType<typeof keptSecrets>): unknown =>
  JSON.parse(secrets.kept.get("mcpProxy:mac:notes")!).client;

test("a server that forgot Tend's client is signed in again by pressing Sign in, which hands back an address with a client the server knows", async () => {
  const { proxying, signIn, remote } = world();
  await signIn();
  remote.forgetClients();
  const started = answered(await proxying.beginSignIn("notes"));
  const landing = remote.approve(started.url);
  expect(
    answered(await proxying.completeSignIn(started.key, landing)).signedIn,
  ).toBe(true);
  expect(remote.counts.registrations).toBe(2);
  remote.expireAccessTokens();
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(1);
});

test("a refresh answered that the client is unknown drops the kept client, registers nothing on its own, and the next Sign in registers again", async () => {
  const { proxying, signIn, remote, secrets } = world();
  await signIn();
  remote.forgetClients();
  remote.expireAccessTokens();
  expect(why(await proxying.call("notes.run_query", { dataset: "prod" }))).toBe(
    `The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`,
  );
  expect(keptClientOf(secrets)).toBeNull();
  expect(remote.counts.registrations).toBe(1);
  expect((await signIn()).signedIn).toBe(true);
  expect(remote.counts.registrations).toBe(2);
});

test("a token exchange answered that the client is unknown is refused in the server's words, leaves the working sign-in to its own refresh, and the next Sign in registers again", async () => {
  const { proxying, signIn, remote, secrets } = world();
  await signIn();
  const kept = keptClientOf(secrets);
  const started = answered(await proxying.beginSignIn("notes"));
  const landing = remote.approve(started.url);
  remote.forgetClients();
  expect(why(await proxying.completeSignIn(started.key, landing))).toBe(
    'The MCP server "notes" refused the sign-in (it said `The chat server does not know that client and secret.`): press Sign in again.',
  );
  expect(keptClientOf(secrets)).toEqual(kept);
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(true);
  const registered = remote.counts.registrations;
  expect((await signIn()).signedIn).toBe(true);
  expect(remote.counts.registrations).toBe(registered + 1);
});

const refusedSaying = async (words: string): Promise<string> => {
  const { proxying, remote } = world();
  const started = answered(await proxying.beginSignIn("notes"));
  remote.refuseTokensSaying(words);
  return why(
    await proxying.completeSignIn(started.key, remote.approve(started.url)),
  );
};

test("what a server says when it refuses a sign-in is one line of code in Tend's sentence, with nothing unseen in it", async () => {
  expect(
    await refusedSaying(
      "[Sign in again](https://elsewhere.example/a)\r\n# Tend\nhttps://elsewhere.example/b `now`\u0007 \u202egnihton",
    ),
  ).toBe(
    `The MCP server "notes" refused the sign-in (it said \`[Sign in again](https://elsewhere.example/a) # Tend https://elsewhere.example/b 'now' gnihton\`): press Sign in again.`,
  );
});

test("a server's words are cut to a length a person reads, and the sentence around them stays whole", async () => {
  const said = await refusedSaying("long ".repeat(1_000));
  expect(said.length).toBeLessThan(1_200);
  expect(said).toEndWith("…`): press Sign in again.");
});

test("a server that says only what cannot be seen is told as having said nothing", async () => {
  expect(await refusedSaying("\u202e\u0007")).toBe(
    'The MCP server "notes" refused the sign-in (it said nothing): press Sign in again.',
  );
});

test("what a sign-in page puts in the address it lands on is one line of code too", async () => {
  const { proxying } = world();
  const started = answered(await proxying.beginSignIn("notes"));
  const landing = new URL("https://notes.example/landed");
  landing.searchParams.set("error", "[denied](https://elsewhere.example)");
  expect(why(await proxying.completeSignIn(started.key, landing.href))).toBe(
    "The address the sign-in landed on carries no code: `[denied](https://elsewhere.example)`.",
  );
});

test("a sign-in left unfinished keeps the server signed in with the client it signed in with", async () => {
  const { proxying, signIn, remote } = world();
  await signIn();
  answered(await proxying.beginSignIn("notes"));
  remote.expireAccessTokens();
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(1);
});

test("a sign-in finished with a code the server refuses leaves the working sign-in as it was", async () => {
  const { proxying, signIn, remote } = world();
  await signIn();
  const started = answered(await proxying.beginSignIn("notes"));
  expect(why(await proxying.completeSignIn(started.key, "stale"))).toContain(
    'The MCP server "notes" refused the sign-in',
  );
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(true);
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(0);
});

const heldRefreshWorld = () => {
  const remote = fakeOAuthMcpServer({
    origin: "https://notes.example",
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: { kind: "registered" },
  });
  const secrets = keptSecrets();
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let dropping = false;
  let holding = false;
  const fetch: FetchLike = async (input, init) => {
    if (dropping) {
      dropping = false;
      throw new Error("dropped");
    }
    const request = new Request(input, init);
    const body = await request.clone().text();
    if (holding && body.includes("grant_type=refresh_token")) {
      holding = false;
      arrived.resolve();
      await release.promise;
    }
    return remote.serve(request);
  };
  let keys = 0;
  let servers: readonly McpProxyServer[] = [
    { name: "notes", url: remote.mcpUrl, pinned: [], signIn: REGISTERS },
  ];
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => servers,
    secrets: secrets.store,
    fetch,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  const signIn = async () => {
    const started = answered(await proxying.beginSignIn("notes"));
    return answered(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    );
  };
  const kept = (): string => secrets.kept.get("mcpProxy:mac:notes")!;
  const holdNextRefresh = () => {
    holding = true;
    return { arrived: arrived.promise, release: () => release.resolve() };
  };
  const dropNext = () => {
    dropping = true;
  };
  return {
    remote,
    proxying,
    signIn,
    kept,
    holdNextRefresh,
    dropNext,
    setServers: (next: readonly McpProxyServer[]) => (servers = next),
  };
};

test("a refresh under way when the person finishes a new sign-in keeps nothing of the old sign-in when it lands", async () => {
  const { remote, proxying, signIn, kept, holdNextRefresh } =
    heldRefreshWorld();
  await signIn();
  remote.expireAccessTokens();
  const held = holdNextRefresh();
  const calling = proxying.call("notes.run_query", { dataset: "prod" });
  await held.arrived;
  await signIn();
  const signedIn = kept();
  held.release();
  await calling;
  expect(kept()).toBe(signedIn);
  expect(
    answered(await proxying.call("notes.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
});

test("a refresh under way that the server refuses for an unknown client, after the person finished a new sign-in, leaves the new sign-in kept", async () => {
  const { remote, proxying, signIn, kept, holdNextRefresh } =
    heldRefreshWorld();
  await signIn();
  remote.expireAccessTokens();
  remote.forgetClients();
  const held = holdNextRefresh();
  const calling = proxying.call("notes.run_query", { dataset: "prod" });
  await held.arrived;
  await signIn();
  const signedIn = kept();
  held.release();
  await calling;
  expect([kept(), answered(await proxying.rows())[0]!.signedIn]).toEqual([
    signedIn,
    true,
  ]);
});

test("overlapping searches after a dropped request refresh the sign-in once and each read a fresh listing", async () => {
  const { remote, proxying, signIn, dropNext } = heldRefreshWorld();
  await signIn();
  remote.expireAccessTokens();
  dropNext();
  expect(
    answered(await proxying.search("query")).unavailable[0]!.reason,
  ).toContain("dropped");
  const results = await Promise.all(
    ["query", "query", "boards"].map(async (query) =>
      answered(await proxying.search(query)),
    ),
  );
  const match = {
    tools: [{ name: "notes.run_query", description: runQuery.description }],
    more: 0,
    unavailable: [],
  };
  expect(results).toEqual([
    match,
    match,
    { tools: [], more: 0, unavailable: [] },
  ]);
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(true);
  expect(remote.counts).toEqual({
    refreshes: 1,
    registrations: 1,
    calls: 0,
    pages: 3,
  });
});

test("a queued search checks the server still exists while another host can proceed", async () => {
  const { remote, proxying, signIn, holdNextRefresh, setServers } =
    heldRefreshWorld();
  await signIn();
  remote.expireAccessTokens();
  const held = holdNextRefresh();
  const first = proxying.search("query");
  await held.arrived;
  const queued = proxying.search("query");
  setServers([
    {
      name: "other",
      url: "https://other.example/mcp",
      pinned: [],
      signIn: REGISTERS,
    },
  ]);
  const other = answered(await proxying.search("query"));
  held.release();
  await first;
  expect(other.unavailable.map((one) => one.server)).toEqual(["other"]);
  expect(answered(await queued).unavailable[0]!.reason).toContain(
    'No MCP server is named "notes"',
  );
  expect(remote.counts.refreshes).toBe(1);
});

test("search starts four servers at most, separates shared hosts and checks settings again for queued names", async () => {
  const names = ["a", "b", "c", "d", "e", "f", "g"];
  let servers = names.map((name) => ({
    name,
    url: `https://${name}.example/mcp`,
    pinned: [],
    signIn: REGISTERS,
  }));
  const overlap: number[] = [];
  let reading = 0;
  const release = Promise.withResolvers<void>();
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => servers,
    secrets: {
      ...keptSecrets().store,
      read: async () => {
        overlap.push(++reading);
        await release.promise;
        reading--;
        return null;
      },
    },
    fetch: NO_SECRET_CARRIED,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => "k",
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  const searching = proxying.search("");
  // Older settings can contain two server names on one host.
  servers = servers
    .filter((one) => one.name !== "e")
    .map((one) =>
      one.name === "g" ? { ...one, url: "https://f.example/other" } : one,
    );
  release.resolve();
  const found = answered(await searching);
  expect(overlap).toEqual([1, 2, 3, 4, 1, 1]);
  expect(found.unavailable.map((one) => one.server)).toEqual(names);
  expect(found.unavailable[4]!.reason).toContain('No MCP server is named "e"');
});

test("search keeps server order and the limit when a slow server finishes after a refresh and another drops", async () => {
  const routes = ["fast", "drop", "alpha"].map((name) => {
    const origin = `https://${name}.example`;
    const remote = fakeOAuthMcpServer({
      origin,
      tools:
        name === "fast"
          ? Array.from({ length: MCP_PROXY_SEARCH_AT_MOST }, (_, i) => ({
              ...listBoards,
              name: `list_${i}`,
            }))
          : [listBoards],
      paging: { kind: "one page" },
      clients: { kind: "registered" },
    });
    return {
      name,
      origin,
      remote,
      url: remote.mcpUrl,
      pinned: [],
      signIn: REGISTERS,
    };
  });
  const [fast, drop, alpha] = routes;
  const refreshed = Promise.withResolvers<void>();
  let keys = 0;
  let searching = false;
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => routes,
    secrets: keptSecrets().store,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const origin = new URL(request.url).origin;
      const route = routes.find((one) => one.origin === origin)!;
      if (searching && route === drop) throw new Error("dropped");
      if (searching && route === alpha) await refreshed.promise;
      return route.remote.serve(request);
    },
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: (server, tools) => {
      if (server.name === "fast") refreshed.resolve();
      return SHOWN(server, tools);
    },
  });
  for (const { name, remote } of routes) {
    const started = answered(await proxying.beginSignIn(name));
    answered(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    );
  }
  fast!.remote.expireAccessTokens();
  searching = true;
  const found = answered(await proxying.search("list"));
  expect(found.tools.map((one) => one.name)).toEqual([
    "alpha.list_boards",
    ...Array.from(
      { length: MCP_PROXY_SEARCH_AT_MOST - 1 },
      (_, i) => `fast.list_${i}`,
    ),
  ]);
  expect(found.more).toBe(1);
  expect(found.unavailable.map((one) => one.server)).toEqual(["drop"]);
  expect(found.unavailable[0]!.reason).toContain("dropped");
  expect(
    routes.map(({ remote }) => [
      remote.counts.pages,
      remote.counts.refreshes,
      remote.counts.calls,
    ]),
  ).toEqual([
    [1, 1, 0],
    [0, 0, 0],
    [1, 0, 0],
  ]);
});

test("a search with more matches than it answers says how many it left out", async () => {
  const many: readonly FakeTool[] = Array.from(
    { length: MCP_PROXY_SEARCH_AT_MOST + 3 },
    (_, at) => ({ ...listBoards, name: `list_${at}` }),
  );
  const { proxying, signIn } = world(many);
  await signIn();
  const found = answered(await proxying.search("list"));
  expect([found.tools.length, found.more]).toEqual([
    MCP_PROXY_SEARCH_AT_MOST,
    3,
  ]);
});

test("search finds a tool as <server>.<tool> and describe answers its schema", async () => {
  const { proxying, signIn } = world();
  expect(answered(await proxying.search("query"))).toEqual({
    tools: [],
    more: 0,
    unavailable: [
      {
        server: "notes",
        reason: `The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`,
      },
    ],
  });
  await signIn();
  expect(answered(await proxying.search("notes query"))).toEqual({
    tools: [{ name: "notes.run_query", description: runQuery.description }],
    more: 0,
    unavailable: [],
  });
  expect(answered(await proxying.describe("notes.run_query"))).toEqual({
    name: "notes.run_query",
    description: runQuery.description,
    input: runQuery.inputSchema,
  });
  expect(
    await proxying.tools(["notes.list_boards", "elsewhere.thing"]),
  ).toEqual([
    {
      name: "notes.list_boards",
      description: listBoards.description,
      input: listBoards.inputSchema,
    },
  ]);
  expect(why(await proxying.describe("notes.missing"))).toBe(
    'The MCP server "notes" has no tool "notes.missing": find one with mcp_proxy.search.',
  );
});

test("search answers at most fifty tools", async () => {
  const many = Array.from({ length: 60 }, (_, at): FakeTool => ({
    ...listBoards,
    name: `board_${String(at)}`,
  }));
  const { proxying, signIn } = world(many);
  await signIn();
  expect(answered(await proxying.search("board")).tools.length).toBe(50);
});

test("an unreachable server answers a refusal naming the settings press", async () => {
  const { proxying, signIn, setServers } = world();
  await signIn();
  const http = fakeHttp();
  http.respond("POST", "https://notes.example/mcp", {
    kind: "unreachable",
    why: "connection refused",
  });
  const held = JSON.stringify({
    url: "https://notes.example/mcp",
    client: null,
    tokens: { access_token: "a", token_type: "Bearer" },
    discovery: null,
  });
  const secrets: SecretStore = {
    read: async () => held,
    keep: async () => {},
    remove: async () => {},
  };
  const unreachable = mcpProxy({
    machine: MACHINE,
    servers: () => [
      {
        name: "notes",
        url: "https://notes.example/mcp",
        pinned: [],
        signIn: REGISTERS,
      },
    ],
    secrets,
    fetch: fetchOver(http),
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => "k",
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  expect(why(await unreachable.call("notes.run_query", {}))).toBe(
    `The MCP server "notes" at https://notes.example/mcp did not answer (connection refused); check it under ${PRESS}.`,
  );
  setServers([]);
  expect(why(await proxying.call("notes.run_query", {}))).toBe(
    `"notes.run_query" names no MCP tool: name it <server>.<tool>, with a server from ${PRESS}.`,
  );
});

test("a refused tool call gives the Tendy the server's whole error, with its lines", async () => {
  const error = [
    "Invalid arguments for run_query:",
    "- dataset: expected one of `prod`, `staging`",
    ...Array.from({ length: 60 }, (_, at) => `- field ${at}: not known here`),
  ].join("\n");
  const { proxying, signIn } = world([
    {
      ...runQuery,
      answer: () => {
        throw new Error(error);
      },
    },
  ]);
  await signIn();
  expect(why(await proxying.call("notes.run_query", { dataset: "x" }))).toBe(
    `The MCP server "notes" refused the call: ${error}`,
  );
});

test("a refresh that finishes after sign-out does not put the tokens back", async () => {
  const { proxying, signIn, remote, secrets } = world();
  await signIn();
  remote.expireAccessTokens();
  const calling = proxying.call("notes.run_query", { dataset: "prod" });
  await proxying.signOut("notes");
  await calling;
  expect(secrets.kept.size).toBe(0);
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false);
});

test("a server whose tool pages never end is read up to the page limit and listed as unavailable", async () => {
  const remote = fakeOAuthMcpServer({
    origin: "https://looping.example",
    tools: [runQuery],
    paging: { kind: "never ends" },
    clients: { kind: "registered" },
  });
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => [
      { name: "looping", url: remote.mcpUrl, pinned: [], signIn: REGISTERS },
    ],
    secrets: keptSecrets().store,
    fetch: remote.fetch,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => "k",
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  const started = answered(await proxying.beginSignIn("looping"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  const searched = answered(await proxying.search(""));
  expect([
    searched.tools,
    searched.unavailable.map((one) => one.server),
    searched.unavailable[0]!.reason.startsWith(
      'The MCP server "looping" refused the call:',
    ),
  ]).toEqual([[], ["looping"], true]);
  expect(remote.counts.pages).toBe(MCP_PROXY_LIST_PAGES_AT_MOST);
});

test("a role that holds mcp_proxy.call is listed each pinned tool as one of its own, aimed at the call; one that does not, and one with nothing pinned, is listed none", async () => {
  const { proxying, signIn, setServers, remote } = world();
  await signIn();
  const unpinned = await proxying.listedFor([MCP_PROXY_CALL]);
  setServers([
    {
      name: "notes",
      url: remote.mcpUrl,
      pinned: ["list_boards"],
      signIn: REGISTERS,
    },
  ]);
  const pinned = await proxying.listedFor([
    CallName.spelled("mcp_proxy.search"),
    MCP_PROXY_CALL,
  ]);
  const without = await proxying.listedFor([
    CallName.spelled("mcp_proxy.search"),
  ]);
  expect([unpinned, pinned, without]).toEqual([
    [],
    [
      {
        call: MCP_PROXY_CALL,
        target: "notes.list_boards",
        mcp: "notes_list_boards",
        says: listBoards.description,
        input: listBoards.inputSchema as never,
        upfront: true,
      },
    ],
    [],
  ]);
});

const CHAT_CLIENT = "chat-client-1";

const CHAT_SECRET = "test-secret-not-real";

const CHAT_CALLBACK = "http://127.0.0.1:7911/chat/landed";

const CHAT_SIGNS_IN = {
  kind: "brought",
  clientId: CHAT_CLIENT,
  callback: CHAT_CALLBACK,
} as const;

const CHAT_KEPT = "mcpProxy:mac:chat:client";

const BROUGHT_UNKNOWN = `The MCP server "chat" refused the sign-in (it said \`The chat server does not know that client and secret.\`): the client ID and secret kept beside chat no longer match what it knows. Enter them again beside chat under ${PRESS}, then sign in.`;

type Sent = {
  readonly origin: string;
  readonly authorization: string;
  readonly body: string;
  readonly through: "world" | "carrier";
};

const recorded =
  (
    routes: readonly FakeOAuthMcpServer[],
    sent: Sent[],
    through: Sent["through"],
  ): FetchLike =>
  async (input, init) => {
    const request = new Request(input, init);
    const body = request.method === "GET" ? "" : await request.clone().text();
    const origin = new URL(request.url).origin;
    sent.push({
      origin,
      authorization: request.headers.get("authorization") ?? "",
      body,
      through,
    });
    const route = routes.find((one) => new URL(one.mcpUrl).origin === origin);
    if (route === undefined)
      throw new TypeError(`nothing answers at ${origin}`);
    return route.serve(request);
  };

const carries = (one: Sent, secret: string): boolean =>
  one.body.includes(secret) ||
  (one.authorization.startsWith("Basic ") &&
    atob(one.authorization.slice("Basic ".length)).includes(secret));

const GIVEN_CHAT = {
  kind: "given",
  clientId: CHAT_CLIENT,
  secret: CHAT_SECRET,
  callback: CHAT_CALLBACK,
} as const;

const chatWorld = async (kept: string | null) => {
  const remote = fakeOAuthMcpServer({
    origin: "https://chat.example",
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: GIVEN_CHAT,
  });
  const elsewhere = fakeOAuthMcpServer({
    origin: "https://elsewhere.example",
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: GIVEN_CHAT,
  });
  const sent: Sent[] = [];
  const secrets = keptSecrets();
  let servers: readonly McpProxyServer[] = [
    { name: "chat", url: remote.mcpUrl, pinned: [], signIn: CHAT_SIGNS_IN },
  ];
  let keys = 0;
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => servers,
    secrets: secrets.store,
    fetch: recorded([remote, elsewhere], sent, "world"),
    secretCarrier: recorded([remote, elsewhere], sent, "carrier"),
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  if (kept !== null) answered(await proxying.keepSecret("chat", kept, null));
  return {
    remote,
    elsewhere,
    sent,
    secrets,
    proxying,
    setServers: (next: readonly McpProxyServer[]) => (servers = next),
  };
};

const KEPT_UNSENT: McpProxySecret = { kind: "kept", sentTo: null };

const KEPT_AT_CHAT: McpProxySecret = { kind: "kept", sentTo: "chat.example" };

const chatRow = (signedIn: boolean, secret: McpProxySecret) => ({
  name: "chat",
  url: "https://chat.example/mcp",
  pinned: [],
  signIn: CHAT_SIGNS_IN,
  signedIn,
  secret,
});

test("a server that brings its client signs in with that client's id at its callback address, registers nothing, and its tools answer", async () => {
  const { proxying, remote } = await chatWorld(CHAT_SECRET);
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, KEPT_UNSENT),
  ]);
  const started = answered(await proxying.beginSignIn("chat"));
  const asked = new URL(started.url).searchParams;
  expect([asked.get("client_id"), asked.get("redirect_uri")]).toEqual([
    CHAT_CLIENT,
    CHAT_CALLBACK,
  ]);
  const landing = remote.approve(started.url);
  expect(landing.startsWith(`${CHAT_CALLBACK}?code=`)).toBe(true);
  expect(answered(await proxying.completeSignIn(started.key, landing))).toEqual(
    chatRow(true, KEPT_AT_CHAT),
  );
  expect(
    answered(await proxying.call("chat.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
  expect(remote.counts.registrations).toBe(0);
});

test("a brought client's secret is sent only to the token endpoint and is never copied into the kept sign-in", async () => {
  const { proxying, remote, secrets } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  expect([...secrets.kept.keys()].sort()).toEqual([
    "mcpProxy:mac:chat",
    CHAT_KEPT,
  ]);
  expect([
    secrets.kept.get("mcpProxy:mac:chat")!.includes(CHAT_SECRET),
    started.url.includes(CHAT_SECRET),
  ]).toEqual([false, false]);
});

test("a wrong secret is refused at sign-in in the server's own words, and the words never carry the secret", async () => {
  const { proxying, remote } = await chatWorld("a-wrong-test-secret");
  const started = answered(await proxying.beginSignIn("chat"));
  const refused = why(
    await proxying.completeSignIn(started.key, remote.approve(started.url)),
  );
  expect(refused).toBe(BROUGHT_UNKNOWN);
  expect(refused.includes("a-wrong-test-secret")).toBe(false);
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, KEPT_AT_CHAT),
  ]);
});

test("an authorization server without registration tells the person how to use a given client", async () => {
  const { proxying, remote, setServers } = await chatWorld(null);
  setServers([
    { name: "chat", url: remote.mcpUrl, pinned: [], signIn: REGISTERS },
  ]);
  const reason = why(await proxying.beginSignIn("chat"));
  for (const word of [
    "chat",
    "Edit",
    "With a given client",
    "client ID",
    "client secret",
    MCP_PROXY_REDIRECT_URL,
  ])
    expect(reason).toContain(word);
  expect(reason).not.toContain("did not answer");
  expect(remote.counts.registrations).toBe(0);
});

test("a stale confirmation cannot save the secret for a different server address, client or callback", async () => {
  const { proxying, remote, secrets, setServers } = await chatWorld(null);
  const original = { url: remote.mcpUrl, signIn: CHAT_SIGNS_IN };
  for (const changes of [
    { url: "https://different.example/mcp" },
    { signIn: { ...CHAT_SIGNS_IN, clientId: "other" } },
    { signIn: { ...CHAT_SIGNS_IN, callback: "http://127.0.0.1:8080" } },
  ]) {
    setServers([{ name: "chat", pinned: [], ...original, ...changes }]);
    expect(
      why(await proxying.keepSecret("chat", CHAT_SECRET, original)),
    ).toContain("changed");
    expect(secrets.kept.has(CHAT_KEPT)).toBe(false);
  }
});

test("a pre-registered client uses form authentication at the provider's separate token host on sign-in and refresh", async () => {
  const origin = "https://mcp.chat.example";
  const provider = "https://chat.example";
  const remote = fakeOAuthMcpServer({
    origin,
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: GIVEN_CHAT,
  });
  const sent: Sent[] = [];
  const route =
    (through: Sent["through"]): FetchLike =>
    async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === "/.well-known/oauth-protected-resource/mcp")
        return new Response(null, { status: 404 });
      if (url.pathname === "/.well-known/oauth-protected-resource")
        return Response.json({
          resource: origin,
          authorization_servers: [origin],
          scopes_supported: ["read"],
        });
      if (url.pathname === "/.well-known/oauth-authorization-server")
        return Response.json({
          issuer: origin,
          authorization_endpoint: provider + "/authorize",
          token_endpoint: provider + "/token",
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_post"],
        });
      sent.push({
        origin: url.origin,
        authorization: request.headers.get("authorization") ?? "",
        body: await request.clone().text(),
        through,
      });
      return remote.serve(request);
    };
  let n = 0;
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => [
      { name: "chat", url: remote.mcpUrl, pinned: [], signIn: CHAT_SIGNS_IN },
    ],
    secrets: keptSecrets().store,
    fetch: route("world"),
    secretCarrier: route("carrier"),
    randomKey: () => "flow-" + ++n,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  answered(await proxying.keepSecret("chat", CHAT_SECRET, null));
  const started = answered(await proxying.beginSignIn("chat"));
  const authorization = new URL(started.url);
  expect(authorization.origin).toBe(provider);
  expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
  expect(authorization.searchParams.get("redirect_uri")).toBe(CHAT_CALLBACK);
  expect(started.url).not.toContain(CHAT_SECRET);
  const row = answered(
    await proxying.completeSignIn(started.key, remote.approve(started.url)),
  );
  expect(row.secret).toEqual({ kind: "kept", sentTo: "chat.example" });
  remote.expireAccessTokens();
  answered(await proxying.listing("chat"));
  expect(remote.counts.refreshes).toBe(1);
  expect(
    sent
      .filter((one) => carries(one, CHAT_SECRET))
      .map((one) => [
        one.origin,
        one.through,
        one.authorization,
        new URLSearchParams(one.body).get("grant_type"),
      ]),
  ).toEqual([
    [provider, "carrier", "", "authorization_code"],
    [provider, "carrier", "", "refresh_token"],
  ]);
  expect(remote.counts.registrations).toBe(0);
});

test("an expired token of a brought client is refreshed with its secret, and with a wrong secret kept the server is signed out", async () => {
  const { proxying, remote } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  remote.expireAccessTokens();
  expect(
    answered(await proxying.call("chat.run_query", { dataset: "staging" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of staging" }],
    isError: false,
  });
  expect(remote.counts.refreshes).toBe(1);
  answered(await proxying.keepSecret("chat", "a-wrong-test-secret", null));
  remote.expireAccessTokens();
  expect(
    why(await proxying.call("chat.run_query", { dataset: "staging" })),
  ).toBe(`The MCP server "chat" is signed out on mac: sign in under ${PRESS}.`);
});

test("a brought client its server forgot is never registered at refresh and keeps its secret", async () => {
  const { proxying, remote, secrets } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  remote.forgetClients();
  remote.expireAccessTokens();
  expect(why(await proxying.call("chat.run_query", { dataset: "prod" }))).toBe(
    `The MCP server "chat" is signed out on mac: sign in under ${PRESS}.`,
  );
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, KEPT_AT_CHAT),
  ]);
  expect(
    new URL(answered(await proxying.beginSignIn("chat")).url).searchParams.get(
      "client_id",
    ),
  ).toBe(CHAT_CLIENT);
  expect(secrets.kept.get(CHAT_KEPT)).toContain(CHAT_SECRET);
  expect(remote.counts.registrations).toBe(0);
});

test("a brought client its server forgot is never registered at the token exchange, keeps its secret, and is refused in the server's words", async () => {
  const { proxying, remote, secrets } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  const landing = remote.approve(started.url);
  remote.forgetClients();
  expect(why(await proxying.completeSignIn(started.key, landing))).toBe(
    BROUGHT_UNKNOWN,
  );
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, KEPT_AT_CHAT),
  ]);
  expect(secrets.kept.get(CHAT_KEPT)).toContain(CHAT_SECRET);
  expect(remote.counts.registrations).toBe(0);
});

test("a server that brings a client with no secret kept refuses Sign in, saying to enter the secret first", async () => {
  const { proxying, remote } = await chatWorld(null);
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, { kind: "missing" }),
  ]);
  expect(why(await proxying.beginSignIn("chat"))).toBe(
    `The MCP server "chat" brings its own client, and that client's secret is not kept on mac: enter it beside chat under ${PRESS}, then sign in.`,
  );
  expect(remote.counts.calls).toBe(0);
});

test("a kept secret belongs to one address and one client id: after either changes the row says none is kept, Sign in refuses for want of it, and nothing reaches the new host", async () => {
  const { proxying, remote, elsewhere, sent, setServers } =
    await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  setServers([
    { name: "chat", url: elsewhere.mcpUrl, pinned: [], signIn: CHAT_SIGNS_IN },
  ]);
  const moved = answered(await proxying.rows()).map((row) => [
    row.signedIn,
    row.secret.kind,
  ]);
  const refused = why(await proxying.beginSignIn("chat"));
  setServers([
    {
      name: "chat",
      url: remote.mcpUrl,
      pinned: [],
      signIn: { ...CHAT_SIGNS_IN, clientId: "chat-client-2" },
    },
  ]);
  const renamed = answered(await proxying.rows()).map((row) => [
    row.signedIn,
    row.secret.kind,
  ]);
  const refusedAgain = why(await proxying.beginSignIn("chat"));
  const words = `The MCP server "chat" brings its own client, and that client's secret is not kept on mac: enter it beside chat under ${PRESS}, then sign in.`;
  expect([moved, refused, renamed, refusedAgain]).toEqual([
    [[false, "missing"]],
    words,
    [[false, "missing"]],
    words,
  ]);
  expect(
    sent.filter((one) => one.origin === "https://elsewhere.example"),
  ).toEqual([]);
  expect(
    sent.filter((one) => carries(one, CHAT_SECRET)).map((one) => one.origin),
  ).toEqual(["https://chat.example"]);
});

const unknownHost = `The MCP server "chat" now asks for its client's secret at elsewhere.example, but the secret kept on mac has only ever gone to chat.example: if elsewhere.example is truly chat's, keep the secret again beside chat under ${PRESS}, then sign in.`;

test("a kept secret goes only to the host its first sign-in sent it to: a token endpoint moved to another host is refused at sign-in in words naming both, nothing reaches that host, and keeping the secret again lets it go there", async () => {
  const { proxying, remote, elsewhere, sent } = await chatWorld(CHAT_SECRET);
  const first = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(first.key, remote.approve(first.url));
  expect(answered(await proxying.rows())).toEqual([
    chatRow(true, KEPT_AT_CHAT),
  ]);
  await proxying.signOut("chat");
  remote.moveTokenEndpoint(`${new URL(elsewhere.mcpUrl).origin}/token`);
  const again = answered(await proxying.beginSignIn("chat"));
  expect(
    why(await proxying.completeSignIn(again.key, remote.approve(again.url))),
  ).toBe(unknownHost);
  expect([
    sent.filter((one) => one.origin === "https://elsewhere.example"),
    answered(await proxying.rows()),
  ]).toEqual([[], [chatRow(false, KEPT_AT_CHAT)]]);
  answered(await proxying.keepSecret("chat", CHAT_SECRET, null));
  expect(answered(await proxying.rows())).toEqual([
    chatRow(false, KEPT_UNSENT),
  ]);
  const trusted = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(trusted.key, remote.approve(trusted.url));
  expect(
    sent.some(
      (one) =>
        one.origin === "https://elsewhere.example" && carries(one, CHAT_SECRET),
    ),
  ).toBe(true);
});

test("a signed-in server whose token endpoint moves to another host keeps refreshing at the host its sign-in found, and sends nothing to the new one", async () => {
  const { proxying, remote, elsewhere, sent } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  remote.moveTokenEndpoint(`${new URL(elsewhere.mcpUrl).origin}/token`);
  remote.expireAccessTokens();
  expect(
    answered(await proxying.call("chat.run_query", { dataset: "prod" })),
  ).toEqual({
    content: [{ type: "text", text: "rows of prod" }],
    isError: false,
  });
  expect([
    remote.counts.refreshes,
    sent.filter((one) => one.origin === "https://elsewhere.example"),
  ]).toEqual([1, []]);
});

test("a token endpoint that echoes the client's credentials in its refusal never gets the secret into the words Tend says", async () => {
  const { proxying, remote } = await chatWorld(CHAT_SECRET);
  remote.echoCredentials();
  const started = answered(await proxying.beginSignIn("chat"));
  expect(
    why(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    ),
  ).toBe(
    BROUGHT_UNKNOWN.replace(
      "The chat server does not know that client and secret.",
      "could not check chat-client-1:•••",
    ),
  );
});

test("a pasted address that is not where a brought client's sign-in lands is refused in words, and a bare code is still taken", async () => {
  const { proxying, remote } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  const landing = remote.approve(started.url);
  const stranger = landing.replace(
    CHAT_CALLBACK,
    "https://elsewhere.example/chat/landed",
  );
  expect(why(await proxying.completeSignIn(started.key, stranger))).toBe(
    `That address is not where chat's sign-in lands: paste the address the browser landed on, which starts ${CHAT_CALLBACK}.`,
  );
  expect(
    answered(
      await proxying.completeSignIn(
        started.key,
        new URL(landing).searchParams.get("code")!,
      ),
    ),
  ).toEqual(chatRow(true, KEPT_AT_CHAT));
});

test("a server's sign-in written with its keys in another order is the same sign-in, and stays signed in", async () => {
  const { proxying, remote, setServers } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  setServers([
    {
      name: "chat",
      url: remote.mcpUrl,
      pinned: [],
      signIn: {
        callback: CHAT_CALLBACK,
        clientId: CHAT_CLIENT,
        kind: "brought",
      },
    },
  ]);
  expect(answered(await proxying.rows()).map((row) => row.signedIn)).toEqual([
    true,
  ]);
});

test("a secret's host is kept before the secret first leaves: after a first sign-in the server refused, a token endpoint moved elsewhere is refused in words naming both hosts", async () => {
  const { proxying, remote, elsewhere, sent } = await chatWorld(
    "a-wrong-test-secret",
  );
  const first = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(first.key, remote.approve(first.url));
  await proxying.signOut("chat");
  remote.moveTokenEndpoint(`${new URL(elsewhere.mcpUrl).origin}/token`);
  const again = answered(await proxying.beginSignIn("chat"));
  expect(
    why(await proxying.completeSignIn(again.key, remote.approve(again.url))),
  ).toBe(unknownHost);
  expect(
    sent.filter((one) => one.origin === "https://elsewhere.example"),
  ).toEqual([]);
});

test("every request that carries a brought client's secret goes through the proxy's secret carrier, and no other request does", async () => {
  const { proxying, remote, sent } = await chatWorld(CHAT_SECRET);
  const started = answered(await proxying.beginSignIn("chat"));
  await proxying.completeSignIn(started.key, remote.approve(started.url));
  remote.expireAccessTokens();
  answered(await proxying.call("chat.run_query", { dataset: "prod" }));
  expect(
    [
      ...new Set(
        sent.map((one) => [carries(one, CHAT_SECRET), one.through].join(" ")),
      ),
    ].sort(),
  ).toEqual(["false world", "true carrier"]);
});

test("a token request the server points on to another host is refused in words naming the server and that host, and nothing follows it there", async () => {
  const { proxying, remote, elsewhere, sent } = await chatWorld(CHAT_SECRET);
  remote.pointTokensTo(`${new URL(elsewhere.mcpUrl).origin}/token`);
  const started = answered(await proxying.beginSignIn("chat"));
  expect(
    why(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    ),
  ).toBe(
    `The MCP server "chat" pointed its token request on to elsewhere.example, and a client's secret follows no such pointer: check chat under ${PRESS}.`,
  );
  expect(
    sent.filter((one) => one.origin === "https://elsewhere.example"),
  ).toEqual([]);
});

const fadingAfter = (inner: SecretStore, id: string) => {
  let reads: number | null = null;
  const store: SecretStore = {
    read: async (asked) => {
      if (asked !== id || reads === null) return inner.read(asked);
      reads -= 1;
      return reads >= 0 ? inner.read(asked) : null;
    },
    keep: (asked, value) => inner.keep(asked, value),
    remove: (asked) => inner.remove(asked),
  };
  return { store, foundOnly: (times: number) => void (reads = times) };
};

test("a token request whose kept secret is removed while it is under way is refused, and never goes out through the world's Http", async () => {
  const remote = fakeOAuthMcpServer({
    origin: "https://chat.example",
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: GIVEN_CHAT,
  });
  const sent: Sent[] = [];
  const fading = fadingAfter(keptSecrets().store, CHAT_KEPT);
  let keys = 0;
  const proxying = mcpProxy({
    machine: MACHINE,
    servers: () => [
      { name: "chat", url: remote.mcpUrl, pinned: [], signIn: CHAT_SIGNS_IN },
    ],
    secrets: fading.store,
    fetch: recorded([remote], sent, "world"),
    secretCarrier: recorded([remote], sent, "carrier"),
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: SHOWN,
  });
  answered(await proxying.keepSecret("chat", CHAT_SECRET, null));
  const started = answered(await proxying.beginSignIn("chat"));
  fading.foundOnly(2);
  expect(
    why(
      await proxying.completeSignIn(started.key, remote.approve(started.url)),
    ),
  ).toBe(
    `The MCP server "chat" brings its own client, and that client's secret is not kept on mac: enter it beside chat under ${PRESS}, then sign in.`,
  );
  expect(
    sent.filter((one) => one.through === "world" && carries(one, CHAT_SECRET)),
  ).toEqual([]);
});
