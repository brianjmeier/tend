import { afterEach, describe, expect, test } from "bun:test";

import { QUOTE_CHARS, type On } from "../../../../packages/protocol/src/index";
import { selectedSpot } from "./frame-words";
import { blocksOf } from "./blocks";
import { onAt, placeIn, placeOn, quoteOf } from "./element";

const PAGE = [
  "# Rounding",
  "",
  "Round **half to even** on every `invoice` line.",
  "",
  "- Line totals round once.",
  "- Credits too.",
  "",
  "## Credits",
  "",
  "Credits round the [same way](https://example.test).",
].join("\n");

const element = (selector: string, quote: string): On => ({
  kind: "element",
  selector,
  quote,
});

afterEach(() => document.body.replaceChildren());

const card = (html: string): HTMLElement => {
  const made = document.createElement("article");
  made.innerHTML = html;
  document.body.replaceChildren(made);
  return made;
};

describe("a quote", () => {
  test("is the selected words when there are any, else the block's own, with its spaces made single", () => {
    expect(quoteOf("Round half  to\neven", "half  to\neven")).toBe(
      "half to even",
    );
    expect(quoteOf("Round half  to\neven", "  ")).toBe("Round half to even");
  });

  test("is cut to what the wire carries", () => {
    expect(quoteOf("a".repeat(QUOTE_CHARS + 20), "")).toHaveLength(QUOTE_CHARS);
  });
});

describe("where a thread is shown", () => {
  const blocks = blocksOf(PAGE);

  test("on the page as a whole is shown with the page", () => {
    expect(placeOn({ kind: "page" }, blocks)).toEqual({
      kind: "whole",
      changed: false,
    });
  });

  test("is the block its selector names while that block still holds the quote", () => {
    expect(placeOn(element("p:nth-of-type(2)", "Credits"), blocks)).toEqual({
      kind: "element",
      index: 4,
    });
  });

  test("is the tightest element that holds the quote when the named one no longer does", () => {
    const redrawn = blocksOf(`# Added above\n\n${PAGE}`);
    expect(
      placeOn(element("p:nth-of-type(1)", "half to even"), redrawn),
    ).toEqual({ kind: "element", index: 2 });
  });

  test("is the page, saying the words changed, when no block holds the quote", () => {
    expect(placeOn(element("p:nth-of-type(1)", "half up"), blocks)).toEqual({
      kind: "whole",
      changed: true,
    });
  });

  test("reads the quote with its spaces made single", () => {
    expect(
      placeOn(element("ul:nth-of-type(1)", "once.\nCredits"), blocks),
    ).toEqual({ kind: "element", index: 2 });
  });
});

describe("an element of a card", () => {
  test("a comment saved with the old leading shortcut keeps its option pin only while its words still match", () => {
    const selector = '[data-comment-element="option Per plan of question 1"]';
    const held = card(
      '<div data-comment-element="option Per plan of question 1"><button data-option="B">Per plan<span aria-hidden="true"><kbd>B</kbd></span> One limit.</button></div>',
    );
    const prior = element(selector, "B Per plan One limit.");
    expect(placeIn(held, prior).kind).toBe("element");
    expect(onAt(held, held.querySelector("button")!, "", ":scope")).toEqual(
      element(selector, "Per plan One limit."),
    );
    expect(placeIn(held, element(selector, "B Per plan Two limits."))).toEqual({
      kind: "whole",
      changed: true,
    });
    expect(placeIn(held, element("", "B Per plan One limit."))).toEqual({
      kind: "whole",
      changed: true,
    });
  });

  test("pressed or selected, it is named by its path in the card and quotes its words", () => {
    const held = card(
      "<div><p>2 of 6 slices shipped.</p><ul><li>Soil tests</li><li>Bean rows</li></ul></div>",
    );
    const row = held.querySelectorAll("li")[1]!;
    expect([
      onAt(held, row.firstChild!, "", ":scope"),
      onAt(held, row.firstChild!, "Bean", ":scope"),
      onAt(held, held, "", ":scope"),
    ]).toEqual([
      element(
        ":scope > div:nth-of-type(1) > ul:nth-of-type(1) > li:nth-of-type(2)",
        "Bean rows",
      ),
      element(
        ":scope > div:nth-of-type(1) > ul:nth-of-type(1) > li:nth-of-type(2)",
        "Bean",
      ),
      { kind: "page" },
    ]);
  });

  test("stays on its words when the card draws one more paragraph above it, and falls back to the card, saying so, when its words are gone", () => {
    const on = element(
      ":scope > div:nth-of-type(1) > p:nth-of-type(1)",
      "2 of 6 slices shipped.",
    );
    const redrawn = card(
      "<div><p>A new line above.</p><p>2 of 6 slices shipped.</p></div>",
    );
    const placed = placeIn(redrawn, on);
    const gone = placeIn(card("<div><p>3 of 6 slices shipped.</p></div>"), on);
    expect([
      placed.kind === "element" ? placed.element.textContent : null,
      placed.kind === "element" ? placed.selector : null,
      gone,
    ]).toEqual([
      "2 of 6 slices shipped.",
      ":scope > div:nth-of-type(1) > p:nth-of-type(2)",
      { kind: "whole", changed: true },
    ]);
  });

  test("a mark the card names is found by its name, and an agent's comment that quotes words alone is found by them", () => {
    const held = card(
      '<div data-comment-element="question 1"><p>Ship it?</p><div data-comment-element="option Yes of question 1"><button>Yes</button></div></div>',
    );
    const marked = placeIn(
      held,
      element('[data-comment-element="option Yes of question 1"]', "Yes"),
    );
    const quoted = placeIn(held, element("", "Ship it?"));
    expect([
      marked.kind === "element"
        ? marked.element.getAttribute("data-comment-element")
        : null,
      quoted.kind === "element" ? quoted.element.tagName : null,
    ]).toEqual(["option Yes of question 1", "P"]);
  });
});

test("a selection in an HTML drawing keeps the words and the relative point, including after zoom", () => {
  const spot = selectedSpot(
    "  invoice   lines   ",
    { left: 120, bottom: 90 },
    { width: 600, height: 240 },
  );
  expect(spot).toEqual({
    kind: "spot",
    words: "invoice lines",
    heading: "",
    x: 20,
    y: 37.5,
  });
});

test("a card label outside a paragraph takes a quote and the pin returns to that label", () => {
  const held = card("<div><span>Budget for April</span></div>");
  const label = held.querySelector("span")!;
  const picked = onAt(held, label.firstChild!, "April", ":scope");
  expect(picked).toEqual(
    element(":scope > div:nth-of-type(1) > span:nth-of-type(1)", "April"),
  );
  const placed = placeIn(held, picked);
  expect(placed.kind === "element" && placed.element === label).toBe(true);
});
