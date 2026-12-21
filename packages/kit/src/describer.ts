import type { Describer, PreparedNote } from "../../tend/src/describe";
import { problemsIn, refusedAtWrite } from "./check";
import { askedIn, boundIn, drawnAsksIn } from "./drawn-asks";
import { KIT_LANGUAGE, NOTE_PARTS, STATIC_NOTE_PARTS } from "./kit";
import {
  namespaceStatements,
  placedDeepIn,
  placedIn,
  statementsIn,
} from "./language";
import { DESCRIPTION_CHARS, merged } from "./merge";
import { factsIn, noteHolding } from "./facts";
import { tendiesOf } from "./parts/graph/graph";
import { partsIn, pressesIn } from "./presses";
import { problemWords } from "./said";
import { KIT_VERSION } from "./version";

export const NOTE_KIT: readonly string[] = NOTE_PARTS.map((part) => part.name);

const STATIC_PARTS = new Set(STATIC_NOTE_PARTS.map((part) => part.name));
const NOTE_KIT_SET = new Set<string>(NOTE_KIT);

const ASCII_BOX = /[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬]{3,}|\+[-=]{2,}\+/;

const ASCII_ARROW_LINE = /(-->|==>|<-+|<--|──>|<──|\|[-=]+>)/;

export const hasAsciiDiagram = (markdown: string): boolean => {
  if (ASCII_BOX.test(markdown)) return true;
  const arrowLines = markdown
    .split(/\r?\n/)
    .filter((line) => ASCII_ARROW_LINE.test(line));
  return arrowLines.length >= 2;
};

const tendiesIn = (text: string): readonly string[] => {
  const placed = partsIn(text);
  const fromGraph = placed.flatMap((one) =>
    one.part === "Graph" ? tendiesOf(one.props.nodes) : [],
  );
  const looseTendy = placed.flatMap((one) =>
    one.part === "TendyNode" && typeof one.props.id === "string"
      ? [one.props.id]
      : [],
  );
  return [...new Set([...fromGraph, ...looseTendy])];
};

const NOTE_SYNTAX =
  "statements must be OpenUI Lang (either multi-line statements starting with root = ..., or one or more part calls like Diagram(...), Code(...), Compare(...), Branches(...), Split(...), Table(...), Graph(...), Board(...), Explain(...)): call board.kit for examples";

const asciiProblemsIn = (root: unknown): readonly string[] =>
  placedDeepIn(root)
    .filter(
      (one) =>
        one.part === "Markdown" &&
        typeof one.props.text === "string" &&
        hasAsciiDiagram(one.props.text),
    )
    .map(
      () =>
        "Markdown holds an ASCII diagram: draw it with Diagram(...) instead so Tend lays it out cleanly at every width",
    );

const disallowedIn = (root: unknown): readonly string[] => {
  const bad = [
    ...new Set(
      placedDeepIn(root)
        .map((one) => one.part)
        .filter((part) => !NOTE_KIT_SET.has(part)),
    ),
  ];
  return bad.map(
    (part) =>
      `${part} is not a note part (note parts are ${NOTE_KIT.join(", ")})`,
  );
};

const refusalsIn = (checked: string, root: unknown): readonly string[] => [
  ...disallowedIn(root),
  ...asciiProblemsIn(root),
  ...problemsIn(checked).map(refusedAtWrite).map(problemWords),
];

const cardBody = (title: string, entry: string): string =>
  `Card([Title(${JSON.stringify(title)}), ${entry}])`;

const cardOf = (statement: string, title: string, entry: string): string =>
  `${statement} = ${cardBody(title, entry)}`;

const prepared = (
  reasons: readonly string[],
  card: string,
  helpers: string,
): PreparedNote =>
  reasons.length > 0
    ? { kind: "refused", reasons }
    : { kind: "prepared", card, helpers };

const prepareNote = (
  statement: string,
  helpers: string,
  title: string,
  statements: string,
): PreparedNote => {
  const trimmed = statements.trim();
  if (trimmed === "")
    return {
      kind: "refused",
      reasons: [
        "statements cannot be empty: pass OpenUI statements or part calls, such as root = Diagram(...)",
      ],
    };
  if (statementsIn(trimmed).length === 0) {
    if (/[\r\n]/.test(trimmed))
      return { kind: "refused", reasons: [NOTE_SYNTAX] };
    const wrapped = `root = Stack("stack", [${trimmed}])`;
    const parsed = KIT_LANGUAGE.parse(wrapped);
    const children = placedIn(parsed.root)?.props.children;
    const held = Array.isArray(children) ? children.map(placedIn) : [];
    if (
      statementsIn(wrapped).length !== 1 ||
      held.length === 0 ||
      held.some((one) => one === null)
    )
      return { kind: "refused", reasons: [NOTE_SYNTAX] };
    return prepared(
      refusalsIn(
        `root = Stack("stack", [${cardBody(title, trimmed)}])`,
        parsed.root,
      ),
      cardOf(statement, title, trimmed),
      "",
    );
  }
  const namespaced = namespaceStatements(trimmed, helpers);
  if (namespaced === null)
    return {
      kind: "refused",
      reasons: [
        "multi-statement notes must define root = ... as the entry statement",
      ],
    };
  const card = cardOf(statement, title, namespaced.entry);
  const preview = [
    `root = Stack("stack", [${statement}])`,
    card,
    namespaced.statements,
  ].join("\n");
  return prepared(
    refusalsIn(preview, placedIn(KIT_LANGUAGE.parse(preview).root)),
    card,
    namespaced.statements,
  );
};

// A visual embedded in a decision is part of what the person approves.
// Use the note language, but keep actions and live data outside that snapshot.
export const staticNote = (
  statements: string,
): { kind: "drawn"; text: string } | { kind: "refused"; why: string } => {
  const source = statements.trim();
  const scoped = namespaceStatements(source, "visual__");
  if (scoped === null && (statementsIn(source).length || /[\r\n]/.test(source)))
    return { kind: "refused", why: NOTE_SYNTAX };
  const text =
    scoped === null
      ? `root = Stack("stack", [${source}])`
      : `root = Stack("stack", [${scoped.entry}])\n${scoped.statements}`;
  const root = KIT_LANGUAGE.parse(text).root;
  const parts = placedDeepIn(root);
  const active = parts.find(
    ({ part, props }) =>
      !STATIC_PARTS.has(part) ||
      (part === "Graph" && tendiesOf(props.nodes).length > 0),
  );
  if (active)
    return {
      kind: "refused",
      why: `${active.part} cannot appear in a read-only explanation. Tend provides the approval controls.`,
    };
  if (!parts.some((part) => part.part !== "Stack"))
    return { kind: "refused", why: NOTE_SYNTAX };
  const reasons = refusalsIn(text, root);
  return reasons.length
    ? { kind: "refused", why: reasons.join(" ") }
    : { kind: "drawn", text };
};

export const KIT_DESCRIBER: Describer = {
  merged,
  factsIn,
  noteHolding,
  pressesIn,
  tendiesIn,
  prepareNote,
  drawnAsksIn,
  askedIn,
  boundIn,
  valueChars: DESCRIPTION_CHARS,
  kit: KIT_VERSION,
};
