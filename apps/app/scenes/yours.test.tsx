import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { playedScene } from "../test-support/scene";
import { DESK_SCREENS } from "../test-support/screens";
import { REDRAWN_AFTER_MS, REQUEST, YOURS } from "./yours";

afterEach(cleanup);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-body]")!;

const drawn = (): { readonly columns: boolean; readonly table: boolean } => ({
  columns:
    within(shell()).queryByText("Retry ladder") !== null &&
    within(shell()).queryByRole("table") === null,
  table: within(shell()).queryByRole("table") !== null,
});

describe("the yours scene on the landing page", () => {
  test("Plotmate's screen holds the work in columns, the person asks for reviews as a table, and Plotmate draws the whole screen again as one", async () => {
    const { clock, unscripted } = playedScene(YOURS, DESK_SCREENS);
    await waitFor(() =>
      expect(within(shell()).queryByText("Retry ladder")).not.toBeNull(),
    );
    const before = drawn();
    await act(async () => clock.advance(YOURS.steps[0]!.at));
    await waitFor(() => expect(document.body.textContent).toContain(REQUEST));
    await act(async () => clock.advance(REDRAWN_AFTER_MS));
    await waitFor(() =>
      expect(document.body.textContent).toContain("Reviews are a table now"),
    );
    const table = within(shell()).getByRole("table");
    const rows = within(table)
      .getAllByRole("row")
      .map((row) => row.textContent);
    await act(
      async () =>
        void fireEvent.click(
          within(shell()).getByRole("button", { name: /Review the next one/ }),
        ),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Clover takes #38 Retry jitter next.",
      ),
    );
    const heldBy = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[1]?.textContent);
    expect([before, drawn(), rows.length, heldBy, unscripted]).toEqual([
      { columns: true, table: false },
      { columns: false, table: true },
      4,
      ["Clover", "Clover", "Clover"],
      [],
    ]);
  });

  test("asking for columns again draws them back", async () => {
    const { clock, playing, unscripted } = playedScene(YOURS, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await act(async () => clock.advance(REDRAWN_AFTER_MS));
    await waitFor(() =>
      expect(within(shell()).queryByRole("table")).not.toBeNull(),
    );
    const box = within(shell()).getAllByRole("textbox").at(-1)!;
    await act(
      async () =>
        void fireEvent.change(box, {
          target: { value: "Put it back in columns." },
        }),
    );
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
    await act(async () => clock.advance(REDRAWN_AFTER_MS));
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "The work is back in columns.",
      ),
    );
    expect([drawn(), unscripted]).toEqual([
      { columns: true, table: false },
      [],
    ]);
  });

  test("Clover, who holds every review, opens like any other Tendy, with the program it runs on read", async () => {
    const { playing, unscripted } = playedScene(YOURS, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    const clover = await waitFor(() =>
      [
        ...document.querySelectorAll<HTMLElement>('button, [role="treeitem"]'),
      ].find((press) => press.getAttribute("aria-label") === "Clover")!,
    );
    await act(async () => void fireEvent.click(clover));
    await waitFor(() =>
      expect(
        within(shell()).getByRole("heading", { level: 1, name: "Clover" }),
      ).not.toBeNull(),
    );
    await waitFor(() => expect(shell().textContent).toContain("Idle"));
    expect([
      shell().textContent?.includes("could not be read"),
      unscripted,
    ]).toEqual([false, []]);
  });
});
