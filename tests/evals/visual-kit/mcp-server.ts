import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { mcpMessage, type McpDoor } from "../../../apps/daemon/src/serve/mcp";
import { refused } from "../../../packages/tend/src/answers";
import { isRecord } from "../../../packages/protocol/src/index";
import { loadAgent } from "./agent";
import agent from "../../../roles/agent";
import garden from "../../../toolkits/garden";
import messages from "../../../toolkits/messages";
import memory from "../../../toolkits/memory";
import pr from "../../../toolkits/pr";
import { gardenDescribedBy } from "tend/testing";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import board from "../../../toolkits/board/index";
import databases from "../../../toolkits/databases/index";
import type { NoteAttempt } from "./grade";

const logPath = process.env.EVAL_LOG_PATH ?? "";
const mode = (process.env.EVAL_CONFIG ?? "full") as
  "full" | "tools-only" | "baseline";

const g = gardenDescribedBy(
  {
    toolkits: [board, databases, garden, messages, memory, pr],
    roles: [agent],
  },
  KIT_DESCRIBER,
);
const worn = g.wear(agent.id);
if (worn.caller.who.kind !== "tendy")
  throw new Error("The eval needs an Agent");
const tendyId = worn.caller.who.tendy;
const local = new Set([
  "board.note",
  "board.kit",
  "board.description",
  "board.sources",
  "board.threads",
  "garden.about",
  "garden.source",
  "garden.forkedFrom",
  "garden.peers",
  "memory.recall",
  "messages.show",
  "messages.withdraw",
]);

const state: {
  blocked: string[];
  calledKit: boolean;
  attempts: NoteAttempt[];
  finalBoardText: string;
} = {
  blocked: [],
  calledKit: false,
  attempts: [],
  finalBoardText: "",
};

const flush = (): void => {
  if (logPath === "") return;
  const desc = g.described(tendyId);
  state.finalBoardText = desc.kind === "described" ? desc.text : "";
  writeFileSync(logPath, JSON.stringify(state, null, 2));
};

// Advertise the actual Agent inventory. Only calls backed by this disposable
// garden can execute. In particular, never contact a live service or spawn work.
const { tools } = await loadAgent();
const offered =
  mode === "baseline" ? tools.filter((t) => t.call === "board.note") : tools;
const door: McpDoor = {
  list: async () => offered,
  call: async (_id, { call }, input) => {
    if (!local.has(call)) {
      state.blocked.push(call);
      flush();
      return refused(
        "denied",
        "This tool is unavailable in the isolated eval garden.",
      );
    }
    const answer = await worn.call(call, input);
    if (call === "board.kit") state.calledKit = true;
    if (call === "board.note") {
      const fields = isRecord(input) ? input : {};
      state.attempts.push({
        name: String(fields.name ?? ""),
        title: String(fields.title ?? ""),
        statements: String(fields.statements ?? ""),
        accepted: answer.kind === "done",
        reasons: answer.kind === "refused" ? [answer.refusal.why] : [],
      });
    }
    flush();
    return answer;
  },
};
flush();
const signal = new AbortController().signal;
for await (const line of createInterface({ input: process.stdin })) {
  const reply = await mcpMessage(door, tendyId, line, signal);
  if (reply.kind === "answered") console.log(JSON.stringify(reply.message));
}
