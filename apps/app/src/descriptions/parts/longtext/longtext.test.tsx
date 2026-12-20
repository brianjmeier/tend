import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("a LongText hands on its text when saved, described by the whole sentence", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [LongText("Checkout recipe", "git worktree add ../shop", false, @Do("Use the checkout recipe the person wrote."))])',
    ({ what, done }) => heard.push([what, done]),
  );
  expect(
    view.getByRole("group", {
      name: "Checkout recipe",
      description: "Use the checkout recipe the person wrote.",
    }),
  ).toBeTruthy();
  fireEvent.change(view.getByRole("textbox", { name: "Checkout recipe" }), {
    target: { value: "git worktree add ../shop\nbun install" },
  });
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect(heard).toEqual([
    [
      "Use the checkout recipe the person wrote.",
      { kind: "set", value: "git worktree add ../shop\nbun install" },
    ],
  ]);
});

test("a LongText of JSON hands on nothing while its text does not parse", () => {
  const heard: string[] = [];
  const view = drawnPressing(
    'root = Stack("stack", [LongText("Rules", "{}", true, @Do("Use the rules the person wrote."))])',
    ({ what }) => heard.push(what),
  );
  fireEvent.change(view.getByRole("textbox", { name: "Rules" }), {
    target: { value: "{" },
  });
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect([
    heard,
    view
      .getByRole("alert")
      .textContent?.startsWith("This is not JSON, so nothing was sent: "),
  ]).toEqual([[], true]);
});

test("a LongText puts its wide textarea under its label instead of shrinking it to the far right", () => {
  const view = drawnPressing(
    'root = Stack("stack", [LongText("Checkout recipe", "git worktree add ../shop", false, @Do("Use the checkout recipe the person wrote."))])',
    () => {},
  );
  const label = view.getByText("Checkout recipe");
  const group = view.getByRole("group", { name: "Checkout recipe" });
  const fieldStyle = computedStyleOf(label.parentElement!, DESKTOP_LIGHT);
  const groupStyle = computedStyleOf(group, DESKTOP_LIGHT);
  expect([fieldStyle.get("flex-direction"), groupStyle.get("width")]).toEqual([
    "column",
    "100%",
  ]);
});
