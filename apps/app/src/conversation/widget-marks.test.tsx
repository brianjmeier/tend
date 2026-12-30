import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { computedStyleOf, DESKTOP_LIGHT } from "../../test-support/drawn-style";
import { Widgets } from "./widgets";

afterEach(cleanup);

const markOf = (within: Element, state: string): Element =>
  within.querySelector(`[data-line-state=${state}] [aria-hidden=true]`)!;

test("a program's warning is a caution, whose mark is never the round one of what waits on you", () => {
  const view = render(
    <Widgets
      widgets={[
        {
          key: "plan",
          lines: ["✗ failed the tests", "⚠ low on room"],
          placement: "above",
        },
      ]}
      placement="above"
      folded={{ keys: new Set(), toggle: () => {} }}
    />,
  );
  const round = (state: string) =>
    markOf(view.container, state).classList.contains("rounded-full");
  expect([round("broken"), round("warns")]).toEqual([true, false]);
});

test("a line at work has no dot, where its word says so, and a returned one has only its tick; a queued line and a failed one keep theirs", () => {
  const view = render(
    <Widgets
      widgets={[
        {
          key: "agents",
          lines: [
            "◉ working sorting the seed",
            "○ queued labelling the trays",
            "✓ returned the watering plan",
            "✗ failed reading the table",
          ],
          placement: "above",
        },
      ]}
      placement="above"
      folded={{ keys: new Set(), toggle: () => {} }}
    />,
  );
  const hidden = (state: string) =>
    computedStyleOf(markOf(view.container, state), DESKTOP_LIGHT).get(
      "visibility",
    ) === "hidden";
  expect([
    hidden("working"),
    hidden("returned"),
    hidden("queued"),
    hidden("broken"),
    view.container.querySelector("[data-line-state=working]")!.textContent,
  ]).toEqual([true, true, false, false, "working"]);
});
