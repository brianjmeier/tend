import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
  isVisibleIn,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("the scrolling column leaves room for a garden's two-pixel focus outline", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Sidebar("Gardens", [Gardens("Gardens")])])',
    fixture(),
  );
  const moss = view.getByRole("treeitem", { name: "Moss" });
  const column = moss.closest(".overflow-y-auto")!;
  const style = computedStyleOf(column, DESKTOP_LIGHT);
  expect(style.get("padding-left")).toBe("2px");
  expect(style.get("padding-block")).toBe("2px");
});

test("a Sidebar is a landmark under its name, its Bar sits at its foot, and Hide folds it to one press, named as it is, that opens it again", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Sidebar("Gardens", [Text("A row"), Bar("foot", [Text("At the foot")])])])',
    fixture(),
  );
  const side = view.getByRole("navigation", { name: "Gardens" });
  expect(within(side).getByText("A row")).toBeTruthy();
  expect(
    within(side.querySelector<HTMLElement>("[data-side-foot]")!).getByText(
      "At the foot",
    ),
  ).toBeTruthy();
  fireEvent.click(within(side).getByRole("button", { name: "Hide" }));
  expect(isVisibleIn(side, DESKTOP_LIGHT)).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  expect(isVisibleIn(side, DESKTOP_LIGHT)).toBe(true);
});

test("inside a Shell a Sidebar leaves it to the Shell's width at first: open where the top bar fits beside it, folded where it does not; Hide and the folded press both turn it the other way, hidden where it was open and a sheet where it was folded", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Text("Body")])])',
    fixture(),
  );
  const side = view.container.querySelector<HTMLElement>(
    "[data-shell-side] [data-side]",
  )!;
  expect(side.dataset.side).toBe("by width");
  expect(view.getByRole("navigation", { name: "Gardens" }).className).toContain(
    "@max-[720px]/shell:hidden",
  );
  expect(
    view.getByRole("button", { name: "Gardens" }).closest("[data-side-folded]")!
      .className,
  ).toContain("@max-[720px]/shell:flex");
  fireEvent.click(view.getByRole("button", { name: "Hide" }));
  expect(
    view.container.querySelector<HTMLElement>("[data-side]")!.dataset.side,
  ).toBe("turned");
  expect(view.getByRole("navigation", { name: "Gardens" }).className).toContain(
    "@max-[720px]/shell:absolute",
  );
  fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  expect(
    view.container.querySelector<HTMLElement>("[data-side]")!.dataset.side,
  ).toBe("by width");
});

const SHELL_WITH_SIDE =
  'root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row"), Open("Settings", "settings", "settings")]), Bar("top", [Jump("Jump")]), Text("Body")])])';

const sideIs = (container: HTMLElement): string | undefined =>
  container.querySelector<HTMLElement>("[data-side]")!.dataset.side;

test("inside a Shell a Sidebar's press that opens it sits at the start of the Shell's top bar, in the same row as the bar", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  const top = view.container.querySelector<HTMLElement>("[data-shell-top]")!;
  expect(within(top).getByRole("button", { name: "Gardens" })).toBeTruthy();
  expect(
    top
      .querySelector("[data-shell-unfold]")!
      .compareDocumentPosition(
        within(top).getByRole("button", { name: /^Jump/ }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("where the Shell is narrow an opened Sidebar is a sheet over the frame with a dim behind it, and the dim, Esc or a press inside it puts it away", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  const open = () =>
    fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  open();
  expect(view.getByRole("navigation", { name: "Gardens" }).className).toContain(
    "@max-[720px]/shell:absolute",
  );
  const dim = view.container.querySelector<HTMLElement>("[data-side-dim]")!;
  expect([
    dim.className.includes("hidden"),
    dim.className.includes("@max-[720px]/shell:block"),
  ]).toEqual([true, true]);
  fireEvent.click(dim);
  expect([
    sideIs(view.container),
    view.container.querySelector("[data-side-dim]"),
  ]).toEqual(["by width", null]);
  open();
  fireEvent.keyDown(
    within(view.getByRole("navigation", { name: "Gardens" })).getByText(
      "A row",
    ),
    { key: "Escape" },
  );
  expect(sideIs(view.container)).toBe("by width");
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Gardens" }),
  );
  open();
  fireEvent.click(
    within(view.getByRole("navigation", { name: "Gardens" })).getByRole(
      "button",
      { name: "Settings" },
    ),
  );
  expect(sideIs(view.container)).toBe("by width");
});

test("Hide in an opened sheet puts it away, and a press inside it does not open it again", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  fireEvent.click(view.getByRole("button", { name: "Hide" }));
  expect([
    sideIs(view.container),
    view.container.querySelector("[data-side-dim]"),
  ]).toEqual(["by width", null]);
});

test("inside a Shell a Sidebar's one Jump sits under its head and, for where it is hidden, beside its unfold press in the Shell's top band; it fills its row by its own look, and the Sidebar reaches into no markup of it", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Sidebar("Gardens", [Jump("Jump"), Text("A row")]), Text("Body")])])',
    fixture(),
  );
  const side = view.getByRole("navigation", { name: "Gardens" });
  const top = view.container.querySelector<HTMLElement>("[data-shell-top]")!;
  const jumps = [
    within(side).getByRole("button", { name: /^Jump/ }),
    within(top).getByRole("button", { name: /^Jump/ }),
  ];
  expect(
    within(top)
      .getAllByRole("button")
      .map((press) => press.textContent),
  ).toEqual(["Gardens", "Jump⌘K"]);
  expect(
    jumps.map((jump) => computedStyleOf(jump, DESKTOP_LIGHT).get("width")),
  ).toEqual(["100%", "100%"]);
  expect(
    [...view.container.querySelectorAll("[data-side] *")].filter((one) =>
      (one.getAttribute("class") ?? "").includes("[&_"),
    ).length,
  ).toBe(0);
});

test("a sheet opened from the keyboard takes the focus into itself, and Tab walks only what is in it", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  const gardens = view.getByRole("button", { name: "Gardens" });
  gardens.focus();
  fireEvent.click(gardens);
  const sheet = view.getByRole("navigation", { name: "Gardens" });
  const inside = [...sheet.querySelectorAll<HTMLElement>("button")];
  const first = inside[0]!;
  const last = inside.at(-1)!;
  const seen = [document.activeElement === first];
  last.focus();
  fireEvent.keyDown(last, { key: "Tab" });
  seen.push(document.activeElement === first);
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  seen.push(document.activeElement === last);
  first.blur();
  fireEvent.keyDown(document.body, { key: "Tab" });
  seen.push(sheet.contains(document.activeElement));
  expect(seen).toEqual([true, true, true, true]);
});

test("Escape puts an opened sheet away wherever the focus is, and gives the focus back to Gardens", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  (document.activeElement as HTMLElement).blur();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect([
    sideIs(view.container),
    document.activeElement === view.getByRole("button", { name: "Gardens" }),
  ]).toEqual(["by width", true]);
});

test("a sheet put away by its dim gives the focus back to Gardens", () => {
  const { view } = drawnLive(SHELL_WITH_SIDE, fixture());
  fireEvent.click(view.getByRole("button", { name: "Gardens" }));
  fireEvent.click(
    view.container.querySelector<HTMLElement>("[data-side-dim]")!,
  );
  expect(
    document.activeElement === view.getByRole("button", { name: "Gardens" }),
  ).toBe(true);
});
