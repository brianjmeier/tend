import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realWorld } from "../../../../packages/world/src/real";
import { fileSecretStore } from "../settings/real";
import { fakeOAuthMcpServer } from "./fake-server";
import { MCP_PROXY_REDIRECT_URL, mcpProxy, mcpProxyPress } from "./index";
import { redefining } from "./redefined";

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-mcp-kept-"));
  folders.push(folder);
  return folder;
};

const CHAT_SECRET = "test-secret-not-real";

const CALLBACK = "http://127.0.0.1:7911/chat/landed";

const kept = async () => {
  const folder = `${await scratch()}/secrets`;
  const remote = fakeOAuthMcpServer({
    origin: "https://chat.example",
    tools: [],
    paging: { kind: "one page" },
    clients: {
      kind: "given",
      clientId: "chat-client-1",
      secret: CHAT_SECRET,
      callback: CALLBACK,
    },
  });
  const proxying = mcpProxy({
    machine: "mac",
    servers: () => [
      {
        name: "chat",
        url: remote.mcpUrl,
        pinned: [],
        signIn: {
          kind: "brought",
          clientId: "chat-client-1",
          callback: CALLBACK,
        },
      },
      {
        name: "notes",
        url: "https://notes.example/mcp",
        pinned: [],
        signIn: { kind: "registers" },
      },
    ],
    secrets: fileSecretStore(realWorld().files, folder),
    fetch: remote.fetch,
    secretCarrier: remote.fetch,
    randomKey: () => "k",
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: "test",
    shown: redefining(
      () => [],
      () => [],
    ).shown,
  });
  return { folder, proxying, remote };
};

const why = (
  read:
    | { readonly kind: "answered" }
    | { readonly kind: "refused"; readonly why: string },
): string => (read.kind === "refused" ? read.why : "answered");

test("a brought client's secret is kept on the proxy's machine in a file only its owner reads, in a folder only its owner opens", async () => {
  const { folder, proxying } = await kept();
  expect(await proxying.keepSecret("chat", CHAT_SECRET, null)).toEqual({
    kind: "answered",
    value: "chat",
  });
  const [name] = await readdir(folder);
  expect([
    (await stat(folder)).mode & 0o777,
    (await stat(join(folder, name!))).mode & 0o777,
  ]).toEqual([0o700, 0o600]);
  expect(await proxying.rows()).toMatchObject({
    kind: "answered",
    value: [
      { name: "chat", secret: { kind: "kept" } },
      { name: "notes", secret: { kind: "unasked" } },
    ],
  });
});

test("a secret is kept only for a server that brings its client, and is never empty; no refusal says it", async () => {
  const { proxying } = await kept();
  const refusals = [
    await proxying.keepSecret("notes", CHAT_SECRET, null),
    await proxying.keepSecret("attic", CHAT_SECRET, null),
    await proxying.keepSecret("chat", "", null),
  ].map(why);
  expect(refusals).toEqual([
    'The MCP server "notes" registers itself with its server, so it keeps no client\'s secret.',
    `No MCP server is named "attic" on mac: add it under ${mcpProxyPress("mac")}.`,
    'The secret of the client "chat" brings is empty: paste the secret its app was given.',
  ]);
});

test("forgetting a server leaves no file of its secret or its sign-in", async () => {
  const { folder, proxying, remote } = await kept();
  await proxying.keepSecret("chat", CHAT_SECRET, null);
  const started = await proxying.beginSignIn("chat");
  if (started.kind === "refused") throw new Error(started.why);
  await proxying.completeSignIn(
    started.value.key,
    remote.approve(started.value.url),
  );
  expect((await readdir(folder)).length).toBe(2);
  await proxying.forget("chat");
  expect(await readdir(folder)).toEqual([]);
});
