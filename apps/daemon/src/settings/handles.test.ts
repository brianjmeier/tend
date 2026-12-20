import { describe, expect, test } from "bun:test";

import { SettingId, TendyId } from "../../../../packages/protocol/src/index";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { HANDLE_HELD_MS, secretHandles } from "./handles";

const HOME = TendyId.spelled("t-home");
const SHED = TendyId.spelled("t-shed");
const LINEAR = SettingId.spelled("tickets.linear.token");
const TYPED = { tendy: HOME, garden: SHED, id: LINEAR };

const opened = () => {
  const clock = manualClock(1_000);
  return { clock, handles: secretHandles({ clock, ids: seqIds() }) };
};

describe("a secret the person typed is held under a handle", () => {
  test("the handle gives back the words only to the store, never names them, and is refused for another Tendy, garden or secret", () => {
    const { handles } = opened();
    const handle = handles.hold(TYPED, "lin_made_up");
    expect([
      handle.includes("lin_made_up"),
      handles.words(handle),
      handles.refusal(handle, TYPED),
    ]).toEqual([false, { kind: "held", words: "lin_made_up" }, null]);
    expect([
      handles.refusal(handle, { ...TYPED, tendy: SHED }),
      handles.refusal(handle, { ...TYPED, garden: HOME }),
      handles.refusal(handle, {
        ...TYPED,
        id: SettingId.spelled("tickets.other"),
      }),
      handles.refusal("secret-never", TYPED),
    ]).toEqual(["tendy", "garden", "id", "unknown"]);
  });

  test("bound to a waiting change it is refused for a second one, and forgotten it is refused with why and holds no words", () => {
    const { handles } = opened();
    const used = handles.hold(TYPED, "one");
    const dropped = handles.hold(TYPED, "two");
    handles.bind([used, dropped]);
    const bound = handles.refusal(used, TYPED);
    handles.forget([used], "used");
    handles.forget([dropped], "dropped");
    expect([
      bound,
      handles.refusal(used, TYPED),
      handles.refusal(dropped, TYPED),
      handles.words(used),
      handles.words(dropped),
    ]).toEqual([
      "bound",
      "used",
      "dropped",
      { kind: "gone", why: "used" },
      { kind: "gone", why: "dropped" },
    ]);
  });

  test("an hour after it was typed it is gone, refused as past its hour, and holds no words", () => {
    const { clock, handles } = opened();
    const handle = handles.hold(TYPED, "lin_made_up");
    clock.advance(HANDLE_HELD_MS - 1);
    const within = handles.words(handle);
    clock.advance(60_001);
    expect([
      within,
      handles.words(handle),
      handles.refusal(handle, TYPED),
    ]).toEqual([
      { kind: "held", words: "lin_made_up" },
      { kind: "gone", why: "expired" },
      "expired",
    ]);
  });

  test("its hour is armed on the clock when it is typed, runs out though nothing reads it, and is let go once the handle is used; a stopped store holds no words", () => {
    const { clock, handles } = opened();
    const used = handles.hold(TYPED, "one");
    clock.advance(1_000);
    const idle = handles.hold(TYPED, "two");
    const armed = clock.pending();
    handles.forget([used], "used");
    const afterUse = clock.pending();
    clock.advance(HANDLE_HELD_MS);
    const ranOut = [clock.pending(), handles.words(idle)];
    const kept = handles.hold(TYPED, "three");
    handles.stop();
    expect([
      armed,
      afterUse,
      ...ranOut,
      clock.pending(),
      handles.words(kept),
    ]).toEqual([
      [HANDLE_HELD_MS - 1_000, HANDLE_HELD_MS],
      [HANDLE_HELD_MS],
      [],
      { kind: "gone", why: "expired" },
      [],
      { kind: "gone", why: "unknown" },
    ]);
  });
});
