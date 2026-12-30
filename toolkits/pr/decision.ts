import {
  acceptedNow,
  isAboutCheck,
  isToEveryChange,
  shownProof,
  type Asking,
  type Judging,
  type NeedWhy,
  type Proof,
} from "./agreement";
import type { Names } from "./blocks";
import {
  checkState,
  LABELS,
  openingOf,
  riskLine,
  type Risk,
} from "./explained";
import { diagram, pictureLines } from "./picture";
import { isSql, PAST_THE_LIST, type Hazards } from "./hazards";
import { schemaPicture, type SchemaPicture } from "./schema-picture";
import { inTheirLines, short } from "./send";

const WHY: Record<NeedWhy, string> = {
  hazard: "Deploy risk",
  undo: "Cannot undo",
  choice: "Your choice",
};

const DATABASE = "What changes in the database";

const POLICIES = "Policies";

const DRAWN_CHARS = 100_000;

const TOO_LARGE =
  "This change is too large to draw. Read its SQL on the pull request before you decide.";

const CHECKS = {
  passed: { badge: "Passed", tone: "good", words: "passed on GitHub" },
  skipped: {
    badge: "Skipped",
    tone: "warn",
    words: "was skipped or ended without a result",
  },
  open: { badge: "Not passed", tone: "warn", words: "has not passed" },
} as const;

export const text = (words: string) => `Text(${JSON.stringify(words)})`;
const row = (label: string, words: string, tone: "plain" | "good" | "warn") =>
  `Stack("row", [Badge(${JSON.stringify(label)}, "${tone}"), ${text(words)}])`;

const changeOf = (before: string, after: string) =>
  `Stack("row", [${text(`Before: ${before}`)}, ${text(`After: ${after}`)}])`;

export const section = (
  name: string,
  parts: readonly string[],
): readonly string[] =>
  parts.length === 0
    ? []
    : [`Section(${JSON.stringify(name)}, "stack", [${parts.join(", ")}])`];

export const schemaOf = (asks: readonly Asking[]): SchemaPicture | null => {
  const files = asks.flatMap(({ detail }) =>
    detail?.kind === "schema" ? [detail] : [],
  );
  return files.length === 0 ? null : schemaPicture(files);
};

export const schemaSections = (
  schema: SchemaPicture | null,
): readonly string[] => {
  const drawn = [
    ...section(DATABASE, schema?.visual == null ? [] : [schema.visual]),
    ...section(POLICIES, schema?.policies == null ? [] : [schema.policies]),
  ];
  return drawn.join("").length <= DRAWN_CHARS
    ? drawn
    : section(DATABASE, [text(TOO_LARGE)]);
};

type Weighed = readonly [
  risk: string,
  prevention: string,
  state: "prevented" | "open" | "yours",
];

const yours = (risk: string): Weighed => [risk, "", "yours"];

const unlistedRow = (what: string): Weighed => yours(`${WHY.hazard}: ${what}`);

const scopeOf = (files: number): readonly Weighed[] =>
  files === 0
    ? []
    : [
        yours(
          `${WHY.hazard}: ${files} file${files === 1 ? " needs" : "s need"} your approval, as Tend could not rule out an unsafe change. Check the files in Full details.`,
        ),
      ];

const UNREAD_FILES =
  "Tend could not read its files, so it cannot rule out a migration or infrastructure";

const linesUnder = (
  title: string,
  lines: readonly string[],
): readonly string[] =>
  lines.length === 0
    ? []
    : [[title, ...lines.map((one) => `- ${one}`)].join("\n")];

export const hazardParts = (
  hazards: Hazards | null,
  risks: readonly Risk[],
): { readonly drawn: readonly string[]; readonly lines: readonly string[] } => {
  const files = hazards?.files ?? [];
  const sql = files.filter((one) => isSql(one.path));
  const others = files.filter((one) => !isSql(one.path));
  const schema = sql.length === 0 ? null : schemaPicture(sql);
  const unlisted =
    hazards === null ? UNREAD_FILES : hazards.whole ? null : PAST_THE_LIST;
  const rows = unlisted === null ? [] : [unlistedRow(unlisted)];
  return {
    drawn: [
      ...schemaSections(schema),
      ...risksSection(risks, [...scopeOf(others.length), ...rows]),
    ],
    lines: [
      ...linesUnder(`${LABELS.risks}:`, risks.map(riskLine)),
      ...(schema === null ? [] : [schema.lines.join("\n")]),
      ...linesUnder(
        "Files that may be a deploy risk:",
        others.map((one) => one.path),
      ),
      ...rows.map(([risk]) => risk),
    ],
  };
};

const concernOf = (ask: Asking): readonly Weighed[] => {
  const { detail, what } = ask;
  if (detail?.kind === "need")
    return detail.need.why === "choice"
      ? []
      : [yours(`${WHY[detail.need.why]}: ${detail.need.what}`)];
  if (detail?.kind === "unlisted") return [unlistedRow(what)];
  return isAboutCheck(ask) ? [yours(`Failed check: ${what}`)] : [];
};

