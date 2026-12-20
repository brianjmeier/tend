import { describe, expect, test } from "bun:test";

import { lineBytes, lines } from "./lines";

const streamOf = (chunks: readonly string[]): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
};

const collected = async (chunks: readonly string[]): Promise<string[]> => {
  const out: string[] = [];
  for await (const line of lines(streamOf(chunks))) out.push(line);
  return out;
};

describe("line splitting over byte streams", () => {
  test("splits LF and CRLF lines across arbitrary chunk boundaries and keeps trailing text without a newline", async () => {
    expect(
      await collected(["first\nsec", "ond\r\nthird", "\r", "\nfourth"]),
    ).toEqual(["first", "second", "third", "fourth"]);
    expect(await collected(["\n\r\nonly\n"])).toEqual(["", "", "only"]);
  });

  test("handles large multi-line chunks accurately", async () => {
    const expected = Array.from(
      { length: 2_000 },
      (_, i) => `{"index":${i},"text":"line-${i}"}`,
    );
    const burst = `${expected.join("\n")}\n`;
    expect(
      await collected([burst.slice(0, 12_345), burst.slice(12_345)]),
    ).toEqual(expected);
  });

  test("encodes a line with a trailing newline", () => {
    expect(new TextDecoder().decode(lineBytes("hello"))).toBe("hello\n");
  });
});
