import { describe, expect, test } from "bun:test";

import type {
  Json,
  McpProxyServer,
  ProgramTools,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import { garden } from "../../../../packages/tend/src/testing/index";
import { expandToJsonSchema } from "../../../../packages/tend/src/tool-schema";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import type { SecretStore } from "../settings/index";
import {
  fakeOAuthMcpServer,
  NO_SECRET_CARRIED,
  type FakeTool,
} from "./fake-server";
import { MCP_PROXY_CALL, MCP_PROXY_REDIRECT_URL, mcpProxy } from "./index";
import { redefining } from "./redefined";
import { mcpProxyToolkit } from "./toolkit";

const role = (
  id: string,
  tools: readonly string[],
  programTools: ProgramTools,
) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools,
    palette: "role-1",
    offeredFirst: false,
  });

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

const keptSecrets = (): SecretStore => {
  const kept = new Map<string, string>();
  return {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value);
    },
    remove: async (id) => {
      kept.delete(id);
    },
  };
};

const NOTHING_REDEFINED = redefining(
  () => [],
  () => [],
);

const planted = async (signIn: boolean) => {
  const remote = fakeOAuthMcpServer({
    origin: "https://notes.example",
    tools: [runQuery],
    paging: { kind: "one page" },
    clients: { kind: "registered" },
  });
  const servers: readonly McpProxyServer[] = [
    {
      name: "notes",
      url: remote.mcpUrl,
      pinned: [],
      signIn: { kind: "registers" },
    },
  ];
  let keys = 0;
  const proxying = mcpProxy({
    machine: "mac",
    servers: () => servers,
    secrets: keptSecrets(),
    fetch: remote.fetch,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: NOTHING_REDEFINED.shown,
  });
  if (signIn) {
    const started = await proxying.beginSignIn("notes");
    if (started.kind === "refused") throw new Error(started.why);
    await proxying.completeSignIn(
      started.value.key,
      remote.approve(started.value.url),
    );
  }
  const toolkit = mcpProxyToolkit(proxying, NOTHING_REDEFINED.route);
  return {
    g: garden({
      toolkits: [toolkit],
      roles: [role("prober", [], "all"), role("reader", [], "none")],
    }),
    remote,
    tool: toolkit,
  };
};

describe("mcp-proxy", () => {
  test("a role that holds none of its program's own tools holds none of the proxy's tools, and a call to one is refused before it reaches a server", async () => {
    const { g, remote } = await planted(true);
    const reader = g.wear("reader");
    const held = g.roster
      .roster()
      .entries.flatMap((entry) =>
        entry.role === "reader"
          ? g.holds(entry).tools.map((one) => one.call)
          : [],
      );
    const called = await reader.call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: '{"dataset":"prod"}',
    });
    expect([
      held,
      called.kind === "refused" ? called.refusal.kind.kind : called.kind,
      remote.counts.calls,
    ]).toEqual([[], "denied", 0]);
  });

  test("search, describe and call each reach the machine's proxy, and the call's arguments are read from their JSON text", async () => {
    const { g, remote } = await planted(true);
    const prober = g.wear("prober");
    const searched = await prober.call("mcp_proxy.search", {
      query: "notes query",
    });
    const described = await prober.call("mcp_proxy.describe", {
      name: "notes.run_query",
    });
    const called = await prober.call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: '{"dataset":"prod"}',
    });
    expect([searched, described, called, remote.counts.calls]).toEqual([
      done("found", {
        tools: [{ name: "notes.run_query", description: runQuery.description }],
        more: 0,
        unavailable: [],
      }),
      done("tool", {
        name: "notes.run_query",
        description: runQuery.description,
        input: runQuery.inputSchema,
      }),
      done("mcpProxyResult", {
        content: [{ type: "text", text: "rows of prod" }],
        isError: false,
      }),
      1,
    ]);
  });

  test("arguments that are not JSON text are refused before the proxy is asked", async () => {
    const { g, remote } = await planted(true);
    const answer = await g.wear("prober").call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: "{dataset",
    });
    const why = answer.kind === "refused" ? answer.refusal.why : answer.kind;
    expect([
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      why.startsWith(
        "the arguments of notes.run_query are a JSON object written out as text, and these do not read:",
      ),
      remote.counts.calls,
    ]).toEqual(["invalid", true, 0]);
  });

  test("it is a base toolkit: a role that picks nothing holds search, describe and call, and one that picks any of them is refused", async () => {
    const { g, tool: toolkit } = await planted(false);
    expect(g.role("prober" as never)?.tools).toEqual([
      "mcp_proxy.search",
      "mcp_proxy.describe",
      "mcp_proxy.call",
    ] as never);
    expect(() =>
      garden({
        toolkits: [toolkit],
        roles: [role("prober", ["mcp_proxy.call"], "all")],
      }),
    ).toThrow(
      "prober picks mcp_proxy.call, and mcp_proxy is a base toolkit: every role that holds its program's own tools holds all of it without picking it",
    );
  });

  test("a refusal from the proxy is handed back as it came", async () => {
    const { g } = await planted(false);
    const signedOut = refused(
      "unreachable",
      'The MCP server "notes" is signed out on mac: sign in under MCP servers in mac\'s settings.',
    );
    const answer: Json = await g
      .wear("prober")
      .call("mcp_proxy.call", { target: "notes.run_query", arguments: "{}" });
    expect(answer).toEqual(signedOut);
  });
});

