import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import { manualClock } from "../../../../../../packages/world/src/fake";
import { TIP_DELAY_MS } from "../../../kit/tip";
import { Surface } from "../../description";
import {
  drawnFrom,
  pressingPorts,
} from "../../../../test-support/descriptions/seen";
import {
  boxHeightPx,
  boxWidthPx,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("a Tip is a glyph named by its words, which is reached from the keyboard", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Tip("Billing rewrite", "sprout")])',
  );
  const tip = view.getByRole("img", { name: "Billing rewrite" });
  expect(tip.getAttribute("tabindex")).toBe("0");
  expect(tip.querySelector("svg")).not.toBeNull();
});

test("hovering a Tip shows its words once the app's tip delay has passed, and reaching it from the keyboard shows them at once", async () => {
  const clock = manualClock(0);
  const view = render(
    <Surface
      text={'root = Stack("stack", [Tip("Billing rewrite", "sprout")])'}
      ports={{
        ...pressingPorts(() => {}),
        window: { ...pressingPorts(() => {}).window, timers: clock },
      }}
    />,
  );
  const tip = view.getByRole("img", { name: "Billing rewrite" });
  fireEvent.pointerEnter(tip, { pointerType: "mouse" });
  fireEvent.mouseEnter(tip);
  await act(async () => clock.advance(TIP_DELAY_MS - 1));
  expect(view.queryByRole("tooltip")).toBeNull();
  await act(async () => clock.advance(1));
  expect((await view.findByRole("tooltip")).textContent).toBe(
    "Billing rewrite",
  );
  fireEvent.mouseLeave(tip);
  fireEvent.pointerLeave(tip, { pointerType: "mouse" });
  await waitFor(() => expect(view.queryByRole("tooltip")).toBeNull());
  await act(async () => tip.focus());
  expect((await view.findByRole("tooltip")).textContent).toBe(
    "Billing rewrite",
  );
});

test("a Tip grows to at least 40x40 on touch while keeping its 28x28 desktop size", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Tip("Billing rewrite", "sprout")])',
  );
  const tip = view.getByRole("img", { name: "Billing rewrite" });
  expect([
    boxWidthPx(tip, DESKTOP_LIGHT),
    boxHeightPx(tip, DESKTOP_LIGHT),
  ]).toEqual([28, 28]);
  expect([
    boxWidthPx(tip, PHONE_LIGHT) >= 40,
    boxHeightPx(tip, PHONE_LIGHT) >= 40,
  ]).toEqual([true, true]);
});
