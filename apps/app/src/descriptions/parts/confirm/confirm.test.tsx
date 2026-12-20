import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const REST =
  'root = Stack("stack", [Confirm("Rest this garden?", "Its Tendy stops. Everything is kept, and you can wake it.", "Rest it", "archive", @Do("rest"), @Do("keep"))])';

test("a Confirm asks its question, names what will happen, and offers Keep it then the press that does it, drawn like every other confirm", () => {
  const view = drawnFrom(REST);
  const asked = view.getByRole("alertdialog", { name: "Rest this garden?" });
  expect(asked.getAttribute("aria-modal")).toBe("true");
  expect(
    within(asked)
      .getByRole("heading", { name: "Rest this garden?" })
      .className.includes("text-pane-title"),
  ).toBe(true);
  expect(
    within(asked).getByText(
      "Its Tendy stops. Everything is kept, and you can wake it.",
    ),
  ).toBeTruthy();
  expect(
    within(asked)
      .getAllByRole("button")
      .map((press) => [press.textContent, press.querySelector("svg") !== null]),
  ).toEqual([
    ["Keep it", true],
    ["Rest it", true],
  ]);
});

test("neither press is picked for the person: focus sits on the question, and Enter there presses nothing", () => {
  const pressed: string[] = [];
  const view = drawnPressing(REST, ({ what }) => pressed.push(what));
  const asked = view.getByRole("alertdialog");
  expect(document.activeElement).toBe(asked);
  fireEvent.keyDown(asked, { key: "Enter" });
  expect(pressed).toEqual([]);
});

test("its yes reports what it does; Keep it, Esc and pressing the dimmed page report closing", () => {
  const pressed: string[] = [];
  const view = drawnPressing(REST, ({ what }) => pressed.push(what));
  const asked = view.getByRole("alertdialog");
  fireEvent.click(within(asked).getByRole("button", { name: "Rest it" }));
  fireEvent.click(within(asked).getByRole("button", { name: "Keep it" }));
  fireEvent.keyDown(asked, { key: "Escape" });
  fireEvent.click(asked.closest("[data-dimmed]")!);
  expect(pressed).toEqual(["rest", "keep", "keep", "keep"]);
});

test("a Confirm whose glyph the kit does not have is not drawn and is reported", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Confirm("Rest this garden?", "Its Tendy stops.", "Rest it", "skull", @Do("rest"), @Do("keep"))])',
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
  expect(
    problemsOf(view).some((problem) => problem.startsWith("In root, Confirm")),
  ).toBe(true);
});
