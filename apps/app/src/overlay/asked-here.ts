import type { Client } from "../../../../packages/client/src/index";
import {
  CallId,
  decodeWith,
  list,
  SayId,
  struct,
  type Decoder,
} from "../../../../packages/protocol/src/index";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";

export const ASKED_KEY = "tend.overlay.asked";

const KEPT = 16;

export const lastOf = <T>(place: Place, one: Decoder<T>) => ({
  read: (): readonly T[] => {
    const kept = decodeWith(list(one), readKept(place));
    return kept.kind === "decoded" ? kept.value : [];
  },
  write: (all: readonly T[]): void => writeKept(place, all.slice(-KEPT)),
});

export type Asked = {
  readonly id: SayId;
  readonly before: readonly CallId[];
};

const askedOf = struct<Asked>({ id: SayId, before: list(CallId) });

export type AskedHere = {
  readonly client: Client;
  readonly find: (id: SayId) => Asked | null;
};

export const askedHere = (
  client: Client,
  place: Place,
  cardsHere: () => readonly CallId[],
): AskedHere => {
  const kept = lastOf(place, askedOf);
  let asked = kept.read();
  const find = (id: SayId): Asked | null =>
    asked.find((one) => one.id === id) ?? null;
  const call: Client["call"] = (name, input, ...rest) => {
    if (name === "tendies.say" || name === "overlay.speak") {
      const { id } = input as { readonly id: SayId };
      const now = find(id) ?? { id, before: cardsHere() };
      asked = [...asked.filter((one) => one !== now), now].slice(-KEPT);
      kept.write(asked);
    }
    return client.call(name, input, ...rest);
  };
  return { client: { ...client, call }, find };
};
