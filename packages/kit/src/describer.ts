import { ASK_FACT } from "../../protocol/src/index";
import type { Describer, PreparedNote } from "../../tend/src/describe";
import { problemsIn, refusedAtWrite } from "./check";
import { askedIn, boundIn, drawnAsksIn } from "./drawn-asks";
import { KIT_LANGUAGE, NOTE_PARTS, STATIC_NOTE_PARTS } from "./kit";
import {
  namespaceStatements,
  placedDeepIn,
  placedIn,
  statementsIn,
  type Placed,
} from "./language";
import { isToned } from "./given";
import { DESCRIPTION_CHARS, merged } from "./merge";
import { factsIn, noteHolding } from "./facts";
import { nodesOf, tendiesOf } from "./parts/graph/graph";
import { rowsIn, rowsOf } from "./parts/table/table";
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

const ONE_ROOT =
  'Define exactly one root. To show multiple parts, use root = Stack("stack", [trial, risks]) and define trial and risks on separate lines.';

const duplicateName = (name: string) =>
  `Two statements define ${JSON.stringify(name)}. Give each part its own name and refer to it by that name.`;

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

const WAITS_UNASKED =
  'the waits tone says the person must act, and this note holds nothing they can answer: draw an Ask beside it, or show an ask you raised with Fact(id, label, "garden.ask", "ask=<its id>", "state"); what waits on no one takes another tone';

const toneOf = (value: unknown): unknown => (isToned(value) ? value[1] : null);

const tonesIn = (one: Placed): readonly unknown[] => {
  if (one.part === "Table") {
    const rows = rowsOf(one.props.rows);
    return rows.kind === "read"
      ? rowsIn(rows.value).flatMap((row) => row.cells.map((cell) => cell.tone))
      : [];
  }
  if (one.part === "Graph") {
    const nodes = nodesOf(one.props.nodes);
    return nodes.kind === "read"
      ? nodes.value.map((node) =>
          node.kind === "work" ? (node.state?.tone ?? null) : null,
        )
      : [];
  }
  if (one.part === "Code" && Array.isArray(one.props.annotations))
    return one.props.annotations.map((row: unknown) =>
      Array.isArray(row) ? row[2] : null,
    );
  return [one.props.tone, toneOf(one.props.state)];
};

const answerable = (one: Placed): boolean =>
  one.part === "Ask" ||
  one.part === "Decision" ||
  (one.part === "Fact" && one.props.source === ASK_FACT);

const unaskedWaitsIn = (root: unknown): readonly string[] => {
  const placed = placedDeepIn(root);
  return placed.some((one) => tonesIn(one).includes("waits")) &&
    !placed.some(answerable)
    ? [WAITS_UNASKED]
    : [];
};

const refusalsIn = (checked: string, root: unknown): readonly string[] => [
  ...disallowedIn(root),
  ...asciiProblemsIn(root),
  ...problemsIn(checked).map(refusedAtWrite).map(problemWords),
];

const noteRefusalsIn = (checked: string, root: unknown): readonly string[] => [
  ...refusalsIn(checked, root),
  ...unaskedWaitsIn(root),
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
  const namespaced = namespaceStatements(trimmed, helpers);
  if (namespaced === "bare") {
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
      noteRefusalsIn(
        `root = Stack("stack", [${cardBody(title, trimmed)}])`,
        parsed.root,
      ),
      cardOf(statement, title, trimmed),
      "",
    );
  }
  if (namespaced === null) return { kind: "refused", reasons: [ONE_ROOT] };
  if ("duplicate" in namespaced)
    return { kind: "refused", reasons: [duplicateName(namespaced.duplicate)] };
  const card = cardOf(statement, title, namespaced.entry);
  const preview = [
    `root = Stack("stack", [${statement}])`,
    card,
    namespaced.statements,
  ].join("\n");
  return prepared(
    noteRefusalsIn(preview, placedIn(KIT_LANGUAGE.parse(preview).root)),
    card,
    namespaced.statements,
  );
};

// A visual embedded in a decision is part of what the person approves.
// Use the note language, but keep actions and live data outside that snapshot.
export const staticNote: Describer["staticNote"] = (statements) => {
  if (statements.length > DESCRIPTION_CHARS)
    return {
      kind: "refused",
      why: `A visual holds at most ${DESCRIPTION_CHARS} characters.`,
    };
  const source = statements.trim();
  const scoped = namespaceStatements(source, "visual__");
  if (scoped === null) return { kind: "refused", why: ONE_ROOT };
  if (scoped !== "bare" && "duplicate" in scoped)
    return { kind: "refused", why: duplicateName(scoped.duplicate) };
  if (scoped === "bare" && /[\r\n]/.test(source))
    return { kind: "refused", why: NOTE_SYNTAX };
  const text =
    scoped === "bare"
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
      why: `${active.part} cannot appear in a read-only explanation. Tend provides the answer controls.`,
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
  staticNote,
  drawnAsksIn,
  askedIn,
  boundIn,
  valueChars: DESCRIPTION_CHARS,
  kit: KIT_VERSION,
};
