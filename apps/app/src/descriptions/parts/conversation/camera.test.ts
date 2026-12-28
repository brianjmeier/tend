import { expect, test } from "bun:test";

import { TendyId } from "../../../../../../packages/protocol/src/index";

import {
  cameraOf,
  cameraKey,
  reachOf,
  COLUMN_PX,
  firstCamera,
  keptOf,
  pinchCamera,
  readCamera,
  showsAny,
  wheelCamera,
  wheelPixels,
  WHEEL_LINE_PX,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_SIZES,
  zoomStepOf,
  type Camera,
  type Kept,
} from "./camera";
import type { Size } from "../../../kit/measure";
import { writeKept } from "../../../composer/stash";

const placeOf = (held: { text: string | null }) => ({
  read: () => held.text,
  write: (text: string) => void (held.text = text),
});

const PANE: Size = { width: 800, height: 600 };

const AWAY: Camera = { x: 24, y: 24, scale: 0.5 };

test("the wheel pans; ⌘-wheel zooms about the cursor, a few notches doubling it, within 0.1–10", () => {
  const at = { x: 100, y: 100 };
  expect(
    wheelCamera(
      { x: 0, y: 0, scale: 1 },
      { deltaX: 10, deltaY: 20, zoom: false, at },
    ),
  ).toEqual({ x: -10, y: -20, scale: 1 });
  const once = wheelCamera(
    { x: 0, y: 0, scale: 1 },
    { deltaX: 0, deltaY: -100, zoom: true, at },
  );
  expect(once.scale).toBeCloseTo(1.2, 10);
  expect((at.x - once.x) / once.scale).toBeCloseTo(100, 8);
  const four = [1, 2, 3, 4].reduce(
    (camera) =>
      wheelCamera(camera, { deltaX: 0, deltaY: -100, zoom: true, at }),
    { x: 0, y: 0, scale: 1 },
  );
  expect(four.scale).toBeGreaterThan(2);
  expect(
    wheelCamera(
      { x: 0, y: 0, scale: 9.9 },
      { deltaX: 0, deltaY: -1000, zoom: true, at },
    ).scale,
  ).toBe(ZOOM_MAX);
  expect(
    wheelCamera(
      { x: 0, y: 0, scale: 0.11 },
      { deltaX: 0, deltaY: 1000, zoom: true, at },
    ).scale,
  ).toBe(ZOOM_MIN);
});

test("a wheel's lines and pages are pixels before the canvas moves by them", () => {
  expect(wheelPixels({ deltaX: 3, deltaY: -40, deltaMode: 0 }, 600)).toEqual({
    x: 3,
    y: -40,
  });
  expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 600)).toEqual({
    x: 0,
    y: 3 * WHEEL_LINE_PX,
  });
  expect(wheelPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 600)).toEqual({
    x: 0,
    y: 600,
  });
});

test("two fingers moving apart zoom about their middle, and moving together pan", () => {
  const from = {
    camera: { x: 0, y: 0, scale: 1 },
    a: { x: 100, y: 100 },
    b: { x: 200, y: 100 },
  };
  const wider = pinchCamera(from, { x: 50, y: 100 }, { x: 250, y: 100 });
  expect([wider.scale, (150 - wider.x) / wider.scale]).toEqual([2, 150]);
  expect(pinchCamera(from, { x: 110, y: 120 }, { x: 210, y: 120 })).toEqual({
    x: 10,
    y: 20,
    scale: 1,
  });
});

test("a canvas opens at 100 % in the middle of the pane, from the top, or at the content's width when it is wider than the pane", () => {
  expect(firstCamera(reachOf({ width: 600, height: 900 }, []), PANE)).toEqual({
    x: 100,
    y: 24,
    scale: 1,
  });
  const narrow = firstCamera(reachOf({ width: 600, height: 900 }, []), {
    width: 380,
    height: 700,
  });
  expect([narrow.scale, narrow.x, narrow.y]).toEqual([
    (380 - 48) / 600,
    24,
    24,
  ]);
});

