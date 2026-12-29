import { afterEach, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import {
  buildersAtHome,
  cleanupScratch,
  send,
  tendyToken,
} from "../test-support/compose-harness";

afterEach(cleanupScratch);

async function request(
  daemon: Awaited<ReturnType<typeof buildersAtHome>>,
  token: string | null,
  body: Json,
) {
  if (!isRecord(body)) throw new Error("Expected request");
  const { action, ...args } = body;
  const method =
    action === "open"
      ? "initialize"
      : action === "heartbeat"
        ? "ping"
        : "tools/call";
  const params: Json = {
    _meta: { "leasehold.dev/session": true },
    name: action ?? "",
    arguments: args,
    roots:
      typeof body.workspace === "string"
        ? [
            {
              uri: body.workspace.startsWith("/")
                ? "file://" + body.workspace
                : "invalid",
            },
          ]
        : [],
  };
  const response = await send(daemon, "POST", "/v1/mcp", token, {
    jsonrpc: "2.0",
    id: 1,
    method,
    params,
  });
  const message = response.body;
  if (response.status !== 200 || !isRecord(message)) return response;
  if (isRecord(message.error)) return { status: 400, body: message.error };
  if (isRecord(message.result))
    return {
      status: response.status,
      body: message.result._meta ?? message.result.structuredContent ?? {},
    };
  return response;
}

test("a Leasehold ticket opens only scoped MCP tools, expires on the monotonic clock and can be closed", async () => {
  const daemon = await buildersAtHome();
  try {
    const bootstrap = await readFile(
      daemon.under + "/credentials/leasehold",
      "utf8",
    );
    const call = (token: string | null, body: Json) =>
      request(daemon, token, body);
    const open = { action: "open", workspace: daemon.under };
    for (const bad of [null, daemon.app, "unknown"])
      expect((await call(bad, open)).status).toBe(401);
    expect(
      (await call(bootstrap, { ...open, workspace: "relative" })).status,
    ).toBe(400);
    const opened = await call(bootstrap, open);
    expect(opened.status).toBe(200);
    const { ticket, pools } = opened.body as {
      ticket: string;
      pools: { name: string }[];
    };
    expect(pools.map((one) => one.name)).toEqual([
      "chrome",
      "supabase",
      "server",
    ]);
    expect(
      (await send(daemon, "POST", "/v1/rpc/tendies.list", ticket, {})).status,
    ).toBe(401);
    expect((await send(daemon, "POST", "/v1/mcp", ticket, {})).status).toBe(
      401,
    );
    expect(
      (
        await call(ticket, {
          pool: "chrome",
          action: "releaseFor",
          tendy: daemon.builder,
        })
      ).status,
    ).toBe(400);
    expect(
      (await call(ticket, { pool: "chrome", action: "lease", needs: "custom" }))
        .status,
    ).toBe(400);
    expect(
      (await call(ticket, { pool: "supabase", action: "lease", needs: "db" }))
        .status,
    ).toBe(409);
    expect(
      (
        await call(ticket, {
          pool: "chrome",
          action: "held",
          tendy: daemon.builder,
        })
      ).body,
    ).toEqual({ lease: { kind: "none" } });
    for (const action of [
      "pool_open",
      "driver_claim",
      "driver_publish",
      "shutdown",
      "sweep",
    ]) {
      expect(
        (await call(ticket, { action, pool: "chrome", records: {} })).status,
      ).toBe(400);
    }
    daemon.clock.advance(30000);
    expect((await call(ticket, { action: "heartbeat" })).status).toBe(200);
    daemon.clock.advance(30000);
    expect((await call(ticket, { action: "heartbeat" })).status).toBe(200);
    daemon.clock.advance(46000);
    expect((await call(ticket, { action: "heartbeat" })).status).toBe(401);
    const another = (await call(bootstrap, open)).body as { ticket: string };
    expect((await call(another.ticket, { action: "close" })).status).toBe(200);
    expect((await call(another.ticket, { action: "heartbeat" })).status).toBe(
      401,
    );
  } finally {
    await daemon.stop();
  }
});

test("the Tendy credential stays under the role's tool grants and lease requirements", async () => {
  const daemon = await buildersAtHome();
  try {
    const token = tendyToken(daemon, daemon.program.launches().length - 1);
    const call = (body: Json) => request(daemon, token, body);
    const opened = await call({ action: "open" });
    expect(opened.body).toEqual({
      attached: true,
      pools: [
        { name: "chrome", variants: ["headless", "headed"] },
        { name: "server", variants: ["dev"] },
      ],
    });
    expect(
      (await call({ action: "lease", pool: "supabase", needs: "db" })).status,
    ).toBe(401);
    expect(
      (await call({ action: "lease", pool: "chrome", needs: "headless" }))
        .status,
    ).toBe(409);
    expect((await call({ action: "held", pool: "chrome" })).body).toEqual({
      lease: { kind: "none" },
    });
  } finally {
    await daemon.stop();
  }
});
