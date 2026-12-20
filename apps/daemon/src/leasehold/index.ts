import { operation, type Opened } from "leasehold/tend-protocol";
import {
  isRecord,
  type TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Runtime } from "../runtime/index";
import { guestSessions, type SessionHost } from "./sessions";
import { poolRegistry } from "./pools";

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

type Options = SessionHost & {
  running: Pick<Runtime, "toolkitHand" | "call">;
  root: () => TendyId | null;
  available: (id: ToolkitId) => boolean;
  granted: (tendy: TendyId, tool: string) => boolean;
  credential: string;
};

export function leaseDoor(host: Options): LeaseDoor {
  const { world, credential, granted, running, report } = host;
  const registry = poolRegistry(host);
  const sessions = guestSessions(host, registry);
  return async (token, tendy, body, signal) => {
    if (!isRecord(body)) return invalid("Expected a Leasehold request.");
    if (body.action === "open") {
      if (tendy !== null)
        return ok({
          pools: registry.pools(tendy),
          attached: true,
        } satisfies Opened);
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

      return ok({
        ticket: sessions.open(workspace),
        pools: registry.pools(),
        attached: false,
      } satisfies Opened);
    }
    const session = tendy === null ? sessions.resume(token) : null;
    if (tendy === null && !session) return denied();
    if (session && body.action === "close") {
      sessions.close(token);
      return ok({});
    }
    if (session && body.action === "heartbeat") return ok({});
    const selected = registry.find(body.pool);
    if (!selected) return invalid("No such pool in Tend.");
    const { name, id, pool } = selected;
    const action = operation(body, pool.variants);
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
      const result = await sessions.call(session, name, action);
      return result ? answer(result) : denied();
    } catch (error) {
      report("answering a Leasehold request", error);
      return invalid("Tend could not complete this lease request.");
    }
  };
}
