import { describe, expect, test } from "bun:test";

import {
  HEARD_WAIT_MS,
  HERE_AGAIN_MS,
  LETS_GO_WITHIN_MS,
  NONE_READ,
  NOT_ASKED,
  overlayChanges,
  type LetGo,
} from "../../../../packages/protocol/src/overlay";
import {
  decodeWith,
  struct,
  whole,
} from "../../../../packages/protocol/src/index";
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
  const says = (
    changes: number,
    shown = true,
    letGo: LetGo | null = NOT_ASKED,
  ) => {
    const quits = new AbortController();
    void page
      .here({ changes, shown, letGo }, quits.signal)
      .then((told) => answers.push(told.changes));
    return quits;
  };
  return { clock, page, answers, says, left: () => left };
};

describe("the overlay's page saying it is there", () => {
  test("it is not there until it says so, is there while it waits and between waits, and is gone, and told of once, when it has not called again for a while", async () => {
    const { clock, page, answers, says, left } = made();
    const seen = [page.shown()];
    says(1);
    seen.push(page.shown());
    clock.advance(HEARD_WAIT_MS);
    await settle();
    seen.push(page.shown());
    clock.advance(PAGE_GONE_MS - 1);
    seen.push(page.shown());
    const told = [left()];
    clock.advance(1);
    seen.push(page.shown());
    told.push(left());
    clock.advance(PAGE_GONE_MS);
    told.push(left());
    expect([seen, answers, told]).toEqual([
      [false, true, true, true, false],
      [1],
      [0, 1, 1],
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

describe("the overlay's page asked to let the keyboard go", () => {
  const asked = () => {
    const { clock, page } = made();
    const heard: (number | null | undefined)[] = [];
    const says = (letGo: LetGo | null) =>
      void page
        .here({ changes: 1, shown: true, letGo }, new AbortController().signal)
        .then((told) => heard.push(told.letGo));
    return { clock, page, heard, says };
  };

  test("each page that waits hears it at once, and what one says is the answer, each time anew", async () => {
    const { page, heard, says } = asked();
    says(NOT_ASKED);
    const first = page.letGo();
    await settle();
    says({ n: 1, keyboard: "let-go" });
    const answers = [await first];
    const second = page.letGo();
    await settle();
    says({ n: 2, keyboard: "writing" });
    answers.push(await second);
    expect([answers, heard]).toEqual([
      ["let-go", "writing"],
      [1, 2],
    ]);
  });

  test("with no page there is nothing to let go, and one that does not answer in a second counts as in use, which it hears too late to answer", async () => {
    const { clock, page, heard, says } = asked();
    const none = await page.letGo();
    says(NOT_ASKED);
    const late = page.letGo();
    await settle();
    clock.advance(LETS_GO_WITHIN_MS);
    const answers = [none, await late];
    says({ n: 1, keyboard: "let-go" });
    const next = page.letGo();
    clock.advance(LETS_GO_WITHIN_MS);
    answers.push(await next);
    expect([answers, heard]).toEqual([
      ["elsewhere", "used", "used"],
      [1, 2],
    ]);
  });

  test("the page of an older build takes every answer, since none holds a field it does not know; a page that answers the question hears it", async () => {
    // As 0.0.25 reads it.
    const older = struct<{ readonly changes: number }>({ changes: whole });
    const { clock, page } = made();
    const answers = async (changes: number, letGo: LetGo | null) => {
      const heard = page.here(
        { changes, shown: true, ...(letGo === null ? {} : { letGo }) },
        new AbortController().signal,
      );
      const asked = page.letGo();
      page.changed();
      const told = await heard;
      clock.advance(LETS_GO_WITHIN_MS);
      await asked;
      return JSON.parse(JSON.stringify(told));
    };
    const old = await answers(1, null);
    const now = await answers(2, NOT_ASKED);
    expect(decodeWith(older, old)).toEqual({
      kind: "decoded",
      value: { changes: 2 },
    });
    expect(decodeWith(overlayChanges, now)).toEqual({
      kind: "decoded",
      value: { changes: 2, letGo: 2 },
    });
    expect(decodeWith(overlayChanges, old)).toMatchObject({ kind: "decoded" });
  });

  test("a page of an older build, which knows nothing of this, is not woken for it and counts as in use", async () => {
    const { clock, page, heard, says } = asked();
    says(null);
    const answer = page.letGo();
    await settle();
    clock.advance(LETS_GO_WITHIN_MS);
    expect([await answer, heard]).toEqual(["used", []]);
  });
});
