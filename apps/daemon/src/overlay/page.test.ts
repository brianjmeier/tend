import { describe, expect, test } from "bun:test";

import {
  HEARD_WAIT_MS,
  HERE_AGAIN_MS,
  NONE_READ,
} from "../../../../packages/protocol/src/overlay";
import { FAKE_START } from "../../../../packages/world/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { overlayPageOn, PAGE_GONE_MS } from "./page";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

const made = () => {
  const clock = manualClock(FAKE_START);
  let left = 0;
  const page = overlayPageOn(clock, () => {
    left += 1;
  });
  const answers: number[] = [];
  const says = (changes: number, shown = true) => {
    const quits = new AbortController();
    void page
      .here({ changes, shown }, quits.signal)
      .then((told) => answers.push(told.changes));
    return quits;
  };
  return { clock, page, answers, says, left: () => left };
};

describe("the overlay's page saying it is there", () => {
  test("it is not there until it says so, is there while it waits and between waits, and is gone once nothing has been heard from it for a while", async () => {
    const { clock, page, answers, says } = made();
    const seen = [page.shown()];
    says(1);
    seen.push(page.shown());
    clock.advance(HEARD_WAIT_MS);
    await settle();
    seen.push(page.shown());
    clock.advance(PAGE_GONE_MS - 1);
    seen.push(page.shown());
    clock.advance(1);
    seen.push(page.shown());
    expect([seen, answers]).toEqual([[false, true, true, true, false], [1]]);
  });

  test("a page whose call ended and that never calls again is gone, and told of once, within seconds", async () => {
    const { clock, page, says, left } = made();
    says(1);
    clock.advance(HEARD_WAIT_MS);
    await settle();
    clock.advance(PAGE_GONE_MS - 1);
    const before = [page.there(), page.shown(), left()];
    clock.advance(1);
    const after = [page.there(), page.shown(), left()];
    clock.advance(HEARD_WAIT_MS);
    expect([before, after, left(), PAGE_GONE_MS < 10_000]).toEqual([
      [true, true, 0],
      [false, false, 1],
      1,
      true,
    ]);
  });

  test("a page that calls again after its own wait for an error loses nothing, however long it then stays, and one answered at once starts the wait over", async () => {
    const { clock, page, says, left } = made();
    says(1);
    clock.advance(HEARD_WAIT_MS);
    await settle();
    clock.advance(HERE_AGAIN_MS);
    says(NONE_READ);
    await settle();
    clock.advance(HERE_AGAIN_MS);
    says(1);
    clock.advance(HEARD_WAIT_MS - 1);
    expect([page.shown(), left()]).toEqual([true, 0]);
  });

  test("a call that ends while another waits starts no wait to be gone", async () => {
    const { clock, page, says, left } = made();
    says(1);
    clock.advance(HEARD_WAIT_MS - 1);
    says(1);
    clock.advance(1);
    await settle();
    clock.advance(PAGE_GONE_MS);
    expect([page.shown(), left()]).toEqual([true, 0]);
  });

  test("a page cut off as it calls again is gone at once, and told of once", async () => {
    const { clock, page, says, left } = made();
    says(1);
    clock.advance(HEARD_WAIT_MS);
    await settle();
    says(1).abort();
    await settle();
    const cut = [page.shown(), left()];
    clock.advance(PAGE_GONE_MS);
    expect([cut, left()]).toEqual([[false, 1], 1]);
  });

  test("a page that goes away while it waits is gone at once, unless another is there, and the last to go is told of", async () => {
    const { page, says, left } = made();
    const first = says(1);
    const next = says(1);
    first.abort();
    await settle();
    const other = [page.shown(), left()];
    next.abort();
    await settle();
    expect([other, [page.shown(), left()]]).toEqual([
      [true, 0],
      [false, 1],
    ]);
  });

  test("a page that says it is hidden is off the screen at once, though it is still there and the wait it opened while shown goes on, still hears a setting change, and is on the screen again the moment it says it shows", async () => {
    const { clock, page, answers, says } = made();
    says(1);
    const seen = [page.shown()];
    says(1, false);
    seen.push(page.shown());
    expect(page.there()).toBe(true);
    clock.advance(HEARD_WAIT_MS);
    await settle();
    seen.push(page.shown());
    says(1, false);
    page.changed();
    await settle();
    seen.push(page.shown());
    says(2);
    seen.push(page.shown());
    expect([seen, answers]).toEqual([
      [true, false, false, false, true],
      [1, 1, 2],
    ]);
  });

  test("a page that has read no settings yet is answered at once, though no setting has changed since this daemon started", async () => {
    const { answers, says } = made();
    says(NONE_READ);
    await settle();
    expect(answers).toEqual([1]);
  });

  test("a wait answers the moment a setting of the overlay changes, and at once to a page that has not read the last change", async () => {
    const { page, answers, says } = made();
    says(1);
    await settle();
    expect(answers).toEqual([]);
    page.changed();
    await settle();
    expect(answers).toEqual([2]);
    says(1);
    await settle();
    says(2);
    await settle();
    expect(answers).toEqual([2, 2]);
  });
});
