import "../test-support/dom";

import { createElement, useLayoutEffect, useRef, useState } from "react";
import { render } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";

import {
  browserScroll,
  browserVisibility,
  curveOf,
  millisecondsOf,
  onceSteady,
  roomOnScreen,
} from "./browser-window";
import type { Seen } from "./transcript/visibility";

const shownAs = (state: DocumentVisibilityState): void =>
  void Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });

test("what waits for steady frames starts after two frames came on time, not in the middle of a page that is still drawing", () => {
  const asked: FrameRequestCallback[] = [];
  const real = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (then) => asked.push(then);
  try {
    let starts = 0;
    onceSteady(() => (starts += 1));
    const startsAfter = [0, 16, 200, 216, 232, 248].map((now) => {
      asked.shift()?.(now);
      return starts;
    });
    expect(startsAfter).toEqual([0, 0, 0, 0, 1, 1]);
  } finally {
    globalThis.requestAnimationFrame = real;
  }
});

test("a pane uses its own screen height even when the host of the layout test is shorter", () => {
  const pane = document.createElement("div");
  pane.style.overflowY = "auto";
  Object.defineProperty(pane, "clientHeight", { value: 860 });
  const canvas = document.createElement("div");
  pane.append(canvas);
  document.body.append(pane);
  const rooms: (number | null)[] = [];
  try {
    for (const height of [681, 900]) {
      const stop = roomOnScreen(() => height)(canvas, (room) =>
        rooms.push(room),
      );
      stop();
    }
    expect(rooms).toEqual([681, 860]);
  } finally {
    pane.remove();
  }
});

test("a board has the room that is left once what stands above it took its place, before the page is painted", async () => {
  const pane = document.createElement("div");
  pane.style.overflowY = "auto";
  Object.defineProperty(pane, "clientHeight", { value: 860 });
  document.body.append(pane);
  let top = 66;
  let told = 0;
  const Board = () => {
    const at = useRef<HTMLDivElement | null>(null);
    const [room, setRoom] = useState<number | null>(null);
    useLayoutEffect(() => {
      at.current!.getBoundingClientRect = () => new DOMRect(0, top, 0, 0);
      return roomOnScreen(() => 900)(at.current!, (next) => {
        told += 1;
        setRoom(next);
      });
    }, []);
    return createElement("div", { ref: at }, room);
  };
  const draws = () =>
    render(createElement(Board), {
      container: pane.appendChild(document.createElement("div")),
    });
  const { unmount } = draws();
  expect(pane.textContent).toBe("794");
  top = 56;
  await Promise.resolve();
  expect(pane.textContent).toBe("804");
  unmount();
  draws().unmount();
  told = 0;
  await Promise.resolve();
  expect(told).toBe(0);
  pane.remove();
});

afterEach(() => shownAs("visible"));

test("the window's visibility tells a new watcher how the window is at once, then each change", () => {
  shownAs("hidden");
  const heard: Seen[] = [];
  const stop = browserVisibility.watch((seen) => heard.push(seen));
  shownAs("visible");
  document.dispatchEvent(new window.Event("visibilitychange"));
  stop();
  document.dispatchEvent(new window.Event("visibilitychange"));
  expect(heard).toEqual(["hidden", "shown"]);
});

test("a duration token reads the same however the built sheet writes it", () => {
  expect(
    ["200ms", " 200ms", ".2s", "0.2s", "0s", "0ms"].map(millisecondsOf),
  ).toEqual([200, 200, 200, 200, 0, 0]);
});

test("a curve token reads as the curve it writes: it starts at 0, ends at 1, and an ease-out is most of the way there at half time", () => {
  const easeOut = curveOf("cubic-bezier(0.23, 1, 0.32, 1)");
  const even = curveOf("cubic-bezier(0, 0, 1, 1)");
  expect([
    easeOut(0),
    easeOut(1),
    easeOut(0.5) > 0.9,
    Math.round(even(0.3) * 100) / 100,
  ]).toEqual([0, 1, true, 0.3]);
});

test("an element no class of this window made, as a page's frame holds, is placed by its own offsets", () => {
  const body = document.createElement("div");
  const section = document.createElement("section");
  const risks = document.createElement("div");
  body.append(section);
  section.append(risks);
  Object.defineProperties(section, {
    offsetParent: { value: body },
    offsetTop: { value: 860 },
    offsetLeft: { value: 8 },
  });
  Object.defineProperties(risks, {
    offsetParent: { value: section },
    offsetTop: { value: 40 },
    offsetLeft: { value: 16 },
    offsetWidth: { value: 600 },
    offsetHeight: { value: 120 },
  });
  expect(browserScroll.box(risks, body)).toEqual({
    x: 24,
    y: 900,
    width: 600,
    height: 120,
  });
});

