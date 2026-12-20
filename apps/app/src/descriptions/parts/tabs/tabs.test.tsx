import { ringOf } from "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  drawnFrom,
  redrawnPressing,
} from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  NARROW_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const PANES =
  'root = Stack("stack", [Tabs("Settings", [Tab("Appearance", [Text("How the app looks.")]), Tab("Keyboard", [Text("Which keys do what.")])])])';

test("Tabs show the first pane, and choosing a tab shows its pane instead", () => {
  const view = drawnFrom(PANES);
  const list = view.getByRole("tablist", { name: "Settings" });
  expect(
    within(list)
      .getAllByRole("tab")
      .map((tab) => tab.textContent),
  ).toEqual(["Appearance", "Keyboard"]);
  expect(view.getByText("How the app looks.")).toBeTruthy();
  expect(view.queryByText("Which keys do what.")).toBeNull();
  fireEvent.click(view.getByRole("tab", { name: "Keyboard" }));
  expect(
    view.getByRole("tab", { name: "Keyboard" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(view.getByRole("tabpanel").textContent).toBe("Which keys do what.");
});

test("Tabs whose every Tab was refused say there is nothing here", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Tabs("Settings", [Tab("", [Text("Under no name")])])])',
  );
  expect(view.queryAllByRole("tab")).toEqual([]);
  expect(view.getByText("Nothing here.")).toBeTruthy();
});

test("Tabs leave out what is not a Tab, and draw no tab for it", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Tabs("Settings", [Text("Not a tab"), Tab("Phone", [Text("Pair a phone.")])])])',
  );
  expect(view.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Phone",
  ]);
  expect(view.queryByText("Not a tab")).toBeNull();
});

test("the open tab stays open by its name when the Tendy reorders the tabs, and the first opens when it is gone", () => {
  const panes = (names: readonly string[]) =>
    `root = Stack("stack", [Tabs("Run", [${names.map((name) => `Tab("${name}", [Text("The ${name} pane.")])`).join(", ")}])])`;
  const view = redrawnPressing(panes(["Plan", "Diff", "Logs"]), () => {});
  fireEvent.click(view.getByRole("tab", { name: "Logs" }));
  view.redraw(panes(["Logs", "Plan", "Diff"]));
  expect([
    view.getByRole("tab", { selected: true }).textContent,
    view.getByRole("tabpanel").textContent,
  ]).toEqual(["Logs", "The Logs pane."]);
  view.redraw(panes(["Plan", "Diff"]));
  expect([
    view.getByRole("tab", { selected: true }).textContent,
    view.getByRole("tabpanel").textContent,
  ]).toEqual(["Plan", "The Plan pane."]);
});

test("Tabs on a note fill the note, so a folded table in a tab keeps every column, scrolling inside its own box instead of running past the note", () => {
  const folded =
    'Table("Tickets", ["Ticket", "What happens", "Owner", "When"], [["Kitchen", [["KIT-1", "Lands today after the morning review", "Fern", "Monday"], ["KIT-2", "Moves", "Moss", "Tue"]]]], true)';
  const view = drawnFrom(
    `root = Stack("stack", [tabbed])\ntabbed = Card([Title("Tabbed"), Tabs("Views", [Tab("Folded", [${folded}]), Tab("Notes", [Text("Nothing yet.")])])])`,
  );
  const tabs = view.getByRole("tablist", { name: "Views" }).parentElement!;
  const box = view.getByRole("table").parentElement!;
  const headings = within(view.getByRole("table"))
    .getAllByRole("columnheader")
    .map((cell) => cell.textContent);
  expect([
    computedStyleOf(tabs, NARROW_LIGHT).get("width"),
    computedStyleOf(box, NARROW_LIGHT).get("overflow-x"),
    headings,
  ]).toEqual(["100%", "auto", ["Ticket", "What happens", "Owner", "When"]]);
});

test("a tab's panel that the keyboard reaches by Tab draws the app's one focus ring, and nothing takes it off", () => {
  const panel = drawnFrom(PANES).getByRole("tabpanel");
  expect([panel.tabIndex, ringOf(panel)]).toEqual([0, [[], false]]);
});
