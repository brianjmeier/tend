import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";

import { realUnpack } from "./real-unpack";

const TEXT = Buffer.from(
  "the gardens, as the phone reads them\n".repeat(9_000),
);
const PACKED = new Uint8Array(deflateRawSync(TEXT));
const unpack = realUnpack()!;

const wordsOf = (bytes: Uint8Array, length: number): Promise<string> =>
  unpack(bytes, length).then(
    () => "unpacked",
    (error: unknown) => (error instanceof Error ? "refused" : "threw"),
  );

test("what was deflated comes back whole when it is as long as was said", async () => {
  expect(Buffer.from(await unpack(PACKED, TEXT.length)).equals(TEXT)).toBe(
    true,
  );
});

test("what is longer or shorter than was said, cut off, or not deflated at all is refused", async () => {
  expect(
    await Promise.all([
      wordsOf(PACKED, TEXT.length - 1),
      wordsOf(PACKED, TEXT.length + 1),
      wordsOf(PACKED.subarray(0, PACKED.length - 5), TEXT.length),
      wordsOf(Uint8Array.from([0xff, 0xff, 0xff]), 3),
    ]),
  ).toEqual(["refused", "refused", "refused", "refused"]);
});
