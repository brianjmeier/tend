import type { Pressable } from "../../tend/src/describe";
import { KIT_LANGUAGE, partNamed } from "./kit";
import { canvasedText, placedDeepIn, saidIn, type Placed } from "./language";
import { actionsOf, actOf, wordOf } from "./part";

const doesOf = (value: unknown): readonly string[] => {
  const said = saidIn(value);
  return said !== null && said.kind === "call" && said.does !== null
    ? [said.does]
    : [];
};

const pressesOf = (placed: Placed): readonly Pressable[] => {
  const part = partNamed(placed.part);
  if (part === undefined) return [];
  return actionsOf(part).flatMap((key) => {
    const word = wordOf(part, placed.props, key);
    return word === null
      ? []
      : doesOf(placed.props[key]).map((what) => ({
          word,
          what,
          act: actOf(part, placed.props, key),
        }));
  });
};

export const partsIn = (text: string): readonly Placed[] =>
  placedDeepIn(KIT_LANGUAGE.parse(text).root);

export const onCanvas = (text: string): string =>
  canvasedText(text, KIT_LANGUAGE.parse(text).root);

export const pressesIn = (text: string): readonly Pressable[] =>
  partsIn(text).flatMap(pressesOf);
