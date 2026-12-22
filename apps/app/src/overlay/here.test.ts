import { expect, test } from "bun:test";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { HERE_AGAIN_MS } from "../../../../packages/protocol/src/overlay";
import { FAKE_START } from "../../../../packages/world/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { fakeVisibility } from "../../test-support/visibility";
import { stayHere } from "./here";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

const bench = () => {
  const clock = manualClock(FAKE_START);
  const visibility = fakeVisibility();
  let changes = 1;
  let heard = 0;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "overlay.here": () => answered({ changes }) },
  });
  let release = client.holds();
  const leave = stayHere(client.call, clock, visibility, () => {
    heard += 1;
  });
  return {
    clock,
    visibility,
    client,
    leave,
    answers: async (now: number): Promise<void> => {
      changes = now;
      release();
      release = client.holds();
      await settle();
    },
    told: () => client.calls.map(({ input }) => input),
    heard: () => heard,
  };
};

const here = (changes: number, shown = true) => ({ changes, shown });

test("the overlay's page keeps telling the daemon it is there with the changes it has read, hears of each change once, tries again while the daemon is away, and says nothing more once it leaves", async () => {
  const { clock, visibility, client, leave, answers, told, heard } = bench();
  await answers(1);
  await answers(2);
  expect([told(), heard()]).toEqual([[here(0), here(1), here(2)], 2]);

  client.reaches(false);
  await answers(2);
  clock.advance(HERE_AGAIN_MS - 1);
  expect([told(), heard()]).toEqual([[here(0), here(1), here(2)], 2]);
  client.reaches(true);
  clock.advance(1);
  await answers(1);
  const all = [here(0), here(1), here(2), here(0), here(1)];
  expect([told(), heard()]).toEqual([all, 3]);

  leave();
  await answers(5);
  clock.advance(HERE_AGAIN_MS);
  visibility.hide();
  expect([told(), heard()]).toEqual([all, 3]);
});

test("a page that is hidden says so at once without waiting for its open call, keeps hearing changes, and says it shows again the moment it does", async () => {
  const { clock, visibility, client, answers, told, heard } = bench();
  await answers(2);
  expect([told(), heard()]).toEqual([[here(0), here(2)], 1]);

  visibility.hide();
  expect(told().slice(2)).toEqual([here(2, false)]);
  await answers(3);
  expect([told().slice(3), heard()]).toEqual([[here(3, false)], 2]);

  client.reaches(false);
  await answers(3);
  client.reaches(true);
  visibility.show();
  await settle();
  clock.advance(HERE_AGAIN_MS);
  expect([told().slice(4), heard()]).toEqual([[here(0)], 2]);
});
