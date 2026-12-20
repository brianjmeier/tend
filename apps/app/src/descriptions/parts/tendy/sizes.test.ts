import { expect, test } from "bun:test";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import {
  bubbleKey,
  CLOSED,
  coversPane,
  draggedTo,
  firstBubbleIn,
  keptBubbleOf,
  modeOf,
  pixelsOf,
  roomOf,
  smallerOf,
  stepOf,
  type Kept,
} from "./sizes";

const WIDE = { width: 1180, height: 760 };

const PHONE = { width: 388, height: 700 };

const rounded = (kept: Kept): Kept => ({
  open: kept.open,
  width: Math.round(kept.width * 1000) / 1000,
  height: Math.round(kept.height * 1000) / 1000,
});

const steps = (
  from: Kept,
  pane: typeof WIDE,
  count: number,
): readonly Kept[] => {
  const all: Kept[] = [];
  let at = from;
  for (let left = count; left > 0; left -= 1) {
    at = stepOf(at, pane).to;
    all.push(rounded(at));
  }
  return all;
};

test("each garden keeps its bubble under its own key", () => {
  expect([
    bubbleKey(TendyId.spelled("t-moss")),
    bubbleKey(TendyId.spelled("t-fern")),
  ]).toEqual(["tend.bubble.t-moss", "tend.bubble.t-fern"]);
});

test("the room is the pane less its insets and the Tendy standing under the bubble", () => {
  expect([roomOf(WIDE), roomOf({ width: 20, height: 20 })]).toEqual([
    { width: 1148, height: 672 },
    { width: 0, height: 0 },
  ]);
});

test("on a wide pane the step press goes from the composer alone to the last exchange, reading size, wide and tall and the whole pane, then back to the composer alone", () => {
  const composer = { open: true, width: 400 / 1148, height: 0 };
  expect(steps(composer, WIDE, 5)).toEqual([
    rounded({ open: true, width: 400 / 1148, height: 0.4 }),
    rounded({ open: true, width: 400 / 1148, height: 1 }),
    rounded({ open: true, width: 2 / 3, height: 1 }),
    { open: true, width: 1, height: 1 },
    rounded(composer),
  ]);
});

test("the step press says it makes the bubble bigger, and at the whole pane that it makes it smaller", () => {
  expect([
    stepOf({ open: true, width: 0.3, height: 0.2 }, WIDE).words,
    stepOf({ open: true, width: 1, height: 1 }, WIDE).words,
  ]).toEqual(["Make it bigger", "Make it smaller"]);
});

test("a size dragged between the steps steps to the first one that holds it whole", () => {
  expect(
    rounded(stepOf({ open: true, width: 0.9, height: 0.2 }, WIDE).to),
  ).toEqual({ open: true, width: 1, height: 1 });
});

test("on a compact or landscape phone the bubble takes turns between composer and full screen; on a tall phone or portrait tablet it also steps to a top/bottom split", () => {
  const COMPACT = { width: 360, height: 500 };
  expect([
    modeOf(COMPACT),
    modeOf({ width: 863, height: 304 }),
    modeOf(PHONE),
    modeOf({ width: 572, height: 1120 }),
    modeOf(WIDE),
  ]).toEqual(["turns", "turns", "split", "split", "side"]);
  expect(steps({ open: true, width: 1, height: 0 }, COMPACT, 2)).toEqual([
    { open: true, width: 1, height: 1 },
    { open: true, width: 1, height: 0 },
  ]);
  expect(steps({ open: true, width: 1, height: 0 }, PHONE, 3)).toEqual([
    { open: true, width: 1, height: 0.572 },
    { open: true, width: 1, height: 1 },
    { open: true, width: 1, height: 0 },
  ]);
});

test("a kept bubble is shares of the room, so the same shares give other pixels on another wide pane", () => {
  const kept = { open: true, width: 0.5, height: 0.25 };
  expect([
    pixelsOf(kept, WIDE),
    pixelsOf(kept, { width: 780, height: 500 }),
  ]).toEqual([
    { width: 574, height: 168 },
    { width: 400, height: 103 },
  ]);
});

