import {
  decodeWith,
  nullable,
  struct,
  text,
  whole,
  words,
  type Chip,
  type Tend,
} from "tend";

import { gardenOf } from "./tender";

import { heldKey } from "./asked";
import type { PrRef } from "./reads";
import { keyOf, type Tending } from "./record";
import { noLongerOpen } from "./open-pulls";
import { markStand } from "./stand";
import { WAIT_TONES } from "./wait-tones";

type Status = {
  readonly ref: PrRef;
  readonly chip: Chip | null;
  readonly at: number;
};

const status = struct<Status>({
  ref: struct<PrRef>({ owner: text, repo: text, number: whole }),
  chip: nullable(struct<Chip>({ words: text, tone: words(WAIT_TONES) })),
  at: whole,
});

const prefix = (garden: string): string => `word:${garden}:`;

const key = (garden: string, ref: PrRef): string => prefix(garden) + keyOf(ref);

export const terminal = (state: "merged" | "closed"): Chip => ({
  words: state,
  tone: state === "merged" ? "ok" : "plain",
});

export const rememberWord = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  chip: Chip | null,
): Promise<void> => {
  const gardens = new Set([
    tend.caller.garden,
    await gardenOf(tend, tending),
    tending?.tendy,
  ]);
  const value: Status = {
    ref: { owner: ref.owner, repo: ref.repo, number: ref.number },
    chip,
    at: tend.world.clock.now(),
  };
  for (const garden of gardens) {
    if (garden) {
      const name = key(garden, ref);
      const was = await read(tend, name);
      if (
        chip === null ||
        was?.chip?.words !== chip.words ||
        was.chip.tone !== chip.tone
      )
        await tend.store.put(name, value);
    }
  }
};

export const finishWord = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  state: "merged" | "closed",
): Promise<void> => {
  await markStand(tend, ref, null);
  await noLongerOpen(tend, ref);
  await tend.store.remove(heldKey(ref));
  await rememberWord(tend, ref, tending, terminal(state));
};

const read = async (tend: Tend, name: string): Promise<Status | null> => {
  const decoded = decodeWith(status, await tend.store.get(name));
  return decoded.kind === "decoded" && decoded.value.chip?.words !== "Manual"
    ? decoded.value
    : null;
};

export const rememberedWord = (
  tend: Tend,
  ref: PrRef,
): Promise<Status | null> => read(tend, key(tend.caller.garden, ref));

export const rememberedRefs = async (
  tend: Tend,
  number: number,
): Promise<readonly PrRef[]> => {
  const keys = (await tend.store.keys()).filter(
    (name) =>
      name.startsWith(prefix(tend.caller.garden)) &&
      name.endsWith("#" + number),
  );
  const records = await Promise.all(keys.map((name) => read(tend, name)));
  return records.flatMap((one) =>
    one === null || one.chip === null ? [] : [one.ref],
  );
};
