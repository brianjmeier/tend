import { describe, expect, test } from "bun:test";
import {
  decodeWith,
  refusal,
  type Decoder,
  type Json,
  type SettingRead,
} from "tend";

import {
  handFacts as factsOf,
  HEAD,
  person,
  reviewed,
  TEND,
  threadOf,
} from "../github/fixtures";
import type { PrFacts } from "../github/facts";
import { gates } from "./gates";
import { owes, unread } from "./owes";
import {
  DEFAULT_RULINGS,
  mostFilesOf,
  rulingsOf,
  SETTINGS,
  type Rulings,
} from "./rulings";

const NOW = Date.parse("2026-01-05T10:00:00Z");

const handFacts = (changes: Partial<PrFacts>): PrFacts =>
  factsOf({ author: person(TEND), ...changes });

const SCENES: readonly (readonly [string, PrFacts])[] = [
  [
    "approved with feedback",
    handFacts({
      reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
      threads: [threadOf("T1", person("kim"), {})],
    }),
  ],
  ["unapproved", handFacts({ reviews: [] })],
  [
    "unapproved with feedback",
    handFacts({ reviews: [], threads: [threadOf("T1", person("kim"), {})] }),
  ],
  ["stacked", handFacts({ baseRef: "robin/base" })],
  ["adr", handFacts({ labels: ["adr"] })],
];

const outcomes = (rulings: Rulings): ReadonlyMap<string, string> =>
  new Map(
    SCENES.flatMap(([scene, facts]) => {
      const owed = owes(facts, rulings, [], []);
      return [
        [
          `${scene}: owes`,
          JSON.stringify(
            owed.kind === "owed" ? owed.debts.map((debt) => debt.id) : [],
          ),
        ] as const,
        [
          `${scene}: follow-ups`,
          JSON.stringify(owed.followUps.map((debt) => debt.id)),
        ] as const,
        [
          `${scene}: unread`,
          JSON.stringify(
            unread(facts, rulings, [], []).map((finding) => finding.id),
          ),
        ] as const,
        ...gates(facts, rulings, NOW).gates.map(
          (one) => [`${scene}: ${one.gate}`, String(one.passes)] as const,
        ),
      ];
    }),
  );

const changedBy = (flipped: Partial<Rulings>): readonly string[] => {
  const before = outcomes(DEFAULT_RULINGS);
  const after = outcomes({ ...DEFAULT_RULINGS, ...flipped });
  return [...before]
    .filter(([name, value]) => after.get(name) !== value)
    .map(([name]) => name);
};

describe("the rulings, as a set", () => {
  test("each ruling flipped alone changes exactly the outcomes it names", () => {
    expect({
      followUpsOnceApproved: changedBy({ followUpsOnceApproved: false }),
      landNeedsApproval: changedBy({ landNeedsApproval: false }),
      stackedStayDrafts: changedBy({ stackedStayDrafts: false }),
      adrLabel: changedBy({ adrLabel: "" }),
      readFirst: changedBy({ readFirst: true }),
    }).toEqual({
      followUpsOnceApproved: [
        "approved with feedback: owes",
        "approved with feedback: follow-ups",
      ],
      landNeedsApproval: [
        "unapproved: approved",
        "unapproved with feedback: approved",
      ],
      stackedStayDrafts: ["stacked: unstacked"],
      adrLabel: ["adr: notAdr"],
      readFirst: [
        "unapproved with feedback: owes",
        "unapproved with feedback: unread",
      ],
    });
  });

  test("another ADR label moves the ADR gate to that label", () => {
    const relabelled = { ...DEFAULT_RULINGS, adrLabel: "decision" };
    expect([
      gates(handFacts({ labels: ["adr"] }), relabelled, NOW).lands,
      gates(handFacts({ labels: ["decision"] }), relabelled, NOW).lands,
    ]).toEqual([true, false]);
  });

  test("every ruling the person can set is a declared setting with a label, its default and a control that can write it", () => {
    expect(
      SETTINGS.map((one) => [one.id, one.default, one.control.kind]),
    ).toEqual([
      ["pr.followUpsOnceApproved", true, "toggle"],
      ["pr.landNeedsApproval", true, "toggle"],
      ["pr.stackedStayDrafts", true, "toggle"],
      ["pr.adrLabel", "adr", "text"],
      ["pr.readFirst", false, "toggle"],
      ["pr.reviewBotOutvotes", true, "toggle"],
      ["pr.protectedReviewers", "", "text"],
      ["pr.dismissalListsFindings", false, "toggle"],
      ["pr.holdMarker", "", "text"],
      ["pr.holdHours", 24, "count"],
      [
        "pr.hazardPaths",
        "**/migrations/**, **/*.tf, **/*.tfvars, **/Pulumi*.yaml, **/k8s/**, **/helm/**",
        "text",
      ],
      ["pr.reviewerClearsHazards", false, "toggle"],
      ["pr.nothingWithoutYou", "never", "text"],
      ["pr.mostFiles", "", "text"],
      ["pr.peopleAfterBot", false, "toggle"],
    ]);
    expect(SETTINGS.every((one) => one.label.length > 0)).toBe(true);
    expect(SETTINGS.find((one) => one.id === "pr.adrLabel")?.label).toBe(
      "The label that marks an ADR, which lands only with the person's consent",
    );
  });

  test("the most files a pull request may change takes a whole number from 1 to 299, or nothing for no limit", () => {
    const refuses = SETTINGS.find((one) => one.id === "pr.mostFiles")!.refuses;
    expect(["", " 12 ", "299", "0", "two", "1.5", "300"].map(refuses)).toEqual([
      null,
      null,
      null,
      '"0" is not a number of files from 1 to 299, the most GitHub counts: write one, or leave it empty',
      '"two" is not a number of files from 1 to 299, the most GitHub counts: write one, or leave it empty',
      '"1.5" is not a number of files from 1 to 299, the most GitHub counts: write one, or leave it empty',
      '"300" is not a number of files from 1 to 299, the most GitHub counts: write one, or leave it empty',
    ]);
  });

  test("every ruling that reaches landing or what the Fixer is told asks the person first when pressed on a board", () => {
    expect(SETTINGS.map((one) => [one.id, one.critical?.why ?? null])).toEqual([
      [
        "pr.followUpsOnceApproved",
        "it turns reading first off for a pull request once anyone approves it",
      ],
      [
        "pr.landNeedsApproval",
        "it decides which pull requests may land without you",
      ],
      [
        "pr.stackedStayDrafts",
        "it decides which pull requests may land without you",
      ],
      ["pr.adrLabel", "it decides which pull requests may land without you"],
      [
        "pr.readFirst",
        "it decides whether others' comments reach the Fixer before a reader weighs them",
      ],
      [
        "pr.reviewBotOutvotes",
        "it decides which change requests Tend dismisses without you",
      ],
      [
        "pr.protectedReviewers",
        "it decides which change requests Tend dismisses without you",
      ],
      [
        "pr.dismissalListsFindings",
        "it decides which change requests Tend dismisses without you",
      ],
      ["pr.holdMarker", "it decides which pull requests may land without you"],
      ["pr.holdHours", "it decides which pull requests may land without you"],
      ["pr.hazardPaths", "it decides which pull requests may land without you"],
      [
        "pr.reviewerClearsHazards",
        "it decides which pull requests may land without you",
      ],
      [
        "pr.nothingWithoutYou",
        "it decides which pull requests may land without you",
      ],
      [
        "pr.mostFiles",
        "it decides which pull requests may be opened without splitting",
      ],
      ["pr.peopleAfterBot", null],
    ]);
  });
});

