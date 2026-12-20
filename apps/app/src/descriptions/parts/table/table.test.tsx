import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  drawnFrom,
  problemsOf,
} from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const GROUPED = [
  'root = Stack("stack", [t])',
  't = Table("Tickets", ["Ticket", "What happens"], [kitchen, garden], true)',
  'kitchen = ["Kitchen", [["KIT-1", ["Lands today", "good"]], ["KIT-2", "Moves to next week"]]]',
  'garden = ["Garden", [["GDN-1", ["waits on you", "waits"]]]]',
].join("\n");

const PLAIN =
  'root = Stack("stack", [Table("Machines", ["Machine", "State"], [["Mossbank", ["Linked", "good"]], ["Fernhill", "Asleep"]], false)])';

const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .map((row) =>
      [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
    );

test("a Table of rows draws its name, its column headings and its rows, a toned cell marked with its tone, with no problems", () => {
  const view = drawnFrom(PLAIN);
  expect(problemsOf(view)).toEqual([]);
  expect(view.getByRole("heading", { name: "Machines" })).toBeTruthy();
  expect(rowsOf(view.getByRole("table"))).toEqual([
    ["Machine", "State"],
    ["Mossbank", "Linked"],
    ["Fernhill", "Asleep"],
  ]);
  expect(
    [...view.container.querySelectorAll("[data-tone]")].map((cell) => [
      cell.textContent,
      cell.getAttribute("data-tone"),
    ]),
  ).toEqual([["Linked", "good"]]);
});

test("a Table of rows is drawn the way a markdown table is, wrapping to its card and scrolling only what cannot fit", () => {
  const table = drawnFrom(PLAIN).getByRole("table");
  const markdown = drawnFrom(
    'root = Stack("stack", [Markdown("| Machine | State |\\n| --- | --- |\\n| Mossbank | Linked |")])',
  )
    .getAllByRole("table")
    .at(-1)!;
  expect([table.className, table.parentElement?.className]).toEqual([
    markdown.className,
    markdown.parentElement?.className,
  ]);
});

test("groups fold behind their name and the count Tend counts, a press with a glyph, and the first stands open when the Table says so", () => {
  const view = drawnFrom(GROUPED);
  const kitchen = view.getByRole("button", { name: "Kitchen 2" });
  const garden = view.getByRole("button", { name: "Garden 1" });
  expect([
    kitchen.getAttribute("aria-expanded"),
    garden.getAttribute("aria-expanded"),
    kitchen.querySelector("svg") !== null,
    garden.querySelector("svg") !== null,
  ]).toEqual(["true", "false", true, true]);
  expect(view.getAllByRole("table").map(rowsOf)).toEqual([
    [
      ["Ticket", "What happens"],
      ["KIT-1", "Lands today"],
      ["KIT-2", "Moves to next week"],
    ],
  ]);
  fireEvent.click(garden);
  fireEvent.click(kitchen);
  expect([
    kitchen.getAttribute("aria-expanded"),
    garden.getAttribute("aria-expanded"),
  ]).toEqual(["false", "true"]);
  expect(view.getAllByRole("table").map(rowsOf)).toEqual([
    [
      ["Ticket", "What happens"],
      ["GDN-1", "waits on you"],
    ],
  ]);
});

test("with opensFirst false every group starts folded", () => {
  const view = drawnFrom(GROUPED.replace("], true)", "], false)"));
  expect([
    view
      .getByRole("button", { name: "Kitchen 2" })
      .getAttribute("aria-expanded"),
    view.queryAllByRole("table"),
  ]).toEqual(["false", []]);
});

test("each group takes a comment of its own, named by the group and its Table; a Table of rows takes one as a whole", () => {
  expect(
    [...drawnFrom(GROUPED).container.querySelectorAll("[data-card]")].map(
      (card) => card.getAttribute("data-card"),
    ),
  ).toEqual(["Kitchen in Tickets", "Garden in Tickets"]);
  cleanup();
  const view = drawnFrom(PLAIN);
  fireEvent.click(view.getByRole("heading", { name: "Machines" }));
  expect(
    view.getByRole("button", { name: "Comment on Machines" }),
  ).toBeTruthy();
});

test("a cell, a heading and a group's name wrap anywhere, so no column grows with one long word", () => {
  const view = drawnFrom(GROUPED);
  const wraps = (element: Element) =>
    computedStyleOf(element, DESKTOP_LIGHT).get("overflow-wrap");
  expect([
    [...new Set([...view.container.querySelectorAll("th, td")].map(wraps))],
    wraps(view.getByText("Kitchen")),
  ]).toEqual([["anywhere"], "anywhere"]);
});

test("kept data the kit now refuses is never drawn as nothing: the reason is said in words", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Table("Wide", ["A", "B", "C", "D", "E", "F", "G", "H", "I"], [["1", "2", "3", "4", "5", "6", "7", "8", "9"]], false)])',
  );
  expect(view.container.textContent).toContain(
    "a table holds at most 8 columns, and this one holds 9",
  );
});

test("a Table on a page widens what holds it so no column is cut off, and in a Board column, whose lane cannot grow, it scrolls inside its own box", () => {
  const table =
    'Table("Machines", ["Machine", "State", "Where"], [["Mossbank", ["Linked", "good"], "Shed"]], false)';
  const contained = (text: string) =>
    computedStyleOf(
      drawnFrom(text).getByRole("table").parentElement!,
      DESKTOP_LIGHT,
    ).get("contain") === "inline-size";
  const onPage = contained(`root = Stack("stack", [${table}])`);
  cleanup();
  const inLane = contained(
    `root = Stack("row", [Column("Doing", [${table}], "plain")])`,
  );
  expect([onPage, inLane]).toEqual([false, true]);
});
