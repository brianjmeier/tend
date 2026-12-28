import {
  factParamWords,
  noNoteWords,
  tidiedStanding,
  type SourceTakes,
  type Answer,
  type Described,
  type NoteCited,
  type NoteFact,
  type PressDone,
  type SetValue,
} from "../../protocol/src/index";
import { doneAll, refused } from "./answers";

export type NewCard = {
  readonly name: string;
  readonly title: string;
  readonly statements: string;
};

export type Describing =
  | { readonly kind: "statements"; readonly statements: string }
  | ({ readonly kind: "note" } & NewCard)
  | { readonly kind: "unnote"; readonly name: string };

export type PreparedNote =
  | {
      readonly kind: "prepared";
      readonly card: string;
      readonly helpers: string;
    }
  | { readonly kind: "refused"; readonly reasons: readonly string[] };

export type Statements =
  | { readonly kind: "statements"; readonly statements: string }
  | { readonly kind: "refused"; readonly answer: Answer };

const NOTE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const statementOf = (name: string): string =>
  name
    .replace(/-([a-z])/g, (_, next: string) => next.toUpperCase())
    .replace(/-([0-9])/g, "_$1");

const HELPER_MARK = "__";

const STATEMENT_START = /^([A-Za-z_][A-Za-z0-9_]*) = /gm;

const helpersOf = (statement: string): string => `${statement}${HELPER_MARK}`;

export const noteNameOf = (statement: string): string =>
  statement
    .replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    .replace(/_/g, "-");

export const noteOfStatement = (statement: string | null): string | null =>
  statement === null || statement.includes(HELPER_MARK) || statement === "root"
    ? null
    : noteNameOf(statement);

