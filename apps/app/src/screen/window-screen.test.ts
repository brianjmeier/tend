import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import { LIGHTS } from "./lights";
import { screensOf } from "./screen";
import { UNLIT, windowScreenOf, type FullScreen } from "./window-screen";

type Told = FullScreen & { readonly say: (full: boolean) => void };

const shellWord = (): Told => {
  const heard = new Set<(full: boolean) => void>();
  return {
    watch: (told) => {
      heard.add(told);
      return () => heard.delete(told);
    },
    say: (full) => heard.forEach((told) => told(full)),
  };
};

const windowSized = (outer: {
  readonly width: number;
  readonly height: number;
}): globalThis.Window => {
  const made = new Window({
    url: "http://localhost",
    width: 1280,
    height: 820,
  });
  Object.defineProperty(made, "outerWidth", {
    configurable: true,
    get: () => outer.width,
  });
  Object.defineProperty(made, "outerHeight", {
    configurable: true,
    get: () => outer.height,
  });
  return made as unknown as globalThis.Window;
};

const roomOf = (root: HTMLElement): readonly string[] => [
  root.style.getPropertyValue("--lights-across"),
  root.style.getPropertyValue("--lights-down"),
];

const KEPT = [`${LIGHTS.clear}px`, `${LIGHTS.middle * 2}px`];

describe("the stoplights' room in a titled desktop window", () => {
  test("a window that reports nothing for its outer sizes still keeps the whole room, never none and never an endless one", () => {
    for (const outer of [
      { width: 0, height: 0 },
      { width: 1280, height: 848 },
      { width: 99999, height: 99999 },
    ]) {
      const view = windowSized(outer);
      const root = view.document.createElement("div") as unknown as HTMLElement;
      screensOf(windowScreenOf(view, { kind: "lit", full: shellWord() }), root);
      expect(roomOf(root)).toEqual(KEPT);
    }
  });

  test("full screen is what the shell says: the room is kept until it speaks, goes when it says full screen and comes back when it says the window is back", () => {
    const view = windowSized({ width: 0, height: 0 });
    const root = view.document.createElement("div") as unknown as HTMLElement;
    const shell = shellWord();
    screensOf(windowScreenOf(view, { kind: "lit", full: shell }), root);
    expect(roomOf(root)).toEqual(KEPT);
    shell.say(true);
    expect(roomOf(root)).toEqual(["", ""]);
    shell.say(false);
    expect(roomOf(root)).toEqual(KEPT);
  });

  test("a window with no stoplights keeps no room", () => {
    const view = windowSized({ width: 0, height: 0 });
    const root = view.document.createElement("div") as unknown as HTMLElement;
    screensOf(windowScreenOf(view, UNLIT), root);
    expect(roomOf(root)).toEqual(["", ""]);
  });
});

const touchWindow = (
  device: number,
  unmarked: number,
  root: HTMLElement,
): globalThis.Window => {
  const made = new Window({
    url: "http://localhost",
    width: device,
    height: 844,
  });
  const marked = (): boolean =>
    root.dataset.phone !== undefined || root.dataset.tablet !== undefined;
  Object.defineProperty(made, "innerWidth", {
    configurable: true,
    get: () => (marked() ? device : Math.max(device, unmarked)),
  });
  Object.defineProperty(made, "matchMedia", {
    configurable: true,
    value: () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
  Object.defineProperty(made.document, "readyState", {
    configurable: true,
    get: () => "complete",
  });
  return made as unknown as globalThis.Window;
};

describe("the first reading of a touch screen", () => {
  test("a phone 390 wide is a phone on its first drawing, though the page stood 720 wide until its root was marked, with no resize and no load to come", () => {
    const root = document.createElement("div");
    const screens = screensOf(
      windowScreenOf(touchWindow(390, 720, root), UNLIT),
      root,
    );
    expect(screens.now()).toEqual({ kind: "phone", layout: "one" });
    expect({ phone: root.dataset.phone, tablet: root.dataset.tablet }).toEqual({
      phone: "",
      tablet: undefined,
    });
  });

  test("a tablet 820 wide opens as the tablet it is by the same path", () => {
    const root = document.createElement("div");
    const screens = screensOf(
      windowScreenOf(touchWindow(820, 720, root), UNLIT),
      root,
    );
    expect(screens.now()).toEqual({ kind: "tablet", layout: "one" });
    expect({ phone: root.dataset.phone, tablet: root.dataset.tablet }).toEqual({
      phone: undefined,
      tablet: "",
    });
  });
});
