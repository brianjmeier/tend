import { describe, expect, test } from "bun:test";

import {
  controlledWindow,
  MAC,
  PHONE,
  PHONE_BEFORE_LOAD,
  TABLET_LANDSCAPE,
  TABLET_PORTRAIT,
} from "../../test-support/screens";
import { LIGHTS_SHOWN, NO_LIGHTS, screensOf } from "./screen";

const controlled = controlledWindow;

const rootOf = (): HTMLElement => document.createElement("div");

const marks = (root: HTMLElement) => ({
  phone: root.dataset.phone,
  tablet: root.dataset.tablet,
});

const writesTo = (root: HTMLElement): (() => readonly (string | null)[]) => {
  const observer = new MutationObserver(() => {});
  observer.observe(root, { attributes: true });
  return () => observer.takeRecords().map((record) => record.attributeName);
};

describe("the kind of screen", () => {
  test("a Mac's window is the desktop and keeps its panes, whatever its width", () => {
    for (const width of [1440, 900, 640]) {
      const root = rootOf();
      const screens = screensOf(controlled({ ...MAC, width }).window, root);
      expect(screens.now()).toEqual({ kind: "desktop", layout: "panes" });
      expect(marks(root)).toEqual({ phone: undefined, tablet: undefined });
    }
  });

  test("a phone held upright is a phone, shown one pane at a time, and its root says so", () => {
    const root = rootOf();
    const screens = screensOf(controlled(PHONE).window, root);
    expect(screens.now()).toEqual({ kind: "phone", layout: "one" });
    expect(marks(root)).toEqual({ phone: "", tablet: undefined });
  });

  test("a phone turned on its side stays a phone instead of switching to tablet", () => {
    const root = rootOf();
    const landscapePhone = {
      ...PHONE,
      width: 863,
      height: 390,
      seen: { height: 390, top: 0 },
    };
    expect(screensOf(controlled(landscapePhone).window, root).now()).toEqual({
      kind: "phone",
      layout: "one",
    });
    expect(marks(root)).toEqual({ phone: "", tablet: undefined });
  });

  test("a tablet upright or on its side uses the permanent sidebar beside one full-width pane", () => {
    const portrait = rootOf();
    expect(
      screensOf(controlled(TABLET_PORTRAIT).window, portrait).now(),
    ).toEqual({ kind: "tablet", layout: "one" });
    expect(marks(portrait)).toEqual({ phone: undefined, tablet: "" });
    const landscape = rootOf();
    expect(
      screensOf(controlled(TABLET_LANDSCAPE).window, landscape).now(),
    ).toEqual({ kind: "tablet", layout: "one" });
    expect(marks(landscape)).toEqual({ phone: undefined, tablet: "" });
  });

  test("when the window changes, the marks follow and whoever watches hears once per change of screen", () => {
    const held = controlled(TABLET_PORTRAIT);
    const root = rootOf();
    const screens = screensOf(held.window, root);
    const heard: string[] = [];
    const stop = screens.watch(() =>
      heard.push(screens.now()?.kind ?? "unknown"),
    );
    held.measured = TABLET_LANDSCAPE;
    held.changed();
    held.changed();
    held.measured = PHONE;
    held.changed();
    expect(heard).toEqual(["phone"]);
    expect(marks(root)).toEqual({ phone: "", tablet: undefined });
    stop();
    held.measured = MAC;
    held.changed();
    expect(heard).toEqual(["phone"]);
    expect(marks(root)).toEqual({ phone: undefined, tablet: undefined });
  });

  test("the same screen is the same answer, so a reader that compares answers is not told of a change that was not", () => {
    const held = controlled(PHONE);
    const screens = screensOf(held.window, rootOf());
    const first = screens.now();
    held.measured = { ...PHONE, seen: { height: 500, top: 0 } };
    held.changed();
    expect(screens.now()).toBe(first);
  });

  test("stopping lets go of the window and takes the marks off the root", () => {
    const held = controlled(PHONE);
    const root = rootOf();
    const screens = screensOf(held.window, root);
    expect(held.listening()).toBe(1);
    screens.stop();
    expect(held.listening()).toBe(0);
    expect(marks(root)).toEqual({ phone: undefined, tablet: undefined });
    expect(root.style.getPropertyValue("--screen-height")).toBe("");
  });
});

describe("before the page has loaded", () => {
  test("the screen is not known yet, so there is nothing to start from, though the page is already marked as it measures", () => {
    const held = controlled(PHONE_BEFORE_LOAD);
    const root = rootOf();
    const screens = screensOf(held.window, root);
    expect(screens.now()).toBeNull();
    expect(marks(root)).toEqual({ phone: undefined, tablet: "" });
  });

  test("once it has loaded, the screen is known and whoever watches hears it once", () => {
    const held = controlled(PHONE_BEFORE_LOAD);
    const root = rootOf();
    const screens = screensOf(held.window, root);
    const heard: unknown[] = [];
    screens.watch(() => heard.push(screens.now()));
    held.measured = PHONE;
    held.changed();
    held.changed();
    expect(heard).toEqual([{ kind: "phone", layout: "one" }]);
    expect(marks(root)).toEqual({ phone: "", tablet: undefined });
  });
});

