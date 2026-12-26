import {
  isNear,
  saidWords,
  wordsOf,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";

export type Near = {
  readonly rows: readonly number[];
  /** The words those rows say that are near the ones looked for. */
  readonly words: readonly string[];
};

export type WordIndex = {
  readonly near: (
    wanted: readonly string[],
    rows: () => readonly number[],
  ) => Promise<Near>;
};

const ROWS_AT_A_TIME = 500;
const WORDS_AT_A_TIME = 20_000;

// Each word is held against every word the conversation says, so a pasted page is only looked for exactly.
const WORDS_AT_MOST = 20;
const LETTERS_AT_MOST = 40;

const NOTHING: Near = { rows: [], words: [] };

/** Which words each row says. It is made when words are first looked for by it, and rows added since are read then. */
export const wordIndex = (
  clock: Pick<Clock, "setTimeout">,
  count: () => number,
  rowAt: (n: number) => TranscriptRow,
): WordIndex => {
  const numbered = new Map<string, number>();
  const said: Uint32Array[] = [];
  const inTurn = serially();

  const numberOf = (word: string): number => {
    const known = numbered.get(word);
    if (known !== undefined) return known;
    numbered.set(word, numbered.size);
    return numbered.size - 1;
  };

  const letOthersRun = (): Promise<void> =>
    new Promise((go) => void clock.setTimeout(go, 0));

  const readOn = async (): Promise<void> => {
    while (said.length < count()) {
      if (said.length > 0 && said.length % ROWS_AT_A_TIME === 0)
        await letOthersRun();
      const words = wordsOf(saidWords(rowAt(said.length)));
      said.push(
        new Uint32Array(new Set(words.map((one) => numberOf(one.word)))),
      );
    }
  };

  return {
    near: async (looked, rows) => {
      const wanted = [...new Set(looked)];
      if (
        wanted.length === 0 ||
        wanted.length > WORDS_AT_MOST ||
        wanted.some((one) => one.length > LETTERS_AT_MOST)
      )
        return NOTHING;
      await inTurn(readOn);
      const named = [...numbered];
      const nearEach: ReadonlyMap<number, string>[] = [];
      for (const one of wanted) {
        if (nearEach.length > 0 && named.length > WORDS_AT_A_TIME)
          await letOthersRun();
        const near = new Map<number, string>();
        for (const [word, number] of named)
          if (isNear(one, word)) near.set(number, word);
        if (near.size === 0) return NOTHING;
        nearEach.push(near);
      }
      const found = rows().filter((n) =>
        nearEach.every((near) => said[n]?.some((word) => near.has(word))),
      );
      const words = new Set<string>();
      for (const n of found)
        for (const number of said[n]!)
          for (const near of nearEach) {
            const word = near.get(number);
            if (word !== undefined) words.add(word);
          }
      return { rows: found, words: [...words] };
    },
  };
};
