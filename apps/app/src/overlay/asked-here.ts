import type { Client } from "../../../../packages/client/src/index";
import {
  decodeWith,
  list,
  SayId,
  type Decoder,
} from "../../../../packages/protocol/src/index";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";

export const ASKED_KEY = "tend.overlay.asked";

const KEPT = 16;

/** The last ids of a kind, kept over a reload. */
export const lastIds = <T>(place: Place, id: Decoder<T>) => ({
  read: (): readonly T[] => {
    const kept = decodeWith(list(id), readKept(place));
    return kept.kind === "decoded" ? kept.value : [];
  },
  write: (ids: readonly T[]): void => writeKept(place, ids.slice(-KEPT)),
});

export type AskedHere = {
  readonly client: Client;
  readonly has: (id: SayId) => boolean;
};

/** Remembers which words to Home went out through this client, a reload included. */
export const askedHere = (client: Client, place: Place): AskedHere => {
  const kept = lastIds(place, SayId);
  let asked = kept.read();
  const call: Client["call"] = (name, input, ...rest) => {
    if (name === "tendies.say" || name === "overlay.speak") {
      const { id } = input as { readonly id: SayId };
      asked = [...asked.filter((one) => one !== id), id].slice(-KEPT);
      kept.write(asked);
    }
    return client.call(name, input, ...rest);
  };
  return { client: { ...client, call }, has: (id) => asked.includes(id) };
};
