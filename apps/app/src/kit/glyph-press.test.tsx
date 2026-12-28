import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import { GlyphPress } from "./glyph-press";
import type { IconName } from "./icons";
import { TimersContext } from "./timers";

afterEach(cleanup);

type Click = { readonly after: number; readonly y: number };

// Two rows' presses, the second pressed `after` ms later and `y` px further down. Each reports a first click, as WebKit does of a tap.
const pressed = (glyph: IconName, { after, y }: Click): readonly string[] => {
  const clock = manualClock(0);
  const presses: string[] = [];
  const view = render(
    <TimersContext.Provider value={clock}>
      {["one", "two"].map((words) => (
        <GlyphPress
          mark={null}
          key={words}
          glyph={glyph}
          words={words}
          keys={null}
          look="row"
          current={false}
          disabled={false}
          onPress={() => presses.push(words)}
        />
      ))}
    </TimersContext.Provider>,
  );
  const at = { detail: 1, clientX: 40 };
  fireEvent.click(view.getByRole("button", { name: "one" }), {
    ...at,
    clientY: 40,
  });
  clock.advance(after);
  fireEvent.click(view.getByRole("button", { name: "two" }), {
    ...at,
    clientY: 40 + y,
  });
  view.unmount();
  return presses;
};

test("a second press in the same place removes nothing more for a moment, since the next row has moved under it; one further down, one later, and a press that removes nothing all count", () => {
  expect([
    pressed("trash", { after: 60, y: 0 }),
    pressed("trash", { after: 400, y: 3 }),
    pressed("trash", { after: 60, y: 48 }),
    pressed("trash", { after: 700, y: 0 }),
    pressed("chevron_d", { after: 60, y: 0 }),
  ]).toEqual([
    ["one"],
    ["one"],
    ["one", "two"],
    ["one", "two"],
    ["one", "two"],
  ]);
});
