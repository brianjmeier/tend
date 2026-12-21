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
import { UsageVine, type VineLayer, type VineShown } from "./usage-vine";

afterEach(cleanup);

const WEEK: VineLayer = {
  label: "Weekly limit",
  short: "Week",
  share: 0.16,
  value: "16% left",
  tone: "near",
  note: "resets Sat 8:00",
};

const SEAT: VineShown = {
  kind: "usage",
  title: "Claude Code · team-seat",
  lead: WEEK,
  layers: [
    WEEK,
    {
      label: "5h limit",
      short: "5h",
      share: null,
      value: null,
      tone: "calm",
      note: "no reading yet",
    },
  ],
};

const labels = (press: HTMLElement): readonly (readonly string[])[] =>
  [...press.querySelectorAll<HTMLElement>("[data-label]")].map((label) => [
    label.dataset["label"] ?? "",
    label.textContent ?? "",
  ]);

const leaves = (press: HTMLElement): readonly (string | undefined)[] =>
  [...press.querySelectorAll<SVGElement>("[data-leaf]")].map(
    (leaf) => leaf.dataset["leaf"],
  );

const drawn = (vine: VineShown) => {
  const clock = manualClock(0);
  const view = render(
    <TimersContext.Provider value={clock}>
      <UsageVine vine={vine} shed={{ drawing: "", label: "", short: "" }} />
    </TimersContext.Provider>,
  );
  return { view, clock, press: view.getByRole("button") };
};

const card = (): HTMLElement | null =>
  document.querySelector("[data-vine-card]");

const rowsOf = (shown: HTMLElement): readonly string[] =>
  [...shown.querySelectorAll("[data-vine-layer]")].map((row) =>
    [...row.children].map((cell) => cell.textContent).join("|"),
  );

test("the press reads the window with least left beside one vine, with a short word for narrow rooms, is named by every window's words and coloured by the worst", () => {
  const { press } = drawn(SEAT);
  expect([
    labels(press),
    press.lastElementChild?.textContent,
    press.querySelectorAll("svg").length,
    press.getAttribute("aria-label"),
    press.dataset["tone"],
  ]).toEqual([
    [
      ["whole", "Weekly limit"],
      ["short", "Week"],
    ],
    "16% left",
    1,
    "Claude Code · team-seat: Weekly limit 16% left, resets Sat 8:00; 5h limit not known, no reading yet.",
    "near",
  ]);
});

test("a vine lights one leaf per fifth of its share, none before a reading, and hangs them all bare once the limit is spent", () => {
  const vine = (share: number | null, tone: VineLayer["tone"]) => {
    const layer: VineLayer = {
      label: "5h limit",
      short: "5h",
      share,
      value: null,
      tone,
      note: null,
    };
    const shown = leaves(
      drawn({ kind: "usage", title: null, lead: layer, layers: [layer] }).press,
    );
    cleanup();
    return shown;
  };
  expect([
    vine(1, "calm"),
    vine(0.59, "calm"),
    vine(null, "calm"),
    vine(0, "out"),
  ]).toEqual([
    ["lit", "lit", "lit", "lit", "lit"],
    ["lit", "lit", "unlit", "unlit", "unlit"],
    ["unlit", "unlit", "unlit", "unlit", "unlit"],
    ["bare", "bare", "bare", "bare", "bare"],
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
    ["Weekly limit|16% left|resets Sat 8:00", "5h limit|—|no reading yet"],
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

test("the context vine grows with what is used and has no title", async () => {
  const context: VineLayer = {
    label: "Context",
    short: "Context",
    share: 0.21,
    value: "21%",
    tone: "calm",
    note: "209k of 1M tokens",
  };
  const { press } = drawn({
    kind: "context",
    title: null,
    lead: context,
    layers: [context],
  });
  await act(async () => fireEvent.click(press));
  await waitFor(() => expect(card()).not.toBeNull());
  expect([
    press.textContent,
    leaves(press),
    press.getAttribute("aria-label"),
    card()!.textContent,
  ]).toEqual([
    "Context21%",
    ["lit", "unlit", "unlit", "unlit", "unlit"],
    "Context 21%, 209k of 1M tokens.",
    "Context21%209k of 1M tokens",
  ]);
});
