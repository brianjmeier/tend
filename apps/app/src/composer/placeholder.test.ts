import { expect, test } from "bun:test";

import { placeholderOf } from "./placeholder";

test("one placeholder rule: Message…, or Answer, or steer… while the Tendy needs you", () => {
  expect(
    placeholderOf({
      lostKeyboard: false,
      needsYou: false,
      boxAnswers: null,
      to: null,
    }),
  ).toBe("Message…");
  expect(
    placeholderOf({
      lostKeyboard: false,
      needsYou: true,
      boxAnswers: null,
      to: null,
    }),
  ).toBe("Answer, or steer…");
});

test("while the box answers a program's question, the placeholder names that question instead", () => {
  expect(
    placeholderOf({
      lostKeyboard: false,
      needsYou: true,
      boxAnswers: "Enter answers “Name the branch”…",
      to: null,
    }),
  ).toBe("Enter answers “Name the branch”…");
});

test("while what the person types goes to another app, the box says before all else how to type in it", () => {
  expect(
    placeholderOf({
      lostKeyboard: true,
      needsYou: true,
      boxAnswers: "Enter answers “Name the branch”…",
      to: null,
    }),
  ).toBe("Press here to type");
});

test("a field that only ever sends messages names who gets them, even while a question waits", () => {
  expect(
    placeholderOf({
      lostKeyboard: false,
      needsYou: true,
      boxAnswers: null,
      to: "Fern",
    }),
  ).toBe("Message Fern");
});
