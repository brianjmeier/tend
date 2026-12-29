import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";

export const PROMISED_FOR_MS = 10 * 60_000;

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
  readonly waits: (tendy: TendyId, forMs: number) => Promise<void>;
  readonly waitsNoMore: (
    tendy: TendyId,
    words: string | null,
  ) => Promise<boolean>;
  readonly waiting: () => readonly TendyId[];
};

type Owed = { readonly named: readonly string[]; readonly until: number };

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

    runs: async (tendy: TendyId, named: string): Promise<void> => {
      if (of(tendy).includes(named)) await settle(tendy, [named], null);
    },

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

    free: (tendy: TendyId): Promise<boolean> => {
      const named = of(tendy);
      return settle(tendy, named, freeWords(named));
    },

    drop: async (tendy: TendyId): Promise<void> => {
      if (owed.delete(tendy)) await waitsNoMore(tendy, null);
    },

    forget: (tendy: TendyId): void => {
      owed.delete(tendy);
    },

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
