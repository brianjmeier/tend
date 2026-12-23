import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { fixture } from "../../../../packages/view/src/fake";
import { drawnLiveAt, WREN } from "../../test-support/descriptions/seen-live";

afterEach(cleanup);

const AT = "https://shop.example/plans/spring/the-whole-plan";

const stacked = (part: string): string => `root = Stack("stack", [${part}])`;

const EXPLAINED = [
  `["Found at ${AT}", "tested"]`,
  `[["Asked at ${AT}", "Said at ${AT}", "tested"]]`,
  `[["Context at ${AT}", "tested"]]`,
  `[["Used at ${AT}", "tested"]]`,
  `[["Was at ${AT}", "Is at ${AT}", "tested"]]`,
  `["Open at ${AT}"]`,
  `[["Met at ${AT}", "Seen at ${AT}", "seen", "tested"]]`,
  `["Untested at ${AT}"]`,
].join(", ");

const DRAWN: readonly (readonly [part: string, text: string, links: number])[] =
  [
    ["Text", stacked(`Text("Read ${AT} first.")`), 1],
    ["Says", stacked(`Says("Read ${AT} first.")`), 1],
    ["Title", stacked(`Title("Plan at ${AT}")`), 1],
    [
      "a card's title",
      stacked(`Card([Title("Plan at ${AT}"), Text("Short.")])`),
      1,
    ],
    ["Empty", stacked(`Empty("Nothing yet", "Start at ${AT}")`), 1],
    ["Banner", stacked(`Banner("Late", "See ${AT}", "limit", [])`), 1],
    [
      "Table",
      stacked(
        `Table("Work", ["What", "State"], [["${AT}", "at ${AT}"]], false)`,
      ),
      2,
    ],
    ["Reading", stacked(`Reading("Visits", "12", "From ${AT}", [])`), 1],
    ["Record", stacked(`Record("Wrote ${AT}", "today", ["${AT}"])`), 2],
    [
      "Comment",
      stacked(
        `Comment("The plan", 1, 1, [["Moss", "See ${AT}"]], @Do("Answer it."))`,
      ),
      1,
    ],
    ["Branch", stacked(`Branch("One", "As in ${AT}", "", [])`), 1],
    [
      "Code",
      stacked(`Code("Plan", "code", ["let a"], [[1, "See ${AT}", "plain"]])`),
      1,
    ],
    ["Records", stacked(`Records("Kept", [Item("At ${AT}", "", [])])`), 1],
    [
      "Hold",
      stacked(
        `Hold("t-tidal-wren", "a push", "It needs ${AT}", @Do("Let it."), @Do("Keep it."))`,
      ),
      1,
    ],
    [
      "Diagram",
      stacked(
        `Diagram("Plan", "flow", [Node("a", "Start", ["At ${AT}"], "", "same"), Pin("a", "1", "See ${AT}", "plain")])`,
      ),
      2,
    ],
    ["Explain", stacked(`Explain(${EXPLAINED})`), 11],
  ];

test.each(DRAWN)(
  "an address in the words of %s opens outside, once the card holding it is selected",
  (_part, text, links) => {
    const { view, seen } = drawnLiveAt(text, fixture(), WREN);
    for (const link of view.getAllByRole("link", { name: AT })) {
      const card = link.closest("[data-card]");
      if (card !== null) fireEvent.click(card);
      fireEvent.click(link);
    }
    expect(seen.opened).toEqual(Array.from({ length: links }, () => AT));
    expect(seen.acts).toEqual([]);
  },
);