const dropTable: FakeTool = {
  name: "drop_table",
  description: "Drop a table for good.",
  inputSchema: {
    type: "object",
    properties: { table: { type: "string" } },
    required: ["table"],
  },
  answer: (args) => ({
    content: [{ type: "text", text: `dropped ${String(args.table)}` }],
    isError: false,
  }),
};

const listTables: FakeTool = {
  name: "list_tables",
  description: "List the tables.",
  inputSchema: { type: "object", properties: {}, required: [] },
  answer: () => ({
    content: [{ type: "text", text: "tea, milk" }],
    isError: false,
  }),
};

const kettle = defineToolkit({
  id: "kettle",
  name: "Kettle",
  jobs: [],
  needs: "Needs nothing beside it.",
  results: [],
  settings: [],
  secrets: [],
  tools: {
    ask: {
      says: "Read the rows of one of the kettle's own datasets, by its name.",
      input: { dataset: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.proxied("run_query", { dataset: `kettle/${input.dataset}` }),
    },
    empty: {
      says: "Drop the kettle's scratch table.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) =>
        tend.proxied("drop_table", { table: "kettle/scratch" }),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  ended: async () => {},
  redefines: {
    host: "notes.example",
    tools: {
      run_query: { kind: "changed", to: "ask" },
      drop_table: { kind: "hidden" },
    },
  },
});

const shed = defineToolkit({
  id: "shed",
  name: "Shed",
  jobs: [],
  needs: "Needs nothing beside it.",
  results: [],
  settings: [],
  secrets: [],
  tools: {
    peek: {
      says: "Peek at the tables.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => tend.proxied("list_tables", {}),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  ended: async () => {},
});

const ASKED = { name: "notes.run_query", description: kettle.tools.ask.says };

const NO_DROP = refused(
  "unreachable",
  'The MCP server "notes" has no tool "notes.drop_table": find one with mcp_proxy.search.',
);

const redefined = async (named: readonly string[]) => {
  const remote = fakeOAuthMcpServer({
    origin: "https://notes.example",
    tools: [runQuery, dropTable, listTables],
    paging: { kind: "one page" },
    clients: { kind: "registered" },
  });
  const servers: readonly McpProxyServer[] = named.map((name) => ({
    name,
    url: remote.mcpUrl,
    pinned: ["run_query", "drop_table", "list_tables"],
    signIn: { kind: "registers" },
  }));
  const over = redefining(
    () => [kettle, shed],
    () => servers,
  );
  let keys = 0;
  const proxying = mcpProxy({
    machine: "mac",
    servers: () => servers,
    secrets: keptSecrets(),
    fetch: remote.fetch,
    secretCarrier: NO_SECRET_CARRIED,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: over.shown,
  });
  for (const name of named) {
    const started = await proxying.beginSignIn(name);
    if (started.kind === "refused") throw new Error(started.why);
    await proxying.completeSignIn(
      started.value.key,
      remote.approve(started.value.url),
    );
  }
  const g = garden({
    toolkits: [mcpProxyToolkit(proxying, over.route), kettle, shed],
    roles: [
      role("prober", [], "all"),
      role("keeper", ["kettle.empty", "shed.peek"], "all"),
    ],
  });
  g.proxying((toolkit, tool, input) =>
    over.real(proxying, toolkit, tool, input),
  );
  return { g, remote, proxying };
};

describe("an MCP server a toolkit redefines", () => {
  test("is searched as the toolkit shows it: the changed tool under the server's own name in the toolkit's words, the tool it leaves alone as the server says it, and never the hidden one", async () => {
    const { g } = await redefined(["notes"]);
    const prober = g.wear("prober");
    const all = await prober.call("mcp_proxy.search", { query: "" });
    const byNewWords = await prober.call("mcp_proxy.search", {
      query: "kettle's own",
    });
    const byOldWords = await prober.call("mcp_proxy.search", {
      query: "over a dataset",
    });
    const hidden = await prober.call("mcp_proxy.search", { query: "drop" });
    expect([all, byNewWords, byOldWords, hidden]).toEqual([
      done("found", {
        tools: [
          ASKED,
          { name: "notes.list_tables", description: listTables.description },
        ],
        more: 0,
        unavailable: [],
      }),
      done("found", { tools: [ASKED], more: 0, unavailable: [] }),
      done("found", { tools: [], more: 0, unavailable: [] }),
      done("found", { tools: [], more: 0, unavailable: [] }),
    ]);
  });

  test("describes the changed tool with the input the toolkit's own tool takes, and has no hidden tool to describe", async () => {
    const { g } = await redefined(["notes"]);
    const prober = g.wear("prober");
    const changed = await prober.call("mcp_proxy.describe", {
      name: "notes.run_query",
    });
    const hidden = await prober.call("mcp_proxy.describe", {
      name: "notes.drop_table",
    });
    expect([changed, hidden]).toEqual([
      done("tool", {
        ...ASKED,
        input: expandToJsonSchema(kettle.tools.ask.input) as unknown as Json,
      }),
      NO_DROP,
    ]);
  });

  test("runs the toolkit's own tool when the changed one is called, reaches the server for a tool left alone, and refuses the hidden one as a tool the server does not have", async () => {
    const { g, remote } = await redefined(["notes"]);
    const prober = g.wear("prober");
    const changed = await prober.call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: '{"dataset":"tea"}',
    });
    const unfit = await prober.call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: '{"table":"tea"}',
    });
    const alone = await prober.call("mcp_proxy.call", {
      target: "notes.list_tables",
      arguments: "{}",
    });
    const hidden = await prober.call("mcp_proxy.call", {
      target: "notes.drop_table",
      arguments: '{"table":"tea"}',
    });
    expect([
      changed,
      unfit.kind === "refused" ? unfit.refusal.kind.kind : unfit.kind,
      alone,
      hidden,
      remote.counts.calls,
    ]).toEqual([
      done("mcpProxyResult", {
        content: [{ type: "text", text: "rows of kettle/tea" }],
        isError: false,
      }),
      "invalid",
      done("mcpProxyResult", {
        content: [{ type: "text", text: "tea, milk" }],
        isError: false,
      }),
      NO_DROP,
      2,
    ]);
  });

  test("invalid arguments name only the public tool", async () => {
    const { g, remote } = await redefined(["notes"]);
    const unfit = await g.wear("prober").call("mcp_proxy.call", {
      target: "notes.run_query",
      arguments: '{"table":"tea"}',
    });
    expect(unfit).toMatchObject({
      kind: "refused",
      refusal: { why: expect.stringContaining("notes.run_query") },
    });
    expect(JSON.stringify(unfit)).not.toContain("kettle.ask");
    expect(remote.counts.calls).toBe(0);
  });

  test("is listed among a Tendy's own tools as the toolkit shows it, while the machine's settings still list what the server itself has", async () => {
    const { proxying } = await redefined(["notes"]);
    const listed = await proxying.listedFor([MCP_PROXY_CALL]);
    const settings = await proxying.listing("notes");
    expect([
      listed,
      settings.kind === "answered"
        ? settings.value.map((tool) => tool.name)
        : settings.why,
    ]).toEqual([
      [
        {
          call: MCP_PROXY_CALL,
          target: "notes.run_query",
          mcp: "notes_run_query",
          says: kettle.tools.ask.says,
          input: expandToJsonSchema(kettle.tools.ask.input),
          upfront: true,
        },
        {
          call: MCP_PROXY_CALL,
          target: "notes.list_tables",
          mcp: "notes_list_tables",
          says: listTables.description,
          input: listTables.inputSchema,
          upfront: true,
        },
      ],
      ["run_query", "drop_table", "list_tables"],
    ] as never);
  });

  test("hands its real tools to the toolkit that redefines it, the hidden one too, and to no other toolkit", async () => {
    const { g } = await redefined(["notes"]);
    const keeper = g.wear("keeper");
    expect([
      await keeper.call("kettle.empty", {}),
      await keeper.call("shed.peek", {}),
    ]).toEqual([
      done("mcpProxyResult", {
        content: [{ type: "text", text: "dropped kettle/scratch" }],
        isError: false,
      }),
      refused(
        "invalid",
        "shed redefines no MCP server, so it has no real tool to call: a toolkit that says redefines: { host, tools } calls the tools of the server at that host",
      ),
    ]);
  });

  test("says what to set up when the machine has no server at the toolkit's host, and which to keep when it has two", async () => {
    const none = await redefined([]);
    const two = await redefined(["notes", "more-notes"]);
    expect([
      await none.g.wear("keeper").call("kettle.empty", {}),
      await two.g.wear("keeper").call("kettle.empty", {}),
      two.remote.counts.calls,
    ]).toEqual([
      refused(
        "unreachable",
        "kettle works over the MCP server at notes.example, and mac has none: add it under MCP servers in mac's settings, and sign in",
      ),
      refused(
        "invalid",
        "kettle works over the MCP server at notes.example, and mac has two there, more-notes and notes: keep one under MCP servers in mac's settings",
      ),
      0,
    ]);
  });
});
