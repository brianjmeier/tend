import {
  isRecord,
  TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { openTend, type Tend } from "../../../../packages/tend/src/tend";
import type {
  Guest,
  GuestAction,
  GuestPool,
} from "../../../../packages/tend/src/leases/standalone";
import {
  sleep,
  tokenOf,
  type World,
} from "../../../../packages/world/src/index";
import { guests as browsers } from "../../../../toolkits/browsers/index";
import { guests as databases } from "../../../../toolkits/databases/index";
import type { Runtime } from "../runtime/index";
import type { Report } from "../scope/task";

const POOLS = {
  chrome: { id: "browsers", pool: browsers },
  supabase: { id: "databases", pool: databases },
} as const;
type Pool = keyof typeof POOLS;
const names: Pool[] = ["chrome", "supabase"];
const local = TendyId.spelled("leasehold");
const TIMEOUT = 45_000;
const WATCH = 60_000;
type Session = Guest & { until: number; readonly pools: Set<Pool> };
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const invalid = (error: string): Result => ({ status: 400, body: { error } });
const denied = (): Result => ({
  status: 401,
  body: { error: "Leasehold session is missing or expired." },
});
const answer = (result: Answer): Result =>
  result.kind === "done"
    ? ok(result.done)
    : {
        status: 409,
        body: {
          error:
            result.kind === "refused"
              ? result.refusal.why
              : "Tend has not completed this call.",
        },
      };

export type LeaseDoor = (
  credential: string,
  tendy: TendyId | null,
  body: unknown,
  signal: AbortSignal,
) => Promise<Result>;

type Options = {
  world: World;
  running: Pick<Runtime, "toolkitHand" | "call">;
  root: () => TendyId | null;
  available: (id: ToolkitId) => boolean;
  granted: (tendy: TendyId, tool: string) => boolean;
  report: Report;
  own: (name: string, work: (signal: AbortSignal) => Promise<void>) => void;
  credential: string;
};

const actionOf = (
  input: Record<string, unknown>,
  pool: GuestPool,
): GuestAction | null => {
  if (input.action === "lease") {
    const needs = input.needs ?? pool.variants[0];
    return typeof needs === "string" && pool.variants.includes(needs)
      ? { kind: "lease", needs }
      : null;
  }
  if (input.action === "keep" && typeof input.kept === "boolean")
    return { kind: "keep", kept: input.kept };
  if (
    input.action === "held" ||
    input.action === "using" ||
    input.action === "release"
  )
    return { kind: input.action };
  return null;
};

// Only these two built-in pools use the local socket. A session cannot select
// another owner, run arbitrary tools or obtain the app credential.
export const leaseDoor = ({
  world,
  running,
  root,
  available,
  granted,
  own,
  report,
  credential,
}: Options): LeaseDoor => {
  const sessions = new Map<string, Session>();
  const clock = world.clock;
  const now = () => clock.monotonic();
  const enabled = (name: Pool) => available(ToolkitId.spelled(POOLS[name].id));
  const pools = (tendy: TendyId | null = null) =>
    names
      .filter(
        (name) =>
          enabled(name) &&
          (tendy === null ||
            (granted(tendy, POOLS[name].id + ".lease") &&
              granted(tendy, POOLS[name].id + ".held"))),
      )
      .map((name) => ({ name, variants: POOLS[name].pool.variants }));
  const withPool = async <T>(
    name: Pool,
    work: (pool: GuestPool, tend: Tend) => Promise<T>,
  ): Promise<T> => {
    const { pool, id } = POOLS[name];
    const opened = openTend(
      running.toolkitHand(root() ?? local, ToolkitId.spelled(id)),
    );
    try {
      return await work(pool, opened.tend);
    } finally {
      opened.end();
    }
  };

  // Each pool has its own task. A long Supabase start must never stall Chrome.
  // Re-enter the toolkit's lock and durable removal retry path on disconnect.
  const maintain = (name: Pool, session: Session) => {
    session.pools.add(name);
    own("servicing a Leasehold " + name + " lease", async (signal) => {
      let nextWatch = now() + WATCH;
      let released = false;
      try {
        while (!signal.aborted) {
          const expired = now() >= session.until;
          try {
            const gone = await withPool(name, async (pool, tend) => {
              if (expired && !released) {
                const result = await pool.call(tend, session, {
                  kind: "release",
                });
                if (result.kind !== "done") return false;
                released = true;
              }
              const watch = now() >= nextWatch;
              if (watch) nextWatch = now() + WATCH;
              await pool.tick(tend, session, watch);
              return (
                expired && !(await pool.owners(tend)).includes(session.owner)
              );
            });
            if (gone) return;
          } catch (error) {
            report("servicing a Leasehold " + name + " lease", error);
          }
          await sleep(clock, 1000, signal);
        }
      } finally {
        session.pools.delete(name);
      }
    });
  };

  // The previous daemon's session capabilities are gone. Leave native holders alone.
  own("recovering Leasehold sessions", async (signal) => {
    for (const name of names.filter(enabled)) {
      const owners = await withPool(name, (pool, tend) => pool.owners(tend));
      for (const owner of owners)
        if (
          !signal.aborted &&
          ![...sessions.values()].some((s) => s.owner === owner)
        )
          maintain(name, { owner, workspace: "", until: 0, pools: new Set() });
    }
  });

  return async (token, tendy, body, signal) => {
    if (!isRecord(body)) return invalid("Expected a Leasehold request.");
    if (body.action === "open") {
      if (tendy !== null) return ok({ pools: pools(tendy), attached: true });
      if (token !== credential) return denied();
      const path = body.workspace;
      if (
        typeof path !== "string" ||
        !path.startsWith("/") ||
        path.includes("\0") ||
        path.split("/").includes("..")
      )
        return invalid("Expected an absolute workspace path.");
      const workspace = await world.files.canonicalize(path).catch(() => null);
      if (
        workspace === null ||
        (await world.files.kind(workspace)).kind !== "folder"
      )
        return invalid("Workspace does not exist.");
      const ticket = tokenOf(world.random, 32);
      const session: Session = {
        owner: "mcp-" + tokenOf(world.random, 12),
        workspace,
        until: now() + TIMEOUT,
        pools: new Set(),
      };
      sessions.set(ticket, session);
      own("expiring a Leasehold session", async (stop) => {
        while (!stop.aborted && session.until > now())
          await sleep(clock, session.until - now(), stop);
        sessions.delete(ticket);
      });
      return ok({ ticket, pools: pools(), attached: false });
    }
    const session = sessions.get(token);
    if (tendy === null && (!session || session.until <= now())) return denied();
    if (session) {
      session.until = now() + TIMEOUT;
      if (body.action === "close") {
        sessions.delete(token);
        session.until = 0;
        return ok({});
      }
      if (body.action === "heartbeat") return ok({});
    }
    const name = body.pool;
    if ((name !== "chrome" && name !== "supabase") || !enabled(name))
      return invalid("No such pool in Tend.");
    const { id, pool } = POOLS[name];
    const action = actionOf(body, pool);
    if (!action) return invalid("Unsupported lease operation or variant.");
    if (tendy !== null) {
      if (!granted(tendy, id + "." + action.kind)) return denied();
      const input: Json =
        action.kind === "lease"
          ? { needs: action.needs }
          : action.kind === "keep"
            ? { tendy, kept: action.kept }
            : action.kind === "using"
              ? { tendy }
              : {};
      return answer(
        await running.call(tendy, id + "." + action.kind, input, signal),
      );
    }
    if (!session) return denied();
    try {
      const result = await withPool(name, (driver, tend) =>
        driver.call(tend, session, action),
      );
      if (
        action.kind === "lease" &&
        result.kind === "done" &&
        !session.pools.has(name)
      )
        maintain(name, session);
      return answer(result);
    } catch (error) {
      report("answering a Leasehold request", error);
      return invalid("Tend could not complete this lease request.");
    }
  };
};
