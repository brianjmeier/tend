import { expect, test } from "bun:test";

import { isNear, wordsOf } from "./near-words";

test("a word is near when it starts as wanted, give or take one typo from four letters and two from eight", () => {
  const near = (wanted: string, ...words: readonly string[]) =>
    words.filter((word) => isNear(wanted, word));
  expect([
    near("jam", "jam", "jamb", "ham", "jar"),
    near("shel", "shelf", "shell", "shale", "help"),
    near("quince", "qunice", "quine", "quiince", "quinxe", "quxnxe", "since"),
    near("convresatoin", "conversation", "conversion"),
    near("andy", "and", "andy", "andi"),
    near("กน", "กิน", "กนก"),
  ]).toEqual([
    ["jam", "jamb"],
    ["shelf", "shell", "shale"],
    ["qunice", "quine", "quiince", "quinxe"],
    ["conversation"],
    ["andy", "andi"],
    ["กนก"],
  ]);
});

test("two typos can shorten, lengthen or reorder the matching prefix", () => {
  expect(isNear("abcdxyef", "abcdef")).toBe(true);
  expect(isNear("abcdxyef", "abcde")).toBe(false);
  expect(isNear("abcdxyef", "acbdyxefmore")).toBe(true);
  expect(isNear("abcdxyef", "acbdyzefmore")).toBe(false);
  expect(isNear("aabbccdd", "aaabbbccddmore")).toBe(true);
  expect(isNear("aabbccdd", "aaabbbcccddmore")).toBe(false);
});

test("a swap consumes both letters, so another typo must be outside the pair", () => {
  expect(isNear("xcaefghi", "xacbefghi")).toBe(true);
  expect(isNear("xcaefghi", "xabcefghi")).toBe(false);
});

test("the typo allowance counts UTF-16 code units, even in mixed scripts", () => {
  expect(isNear("a世界bcdef", "a界世bcdeg")).toBe(true);
  expect(isNear("abc😀de", "abc😆de")).toBe(true);
  expect(isNear("abc😀de", "abcx😆de")).toBe(false);
  expect(isNear("abc😀def", "abcx😆def")).toBe(true);
});

test("words are read whatever their case or accents, each where it stands in the text", () => {
  const text = "Café-CRE\u0301ME 42, ー 日本";
  expect(
    wordsOf(text).map(({ word, from, to }) => [word, text.slice(from, to)]),
  ).toEqual([
    ["cafe", "Café"],
    ["creme", "CRE\u0301ME"],
    ["42", "42"],
    ["日本", "日本"],
  ]);
});
