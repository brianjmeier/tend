import "../../test-support/dom";

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";

import { fixture } from "../../../../packages/view/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { entrancesAt } from "../descriptions/arriving";
import { CornerStands } from "../reach/corner-stands";
import { GardenCoverTarget } from "../shell/pane-id";
import { StartingNewTend } from "../updates/refreshing";
import { openingOn, PATIENCE_MS, REVEAL_MS, WAITS_THERE } from "./opening";
import {
  OpeningOver,
  StandsHere,
  WindowShows,
  WindowWaits,
} from "./opening-view";

const animate = Element.prototype.animate;

beforeEach(() => {
  Element.prototype.animate = () =>
    ({ startTime: null, cancel: () => {} }) as unknown as Animation;
});

afterEach(() => {
  cleanup();
  Element.prototype.animate = animate;
});

const WAITS = (
  <WindowWaits waits={WAITS_THERE}>
    <p>The waiting page</p>
  </WindowWaits>
);

const GARDEN = (
  <>
    <WindowShows kind="garden" />
    <StandsHere palette="home" here={true} hidden={false}>
      <span
        data-in-corner=""
        ref={(node) => {
          if (node)
            node.getBoundingClientRect = () => new DOMRect(940, 690, 52.5, 56);
        }}
      />
    </StandsHere>
    <button type="button">Write to Home</button>
  </>
);

const opened = async (still: boolean) => {
  const clock = manualClock(0);
  const place = { read: () => null, write: () => {} };
  const opening = openingOn({
    clock,
    still: () => still,
    entrances: entrancesAt(place, async (claim) => claim()),
    stood: place,
    drawn: async () => {},
    steady: (then) => then(),
  });
  const over = (page: ReactNode) => (
    <OpeningOver opening={opening}>{page}</OpeningOver>
  );
  const view = render(over(WAITS));
  const passes = (ms: number) => act(async () => clock.advance(ms));
  await passes(0);
  return {
    passes,
    show: (page: ReactNode) => act(async () => view.rerender(over(page))),
    page: within(view.container),
    says: () => view.container.querySelector("[data-says]"),
    layer: () => view.container.querySelector("[data-opening]"),
    corner: () =>
      view.container.querySelector("[data-in-corner]")!.parentElement!,
  };
};

test.each([
  ["on its rope", false],
  ["in its corner, with reduced motion", true],
])(
  "a screen reader hears what is waited for at once, and Tendy says it %s once it takes long",
  async (_, still) => {
    const { page, passes, says, layer } = await opened(still);
    expect(page.getByRole("status").textContent).toBe(WAITS_THERE.words);
    expect(says()).toBeNull();
    await passes(PATIENCE_MS);
    expect(says()?.textContent?.trim()).toBe(WAITS_THERE.says);
    expect(layer()?.getAttribute("aria-hidden")).toBe("true");
    expect(page.getAllByRole("status").length).toBe(1);
  },
);

test("Tendy stops talking as it drops, the garden can be reached by then, and its own Tendy shows once the drop is over", async () => {
  const { page, passes, show, says, layer, corner } = await opened(false);
  await passes(PATIENCE_MS);
  await show(GARDEN);
  expect(says()?.hasAttribute("data-leaving")).toBe(true);
  expect(page.queryByRole("status")).toBeNull();
  expect(page.getByRole("button", { name: "Write to Home" })).toBeDefined();
  expect(corner().hasAttribute("data-held")).toBe(true);
  await passes(520 + REVEAL_MS);
  expect(layer()).toBeNull();
  expect(corner().hasAttribute("data-held")).toBe(false);
});

test("Tendy lands in the corner of a board that still waits, and stands there after", async () => {
  const { passes, show } = await opened(false);
  const pane = document.body.appendChild(document.createElement("div"));
  const boxes = spyOn(HTMLElement.prototype, "getBoundingClientRect");
  boxes.mockReturnValue(new DOMRect(940, 690, 52.5, 56));
  await show(
    <>
      <WindowShows kind="garden" />
      <GardenCoverTarget.Provider value={pane}>
        <CornerStands data={fixture()} tendy={fixture().tendies[0]!.id} />
      </GardenCoverTarget.Provider>
    </>,
  );
  const held = () => pane.querySelector("[data-held] [data-sprite]");
  expect(held()).not.toBeNull();
  await passes(520 + REVEAL_MS);
  expect(held()).toBeNull();
  expect(pane.querySelector("[data-sprite]")).not.toBeNull();
  boxes.mockRestore();
  pane.remove();
});

test("a line that goes after the opening shows the page's own words, and no Tendy comes down again", async () => {
  const { page, passes, show, layer } = await opened(false);
  await show(<p>A page with nowhere to stand</p>);
  await passes(1_000);
  await show(WAITS);
  await passes(PATIENCE_MS);
  expect(layer()).toBeNull();
  expect(page.getByText("The waiting page")).toBeDefined();
});

test("while an update starts the new Tend, Tendy stays on its rope over that page and lands once the garden is there", async () => {
  const { page, passes, show, layer, corner } = await opened(false);
  await show(
    <StartingNewTend refreshing={{ from: "Tend 0.0.1", to: "Tend 0.0.2" }} />,
  );
  await passes(10_000);
  expect(layer()?.querySelector("[data-rider]")).not.toBeNull();
  expect(layer()?.querySelector("[data-cover]")).toBeNull();
  expect(page.getByText("Tend 0.0.2 replaces Tend 0.0.1.")).toBeDefined();
  await show(GARDEN);
  expect(corner().hasAttribute("data-held")).toBe(true);
});

test.each([
  ["moves", () => fireEvent.pointerMove(window, { buttons: 0 })],
  ["scrolls", () => fireEvent.wheel(window, { buttons: 0 })],
])(
  "a press whose end the page never hears, as when the window is dragged, keeps nothing from the page once the pointer %s with no button down",
  async (_, idles) => {
    const { passes, show, layer } = await opened(false);
    fireEvent.pointerDown(window, { buttons: 1 });
    await show(GARDEN);
    await passes(520 + REVEAL_MS);
    act(() => void fireEvent.pointerMove(window, { buttons: 1 }));
    expect(layer()?.querySelector('[data-cover="shields"]')).not.toBeNull();
    act(() => void idles());
    expect(layer()).toBeNull();
  },
);
