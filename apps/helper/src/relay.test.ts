import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../../packages/programs/src/lines";
import { realWorld } from "../../../packages/world/src/real";
import { relay } from "./relay";
import { installUnder } from "../../../packages/world/src/install";

const TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MAIN = resolve(import.meta.dir, "../../daemon/src/tend-daemon.ts");

type Heard = {
  readonly authorization: string | null;
  readonly path: string;
  readonly body: string;
};

const folders: string[] = [];
const ends: (() => void)[] = [];

afterEach(async () => {
  for (const end of ends.splice(0)) end();
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true });
});

const socketPath = async (): Promise<string> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-helper-`);
  folders.push(folder);
  return installUnder(folder).socket;
};

const daemon = async (): Promise<{
  readonly socket: string;
  readonly heard: Heard[];
}> => {
  const socket = await socketPath();
  const heard: Heard[] = [];
  const server = Bun.serve({
    unix: socket,
    fetch: async (request) => {
      const body = await request.text();
      heard.push({
        authorization: request.headers.get("authorization"),
        path: new URL(request.url).pathname,
        body,
      });
      const message = JSON.parse(body) as {
        readonly id?: number;
        readonly method: string;
      };
      if (message.id === undefined) return new Response(null, { status: 202 });
      if (message.method === "tools/list")
        return Response.json(
          { error: { kind: "denied", why: "not this Tendy's" } },
          { status: 401 },
        );
      return new Response(
        JSON.stringify(
          {
            jsonrpc: "2.0",
            id: message.id,
            result: { answered: message.method },
          },
          null,
          2,
        ),
      );
    },
  });
  ends.push(() => {
    void server.stop(true);
  });
  return { socket, heard };
};

const relayed = async (
  socket: string,
  sent: readonly string[],
): Promise<readonly string[]> => {
  const written: string[] = [];
  const input = (async function* () {
    yield* sent;
  })();
  await relay({
    http: realWorld().http,
    socket,
    token: TOKEN,
    lines: input,
    write: async (line) => {
      written.push(line);
    },
  });
  return written;
};

const request = (id: number, method: string): string =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params: {} });

describe("the helper relays its MCP lines to Tend's socket", () => {
  test("a request gets its answer as one line, and a notification gets none", async () => {
    const { socket, heard } = await daemon();
    const written = await relayed(socket, [
      request(1, "initialize"),
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    ]);
    expect(written).toEqual([
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { answered: "initialize" },
      }),
    ]);
    expect(heard.map((one) => [one.path, one.authorization])).toEqual([
      ["/v1/mcp", `Bearer ${TOKEN}`],
      ["/v1/mcp", `Bearer ${TOKEN}`],
    ]);
  });

  test("a refusal from Tend answers the request with a JSON-RPC error carrying Tend's why", async () => {
    const { socket } = await daemon();
    const [answer] = await relayed(socket, [request(2, "tools/list")]);
    expect(JSON.parse(answer ?? "")).toEqual({
      jsonrpc: "2.0",
      id: 2,
      error: {
        code: -32603,
        message: "Tend refused it (401): not this Tendy's",
      },
    });
  });

  test("a connection dropped during tools/call answers that the call may or may not have run, and does not send it again", async () => {
    const socket = await socketPath();
    let received = 0;
    const listener = Bun.listen({
      unix: socket,
      socket: {
        data: (connection) => {
          received += 1;
          connection.end();
        },
      },
    });
    ends.push(() => {
      listener.stop(true);
    });
    const [answer] = await relayed(socket, [
      JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "shelf_put", arguments: { item: "jam" } },
      }),
    ]);
    const error = JSON.parse(answer ?? "") as {
      readonly id: number;
      readonly error: { readonly message: string };
    };
    expect(error.id).toBe(7);
    expect(error.error.message).toContain("may or may not have run");
    expect(received).toBe(1);
  });

  test("a line that is not JSON answers a parse error", async () => {
    const { socket } = await daemon();
    expect(await relayed(socket, ["{nope"])).toEqual([
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "the line is not a JSON-RPC message" },
      }),
    ]);
  });
});

describe("the helper as a process", () => {
  test("carries the credential from its environment, never its arguments, and ends with its input", async () => {
    const { socket, heard } = await daemon();
    const child = Bun.spawn(
      [process.execPath, MAIN, "helper", "mcp", "--socket", socket],
      {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "ignore",
        env: { PATH: process.env.PATH ?? "", TEND_TENDY_TOKEN: TOKEN },
      },
    );
    child.stdin.write(`${request(1, "ping")}\n`);
    child.stdin.end();
    const out: string[] = [];
    for await (const line of lines(child.stdout)) out.push(line);
    expect(await child.exited).toBe(0);
    expect(out).toEqual([
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { answered: "ping" } }),
    ]);
    expect(heard.map((one) => one.authorization)).toEqual([`Bearer ${TOKEN}`]);
  });

  test("refuses to start with no credential in its environment", async () => {
    const child = Bun.spawn(
      [process.execPath, MAIN, "helper", "mcp", "--socket", await socketPath()],
      {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
        env: { PATH: process.env.PATH ?? "" },
      },
    );
    expect(await child.exited).toBe(2);
  });
});
