import { expect, test } from "bun:test";

import { manualClock } from "../../../../packages/world/src/fake";
import { entrancesAt } from "../descriptions/arriving";
import { poseAt } from "../face/rappel";
import { ROOT, SPRITE } from "../face/rider";
import type { Place } from "../shell/tabs";
import {
  DRAWN_LIMIT_MS,
  openingOn,
  PATIENCE_MS,
  REVEAL_MS,
  WAITS_THERE,
  type Corner,
  type Shown,
} from "./opening";

const PHONE = { width: 390, height: 844 };

const CORNER: Corner = {
  palette: "home",
  box: () => ({
    x: 320,
    y: 770,
    width: SPRITE.width,
    height: SPRITE.height,
  }),
};

const WAITS = {
  kind: "waiting",
  waits: { words: "Waiting for Tend.", says: "I'm waiting for Tend" },
} as const;
const GARDEN = { kind: "garden" } as const;
const NOTICE = { kind: "notice" } as const;

const memory = (): Place => {
  let kept: string | null = null;
  return { read: () => kept, write: (text) => void (kept = text) };
};

const settled = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

type Window = {
  readonly still: boolean;
  readonly session: Place;
  readonly stood: Place;
  readonly alone: boolean;
};

const FIRST = (): Window => ({
  still: false,
  session: memory(),
  stood: memory(),
  alone: true,
});

const opened = async (
  window: Window,
  steady: (then: () => void) => void = (then) => then(),
  drawn: () => Promise<void> = async () => {},
) => {
  const clock = manualClock(0);
  const opening = openingOn({
    clock,
    still: () => window.still,
    stood: window.stood,
    entrances: entrancesAt(window.session, async (claim) =>
      window.alone ? claim() : false,
    ),
    drawn,
    steady,
  });
  const passes = async (ms: number) => {
    clock.advance(ms);
    await settled();
  };
  const shows = async (screen: Parameters<typeof opening.shows>[0]) => {
    const gone = opening.shows(screen);
    await settled();
    return gone;
  };
  const gardenFrom = async (gone: () => void, corner: Corner | null) => {
    gone();
    const left = opening.shows(GARDEN);
    const away = corner === null ? () => {} : opening.stands(corner);
    await settled();
    return () => {
      left();
      away();
    };
  };
  const connecting = opening.shows(WAITS);
  let room = PHONE;
  opening.opens(() => room);
  await settled();
  const resizes = (height: number): void => {
    room = { ...PHONE, height };
    opening.resized();
  };
  return { clock, opening, passes, shows, gardenFrom, connecting, resizes };
};

const open = (shown: Shown) => {
  if (shown.kind !== "opening") throw new Error("The opening is over.");
  return shown;
};

const legIn = (shown: Shown) => {
  const { tendy } = open(shown);
  if (tendy.kind !== "rope") throw new Error(`Tendy is ${tendy.kind}.`);
  return tendy;
};

const rootAt = (shown: Shown, now: number) => {
  const { leg, since } = legIn(shown);
  return poseAt(leg, now - since).root;
};

const SPOT = {
  x: 320 + SPRITE.width * ROOT.x,
  y: 770 + SPRITE.height * ROOT.y,
};

test("with quick data Tendy goes straight on to the measured corner, never back up, while the rest eases in around it", async () => {
  const { clock, opening, passes, gardenFrom, connecting } =
    await opened(FIRST());
  await passes(120);
  const before = rootAt(opening.now(), clock.monotonic());
  await gardenFrom(connecting, CORNER);
  const landing = legIn(opening.now());
  expect(landing.since).toBe(120);
  expect(rootAt(opening.now(), 120).y).toBeCloseTo(before.y);
  expect(landing.leg.poses.at(-1)!.root.x).toBeCloseTo(SPOT.x);
  expect(landing.leg.poses.at(-1)!.root.y).toBeCloseTo(SPOT.y);
  const heights = landing.leg.poses.map(({ root }) => root.y);
  expect(heights).toEqual([...heights].sort((one, two) => one - two));
  expect(open(opening.now()).cover).toEqual({ kind: "lifts", at: 120 });
  expect(opening.holds(CORNER)).toBe(true);
  await passes(landing.leg.ms + REVEAL_MS);
  expect(opening.now()).toEqual({ kind: "over" });
  expect(opening.holds(CORNER)).toBe(false);
});

