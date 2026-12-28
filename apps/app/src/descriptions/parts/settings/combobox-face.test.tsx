import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press";
import { Timed } from "../../../../test-support/descriptions/seen";
import { IN_THE_WINDOW, OverlaysIn } from "../../place";
import { ComboboxFace } from "./combobox-face";
import {
  boxHeightPx,
  DESKTOP_LIGHT,
  NARROW_LIGHT,
  PHONE_LIGHT,
  visibleTextIn,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

type Row = readonly [word: string, glyph: Glyph, does: string];

const faced = (
  name: string,
  rows: readonly Row[],
  pressed: (what: string) => void,
) => (
  <OverlaysIn place={IN_THE_WINDOW}>
    <ComboboxFace
      name={name}
      close={{
        word: "Close",
        sentence: "close",
        act: () => pressed("close"),
      }}
      presses={rows.map(([word, glyph, does]) => ({
        glyph,
        press: { word, sentence: does, act: () => pressed(does) },
      }))}
    />
  </OverlaysIn>
);

const drawnFace = (
  name: string,
  rows: readonly Row[],
  pressed: (what: string) => void = () => {},
) => render(faced(name, rows, pressed), { wrapper: Timed });

const NAME = "Jump to a garden";

const JUMP: readonly Row[] = [
  ["Home", "home", "home"],
  ["Billing rewrite", "sprout", "billing"],
  ["Settings", "settings", "settings"],
];

const options = (view: ReturnType<typeof drawnFace>): readonly string[] =>
  view.queryAllByRole("option").map((option) => option.textContent ?? "");

test("a Combobox takes focus into its box and lists every press, none of them picked", () => {
  const view = drawnFace(NAME, JUMP);
  const box = view.getByRole("combobox", { name: "Jump to a garden" });
  expect(document.activeElement).toBe(box);
  expect(options(view)).toEqual(["Home", "Billing rewrite", "Settings"]);
  expect(
    view
      .getAllByRole("option")
      .filter((option) => option.getAttribute("aria-selected") === "true"),
  ).toEqual([]);
  expect(box.hasAttribute("aria-activedescendant")).toBe(false);
});

test("Enter presses nothing until the person moves to a row, then presses only that row", () => {
  const pressed: string[] = [];
  const view = drawnFace(NAME, JUMP, (what) => pressed.push(what));
  const box = view.getByRole("combobox");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual([]);
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Billing rewrite",
  );
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual(["billing"]);
});

test("typing narrows the list and forgets where the person had moved to", () => {
  const pressed: string[] = [];
  const view = drawnFace(NAME, JUMP, (what) => pressed.push(what));
  const box = view.getByRole("combobox");
  fireEvent.keyDown(box, { key: "ArrowUp" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Settings",
  );
  fireEvent.change(box, { target: { value: "bill" } });
  expect(options(view)).toEqual(["Billing rewrite"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual([]);
  fireEvent.change(box, { target: { value: "zzz" } });
  expect(options(view)).toEqual([]);
  expect(view.getByText("Nothing by that name.")).toBeTruthy();
});

test("pressing a row reports it; Esc and pressing the dimmed page report closing", () => {
  const pressed: string[] = [];
  const view = drawnFace(NAME, JUMP, (what) => pressed.push(what));
  fireEvent.click(view.getByRole("option", { name: "Settings" }));
  fireEvent.keyDown(view.getByRole("combobox"), { key: "Escape" });
  fireEvent.click(view.getByRole("dialog").closest("[data-dimmed]")!);
  expect(pressed).toEqual(["settings", "close", "close"]);
});

test("each row of a Combobox is described by its whole sentence", () => {
  const view = drawnFace("Jump", [
    ["Billing rewrite", "sprout", "Open the Billing rewrite garden."],
  ]);
  expect(
    view.getByRole("option", {
      name: "Billing rewrite",
      description: "Open the Billing rewrite garden.",
    }),
  ).toBeTruthy();
});

test("the row the person moved to is forgotten when the presses are replaced, so Enter presses nothing they did not see", () => {
  const pressed: string[] = [];
  const rows = (first: string, does: string) =>
    faced(
      "Run something",
      [
        [first, "play", does],
        ["Settings", "settings", "settings"],
      ],
      (what) => pressed.push(what),
    );
  const view = render(rows("Run migration", "Run the migration now."), {
    wrapper: Timed,
  });
  fireEvent.keyDown(view.getByRole("combobox"), { key: "ArrowDown" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Run migration",
  );
  view.rerender(rows("Run migration", "Run the migration now."));
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Run migration",
  );
  view.rerender(rows("Roll back migration", "Roll the migration back now."));
  expect(view.queryByRole("option", { selected: true })).toBeNull();
  fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" });
  expect(pressed).toEqual([]);
});

test("each Combobox option is at least 40px tall on touch while keeping its 36px height on desktop", () => {
  const view = drawnFace(NAME, JUMP);
  const options = view.getAllByRole("option");
  expect(options.map((option) => boxHeightPx(option, DESKTOP_LIGHT))).toEqual([
    36, 36, 36,
  ]);
  expect(
    options.every((option) => boxHeightPx(option, PHONE_LIGHT) >= 40),
  ).toBe(true);
});

test("a narrow Combobox shows a shorter whole-phrase hint and its input grows to at least 40px on touch", () => {
  const view = drawnFace("Jump to a garden, or do something", [
    ["Home", "home", "home"],
  ]);
  const box = view.getByRole("combobox", {
    name: "Jump to a garden, or do something",
  });
  const field = box.parentElement!;
  expect(visibleTextIn(field, DESKTOP_LIGHT)).toBe(
    "Jump to a garden, or do something",
  );
  expect(visibleTextIn(field, NARROW_LIGHT)).toBe("Jump to a garden");
  expect([
    boxHeightPx(box, DESKTOP_LIGHT),
    boxHeightPx(box, PHONE_LIGHT) >= 40,
  ]).toEqual([0, true]);
  fireEvent.change(box, { target: { value: "ho" } });
  expect(visibleTextIn(field, NARROW_LIGHT)).toBe("");
});