const STATEMENT = /^([A-Za-z_][A-Za-z0-9_]*) = ([A-Za-z]+)\(/;

const NOTE_AFTER = "Tendies";

const NOTE_BEFORE = ["Plots", "Page"];

type Head = { readonly name: string; readonly part: string };

const headOf = (line: string): Head | null => {
  const found = STATEMENT.exec(line);
  return found === null ? null : { name: found[1]!, part: found[2]! };
};

const headsIn = (lines: readonly string[]): readonly Head[] =>
  lines.flatMap((line) => headOf(line) ?? []);

const listedAt = (line: string, name: string): number =>
  line.search(new RegExp(`[[,]\\s*${name}\\s*[,\\]]`));

const listedIn = (line: string, name: string): boolean =>
  listedAt(line, name) >= 0;

type Anchor = {
  readonly line: string;
  readonly name: string;
  readonly side: "before" | "after";
};

const placed = ({ line, name, side }: Anchor, note: string): string => {
  const pair = side === "before" ? `${note}, ${name}` : `${name}, ${note}`;
  return line.replace(
    new RegExp(`([[,]\\s*)${name}(\\s*[,\\]])`),
    `$1${pair}$2`,
  );
};

const firstNoteIn = (
  lines: readonly string[],
  heads: readonly Head[],
): Anchor | null => {
  const notes = heads
    .filter((head) => head.part === "Card")
    .map((head) => head.name);
  const line = lines.find(
    (one) =>
      headOf(one)?.part !== "Card" && notes.some((note) => listedIn(one, note)),
  );
  if (line === undefined) return null;
  const first = notes
    .filter((note) => listedIn(line, note))
    .reduce((one, other) =>
      listedAt(line, other) < listedAt(line, one) ? other : one,
    );
  return { line, name: first, side: "before" };
};

const anchorOf = (
  lines: readonly string[],
  heads: readonly Head[],
  side: Anchor["side"],
  parts: readonly string[],
): Anchor | null => {
  const head = heads.find((one) => parts.includes(one.part));
  const line =
    head === undefined
      ? undefined
      : lines.find((one) => listedIn(one, head.name));
  return head === undefined || line === undefined
    ? null
    : { line, name: head.name, side };
};

const holderWith = (lines: readonly string[], name: string): string | null => {
  const standing = lines.find(
    (line) => headOf(line)?.name !== name && listedIn(line, name),
  );
  if (standing !== undefined) return standing;
  const heads = headsIn(lines);
  const anchor =
    firstNoteIn(lines, heads) ??
    anchorOf(lines, heads, "after", [NOTE_AFTER]) ??
    anchorOf(lines, heads, "before", NOTE_BEFORE);
  if (anchor !== null) return placed(anchor, name);
  const root = lines.find(
    (line) => line.startsWith("root = ") && line.endsWith("])"),
  );
  return root === undefined ? null : `${root.slice(0, -2)}, ${name}])`;
};

const withoutListed = (line: string, name: string): string => {
  const later = new RegExp(`,\\s*${name}(?=\\s*[,\\]])`, "g");
  const first = new RegExp(
    `(?<=\\[)\\s*${name}(?=\\s*[,\\]])\\s*(,\\s*)?`,
    "g",
  );
  return outsideQuotes(line, (piece) =>
    piece.replace(later, "").replace(first, ""),
  );
};

const refusedWith = (why: string): Statements => ({
  kind: "refused",
  answer: refused("invalid", why),
});

export const NOTE_NAMED =
  "name a note with small letters and digits, its words joined by - and the first begun with a letter, as plan or pr-482-reads";

const noteStatements = (
  lines: readonly string[],
  describer: Describer,
  note: Extract<Describing, { readonly kind: "note" }>,
): Statements => {
  const { name, title, statements } = note;
  if (!NOTE_NAME.test(name))
    return refusedWith(
      `the name ${JSON.stringify(name)} is not a note's name: ${NOTE_NAMED}`,
    );
  const statement = statementOf(name);
  const taken = headsIn(lines).find((head) => head.name === statement);
  if (taken !== undefined && taken.part !== "Card")
    return refusedWith(
      `the name ${JSON.stringify(name)} already names a part of your board that is not a note: name the note with another word`,
    );
  const prepared = describer.prepareNote(
    statement,
    helpersOf(statement),
    tidiedStanding(title),
    statements,
  );
  if (prepared.kind === "refused")
    return refusedWith(prepared.reasons.join("; "));
  const holder = holderWith(lines, statement);
  if (holder === null)
    return refusedWith(
      "your board has no place a note can stand: write it into your garden's description with board.describe",
    );
  const parts = [
    prepared.card,
    ...(prepared.helpers === "" ? [] : [prepared.helpers]),
    holder,
  ];
  return { kind: "statements", statements: parts.join("\n") };
};

export const notesIn = (text: string): readonly string[] =>
  headsIn(text.split("\n")).flatMap((head) =>
    head.part === "Card" && !head.name.includes(HELPER_MARK)
      ? [noteNameOf(head.name)]
      : [],
  );

// Keep the card and its namespaced helpers together. Never let a reference in
// a saved note resolve to a different statement supplied by the new template.
export const notesOn = (
  describer: Describer,
  saved: string,
  template: string,
): Described | null => {
  const names = notesIn(saved).map(statementOf);
  const lines = template.split("\n");
  if (names.length === 0)
    return { kind: "described", text: template, kit: describer.kit };
  const cards = names.reverse().join(", ");
  // Let the normal merge keep just what the cards reach, including helpers
  // with multiline values. A dependency outside their namespace is a conflict.
  const alone = describer.merged(saved, `root = Stack("stack", [${cards}])`);
  if (
    alone.kind === "refused" ||
    alone.remaining ||
    alone.statements.some(
      (name) =>
        name !== "root" &&
        !names.some(
          (note) => name === note || name.startsWith(helpersOf(note)),
        ),
    )
  )
    return null;
  const holder = holderWith(lines, cards);
  if (holder === null) return null;
  const base = describer.merged("", template);
  if (
    base.kind === "refused" ||
    base.statements.some(
      (name) => name !== "root" && alone.statements.includes(name),
    )
  )
    return null;
  const merged = describer.merged(alone.text, [template, holder].join("\n"));
  return merged.kind === "described" &&
    merged.dropped.length === 0 &&
    !merged.remaining
    ? describedFrom(merged)
    : null;
};

const QUOTED = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;

const outsideQuotes = (
  text: string,
  change: (code: string) => string,
): string =>
  text
    .split(QUOTED)
    .map((piece, at) => (at % 2 === 1 ? piece : change(piece)))
    .join("");

const CARD_WITH_TITLE = /^Card\(\[Title\(("(?:\\.|[^"\\])*")\), ([\s\S]*)\]\)$/;

export type Lifted =
  | { readonly kind: "card"; readonly card: NewCard }
  | { readonly kind: "refused"; readonly answer: Answer };

type Statement = { readonly name: string; readonly value: string };

// A quoted text may hold a line that looks like a statement, so quotes are blanked before looking for one.
const statementsOf = (text: string): readonly Statement[] => {
  const blanked = text.replace(QUOTED, (quoted) =>
    quoted.replace(/[^"']/g, " "),
  );
  const starts = [...blanked.matchAll(STATEMENT_START)];
  return starts.map((found, at) => ({
    name: found[1]!,
    value: text
      .slice(found.index + found[0].length, starts[at + 1]?.index)
      .trimEnd(),
  }));
};

// OpenUI takes a few texts JSON does not: real line breaks and tabs, and a backslash before any letter.
const titleOf = (quoted: string): string =>
  JSON.parse(
    quoted
      .replace(/\p{Cc}+/gu, " ")
      .replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})|\\/g, (whole, known) =>
        known === undefined ? "" : whole,
      ),
  ) as string;

/** A note taken off a board as it was given, so it can be written on another. */
export const cardFrom = (
  describer: Describer,
  text: string,
  name: string,
): Lifted => {
  const refusing = (why: string): Lifted => ({
    kind: "refused",
    answer: refused("invalid", why),
  });
  const notes = notesIn(text);
  if (!notes.includes(name))
    return refusing(noNoteWords(name, notes, "sent", "your"));
  const statement = statementOf(name);
  const prefix = helpersOf(statement);
  const alone = describer.merged(text, `root = Stack("stack", [${statement}])`);
  if (
    alone.kind === "refused" ||
    alone.statements.some(
      (one) => one !== "root" && one !== statement && !one.startsWith(prefix),
    )
  )
    return refusing(
      `the card ${name} uses parts of your board outside it, so it cannot be sent alone: write it again with board.note`,
    );
  const { facts, cited } = describer.factsIn(alone.text);
  if (
    describer.askedIn(alone.text).length > 0 ||
    facts.some((fact) => fact.source.kind === "ask")
  )
    return refusing(
      `the card ${name} shows a question of yours to the person, which only your board can show: send a card without it`,
    );
  if (describer.pressesIn(alone.text).length > 0)
    return refusing(
      `the card ${name} holds something to press, which on another board would reach its Tendy as the person's own word: send a card without it`,
    );
  if (
    cited.some((one) =>
      one.facts.some((id) => !facts.some((fact) => fact.id === id)),
    )
  )
    return refusing(
      `the card ${name} cites a Fact on another of your cards, which the other board does not hold: put that Fact on this card, or take the citation out`,
    );
  const statements = statementsOf(alone.text);
  const written = CARD_WITH_TITLE.exec(
    statements.find((one) => one.name === statement)?.value ?? "",
  );
  if (written === null)
    return refusing(
      `the card ${name} was not written with board.note, so it cannot be sent: write it again with board.note`,
    );
  const helpers = statements.filter((one) => one.name.startsWith(prefix));
  const own = (code: string): string =>
    outsideQuotes(code, (piece) => piece.replaceAll(prefix, ""));
  return {
    kind: "card",
    card: {
      name,
      title: titleOf(written[1]!),
      statements:
        helpers.length === 0
          ? own(written[2]!)
          : own(
              [
                ...(written[2] === `${prefix}root`
                  ? []
                  : [`root = ${written[2]!}`]),
                ...helpers.map((one) => `${one.name} = ${one.value}`),
              ].join("\n"),
            ),
    },
  };
};

/** A card on a board that another Tendy sent: its name there, who sent it and what they call it. */
export type CardFrom = {
  readonly here: string;
  readonly by: string;
  readonly name: string;
};

const slugOf = (from: string): string =>
  from
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const SENT = "from";

/** Whether another Tendy's words may be on it: no card that was sent lands under any other name. */
export const isSentCard = (name: string): boolean =>
  name.startsWith(`${SENT}-`);

/** A card sent again takes the place of the one sent before; any other gets a name no card on the board has. */
export const landing = (
  sender: { readonly by: string; readonly from: string },
  cards: readonly NewCard[],
  notes: readonly string[],
  before: readonly CardFrom[],
): {
  readonly cards: readonly NewCard[];
  readonly after: readonly CardFrom[];
} => {
  const { by, from } = sender;
  const taken = new Set(notes);
  const freeName = (name: string): string => {
    const base = [SENT, slugOf(from), name]
      .filter((one) => one !== "")
      .join("-");
    let free = base;
    for (let n = 2; taken.has(free); n += 1) free = `${base}-${n}`;
    return free;
  };
  const landed = cards.map((card) => {
    const again = before.find(
      (one) =>
        one.by === by && one.name === card.name && notes.includes(one.here),
    );
    const here = again?.here ?? freeName(card.name);
    taken.add(here);
    return { here, card };
  });
  const names = landed.map((one) => one.here);
  return {
    cards: landed.map(({ here, card }) => ({
      ...card,
      name: here,
      title: `${card.title}, from ${from}`,
    })),
    after: [
      ...before.filter((one) => !names.includes(one.here)),
      ...landed.map(({ here, card }) => ({ here, by, name: card.name })),
    ],
  };
};

const cardsWrittenBy = (describing: Describing): readonly string[] => {
  if (describing.kind === "note") return [describing.name];
  if (describing.kind === "unnote") return [];
  return statementsOf(describing.statements).map((one) =>
    noteNameOf(one.name.split(HELPER_MARK)[0]!),
  );
};

/** What is left of it once the board's own Tendy has written: a card it wrote itself, or a part of it, is its own. */
export const cardsFromAfter = (
  before: readonly CardFrom[],
  notes: readonly string[],
  describing: Describing,
): readonly CardFrom[] => {
  const written = cardsWrittenBy(describing);
  return before.filter(
    (one) => !written.includes(one.here) && notes.includes(one.here),
  );
};

export const cardsTwiceWords = (cards: readonly string[]): string | null => {
  const twice = cards.find((name, at) => cards.indexOf(name) !== at);
  return twice === undefined
    ? null
    : `two cards are named ${twice}, and the second would replace the first: give each a name of its own`;
};

export const notTakenWords = (name: string, why: string): string =>
  `None of the cards landed. ${name}'s board refused them, in words written to ${name}: ${why}`;

export const sentCardsWords = (
  from: string,
  words: string,
  cards: readonly NewCard[],
): string =>
  [
    words,
    "",
    `${from} put ${cards.length === 1 ? "this card" : "these cards"} on your board, in ${from}'s own words. Read ${cards.length === 1 ? "it" : "them"} with board.description; keep or erase ${cards.length === 1 ? "it" : "them"} as you like:`,
    ...cards.map((card) => `- ${card.title} (${card.name})`),
  ].join("\n");

const unnoteStatements = (
  lines: readonly string[],
  name: string,
): Statements => {
  const notes = notesIn(lines.join("\n"));
  if (!notes.includes(name))
    return refusedWith(noNoteWords(name, notes, "taken off", "your"));
  const statement = statementOf(name);
  const prefix = helpersOf(statement);
  const helpers = headsIn(lines)
    .filter((head) => head.name.startsWith(prefix))
    .map((head) => `${head.name} = null`);
  const holders = lines.filter(
    (line) =>
      headOf(line)?.name !== statement &&
      !headOf(line)?.name.startsWith(prefix) &&
      listedIn(line, statement),
  );
  return {
    kind: "statements",
    statements: [
      `${statement} = null`,
      ...helpers,
      ...holders.map((line) => withoutListed(line, statement)),
    ].join("\n"),
  };
};

const statementsFor = (
  kept: string,
  describing: Describing,
  describer: Describer,
): Statements => {
  if (describing.kind === "statements")
    return { kind: "statements", statements: describing.statements };
  const lines = kept.split("\n");
  return describing.kind === "note"
    ? noteStatements(lines, describer, describing)
    : unnoteStatements(lines, describing.name);
};

export type Merged =
  | {
      readonly kind: "described";
      readonly text: string;
      readonly kit: number;
      readonly statements: readonly string[];
      readonly dropped: readonly string[];
      readonly remaining?: readonly string[];
    }
  | { readonly kind: "refused"; readonly reasons: readonly string[] };

export type Sets =
  "words" | "one of" | "whole number" | "on or off" | "list" | "said";

export type Act =
  | { readonly kind: "pressed" }
  | { readonly kind: "set"; readonly sets: Exclude<Sets, "one of"> }
  | {
      readonly kind: "set";
      readonly sets: "one of";
      readonly options: readonly string[];
    };

type Setting = Extract<Act, { readonly kind: "set" }>;

export type Pressable = {
  readonly word: string;
  readonly what: string;
  readonly act: Act;
};

export type DrawnOption = {
  readonly label: string;
  readonly consequence: string;
  readonly lean: boolean;
};

export type DrawnAsk = {
  readonly statement: string;
  readonly key: string;
  readonly question: string;
  readonly options: readonly DrawnOption[];
  readonly holdsUp: string;
  readonly assumption: string;
  readonly minutes: number;
  readonly about: readonly string[];
};

export type DrawnAsks =
  | { readonly kind: "drawn"; readonly asks: readonly DrawnAsk[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] };

export type BoundAsk = {
  readonly statement: string;
  readonly ask: string;
  readonly about: readonly string[];
};

export type DeclaredFacts = {
  readonly facts: readonly NoteFact[];
  readonly cited: readonly NoteCited[];
  readonly refusals: readonly string[];
};

export const NO_FACTS: DeclaredFacts = { facts: [], cited: [], refusals: [] };

export type Describer = {
  readonly merged: (kept: string, statements: string) => Merged;
  readonly factsIn: (text: string) => DeclaredFacts;
  readonly noteHolding: (text: string, about: string) => string | null;
  readonly pressesIn: (text: string) => readonly Pressable[];
  readonly tendiesIn: (text: string) => readonly string[];
  readonly staticNote: (
    statements: string,
  ) => { kind: "drawn"; text: string } | { kind: "refused"; why: string };
  readonly prepareNote: (
    statement: string,
    helpers: string,
    title: string,
    statements: string,
  ) => PreparedNote;
  readonly drawnAsksIn: (statements: string) => DrawnAsks;
  readonly askedIn: (text: string) => readonly string[];
  readonly boundIn: (statements: string, bound: readonly BoundAsk[]) => string;
  readonly valueChars: number;
  readonly kit: number;
};

export type Pressing = {
  readonly word: string;
  readonly what: string;
  readonly done: PressDone;
};

export const keptText = (described: Described): string =>
  described.kind === "described" ? described.text : "";

export const describedFrom = (
  merged: Merged & { readonly kind: "described" },
): Described => ({ kind: "described", text: merged.text, kit: merged.kit });

export type TendyKept = "here" | "ended" | "unknown";

export type KeptTendy = { readonly id: string; readonly name: string };

const unkeptWords = (
  id: string,
  standing: TendyKept,
  kept: readonly KeptTendy[],
): readonly string[] => {
  if (standing === "here") return [];
  if (standing === "ended")
    return [
      `the Graph names ${id}, a Tendy that has ended: a Graph names only the Tendies kept here`,
    ];
  return [
    `the Graph names ${id}, and no Tendy kept here has that id: the Tendies kept here are ${kept.map((one) => `${one.name} (${one.id})`).join(", ")}`,
  ];
};

export type TendiesKept = {
  readonly standingOf: (id: string) => TendyKept;
  readonly kept: () => readonly KeptTendy[];
};

const tendiesChecked = (
  merged: Merged,
  describer: Describer,
  tendies: TendiesKept,
): Merged => {
  if (merged.kind === "refused") return merged;
  const reasons = describer
    .tendiesIn(merged.text)
    .flatMap((id) => unkeptWords(id, tendies.standingOf(id), tendies.kept()));
  return reasons.length === 0 ? merged : { kind: "refused", reasons };
};

const factsChecked = (
  merged: Merged,
  describer: Describer,
  describing: Describing,
  takes: SourceTakes,
): Merged => {
  if (merged.kind === "refused" || describing.kind === "unnote") return merged;
  const declared = describer.factsIn(merged.text);
  const refusals = [
    ...declared.refusals,
    ...factParamWords(declared.facts, takes),
  ];
  return refusals.length > 0 ? { kind: "refused", reasons: refusals } : merged;
};

export const describedAnswer = (merged: Merged): Answer =>
  merged.kind === "described"
    ? doneAll({
        statements: [...merged.statements],
        dropped: [...merged.dropped],
        ...(merged.remaining ? { remaining: [...merged.remaining] } : {}),
      })
    : refused(
        "invalid",
        `The description was refused, so nothing was kept and your garden still shows what it did: ${merged.reasons.join("; ")}.`,
      );

export type DescribedBy = {
  readonly answer: Answer;
  readonly described: Described | null;
};

export const describedBy = (
  describer: Describer,
  kept: string,
  describing: Describing,
  tendies: TendiesKept,
  takes: SourceTakes,
): DescribedBy => {
  const statements = statementsFor(kept, describing, describer);
  if (statements.kind === "refused")
    return { answer: statements.answer, described: null };
  const merged = factsChecked(
    tendiesChecked(
      describer.merged(kept, statements.statements),
      describer,
      tendies,
    ),
    describer,
    describing,
    takes,
  );
  return {
    answer: describedAnswer(merged),
    described: merged.kind === "described" ? describedFrom(merged) : null,
  };
};

const quoted = (words: string): string => JSON.stringify(words);

const listed = (items: readonly string[]): string => {
  const said = items.map(quoted);
  if (said.length === 0) return "nothing";
  if (said.length === 1) return said[0]!;
  return `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]!}`;
};

const setWords = (word: string, sets: Sets, value: SetValue): string => {
  if (sets === "on or off")
    return `turned ${word} ${value === true ? "on" : "off"}`;
  if (sets === "said")
    return `wrote ${quoted(String(value))} and pressed ${word}`;
  if (sets === "whole number") return `set ${word} to ${String(value)}`;
  if (Array.isArray(value))
    return value.length === 0
      ? `emptied ${word}`
      : `set ${word} to ${listed(value)}`;
  return value === ""
    ? `emptied ${word}`
    : `set ${word} to ${quoted(String(value))}`;
};

const toldWords = (press: Pressable, done: PressDone): string => {
  const word = quoted(press.word);
  if (done.kind === "pressed" || press.act.kind === "pressed")
    return `The person pressed ${word} in your garden: ${press.what}`;
  return `The person ${setWords(word, press.act.sets, done.value)} in your garden: ${press.what}`;
};

const SETS_WORDS: Readonly<Record<Exclude<Sets, "one of">, string>> = {
  words: "is set to words",
  "whole number": "is set to a whole number",
  "on or off": "is turned on or off",
  list: "is set to a list of words",
  said: "sends the words the person wrote",
};

const charsOf = (value: SetValue): number => {
  if (typeof value === "string") return value.length;
  if (Array.isArray(value))
    return value.reduce((sum, one) => sum + one.length, 0);
  return String(value).length;
};

const setsWords = (act: Setting): string =>
  act.sets === "one of"
    ? `is set to one of ${listed(act.options)}`
    : SETS_WORDS[act.sets];

const wrongValue = (act: Setting, value: SetValue): string | null => {
  const shown = JSON.stringify(value);
  const sets = act.sets;
  if (sets === "one of")
    return typeof value === "string" && act.options.includes(value)
      ? null
      : `${shown} is not one of them`;
  if (sets === "words")
    return typeof value === "string" ? null : `${shown} is not words`;
  if (sets === "whole number")
    return typeof value === "number" && Number.isInteger(value) && value >= 0
      ? null
      : `${shown} is not one`;
  if (sets === "on or off")
    return typeof value === "boolean" ? null : `${shown} is neither`;
  if (sets === "list")
    return Array.isArray(value) ? null : `${shown} is not one`;
  if (typeof value !== "string") return `${shown} is not words`;
  return value.trim() === "" ? "none were written" : null;
};

const NOTHING_TOLD = "nothing was told";

const refusedPress = (
  press: Pressable,
  done: PressDone,
  most: number,
): Answer | null => {
  const word = quoted(press.word);
  if (press.act.kind === "pressed")
    return done.kind === "pressed"
      ? null
      : refused(
          "invalid",
          `${word} is pressed, not set, so it carries no value: ${NOTHING_TOLD}`,
        );
  const act = press.act;
  if (done.kind !== "set")
    return refused(
      "invalid",
      `${word} ${setsWords(act)}, and this press carries none: ${NOTHING_TOLD}`,
    );
  const chars = charsOf(done.value);
  if (chars > most)
    return refused(
      "invalid",
      `the value set for ${word} is ${chars} characters, and a value holds at most ${most}, so ${NOTHING_TOLD}`,
    );
  const wrong = wrongValue(act, done.value);
  return wrong === null
    ? null
    : refused(
        "invalid",
        `${word} ${setsWords(act)}, and ${wrong}: ${NOTHING_TOLD}`,
      );
};

export type PressFound =
  | { readonly kind: "told"; readonly words: string }
  | { readonly kind: "refused"; readonly answer: Answer };

export const pressFoundIn = (
  describer: Describer,
  name: string,
  described: Described,
  pressing: Pressing,
): PressFound => {
  if (described.kind === "none")
    return {
      kind: "refused",
      answer: refused(
        "denied",
        `${name}'s garden has no description, so it holds no press: ${NOTHING_TOLD}`,
      ),
    };
  const press = describer
    .pressesIn(described.text)
    .find((one) => one.word === pressing.word && one.what === pressing.what);
  if (press === undefined)
    return {
      kind: "refused",
      answer: refused(
        "denied",
        `${name}'s garden holds no press ${quoted(pressing.word)} that tells ${quoted(pressing.what)}, so ${NOTHING_TOLD}`,
      ),
    };
  const wrong = refusedPress(press, pressing.done, describer.valueChars);
  return wrong === null
    ? { kind: "told", words: toldWords(press, pressing.done) }
    : { kind: "refused", answer: wrong };
};
