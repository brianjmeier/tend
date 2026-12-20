import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import {
  drawnLive,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

test("a Shell puts its Sidebar to the side, its Bars at the top and the foot, and the rest in its body, which scrolls", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Bar("foot", [Text("Below")]), Text("In the body"), Sidebar("Gardens", [Text("At the side")]), Bar("top", [Text("Above")])])])',
    fixture(),
  );
  const shell = view.container.querySelector("[data-shell]")!;
  expect(
    within(shell.querySelector<HTMLElement>("[data-shell-side]")!).getByText(
      "At the side",
    ),
  ).toBeTruthy();
  expect(
    within(shell.querySelector<HTMLElement>("[data-shell-top]")!).getByText(
      "Above",
    ),
  ).toBeTruthy();
  expect(within(view.getByRole("main")).getByText("In the body")).toBeTruthy();
  expect(within(view.getByRole("main")).queryByText("Below")).toBeNull();
  expect(
    within(shell.querySelector<HTMLElement>("[data-shell-foot]")!).getByText(
      "Below",
    ),
  ).toBeTruthy();
});

test("a Shell with nothing for its body says so there", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Bar("top", [Text("Above")])])])',
    fixture(),
  );
  expect(
    within(view.getByRole("main")).getByText("Nothing here."),
  ).toBeTruthy();
});

test("a Shell's body column may shrink below what it holds, so the foot bar stays in view and the body scrolls", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Text("Body"), Bar("foot", [Text("Below")])])])',
    fixture(),
  );
  const column = view.getByRole("main").parentElement!.parentElement!;
  expect(column.className.split(" ")).toContain("min-h-0");
});

test("a press in the Shell's chrome draws as it does on paper, and the chrome ground changes only the colours it is drawn in", () => {
  const parts =
    'Out("Out"), Jump("Jump"), Path("Where you are"), Open("Settings", "settings", "settings"), Gardens("Gardens")';
  const looks = (root: ParentNode): readonly string[] =>
    [
      ...root.querySelectorAll("button, [role=treeitem], [role=treeitem] *"),
    ].map((one) => one.className);
  const paper = looks(
    drawnLiveAt(`root = Stack("stack", [${parts}])`, fixture(), at("t-moss"))
      .view.container,
  );
  cleanup();
  const { view } = drawnLiveAt(
    `root = Stack("stack", [Shell([Bar("top", [${parts}]), Text("In the body")])])`,
    fixture(),
    at("t-moss"),
  );
  const top = view.container.querySelector<HTMLElement>("[data-shell-top]")!;
  expect([top.dataset.ground, looks(top)]).toEqual(["chrome", paper]);
});
