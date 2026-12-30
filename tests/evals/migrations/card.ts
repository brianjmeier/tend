import type { Call } from "../../../packages/protocol/src/index";
import {
  risksSection,
  schemaSections,
  section,
  text,
} from "../../../toolkits/pr/decision";
import { LABELS } from "../../../toolkits/pr/explained";
import { schemaPicture } from "../../../toolkits/pr/schema-picture";
import { statementsIn } from "../../../toolkits/pr/statements";
import { exampleAsk } from "../visual-asks/examples";
import type { Case } from "./cases";

export const ARMS = ["words", "drawn"] as const;

export type Arm = (typeof ARMS)[number];

export const WIDTHS = [390, 980] as const;

const WORDS =
  "Deploy risk: 1 SQL file needs your approval, as Tend could not rule out an unsafe change. Check the files in Full details.";

const drawnParts = ({ id, sql, onlyAdds, risk, prevention }: Case) => [
  ...schemaSections(
    schemaPicture([
      {
        path: `db/migrations/0007_${id}.sql`,
        statements: statementsIn(sql),
        onlyAdds,
      },
    ]),
  ),
  ...risksSection([{ risk, prevention }], []),
];

export const statementsOf = (one: Case, arm: Arm): string =>
  `root = Stack("stack", [${[
    text(one.title),
    ...section(LABELS.changes, [text(one.changes)]),
    ...(arm === "drawn"
      ? drawnParts(one)
      : section("What could go wrong", [text(one.risk), text(WORDS)])),
  ].join(", ")}])`;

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

export const correctIn = (
  { checks }: Case,
  choices: readonly string[],
): number => checks.filter(([, , answer], at) => choices[at] === answer).length;
