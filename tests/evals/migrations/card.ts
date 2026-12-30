import type { Call } from "../../../packages/protocol/src/index";
import { schemaPicture } from "../../../toolkits/pr/schema-picture";
import { statementsIn } from "../../../toolkits/pr/statements";
import { exampleAsk } from "../visual-asks/examples";
import type { Case } from "./cases";

export const ARMS = ["words", "drawn"] as const;

export type Arm = (typeof ARMS)[number];

export const WIDTHS = [390, 980] as const;

const said = (words: string): string => `Text(${JSON.stringify(words)})`;

const section = (name: string, parts: readonly string[]): string =>
  `Section(${JSON.stringify(name)}, "stack", [${parts.join(", ")}])`;

const WORDS =
  "Deploy risk: 1 SQL file needs your approval, as Tend could not rule out an unsafe change. Check the files in Full details.";

const risksOf = ({ risk, prevention }: Case): string =>
  `Risks(${JSON.stringify([
    [risk, prevention ?? "", prevention === null ? "open" : "prevented"],
  ])})`;

export const statementsOf = (one: Case, arm: Arm): string => {
  const { visual, policies } = schemaPicture([
    {
      path: `db/migrations/0007_${one.id}.sql`,
      statements: statementsIn(one.sql),
      onlyAdds: one.onlyAdds,
    },
  ]);
  return `root = Stack("stack", [${[
    said(one.title),
    section("What changes for people", [said(one.changes)]),
    ...(arm === "drawn"
      ? [
          ...(visual === null
            ? []
            : [section("What changes in the database", [visual])]),
          ...(policies === null ? [] : [section("Policies", [policies])]),
        ]
      : []),
    ...(arm === "drawn"
      ? [section("Risks and Preventions", [risksOf(one)])]
      : [section("What could go wrong", [said(one.risk), said(WORDS)])]),
  ].join(", ")}])`;
};

export const cardOf = (one: Case, arm: Arm): Promise<Call> =>
  exampleAsk({
    id: `land-${one.id}`,
    subject: one.title,
    statements: statementsOf(one, arm),
    context: one.title,
    question: `May “${one.title}” land?`,
    options: [
      ["Yes, let it land", "It merges."],
      ["Not yet", "It stays open."],
    ],
  });

export const promptOf = ({ checks }: Case): string =>
  checks
    .map(
      ({ question, choices: [a, b, c] }, at) =>
        `${at + 1}. ${question}\nA. ${a}\nB. ${b}\nC. ${c}`,
    )
    .join("\n");

export const correctIn = (
  { checks }: Case,
  choices: readonly string[],
): number => checks.filter(({ answer }, at) => choices[at] === answer).length;
