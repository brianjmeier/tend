import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { frame } from "../../../../test-support/dom";
import { Opening } from "../../../../test-support/descriptions/opening";
import {
  drawnFrom,
  drawnPressing,
  Timed,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const ANSWERED =
  'root = Stack("stack", [Press("Next", "inbox", @Do("next")), Toast("Answered: one migration, tonight.", "Take back", "retry", @Do("take back"), @Do("dismiss"))])';

test("a Toast says what just happened, read aloud as it arrives, and does not take the keyboard", () => {
  const view = drawnFrom(ANSWERED);
  const said = view.getByText("Answered: one migration, tonight.");
  expect(said.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  expect(document.activeElement).toBe(document.body);
});

test("its press takes back what happened, and Dismiss or Esc in it reports closing", () => {
  const pressed: string[] = [];
  const view = drawnPressing(ANSWERED, ({ what }) => pressed.push(what));
  const take = view.getByRole("button", { name: "Take back" });
  expect(take.querySelector("svg")).not.toBeNull();
  fireEvent.click(take);
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
  fireEvent.keyDown(take, { key: "Escape" });
  expect(pressed).toEqual(["take back", "dismiss", "dismiss"]);
});

test("when the page takes the Toast away while the person is in it, focus goes back to where they were", async () => {
  const shut = 'root = Stack("stack", [Press("Answer", "check", @Do("open"))])';
  const open =
    'root = Stack("stack", [Press("Answer", "check", @Do("open")), Toast("Answered.", "Take back", "retry", @Do("take back"), @Do("dismiss"))])';
  const view = render(<Opening shut={shut} open={open} onDo={() => {}} />, {
    wrapper: Timed,
  });
  view.getByRole("button", { name: "Answer" }).focus();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Answer" }));
    await frame();
  });
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Answer" }),
  );
  view.getByRole("button", { name: "Dismiss" }).focus();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
    await frame();
  });
  expect(view.queryByText("Answered.")).toBeNull();
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Answer" }),
  );
});
