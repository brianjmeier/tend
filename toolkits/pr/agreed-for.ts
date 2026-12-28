import { decodeWith, flag, struct, whole, type Json, type Tend } from "tend";

/** The pull request that what is agreed for a branch is for: the last one Tend saw open there, or saw merge. */
type AgreedFor = { readonly number: number; readonly merged: boolean };

const agreedFor = struct<AgreedFor>({ number: whole, merged: flag });

const keyFor = (agreement: string): string => `agreed-for:${agreement}`;

/** Passes what is agreed under a key on to a pull request that is open. */
export const agreedForOpen = async (
  tend: Pick<Tend, "store">,
  agreement: string,
  number: number,
): Promise<void> => {
  const now: AgreedFor = { number, merged: false };
  const key = keyFor(agreement);
  if (JSON.stringify(await tend.store.get(key)) !== JSON.stringify(now))
    await tend.store.put(key, now);
};

/** Forgets what was agreed for a pull request once it merged, unless it is a later one's by now. */
export const endAgreedFor = async (
  tend: Pick<Tend, "store">,
  agreement: string,
  number: number,
): Promise<void> => {
  const key = keyFor(agreement);
  await tend.store.transact((store) => {
    const read = decodeWith(agreedFor, store.get(key));
    const isLater =
      read.kind === "decoded" &&
      (read.value.number > number ||
        (read.value.number === number && read.value.merged));
    return isLater
      ? new Map<string, Json | null>()
      : new Map<string, Json | null>([
          [agreement, null],
          [key, { number, merged: true }],
        ]);
  });
};
