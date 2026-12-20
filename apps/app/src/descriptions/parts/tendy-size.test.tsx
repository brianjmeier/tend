import "../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { fixture } from "../../../../../packages/view/src/fake";
import {
  drawnLiveAt,
  MOSS_GARDEN,
  wrenHelpsMoss,
} from "../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const heightOf = (text: string): string => {
  const { container } = drawnLiveAt(
    `root = Stack("stack", [${text}])`,
    wrenHelpsMoss(fixture()),
    MOSS_GARDEN,
  ).view;
  const height =
    (container.querySelector("[data-sprite]") as HTMLElement | null)?.style
      .height ?? "no sprite";
  cleanup();
  return height;
};

test("the Tendy is drawn at the prototype's size in each of Tend's own parts: 56 in a Plot, 40 in a Piece, 44 in a Decision, 30 in a Hold", () => {
  expect([
    heightOf('Plot("t-moss", [])'),
    heightOf('Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [])'),
    heightOf('Decision("ask-cap", [])'),
    heightOf(
      'Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))',
    ),
  ]).toEqual(["56px", "40px", "44px", "30px"]);
});
