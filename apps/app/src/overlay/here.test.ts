import { expect, test } from "bun:test";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { FAKE_START } from "../../../../packages/world/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { HERE_AGAIN_MS, stayHere } from "./here";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

test("the overlay's page keeps telling the daemon it is there with the changes it has read, hears of each change once, tries again while the daemon is away, and says nothing more once it leaves", async () => {
  const clock = manualClock(FAKE_START);
  let changes = 0;
  let heard = 0;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "overlay.here": () => answered({ changes }) },
  });
  let release = client.holds();
  const answers = async (now: number): Promise<void> => {
    changes = now;
    release();
    release = client.holds();
    await settle();
  };
  const seen = () => [
    client.calls.map(({ input }) => (input as { changes: number }).changes),
    heard,
  ];
  const leave = stayHere(client.call, clock, () => {
    heard += 1;
  });
  await answers(0);
  await answers(2);
  expect(seen()).toEqual([[0, 0, 2], 1]);

  client.reaches(false);
  await answers(2);
  clock.advance(HERE_AGAIN_MS - 1);
  expect(seen()).toEqual([[0, 0, 2], 1]);
  client.reaches(true);
  clock.advance(1);
  await answers(1);
  expect(seen()).toEqual([[0, 0, 2, 0, 1], 2]);

  leave();
  await answers(5);
  clock.advance(HERE_AGAIN_MS);
  expect(seen()).toEqual([[0, 0, 2, 0, 1], 2]);
});
