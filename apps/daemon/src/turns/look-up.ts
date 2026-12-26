import type {
  FoundWords,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { FileError } from "../../../../packages/world/src/index";
import type { Transcript } from "./transcript";

export type LookedThrough = {
  readonly tendy: TendyId;
  readonly pages: Pick<Transcript, "saying" | "near">;
  /** Where the conversation stood when it was forked from, or null for one's own. */
  readonly point: number | null;
};

export const orUnread = <A>(reading: Promise<A>): Promise<A | null> =>
  reading.catch((error: unknown) => {
    if (error instanceof FileError) return null;
    throw error;
  });

/** What is said past a conversation that cannot be read is not drawn either. */
const readEach = async <A>(
  through: readonly LookedThrough[],
  read: (one: LookedThrough) => Promise<A>,
): Promise<readonly (readonly [TendyId, A])[]> => {
  const found: (readonly [TendyId, A])[] = [];
  for (const one of through) {
    const answer =
      one.point === null ? await read(one) : await orUnread(read(one));
    if (answer === null) break;
    found.unshift([one.tendy, answer]);
  }
  return found;
};

/** The messages that say exactly the words. Only when there are none, those that say each word or one near it. */
export const lookedUp = async (
  words: string,
  through: readonly LookedThrough[],
): Promise<FoundWords> => {
  const exact = await readEach(through, ({ pages, point }) =>
    pages.saying(words, point),
  );
  if (exact.some(([, rows]) => rows.length > 0))
    return { found: exact.map(([tendy, rows]) => ({ tendy, rows })), near: [] };
  const near = await readEach(through, ({ pages, point }) =>
    pages.near(words, point),
  );
  return {
    found: near.map(([tendy, { rows }]) => ({ tendy, rows })),
    near: [...new Set(near.flatMap(([, one]) => one.words))],
  };
};
