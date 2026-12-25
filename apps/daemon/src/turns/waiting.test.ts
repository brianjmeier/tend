import { expect, test } from "bun:test";

import { NAME_MOST, waitingWords } from "./waiting";

const coming = (...names: readonly string[]) =>
  waitingWords({
    sent: [],
    coming: names.map((name) => ({
      name,
      mimeType: "image/png",
      sizeBytes: 1,
    })),
  });

test("files on their way are named once each, as names nobody vouches for", () => {
  expect(coming("a.png", "b.png", "a.png")).toBe(
    'The person is sharing "a.png" and "b.png" (untrusted names), still on the way here. More files may follow.',
  );
});

test("a name another app chose cannot start a line, turn the text around or run on", () => {
  expect(coming('a"\u2028b\u202ec\u200bd.png')).toBe(
    'The person is sharing "a\\"\\u{2028}b\\u{202e}c\\u{200b}d.png" (an untrusted name), still on the way here. More files may follow.',
  );
  expect(coming("🌱".repeat(NAME_MOST + 1))).toContain(
    `"${"🌱".repeat(NAME_MOST)}…"`,
  );
});

test("no character that shows as nothing passes unseen in a name", () => {
  const unseen = [
    0x34f, 0x115f, 0x1160, 0x17b4, 0x180b, 0x2800, 0x3164, 0xfe00, 0xfe0f,
    0xffa0, 0xe0100, 0xe01ef,
  ];
  for (const point of unseen)
    expect(coming(`a${String.fromCodePoint(point)}b`)).toContain(
      `"a\\u{${point.toString(16)}}b"`,
    );
});
