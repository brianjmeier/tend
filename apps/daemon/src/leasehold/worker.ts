import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import type { Store } from "../../../../packages/tend/src/tend";
import type { World } from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";

type Connection = {
  client: Client;
  transport: StdioClientTransport;
  opened: Map<string, Promise<void>>;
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
    if (!node)
      throw new Error(
        "Browser and database leases need Node.js 22.18 or newer on Tend's PATH.",
      );
    const transport = new StdioClientTransport({
      command: node,
      args: [
        "--no-warnings",
        code + "/node_modules/leasehold/bin/run.mjs",
        "mcp",
        "--supervised",
      ],
      cwd: under,
      env: { PATH: path, LEASEHOLD_HOME: home },
      stderr: "inherit",
    });
    const client = new Client({ name: "tend", version: "1" });
    const conn: Connection = { client, transport, opened: new Map() };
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
  async function call(
    conn: Connection,
    pool: string,
    name: string,
    input: Record<string, Json>,
  ) {
    const result = await conn.client.callTool(
      { name, arguments: { ...input, pool } },
      { timeout: 15000 },
    );
    if (
      result.isError ||
      !isRecord(result.structuredContent) ||
      !isRecord(result.structuredContent.result)
    )
      throw new Error("Leasehold could not complete " + name + " for " + pool);
    return result.structuredContent.result as Record<string, Json>;
  }
  function port(toolkit: string): Store["pool"] {
    const pool =
      toolkit === "browsers"
        ? "chrome"
        : toolkit === "databases"
          ? "supabase"
          : null;
    if (!pool) return undefined;
    return async (name, args, legacy) => {
      // Most machines have no leases. Opening a board or running a sweep
      // must not require Node until this machine actually has pool state.
      if (
        (name === "held" || name === "lease_wait") &&
        !current &&
        !connecting &&
        (await world.files.kind(home + "/pools.sqlite")).kind === "missing" &&
        Object.keys(await legacy()).length === 0
      ) {
        return name === "held"
          ? { records: {}, revision: 0 }
          : { record: null };
      }
      const conn = await connection();
      if (!conn.opened.has(pool)) {
        const open = async () => {
          const records = await legacy();
          await call(conn, pool, "pool_open", { records });
        };
        conn.opened.set(
          pool,
          open().catch((error) => {
            conn.opened.delete(pool);
            throw error;
          }),
        );
      }
      await conn.opened.get(pool);
      return call(conn, pool, name, args);
    };
  }
  return { port, pid: () => current?.transport.pid ?? null };
}
