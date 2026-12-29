import { KIT_DESCRIBER, partsIn } from "../../../../packages/kit/src/index";
import { Writing } from "../../../../packages/kit/src/parts/writing/writing";
import type {
  GardenDescription,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  cardFrom,
  isSentCard,
  notesIn,
} from "../../../../packages/tend/src/describe";
import type { Data } from "../../../../packages/view/src/index";

export type Written = {
  readonly title: string;
  readonly asks: string;
  readonly texts: readonly (readonly [
    name: string,
    asks: string,
    words: string,
  ])[];
};

/** A card that holds a Writing and nothing else, so it can be written again whole. */
export type WritingCard = {
  readonly name: string;
  readonly title: string;
  readonly words: Written;
};

const wordsIn = (statements: string): Written | null => {
  if (!statements.startsWith(`${Writing.name}(`)) return null;
  const placed = partsIn(`root = Stack("stack", [${statements}])`).find(
    (one) => one.part === Writing.name,
  );
  const read = Writing.props.safeParse(placed?.props);
  return read.success ? read.data : null;
};

const READ = new WeakMap<GardenDescription, readonly WritingCard[]>();

const cardsIn = (described: GardenDescription): readonly WritingCard[] => {
  const known = READ.get(described);
  if (known !== undefined) return known;
  const { text } = described;
  const cards = text.includes(`${Writing.name}(`)
    ? notesIn(text).flatMap((name) => {
        const lifted = cardFrom(KIT_DESCRIBER, text, name);
        if (lifted.kind === "refused") return [];
        const words = wordsIn(lifted.card.statements);
        return words === null
          ? []
          : [{ name, title: lifted.card.title, words }];
      })
    : [];
  READ.set(described, cards);
  return cards;
};

export const writingsOf = (
  data: Pick<Data, "descriptions">,
  tendy: TendyId,
): readonly WritingCard[] => {
  const described = data.descriptions.find((one) => one.tendy === tendy);
  return described === undefined ? [] : cardsIn(described);
};

export const writtenTitles = (
  data: Pick<Data, "descriptions">,
  tendy: TendyId,
) =>
  writingsOf(data, tendy).flatMap(({ name, words }) =>
    words.title === "" || isSentCard(name)
      ? []
      : [{ name, title: words.title }],
  );

const isBlank = ({ words: { title, texts } }: WritingCard): boolean =>
  [title, ...texts.map(([, , words]) => words)].every(
    (one) => one.trim() === "",
  );

/** Its cards are all there to be written, and none is yet, so there is nothing to begin on. */
export const nothingWritten = (
  data: Pick<Data, "descriptions">,
  tendy: TendyId,
): boolean => {
  const cards = writingsOf(data, tendy);
  const text = data.descriptions.find((one) => one.tendy === tendy)?.text;
  return (
    text !== undefined &&
    cards.length > 0 &&
    cards.length === notesIn(text).length &&
    cards.every(isBlank)
  );
};

/** What one window has typed, by the place of each text; the title is at -1. */
export type Edits = ReadonlyMap<number, string>;

export const TITLE_AT = -1;

export const withEdits = (words: Written, edits: Edits): Written => ({
  ...words,
  title: edits.get(TITLE_AT) ?? words.title,
  texts: words.texts.map(([name, asks, text], at) => [
    name,
    asks,
    edits.get(at) ?? text,
  ]),
});

/** What the card does not say yet. */
export const editsLeft = (words: Written, edits: Edits): Edits =>
  new Map(
    [...edits].filter(
      ([at, text]) =>
        text !== (at === TITLE_AT ? words.title : words.texts[at]?.[2]),
    ),
  );

export const writingStatement = ({ title, asks, texts }: Written): string =>
  `${Writing.name}(${[title, asks, texts].map((one) => JSON.stringify(one)).join(", ")})`;

export const sameWriting = (one: Written, other: Written): boolean =>
  writingStatement(one) === writingStatement(other);
