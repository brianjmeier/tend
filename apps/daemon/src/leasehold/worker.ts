import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";
import {
  command,
  succeeded,
  type World,
} from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";

const NODE_REQUIRED =
  "Browser, database and server leases need Node.js 22.18 or newer on Tend's PATH.";

type Connection = {
  client: Client;
  transport: StdioClientTransport;
};

// Only the supervisor can issue driver operations. No client-supplied
// environment, token, executable or tool name crosses this boundary.
export function superviseLeases(
  world: World,
  scope: DaemonScope,
  code: string,
  under: string,
  report: Report,
) {
  const home = under + "/leasehold";
  let connecting: Promise<Connection> | null = null;
  let current: Connection | null = null;
  let stopped = false;
  async function start(): Promise<Connection> {
    const path = world.env.var("PATH") ?? "";
    const node = Bun.which("node", { PATH: path });
    if (!node) throw new Error(NODE_REQUIRED);
    const transport = new StdioClientTransport({
      command: node,
      args: [
        "--no-warnings",
        code + "/node_modules/leasehold/bin/run.mjs",
        "mcp",
        "--supervised",
      ],
      cwd: under,
      env: {
        PATH: path,
        LEASEHOLD_HOME: home,
        ...Object.fromEntries(
          [
            "DOCKER_HOST",
            "DOCKER_CONTEXT",
            "DOCKER_CONFIG",
            "XDG_CONFIG_HOME",
            "TMPDIR",
          ].flatMap((key) => {
            const value = world.env.var(key);
            return typeof value === "string" ? [[key, value]] : [];
          }),
        ),
      },
      stderr: "inherit",
    });
    const client = new Client({ name: "tend", version: "1" });
    const conn: Connection = { client, transport };
    client.onclose = () => {
      if (current === conn) current = null;
    };
    client.onerror = (error) =>
      report("communicating with the Leasehold worker", error);
    try {
      await client.connect(transport, { timeout: 10000 });
      if (stopped) throw new Error("Tend is stopping");
      current = conn;
      return conn;
    } catch (error) {
      await client
        .close()
        .catch((e) => report("closing the Leasehold worker", e));
      // An old Node can exit before the MCP handshake. Diagnose only failed
      // starts so healthy workers need no second process.
      if (!stopped) {
        const version = await world.processes
          .run(
            { ...command(node, ["--version"], under), env: [["PATH", path]] },
            AbortSignal.timeout(2000),
          )
          .catch(() => null);
        if (version && succeeded(version)) {
          const text = new TextDecoder().decode(version.stdout).trim();
          const match = /^v(\d+)\.(\d+)\.\d+$/.exec(text);
          if (
            match &&
            (Number(match[1]) < 22 ||
              (Number(match[1]) === 22 && Number(match[2]) < 18))
          )
            throw new Error(NODE_REQUIRED + " Found " + text + ".", {
              cause: error,
            });
        }
      }
      throw error;
    }
  }
  scope.own(async () => {
    stopped = true;
    if (connecting)
      await connecting.catch((error) =>
        report("starting the Leasehold worker", error),
      );
    if (current) await current.client.close();
  });
  async function connection() {
    if (stopped) throw new Error("Tend is stopping");
    if (current) return current;
    connecting ??= start().finally(() => {
      connecting = null;
    });
    return connecting;
  }

  const idle = () => !current && !connecting;
  const pools = new Map([
    ["browsers", "chrome"],
    ["databases", "supabase"],
    ["servers", "server"],
  ]);
  function port(toolkit: string): ResourceClient | undefined {
    const pool = pools.get(toolkit);
    if (!pool) return undefined;
    return async (name, args, context) => {
      if (
        (name === "held" || (name === "release" && args.all === true)) &&
        idle()
      ) {
        const state = await world.files.kind(home + "/state.json");
        // A lease request can start the worker during the filesystem read.
        if (state.kind === "missing" && idle()) return [];
      }
      const { client } = await connection();
      const result = await client.callTool(
        {
          name,
          arguments: name === "lease" ? { ...args, pool } : args,
          _meta: { "leasehold.dev/host": { ...context, pool } },
        },
        { timeout: 30000 },
      );
      const reply = result.structuredContent;
      if (!isRecord(reply) || !("result" in reply)) {
        const content = Array.isArray(result.content)
          ? result.content[0]
          : null;
        throw new Error(
          content?.type === "text"
            ? content.text
            : "Leasehold could not complete " + name + " for " + pool,
        );
      }
      return reply.result as Json;
    };
  }
  // A guest can lease before Home exists. In that case no listener or
  // board will request inventory and wake the worker after a restart.
  function recover() {
    if (!scope.accepting) return;
    ownTask(
      scope,
      "reopening saved Leasehold resources",
      report,
      async (signal) => {
        const state = await world.files.kind(home + "/state.json");
        if (!signal.aborted && state.kind === "file") await connection();
      },
    );
  }
  return { port, recover, pid: () => current?.transport.pid ?? null };
}
