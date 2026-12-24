import "../../test-support/dom";

import { expect, test } from "bun:test";

import { rangesIn } from "./found-marks";

const found = (
  html: string,
  words: string,
  near: readonly string[] = [],
): readonly string[] => {
  const entry = document.createElement("div");
  entry.innerHTML = html;
  return rangesIn(entry, { words, near }).map((range) => range.toString());
};

test("words are marked where the page shows them: across a bold word, in any case, each time, and never in the time above a message", () => {
  expect([
    found("<p>Put the <b>plum</b> jam away</p>", "the plum jam"),
    found("<p>Jam on jam</p>", "JAM"),
    found("<time data-turn-time>10:30 AM</time><p>at 10:30</p>", "10:30"),
    found("<p>src/**/*.ts (all)</p>", "*.ts (a"),
    found("<p>jam</p>", "  "),
  ]).toEqual([["the plum jam"], ["Jam", "jam"], ["10:30"], ["*.ts (a"], []]);
});

test("when no message says the words exactly, each near word is marked whole, whatever its accents or case", () => {
  expect(
    found(
      "<p>The <b>Quince</b> at the cafe\u0301, unquinced</p>",
      "cafe qunice",
      ["quince", "cafe"],
    ),
  ).toEqual(["Quince", "cafe\u0301"]);
});
