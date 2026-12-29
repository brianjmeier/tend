import { KEEPS_NO_SENDS } from "../src/composer/attachments";
import "../src/design-system.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { memoryNotes } from "./notes";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { browserScroll, browserVisibility } from "../src/browser-window";
import { UNLIT, windowScreenOf } from "../src/screen/window-screen";
import { screensOf, type ScreenWindow } from "../src/screen/screen";
import type { Appearances, Face } from "../src/settings/appearance";
import { platformOf } from "../src/shell/keys";
import { sceneClient } from "./client";
import { NO_ALERTS } from "../src/asks/alerts";
import { NO_ARRIVALS } from "../src/kit/offered";
import { NOTHING_MORE, SceneApp } from "./scene-app";
import { SEE } from "./see";
import { sceneOf } from "./scenes";
import { played, type Playing } from "./timeline";

const SCENE_TICK_MS = 50;

const features = new Set(
  (new URLSearchParams(window.location.search).get("features") ?? "")
    .split(",")
    .filter(Boolean),
);

const scene = sceneOf(window.location.hash.slice(1), features);
document.title = scene.title;

const clock = manualClock(FIXTURE_NOW);
const started = performance.now();
window.setInterval(
  () => clock.advance(performance.now() - started - clock.monotonic()),
  SCENE_TICK_MS,
);

const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const faceAsked = (asked: string | null): Face | null =>
  asked === "dark" || asked === "light" ? asked : null;

const machineDark = window.matchMedia("(prefers-color-scheme: dark)");

const appearances = (): Appearances => {
  let face: Face =
    faceAsked(new URLSearchParams(window.location.search).get("appearance")) ??
    (machineDark.matches ? "dark" : "light");
  const watchers = new Set<() => void>();
  const paint = (next: Face): void => {
    face = next;
    document.documentElement.dataset.appearance = next;
    watchers.forEach((changed) => changed());
  };
  paint(face);
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const asked =
      typeof event.data === "object" &&
      event.data !== null &&
      "appearance" in event.data
        ? faceAsked(String(event.data.appearance))
        : null;
    if (asked !== null) paint(asked);
  });
  return {
    chosen: () => face,
    face: () => face,
    choose: async () => "This page follows the look of the page around it.",
    watch: (changed) => {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
  };
};

const { notes } = memoryNotes();

const PHONE_FRAME_WIDEST = 640;

const framed = (screen: ScreenWindow): ScreenWindow => ({
  ...screen,
  measure: () => {
    const measured = screen.measure();
    return measured.width <= PHONE_FRAME_WIDEST
      ? { ...measured, touch: true }
      : measured;
  },
});

const { client, stage } = sceneClient(scene, clock, document, () => document);

let playing: Playing | null = null;

const play = (): Playing =>
  (playing ??= played(scene.steps, stage, clock, still));

if (window.parent === window) play();

const SETTLE_TRIES = 60;

const pressedFromAbove = (key: string, tries: number): void => {
  play().hurried();
  const shown = document.querySelector("[data-shell-body]") !== null;
  if (shown || tries >= SETTLE_TRIES)
    return void window.setTimeout(() => pressedNow(key), SCENE_TICK_MS);
  window.setTimeout(() => pressedFromAbove(key, tries + 1), SCENE_TICK_MS);
};

const pressedNow = (key: string): void => {
  const inside =
    document.activeElement !== null && document.activeElement !== document.body
      ? document.activeElement
      : document.querySelector("[data-shell-body]");
  window.focus();
  inside?.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
  window.setTimeout(openedNeed, SCENE_TICK_MS);
};

const openedNeed = (): void => {
  const need = document.activeElement;
  if (need instanceof HTMLElement && need.dataset.need === "you") {
    const open = need.querySelector<HTMLElement>("button") ?? need;
    open.click();
  }
};

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== window.parent)
    return;
  if (typeof event.data !== "object" || event.data === null) return;
  if ("play" in event.data) play();
  if (event.data.comments === true && scene === SEE) {
    play().hurried();
    if (!document.querySelector("[data-comment-panel]"))
      stage.press(["Comments"]);
  }
  if ("press" in event.data && typeof event.data.press === "string")
    pressedFromAbove(event.data.press, 0);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SceneApp
      offered={NOTHING_MORE}
      alerts={NO_ALERTS}
      arrivals={NO_ARRIVALS}
      scene={scene}
      client={client}
      ports={{
        starts: notes,
        clock,
        every: (ms, act) => {
          const timer = window.setInterval(act, ms);
          return () => window.clearInterval(timer);
        },
        outside: {
          open: (href) =>
            void window.open(href, "_blank", "noopener,noreferrer"),
          copy: (text) => navigator.clipboard.writeText(text),
          file: async () => ({ kind: "desktop" }),
        },
        leaves: { random: () => 0.5, still: () => still },
        appearance: appearances(),
        scroll: browserScroll,
        visibility: browserVisibility,
        files: {
          pick: async () => [],
          read: async (file) => new Uint8Array(await file.arrayBuffer()),
          kept: KEEPS_NO_SENDS,
        },
        screens: screensOf(
          framed(windowScreenOf(window, UNLIT)),
          document.documentElement,
        ),
        platform: platformOf(navigator.userAgent),
      }}
    />
  </StrictMode>,
);
