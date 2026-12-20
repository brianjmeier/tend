import type { ReactNode } from "react";

import { afterInitial, BrandMark, SproutKey } from "../kit/logo";
import { LabelText } from "../kit/palette";
import type { LabelPart } from "../../../../packages/view/src/search-match";
import { SHORTCUTS } from "./keys";

const TEND_KEY = SHORTCUTS.find(
  (shortcut) => shortcut.command(shortcut.keys.keys[0]!).kind === "next",
)!;

export const TEND_WORDS = TEND_KEY.words;

export const facedKey = (printed: string): ReactNode =>
  printed === TEND_KEY.keys.printed ? <SproutKey said={printed} /> : printed;

export const facedWords = (words: string, otherwise: ReactNode): ReactNode =>
  words === TEND_WORDS ? (
    <BrandMark words={words} rest={afterInitial(words)} />
  ) : (
    otherwise
  );

const partsAfterInitial = (
  parts: readonly LabelPart[],
): readonly LabelPart[] => {
  const [first, ...others] = parts;
  if (first === undefined) return parts;
  const kept = afterInitial(first.text);
  return kept === ""
    ? others
    : [{ text: kept, matched: first.matched }, ...others];
};

export const facedParts = (
  words: string,
  parts: readonly LabelPart[],
): ReactNode =>
  words === TEND_WORDS ? (
    <BrandMark
      words={words}
      rest={<LabelText parts={partsAfterInitial(parts)} />}
    />
  ) : (
    <LabelText parts={parts} />
  );
