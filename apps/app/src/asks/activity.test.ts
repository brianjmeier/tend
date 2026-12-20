import { expect, test } from "bun:test";

import { HEARTBEAT_MS } from "../../../../packages/protocol/src/notifications";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { reportActivity } from "./activity";

test("visible input renews activity, a background or idle app does not hold the other devices quiet", () => {
  const clock = manualClock(FAKE_START);
  let sent = 0;
  let visible = true;
  const target = new EventTarget();
  const stop = reportActivity(
    target,
    clock,
    () => visible,
    () => {
      sent += 1;
    },
  );
  expect(sent).toBe(1);
  target.dispatchEvent(new Event("keydown"));
  clock.advance(HEARTBEAT_MS);
  expect(sent).toBe(2);
  visible = false;
  target.dispatchEvent(new Event("pointerdown"));
  clock.advance(10 * HEARTBEAT_MS);
  expect(sent).toBe(2);
  visible = true;
  target.dispatchEvent(new Event("focus"));
  expect(sent).toBe(3);
  clock.advance(10 * HEARTBEAT_MS);
  const idle = sent;
  clock.advance(HEARTBEAT_MS);
  expect(sent).toBe(idle);
  target.dispatchEvent(new Event("wheel"));
  expect(sent).toBe(idle + 1);
  stop();
  target.dispatchEvent(new Event("pointerdown"));
  clock.advance(HEARTBEAT_MS);
  expect([sent, clock.pending()]).toEqual([idle + 1, []]);
});
