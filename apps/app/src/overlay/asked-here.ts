import type { Client } from "../../../../packages/client/src/index";
import {
  decodeWith,
  list,
  SayId,
} from "../../../../packages/protocol/src/index";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";

export const ASKED_KEY = "tend.overlay.asked";

const KEPT = 16;

export type AskedHere = {
  readonly client: Client;
  readonly has: (id: SayId) => boolean;
};

/** Remembers which words to Home went out through this client, a reload included. */
export const askedHere = (client: Client, place: Place): AskedHere => {
  const kept = decodeWith(list(SayId), readKept(place));
  let asked = kept.kind === "decoded" ? kept.value : [];
  const call: Client["call"] = (name, input, ...rest) => {
    if (name === "tendies.say" || name === "overlay.speak") {
      const { id } = input as { readonly id: SayId };
      asked = [...asked.filter((one) => one !== id), id].slice(-KEPT);
      writeKept(place, asked);
    }
    return client.call(name, input, ...rest);
  };
  return { client: { ...client, call }, has: (id) => asked.includes(id) };
};
