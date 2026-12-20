import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import type { Act } from "../../../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

test("a Path steps through the gardens around the one in view, from Home in, each its name followed by ›, pressed to go there, and leaves out the garden in view", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Path("Where you are")])',
    fixture(),
    at("t-quiet-heron"),
  );
  const path = within(view.getByRole("navigation", { name: "Where you are" }));
  expect(
    path
      .getAllByRole("button")
      .map((step) => [
        step.textContent,
        [...step.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
      ]),
  ).toEqual([
    ["Home", ["chevron_r"]],
    ["Moss", ["chevron_r"]],
  ]);
  fireEvent.click(path.getByRole("button", { name: "Moss" }));
  fireEvent.click(path.getByRole("button", { name: "Home" }));
  const moss: Act = {
    kind: "open",
    subject: { kind: "tendy", tendy: at("t-moss") },
  };
  expect(seen.acts).toEqual([
    moss,
    { kind: "open", subject: { kind: "home" } },
  ]);
});

test("at Home nothing is around, so a Path is not drawn at all, for the eye or a screen reader", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Path("Where you are")])',
    fixture(),
  );
  expect([
    view.queryByRole("navigation", { name: "Where you are", hidden: true }),
    view.container.textContent,
  ]).toEqual([null, ""]);
});

test("a Path is quiet words, as the strip at a garden's head draws it: no border on a step and no › of its own between them", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Path("Where you are")])',
    fixture(),
    at("t-quiet-heron"),
  );
  const path = view.getByRole("navigation", { name: "Where you are" });
  expect(
    Array.from(path.children).map((child) => [
      child.tagName,
      child.className.split(" ").includes("border-0"),
    ]),
  ).toEqual([
    ["BUTTON", true],
    ["BUTTON", true],
  ]);
});
