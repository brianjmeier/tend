import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import {
  command,
  succeeded,
  type World,
} from "../../../../packages/world/src/index";
import type { AgentStarts } from "../../../../packages/world/src/real-launch";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";
import type { HostClient } from "./full";
import { AGENT_TURNS } from "../resources/turns";

const NODE_REQUIRED =
  "Browser, database, server and command leases need Node.js 22.18 or newer on Tend's PATH.";

const ACTIVE = new Set(["queued", "starting", "ready", "stopped"]);

type Connection = {
  client: Client;
  transport: StdioClientTransport;
};

// Only the supervisor can issue driver operations. No client-supplied
// environment, token, executable or tool name crosses this boundary.
export function superviseLeases(
  world: World & { readonly processes: AgentStarts },
  scope: DaemonScope,
  code: string,
  under: string,
  report: Report,
  nodeOnPath: (path: string) => string | null,
) {
  const home = under + "/leasehold";
  const host = world.ids.mint();
  let connecting: Promise<Connection> | null = null;
  let current: Connection | null = null;
  let stopped = false;
  const requireNode = (path: string): string => {
    const node = nodeOnPath(path);
    if (node === null) throw new Error(NODE_REQUIRED);
    return node;
  };
  async function start(): Promise<Connection> {
    const path = world.env.var("PATH") ?? "";
    const node = requireNode(path);
    const [starts, ...args] = world.processes.words(
      command(
        node,
        [
          "--no-warnings",
          code + "/node_modules/leasehold/bin/run.mjs",
          "mcp",
          "--supervised",
        ],
        under,
      ),
    );
    const transport = new StdioClientTransport({
      command: starts!,
      args,
      cwd: under,
      env: {
        PATH: path,
        LEASEHOLD_HOME: home,
        LEASEHOLD_HOST_ID: host,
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

  // Leasehold's tools never say what a lease was launched with, and most of
  // them run its program, so what it keeps is read from its own record.
  async function saved(pool: string, owner: string): Promise<Json> {
    const file = home + "/state.json";
    if ((await world.files.kind(file)).kind === "missing") return [];
    const state: unknown = JSON.parse(
      new TextDecoder().decode(await world.files.read(file)),
    );
    if (!isRecord(state) || !isRecord(state.leases))
      throw new Error("Leasehold's record of its leases cannot be read");
    const rows = Object.values(state.leases)
      .filter(isRecord)
      .filter(
        ({ pool: of, holder }) =>
          of === pool && isRecord(holder) && holder.id === owner,
      )
      .sort((one, other) => Number(one.createdAt) - Number(other.createdAt));
    const active = rows.filter(({ state }) => ACTIVE.has(String(state)));
    const last = rows.at(-1);
    return [
      ...active,
      ...(active.length === 0 && last?.state === "failed" ? [last] : []),
    ].map(({ id, state, variant, launch }) => ({
      id,
      state,
      variant,
      launch,
    })) as Json;
  }

  const idle = () => !current && !connecting;
  const pools = new Map([
    ["browsers", "chrome"],
    ["databases", "supabase"],
    ["servers", "server"],
    ["resources", "commands"],
    [AGENT_TURNS, "agents"],
  ]);
  function port(toolkit: string): HostClient | undefined {
    const pool = pools.get(toolkit);
    if (!pool) return undefined;
    return async (name, args, context) => {
      if (name === "saved") return saved(pool, context.owner);
      if (
        (name === "held" || (name === "release" && args.all === true)) &&
        idle()
      ) {
        const state = await world.files.kind(home + "/state.json");
        // A lease request can start the worker during the filesystem read.
        if (state.kind === "missing" && idle()) {
          // An enabled queue must say why it cannot hold work, even before its first lease.
          if (
            name === "held" &&
            toolkit === "resources" &&
            context.full !== null
          )
            requireNode(world.env.var("PATH") ?? "");
          return [];
        }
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
