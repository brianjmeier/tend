import { describe, expect, test } from "bun:test";

import {
  HEARD_WAIT_MS,
  HERE_AGAIN_MS,
  NONE_READ,
  NOT_ASKED,
  NOT_TOLD,
  overlayChanges,
  PAGE_ANSWERS_WITHIN_MS,
  type DrawsTendy,
  type LetGo,
  type OnScreen,
  type TendyStands,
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
  const drawings: (DrawsTendy | null | undefined)[] = [];
  const says = (
    changes: number,
    shown = true,
    letGo: LetGo | null = NOT_ASKED,
    tendy: TendyStands | null = NOT_TOLD,
  ) => {
    const quits = new AbortController();
    void page
      .here({ changes, shown, letGo, tendy }, quits.signal)
      .then((told) => {
        answers.push(told.changes);
        drawings.push(told.tendy);
      });
    return quits;
  };
  return { clock, page, answers, drawings, says, left: () => left };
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
    page.changed("others");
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
    page.changed("others");
    await settle();
    expect(answers).toEqual([2]);
    says(1);
    await settle();
    says(2);
    await settle();
    expect(answers).toEqual([2, 2]);
  });
});

describe("the overlay's page told whether the screen recording setting changed", () => {
  const reads = () => {
    const { page } = made();
    const heard = (changes: number, captures: number | null) =>
      page.here(
        { changes, shown: true, letGo: NOT_ASKED, tendy: NOT_TOLD, captures },
        new AbortController().signal,
      );
    return { page, heard };
  };

  test("a page that says which change of it it read hears how many there were, and a change of another setting of the overlay leaves that count as it was", async () => {
    const { page, heard } = reads();
    const first = await heard(NONE_READ, NONE_READ);
    const waits = heard(first.changes, first.captures!);
    page.changed("others");
    const other = await waits;
    const waitsAgain = heard(other.changes, other.captures!);
    page.changed("captures");
    const own = await waitsAgain;
    expect(
      [first, other, own].map(({ changes, captures }) => [changes, captures]),
    ).toEqual([
      [1, 1],
      [2, 1],
      [3, 2],
    ]);
  });

  test("a stale capture count gets an immediate answer even if the overall count matches", async () => {
    const { heard } = reads();
    const answers: (number | null | undefined)[] = [];
    void heard(1, 0).then((reply) => answers.push(reply.captures));
    await settle();
    expect(answers).toEqual([1]);
  });

  test("a page of an older build, which says nothing of it, is told nothing of it", async () => {
    const { page } = made();
    const told = await page.here(
      { changes: NONE_READ, shown: true, letGo: NOT_ASKED, tendy: NOT_TOLD },
      new AbortController().signal,
    );
    expect(Object.hasOwn(told, "captures")).toBe(false);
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
    clock.advance(PAGE_ANSWERS_WITHIN_MS);
    const answers = [none, await late];
    says({ n: 1, keyboard: "let-go" });
    const next = page.letGo();
    clock.advance(PAGE_ANSWERS_WITHIN_MS);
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
      page.changed("others");
      const told = await heard;
      clock.advance(PAGE_ANSWERS_WITHIN_MS);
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
      value: { changes: 2, letGo: 2, tendy: null, captures: null },
    });
    expect(decodeWith(overlayChanges, old)).toMatchObject({ kind: "decoded" });
  });

  test("a page of an older build, which knows nothing of this, is not woken for it and counts as in use", async () => {
    const { clock, page, heard, says } = asked();
    says(null);
    const answer = page.letGo();
    await settle();
    clock.advance(PAGE_ANSWERS_WITHIN_MS);
    expect([await answer, heard]).toEqual(["used", []]);
  });
});

describe("the overlay's page drawing Home's Tendy as a Tendy at work asks", () => {
  const CORNER: OnScreen = { x: 1300, y: 860 };

  test("a page told to hide it hears so at once, and the asker hears where it stands once the page says it has done it", async () => {
    const { page, drawings, says } = made();
    says(1);
    const stands: (OnScreen | null)[] = [];
    void page.draws("hidden").then((at) => stands.push(at));
    await settle();
    const told = [...drawings];
    says(1, true, NOT_ASKED, { n: told[0]!.n, stands: CORNER });
    await settle();
    expect([told, stands]).toEqual([[{ n: 1, drawn: "hidden" }], [CORNER]]);
  });

  test("asked to show it as it is, the page is told again, so the asker learns where it stands now", async () => {
    const { page, drawings, says } = made();
    says(1);
    const stands: (OnScreen | null)[] = [];
    void page.draws("shown").then((at) => stands.push(at));
    await settle();
    says(1, true, NOT_ASKED, { n: 1, stands: CORNER });
    await settle();
    expect([drawings, stands]).toEqual([[{ n: 1, drawn: "shown" }], [CORNER]]);
  });

  test("a page that has not done it within its time leaves the asker with no place, and one that answers an older telling does not answer the newer", async () => {
    const { clock, page, says } = made();
    says(1);
    const stands: (OnScreen | null)[] = [];
    void page.draws("shown").then((at) => stands.push(at));
    void page.draws("hidden").then((at) => stands.push(at));
    await settle();
    says(1, true, NOT_ASKED, { n: 1, stands: CORNER });
    await settle();
    clock.advance(PAGE_ANSWERS_WITHIN_MS - 1);
    await settle();
    const early = [...stands];
    clock.advance(1);
    await settle();
    expect([early, stands]).toEqual([[CORNER], [CORNER, null]]);
  });

  test("with no page shown nobody waits, though a hidden page still hears, and a page that comes later is told at once how to draw it", async () => {
    const { page, drawings, says } = made();
    const stands = [await page.draws("hidden")];
    says(1, false);
    await settle();
    stands.push(await page.draws("hidden"));
    says(1, true, NOT_ASKED, NOT_TOLD);
    await settle();
    expect([stands, drawings]).toEqual([
      [null, null],
      [
        { n: 1, drawn: "hidden" },
        { n: 2, drawn: "hidden" },
      ],
    ]);
  });

  test("a page of an older build, which says nothing of Home's Tendy, is not woken for it", async () => {
    const { page, answers, says } = made();
    says(1, true, NOT_ASKED, null);
    void page.draws("hidden");
    await settle();
    expect(answers).toEqual([]);
  });
});