const choiceOf = (ask: Asking): readonly string[] => {
  const { detail, what } = ask;
  if (detail?.kind === "need")
    return detail.need.why === "choice" ? [detail.need.what] : [];
  return detail === undefined && !isAboutCheck(ask) && !isToEveryChange(ask)
    ? [what]
    : [];
};

const weighed = ({ risk, prevention }: Risk): Weighed =>
  prevention === null ? [risk, "", "open"] : [risk, prevention, "prevented"];

export const risksSection = (
  risks: readonly Risk[],
  more: readonly Weighed[],
): readonly string[] => {
  const rows = [...risks.map(weighed), ...more];
  return section(
    LABELS.risks,
    rows.length === 0 ? [] : [`Risks(${JSON.stringify(rows)})`],
  );
};

type Told = {
  readonly line: string;
  readonly part: string;
};

type Evidence = Pick<Judging, "agreement" | "facts" | "explaining">;

const proofOf = ({ agreement, facts }: Evidence, proof: Proof): Told => {
  if (proof.kind === "check") {
    const { badge, tone, words } = CHECKS[checkState(facts, proof.check)];
    return {
      line: `- the check “${proof.check}” ${words}`,
      part: row(badge, proof.check, tone),
    };
  }
  const shown = shownProof(agreement, facts.head, proof.what);
  const evidence =
    shown === undefined ? "not shown" : inTheirLines(shown.evidence);
  if (shown?.result === undefined)
    return {
      line: `- ${proof.what}: ${evidence}`,
      part:
        shown === undefined
          ? row("Not shown", proof.what, "warn")
          : row("Reported", proof.what, "plain"),
    };
  return {
    line: `- ${proof.what}: ${shown.result}\n    ${evidence}`,
    part: text(`${proof.what}: ${shown.result}`),
  };
};

export const decisionOf = <T extends Evidence>(
  judging: T,
  asks: readonly Asking[],
  schema: SchemaPicture | null,
  title: string,
  nameOf: Names,
): { readonly visual: string; readonly evidence: readonly string[] } => {
  const { agreement, facts, explaining } = judging;
  const opening = openingOf(explaining, agreement, facts, nameOf);
  const said = opening.kind === "said" ? opening : null;
  const checked = explaining.kind === "said" ? explaining.said.checked : null;
  const answers = (one: Proof): boolean =>
    one.kind === "check"
      ? checked?.kind === "check" && checked.check === one.check
      : checked?.kind === "shown" && checked.what === one.what;
  const proofs = agreement.terms?.proof ?? [];
  const rest = proofs
    .filter((one) => !answers(one))
    .map((one) => proofOf(judging, one));
  const inFull = proofs.flatMap((one) => {
    const shown =
      one.kind === "shown" && answers(one)
        ? shownProof(agreement, facts.head, one.what)
        : undefined;
    return shown === undefined
      ? []
      : [`${shown.what}, in full: ${inTheirLines(shown.evidence)}`];
  });
  const picture =
    explaining.kind === "said" && explaining.picture?.kind === "drawn"
      ? explaining.picture
      : null;
  const compared = asks.flatMap(({ detail }) =>
    detail?.kind === "need" && detail.need.change !== undefined
      ? [detail.need.change]
      : [],
  );
  const parts = [
    text(title),
    ...(opening.kind === "unsaid"
      ? [row("Not explained", opening.why, "warn")]
      : []),
    ...(picture !== null && said !== null
      ? [diagram(LABELS.changes, picture), text(said.changes)]
      : section(LABELS.changes, [
          ...(said === null ? [] : [text(said.changes)]),
          ...new Set(
            compared.map(({ before, after }) => changeOf(before, after)),
          ),
        ])),
    ...schemaSections(schema),
    ...risksSection(said?.risks ?? [], [
      ...asks.flatMap(concernOf),
      ...scopeOf(asks.filter(({ detail }) => detail?.kind === "file").length),
    ]),
    ...section(WHY.choice, asks.flatMap(choiceOf).map(text)),
    ...section(LABELS.checked, [
      ...(said === null
        ? []
        : [
            said.checked.answers
              ? text(said.checked.words)
              : row("Not answered", said.checked.words, "warn"),
          ]),
      ...rest.map((one) => one.part),
      ...(acceptedNow(agreement, facts.head, explaining) &&
      checked?.kind !== "reviewer"
        ? [row("Accepted", "Tend review", "good")]
        : []),
    ]),
    ...(said === null ? [] : [text(said.by)]),
  ];
  return {
    visual: `root = Stack("stack", [${parts.join(", ")}])`,
    evidence: [
      ...(picture === null
        ? []
        : [
            ...pictureLines(picture),
            ...compared.flatMap(({ before, after }) => [
              `Before: ${before}`,
              `After: ${after}`,
            ]),
          ]),
      ...inFull,
      ...(rest.length === 0
        ? []
        : [
            `Shown on this version (${short(facts.head)}):`,
            ...rest.map((one) => one.line),
          ]),
    ],
  };
};
