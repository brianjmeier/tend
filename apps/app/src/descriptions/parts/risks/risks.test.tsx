import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { Risks } from "../../../../../../packages/kit/src/parts/risks/risks";
import {
  drawnFrom,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("Risks draws each risk with its prevention, and says plainly which have none or wait on the person", () => {
  const view = drawnFrom(Risks.sample.text);
  expect(problemsOf(view)).toEqual([]);
  expect(
    [...view.container.querySelectorAll("[data-risk]")].map((row) => [
      row.getAttribute("data-risk"),
      ...[...row.querySelectorAll("p")].map((one) => one.textContent),
    ]),
  ).toEqual([
    [
      "prevented",
      "A gardener could see a plot that is not theirs.",
      "Prevention: Each plot is read only through its own garden, and every other role was refused when tried.",
    ],
    ["open", "A count could be a minute old.", "Not prevented"],
    ["yours", "Cannot undo: old plot names are deleted.", "Yours to judge"],
  ]);
});