test("with slow data Tendy hangs and sways, and after a while a line says what it waits for", async () => {
  const { opening, passes, gardenFrom, connecting } = await opened(FIRST());
  await passes(PATIENCE_MS - 1);
  expect(open(opening.now()).says).toBeNull();
  expect(open(opening.now()).cover).toEqual({ kind: "off" });
  await passes(1);
  expect(legIn(opening.now()).leg.loops).toBe(true);
  expect(open(opening.now()).says).toBe("I'm waiting for Tend");
  await passes(20_000);
  expect(legIn(opening.now()).leg.loops).toBe(true);
  await gardenFrom(connecting, CORNER);
  expect(open(opening.now()).says).toBeNull();
  expect(legIn(opening.now()).leg.loops).toBe(false);
});

test("a page that fails before Tendy is in sight still ends with Tendy swaying above its words", async () => {
  const { opening, passes, shows, connecting } = await opened(FIRST());
  connecting();
  await shows(NOTICE);
  await passes(PATIENCE_MS * 2);
  const { leg } = legIn(opening.now());
  expect([leg.loops, leg.poses[0]!.root.y < PHONE.height / 3]).toEqual([
    true,
    true,
  ]);
});

test("Tendy keeps coming down for as long as the garden loads, and starts to land only once the page draws steadily", async () => {
  const steady: (() => void)[] = [];
  const { clock, opening, passes, gardenFrom, connecting } = await opened(
    FIRST(),
    (then) => steady.push(then),
  );
  const { leg } = legIn(opening.now());
  const heights: number[] = [];
  for (let at = 0; at < 10; at += 1) {
    await passes(200);
    if (at === 5) await gardenFrom(connecting, CORNER);
    heights.push(rootAt(opening.now(), clock.monotonic()).y);
  }
  expect(legIn(opening.now()).leg).toBe(leg);
  expect(heights).toEqual([...heights].sort((one, two) => one - two));
  expect(new Set(heights).size).toBe(10);
  steady.forEach((then) => then());
  const landing = legIn(opening.now());
  expect(landing.since).toBe(clock.monotonic());
  expect(rootAt(opening.now(), landing.since).y).toBeCloseTo(heights.at(-1)!);
  expect(landing.leg.poses.at(-1)!.root.y).toBeCloseTo(SPOT.y);
});

test("one screen that waits giving way to the next keeps the rope and the patience", async () => {
  const { opening, passes, connecting } = await opened(FIRST());
  await passes(2_000);
  const { leg } = legIn(opening.now());
  connecting();
  opening.shows({ kind: "waiting", waits: WAITS_THERE });
  await passes(PATIENCE_MS - 2_001);
  expect(legIn(opening.now()).leg).toBe(leg);
  await passes(1);
  expect(open(opening.now()).says).toBe(WAITS_THERE.says);
});

test("a connection that fails leaves Tendy on its rope with the page readable, and the drop goes on when it comes back", async () => {
  const { opening, passes, shows, gardenFrom, connecting } =
    await opened(FIRST());
  await passes(4_000);
  connecting();
  const told = await shows(NOTICE);
  await passes(500);
  const { leg } = legIn(opening.now());
  expect([leg.loops, leg.poses[0]!.root.y < PHONE.height / 3]).toEqual([
    true,
    true,
  ]);
  expect(open(opening.now())).toMatchObject({
    says: null,
    cover: { kind: "off" },
  });
  await gardenFrom(told, CORNER);
  expect(legIn(opening.now()).leg.poses.at(-1)!.root.y).toBeCloseTo(SPOT.y);
});

test("a screen with nowhere for Tendy to stand eases in at once while Tendy goes back up", async () => {
  const { clock, opening, passes, connecting } = await opened(FIRST());
  await passes(1_000);
  connecting();
  await settled();
  expect(open(opening.now()).cover).toEqual({
    kind: "lifts",
    at: clock.monotonic(),
  });
  expect(legIn(opening.now()).leg.poses.at(-1)!.root.y).toBeLessThan(0);
  await passes(REVEAL_MS);
  expect(opening.now()).toEqual({ kind: "over" });
});

test("a garden drawn without a corner is not held back for one", async () => {
  const { opening, passes, gardenFrom, connecting } = await opened(FIRST());
  await gardenFrom(connecting, null);
  expect(open(opening.now()).cover).toEqual({ kind: "on" });
  await passes(200);
  expect(open(opening.now()).cover.kind).toBe("lifts");
  expect(legIn(opening.now()).leg.poses.at(-1)!.root.y).toBeLessThan(0);
});

test("of several gardens side by side, Tendy lands in the one nearest the bottom right", async () => {
  const { opening, passes, connecting } = await opened(FIRST());
  await passes(100);
  connecting();
  opening.shows(GARDEN);
  const left: Corner = {
    ...CORNER,
    box: () => ({ ...CORNER.box(), x: 40 }),
  };
  opening.stands(CORNER);
  opening.stands(left);
  await settled();
  expect([opening.holds(CORNER), opening.holds(left)]).toEqual([true, false]);
});

