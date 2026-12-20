import {
  NO_LIGHTS,
  type Layout,
  type Measured,
  type Screen,
  type ScreenKind,
  type Screens,
  type ScreenWindow,
} from "../src/screen/screen";

export const heldScreens = (kind: ScreenKind, layout: Layout): Screens => {
  const screen: Screen = { kind, layout };
  return { now: () => screen, watch: () => () => {}, stop: () => {} };
};

export const DESK_SCREENS: Screens = heldScreens("desktop", "panes");

export const MAC: Measured = {
  lights: NO_LIGHTS,
  width: 1440,
  height: 900,
  touch: false,
  settled: true,
  seen: { height: 900, top: 0 },
};
export const PHONE: Measured = {
  lights: NO_LIGHTS,
  width: 390,
  height: 844,
  touch: true,
  settled: true,
  seen: { height: 844, top: 0 },
};
export const PHONE_BEFORE_LOAD: Measured = {
  lights: NO_LIGHTS,
  width: 980,
  height: 2121,
  touch: true,
  settled: false,
  seen: { height: 844, top: 0 },
};
export const TABLET_PORTRAIT: Measured = {
  lights: NO_LIGHTS,
  width: 820,
  height: 1180,
  touch: true,
  settled: true,
  seen: { height: 1180, top: 0 },
};
export const TABLET_LANDSCAPE: Measured = {
  lights: NO_LIGHTS,
  width: 1180,
  height: 820,
  touch: true,
  settled: true,
  seen: { height: 820, top: 0 },
};

export type ControlledWindow = {
  measured: Measured;
  readonly window: ScreenWindow;
  readonly changed: () => void;
  readonly listening: () => number;
  readonly revealed: () => number;
};

export const controlledWindow = (first: Measured): ControlledWindow => {
  const listeners = new Set<() => void>();
  let reveals = 0;
  const held: ControlledWindow = {
    measured: first,
    window: {
      measure: () => held.measured,
      onChange: (changed) => {
        listeners.add(changed);
        return () => listeners.delete(changed);
      },
      reveal: () => {
        reveals += 1;
      },
    },
    changed: () => listeners.forEach((listener) => listener()),
    listening: () => listeners.size,
    revealed: () => reveals,
  };
  return held;
};
