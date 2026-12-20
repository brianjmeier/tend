import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { frame } from "../../../../test-support/dom";
import { Surface } from "../../description";
import { IN_THE_BOX } from "../../../kit-page/box";
import { Opening } from "../../../../test-support/descriptions/opening";
import {
  drawnFrom,
  drawnPressing,
  pressingPorts,
  problemsOf,
  Timed,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const PROGRAMS =
  'root = Stack("stack", [Menu("Program", @Do("close"), [Press("Claude Code", "terminal", @Do("claude code")), Press("Pi", "terminal", @Do("pi")), Press("Codex", "terminal", @Do("codex"))])])';

const settled = async (): Promise<void> => {
  await act(async () => {
    await frame();
    await frame();
  });
};

test("a Menu lists its presses, each a glyph beside a word, and nothing in it is picked for the person", async () => {
  const view = drawnFrom(PROGRAMS);
  await settled();
  const menu = view.getByRole("menu", { name: "Program" });
  const items = within(menu).getAllByRole("menuitem");
  expect(
    items.map((item) => [item.textContent, item.querySelector("svg") !== null]),
  ).toEqual([
    ["Claude Code", true],
    ["Pi", true],
    ["Codex", true],
  ]);
  expect(document.activeElement).toBe(menu);
  expect(items.filter((item) => item.hasAttribute("data-highlighted"))).toEqual(
    [],
  );
});

test("the arrow keys move to an item, and pressing one reports what that press does", async () => {
  const pressed: string[] = [];
  const view = drawnPressing(PROGRAMS, ({ what }) => pressed.push(what));
  await settled();
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    await frame();
  });
  expect(document.activeElement?.textContent).toBe("Claude Code");
  fireEvent.click(
    within(view.getByRole("menu")).getByRole("menuitem", { name: "Pi" }),
  );
  expect(pressed).toEqual(["pi"]);
});

test("Esc reports closing, and focus goes back to the press that opened the Menu once the page takes it away", async () => {
  const pressed: string[] = [];
  const shut =
    'root = Stack("row", [Press("Program", "terminal", @Do("open"))])';
  const open =
    'root = Stack("row", [Press("Program", "terminal", @Do("open")), Menu("Program", @Do("close"), [Press("Pi", "terminal", @Do("pi"))])])';
  const view = render(
    <Opening shut={shut} open={open} onDo={({ what }) => pressed.push(what)} />,
    { wrapper: Timed },
  );
  view.getByRole("button", { name: "Program" }).focus();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Program" }));
    await frame();
    await frame();
  });
  expect(document.activeElement).toBe(
    view.getByRole("menu", { name: "Program" }),
  );
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await frame();
    await frame();
  });
  expect(pressed).toEqual(["open", "close"]);
  expect(view.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Program" }),
  );
});

test("in the kit page's box a Menu sits in place and leaves focus where it was", () => {
  const pressed: string[] = [];
  const view = render(
    <Surface
      text={PROGRAMS}
      ports={{
        ...pressingPorts(({ what }) => pressed.push(what)),
        place: IN_THE_BOX,
      }}
    />,
    { wrapper: Timed },
  );
  const menu = view.getByRole("menu", { name: "Program" });
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Codex" }));
  fireEvent.keyDown(menu, { key: "Escape" });
  expect(pressed).toEqual(["codex", "close"]);
});

test("a Menu holds only presses: anything else is left out and reported", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Menu("Program", @Do("close"), [Text("Pi")])])',
  );
  expect(view.queryByRole("menu")).toBeNull();
  expect(
    problemsOf(view).some((problem) => problem.startsWith("In root, Menu")),
  ).toBe(true);
});

test("each press in a Menu is described by the whole sentence its Tendy is told", async () => {
  const view = drawnPressing(
    'root = Stack("stack", [Menu("Program", @Do("Close the menu."), [Press("Pi", "terminal", @Do("Run this Tendy on Pi from now on."))])])',
    () => {},
  );
  await settled();
  expect(
    within(view.getByRole("menu")).getByRole("menuitem", {
      name: "Pi",
      description: "Run this Tendy on Pi from now on.",
    }),
  ).toBeTruthy();
});
