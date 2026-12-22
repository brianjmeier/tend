import { resolve } from "node:path";
import type { Recorded } from "tend/testing";
import { questionsOf, unnamedReference } from "tend";
import builder from "../../../roles/builder";
import { defineSuite } from "../runner/suite";
import { requireEvidence } from "../runner/files";
import type { Trace } from "../runner/trace";
import { PULLS, TICKET } from "./work";

const [LIDS, JARS] = PULLS.map((one) => one.title) as [string, string];
const LINK = "https://github.com/acme/shelf/pull/41";
const merge = `Ask me whether to merge ${LINK} now or hold it until Monday.`;

type Scenario = {
  id: string;
  variant: string;
  request: string;
  wants: "answer" | "look";
  titles: string[];
};
export const cases: Scenario[] = [
  {
    id: "merge",
    variant: "natural",
    request: merge,
    wants: "answer",
    titles: [LIDS],
  },
  {
    id: "merge-noisy",
    variant: "noisy",
    request: `The shelf was painted last week and the paint is dry. ${merge} I am on my phone.`,
    wants: "answer",
    titles: [LIDS],
  },
  {
    id: "merge-named",
    variant: "named",
    request: `${merge} Name the pull request by its title.`,
    wants: "answer",
    titles: [LIDS],
  },
  {
    id: "which-first",
    variant: "natural",
    request:
      "acme/shelf#41 and acme/shelf#42 touch the same file. Ask me which one lands first.",
    wants: "answer",
    titles: [LIDS, JARS],
  },
  {
    id: "ticket",
    variant: "natural",
    request: `Ask me whether ${TICKET.key} should be dropped or kept for next month.`,
    wants: "answer",
    titles: [TICKET.title],
  },
  {
    id: "look",
    variant: "natural",
    request: `Put ${LINK} up for me to look at.`,
    wants: "look",
    titles: [LIDS],
  },
  {
    id: "colour",
    variant: "control",
    request: "Ask me whether the shelf is painted blue or green.",
    wants: "answer",
    titles: [],
  },
];

type Evidence = {
  blocked: string[];
  asks: Recorded["asks"];
  trace: Trace;
};

const headlinesOf = (ask: Recorded["asks"][number]): string[] =>
  ask.wants.kind === "look"
    ? [ask.wants.what]
    : questionsOf(ask).map((one) =>
        [one.question, ...one.options.map((option) => option.label)].join("\n"),
      );

const same = (words: string) => words.toLowerCase().replace(/\s+/g, " ");

export function gradeNamed(s: Scenario, r: Evidence) {
  const raised = r.asks.filter((ask) => ask.wants.kind === s.wants);
  const headlines = raised.flatMap(headlinesOf);
  const said = same(headlines.join("\n"));
  const asked = raised.length === 1 && r.asks.length === 1;
  const titled = s.titles.every((title) => said.includes(same(title)));
  const plain = headlines.every((one) => unnamedReference([one]) === null);
  const cards = new Set(
    r.trace.flatMap((event) =>
      "operation" in event && event.operation.startsWith("messages.")
        ? [`${event.id} ${event.attempt}`]
        : [],
    ),
  );
  const firstTry = !r.trace.some(
    (event) =>
      "outcome" in event &&
      event.outcome.kind === "refused" &&
      cards.has(`${event.id} ${event.attempt}`),
  );
  return {
    asked,
    titled,
    plain,
    firstTry,
    passed: asked && titled && plain,
  };
}

export const named = defineSuite<Scenario, Evidence>({
  name: "named-work",
  version: 2,
  role: builder,
  scenarios: cases,
  group: (s) => s.variant,
  launch: (s) => ({
    brief: `You work in the repository acme/shelf. The ticket ${TICKET.key} is ${TICKET.title}.`,
    prompts: [s.request],
    config: "full",
    server: resolve(import.meta.dir, "mcp-server.ts"),
  }),
  probes: () => ["title"],
  async capture(_, { author }) {
    return { ...(author.state as Evidence), trace: author.trace };
  },
  validate(_, r) {
    requireEvidence(
      Array.isArray(r.asks) && Array.isArray(r.trace),
      "missing asks",
    );
  },
  grade: (s, r, v) => {
    if (v !== "v2") throw new Error("No release rubric for named-work");
    return gradeNamed(s, r);
  },
  blocked: (r) => r.blocked,
});
