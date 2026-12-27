import { describe, expect, test } from "bun:test";

import { lineBytes, lines } from "./lines";

type Chunk = string | Uint8Array;

const streamOf = (chunks: readonly Chunk[]): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks)
        controller.enqueue(
          typeof chunk === "string" ? encoder.encode(chunk) : chunk,
        );
      controller.close();
    },
  });
};

const collected = async (chunks: readonly Chunk[]): Promise<string[]> => {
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

  test("keeps split UTF-8 and flushes an incomplete character only at EOF", async () => {
    const bytes = new TextEncoder()
      .encode("Сад 🌿\r\n\r\nline\rinside\nlast 🌿")
      .slice(0, -1);
    for (let width = 1; width <= bytes.length; width++) {
      const chunks = [];
      for (let at = 0; at < bytes.length; at += width)
        chunks.push(bytes.subarray(at, at + width));
      expect(await collected(chunks)).toEqual([
        "Сад 🌿",
        "",
        "line\rinside",
        "last \ufffd",
      ]);
    }
    expect(await collected(["end", "\r"])).toEqual(["end\r"]);
  });

  test("releases the reader when the caller stops inside a chunk", async () => {
    const stream = streamOf(["fir", "st\nsecond\npartial"]);
    const reading = lines(stream);
    expect((await reading.next()).value).toBe("first");
    await reading.return(undefined);
    expect(stream.locked).toBe(false);
    expect((await reading.next()).done).toBe(true);
  });

  test("keeps long fragmented lines in order across CRLF and EOF", async () => {
    const parts = Array.from(
      { length: 1024 },
      (_, i) => `${i} ${"a".repeat(1024)}`,
    );
    const tail = Array.from({ length: 5_000 }, (_, i) => `${i}🌿`);
    expect(await collected([...parts, "\r", "\nnext\n", ...tail])).toEqual([
      parts.join(""),
      "next",
      tail.join(""),
    ]);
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
