import { expect, test } from "bun:test";

import { placeholderOf } from "./placeholder";

test("one placeholder rule: Message…, or Answer, or steer… while the Tendy needs you", () => {
  expect(placeholderOf({ needsYou: false, boxAnswers: null })).toBe("Message…");
  expect(placeholderOf({ needsYou: true, boxAnswers: null })).toBe(
    "Answer, or steer…",
  );
});

test("while the box answers a program's question, the placeholder names that question instead", () => {
  expect(
    placeholderOf({
      needsYou: true,
      boxAnswers: "Enter answers “Name the branch”…",
    }),
  ).toBe("Enter answers “Name the branch”…");
});
