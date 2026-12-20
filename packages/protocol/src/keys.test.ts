import { expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import {
  base32Of,
  base64UrlOf,
  decodeKeyPair,
  fromBase32,
  fromBase64Url,
  isBase64UrlOf,
  keptKeyPair,
} from "./keys";

test("base32 is lower-case letters and 2 to 7, and reads back to its bytes", () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, at) => at * 13);
  const spelled = base32Of(bytes);
  expect(spelled).toMatch(/^[a-z2-7]{32}$/);
  expect(fromBase32(spelled)).toEqual(bytes);
  expect(base32Of(new TextEncoder().encode("f"))).toBe("my");
  expect(fromBase32("MY")).toBeNull();
  expect(fromBase32("m1")).toBeNull();
});

test("base64url has no padding, and only its own letters read back", () => {
  const bytes = Uint8Array.from([0xfb, 0xff, 0xfe, 0x01]);
  expect(base64UrlOf(bytes)).toBe("-__-AQ");
  expect(fromBase64Url("-__-AQ")).toEqual(bytes);
  for (const text of ["-__-AQ==", "+//+AQ", "not base64!!", "A"])
    expect(fromBase64Url(text)).toBeNull();
});

test("a key pair reads back from what was stored, as the key of its use, and a pair that is not one does not", async () => {
  const { crypto } = fakeWorld(FAKE_START).world;
  const key = await crypto.mint("sign");
  const agree = await crypto.mint("agree");
  const kept = JSON.parse(JSON.stringify(keptKeyPair(key)));
  expect(decodeKeyPair(kept, "sign")).toEqual(key);
  expect(
    decodeKeyPair(JSON.parse(JSON.stringify(keptKeyPair(agree))), "agree"),
  ).toEqual(agree);
  expect(decodeKeyPair(kept, "agree")).toBeNull();
  expect(decodeKeyPair({ ...kept, secret: kept.public }, "sign")).toBeNull();
  expect(decodeKeyPair({ ...kept, public: kept.secret }, "sign")).toBeNull();
  expect(decodeKeyPair({ secret: kept.secret }, "sign")).toBeNull();
  expect(decodeKeyPair(null, "sign")).toBeNull();
  expect(decodeKeyPair({}, "sign")).toBeNull();
});

test("a text holds bytes of a length only when it reads back to exactly that many", () => {
  const spelled = base64UrlOf(new Uint8Array(32).fill(9));
  expect([
    isBase64UrlOf(spelled, 32),
    isBase64UrlOf(spelled, 31),
    isBase64UrlOf(`${spelled}A`, 32),
    isBase64UrlOf(spelled.replace("C", "+"), 32),
    isBase64UrlOf(32, 32),
  ]).toEqual([true, false, false, false, false]);
});
