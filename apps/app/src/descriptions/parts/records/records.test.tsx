import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
} from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("Records draws its name with its presses beside it and a row per Item, each Item's presses telling their whole sentence", () => {
  const pressed: string[] = [];
  const view = drawnPressing(
    'root = Stack("stack", [Records("Servers", [Press("Add a server", "plus", @Do("Add an MCP server.")), Item("notes", "Set here", [Press("Remove", "x", @Do("Remove the notes server."))]), Item("mail", "", [])])])',
    ({ what }) => pressed.push(what),
  );
  const rows = within(view.getByRole("list", { name: "Servers" })).getAllByRole(
    "listitem",
  );
  expect([
    rows[0]!.querySelector("[data-source-mark]")?.getAttribute("data-tone"),
    rows[1]!.querySelector("[data-source-mark]"),
  ]).toEqual(["accent", null]);
  fireEvent.click(
    within(rows[0]!).getByRole("button", {
      name: "Remove",
      description: "Remove the notes server.",
    }),
  );
  fireEvent.click(view.getByRole("button", { name: "Add a server" }));
  expect([
    rows.map((row) => row.querySelector("[data-record-title]")?.textContent),
    view.getByText("Set here").textContent,
    pressed,
  ]).toEqual([
    ["notes", "mail"],
    "Set here",
    ["Remove the notes server.", "Add an MCP server."],
  ]);
});

test("Records with no Item says there is nothing here", () => {
  const view = drawnFrom('root = Stack("stack", [Records("Servers", [])])');
  expect([
    view.queryAllByRole("listitem"),
    view.getByText("Nothing here.").textContent,
  ]).toEqual([[], "Nothing here."]);
});

test("a long status can wrap below its title and use the whole row when there are no presses", () => {
  const reason =
    "The reviewer was asked to look again after the latest changes to the planting calendar.";
  const view = drawnFrom(
    `root = Stack("stack", [Records("Status", [Item("Review requested", "${reason}", [])])])`,
  );
  const row = view.getByRole("listitem");
  expect(row.querySelector("[data-record-ends]")).toBeNull();
  const style = (element: Element, property: string) =>
    computedStyleOf(element, DESKTOP_LIGHT).get(property);
  expect([
    style(row.querySelector("[data-marked-head]")!, "flex-wrap"),
    style(view.getByText("Review requested"), "flex"),
    style(view.getByText(reason), "overflow-wrap"),
  ]).toEqual(["wrap", "auto", "anywhere"]);
});

test("an Item's mark is green when it is set here and plain when it comes from above, as on the settings page", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Records("Servers", [Item("notes", "set here", []), Item("mail", "From Home", [])])])',
  );
  const tone = (words: string): string | null | undefined =>
    view
      .getByText(words)
      .closest("[data-source-mark]")
      ?.getAttribute("data-tone");
  expect([tone("set here"), tone("From Home")]).toEqual(["accent", "plain"]);
});
