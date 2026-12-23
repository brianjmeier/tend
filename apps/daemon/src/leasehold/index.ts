import { fileURLToPath } from "node:url";
import type { GuestAction } from "../../../../packages/tend/src/leases/guests";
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

function operation(
  action: unknown,
  input: Record<string, unknown>,
  variants: readonly string[],
): GuestAction | null {
  switch (action) {
    case "lease": {
      const needs = input.needs ?? variants[0];
      return typeof needs === "string" && variants.includes(needs)
        ? { kind: "lease", needs }
        : null;
    }
    case "keep":
      return typeof input.kept === "boolean"
        ? { kind: "keep", kept: input.kept }
        : null;
    case "held":
    case "using":
      return { kind: action };
    case "release":
      return { kind: "release", lease: null };
    default:
      return null;
  }
}

// Rebuild each authorized request from the allowlist. A guest cannot set
// trusted launch metadata, an owner, or an executable.
export function leaseDoor(host: Options): LeaseDoor {
  const { world, credential, granted, running, report } = host;
  const registry = poolRegistry(host);
  const sessions = guestSessions(host, registry);
  return async (token, tendy, message, signal) => {
    if (
      !isRecord(message) ||
      message.jsonrpc !== "2.0" ||
      !isRecord(message.params) ||
      !(typeof message.id === "number" || typeof message.id === "string")
    )
      return invalid("Expected an MCP request.");
    const { id, method, params } = message;
    const reply = (result: unknown) => ok({ jsonrpc: "2.0", id, result });
    const failure = (code: number, error: string) =>
      ok({ jsonrpc: "2.0", id, error: { code, message: error } });

    const complete = (result: Result) =>
      result.status !== 200
        ? result
        : reply({
            content: [{ type: "text", text: "Lease operation complete." }],
            structuredContent: result.body,
          });

    if (method === "initialize") {
      const opened = (_meta: unknown) =>
        reply({
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "tend", version: "1" },
          _meta,
        });
      if (tendy !== null)
        return opened({
          pools: registry.pools(tendy),
          attached: true,
        });
      if (token !== credential) return denied();
      const root = Array.isArray(params.roots) ? params.roots[0] : null;
      if (!isRecord(root) || typeof root.uri !== "string")
        return invalid("Expected a file URL.");
      let path: string;
      try {
        path = fileURLToPath(root.uri);
      } catch {
        return invalid("Expected a workspace file URL.");
      }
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

      return opened({
        ticket: sessions.open(workspace),
        pools: registry.pools(),
        attached: false,
      });
    }

    const session = tendy === null ? sessions.resume(token) : null;
    if (tendy === null && !session) return denied();
    if (method === "ping") return reply({});
    if (method === "tools/list") {
      const allowed = registry.pools(tendy).map((one) => one.name);
      const tools = [
        "lease",
        "held",
        "using",
        "keep",
        "release",
        ...(tendy === null ? ["close"] : []),
      ].map((name) => ({
        name,
        inputSchema: {
          type: "object",
          properties: {
            pool: { type: "string", enum: allowed },
            needs: { type: "string" },
            kept: { type: "boolean" },
          },
        },
      }));
      return reply({ tools });
    }
    if (method !== "tools/call") return failure(-32601, "Unknown MCP method.");
    if (
      typeof params.name !== "string" ||
      !["lease", "held", "using", "keep", "release", "close"].includes(
        params.name,
      )
    )
      return failure(-32602, "Unknown lease tool.");
    const args = isRecord(params.arguments) ? params.arguments : {};

    if (session && params.name === "close") {
      sessions.close(token);
      return complete(ok({}));
    }
    const selected = registry.find(args.pool);
    if (!selected) return invalid("No such pool in Tend.");
    const { name, id: toolkit, pool } = selected;
    const action = operation(params.name, args, pool.variants);
    if (!action) return invalid("Unsupported lease operation or variant.");
    if (tendy !== null) {
      if (!granted(tendy, toolkit + "." + action.kind)) return denied();
      const input: Json =
        action.kind === "lease"
          ? name === "server"
            ? { name: "dev" }
            : { needs: action.needs }
          : action.kind === "keep"
            ? { tendy, kept: action.kept }
            : action.kind === "using"
              ? { tendy }
              : {};
      return complete(
        answer(
          await running.call(tendy, toolkit + "." + action.kind, input, signal),
        ),
      );
    }
    if (!session) return denied();
    try {
      const result = await sessions.call(session, name, action);
      return result ? complete(answer(result)) : denied();
    } catch (error) {
      report("answering a Leasehold request", error);
      return invalid("Tend could not complete this lease request.");
    }
  };
}
