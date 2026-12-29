import { describe, expect, test } from "bun:test";

import {
  fieldsRefusal,
  kindRefusal,
  listOf,
  ONE_WORD,
  TendyId,
  type From,
} from "../../../../packages/protocol/src/index";
import {
  CODE_OWN,
  CODE_OWN_SETTING,
  gatingOf,
  MODELS_SPENT,
  MODELS_SPENT_SETTING,
  ownFoldersOf,
  ROLES_CARRY_SETTING,
  spentSignsIn,
} from "./tend";

describe("your folder, code.own", () => {
  test("is a folder named code.own, never a repository's address, whose default is empty", () => {
    expect([
      CODE_OWN_SETTING.id,
      CODE_OWN_SETTING.default,
      CODE_OWN_SETTING.control,
    ]).toEqual([CODE_OWN, "", { kind: "folder" }]);
  });

  test("names no folder while empty or never chosen, and the one folder it holds once set", () => {
    expect([
      ownFoldersOf(null),
      ownFoldersOf(""),
      ownFoldersOf("/Users/me/tend-code"),
    ]).toEqual([[], [], ["/Users/me/tend-code"]]);
  });

  test.each([
    "/Users/me/tend-code/",
    "/Users/me/tend-code//",
    "/Users/me//tend-code",
    "/Users/me/./tend-code",
    "/Users/me/tend-code/.",
    "/Users/me/other/../tend-code",
  ])("names the folder %s in its plain form", (typed) => {
    expect(ownFoldersOf(typed)).toEqual(["/Users/me/tend-code"]);
  });

  test("refuses a folder that is not written from the root, and takes an empty one or a path from the root", () => {
    expect([
      kindRefusal(CODE_OWN_SETTING.control, "tend-code"),
      kindRefusal(CODE_OWN_SETTING.control, ""),
      kindRefusal(CODE_OWN_SETTING.control, "/Users/me/tend-code"),
    ]).toEqual([
      "a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and tend-code does not start at /",
      null,
      null,
    ]);
  });
});

describe("what a garden's roles carry, roles.carry", () => {
  test("each pair's role and toolkit are picked from the roles and toolkits Tend has, and every pair kept before reads", () => {
    const control = ROLES_CARRY_SETTING.control;
    const list = listOf(control);
    expect(
      list === null
        ? null
        : [
            fieldsRefusal(list),
            list.fields.map((field) => [
              field.path.join("."),
              field.control.kind,
            ]),
          ],
    ).toEqual([
      null,
      [
        ["role", "role"],
        ["toolkit", "toolkit"],
      ],
    ]);
    expect([
      kindRefusal(control, [{ role: "fixer", toolkit: "follow-ups" }]),
      kindRefusal(control, [{ role: "Night Owl", toolkit: "follow-ups" }]),
      kindRefusal(control, [{ role: "fixer", toolkit: "Follow ups" }]),
    ]).toEqual([
      null,
      'item 1\'s Role: a role here is one of the roles Tend has, like builder, and "Night Owl" is not one',
      `item 1's Toolkit: a toolkit's id is ${ONE_WORD}, and "Follow ups" is not one`,
    ]);
  });
});

describe("Safety for a garden, from what its settings answer", () => {
  const GARDEN = TendyId.spelled("t-moss");
  const HOME_HEARD: From = { kind: "chosen", at: TendyId.spelled("t-home") };
  const HOME_UNHEARD: From = { kind: "unheard", at: TendyId.spelled("t-home") };
  const gating = (
    ladders: From,
    served: boolean,
    chosen: string,
    unreviewed = true,
  ) =>
    gatingOf({
      unreviewed: () => unreviewed,
      safety: () => ({ value: chosen, from: { kind: "default" } }),
      reviewer: () => ladders,
      served: () => served,
    });

  test("with a reviewer set it reviews and a start goes ahead; with none set Safety is off; with Home unheard it reviews and a start is refused saying Home cannot be heard", () => {
    const [set, unset, unheard] = [
      gating(HOME_HEARD, true, "reviewing"),
      gating(HOME_HEARD, false, "reviewing"),
      gating(HOME_UNHEARD, false, "reviewing"),
    ];
    expect([
      set.safety(GARDEN),
      unset.safety(GARDEN),
      unheard.safety(GARDEN),
      set.started(GARDEN),
      unset.started(GARDEN),
      unheard.started(GARDEN),
    ]).toEqual([
      "reviewing",
      "yolo",
      "reviewing",
      null,
      null,
      {
        kind: "refused",
        refusal: {
          kind: { kind: "unreachable" },
          why: "Home cannot be heard from this machine, so what a Tendy started here would run on is not known, and nothing was started.",
        },
      },
    ]);
  });

  test("where a garden may not go without a reviewer, none set reviews all the same, and a start goes ahead", () => {
    const without = gating(HOME_HEARD, false, "reviewing", false);
    expect([without.safety(GARDEN), without.started(GARDEN)]).toEqual([
      "reviewing",
      null,
    ]);
  });

  test("a garden that chose to let every call through is off whatever its reviewer", () => {
    expect([
      gating(HOME_HEARD, true, "yolo").safety(GARDEN),
      gating(HOME_UNHEARD, false, "yolo").safety(GARDEN),
    ]).toEqual(["yolo", "yolo"]);
  });
});

describe("errors that mean a key is spent, models.spent", () => {
  test("starts empty, so Tend reads no provider's error as a spent key until the person names one", () => {
    expect([MODELS_SPENT_SETTING.id, MODELS_SPENT_SETTING.default]).toEqual([
      MODELS_SPENT,
      [],
    ]);
  });

  test("each item is a three-digit status and the words the error holds, both required, and reads as a sign", () => {
    const signs = [
      { status: "422", says: "budget_exceeded" },
      { status: "429", says: " ExceededBudget " },
    ];
    expect([MODELS_SPENT_SETTING.refuses(signs), spentSignsIn(signs)]).toEqual([
      null,
      [
        { status: 422, says: "budget_exceeded" },
        { status: 429, says: "ExceededBudget" },
      ],
    ]);
    const notOne =
      "item 1 is not one: each item names the HTTP status of a provider's error and words that error holds, as { status, says }, for an error that means the key or account behind a model is spent";
    expect(
      [
        [{ status: "42", says: "x" }],
        [{ status: "422", says: " " }],
        [{ status: "422" }],
      ].map((items) => MODELS_SPENT_SETTING.refuses(items)),
    ).toEqual([notOne, notOne, notOne]);
    expect(spentSignsIn(null)).toEqual([]);
  });
});
