import {
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import {
  defineToolkit,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import { thrownWords } from "../../../../packages/world/src/index";
import {
  MCP_PROXY_SEARCH_AT_MOST,
  noToolWords,
  proxiedAnswer,
  type McpProxy,
} from "./index";
import type { Route } from "./redefined";

const parsedArguments = (
  text: string,
):
  | { readonly kind: "read"; readonly value: Json }
  | { readonly kind: "unread"; readonly why: string } => {
  try {
    return { kind: "read", value: JSON.parse(text) as Json };
  } catch (error) {
    return { kind: "unread", why: thrownWords(error) };
  }
};

const publicAnswer = (
  answer: Answer,
  implementation: string,
  target: string,
): Answer => {
  if (answer.kind !== "refused" || answer.refusal.kind.kind === "gone")
    return answer;
  const { kind, why } = answer.refusal;
  const prefix = /^\S+ refused /.exec(why)?.[0] ?? "";
  const label = prefix + implementation;
  if (!why.startsWith(label + ":") && !why.startsWith(label + " "))
    return answer;
  return refused(kind, prefix + target + why.slice(label.length));
};

export const mcpProxyToolkit = (
  proxying: Pick<McpProxy, "search" | "describe" | "call">,
  route: (target: string) => Route,
): Toolkit =>
  defineToolkit({
    id: "mcp_proxy",
    name: "MCP proxy",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      search: {
        says: `Search the MCP servers Tend signs in to on this machine for their tools, by words in a tool's name or description; every word must match, and an empty query lists them all. At most ${MCP_PROXY_SEARCH_AT_MOST} are answered, and more counts the matches left out: add words to narrow them. Each is named <server>.<tool>: read its input with mcp_proxy.describe, then call it with mcp_proxy.call. A server that cannot answer is listed under unavailable, with why; one signed out is signed in by the person: ask them with secrets.signIn if you hold it, and otherwise ask your Gardener to.`,
        input: { query: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (_tend, input) =>
          proxiedAnswer(await proxying.search(input.query), "found"),
      },
      describe: {
        says: "Describe one tool found with mcp_proxy.search, by its <server>.<tool> name: what it does and the input it takes.",
        input: { name: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (_tend, input) =>
          proxiedAnswer(await proxying.describe(input.name), "tool"),
      },
      call: {
        says: "Call one tool of an MCP server Tend signs in to, by its <server>.<tool> name as target, with its arguments as a JSON object written out as text. The server's answer comes back as it gave it.",
        input: { target: "string", arguments: "string" },
        onlyReads: false,
        reachesTendies: true,
        calledBy: "anyone",
        call: async (tend, input) => {
          const read = parsedArguments(input.arguments);
          if (read.kind === "unread")
            return refused(
              "invalid",
              `the arguments of ${input.target} are a JSON object written out as text, and these do not read: ${read.why}`,
            );
          const routed = route(input.target);
          if (routed.kind === "changed")
            return publicAnswer(
              await tend.call(routed.to, read.value),
              routed.to,
              input.target,
            );
          if (routed.kind === "hidden")
            return refused(
              "unreachable",
              noToolWords(routed.server, input.target),
            );
          return proxiedAnswer(
            await proxying.call(input.target, read.value),
            MCP_PROXY_RESULT,
          );
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: "withProgramTools",
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
