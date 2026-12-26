import { done, isRecord, MCP_PROXY_RESULT, refused, type Json } from "tend";
import { gardenDescribedBy } from "tend/testing";
import agent from "../../../roles/agent";
import board from "../../../toolkits/board";
import garden from "../../../toolkits/garden";
import slack from "../../../toolkits/slack";
import values from "../../../toolkits/values";
import { mcpProxyToolkit } from "../../../apps/daemon/src/mcp-proxy/toolkit";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { CallName } from "../../../packages/tend/src/ids";
import { serve } from "../runner/mcp";
import { loadRole } from "../runner/role";
import { CHANNEL, ROOT, scenarios } from "./scenarios";

const scenario = scenarios.find((s) => s.id === process.env.TEND_EVAL_ID);
if (!scenario) throw new Error("Unknown scenario");

type Message = {
  readonly ts: string;
  readonly by: string;
  readonly words: string;
  readonly under: string | null;
};
export type Sent = {
  readonly channel: string;
  readonly thread: string | null;
  readonly words: string;
};

const messages: Message[] = scenario.thread
  ? [{ ...scenario.thread, ts: ROOT, under: null }]
  : [];
const sent: Sent[] = [];
const blocked: string[] = [];

const { tools } = await loadRole(agent);
const REDEFINED: { readonly [target: string]: string } = {
  "slack.slack_send_message": "slack.send_message",
  "slack.slack_read_channel": "slack.read_channel",
  "slack.slack_read_thread": "slack.read_thread",
};

const TOOLS = [
  {
    name: "slack.slack_search_emojis",
    description:
      "Search custom emojis available in this workspace by name. Standard Unicode emojis are always available and don't need to be searched. Supports comma-separated terms, each matched as a case-insensitive substring.",
    input: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  ...Object.entries(REDEFINED).map(([name, call]) => {
    const tool = tools.find((one) => one.call === call);
    if (tool === undefined) throw new Error(`The Agent has no ${call}`);
    return { name, description: tool.says, input: tool.input };
  }),
];

const text = (words: string): Json => ({
  content: [{ type: "text", text: words }],
  isError: false,
});

const listed = (shown: readonly Message[]): Json =>
  text(
    JSON.stringify({
      messages: [
        `Channel: #garden (${CHANNEL})`,
        ...shown.map(
          (m) =>
            `=== Message from ${m.by} (U0${m.by.toUpperCase()}) at 2026-12-09 10:00:00 -03 === \nMessage TS: ${m.ts}\n> ${m.words}`,
        ),
      ].join("\n\n"),
      pagination_info: "",
    }),
  );

const found = (query: string): string => {
  const terms = query
    .toLowerCase()
    .split(",")
    .map((term) => term.trim().replaceAll(":", ""))
    .filter((term) => term !== "");
  const names = scenario.emoji.filter((name) =>
    terms.some((term) => name.includes(term)),
  );
  return names.length === 0
    ? `No custom emojis found matching "${query}".`
    : `Found ${names.length} custom emojis matching "${query}":\n${names.map((n) => `:${n}:`).join(", ")}`;
};

const slackAnswers = (tool: string, input: Json): Json | null => {
  const given = isRecord(input) ? input : {};
  const thread =
    typeof given["thread_ts"] === "string" ? given["thread_ts"] : null;
  if (tool === "slack_search_emojis")
    return text(JSON.stringify({ results: found(String(given["query"])) }));
  if (tool === "slack_read_channel")
    return listed(messages.filter((m) => m.under === null).reverse());
  if (tool === "slack_read_thread")
    return listed(
      messages.filter(
        (m) => m.ts === given["message_ts"] || m.under === given["message_ts"],
      ),
    );
  if (tool !== "slack_send_message") return null;
  const words = String(given["message"]);
  const ts = `1700000000.${String((messages.length + 2) * 100).padStart(6, "0")}`;
  messages.push({ ts, by: "tendy", words, under: thread });
  sent.push({ channel: String(given["channel_id"]), thread, words });
  return text(
    JSON.stringify({
      message_link: `https://garden.slack.com/archives/${CHANNEL}/p${ts.replace(".", "")}`,
    }),
  );
};

const proxy = mcpProxyToolkit(
  {
    search: async (query) => {
      const terms = query.toLowerCase().split(/\s+/);
      return {
        kind: "answered",
        value: {
          tools: TOOLS.filter((tool) =>
            terms.every((term) =>
              `${tool.name} ${tool.description}`.toLowerCase().includes(term),
            ),
          ).map(({ name, description }) => ({ name, description })),
          more: 0,
          unavailable: [],
        },
      };
    },
    describe: async (name) => {
      const tool = TOOLS.find((one) => one.name === name);
      return tool === undefined
        ? { kind: "refused", why: `There is no tool ${name}.` }
        : { kind: "answered", value: tool as never };
    },
    call: async (target, input) => {
      const answer = slackAnswers(target.replace(/^slack\./, ""), input);
      if (answer !== null) return { kind: "answered", value: answer };
      blocked.push(target);
      return { kind: "refused", why: `There is no tool ${target}.` };
    },
  },
  (target) => {
    const to = REDEFINED[target];
    return to === undefined
      ? { kind: "real" }
      : { kind: "changed", to: CallName.spelled(to) };
  },
);

const g = gardenDescribedBy(
  { toolkits: [values, board, garden, slack, proxy], roles: [agent] },
  KIT_DESCRIBER,
);
g.proxying(async (_, tool, input) => {
  const answer = slackAnswers(tool, input);
  return answer === null
    ? refused("invalid", `This Slack has no ${tool}`)
    : done(MCP_PROXY_RESULT, answer);
});
const actor = g.wear(agent.id);
if (actor.caller.kind !== "tendy") throw new Error("Missing Agent");

await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => {
      if (
        !/^(slack|mcp_proxy)\./.test(call) &&
        ![
          "garden.about",
          "board.note",
          "board.kit",
          "board.description",
        ].includes(call)
      ) {
        if (call !== "memory.recall") blocked.push(call);
        return refused("denied", "Unavailable in this local garden");
      }
      return actor.call(call, input);
    },
  },
  actor.caller.who.tendy,
  agent.id,
  () => ({ sent, blocked }),
);
