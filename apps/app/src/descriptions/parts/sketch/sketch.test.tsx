import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import {
  drawnFrom,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const MARKED =
  'root = Stack("stack", [Sketch("One question", [Comment("The folder box", 62, 46, [], @Do("box")), Comment("Start", 30, 78, [], @Do("start"))])])';

test("a Sketch draws its name over the picture, with a numbered pin where each Comment points", () => {
  const view = drawnFrom(MARKED);
  const picture = view.getByRole("img", { name: "One question" });
  const pins = [...picture.querySelectorAll<HTMLElement>("[data-pin]")];
  expect(
    pins.map((pin) => [pin.textContent, pin.style.left, pin.style.top]),
  ).toEqual([
    ["1", "62%", "46%"],
    ["2", "30%", "78%"],
  ]);
  expect(view.getAllByText(/^[12]$/).length).toBe(4);
});

test("a Sketch leaves out what is not a Comment and says so", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Sketch("One question", [Text("A note")])])',
  );
  expect(view.queryByText("A note")).toBeNull();
  expect(problemsOf(view)).toEqual([
    "In root, Sketch holds only Comment, so the Text put in it is left out",
  ]);
  expect(
    within(view.getByRole("img", { name: "One question" })).queryAllByText(
      /^\d$/,
    ),
  ).toEqual([]);
});