test("a key while Tendy lands ends the opening there and then, and does nothing while the garden is not there", async () => {
  const { opening, passes, gardenFrom, connecting } = await opened(FIRST());
  opening.hurry();
  expect(opening.now().kind).toBe("opening");
  await passes(100);
  await gardenFrom(connecting, CORNER);
  opening.hurry();
  expect(opening.now()).toEqual({ kind: "over" });
});

test("a reload and a second window stand Tendy in its corner without a rope", async () => {
  const first = FIRST();
  await opened(first);
  for (const window of [first, { ...FIRST(), alone: false }]) {
    const { opening, gardenFrom, passes, connecting } = await opened(window);
    expect(open(opening.now()).tendy.kind).toBe("stands");
    await gardenFrom(connecting, CORNER);
    expect(open(opening.now()).cover).toEqual({ kind: "lifts", at: 0 });
    // A ready screen should take input within the rest of a 400 ms budget
    // after the initial remote read.
    await passes(110);
    expect(opening.now()).toEqual({ kind: "over" });
  }
});

test("with reduced motion Tendy stands in the corner it stood in last, and the rest fades in around it", async () => {
  const stood = memory();
  const before = await opened({ ...FIRST(), stood });
  await before.gardenFrom(before.connecting, CORNER);
  await before.passes(2_000);
  const { opening, gardenFrom, connecting } = await opened({
    ...FIRST(),
    stood,
    still: true,
  });
  expect(open(opening.now()).tendy).toEqual({
    kind: "stands",
    box: CORNER.box(),
    leaves: false,
  });
  await gardenFrom(connecting, CORNER);
  expect(open(opening.now()).tendy).toMatchObject({ leaves: false });
  const elsewhere = await opened({ ...FIRST(), stood, still: true });
  await elsewhere.gardenFrom(elsewhere.connecting, {
    ...CORNER,
    box: () => ({ ...CORNER.box(), x: 200 }),
  });
  expect(open(elsewhere.opening.now()).tendy).toMatchObject({ leaves: true });
});

test("once over it stays over, so a line that drops and comes back draws no rope", async () => {
  const { opening, passes, shows, gardenFrom, connecting } =
    await opened(FIRST());
  const left = await gardenFrom(connecting, CORNER);
  await passes(2_000);
  left();
  await shows(WAITS);
  await passes(PATIENCE_MS);
  expect(opening.now()).toEqual({ kind: "over" });
});

test("a new window size re-hangs Tendy while it waits, and ends a landing only when the corner moved", async () => {
  const waiting = await opened(FIRST());
  await waiting.passes(PATIENCE_MS);
  waiting.opening.resized();
  expect(legIn(waiting.opening.now()).leg.loops).toBe(true);
  let x = 320;
  const landing = await opened(FIRST());
  await landing.gardenFrom(landing.connecting, {
    ...CORNER,
    box: () => ({ ...CORNER.box(), x }),
  });
  landing.opening.resized();
  expect(landing.opening.now().kind).toBe("opening");
  x = 500;
  landing.opening.resized();
  expect(landing.opening.now()).toEqual({ kind: "over" });
});

test("a window told of its size again moves Tendy nowhere, coming down, swaying or going up above an error", async () => {
  const { clock, opening, passes, shows, connecting } = await opened(FIRST());
  const staysPut = async (ms: number) => {
    await passes(ms);
    const before = rootAt(opening.now(), clock.monotonic());
    opening.resized();
    expect(rootAt(opening.now(), clock.monotonic())).toEqual(before);
  };
  await staysPut(500);
  await staysPut(PATIENCE_MS);
  connecting();
  await shows(NOTICE);
  await staysPut(250);
});

test("a window that grows shorter while Tendy comes down barely moves it, and it ends up swaying at the new height", async () => {
  const { clock, opening, passes, resizes } = await opened(FIRST());
  await passes(500);
  const before = rootAt(opening.now(), clock.monotonic());
  resizes(PHONE.height - 44);
  const after = rootAt(opening.now(), clock.monotonic());
  expect(Math.abs(after.y - before.y)).toBeLessThan(44 / 2);
  await passes(PATIENCE_MS - 500);
  const { leg } = legIn(opening.now());
  expect(leg.loops).toBe(true);
  expect(leg.poses[0]!.length).toBeCloseTo((PHONE.height - 44) * 0.6);
});

