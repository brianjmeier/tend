import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { mcpMessage, type McpDoor } from "../../../apps/daemon/src/serve/mcp";
import { inventory } from "./agent";
import { trial } from "./garden";
import { scenarios } from "./scenarios";

const scenario = scenarios.find((s) => s.id === process.env.TEND_EVAL_ID);
const path = process.env.TEND_EVAL_LOG;
if (!scenario || !path) throw new Error("Missing trial settings");
const { tools } = await inventory();
const session = await trial(scenario);
const flush = () =>
  writeFileSync(path, JSON.stringify(session.evidence()), { mode: 0o600 });
const door: McpDoor = {
  list: async () => tools,
  call: async (_id, { call }, input) => {
    const answer = await session.call(call, input);
    flush();
    return answer;
  },
};
flush();
const signal = new AbortController().signal;
for await (const line of createInterface({ input: process.stdin })) {
  const reply = await mcpMessage(door, session.id, line, signal);
  if (reply.kind === "answered") console.log(JSON.stringify(reply.message));
}
