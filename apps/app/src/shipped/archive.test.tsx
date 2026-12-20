import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered } from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { archivedFixture, fixture } from "../../../../packages/view/src/fake";
import { frame, openMenu } from "../../test-support/dom";
import { glyphed, jumpedTo, pageOn } from "../../test-support/page";

afterEach(cleanup);

const CLOVER = TendyId.spelled("t-clover");

const page = () => within(document.body);
const selected = (): string =>
  document
    .querySelector('[role="tab"][aria-selected="true"]')!
    .textContent!.trim();
const panel = (): HTMLElement =>
  page().getByRole("tabpanel", { name: "Archive" });
const rowOf = (name: string): HTMLElement =>
  within(panel()).getByText(name).closest("[data-archive-row]") as HTMLElement;
const backToTheArchive = () =>
  act(
    async () =>
      void fireEvent.click(page().getByRole("tab", { name: /^Archive/ })),
  );

test("the archive opened from Jump lists what tendies.archived answers, and Read, Restore, Delete and Clear all each make their one call", async () => {
  const { callsTo } = pageOn(fixture(), {
    "tendies.archived": () => answered(archivedFixture()),
    "tendies.restore": () =>
      answered({ kind: "done", done: { restored: CLOVER } }),
    "tendies.forget": () =>
      answered({ kind: "done", done: { forgotten: true } }),
  });
  await jumpedTo("> archive");
  await waitFor(() =>
    expect(panel().querySelectorAll("[data-archive-row]")).toHaveLength(4),
  );
  const rows = [...panel().querySelectorAll<HTMLElement>("[data-archive-row]")];
  expect({
    tab: selected(),
    head: [
      within(panel()).getByText("Archive", { selector: "[data-page-title]" })
        .textContent,
      within(panel()).getByText("4 archived").textContent,
    ],
    rows: rows.map((row) =>
      [
        ...row.querySelectorAll(
          "[data-archive-why], [data-archive-meta], [data-archive-not-kept]",
        ),
      ].map((line) => line.textContent),
    ),
    presses: rows.map((row) => within(row).getAllByRole("button").map(glyphed)),
    search: within(panel())
      .getByRole("searchbox", { name: "Search the archive" })
      .getAttribute("placeholder"),
    calls: callsTo("tendies.archived"),
  }).toEqual({
    tab: "Archive",
    head: ["Archive", "4 archived"],
    rows: [
      ["Nothing left to fix.", "Fixer · devbox · archived 10m ago by itself"],
      ["The rounding fix landed.", "Builder · archived 1h ago by you"],
      ["Review handed back to Moss.", "Reviewer · archived 1d ago by Moss"],
      [
        "Plan · archived 9d ago by Tend",
        "Archived before Tend kept what a restore needs",
      ],
    ],
    presses: [
      [
        ["Read", true],
        ["Restore", true],
        ["Delete", true],
      ],
      [
        ["Read", true],
        ["Restore", true],
        ["Delete", true],
      ],
      [
        ["Read", true],
        ["Restore", true],
        ["Delete", true],
      ],
      [
        ["Read", true],
        ["Delete", true],
      ],
    ],
    search: "Search",
    calls: [{}, {}],
  });

  await act(
    async () =>
      void fireEvent.click(
        within(rowOf("Sorrel")).getByRole("button", { name: "Read" }),
      ),
  );
  expect([
    selected(),
    callsTo("tendies.restore"),
    callsTo("tendies.forget"),
  ]).toEqual(["Sorrel", [], []]);

  await backToTheArchive();
  await act(
    async () =>
      void fireEvent.click(
        within(rowOf("Clover")).getByRole("button", { name: "Restore" }),
      ),
  );
  await waitFor(() =>
    expect([selected(), callsTo("tendies.restore")]).toEqual([
      "Clover",
      [{ tendy: CLOVER }],
    ]),
  );

  await backToTheArchive();
  await act(
    async () =>
      void fireEvent.click(
        within(rowOf("Bracken")).getByRole("button", { name: "Delete" }),
      ),
  );
  const confirm = page().getByRole("alertdialog", { name: "Bracken" });
  expect([
    confirm.textContent!.includes("This cannot be undone."),
    glyphed(within(confirm).getByRole("button", { name: "Delete forever" })),
  ]).toEqual([true, ["Delete forever", true]]);
  await act(
    async () =>
      void fireEvent.click(
        within(confirm).getByRole("button", { name: "Delete forever" }),
      ),
  );
  await waitFor(() =>
    expect(callsTo("tendies.forget")).toEqual([
      { tendy: TendyId.spelled("t-bracken") },
    ]),
  );

  await act(async () => {
    openMenu(
      within(panel()).getByRole("button", { name: "More archive actions" }),
    );
    await frame();
  });
  await act(async () => {
    fireEvent.click(page().getByRole("menuitem", { name: "Clear all" }));
    await frame();
  });
  await act(
    async () =>
      void fireEvent.click(
        within(
          page().getByRole("alertdialog", {
            name: "Delete everything in the archive",
          }),
        ).getByRole("button", { name: "Delete 4 forever" }),
      ),
  );
  await waitFor(() => expect(callsTo("tendies.forget")).toHaveLength(5));
});
