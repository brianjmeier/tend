import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import { Tip, TimersContext } from "./tip";

const unanimated = Element.prototype.getAnimations;

afterEach(() => {
  Element.prototype.getAnimations = unanimated;
  Reflect.set(globalThis, "BASE_UI_ANIMATIONS_DISABLED", true);
  cleanup();
});

test("a tip let go stays drawn while its close runs, marked as ending, and leaves once the close has run", async () => {
  const closed = Promise.withResolvers<void>();
  Reflect.set(globalThis, "BASE_UI_ANIMATIONS_DISABLED", false);
  Element.prototype.getAnimations = function (this: Element) {
    return this.getAttribute("role") === "tooltip"
      ? [{ finished: closed.promise } as unknown as Animation]
      : [];
  };
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <Tip text="Fit the board" detail={null} keys={null}>
        <button type="button">Fit</button>
      </Tip>
    </TimersContext.Provider>,
  );
  const press = view.getByRole("button", { name: "Fit" });
  act(() => {
    press.focus();
  });
  await view.findByRole("tooltip");
  act(() => {
    press.blur();
  });
  await waitFor(() =>
    expect(
      view.queryByRole("tooltip")?.hasAttribute("data-open") ?? false,
    ).toBe(false),
  );
  const closing = view.queryByRole("tooltip");
  const ending = closing?.hasAttribute("data-ending-style") ?? false;
  await act(async () => closed.resolve());
  await waitFor(() => expect(view.queryByRole("tooltip")).toBeNull());
  expect([closing !== null, ending]).toEqual([true, true]);
});