test("what is kept at a chosen zoom is the content's point at the pane's top left in shares of the column's 720 px measure, the zoom as the scale itself, and the pane's width", () => {
  const camera = { x: 24 - 360 * 1.5, y: 24 - 900 * 1.5, scale: 1.5 };
  const kept = keptOf(camera, PANE, AWAY);
  expect(kept.across).toBeCloseTo(360 / COLUMN_PX, 10);
  expect(kept.down).toBeCloseTo(900 / COLUMN_PX, 10);
  expect([kept.zoom, kept.width]).toEqual([1.5, PANE.width]);
  const back = cameraOf(kept, PANE, AWAY);
  expect(
    [back.x, back.y, back.scale].map((one) => Math.round(one * 1e6) / 1e6),
  ).toEqual([camera.x, camera.y, camera.scale]);
});

test("kept where the column fits, on any pane the column fits in the same point stays at the top left at the same percent, and on a pane narrower than the column the same share of the column stays visible", () => {
  const kept: Kept = { across: 0.25, down: 0.6, zoom: 2, width: 1440 };
  const shareShown = (camera: Camera, pane: Size) =>
    pane.width / (COLUMN_PX * camera.scale);
  const [big, middle, column, phone] = [
    { width: 1600, height: 1000 },
    { width: 1024, height: 700 },
    { width: COLUMN_PX, height: 700 },
    { width: 360, height: 700 },
  ];
  const [onBig, onMiddle, onColumn, onPhone] = [
    cameraOf(kept, big, AWAY),
    cameraOf(kept, middle, AWAY),
    cameraOf(kept, column, AWAY),
    cameraOf(kept, phone, AWAY),
  ];
  const topLeft = (camera: Camera) => [
    (24 - camera.x) / camera.scale / COLUMN_PX,
    (24 - camera.y) / camera.scale / COLUMN_PX,
  ];
  expect([onBig.scale, onMiddle.scale, onColumn.scale, onPhone.scale]).toEqual([
    2, 2, 2, 1,
  ]);
  expect(shareShown(onPhone, phone)).toBeCloseTo(
    shareShown(onColumn, column),
    10,
  );
  expect(
    [onBig, onMiddle, onColumn, onPhone]
      .flatMap(topLeft)
      .map((one) => Math.round(one * 1e6) / 1e6),
  ).toEqual([0.25, 0.6, 0.25, 0.6, 0.25, 0.6, 0.25, 0.6]);
});

test("a camera kept at 100 % on a wide pane opens at 100 % on any pane the column fits in", () => {
  const kept = keptOf(
    { x: 24, y: 24, scale: 1 },
    { width: 1440, height: 900 },
    AWAY,
  );
  expect([
    cameraOf(kept, { width: 1024, height: 700 }, AWAY).scale,
    cameraOf(kept, { width: 720, height: 700 }, AWAY).scale,
    cameraOf(kept, { width: 390, height: 700 }, AWAY).scale,
  ]).toEqual([1, 1, 390 / 720]);
});

test("Back to 100 % on a pane narrower than the column opens at 100 % there again and on any wider pane, and scales down only on a narrower one", () => {
  const kept = keptOf(
    { x: 24, y: 24, scale: 1 },
    { width: 466, height: 800 },
    AWAY,
  );
  expect(
    [466, 720, 1186, 360].map(
      (width) => cameraOf(kept, { width, height: 800 }, AWAY).scale,
    ),
  ).toEqual([1, 1, 1, 360 / 466]);
});

