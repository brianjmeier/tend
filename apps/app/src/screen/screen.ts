import { LIGHTS } from "./lights";

export type ScreenKind = "phone" | "tablet" | "desktop";

export type Layout = "panes" | "one" | "beside";

export type Screen = { readonly kind: ScreenKind; readonly layout: Layout };

export type LightsSeen = { readonly kind: "none" } | { readonly kind: "shown" };

export const NO_LIGHTS: LightsSeen = { kind: "none" };

export const LIGHTS_SHOWN: LightsSeen = { kind: "shown" };

const PAGE_ZOOM = 1;

export type Measured = {
  readonly lights: LightsSeen;
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
  readonly settled: boolean;
  readonly seen: { readonly height: number; readonly top: number };
};

export type ScreenWindow = {
  readonly measure: () => Measured;
  readonly onChange: (changed: () => void) => () => void;
  readonly reveal: () => void;
};

export type Screens = {
  readonly now: () => Screen | null;
  readonly watch: (changed: () => void) => () => void;
  readonly stop: () => void;
};

export const PHONE_WIDEST = 720;

export const PHONE_SHORTEST = 500;

export const BESIDE_NARROWEST = 960;

const KEYBOARD_LEAST = 120;

export const DESKTOP: Screen = { kind: "desktop", layout: "panes" };
const PHONE: Screen = { kind: "phone", layout: "one" };
const TABLET: Screen = { kind: "tablet", layout: "one" };

const screenOf = ({ width, height, touch }: Measured): Screen => {
  if (!touch) return DESKTOP;
  if (width <= PHONE_WIDEST || Math.min(width, height) <= PHONE_SHORTEST)
    return PHONE;
  return TABLET;
};

const keyboardUp = (measured: Measured, root: HTMLElement): boolean => {
  if (!measured.touch) return false;
  const native = root.dataset.androidKeyboard;
  if (native === "open" || native === "closed") return native === "open";
  return measured.seen.height < measured.height - KEYBOARD_LEAST;
};

type Room = { readonly across: string | null; readonly down: string | null };

type Marked = Room & {
  readonly kind: ScreenKind;
  readonly keyboard: boolean;
  readonly height: string | null;
  readonly top: string | null;
  readonly bottom: string | null;
};

const NO_ROOM: Room = { across: null, down: null };

const UNMARKED: Marked = {
  kind: "desktop",
  keyboard: false,
  height: null,
  top: null,
  bottom: null,
  ...NO_ROOM,
};

const SPACE = [
  ["--screen-height", "height"],
  ["--screen-top", "top"],
  ["--screen-bottom", "bottom"],
  ["--lights-across", "across"],
  ["--lights-down", "down"],
] as const;

const roomOf = (lights: LightsSeen): Room =>
  lights.kind === "none"
    ? NO_ROOM
    : {
        across: `${LIGHTS.clear / PAGE_ZOOM}px`,
        down: `${(LIGHTS.middle * 2) / PAGE_ZOOM}px`,
      };

const markOf = (
  screen: Screen,
  measured: Measured,
  keyboard: boolean,
): Marked =>
  screen.kind === "desktop"
    ? { ...UNMARKED, ...roomOf(measured.lights) }
    : {
        kind: screen.kind,
        keyboard,
        height: `${measured.seen.height}px`,
        top: `${measured.seen.top}px`,
        bottom: keyboard ? "0px" : null,
        ...roomOf(measured.lights),
      };

const written = (root: HTMLElement, was: Marked, now: Marked): Marked => {
  if (was.kind !== now.kind && was.kind !== "desktop")
    delete root.dataset[was.kind];
  if (was.kind !== now.kind && now.kind !== "desktop")
    root.dataset[now.kind] = "";
  if (was.keyboard !== now.keyboard) {
    if (now.keyboard) root.dataset.keyboard = "";
    else delete root.dataset.keyboard;
  }
  SPACE.forEach(([name, key]) => {
    const value = now[key];
    if (value === was[key]) return;
    if (value === null) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  });
  return now;
};

export const screensOf = (window: ScreenWindow, root: HTMLElement): Screens => {
  const watchers = new Set<() => void>();
  const unmarked = window.measure();
  const laid = written(
    root,
    UNMARKED,
    markOf(screenOf(unmarked), unmarked, keyboardUp(unmarked, root)),
  );
  const first = window.measure();
  let screen = screenOf(first);
  let settled = first.settled;
  let keyboard = keyboardUp(first, root);
  let mark = written(root, laid, markOf(screen, first, keyboard));
  const changed = (): void => {
    const measured = window.measure();
    const next = screenOf(measured);
    const opened = keyboardUp(measured, root);
    mark = written(root, mark, markOf(next, measured, opened));
    if (opened && !keyboard) window.reveal();
    keyboard = opened;
    if (next === screen && measured.settled === settled) return;
    screen = next;
    settled = measured.settled;
    watchers.forEach((watcher) => watcher());
  };
  root.addEventListener("tend-android-insets", changed);
  const unlisten = window.onChange(changed);
  return {
    now: () => (settled ? screen : null),
    watch: (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    stop: () => {
      root.removeEventListener("tend-android-insets", changed);
      unlisten();
      watchers.clear();
      mark = written(root, mark, UNMARKED);
    },
  };
};
