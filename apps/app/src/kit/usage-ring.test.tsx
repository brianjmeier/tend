import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext, TIP_DELAY_MS } from "./tip";
import { UsageRing, type RingShown } from "./usage-ring";

afterEach(cleanup);

const SEAT: RingShown = {
  kind: "usage",
  title: "Claude Code · team-seat",
  layers: [
    {
      label: "Weekly limit",
      share: 0.84,
      tone: "near",
      note: "resets Sat 8:00",
    },
    { label: "5h limit", share: null, tone: "calm", note: "no reading yet" },
  ],
};

const drawn = (ring: RingShown) => {
  const clock = manualClock(0);
  const view = render(
    <TimersContext.Provider value={clock}>
      <UsageRing ring={ring} />
    </TimersContext.Provider>,
  );
  return { view, clock, press: view.getByRole("button") };
};

const card = (): HTMLElement | null =>
  document.querySelector("[data-ring-card]");

const rowsOf = (shown: HTMLElement): readonly string[] =>
  [...shown.querySelectorAll("[data-ring-layer]")].map((row) =>
    [...row.children].map((cell) => cell.textContent).join("|"),
  );

test("one ring per window, drawn inside each other, named by every window's words and coloured by the worst", () => {
  const { press } = drawn(SEAT);
  expect([
    press.querySelectorAll("svg g").length,
    press.getAttribute("aria-label"),
    press.dataset["tone"],
  ]).toEqual([
    2,
    "Claude Code · team-seat: Weekly limit 84%, resets Sat 8:00; 5h limit not known, no reading yet.",
    "near",
  ]);
});

test("hovering opens the card once the tip delay has passed, with the account and one row per window", async () => {
  const { press, clock } = drawn(SEAT);
  fireEvent.pointerEnter(press, { pointerType: "mouse" });
  fireEvent.mouseEnter(press);
  await act(async () => clock.advance(TIP_DELAY_MS - 1));
  expect(card()).toBeNull();
  await act(async () => clock.advance(1));
  await waitFor(() => expect(card()).not.toBeNull());
  expect([
    card()!.textContent!.startsWith("Claude Code · team-seat"),
    rowsOf(card()!),
  ]).toEqual([
    true,
    ["Weekly limit|84%|resets Sat 8:00", "5h limit|—|no reading yet"],
  ]);
});

test("a click opens the card at once and keeps it while the pointer leaves; a second click or Escape closes it", async () => {
  const { press } = drawn(SEAT);
  await act(async () => fireEvent.click(press));
  await waitFor(() => expect(card()).not.toBeNull());
  fireEvent.mouseLeave(press);
  fireEvent.pointerLeave(press, { pointerType: "mouse" });
  expect(card()).not.toBeNull();
  await act(async () => fireEvent.click(press));
  await waitFor(() => expect(card()).toBeNull());
  await act(async () => fireEvent.click(press));
  await waitFor(() => expect(card()).not.toBeNull());
  await act(async () =>
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    }),
  );
  await waitFor(() => expect(card()).toBeNull());
});

test("the context ring is one ring with no title", async () => {
  const { press } = drawn({
    kind: "context",
    title: null,
    layers: [
      {
        label: "Context",
        share: 0.21,
        tone: "calm",
        note: "209k of 1M tokens",
      },
    ],
  });
  await act(async () => fireEvent.click(press));
  await waitFor(() => expect(card()).not.toBeNull());
  expect([
    press.querySelectorAll("svg g").length,
    press.getAttribute("aria-label"),
    card()!.textContent,
  ]).toEqual([
    1,
    "Context 21%, 209k of 1M tokens.",
    "Context21%209k of 1M tokens",
  ]);
});
