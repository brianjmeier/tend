import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { WordsContext, type Words } from "./markdown";
import { NOTHING_CARRIED, PersonWords } from "./rows";
import { NO_TENDY_REFS } from "./tendy-refs";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const said = (words: string) =>
  render(
    <WordsContext.Provider value={WORDS}>
      <PersonWords
        words={words}
        caption={{ kind: "none" }}
        carried={NOTHING_CARRIED}
        pointed={[]}
        edit={null}
      />
    </WordsContext.Provider>,
  );

test("a person's own message is drawn as markdown: bold is bold, code is code, a link is a link, and line breaks stay", () => {
  const view = said(
    "put **jam** on the `shelf`\nsee [the list](https://tend.dev/list)",
  );
  expect([
    view.container.querySelector("strong")?.textContent,
    view.container.querySelector("code")?.textContent,
    view.getByRole("link", { name: "the list" }).getAttribute("href"),
    view.container.querySelector("p")?.textContent,
  ]).toEqual([
    "jam",
    "shelf",
    "https://tend.dev/list",
    "put jam on the shelf\nsee the list",
  ]);
});

test("a person's list is drawn as a list", () => {
  const view = said("- jam\n- bread");
  expect(
    [...view.container.querySelectorAll("li")].map((item) => item.textContent),
  ).toEqual(["jam", "bread"]);
});