test("the bubble is never narrower than its composer needs, nor wider than the room", () => {
  expect([
    pixelsOf({ open: true, width: 0, height: 0 }, WIDE).width,
    pixelsOf({ open: true, width: 0, height: 0 }, { width: 200, height: 400 })
      .width,
  ]).toEqual([400, 168]);
});

test("a drag on the free corner grows the bubble by the pointer's travel, up and to the left, kept as shares and held inside the room", () => {
  const from = { from: { open: true, width: 0.5, height: 0.25 }, least: 0 };
  expect([
    rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "corner")),
    draggedTo(from, WIDE, { x: -5000, y: -5000 }, "corner"),
    rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "top")),
    rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "side")),
  ]).toEqual([
    { open: true, width: 0.587, height: 0.5 },
    { open: true, width: 1, height: 1 },
    { open: true, width: 0.5, height: 0.5 },
    { open: true, width: 0.587, height: 0.25 },
  ]);
});

test("what the store holds is read as a bubble only when it is one, and anything else is nothing kept", () => {
  expect([
    keptBubbleOf({ open: true, width: 0.5, height: 0.25 }),
    keptBubbleOf({ open: false, width: 0.5, height: 0.25 }),
    keptBubbleOf({ open: true, width: 600, height: 0.25 }),
    keptBubbleOf({ open: "yes", width: 0.5, height: 0.25 }),
    keptBubbleOf(null),
    keptBubbleOf([1, 2]),
  ]).toEqual([
    { open: true, width: 0.5, height: 0.25 },
    { open: false, width: 0.5, height: 0.25 },
    null,
    null,
    null,
    null,
  ]);
});

test("with nothing kept the bubble is open at reading size only on wide panes, and folded on phones, landscape phones and portrait tablets where it would cover the board", () => {
  expect([
    firstBubbleIn({ width: 1440, height: 900 }),
    firstBubbleIn({ width: 932, height: 760 }),
    firstBubbleIn({ width: 572, height: 1120 }),
    firstBubbleIn({ width: 863, height: 304 }),
    firstBubbleIn({ width: 390, height: 844 }),
    coversPane({ ...CLOSED, open: true }, { width: 390, height: 844 }),
  ]).toEqual([
    { ...CLOSED, open: true },
    { ...CLOSED, open: true },
    CLOSED,
    CLOSED,
    CLOSED,
    true,
  ]);
});

test("the last exchange has room for the header and composer even in a short desktop pane", () => {
  const pane = { width: 680, height: 560 };
  const first = stepOf({ open: true, width: 400 / 648, height: 0 }, pane).to;
  expect(pixelsOf(first, pane).height).toBeGreaterThanOrEqual(256);
  expect(pixelsOf(stepOf(first, pane).to, pane).height).toBeGreaterThan(256);
});

test("on a moderately wide pane the step press skips a step that would change the bubble by less than 24 px", () => {
  const pane = { width: 760, height: 700 };
  const reading = { ...CLOSED, open: true };
  expect([
    pixelsOf(reading, pane),
    pixelsOf(stepOf(reading, pane).to, pane),
  ]).toEqual([
    { width: 400, height: 612 },
    { width: 485, height: 612 },
  ]);
});

test("coversPane stays true on fractional-DPR Android phone panes where rounded width is slightly below room width", () => {
  const pixel7 = { width: 388.38, height: 740.19 };
  expect(coversPane({ ...CLOSED, open: true }, pixel7)).toBe(true);
});

test("one step smaller goes down the steps the press goes up, one at a time, to the composer alone and no further, and a folded bubble has no smaller step", () => {
  const whole: Kept = { open: true, width: 1, height: 1 };
  const down = (from: Kept): readonly (Kept | null)[] => {
    const next = smallerOf(from, WIDE);
    return next === null ? [null] : [rounded(next), ...down(next)];
  };
  expect([
    down(whole),
    smallerOf({ ...whole, open: false }, WIDE),
    smallerOf({ open: true, width: 1, height: 0 }, PHONE),
  ]).toEqual([
    [
      rounded({ open: true, width: 2 / 3, height: 1 }),
      rounded({ open: true, width: 400 / 1148, height: 1 }),
      rounded({ open: true, width: 400 / 1148, height: 0.4 }),
      rounded({ open: true, width: 400 / 1148, height: 0 }),
      null,
    ],
    null,
    null,
  ]);
});
