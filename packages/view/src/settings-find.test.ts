import { describe, expect, test } from "bun:test";

import {
  SettingId,
  tendJobListed,
  type ListedSetting,
  type TendJob,
} from "../../protocol/src/index";
import { findableSetting, findScorer, findsExactly } from "./settings-find";

const listed = (
  id: string,
  label: string,
  heading: string,
  job: TendJob,
  control: ListedSetting["setting"]["control"],
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value: null, control },
  heading,
  job: tendJobListed(job),
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  passes: null,
  aboveValue: null,
  default: null,
  items: null,
  critical: null,
});

const SPENT = listed(
  "models.spent",
  "Errors that mean a key is spent",
  "Models",
  "models",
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

const GATE = listed("gate.safety", "Safety", "Safety", "safety", {
  kind: "gate",
  options: [
    { value: "reviewing", words: "Reviews each call" },
    { value: "yolo", words: "Lets every call through" },
  ],
});

const found = (find: string): readonly string[] => {
  const scored = findScorer(find);
  return [SPENT, GATE]
    .filter((one) => scored(findableSetting(one, "job")) !== null)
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

  test("model defaults can be found by their picker controls and earlier fallback terms in Settings, Jump and settings.read", () => {
    const defaults = listed(
      "models.ladders",
      "Model defaults",
      "Tend",
      "models",
      {
        kind: "fallbacks",
        list: {
          kind: "list",
          titledBy: "name",
          shows: [],
          starts: { name: "" },
          fields: [
            {
              path: ["accounts"],
              label: "Accounts",
              control: { kind: "json" },
              when: null,
            },
          ],
        },
      },
    );
    const queries = [
      "fallback",
      "fallbacks",
      "fallback pools",
      "backup model",
      "try next",
      "effort",
      "model order",
      "program default",
      "accounts",
    ];
    for (const by of ["owner", "job"] as const) {
      const setting = findableSetting(defaults, by);
      expect(queries.filter((q) => findScorer(q)(setting) === null)).toEqual(
        [],
      );
    }
  });

  test("every word must be found somewhere in the setting, and a word found nowhere finds nothing", () => {
    expect([found("spent safety"), found("budget")]).toEqual([[], []]);
  });

  test("a surface that shows the owner's heading finds nothing by the job's words, and one that shows the job does", () => {
    const scored = findScorer("accounts");
    expect([
      scored(findableSetting(SPENT, "owner")) === null,
      scored(findableSetting(SPENT, "job")) === null,
    ]).toEqual([true, false]);
  });

  test("names a setting exactly only by its whole id", () => {
    expect([
      findsExactly(" models.spent ")(findableSetting(SPENT, "job")),
      findsExactly("models")(findableSetting(SPENT, "job")),
    ]).toEqual([true, false]);
  });
});
