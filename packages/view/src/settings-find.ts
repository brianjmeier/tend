import {
  plainOf,
  topicNameOf,
  type Control,
  type ListedSetting,
} from "../../protocol/src/index";
import { exactIdentity, searchScorer, type SearchMatch } from "./search-match";

export type Findable = {
  readonly id: string;
  readonly label: string;
  readonly section: string;
  readonly words: readonly string[];
};

export const controlWords = (control: Control): readonly string[] => {
  if (control.kind === "select" || control.kind === "gate")
    return control.options.map((option) => option.words);
  const plain = plainOf(control);
  if (plain.kind !== "list") return [];
  const words = plain.fields.map((field) => field.label);
  // Model defaults has a picker whose actions are absent from the list fields.
  if (control.kind === "fallbacks")
    words.push(
      "Fallback pools",
      "Fallbacks",
      "Add backup",
      "Try next",
      "Effort",
      "Model order",
    );
  return words;
};

export const findableSetting = (
  listed: ListedSetting,
  by: "owner" | "topic",
): Findable => {
  const [section, also] =
    by === "topic"
      ? [topicNameOf(listed), [listed.heading]]
      : [listed.heading, []];
  return {
    id: listed.setting.id,
    label: listed.setting.label,
    section,
    words: [...also, ...controlWords(listed.setting.control)],
  };
};

export const findScorer = (
  find: string,
): ((one: Findable) => SearchMatch | null) => {
  const scored = searchScorer(find);
  return (one) => scored(one.label, one.section, [one.id, ...one.words]);
};

export const findsExactly = (find: string): ((one: Findable) => boolean) => {
  const exact = exactIdentity(find);
  return (one) => exact([one.id]);
};