test("revealing a settings section scrolls its pane without moving the page around an embedded demo", () => {
  const pane = document.createElement("div");
  const section = document.createElement("section");
  pane.style.overflowY = "auto";
  section.style.scrollMarginTop = "24px";
  Object.defineProperties(pane, {
    clientHeight: { value: 300 },
    scrollHeight: { value: 1000 },
  });
  pane.getBoundingClientRect = () => new window.DOMRect(0, 100, 600, 300);
  section.getBoundingClientRect = () => new window.DOMRect(0, 550, 600, 200);
  pane.append(section);
  document.body.append(pane);
  try {
    pane.scrollTop = 50;
    browserScroll.reveal(section, "jump");
    expect(pane.scrollTop).toBe(476);
  } finally {
    pane.remove();
  }
});

test("the garden tree moves its own scroll pane just far enough to show the selected row", () => {
  const pane = document.createElement("div");
  const row = document.createElement("div");
  pane.style.overflowY = "auto";
  pane.getBoundingClientRect = () => new window.DOMRect(0, 120, 220, 300);
  pane.append(row);
  document.body.append(pane);
  try {
    pane.scrollTop = 90;
    const revealAt = (top: number) => {
      row.getBoundingClientRect = () => new window.DOMRect(0, top, 220, 40);
      browserScroll.reveal(row, "nearest");
      return pane.scrollTop;
    };
    expect([revealAt(160), revealAt(400), revealAt(110)]).toEqual([
      90, 110, 100,
    ]);
  } finally {
    pane.remove();
  }
});

test("a node's box on the board includes the drawing's local scale, while layout measures the full node", () => {
  const board = document.createElement("div");
  const drawing = document.createElement("div");
  const node = document.createElement("div");
  board.append(drawing);
  drawing.append(node);
  drawing.dataset.drawingScale = "0.5";
  Object.defineProperties(drawing, {
    offsetParent: { value: board },
    offsetLeft: { value: 10 },
    offsetTop: { value: 30 },
  });
  Object.defineProperties(node, {
    offsetParent: { value: drawing },
    offsetLeft: { value: 160 },
    offsetTop: { value: 200 },
    offsetWidth: { value: 120 },
    offsetHeight: { value: 40 },
  });
  expect(browserScroll.place(node)).toEqual({ width: 120, height: 40 });
  expect(browserScroll.box(node, board)).toEqual({
    x: 90,
    y: 130,
    width: 60,
    height: 20,
  });
  expect(browserScroll.box(node, drawing)).toEqual({
    x: 160,
    y: 200,
    width: 120,
    height: 40,
  });
});

test("a long transcript measures the anchor and visible rows without reading every entry", () => {
  const log = document.createElement("div");
  log.getBoundingClientRect = () => new window.DOMRect(0, 100, 600, 80);
  let reads = 0;
  let top = 0;
  let offset = 0;
  for (let n = 0; n < 400; n++) {
    const entry = document.createElement("div");
    entry.dataset.entryKey = String(n);
    entry.dataset.entryLast = String(n);
    const height = n % 2 === 0 ? 20 : 60;
    const y = top;
    top += height;
    entry.getBoundingClientRect = () => {
      reads += 1;
      return new window.DOMRect(0, 100 + y - offset, 600, height);
    };
    log.append(entry);
  }
  offset = 12005;
  expect(browserScroll.viewport(log)).toEqual({
    anchor: { row: 300, offset: -5 },
    seen: [300, 301, 302],
  });
  expect(reads).toBeLessThan(40);
  offset = 12020;
  expect(browserScroll.viewport(log)).toEqual({
    anchor: { row: 301, offset: 0 },
    seen: [301, 302],
  });
  offset = top;
  expect(browserScroll.viewport(log)).toEqual({ anchor: null, seen: [] });
});

test("a fork with no messages of its own holds its join as older pages arrive", () => {
  const log = document.createElement("div");
  log.getBoundingClientRect = () => new window.DOMRect(0, 100, 600, 300);
  const join = document.createElement("p");
  join.dataset.aboveLine = "fork";
  let top = 640;
  join.getBoundingClientRect = () => new window.DOMRect(0, top, 600, 20);
  log.append(join);
  const { anchor, seen } = browserScroll.viewport(log);
  expect({ anchor, seen }).toEqual({
    anchor: { row: "fork", offset: 540 },
    seen: [],
  });
  top += 300;
  expect(browserScroll.hold(log, anchor!)).toBe(true);
  expect(log.scrollTop).toBe(300);
});
