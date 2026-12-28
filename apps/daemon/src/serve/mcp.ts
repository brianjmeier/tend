import { unknownCallWords } from "../settings/old-calls";
import {
  closest,
  isRecord,
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { FOUND_BY_SEARCH } from "../../../../packages/programs/src/adapters";
import { refused } from "../../../../packages/tend/src/answers";
import type { Listed } from "../registry/index";

export type McpDoor = {
  /** For a call, the list may stop once it includes the requested MCP name. */
  list(tendy: TendyId, requested?: string): Promise<readonly Listed[]>;
  call(
    tendy: TendyId,
    listed: Listed,
    input: Json,
    signal: AbortSignal,
  ): Promise<Answer>;
  /** What waits for the Tendy and it has not been told of, said once. */
  waiting(tendy: TendyId): string | null;
};

export type McpReply =
  | { readonly kind: "accepted" }
  | { readonly kind: "answered"; readonly message: Json };

export const PROTOCOL = "2025-06-18";

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const NO_METHOD = -32601;
const INVALID_PARAMS = -32602;

const failed = (id: Json, code: number, message: string): McpReply => ({
  kind: "answered",
  message: { jsonrpc: "2.0", id, error: { code, message } },
});

const answered = (id: Json, result: Json): McpReply => ({
  kind: "answered",
  message: { jsonrpc: "2.0", id, result },
});

const handedOn = (answer: Answer): Json | null => {
  if (answer.kind !== "done") return null;
  const fields = Object.keys(answer.done);
  return fields.length === 1 && fields[0] === MCP_PROXY_RESULT
    ? answer.done[MCP_PROXY_RESULT]!
    : null;
};

const toolResult = (answer: Answer): Json =>
  handedOn(answer) ?? {
    content: [{ type: "text", text: JSON.stringify(answer) }],
    structuredContent: answer,
    isError: answer.kind === "refused",
  };

const withWaiting = (result: Json, waiting: () => string | null): Json => {
  if (!isRecord(result) || !Array.isArray(result.content)) return result;
  const words = waiting();
  return words === null
    ? result
    : {
        ...(result as { readonly [key: string]: Json }),
        content: [
          ...(result.content as readonly Json[]),
          { type: "text", text: words },
        ],
        // Some programs read only this one of the two.
        ...(isRecord(result.structuredContent)
          ? {
              structuredContent: {
                ...(result.structuredContent as Record<string, Json>),
                waitingFromThePerson: words,
              },
            }
          : {}),
      };
};

const initialized = (params: unknown): Json => {
  const asked =
    isRecord(params) && typeof params.protocolVersion === "string"
      ? params.protocolVersion
      : PROTOCOL;
  return {
    protocolVersion: asked,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "tend", version: "tracer" },
  };
};

const listed = (tools: readonly Listed[]): Json => ({
  tools: tools.map((one) => ({
    name: one.mcp,
    description: one.says,
    inputSchema: one.input as Json,
    ...(one.upfront ? {} : { _meta: FOUND_BY_SEARCH }),
  })),
});

const called = async (
  door: McpDoor,
  tendy: TendyId,
  id: Json,
  params: unknown,
  signal: AbortSignal,
): Promise<McpReply> => {
  if (!isRecord(params) || typeof params.name !== "string")
    return failed(id, INVALID_PARAMS, "tools/call takes { name, arguments }");
  const input =
    params.arguments === undefined ? {} : (params.arguments as Json);
  const tools = await door.list(tendy, params.name);
  const found = tools.find((one) => one.mcp === params.name);
  if (found === undefined) {
    return answered(
      id,
      toolResult(
        refused(
          {
            kind: "unknown",
            closest: closest(
              params.name,
              tools.map((one) => one.mcp),
            ),
          },
          unknownCallWords(
            params.name,
            `${params.name} is not one of your tools`,
          ),
        ),
      ),
    );
  }
  const result = toolResult(await door.call(tendy, found, input, signal));
  return answered(
    id,
    withWaiting(result, () => (signal.aborted ? null : door.waiting(tendy))),
  );
};

export const mcpMessage = async (
  door: McpDoor,
  tendy: TendyId,
  body: string,
  signal: AbortSignal,
): Promise<McpReply> => {
  const parsed = (():
    | { readonly kind: "read"; readonly value: unknown }
    | { readonly kind: "unread" } => {
    try {
      return { kind: "read", value: JSON.parse(body) };
    } catch {
      return { kind: "unread" };
    }
  })();
  if (parsed.kind === "unread")
    return failed(null, PARSE_ERROR, "the message is not JSON");
  const message = parsed.value;
  if (
    !isRecord(message) ||
    message.jsonrpc !== "2.0" ||
    typeof message.method !== "string"
  )
    return failed(
      null,
      INVALID_REQUEST,
      "a message is JSON-RPC 2.0 with a method",
    );
  if (message.id === undefined) return { kind: "accepted" };
  const id = message.id as Json;
  if (message.method === "initialize")
    return answered(id, initialized(message.params));
  if (message.method === "ping") return answered(id, {});
  if (message.method === "tools/list")
    return answered(id, listed(await door.list(tendy)));
  if (message.method === "tools/call")
    return called(door, tendy, id, message.params, signal);
  return failed(id, NO_METHOD, `Tend serves no ${message.method}`);
};