test("a camera that shows none of the content is told apart from one that shows some", () => {
  const extent = reachOf({ width: 720, height: 900 }, []);
  expect(showsAny({ x: 24, y: 24, scale: 1 }, extent, PANE)).toBe(true);
  expect(showsAny({ x: -5000, y: 24, scale: 1 }, extent, PANE)).toBe(false);
  expect(showsAny({ x: 24, y: 700, scale: 1 }, extent, PANE)).toBe(false);
  expect(
    showsAny(
      cameraOf(
        { across: 4, down: 0.5, zoom: 1, width: PANE.width },
        PANE,
        AWAY,
      ),
      extent,
      PANE,
    ),
  ).toBe(false);
});

test("a kept camera is read back as shares, and anything else kept there reads as nothing kept", () => {
  const held = { text: null as string | null };
  writeKept(placeOf(held), { across: 0.5, down: 0.25, zoom: 1.2, width: 1440 });
  expect([JSON.parse(held.text!), readCamera(placeOf(held))]).toEqual([
    { across: 0.5, down: 0.25, zoom: 1.2, width: 1440 },
    { across: 0.5, down: 0.25, zoom: 1.2, width: 1440 },
  ]);
  for (const text of [
    null,
    "not json",
    "[]",
    '{"across":0.5,"down":0.2}',
    '{"across":0.5,"down":0.2,"zoom":1}',
    '{"across":0.5,"down":0.2,"zoom":0,"width":1440}',
    '{"x":10,"y":20,"scale":1}',
  ])
    expect(readCamera(placeOf({ text }))).toBeNull();
  expect(
    readCamera({
      read: () => {
        throw new Error("storage is off");
      },
      write: () => {},
    }),
  ).toBeNull();
});

test("each garden keeps its camera under its own key", () => {
  expect(cameraKey(TendyId.spelled("t-moss"))).toBe(
    "tend.canvas.camera.t-moss",
  );
});

test("what the canvas fits reaches the farthest card, even one wider than the board column, so Fit shows a wide card whole", () => {
  const column = { width: 680, height: 900 };
  expect([
    reachOf(column, []),
    reachOf(column, [{ x: 0, y: 0, width: 600, height: 300 }]),
    reachOf(column, [{ x: 0, y: 40, width: 1100, height: 1200 }]),
  ]).toMatchObject([
    { x: 0, y: 0, ...column },
    { x: 0, y: 0, ...column },
    { x: 0, y: 0, width: 1100, height: 1240 },
  ]);
  expect(
    firstCamera(reachOf(column, [{ x: 0, y: 40, width: 1100, height: 1200 }]), {
      width: 900,
      height: 700,
    }).scale,
  ).toBe((900 - 48) / 1100);
});

test("a card left of and above where the board starts is content like any other: Fit opens on it, and a camera on it alone shows some of the content", () => {
  const extent = reachOf({ width: 720, height: 900 }, [
    { x: -400, y: -300, width: 200, height: 100 },
  ]);
  expect([
    extent,
    firstCamera(extent, { width: 1168, height: 700 }),
    showsAny({ x: 1100, y: 800, scale: 1 }, extent, PANE),
  ]).toMatchObject([
    { x: -400, y: -300, width: 1120, height: 1200 },
    { x: 24 + 400, y: 24 + 300, scale: 1 },
    true,
  ]);
});

test("the space between two cards far apart shows none of the content, so a board left there opens at Fit", () => {
  const reach = reachOf({ width: 720, height: 900 }, [
    { x: -300, y: -3000, width: 400, height: 200 },
  ]);
  expect([
    showsAny({ x: 24, y: 1500, scale: 1 }, reach, PANE),
    showsAny({ x: 24, y: 3024, scale: 1 }, reach, PANE),
    showsAny({ x: 24, y: 24, scale: 1 }, reach, PANE),
  ]).toEqual([false, true, true]);
});