test("a corner drawn anew before it is measured is looked for again, and one that goes while Tendy lands ends the opening", async () => {
  const paints: (() => void)[] = [];
  const { opening, connecting } = await opened(FIRST(), (then) =>
    paints.push(then),
  );
  connecting();
  opening.shows(GARDEN);
  const gone = opening.stands({
    ...CORNER,
    box: () => {
      if (paints.length > 0) throw new Error("This corner is gone.");
      return CORNER.box();
    },
  });
  await settled();
  gone();
  const again = opening.stands(CORNER);
  await settled();
  paints.forEach((paint) => paint());
  expect(opening.holds(CORNER)).toBe(true);
  expect(legIn(opening.now()).leg.poses.at(-1)!.root.x).toBeCloseTo(SPOT.x);
  again();
  await settled();
  expect(opening.now()).toEqual({ kind: "over" });
});

test("a corner that takes the place of the one Tendy drops to is judged once it is steady: at the same spot in the end, the drop goes on, and elsewhere the opening ends", async () => {
  const handedOver = async (settlesAt: number) => {
    const paints: (() => void)[] = [];
    const at = await opened(FIRST(), (then) => paints.push(then));
    const steadies = () => paints.splice(0).forEach((paint) => paint());
    at.connecting();
    at.opening.shows(GARDEN);
    const goes = at.opening.stands(CORNER);
    await settled();
    steadies();
    await at.passes(100);
    const drop = legIn(at.opening.now());
    let y = CORNER.box().y + 27;
    const next: Corner = { ...CORNER, box: () => ({ ...CORNER.box(), y }) };
    goes();
    at.opening.stands(next);
    await settled();
    expect(at.opening.holds(next)).toBe(true);
    y = settlesAt;
    steadies();
    return { ...at, drop, next };
  };
  const same = await handedOver(CORNER.box().y);
  expect(legIn(same.opening.now())).toBe(same.drop);
  expect(same.opening.holds(same.next)).toBe(true);
  await same.passes(520 + REVEAL_MS);
  expect(same.opening.now()).toEqual({ kind: "over" });
  const elsewhere = await handedOver(CORNER.box().y + 27);
  expect(elsewhere.opening.now()).toEqual({ kind: "over" });
});

test("drawings that never come leave the page its own words after a second, instead of an empty window", async () => {
  const { opening, passes } = await opened(
    FIRST(),
    (then) => then(),
    () => new Promise(() => {}),
  );
  await passes(DRAWN_LIMIT_MS - 1);
  expect(opening.now().kind).toBe("opening");
  await passes(1);
  expect(opening.now()).toEqual({ kind: "over" });
});

test("a corner that goes before it is measured, with none in its place, sends Tendy back up", async () => {
  const paints: (() => void)[] = [];
  const { opening, connecting, passes } = await opened(FIRST(), (then) =>
    paints.push(then),
  );
  connecting();
  opening.shows(GARDEN);
  let there = true;
  const gone = opening.stands({
    ...CORNER,
    box: () => {
      if (!there) throw new Error("This corner is gone.");
      return CORNER.box();
    },
  });
  await settled();
  there = false;
  gone();
  await settled();
  paints.forEach((paint) => paint());
  opening.resized();
  expect(open(opening.now()).corner).toBeNull();
  await passes(200);
  expect(legIn(opening.now()).leg.poses.at(-1)!.root.y).toBeLessThan(0);
});

test("a press that ends the opening is kept from the page until it clicks, is cancelled, or never comes to a click", async () => {
  for (const ends of ["click", "cancel", "nothing"] as const) {
    const { opening, passes, gardenFrom, connecting } = await opened(FIRST());
    await gardenFrom(connecting, CORNER);
    opening.press();
    expect(opening.now()).toEqual({ kind: "shielding" });
    expect(opening.holds(CORNER)).toBe(false);
    await passes(5_000);
    expect(opening.now()).toEqual({ kind: "shielding" });
    if (ends !== "cancel") opening.lift();
    if (ends === "nothing") await passes(400);
    else opening.release();
    expect(opening.now()).toEqual({ kind: "over" });
  }
});

test("a finger already down when the drop ends by itself is kept from the page too, and one that lifted long ago is not", async () => {
  const held = await opened(FIRST());
  held.opening.press();
  await held.gardenFrom(held.connecting, CORNER);
  await held.passes(2_000);
  expect(held.opening.now()).toEqual({ kind: "shielding" });
  held.opening.release();
  expect(held.opening.now()).toEqual({ kind: "over" });
  const lifted = await opened(FIRST());
  lifted.opening.press();
  lifted.opening.lift();
  await lifted.passes(400);
  await lifted.gardenFrom(lifted.connecting, CORNER);
  await lifted.passes(2_000);
  expect(lifted.opening.now()).toEqual({ kind: "over" });
});
