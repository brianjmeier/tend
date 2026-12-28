import { expect, test } from "bun:test";

import { manualClock } from "../../../../packages/world/src/fake";
import type { DraftHeld } from "../../../../packages/protocol/src/index";
import { keptDraft } from "../../test-support/drafts";
import { draftKeeper, type DraftFound, type DraftRefused } from "./draft";

const CUT: DraftRefused = { kind: "refused", by: "line", why: "no line" };

const NOTHING: DraftHeld = { version: "", draft: "" };

const OLDER = "older-words";

const drawsOf = (seed: number): ((below: number) => number) => {
  let at = seed;
  return (below) => {
    at = (at * 1664525 + 1013904223) >>> 0;
    return Math.floor((at / 2 ** 32) * below);
  };
};

const turns = async (): Promise<void> => {
  for (let n = 0; n < 8; n += 1) await Promise.resolve();
};

const wordsIn = (text: string): readonly string[] =>
  text.split(/\s+/).filter((word) => word !== "");

/** One computer and some screens whose lines are slow, drop and lose answers, while words are typed letter by letter, sent, and chats left and opened. */
const lostIn = async (
  seed: number,
  screens: number,
): Promise<readonly string[]> => {
  const draw = drawsOf(seed);
  const clock = manualClock(0);
  const computer = keptDraft(OLDER);
  const typed = [OLDER];
  const letGo = new Set<string>();
  let isOver = false;
  const screenOf = () => {
    const page = { draft: "", up: true, open: true };
    const over = (done: () => DraftHeld) =>
      new Promise<DraftFound | DraftRefused>((resolve) => {
        const isLost = draw(8) === 0 && !isOver;
        const arrives = page.up;
        clock.setTimeout(
          () => {
            const found = arrives ? done() : NOTHING;
            clock.setTimeout(
              () =>
                resolve(!arrives || isLost ? CUT : { kind: "held", ...found }),
              draw(400),
            );
          },
          50 + draw(400),
        );
      });
    const keeper = draftKeeper(
      {
        read: () => over(computer.held),
        replace: (version, words) =>
          over(() => computer.replace(version, words)),
        canKeep: () => true,
        refused: () => {},
        changed: (words) => {
          page.draft = words;
        },
      },
      "",
      clock,
    );
    return { page, keeper };
  };
  const all = Array.from({ length: screens }, screenOf);
  const passes = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= 40) {
      clock.advance(40);
      await turns();
    }
  };
  const typesIn = async ({
    page,
    keeper,
  }: (typeof all)[number]): Promise<void> => {
    const word = `the${typed.length}rd`;
    typed.push(word);
    for (const letter of page.draft === "" ? word : ` ${word}`) {
      page.draft += letter;
      keeper.edit(page.draft);
      await passes(draw(4) === 0 ? 480 : 80);
    }
  };
  all.forEach(({ keeper }) => keeper.open());
  for (let step = 0; step < 14; step += 1) {
    const screen = all[draw(all.length)]!;
    const { page, keeper } = screen;
    const act = draw(10);
    if (act < 6 && page.open) await typesIn(screen);
    if (act === 6 && page.open) {
      wordsIn(page.draft).forEach((word) => letGo.add(word));
      page.draft = "";
      keeper.edit("");
    }
    if (act === 7 || act === 8) {
      if (page.open) keeper.leave();
      else keeper.open();
      page.open = !page.open;
    }
    if (act === 9) {
      page.up = !page.up;
      keeper.line(page.up);
    }
    await passes(draw(5) === 0 ? 3_000 : draw(500));
  }
  isOver = true;
  for (const { page, keeper } of all) {
    page.up = true;
    keeper.open();
    keeper.line(true);
  }
  await passes(20_000);
  const left = wordsIn(computer.draft);
  return typed.filter((word) => !letGo.has(word) && !left.includes(word));
};

test.each([1, 2, 3])(
  "with %d screens on lines that are slow, drop and lose answers, no word typed or kept from before goes missing",
  async (screens) => {
    const lost = await Promise.all(
      Array.from({ length: 80 }, async (_, seed) => ({
        seed: seed + 1,
        words: await lostIn(seed + 1, screens),
      })),
    );
    expect(lost.filter(({ words }) => words.length > 0)).toEqual([]);
  },
);