describe("the review bot the gates count", () => {
  const reviewBotOf = (ask: string): string | null => {
    const read = rulingsOf({
      setting: (id, as) => {
        const value: Json =
          id === "pr.botAsk"
            ? ask
            : (SETTINGS.find((one) => one.id === id)?.default ?? null);
        const decoded = decodeWith(as, value);
        return decoded.kind === "decoded"
          ? { kind: "value", value: decoded.value }
          : { kind: "refused", refusal: refusal("invalid", decoded.why) };
      },
    });
    return read.kind === "rulings" ? read.rulings.reviewBot : "refused";
  };

  test("is the one bot pr.botAsk names with @, read once with the rulings, and none when it names no single bot", () => {
    expect(
      [
        "@coderabbitai review",
        "  @lint-owl[bot] review ",
        "",
        "please review",
        "@lint-owl @spell-cat review",
      ].map(reviewBotOf),
    ).toEqual(["coderabbitai", "lint-owl[bot]", null, null, null]);
  });
});

describe("a reviewer's hold", () => {
  test("is read with the rulings: the marker trimmed, the hours as set, and nothing held by default", () => {
    const set: Readonly<Record<string, Json>> = {
      "pr.holdMarker": "  review:held ",
      "pr.holdHours": 12,
    };
    const read = (chosen: Readonly<Record<string, Json>>) =>
      rulingsOf({
        setting: (id, as) => {
          const decoded = decodeWith(
            as,
            chosen[id] ??
              SETTINGS.find((one) => one.id === id)?.default ??
              null,
          );
          return decoded.kind === "decoded"
            ? { kind: "value", value: decoded.value }
            : { kind: "refused", refusal: refusal("invalid", decoded.why) };
        },
      });
    const hold = (chosen: Readonly<Record<string, Json>>) => {
      const ruled = read(chosen);
      return ruled.kind === "rulings"
        ? [ruled.rulings.holdMarker, ruled.rulings.holdHours]
        : ruled.refusal.why;
    };
    expect([hold(set), hold({})]).toEqual([
      ["review:held", 12],
      ["", 24],
    ]);
  });
});

describe("the most files a pull request may change", () => {
  const reading =
    (chosen: Readonly<Record<string, Json>>, broken: string | null) =>
    <T>(id: string, as: Decoder<T>): SettingRead<T> => {
      if (id === broken)
        return {
          kind: "refused",
          refusal: refusal("invalid", `${id} is broken`),
        };
      const decoded = decodeWith(
        as,
        chosen[id] ?? SETTINGS.find((one) => one.id === id)?.default ?? null,
      );
      return decoded.kind === "decoded"
        ? { kind: "value", value: decoded.value }
        : { kind: "refused", refusal: refusal("invalid", decoded.why) };
    };

  test("is read alone, so another pr setting that cannot be read does not hold it back", () => {
    expect(
      mostFilesOf({
        setting: reading({ "pr.mostFiles": " 12 " }, "pr.holdHours"),
      }),
    ).toEqual({ kind: "value", value: 12 });
  });

  test("is off when empty, and when it cannot be read it holds no other ruling back", () => {
    const broken = { setting: reading({ "pr.mostFiles": "lots" }, null) };
    expect([
      mostFilesOf({ setting: reading({}, null) }),
      mostFilesOf(broken).kind,
      rulingsOf(broken).kind,
    ]).toEqual([{ kind: "value", value: null }, "refused", "rulings"]);
  });
});
