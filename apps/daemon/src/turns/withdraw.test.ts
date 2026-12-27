import { expect, test } from "bun:test";
import { withdrawQueued } from "./withdraw";

const first = { by: "person" };
const last = { by: "person" };
const letter = { by: "tendy" };
const continuing = { by: "tendy" };
const queue = [first, continuing, letter, last];
const isPerson = (item: { by: string }) => item.by === "person";

test("a person's Stop returns queued words in order and removes just the continuation from the other deliveries", () => {
  const result = withdrawQueued(queue, true, continuing, isPerson);
  expect(result.taken).toHaveLength(2);
  expect(result.taken[0]).toBe(first);
  expect(result.taken[1]).toBe(last);
  expect(result.queue).toHaveLength(1);
  expect(result.queue[0]).toBe(letter);
});

test("a peer's Stop leaves every delivery in place", () => {
  const result = withdrawQueued(queue, false, continuing, isPerson);
  expect(result.taken).toEqual([]);
  expect(result.queue).toBe(queue);
});
