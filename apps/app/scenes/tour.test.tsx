import "../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { manualClock } from "../../../packages/world/src/fake";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { everyOf } from "../src/kit/timers";
import { RESTING_APPEARANCE } from "../test-support/appearance";
import { fakeScroll } from "../test-support/scroll";
import { DESK_SCREENS } from "../test-support/screens";
import { fakeVisibility } from "../test-support/visibility";
import Tour from "../src/tour";

afterEach(cleanup);

const start = (screens: typeof DESK_SCREENS) => {
  const clock = manualClock(FIXTURE_NOW);
  const ports = {
    clock,
    every: everyOf(clock),
    appearance: RESTING_APPEARANCE,
    screens,
    scroll: fakeScroll(),
    visibility: fakeVisibility(),
    platform: "other" as const,
    leaves: { random: () => 0.5, still: () => false },
  };
  const screen = render(
    <Tour
      ports={ports}
      onReturn={() => screen.rerender(<h1>Your workspace</h1>)}
    />,
  );
  return clock;
};

const page = () => within(document.body);
const press = async (name: string) =>
  act(async () => void fireEvent.click(page().getByRole("button", { name })));

test("once chosen the guide can pause and skip back to the workspace", async () => {
  const clock = start(DESK_SCREENS);
  expect(document.body.textContent).toContain("Hi, I’m Tendy");
  await press("Pause");
  await act(async () => clock.advance(30000));
  expect(document.querySelector("[data-shell-body]")).toBeNull();
  await press("Next");
  await act(async () => clock.advance(100));
  expect(document.querySelector("[data-graph]")).not.toBeNull();
  await press("Skip the tour");
  expect(page().getByRole("heading").textContent).toBe("Your workspace");
});

test("the desktop practice tour reaches Fern's question, visits comments, goes back and finishes at the prior workspace", async () => {
  const clock = start(DESK_SCREENS);
  await act(async () => clock.advance(10000));
  await press("Next");
  await press("Find Fern");
  expect(document.querySelector('[data-ask="ask-merge-41"]')).not.toBeNull();
  await press("Next");
  await act(async () => clock.advance(100));
  expect(document.querySelector("[data-graph]")).not.toBeNull();
  await press("Back");
  expect(document.querySelector("[data-need]")).not.toBeNull();
  for (let n = 0; n < 3; n++) await press("Next");
  expect(document.body.textContent).toContain("Your Home is ready");
  await press("Return to Tend");
  expect(page().getByRole("heading").textContent).toBe("Your workspace");
});

test("the T shortcut in the guide opens Fern without first clicking into the board", async () => {
  const clock = start(DESK_SCREENS);
  await press("Next");
  await press("Next");
  await act(async () => clock.advance(100));
  const guide = page().getByRole("region", { name: "Practice garden" });
  expect(document.activeElement).toBe(guide);
  expect(page().getByRole("button", { name: "Find Fern" })).toBeDefined();
  const question = () =>
    document.querySelector('[data-tour] [data-ask="ask-merge-41"]');
  await act(
    async () =>
      void fireEvent.keyDown(document.activeElement!, {
        key: "t",
        altKey: true,
      }),
  );
  expect(question()).toBeNull();
  await act(
    async () => void fireEvent.keyDown(document.activeElement!, { key: "t" }),
  );
  expect(question()).not.toBeNull();
});
