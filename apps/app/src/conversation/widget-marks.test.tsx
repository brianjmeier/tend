import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { Widgets } from "./widgets";

afterEach(cleanup);

test("a program's warning is a caution, whose mark is never the round one of what waits on you", () => {
  const view = render(
    <Widgets
      widgets={[
        {
          key: "plan",
          lines: ["◉ running the tests", "⚠ low on room"],
          placement: "above",
        },
      ]}
      placement="above"
      folded={{ keys: new Set(), toggle: () => {} }}
    />,
  );
  const mark = (state: string) =>
    view.container
      .querySelector(`[data-line-state=${state}] [aria-hidden=true]`)!
      .classList.contains("rounded-full");
  expect([mark("working"), mark("warns")]).toEqual([true, false]);
});
