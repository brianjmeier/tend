import { expect, test } from "bun:test";

import { still } from "./still";

const page = (readings: readonly string[]) => {
  let frames = 0;
  return {
    frame: async () => {
      frames += 1;
    },
    placed: () => readings[Math.min(frames, readings.length - 1)]!,
    frames: () => frames,
  };
};

test("a placement is taken once it has held for five frames in a row, however late it lands", async () => {
  const late = page(["a", "b", "b", "b", "c", "c", "d", "e"]);
  expect(await still(late.frame, late.placed)).toBe("e");
  expect(late.frames()).toBe(12);
});

test("a page that already stands still is taken after five frames", async () => {
  const calm = page(["a"]);
  expect(await still(calm.frame, calm.placed)).toBe("a");
  expect(calm.frames()).toBe(5);
});

test("a placement that comes back to an earlier one starts its count again", async () => {
  const back = page(["a", "a", "a", "a", "b", "a"]);
  expect(await still(back.frame, back.placed)).toBe("a");
  expect(back.frames()).toBe(10);
});

test("a page that never stands still fails by saying so, with the last placement it read", async () => {
  let frames = 0;
  const moving = still(
    async () => {
      frames += 1;
    },
    () => `box ${frames % 2}`,
  );
  await expect(moving).rejects.toThrow(
    "The page did not stand still for 5 frames in a row within 120: it last read box 0",
  );
  expect(frames).toBe(120);
});
