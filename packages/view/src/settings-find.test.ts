import { describe, expect, test } from "bun:test";

import { SettingId, type ListedSetting } from "../../protocol/src/index";
import { findableSetting, findScorer, findsExactly } from "./settings-find";

const listed = (
  id: string,
  label: string,
  heading: string,
  control: ListedSetting["setting"]["control"],
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value: null, control },
  heading,
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  aboveValue: null,
  default: null,
  items: null,
  critical: null,
});

const SPENT = listed(
  "models.spent",
  "Errors that mean a key is spent",
  "Models",
  {
    kind: "list",
    titledBy: "status",
    shows: [],
    starts: { status: 0, words: "" },
    fields: [
      {
        path: ["status"],
        label: "Status",
        control: { kind: "count", least: 100, most: 599 },
        when: null,
      },
      {
        path: ["words"],
        label: "Words in the error",
        control: { kind: "text", trims: true },
        when: null,
      },
    ],
  },
);

const GATE = listed("gate.safety", "Safety", "Safety", {
  kind: "gate",
  options: [
    { value: "reviewing", words: "Reviews each call" },
    { value: "yolo", words: "Lets every call through" },
  ],
});

const found = (find: string): readonly string[] => {
  const scored = findScorer(find);
  return [SPENT, GATE]
    .filter((one) => scored(findableSetting(one)) !== null)
    .map((one) => one.setting.id);
};

describe("a search over settings, the palette's own matcher, the same for a Tendy's settings.read and the person's search", () => {
  test("finds a setting by a word of its label, its id, its section, an option's words or a list field's label, in any case and without accents", () => {
    expect([
      found("spent"),
      found("SPENT key"),
      found("gate.safety"),
      found("models"),
      found("every call"),
      found("status"),
      found("Sàfety"),
    ]).toEqual([
      ["models.spent"],
      ["models.spent"],
      ["gate.safety"],
      ["models.spent"],
      ["gate.safety"],
      ["models.spent"],
      ["gate.safety"],
    ]);
  });

  test("every word must be found somewhere in the setting, and a word found nowhere finds nothing", () => {
    expect([found("spent safety"), found("budget")]).toEqual([[], []]);
  });

  test("names a setting exactly only by its whole id", () => {
    expect([
      findsExactly(" models.spent ")(findableSetting(SPENT)),
      findsExactly("models")(findableSetting(SPENT)),
    ]).toEqual([true, false]);
  });
});
