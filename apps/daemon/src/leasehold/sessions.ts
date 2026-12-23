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

const SESSION_MS = 45_000;
type Session = Guest & {
  until: number;
  readonly used: Set<Pool>;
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
    used: new Set(),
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
      if (!stop.aborted) close(ticket);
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
    if (!session) return;
    session.until = 0;
    sessions.delete(token);
    // No driver loop lives in Tend. Finish in-flight admissions first so a
    // client closing mid-request cannot strand a lease.
    for (const name of session.used) {
      own("closing a Leasehold " + name + " session", async (signal) => {
        await session.calls
          .get(name)
          ?.catch((error) => report("finishing admission", error));
        let retryMs = 1000;
        while (!signal.aborted) {
          try {
            const answer = await registry.withPool(name, (pool) =>
              pool.call(session, { kind: "release", lease: null }),
            );
            if (answer.kind === "done") return;
            if (
              answer.kind === "refused" &&
              answer.refusal.kind.kind !== "unreachable"
            ) {
              if (answer.refusal.kind.kind !== "gone")
                report(
                  "releasing guest resources",
                  new Error(answer.refusal.why),
                );
              return;
            }
          } catch (error) {
            report("releasing guest resources", error);
          }
          await sleep(clock, retryMs, signal);
          retryMs = Math.min(retryMs * 2, SESSION_MS);
        }
      });
    }
  }

  // Serialize requests for a single holder and pool. Two concurrent variant
  // changes must never both pass the "no current lease" check.
  async function call(session: Session, name: Pool, action: GuestAction) {
    const previous = session.calls.get(name) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        if (session.until <= now()) return null;
        if (action.kind === "lease") session.used.add(name);
        return registry.withPool(name, (driver) =>
          driver.call(session, action),
        );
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
