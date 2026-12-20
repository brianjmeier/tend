import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { heard, seen } from "../../test-support/logo";
import { facedKey, facedWords } from "./key-face";
import { printedFor } from "./keys";

afterEach(cleanup);

const drawn = (node: ReturnType<typeof facedKey>) =>
  render(<span data-at="">{node}</span>).container.querySelector("[data-at]")!;

test("the Tend key is drawn as the logo's sprout T, and a reader hears the key T", () => {
  const at = drawn(facedKey(printedFor("next", "none")));
  expect([seen(at), heard(at)]).toEqual(["[sprout]", "T"]);
});

test("every other key is drawn as it is printed", () => {
  const at = drawn(facedKey(printedFor("start", "⌘")));
  expect([seen(at), heard(at), at.querySelector("svg")]).toEqual([
    "⌘N",
    "⌘N",
    null,
  ]);
});

test("the Tend action's words are drawn as the wordmark, the sprout for the T, and a reader hears Tend; other words are drawn as handed", () => {
  const tend = drawn(facedWords("Tend", "Tend"));
  expect([
    seen(tend),
    heard(tend),
    tend.querySelector("[aria-hidden='true']")!.className.includes("font-hand"),
  ]).toEqual(["[sprout]end", "Tend", true]);
  const other = drawn(facedWords("Rename", <b>Rename</b>));
  expect([seen(other), other.querySelector("b") !== null]).toEqual([
    "Rename",
    true,
  ]);
});
