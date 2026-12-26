import { afterEach, expect, test } from "bun:test";

import { PRESSED_FOR_MS, inUseOn } from "./in-use";

afterEach(() => document.body.replaceChildren());

const pageOf = (html: string): Document => {
  const overlay = document.createElement("div");
  overlay.innerHTML = html;
  document.body.replaceChildren(overlay);
  return document;
};

const MESSAGE = '<textarea aria-label="Message"></textarea>';

const typed = (html: string, words: string): Document => {
  const page = pageOf(html);
  page.querySelector<HTMLTextAreaElement>("textarea")!.value = words;
  return page;
};

const focused = (html: string, on: string): Document => {
  const page = pageOf(html);
  page.querySelector<HTMLElement>(on)!.focus();
  return page;
};

test("the overlay at rest, and an open chat whose empty box has the keyboard, would miss nothing", () => {
  expect([
    inUseOn(pageOf("<button>Talk to Home</button>"), false, Infinity),
    inUseOn(focused(MESSAGE, "textarea"), false, PRESSED_FOR_MS),
    inUseOn(typed(MESSAGE, " \n"), false, PRESSED_FOR_MS),
  ]).toEqual([null, null, null]);
});

test("words in the box or in a card's field, and a file or a quote beside the box, are writing, however long ago they came", () => {
  expect([
    inUseOn(typed(MESSAGE, "Send it"), false, Infinity),
    inUseOn(
      typed(`<textarea aria-label="Other"></textarea>${MESSAGE}`, "No, blue"),
      false,
      Infinity,
    ),
    inUseOn(pageOf(MESSAGE), true, Infinity),
  ]).toEqual(["writing", "writing", "writing"]);
});

test("words left in a search, as in the find bar, are no writing: the search is in use while it has the cursor, and lets go once it has not", () => {
  const found = (on: string): Document => {
    const page = focused(
      `<input type="search" aria-label="Find in messages">${MESSAGE}`,
      on,
    );
    page.querySelector<HTMLInputElement>("[type=search]")!.value = "lockfile";
    return page;
  };
  expect([
    inUseOn(found("[type=search]"), false, Infinity),
    inUseOn(found("textarea"), false, Infinity),
  ]).toEqual(["used", null]);
});

test("an empty field of a card with the keyboard, an open menu, dictation, and a press or a key just now are in use", () => {
  const other = `${MESSAGE}<input type="text"><input type="checkbox">`;
  expect([
    inUseOn(focused(other, "[type=text]"), false, Infinity),
    inUseOn(pageOf(`${MESSAGE}<div data-menu></div>`), false, Infinity),
    inUseOn(pageOf(`${MESSAGE}<div role="dialog"></div>`), false, Infinity),
    inUseOn(
      pageOf(`${MESSAGE}<button aria-label="Stop listening"></button>`),
      false,
      Infinity,
    ),
    inUseOn(focused(MESSAGE, "textarea"), false, PRESSED_FOR_MS - 1),
  ]).toEqual(["used", "used", "used", "used", "used"]);
  expect(inUseOn(pageOf(other), false, Infinity)).toBeNull();
});
