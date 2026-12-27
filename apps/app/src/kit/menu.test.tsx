import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { frame, openMenu } from "../../test-support/dom";
import { Icon } from "./icons";
import { ContextMenu, MenuButton, PressMenu, type MenuEntry } from "./menu";

afterEach(cleanup);

const GARDENS = Array.from({ length: 24 }, (_, index) => ({
  value: `garden-${index}`,
  label: `Garden ${index}`,
  onChoose: () => {},
}));

const ITEMS: readonly MenuEntry[] = [
  { kind: "item", label: "Rename", onSelect: () => {} },
  { kind: "choice", label: "Grows in", value: "garden-0", options: GARDENS },
];

const BOUNDED = ["max-h-[var(--available-height)]", "overflow-y-auto"];

const bounded = (popup: HTMLElement): readonly boolean[] =>
  BOUNDED.map((name) => popup.classList.contains(name));

const opened = async (trigger: HTMLElement): Promise<void> => {
  await act(async () => {
    openMenu(trigger);
    await frame();
  });
};

describe("a menu taller than the room it has", () => {
  test("a More menu and its Grows in list are each no taller than the room they have, and scroll inside", async () => {
    const view = render(
      <MenuButton items={ITEMS} label="More" width={220} disabled={false} />,
      { wrapper: Timed },
    );
    await opened(view.getByRole("button", { name: "More" }));
    const menu = view.getByRole("menu", { name: "More" });
    await act(async () => {
      fireEvent.mouseDown(
        within(menu).getByRole("menuitem", { name: /^Grows in/ }),
        { button: 0 },
      );
      await frame();
      await frame();
    });
    const gardens = view.getByRole("menu", { name: "Grows in" });

    expect(bounded(menu)).toEqual([true, true]);
    expect(bounded(gardens)).toEqual([true, true]);
    expect(menu.contains(gardens)).toBe(false);
  });

  test("a pressed menu is bounded the same way", async () => {
    const view = render(
      <PressMenu
        kind="quiet"
        items={ITEMS}
        label="Add"
        menuLabel="Add"
        word="Add"
        glyph={<Icon name="plus" size={14} />}
        width={220}
      />,
    );
    await opened(view.getByRole("button", { name: "Add" }));

    expect(bounded(view.getByRole("menu", { name: "Add" }))).toEqual([
      true,
      true,
    ]);
  });

  test("a context menu is bounded the same way", async () => {
    const view = render(
      <ContextMenu items={ITEMS} label="Line" width={220}>
        <div>line</div>
      </ContextMenu>,
    );
    await act(async () => {
      fireEvent.contextMenu(view.getByText("line"));
      await frame();
    });

    expect(bounded(view.getByRole("menu", { name: "Line" }))).toEqual([
      true,
      true,
    ]);
  });
});

describe("a menu with notes, groups and checks", () => {
  test("a group is named by its heading, a checked item says it is checked, and a note is a line nobody presses", async () => {
    const chosen: string[] = [];
    const items: readonly MenuEntry[] = [
      {
        kind: "group",
        label: "Boards of reviewer",
        items: [
          {
            kind: "checked",
            label: "Reviews",
            checked: true,
            onSelect: () => chosen.push("reviews"),
          },
          {
            kind: "checked",
            label: "Inbox",
            checked: false,
            onSelect: () => chosen.push("inbox"),
          },
        ],
      },
      { kind: "note", label: "A role with no boards starts with none." },
    ];
    const view = render(
      <PressMenu
        kind="quiet"
        items={items}
        label="Boards"
        menuLabel="Boards"
        word="Boards"
        glyph={<Icon name="list" size={14} />}
        width={260}
      />,
    );
    await opened(view.getByRole("button", { name: "Boards" }));
    const menu = view.getByRole("menu", { name: "Boards" });
    const group = within(menu).getByRole("group", {
      name: "Boards of reviewer",
    });
    const checks = within(group).getAllByRole("menuitemcheckbox");
    expect(
      checks.map((one) => [one.textContent, one.getAttribute("aria-checked")]),
    ).toEqual([
      ["Reviews", "true"],
      ["Inbox", "false"],
    ]);
    expect(
      within(menu).getByText("A role with no boards starts with none."),
    ).toBeTruthy();
    fireEvent.click(checks[1]!);
    expect(chosen).toEqual(["inbox"]);
  });
});

describe("a menu's choice", () => {
  test("choosing one closes the menu and its list and gives the focus back to the press that opened it", async () => {
    const chosen: string[] = [];
    const roles = ["Digger", "Sifter", "Weeder"].map((label) => ({
      value: label.toLowerCase(),
      label,
      onChoose: () => chosen.push(label),
    }));
    const view = render(
      <MenuButton
        items={[
          { kind: "choice", label: "Role", value: "digger", options: roles },
        ]}
        label="More"
        width={220}
        disabled={false}
      />,
      { wrapper: Timed },
    );
    const more = view.getByRole("button", { name: "More" });
    await opened(more);
    await act(async () => {
      fireEvent.mouseDown(
        within(view.getByRole("menu", { name: "More" })).getByRole("menuitem", {
          name: /^Role/,
        }),
        { button: 0 },
      );
      await frame();
      await frame();
    });
    await act(async () => {
      fireEvent.click(
        within(view.getByRole("menu", { name: "Role" })).getByRole(
          "menuitemradio",
          { name: "Sifter" },
        ),
      );
      await frame();
      await frame();
    });
    expect([
      chosen,
      view.queryAllByRole("menu").length,
      document.activeElement === more,
    ]).toEqual([["Sifter"], 0, true]);
  });
});

describe("a menu pressed from inside a dialog", () => {
  test.each([true, false])(
    "is drawn on the dialog's layer only when its press is in one (%s)",
    async (inDialog) => {
      const menu = (
        <PressMenu
          kind="quiet"
          items={ITEMS}
          label="Add"
          menuLabel="Add"
          word="Add"
          glyph={<Icon name="plus" size={14} />}
          width={220}
        />
      );
      const view = render(
        inDialog ? <div role="dialog">{menu}</div> : <div>{menu}</div>,
        { wrapper: Timed },
      );
      await opened(view.getByRole("button", { name: "Add" }));
      const layer = view
        .getByRole("menu", { name: "Add" })
        .closest(".\\[--z-menu\\:var\\(--z-dialog\\)\\]");
      expect(layer !== null).toBe(inDialog);
    },
  );
});
