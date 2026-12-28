import { expect, test } from "bun:test";

import { startingWords } from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import { ASKS_FIRST, asksFirst, notReadyYetWords } from "./asks-first";
import { unservedWords } from "./forwarded";

const devbox = "devbox" as MachineId;

/** What a machine says to the question, or nothing at all. */
const says = (answer: ReturnType<Link["request"]>) => {
  const { world, clock } = fakeWorld(FAKE_START);
  const link = {
    state: () => ({ kind: "connected" }),
    request: () => answer,
  } as unknown as Link;
  return {
    clock,
    said: asksFirst(link, devbox, world, new AbortController().signal),
  };
};

const refuses = (why: string): ReturnType<Link["request"]> =>
  Promise.resolve({ kind: "fault", fault: { reason: why } } as never);

test("a Tend that knows the question asks, and one that serves none is older", async () => {
  const knows = says(
    Promise.resolve({ kind: "answered", value: true } as never),
  );
  expect(await knows.said).toEqual({ kind: "asks" });
  const older = says(refuses(`${unservedWords(ASKS_FIRST)}: update it`));
  expect(await older.said).toEqual({ kind: "older" });
});

test("one that is starting is not taken for older, and the person is told to try again in a moment; a slow one is waited for", async () => {
  const starting = says(refuses(startingWords(ASKS_FIRST)));
  expect(await starting.said).toMatchObject({
    kind: "unsaid",
    starts: true,
    refusal: { why: notReadyYetWords(devbox) },
  });
  const late = Promise.withResolvers<never>();
  const slow = says(late.promise);
  slow.clock.advance(10 * 60_000);
  late.resolve({ kind: "answered", value: true } as never);
  expect(await slow.said).toEqual({ kind: "asks" });
});
