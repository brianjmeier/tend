import { expect, test } from "bun:test";

import { systemVerifying } from "./crypto";
import { cryptographyOf } from "./post-quantum";
import { seededRandom } from "./fake";

const WORDS = new TextEncoder().encode("tend-route-claim/3.relay.example");

test("the relay's verifier, which needs nothing installed, holds a signature the phone and daemon make, and refuses other words, another key, and a key or signature that is not one", async () => {
  const crypto = cryptographyOf(seededRandom(3n));
  const key = await crypto.mint("sign");
  const other = await crypto.mint("sign");
  const signature = await crypto.sign(key.secret, WORDS);
  const changed = signature.slice();
  changed[0] = (changed[0] ?? 0) ^ 1;
  expect(
    await Promise.all([
      systemVerifying.verify(key.public, WORDS, signature),
      systemVerifying.verify(key.public, WORDS.subarray(1), signature),
      systemVerifying.verify(other.public, WORDS, signature),
      systemVerifying.verify(key.public, WORDS, changed),
      systemVerifying.verify(key.public.subarray(1), WORDS, signature),
      systemVerifying.verify(key.public, WORDS, signature.subarray(1)),
    ]),
  ).toEqual([true, false, false, false, false, false]);
});
