import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";

import { drawnFrom } from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  NARROW_LIGHT,
} from "../../../../test-support/drawn-style";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a Card holds what is put in it", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Card([Text("Inside a card")])])',
  );
  expect(
    within(view.getByRole("article")).getByText("Inside a card"),
  ).toBeTruthy();
});

test("a note a Tendy wrote on its board is a card the person deletes: selected, its bar names it by its title, and Delete sends the erase of that note by its name, the same erase an agent's board.erase makes", () => {
  const moss = TendyId.spelled("t-moss");
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [projectOrder])\nprojectOrder = Card([Title("The order")])',
    fixture(),
    moss,
  );
  fireEvent.click(view.getByRole("article"));
  expect(
    view.getByRole("toolbar", { name: "What you can do with The order" }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: 'Delete "The order"' }));
  expect(seen.acts).toEqual([
    {
      kind: "erase",
      tendy: moss,
      card: { kind: "note", name: "project-order" },
    },
  ]);
});

test("nothing written in a note is wider than the note, so a table held in a Stack scrolls inside the note", () => {
  const table =
    'Table("Tickets", ["Ticket", "What happens", "Owner", "When"], [["KIT-1", "Lands today after the morning review", "Fern", "Monday"], ["KIT-2", "Moves", "Moss", "Tue"]], false)';
  const view = drawnFrom(
    `root = Stack("stack", [stacked])\nstacked = Card([Title("Stacked"), Stack("stack", [${table}])])`,
  );
  const note = view.container.querySelector<HTMLElement>("[data-note]")!;
  const stack = view
    .getByRole("table")
    .closest<HTMLElement>("[data-table]")!.parentElement!;
  expect([
    stack.parentElement === note,
    computedStyleOf(stack, NARROW_LIGHT).get("max-width"),
  ]).toEqual([true, "100%"]);
});

const branches = (name: string) =>
  `Branches("${name}", "options", [Branch("Option A · Bounded queue", "Coalesces bursts in memory.", "recommended", [Text("Keeps the latest state.")]), Branch("Option B · Disk WAL", "Zero data loss across crashes.", "trade-off", [Text("Persists every event first.")])])`;

test("a note holding two stacked Branches off a canvas fills its room, which the Branches are sized by, so their words never run one letter to a line; on a canvas it grows to what they hold", () => {
  const trees = `trees = Card([Title("Two trees"), Stack("stack", [${branches("Sync retry")}, ${branches("Queue size")}])])`;
  const sizesOf = (text: string) => {
    const view = drawnFrom(text);
    const note = view.container.querySelector<HTMLElement>("[data-note]")!;
    const held = [...note.querySelectorAll<HTMLElement>("[data-branches]")]
      .map((one) => computedStyleOf(one, NARROW_LIGHT))
      .map((style) => [
        style.get("container-type") ?? null,
        style.get("contain-intrinsic-inline-size") ?? null,
      ]);
    const sized = [
      note.className
        .split(" ")
        .filter((one) => one.startsWith("has-[[data-wide]]:")),
      note.classList.contains("[&>*:has([data-wide])]:w-full"),
      held,
    ];
    cleanup();
    return sized;
  };
  expect([
    sizesOf(`root = Stack("stack", [trees])\n${trees}`),
    sizesOf(`root = Stack("stack", [Conversation("Talk", [trees])])\n${trees}`),
  ]).toEqual([
    [
      ["has-[[data-wide]]:w-full"],
      true,
      [
        ["inline-size", "720px"],
        ["inline-size", "720px"],
      ],
    ],
    [
      ["has-[[data-wide]]:as-wide-as-its-drawings"],
      false,
      [
        [null, null],
        [null, null],
      ],
    ],
  ]);
});

test("a card written inside another part, with no name of its own, is no note and offers no Delete", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Card([Title("Inline")])])',
    fixture(),
    TendyId.spelled("t-moss"),
  );
  fireEvent.click(view.getByRole("article"));
  expect(view.queryByRole("button", { name: /^Delete/ })).toBeNull();
});

test("a Title that opens a Card is the card's title bar, while a Title further down stays a heading inside it, and a card in a Column keeps its title as it was", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Card([Title("Merging"), Text("Below"), Title("Later")]), Column("Doing", [Card([Title("Kit page")])], "plain")])',
  );
  const [card] = view.getAllByRole("article");
  expect([
    [...view.container.querySelectorAll("[data-card-title]")].map(
      (one) => one.textContent,
    ),
    card!.firstElementChild?.textContent,
    ["Merging", "Later", "Kit page"].map(
      (name) => view.getByRole("heading", { name }).tagName,
    ),
  ]).toEqual([["Merging"], "Merging", ["H2", "H2", "H5"]]);
});
