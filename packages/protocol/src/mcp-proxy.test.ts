import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  MCP_PROXY_SERVERS_LIST,
  mcpProxyClientSecret,
  mcpProxyServersIn,
  mcpProxyServersRead,
  mcpProxyServersRefusal,
} from "./mcp-proxy";
import { fieldsRefusal, kindRefusal } from "./settings";

const NOTES = {
  name: "notes",
  url: "https://notes.example/mcp",
  pinned: ["search"],
  signIn: { kind: "registers" as const },
};

const CHAT = {
  name: "chat",
  url: "https://chat.example/mcp",
  pinned: [],
  signIn: {
    kind: "brought" as const,
    clientId: "chat-client-1",
    callback: "http://127.0.0.1:7911/chat/landed",
  },
};

test("a forwarded client secret preserves the caller’s target or the exact legacy request", () => {
  const legacy = {
    machine: "mac",
    server: CHAT.name,
    secret: "test-secret-not-real",
  };
  const current = {
    ...legacy,
    expected: { url: CHAT.url, signIn: CHAT.signIn },
  };
  for (const request of [legacy, current])
    expect(decodeWith(mcpProxyClientSecret, request)).toEqual({
      kind: "decoded",
      value: request,
    });
  for (const expected of [
    null,
    {},
    { url: CHAT.url },
    { ...current.expected, clientSecret: "extra" },
  ]) {
    expect(decodeWith(mcpProxyClientSecret, { ...legacy, expected }).kind).toBe(
      "refused",
    );
  }
});

describe("an MCP server's fields", () => {
  test("say what each is: a name and an address typed and trimmed, its pinned tools offered from what the server named lists, and how it signs in, with a brought client's id and callback asked only for a brought client", () => {
    expect(fieldsRefusal(MCP_PROXY_SERVERS_LIST)).toBeNull();
    expect(
      MCP_PROXY_SERVERS_LIST.fields.map((field) => [
        field.path.join("."),
        field.label,
        field.control.kind,
        field.when,
      ]),
    ).toEqual([
      ["name", "Name", "text", null],
      ["url", "Address", "text", null],
      ["signIn.kind", "Signs in", "select", null],
      [
        "signIn.clientId",
        "Client id",
        "text",
        { path: ["signIn", "kind"], is: ["brought"] },
      ],
      [
        "signIn.callback",
        "Callback address",
        "text",
        { path: ["signIn", "kind"], is: ["brought"] },
      ],
      ["pinned", "Pinned tools", "mcpTools", null],
    ]);
  });

  test("take every server kept before they were declared, and refuse pinned tools that are not a list of names by their field", () => {
    expect([
      kindRefusal(MCP_PROXY_SERVERS_LIST, [NOTES]),
      mcpProxyServersRefusal([NOTES, CHAT], []),
    ]).toEqual([null, null]);
    expect(
      kindRefusal(MCP_PROXY_SERVERS_LIST, [{ ...NOTES, pinned: "search" }]),
    ).toBe(
      'item 1\'s Pinned tools: pinned tools are a list of the names a server lists, and "search" is not a list',
    );
  });
});

describe("an MCP server's sign-in", () => {
  test("is required: one that registers itself or one that brings a client with its id and an http(s) callback address", () => {
    const refusal = (signIn: unknown) =>
      mcpProxyServersRefusal([{ ...CHAT, signIn } as never], []);
    expect([
      refusal(undefined),
      refusal({ kind: "guesses" }),
      refusal({
        kind: "brought",
        clientId: "",
        callback: CHAT.signIn.callback,
      }),
      refusal({
        kind: "brought",
        clientId: "chat-client-1",
        callback: "chat-landed",
      }),
      refusal({ kind: "registers", clientId: "chat-client-1" }),
    ]).toEqual([
      "chat says how it signs in: it registers itself, or it brings a client",
      "chat says how it signs in: it registers itself, or it brings a client",
      "the client chat brings has an id",
      "the callback address of the client chat brings must be an http(s) address",
      'chat\'s sign-in does not know the key "clientId"',
    ]);
  });

  test("never holds the client's secret", () => {
    expect(
      mcpProxyServersRefusal(
        [
          {
            ...CHAT,
            signIn: { ...CHAT.signIn, secret: "test-secret-not-real" },
          },
        ],
        [],
      ),
    ).toBe(
      "a client's secret is never kept in the settings: keep it beside chat's row under MCP servers",
    );
  });

  test("reads a server saved before it was asked as one that registers itself, and keeps only the fields of the way it signs in", () => {
    const older = {
      name: "notes",
      url: "https://notes.example/mcp",
      pinned: [],
    };
    const switched = {
      ...NOTES,
      signIn: { kind: "registers", clientId: "chat-client-1", callback: "" },
    };
    expect(mcpProxyServersRead([older, switched, CHAT])).toEqual([
      { ...older, signIn: { kind: "registers" } },
      NOTES,
      CHAT,
    ]);
    expect(mcpProxyServersIn([older])).toEqual([
      { ...older, signIn: { kind: "registers" } },
    ]);
  });
});

test("a second name for the same MCP host is refused on write, even at a different path, without hiding servers saved before the check", () => {
  const alias = { ...CHAT, url: "https://NOTES.example:443/other?key=private" };
  expect(mcpProxyServersRefusal([NOTES, alias], [])).toBe(
    "notes and chat both use notes.example. Keep one MCP server per host",
  );
  expect(
    mcpProxyServersRefusal(
      [NOTES, { ...alias, url: "https://notes.example:444/mcp" }],
      [],
    ),
  ).toBeNull();
  expect(mcpProxyServersIn([NOTES, alias])).toEqual([NOTES, alias]);
});
