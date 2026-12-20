import { describe, expect, test } from "bun:test";

import { manualClock } from "../../../../packages/world/src/fake";
import { DRAFT_SAVE_MS, draftKeeper } from "./draft";

const settle = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const keeping = (fails: { current: boolean }) => {
  const clock = manualClock(0);
  const saved: string[] = [];
  const failures: string[] = [];
  const keeper = draftKeeper(
    async (text) => {
      if (fails.current) throw new Error("the daemon is busy");
      saved.push(text);
    },
    (error) => failures.push(String(error)),
    clock,
  );
  return { clock, saved, failures, keeper };
};

describe("the draft the daemon keeps", () => {
  test(`is saved ${DRAFT_SAVE_MS} ms after the last key, and not before`, async () => {
    const { clock, saved, keeper } = keeping({ current: false });
    keeper.edit("h");
    clock.advance(DRAFT_SAVE_MS - 1);
    keeper.edit("ha");
    clock.advance(DRAFT_SAVE_MS - 1);
    await settle();
    expect(saved).toEqual([]);
    clock.advance(1);
    await settle();
    expect(saved).toEqual(["ha"]);
  });

  test("an emptied box is saved at once, and leaving saves what waits at once", async () => {
    const { saved, keeper } = keeping({ current: false });
    keeper.edit("half");
    keeper.flush();
    await settle();
    keeper.edit("");
    await settle();
    expect(saved).toEqual(["half", ""]);
  });

  test("a save that fails keeps the words and is tried again with the next key, or when the connection comes back", async () => {
    const fails = { current: true };
    const { clock, saved, failures, keeper } = keeping(fails);
    keeper.edit("then the honey");
    clock.advance(DRAFT_SAVE_MS);
    await settle();
    expect([saved, failures, keeper.value()]).toEqual([
      [],
      ["Error: the daemon is busy"],
      "then the honey",
    ]);
    fails.current = false;
    keeper.disconnect();
    keeper.reconnect();
    await settle();
    expect(saved).toEqual(["then the honey"]);
    fails.current = true;
    keeper.edit("then the jam");
    clock.advance(DRAFT_SAVE_MS);
    await settle();
    fails.current = false;
    keeper.edit("then the jam!");
    clock.advance(DRAFT_SAVE_MS);
    await settle();
    expect(saved).toEqual(["then the honey", "then the jam!"]);
  });

  test("a draft read from the daemon fills an untouched box, and never overwrites words typed before it arrived", async () => {
    const fresh = keeping({ current: false });
    fresh.keeper.observe("from another device");
    expect(fresh.keeper.value()).toBe("from another device");
    const typing = keeping({ current: false });
    typing.keeper.edit("mine");
    typing.keeper.observe("from another device");
    expect(typing.keeper.value()).toBe("mine");
    typing.clock.advance(DRAFT_SAVE_MS);
    await settle();
    expect(typing.saved).toEqual(["mine"]);
  });

  test("nothing is saved while disconnected, and a draft unchanged since the last save is not saved again", async () => {
    const { clock, saved, keeper } = keeping({ current: false });
    keeper.disconnect();
    keeper.edit("offline words");
    clock.advance(DRAFT_SAVE_MS);
    await settle();
    expect(saved).toEqual([]);
    keeper.reconnect();
    await settle();
    keeper.observe("offline words");
    keeper.flush();
    await settle();
    expect(saved).toEqual(["offline words"]);
  });
});