describe("the part of the screen the page may use", () => {
  test("on a touch screen the page is as tall as what is seen, from where it is seen", () => {
    const held = controlled(PHONE);
    const root = rootOf();
    screensOf(held.window, root);
    expect(root.style.getPropertyValue("--screen-height")).toBe("844px");
    expect(root.style.getPropertyValue("--screen-top")).toBe("0px");
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("");
  });

  test("Android owns the keyboard lift even when a rotated WebView starts short, then restores the navigation inset", () => {
    const root = rootOf();
    const held = controlled({
      ...PHONE,
      height: 410,
      seen: { height: 410, top: 0 },
    });
    root.dataset.androidKeyboard = "open";
    const screens = screensOf(held.window, root);
    expect(root.style.getPropertyValue("--screen-height")).toBe("410px");
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("0px");
    root.dataset.androidKeyboard = "closed";
    held.measured = { ...PHONE, seen: { height: 500, top: 0 } };
    root.dispatchEvent(new window.Event("tend-android-insets"));
    expect(root.dataset.keyboard).toBeUndefined();
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("");
    screens.stop();
    root.dataset.androidKeyboard = "open";
    root.dispatchEvent(new window.Event("tend-android-insets"));
    expect(root.dataset.keyboard).toBeUndefined();
  });

  test("when the keyboard comes up, the page shrinks above it, the home bar's room goes, and the field being written in is kept in view", () => {
    const held = controlled(PHONE);
    const root = rootOf();
    screensOf(held.window, root);
    held.measured = { ...PHONE, seen: { height: 508, top: 12 } };
    held.changed();
    expect(root.style.getPropertyValue("--screen-height")).toBe("508px");
    expect(root.style.getPropertyValue("--screen-top")).toBe("12px");
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("0px");
    expect(root.dataset.keyboard).toBe("");
    expect(held.revealed()).toBe(1);
    held.measured = PHONE;
    held.changed();
    expect(root.style.getPropertyValue("--screen-height")).toBe("844px");
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("");
    expect(root.dataset.keyboard).toBeUndefined();
    expect(held.revealed()).toBe(1);
  });

  test("a scroll of what is seen that changes nothing writes nothing to the page's root", () => {
    const held = controlled(PHONE);
    const root = rootOf();
    screensOf(held.window, root);
    const written = writesTo(root);
    held.measured = { ...PHONE };
    held.changed();
    expect(written()).toEqual([]);
  });

  test("only what changed is written: a new height is one write, and the screen's mark stays put until the kind of screen changes", () => {
    const held = controlled(TABLET_PORTRAIT);
    const root = rootOf();
    screensOf(held.window, root);
    const written = writesTo(root);
    held.measured = { ...TABLET_PORTRAIT, seen: { height: 1100, top: 0 } };
    held.changed();
    expect(written()).toEqual(["style"]);
    expect(root.style.getPropertyValue("--screen-height")).toBe("1100px");
    held.measured = TABLET_LANDSCAPE;
    held.changed();
    expect(written()).toEqual(["style"]);
    held.measured = PHONE;
    held.changed();
    expect(written()).toEqual(["data-tablet", "data-phone", "style"]);
    expect(marks(root)).toEqual({ phone: "", tablet: undefined });
  });

  test("a Mac's page is left to its own height", () => {
    const held = controlled(MAC);
    const root = rootOf();
    screensOf(held.window, root);
    held.measured = { ...MAC, seen: { height: 400, top: 0 } };
    held.changed();
    expect(root.style.getPropertyValue("--screen-height")).toBe("");
    expect(held.revealed()).toBe(0);
  });
});

describe("the stoplights' room", () => {
  const roomOf = (root: HTMLElement): readonly string[] => [
    root.style.getPropertyValue("--lights-across"),
    root.style.getPropertyValue("--lights-down"),
  ];

  test("in full screen the stoplights are gone and so is their room; a browser and a phone never keep one", () => {
    const held = controlled({ ...MAC, lights: LIGHTS_SHOWN });
    const root = rootOf();
    screensOf(held.window, root);
    held.measured = { ...MAC, lights: NO_LIGHTS };
    held.changed();
    expect(roomOf(root)).toEqual(["", ""]);
    for (const measured of [MAC, PHONE]) {
      const other = rootOf();
      screensOf(controlled(measured).window, other);
      expect(roomOf(other)).toEqual(["", ""]);
    }
  });
});
