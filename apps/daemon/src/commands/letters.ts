import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";

/** How long a promise stands without being renewed. */
export const PROMISED_FOR_MS = 10 * 60_000;

/** How long a Tendy that was told it is its turn has to run its command. */
export const CALLED_FOR_MS = 3 * 60_000;

const listed = (named: readonly string[]): string =>
  named.map((one) => `\`${one}\``).join(" and ");

const turnWords = (first: string, others: readonly string[]): string =>
  `It is your turn: run \`${first}\` now. The place is yours for ${CALLED_FOR_MS / 60_000} minutes. If you no longer need it, do nothing.${others.length === 0 ? "" : ` Tend writes to you again for ${listed(others)}.`}`;

const freeWords = (named: readonly string[]): string =>
  `No command waits in line here now, so run ${listed(named)} if you still need ${named.length === 1 ? "it" : "them"}.`;

const FORGOTTEN =
  "Tend started again or you moved to another machine, and your place in line went with it. Run your command again if you still need it.";

export type LetterPorts = {
  readonly clock: Pick<Clock, "monotonic">;
  /** The Tendy waits for a letter, for this long unless it is said again. */
  readonly waits: (tendy: TendyId, forMs: number) => Promise<void>;
  /** It waits no longer, and reads these words if there are any. False when they did not reach it. */
  readonly waitsNoMore: (
    tendy: TendyId,
    words: string | null,
  ) => Promise<boolean>;
  /** Every Tendy of this machine that waits for a letter by Tend's own record. */
  readonly waiting: () => readonly TendyId[];
};

type Owed = { readonly named: readonly string[]; readonly until: number };

/** Who was told "Tend writes to you", and for which commands. Whoever is in here is written to, runs the command, or stops waiting. */
export const letters = ({
  clock,
  waits,
  waitsNoMore,
  waiting,
}: LetterPorts) => {
  const owed = new Map<TendyId, Owed>();

  const of = (tendy: TendyId): readonly string[] =>
    owed.get(tendy)?.named ?? [];

  const waitsFor = async (
    tendy: TendyId,
    named: readonly string[],
  ): Promise<void> => {
    owed.set(tendy, { named, until: clock.monotonic() + PROMISED_FOR_MS });
    await waits(tendy, PROMISED_FOR_MS);
  };

  // It is owed until the words are out, so one that did not go is sent again, and one owed meanwhile stays.
  const settle = async (
    tendy: TendyId,
    named: readonly string[],
    words: string | null,
  ): Promise<boolean> => {
    if (!(await waitsNoMore(tendy, words))) return false;
    const left = of(tendy).filter((one) => !named.includes(one));
    if (left.length > 0) await waitsFor(tendy, left);
    else owed.delete(tendy);
    return true;
  };

  return {
    of,
    all: (): readonly TendyId[] => [...owed.keys()],

    promise: (tendy: TendyId, named: string): Promise<void> => {
      const already = of(tendy);
      return waitsFor(
        tendy,
        already.includes(named) ? already : [...already, named],
      );
    },

    /** It runs this command, so there is nothing left to write about it. */
    runs: async (tendy: TendyId, named: string): Promise<void> => {
      if (of(tendy).includes(named)) await settle(tendy, [named], null);
    },

    /** Its turn has come for the command it waited for the longest. */
    call: (
      tendy: TendyId,
      reserve: (words: string) => void,
    ): Promise<boolean> => {
      const [first, ...others] = of(tendy);
      if (first === undefined) return Promise.resolve(false);
      const words = turnWords(first, others);
      reserve(words);
      return settle(tendy, [first], words);
    },

    /** Nothing holds its commands back any more. */
    free: (tendy: TendyId): Promise<boolean> => {
      const named = of(tendy);
      return settle(tendy, named, freeWords(named));
    },

    /** It was stopped, so it waits for nothing and nothing wakes it. */
    drop: async (tendy: TendyId): Promise<void> => {
      if (owed.delete(tendy)) await waitsNoMore(tendy, null);
    },

    /** It ended, or runs on another machine now. */
    forget: (tendy: TendyId): void => {
      owed.delete(tendy);
    },

    /** Keeps every promise standing, and ends one that nobody here knows of. */
    keep: async (): Promise<void> => {
      for (const [tendy, { named, until }] of [...owed])
        if (until - clock.monotonic() < PROMISED_FOR_MS / 2)
          await waitsFor(tendy, named);
      for (const tendy of waiting())
        if (!owed.has(tendy)) await waitsNoMore(tendy, FORGOTTEN);
    },
  };
};

export type Letters = ReturnType<typeof letters>;
