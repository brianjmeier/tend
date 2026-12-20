import "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { TendyId } from "../../../../../packages/protocol/src/index";
import type { HoldsView } from "../../../../../packages/view/src/index";
import { renderOnTheMac } from "../../../test-support/reach";
import { RENDERS } from "./regions";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");
const EMBER = TendyId.spelled("t-ember");

const VIEW: HoldsView = {
  says: null,
  tendies: [
    {
      tendy: FERN,
      name: "Fern",
      role: "Builder",
      palette: "role-1",
      held: {
        kind: "only",
        words: "Holds only what every Builder holds: Garden, Crew.",
      },
      stopped: null,
      listeners: [],
    },
    {
      tendy: EMBER,
      name: "Poppy",
      role: "Fixer",
      palette: "role-2",
      held: {
        kind: "each",
        toolkits: [
          { key: "pr", name: "Pull requests", why: "every Fixer holds it" },
          {
            key: "follow-ups",
            name: "Follow-ups",
            why: "the setting of Fern adds it to the Fixers inside it",
          },
        ],
      },
      stopped: "Automations are off in Fern, so Poppy's listeners do not look.",
      listeners: [
        {
          key: "toolkit:pr:watch",
          name: "Pull requests · watch",
          says: "looks every 5s and last acted 1h ago.",
          failed: "30m ago it crashed: no pull request is held",
          trouble: false,
        },
        {
          key: "toolkit:follow-ups:due",
          name: "Follow-ups · due",
          says: "looks every 15m and has not acted yet.",
          failed: "5m ago it crashed: no pull request is held",
          trouble: true,
        },
      ],
    },
  ],
};

const drawn = (view: HoldsView) =>
  renderOnTheMac(<RENDERS.holds title="What runs here" view={view} />);

const groupOf = (
  getByRole: ReturnType<typeof drawn>["getByRole"],
  name: string,
) =>
  within(getByRole("heading", { name, level: 4 }).closest("li") as HTMLElement);

const PATH = `/Users/someone/${"deeply-nested-folder/".repeat(8)}listeners-file.ts`;

describe("the region of what a garden's Tendies hold", () => {
  test("each Tendy is a group named with its role, each toolkit a row with why, and each listener a sentence; it draws no press", () => {
    const { container, getByRole } = drawn(VIEW);
    const ember = groupOf(getByRole, "Poppy");
    expect(getByRole("heading", { name: "What runs here" })).toBeTruthy();
    expect(
      groupOf(getByRole, "Fern").getByText(
        "Holds only what every Builder holds: Garden, Crew.",
      ),
    ).toBeTruthy();
    expect(
      [
        ember.getByText("Fixer"),
        ember.getByText("Follow-ups"),
        ember.getByText("the setting of Fern adds it to the Fixers inside it"),
        ember.getByText("Pull requests · watch"),
      ].every(Boolean),
    ).toBe(true);
    expect(container.querySelectorAll("button, a, input").length).toBe(0);
  });

  test("a failure since the listener's last look is in the trouble voice with its words, an older one is not, and a Tendy whose listeners are stopped says so in its own group", () => {
    const { container, getByRole } = drawn(VIEW);
    expect(
      [...container.querySelectorAll("[data-failed]")].map((one) => [
        one.textContent,
        one.getAttribute("data-failed"),
      ]),
    ).toEqual([
      ["30m ago it crashed: no pull request is held", "past"],
      ["5m ago it crashed: no pull request is held", "trouble"],
    ]);
    expect(
      groupOf(getByRole, "Poppy").getByText(
        "Automations are off in Fern, so Poppy's listeners do not look.",
      ),
    ).toBeTruthy();
  });

  test("a listener's row reads as one sentence, led by what it belongs to", () => {
    const { getByRole } = drawn(VIEW);
    const rows = [
      ...(
        getByRole("heading", { name: "Poppy", level: 4 }).closest(
          "li",
        ) as HTMLElement
      ).querySelectorAll("[data-listener]"),
    ];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Pull requests · watch looks every 5s and last acted 1h ago.",
      "Follow-ups · due looks every 15m and has not acted yet.",
    ]);
  });

  test("each Tendy is a heading one level under the region's, in a list item, and no Tendy is a landmark", () => {
    const { container, getAllByRole, queryAllByRole } = drawn(VIEW);
    expect(
      getAllByRole("heading").map((one) => [one.tagName, one.textContent]),
    ).toEqual([
      ["H3", "What runs here"],
      ["H4", "Fern"],
      ["H4", "Poppy"],
    ]);
    expect([
      queryAllByRole("region").length,
      container.querySelectorAll("section, b").length,
    ]).toEqual([0, 0]);
  });

  test("a 200-character path in a why, a listener or a failure wraps anywhere at 390 px instead of running past the region", () => {
    const ember = VIEW.tendies[1]!;
    const long: HoldsView = {
      says: null,
      tendies: [
        {
          ...ember,
          held: {
            kind: "each",
            toolkits: [
              {
                key: "pr",
                name: "Pull requests",
                why: `every Fixer holds it from ${PATH}`,
              },
            ],
          },
          listeners: [
            {
              key: "written:watch",
              name: `written by Poppy · ${PATH}`,
              says: "looks every 5s and has not acted yet.",
              failed: `5m ago it was refused ${PATH}: not picked`,
              trouble: true,
            },
          ],
        },
      ],
    };
    expect(PATH.length).toBe(200);
    const { getByText } = renderOnTheMac(
      <div style={{ width: 390 }}>
        <RENDERS.holds title="What runs here" view={long} />
      </div>,
    );
    const lines = [
      getByText(`every Fixer holds it from ${PATH}`),
      getByText(`written by Poppy · ${PATH}`).closest("p") as HTMLElement,
      getByText(`5m ago it was refused ${PATH}: not picked`),
    ];
    expect(
      lines.map((line) => line.className.includes("[overflow-wrap:anywhere]")),
    ).toEqual([true, true, true]);
  });

  test("a garden where nothing listens says so in words", () => {
    const { getByText } = drawn({
      says: "No Tendy here has a listener.",
      tendies: [VIEW.tendies[0]!],
    });
    expect(getByText("No Tendy here has a listener.")).toBeTruthy();
  });
});
