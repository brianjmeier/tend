import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

const asked = (question: string, says: string, yes: string, glyph: string) =>
  said(
    inStack(
      `Confirm("${question}", "${says}", "${yes}", "${glyph}", @Do("rest"), @Do("keep"))`,
    ),
  );

const TOO_SMALL = "Too small: expected string to have >=1 characters";

test("a Confirm names what will happen and the word that does it", () => {
  expect(
    asked("Rest this garden?", "Its Tendy stops.", "Rest it", "archive"),
  ).toEqual([]);
});

test("a Confirm with no question, no line on what happens, or no word for yes is a problem", () => {
  expect(asked("", "Its Tendy stops.", "Rest it", "archive")).toEqual([
    `In root, Confirm "question": ${TOO_SMALL}`,
  ]);
  expect(asked("Rest this garden?", "", "Rest it", "archive")).toEqual([
    `In root, Confirm "says": ${TOO_SMALL}`,
  ]);
  expect(asked("Rest this garden?", "Its Tendy stops.", "", "archive")).toEqual(
    [`In root, Confirm "yes": ${TOO_SMALL}`],
  );
});

test("a Confirm's yes has a glyph from the kit", () => {
  expect(
    asked("Rest this garden?", "Its Tendy stops.", "Rest it", "skull").join(
      "\n",
    ),
  ).toContain('In root, Confirm field "/glyph" expects one of');
});

test("a Confirm whose yes does anything but @Do refuses the whole description", () => {
  expect(
    said(
      inStack(
        'Confirm("Rest this garden?", "Its Tendy stops.", "Rest it", "archive", @OpenUrl("https://example.com"), @Do("keep"))',
      ),
    ).join("\n"),
  ).toContain("@OpenUrl");
});
