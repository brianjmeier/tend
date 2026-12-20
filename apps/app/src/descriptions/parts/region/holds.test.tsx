import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import {
  lockedBoard,
  own,
  RegionId,
  TendyId,
  ToolkitId,
  type TendyHolds,
} from "../../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");
const EMBER = TendyId.spelled("t-ember");
const OTTER = TendyId.spelled("t-dusk-otter");

const minutesBefore = (minutes: number): string =>
  new Date(FIXTURE_NOW - minutes * 60_000).toISOString();

const PATH = `/Users/someone/${"deeply-nested-folder/".repeat(8)}listeners-file.ts`;

const EMBER_HOLDS: TendyHolds = {
  toolkits: [
    {
      toolkit: ToolkitId.spelled("pr"),
      name: "Pull requests",
      from: [{ kind: "role" }],
    },
    {
      toolkit: ToolkitId.spelled("follow-ups"),
      name: "Follow-ups",
      from: [{ kind: "garden", at: FERN }],
    },
  ],
  listeners: [
    {
      of: { kind: "toolkit", toolkit: ToolkitId.spelled("pr"), id: "watch" },
      every: 5_000,
      looked: minutesBefore(1),
      acted: minutesBefore(60),
      failed: {
        at: minutesBefore(30),
        what: "crashed",
        why: "no pull request is held",
      },
    },
    {
      of: {
        kind: "toolkit",
        toolkit: ToolkitId.spelled("follow-ups"),
        id: "due",
      },
      every: 15 * 60_000,
      looked: minutesBefore(10),
      acted: null,
      failed: {
        at: minutesBefore(5),
        what: "crashed",
        why: "no pull request is held",
      },
    },
  ],
  looking: { kind: "stopped", garden: FERN },
};

const HELD = {
  id: RegionId.spelled("held"),
  title: "What runs here",
  component: "holds",
  source: own("garden.holds"),
} as const;

const holding = (holds: TendyHolds): Data => ({
  ...fixture(),
  tendies: fixture().tendies.map((each) => {
    if (each.id === EMBER) return { ...each, holds };
    if (each.id === FERN || each.id === OTTER)
      return {
        ...each,
        board: lockedBoard({ id: "board.held", regions: [HELD] }),
      };
    return each;
  }),
});

const drawn = (holds: TendyHolds, here: TendyId) =>
  drawnLiveAt('root = Stack("stack", [Region("held")])', holding(holds), here)
    .view;

const groupOf = (shown: ReturnType<typeof drawn>, name: string) =>
  within(
    shown.getByRole("heading", { name, level: 4 }).closest("li") as HTMLElement,
  );

describe("Region of what a garden's Tendies hold", () => {
  test("each Tendy is a group named with its role, each toolkit a row with why, and each listener a sentence; it draws no press", () => {
    const shown = drawn(EMBER_HOLDS, FERN);
    const ember = groupOf(shown, "Poppy");
    expect(shown.getByRole("heading", { name: "What runs here" })).toBeTruthy();
    expect(
      groupOf(shown, "Fern").getByText("Holds only what every Builder holds."),
    ).toBeTruthy();
    expect(
      [
        ember.getByText("Fixer"),
        ember.getByText("Follow-ups"),
        ember.getByText("the setting of Fern adds it to the Fixers inside it"),
        ember.getByText("Pull requests · watch"),
      ].every(Boolean),
    ).toBe(true);
    expect(shown.container.querySelectorAll("button, a, input").length).toBe(0);
  });

  test("a failure since the listener's last look is in the trouble voice with its words, an older one is not, and a Tendy whose listeners are stopped says so in its own group", () => {
    const shown = drawn(EMBER_HOLDS, FERN);
    expect(
      [...shown.container.querySelectorAll("[data-failed]")].map((one) => [
        one.textContent,
        one.getAttribute("data-failed"),
      ]),
    ).toEqual([
      ["30m ago it crashed: no pull request is held", "past"],
      ["5m ago it crashed: no pull request is held", "trouble"],
    ]);
    expect(
      groupOf(shown, "Poppy").getByText(
        "Automations are off in Fern, so Poppy's listeners do not look.",
      ),
    ).toBeTruthy();
  });

  test("a listener's row reads as one sentence, led by what it belongs to", () => {
    const shown = drawn(EMBER_HOLDS, FERN);
    const rows = [
      ...(
        shown
          .getByRole("heading", { name: "Poppy", level: 4 })
          .closest("li") as HTMLElement
      ).querySelectorAll("[data-listener]"),
    ];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Pull requests · watch looks every 5s and last acted 1h ago.",
      "Follow-ups · due looks every 15m and has not acted yet.",
    ]);
  });

  test("each Tendy is a heading one level under the region's, in a list item, and no Tendy is a landmark", () => {
    const shown = drawn(EMBER_HOLDS, FERN);
    const held = shown.container.querySelector(
      '[data-region-part="held"]',
    ) as HTMLElement;
    expect(
      within(held)
        .getAllByRole("heading")
        .map((one) => [one.tagName, one.textContent]),
    ).toEqual([
      ["H3", "What runs here"],
      ["H4", "Fern"],
      ["H4", "Poppy"],
    ]);
    expect([
      within(held).queryAllByRole("region").length,
      held.querySelectorAll("section, b").length,
    ]).toEqual([0, 0]);
  });

  test("a long path in a why, a listener or a failure wraps anywhere instead of running past the region", () => {
    const long: TendyHolds = {
      toolkits: [
        {
          toolkit: ToolkitId.spelled("follow-ups"),
          name: "Follow-ups",
          from: [{ kind: "garden", at: FERN }],
        },
      ],
      listeners: [
        {
          of: {
            kind: "toolkit",
            toolkit: ToolkitId.spelled("follow-ups"),
            id: "due",
          },
          every: 5_000,
          looked: minutesBefore(10),
          acted: null,
          failed: { at: minutesBefore(5), what: "crashed", why: PATH },
        },
      ],
      looking: { kind: "looks" },
    };
    const shown = drawn(long, FERN);
    const lines = [
      shown.getByText("the setting of Fern adds it to the Fixers inside it"),
      shown.getByText("Follow-ups · due").closest("p") as HTMLElement,
      shown.getByText(`5m ago it crashed: ${PATH}`),
    ];
    expect(
      lines.map((line) => line.className.includes("[overflow-wrap:anywhere]")),
    ).toEqual([true, true, true]);
  });

  test("a garden where nothing listens says so in words", () => {
    expect(
      drawn(EMBER_HOLDS, OTTER).getByText("No Tendy here has a listener."),
    ).toBeTruthy();
  });
});
