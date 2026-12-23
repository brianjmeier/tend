import { digest } from "./files";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { mcpMessage, type McpDoor } from "../../../apps/daemon/src/serve/mcp";
import {
  isRecord,
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { done, refused } from "../../../packages/tend/src/answers";
import { start, type Reply, type Trace } from "./trace";

// A proxied server's answer reaches the client as that server gave it.
export const outcomeOf = (
  result:
    | { structuredContent?: Answer; content?: Json; isError?: boolean }
    | undefined,
): Reply["outcome"] => {
  if (result?.structuredContent) return result.structuredContent;
  if (!Array.isArray(result?.content)) return { kind: "transport-error" };
  if (result.isError !== true) return done(MCP_PROXY_RESULT, result);
  const words = result.content.flatMap((part) =>
    isRecord(part) && typeof part.text === "string" ? [part.text] : [],
  );
  return refused("unreachable", words.join("\n"));
};

/** Which of the person's prompts the program is at. */
export const turnNow = (): number => {
  const file = `${process.env.EVAL_LOG_PATH}.turn`;
  return existsSync(file) ? Number(readFileSync(file, "utf8")) : 1;
};

// Log the wire request before lookup so unknown and denied calls survive too.
export async function serve(
  door: McpDoor,
  actor: TendyId,
  role: string,
  snapshot: () => object,
) {
  const file = process.env.EVAL_LOG_PATH!;
  const trace: Trace = [];
  const tools = await door.list(actor);
  const inventory = digest(tools);
  const flush = () =>
    writeFileSync(file, JSON.stringify({ ...snapshot(), trace, inventory }), {
      mode: 0o600,
    });
  flush();
  const signal = new AbortController().signal;
  for await (const line of createInterface({ input: process.stdin })) {
    const request = JSON.parse(line);
    const turn = turnNow();
    const name = request.params?.name;
    const finish =
      request.method === "tools/call"
        ? start(
            trace,
            actor,
            role,
            turn,
            tools.find((t) => t.mcp === name)?.call ?? name,
            request.params?.arguments ?? {},
            turn + "/" + request.id,
          )
        : null;
    if (finish) flush();
    try {
      const reply = await mcpMessage(door, actor, line, signal);
      if (reply.kind === "answered") {
        if (finish) {
          const message = JSON.parse(JSON.stringify(reply.message));
          finish(outcomeOf(message.result));
          flush();
        }
        console.log(JSON.stringify(reply.message));
      }
    } catch (error) {
      finish?.({ kind: "transport-error" });
      flush();
      throw error;
    }
  }
}
