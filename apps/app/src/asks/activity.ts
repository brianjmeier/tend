import { HEARTBEAT_MS } from "../../../../packages/protocol/src/notifications";
import type { Clock } from "../../../../packages/world/src/index";

const RECENT_MS = 60_000;
const EVENTS = [
  "focus",
  "visibilitychange",
  "pointerdown",
  "keydown",
  "wheel",
  "touchstart",
  "input",
];

export const reportActivity = (
  page: EventTarget,
  clock: Clock,
  visible: () => boolean,
  send: () => void,
): (() => void) => {
  let last = -Infinity;
  let timer: unknown = null;
  const beat = () => {
    timer = null;
    if (!visible() || clock.monotonic() - last >= RECENT_MS) return;
    send();
    timer = clock.setTimeout(beat, HEARTBEAT_MS);
  };
  const act = () => {
    if (!visible()) return;
    last = clock.monotonic();
    if (timer === null) beat();
  };
  EVENTS.forEach((event) =>
    page.addEventListener(event, act, { capture: true, passive: true }),
  );
  act();
  return () => {
    if (timer !== null) clock.clearTimeout(timer);
    EVENTS.forEach((event) => page.removeEventListener(event, act, true));
  };
};