test("Fit always shows a card: where the smallest zoom leaves the corner of the board empty, it opens on the board's column, or on a card when the column holds nothing", () => {
  const phone = { width: 411, height: 600 };
  const far = { x: -3000, y: 3000, width: 400, height: 200 };
  const near = { x: 600, y: 0, width: 400, height: 200 };
  const column = reachOf({ width: 363, height: 900 }, [far]);
  const placed = reachOf({ width: 363, height: 0 }, [near, far]);
  expect([firstCamera(column, phone), firstCamera(placed, phone)]).toEqual([
    { x: 160, y: 24, scale: 0.25 },
    { x: 156 - 600 * 0.25, y: 24, scale: 0.25 },
  ]);
});

test("Fit goes no smaller than the smallest size a zoom press reaches, so after a Fit the zoom-out press says it is at the end and zoom-in steps up from there", () => {
  const fitted = firstCamera(reachOf({ width: 1234, height: 400 }, []), {
    width: 330,
    height: 700,
  });
  expect([
    fitted.scale,
    zoomStepOf(fitted, "out"),
    zoomStepOf(fitted, "in"),
  ]).toEqual([
    ZOOM_SIZES[0] / 100,
    { kind: "end", percent: ZOOM_SIZES[0] },
    { kind: "to", percent: ZOOM_SIZES[1] },
  ]);
});

test("a camera kept at its fit keeps the fit, not the scale it had, and opens at whatever fit the pane gives next time; a zoom unlike the fit is kept as itself", () => {
  const fitted = { x: 24, y: 24 - 300 * 0.4, scale: 0.4 };
  const kept = keptOf(fitted, PANE, { ...fitted, y: 24 });
  const chosen = keptOf({ ...fitted, scale: 0.7 }, PANE, fitted);
  const now = { x: 24, y: 24, scale: 1 };
  expect([
    kept.zoom,
    cameraOf(kept, PANE, now).scale,
    Math.round((24 - cameraOf(kept, PANE, now).y) * 1e6) / 1e6,
    chosen.zoom,
    cameraOf(chosen, PANE, now).scale,
  ]).toEqual(["fitted", 1, 300, 0.7, 0.7]);
});

test("Fit centres what is on the board, cards left of its start and all, and a board holding only placed cards centres on those", () => {
  const wide = { x: -200, y: 60, width: 1120, height: 300 };
  const spread = firstCamera(reachOf({ width: 720, height: 900 }, [wide]), {
    width: 1400,
    height: 700,
  });
  const alone = firstCamera(
    reachOf({ width: 720, height: 0 }, [
      { x: 900, y: 0, width: 400, height: 200 },
    ]),
    PANE,
  );
  expect([spread, alone]).toEqual([
    { x: (1400 - 1120) / 2 + 200, y: 24, scale: 1 },
    { x: 200 - 900, y: 24, scale: 1 },
  ]);
});

test("a board left at its fit opens centred on a pane of any width, and one panned from there keeps how far it was panned", () => {
  const reach = reachOf({ width: 600, height: 900 }, []);
  const other: Size = { width: 1400, height: 700 };
  const [fit, there] = [firstCamera(reach, PANE), firstCamera(reach, other)];
  const left = keptOf(fit, PANE, fit);
  const panned = keptOf({ ...fit, x: fit.x - 72 }, PANE, fit);
  expect([
    cameraOf(left, other, there).x,
    Math.round(cameraOf(panned, other, there).x),
  ]).toEqual([400, 400 - 72]);
});

test("a view Tend 0.0.x kept at its fit opens where it was scrolled to, centred; one with cards left of or above the board's start, or panned sideways, opens at Fit", () => {
  const old = (across: number, down: number) =>
    readCamera(
      placeOf({
        text: JSON.stringify({ across, down, zoom: "fit", width: 1440 }),
      }),
    );
  expect([
    old(0, 0.5),
    old(-900 / COLUMN_PX, 0),
    old(0, -1),
    old(0.3, 0),
  ]).toEqual([
    { across: 0, down: 0.5, zoom: "fitted", width: 1440 },
    null,
    null,
    null,
  ]);
});
