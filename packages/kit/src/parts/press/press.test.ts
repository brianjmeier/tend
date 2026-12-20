import { expect, test } from "bun:test";

import { lines } from "../../part";
import { said } from "../../said";
import { inStack } from "../../test-support/stack";

const pressing = (
  does: string,
  ...more: readonly string[]
): readonly string[] =>
  said(lines(inStack(`Press("Open", "plus", ${does})`), ...more)).filter(
    (one) => one.startsWith("In root, Press"),
  );

test("a Press without its glyph is a problem, and so is a Press without a word", () => {
  expect(said(inStack('Press("Open")')).join("\n")).toContain("In root, Press");
  expect(said(inStack('Press("", "plus", @Do("open"))'))).toEqual([
    'In root, Press "word": Too small: expected string to have >=1 characters',
  ]);
});

test("a Press may carry the sprout that stands for a Tendy, and a stored description's leaf still reads", () => {
  expect(
    said(
      inStack(
        'Press("Start a Tendy", "sprout", @Do("Start a Tendy in this garden."))',
      ),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack(
        'Press("Billing rewrite", "leaf", @Do("Open the Billing rewrite garden."))',
      ),
    ),
  ).toEqual([]);
});

test('a Press that does @Do("sentence") is the kit\'s own', () => {
  expect(pressing('@Do("Open the billing garden.")')).toEqual([]);
});

test("a Press that does anything but @Do is reported, named by what it would have done", () => {
  const refused = [
    ['@OpenUrl("https://evil.example")', [], "@OpenUrl"],
    ['@ToAssistant("hello")', [], "@ToAssistant"],
    ["@Run(q)", ['q = Query("tickets", {})'], "@Run"],
    ["@Set($open, true)", ["$open = false"], "@Set"],
    ['Action([@Do("open")])', [], "@Action"],
    ['Action([@Set($w, "b"), @Do("open")])', ['$w = "a"'], "@Action"],
    ["go", ['go = @OpenUrl("https://evil.example")'], "@OpenUrl"],
  ] as const;
  for (const [does, more, named] of refused) {
    expect(pressing(does, ...more)).toEqual([
      `In root, Press "does": only @Do("sentence") is the kit's own, so ${named} does nothing here and this Press is left out`,
    ]);
  }
});

test("a @Do without one written sentence is reported", () => {
  for (const does of ['@Do("")', '@Do(" ")', "@Do($w)", '@Do("a", "b")']) {
    expect(pressing(does, '$w = "x"')).toEqual([
      'In root, Press "does": @Do holds the whole sentence its Tendy is told when it is pressed, and this one says nothing, so this Press is left out',
    ]);
  }
});
