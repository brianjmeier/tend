import { SESSION_MS } from "leasehold/tend-protocol";
import type {
  Guest,
  GuestAction,
} from "../../../../packages/tend/src/leases/guests";
import {
  sleep,
  tokenOf,
  type World,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import type { Registry, Pool } from "./pools";

const WATCH = 60_000;
type Session = Guest & {
  until: number;
  readonly workers: Map<Pool, number>;
  readonly calls: Map<Pool, Promise<unknown>>;
};

export type SessionHost = {
  world: World;
  report: Report;
  own: (name: string, work: (signal: AbortSignal) => Promise<void>) => void;
};

export function guestSessions(
  { world, report, own }: SessionHost,
  registry: Pick<Registry, "pools" | "withPool">,
) {
  const sessions = new Map<string, Session>();
  const clock = world.clock;
  const now = () => clock.monotonic();
  const sessionFor = (
    owner: string,
    workspace: string,
    until: number,
  ): Session => ({
    owner,
    workspace,
    until,
    workers: new Map(),
    calls: new Map(),
  });

  function open(workspace: string) {
    const ticket = tokenOf(world.random, 32);
    const session = sessionFor(
      "mcp-" + tokenOf(world.random, 12),
      workspace,
      now() + SESSION_MS,
    );
    sessions.set(ticket, session);
    own("expiring a Leasehold session", async (stop) => {
      while (!stop.aborted && session.until > now())
        await sleep(clock, session.until - now(), stop);
      sessions.delete(ticket);
    });
    return ticket;
  }

  function resume(token: string) {
    const session = sessions.get(token);
    if (!session || session.until <= now()) return null;
    session.until = now() + SESSION_MS;
    return session;
  }

  function close(token: string) {
    const session = sessions.get(token);
    if (session) session.until = 0;
    sessions.delete(token);
  }

  // Each pool has its own task. A long Supabase start must never stall Chrome.
  // Re-enter the toolkit's lock and durable removal retry path on disconnect.
  const maintain = (name: Pool, session: Session) => {
    // A new request can finish while a worker observes the old record gone.
    // The generation prevents that stale observation from ending the new work.
    const generation = session.workers.get(name) ?? 0;
    session.workers.set(name, generation + 1);
    if (generation > 0) return;
    own("servicing a Leasehold " + name + " lease", async (signal) => {
      let nextWatch = now() + WATCH;
      let released = false;
      try {
        while (!signal.aborted) {
          const observed = session.workers.get(name);
          const expired = now() >= session.until;
          try {
            const gone = await registry.withPool(name, async (pool) => {
              // Close may race a request that is still inspecting the workspace.
              // Do not release before that request has finished committing.
              if (expired && session.calls.has(name)) return false;
              if (expired && !released) {
                const result = await pool.call(session, {
                  kind: "release",
                });
                if (result.kind !== "done") return false;
                released = true;
              }
              const watch = now() >= nextWatch;
              if (watch) nextWatch = now() + WATCH;
              return (await pool.tick(session, watch)) === "finished";
            });
            if (gone && observed === session.workers.get(name)) return;
          } catch (error) {
            report("servicing a Leasehold " + name + " lease", error);
          }
          await sleep(clock, 1000, signal);
        }
      } finally {
        session.workers.delete(name);
      }
    });
  };

  // The previous daemon's session capabilities are gone. Leave native holders alone.
  for (const { name } of registry.pools()) {
    own("recovering Leasehold " + name + " sessions", async (signal) => {
      const owners = await registry.withPool(name, (pool) => pool.owners());
      for (const owner of owners)
        if (
          !signal.aborted &&
          ![...sessions.values()].some((s) => s.owner === owner)
        )
          maintain(name, sessionFor(owner, "", 0));
    });
  }

  // Serialize requests for a single holder and pool. Two concurrent variant
  // changes must never both pass the "no current lease" check.
  async function call(session: Session, name: Pool, action: GuestAction) {
    const previous = session.calls.get(name) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        if (session.until <= now()) return null;
        try {
          return await registry.withPool(name, (driver) =>
            driver.call(session, action),
          );
        } finally {
          // An inspection may fail after a durable write. The worker retires
          // on its first tick if there is no lease to service.
          if (
            action.kind === "lease" ||
            action.kind === "release" ||
            action.kind === "using"
          )
            maintain(name, session);
        }
      });
    session.calls.set(name, task);
    try {
      return await task;
    } finally {
      if (session.calls.get(name) === task) session.calls.delete(name);
    }
  }
  return { open, resume, close, call };
}
