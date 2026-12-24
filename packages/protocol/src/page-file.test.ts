import { expect, test } from "bun:test";

import { OUTSIDE_SHOWN_CHARS, outsideWords } from "./page-file";

test("the words naming outside addresses show at most five, each cut to a short line, however long the file wrote it", () => {
  const long = `https://fonts.example/${"a".repeat(8 * 1024 * 1024)}.css`;
  const words = outsideWords([
    long,
    "logo.png",
    "b.css",
    "c.css",
    "d.css",
    "e.css",
    "f.css",
  ]);
  expect([
    words.length < 1_200,
    words.includes(`${long.slice(0, OUTSIDE_SHOWN_CHARS - 1)}…`),
    words.includes("logo.png"),
    words.includes("and 2 more"),
    words.startsWith("this design asks for 7 addresses outside its file"),
  ]).toEqual([true, true, true, true, true]);
});
