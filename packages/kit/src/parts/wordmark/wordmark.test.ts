import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Wordmark } from "./wordmark";

test("a Wordmark names its words, one of the kit's glyphs, and whether the glyph sits beside the words or stands in for their first letter, and holds nothing", () => {
  expect(said(inStack('Wordmark("Tend", "sprout", "beside")'))).toEqual([]);
  expect(said(inStack('Wordmark("Tend", "sprout", "initial")'))).toEqual([]);
  expect(said(inStack('Wordmark("Tend", "leaf", "beside")'))).toEqual([]);
});

test("a Wordmark without words, with a glyph the kit lacks, or without saying where its glyph sits is a problem", () => {
  expect(said(inStack('Wordmark("", "sprout", "beside")')).length).toBe(1);
  expect(said(inStack('Wordmark("Tend", "tulip", "beside")')).length).toBe(1);
  expect(said(inStack('Wordmark("Tend", "sprout")')).length).toBe(1);
  expect(said(inStack('Wordmark("Tend", "sprout", "above")')).length).toBe(1);
});

test("its sample shows the glyph beside the words and in place of their first letter, and draws Tend only as the logo, its sprout as the initial", () => {
  expect(said(Wordmark.sample.text)).toEqual([]);
  expect(
    ["beside", "initial"].map((at) =>
      Wordmark.sample.text.includes(`", "${at}")`),
    ),
  ).toEqual([true, true]);
  expect(Wordmark.sample.text.match(/Wordmark\("Tend", [^)]*\)/g)).toEqual([
    'Wordmark("Tend", "sprout", "initial")',
  ]);
});
