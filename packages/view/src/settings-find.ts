import {
  plainOf,
  SETTING_JOB_WORDS,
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
  return plain.kind === "list" ? plain.fields.map((field) => field.label) : [];
};

export const findableSetting = (
  listed: ListedSetting,
  by: "owner" | "job",
): Findable => {
  const [section, also] =
    by === "job"
      ? [SETTING_JOB_WORDS[listed.job], [listed.heading]]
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
