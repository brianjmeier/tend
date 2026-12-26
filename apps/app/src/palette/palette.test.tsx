import "../../test-support/dom";
import { WINDOW_REACH } from "../kit/offered";

import { useState } from "react";
import { afterEach, describe, expect, test } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { homeOf } from "../../../../packages/view/src/index";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import { NO_PALETTE_HISTORY } from "../../../../packages/view/src/palette-history";
import {
  paletteView,
  type PaletteRow,
  type PaletteSection,
  type PaletteView,
} from "../../../../packages/view/src/palette";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered";
import { JumpPalette, shellRows } from "./palette";

afterEach(cleanup);

const data = fixture();
const home = homeOf(data)!;

const viewOf = (query: string): PaletteView =>
  paletteView(query, {
    data,
    home,
    onScreen: home.id,
    history: NO_PALETTE_HISTORY,
    archived: [],
    now: FIXTURE_NOW,
    offered: WINDOW_REACH.offered,
    arrange: { split: true, window: true },
    moves: null,
    settings: [],
  });

function Harness({
  ran,
  closed,
}: {
  readonly ran: string[];
  readonly closed: string[];
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <JumpPalette
      find={null}
      layout="panes"
      offered={offeredBy(EVERY_CALL)}
      draftingGarden={false}
      platform="other"
      view={viewOf(query)}
      query={query}
      onQuery={setQuery}
      onRun={(row, opens) => {
        ran.push(opens === "beside" ? `${row.label} beside` : row.label);
        setOpen(false);
      }}
      onCommand={(command) => {
        ran.push(command.kind);
        setOpen(false);
      }}
      onClose={() => {
        closed.push("closed");
        setOpen(false);
      }}
    />
  );
}

const shown = () => {
  const ran: string[] = [];
  const closed: string[] = [];
  const view = render(<Harness ran={ran} closed={closed} />);
  const field = () =>
    view.getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
  return { view, ran, closed, field };
};

const options = (): string[] =>
  [...document.querySelectorAll('[role="option"]')].map(
    (row) => row.textContent ?? "",
  );
const selectedText = (): string | null =>
  document.querySelector('[role="option"][aria-selected="true"]')
    ?.textContent ?? null;

describe("the palette dialog", () => {
  test("opens on its title, with the field focused, its rows grouped under their section, and its foot naming its keys without the title again", async () => {
    const { view, field } = shown();
    const dialog = view.getByRole("dialog", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(
      within(view.getByRole("group", { name: "Actions" }))
        .getAllByRole("option")
        .map((row) => row.textContent),
    ).toEqual([
      "New Tendyin Home",
      "ArchiveRestore or delete what was archived",
      "HealthEach machine's build, start and what went wrong",
      "Split rightHome in a second pane",
      "Open in its own windowHome in a window of its own",
    ]);
    expect(
      within(view.getByRole("group", { name: "Tendies" })).getAllByRole(
        "option",
      )[1]!.textContent,
    ).toBe("MossBuilder · in Home");
    expect((field() as HTMLInputElement).placeholder).toBe(
      "A Tendy's name, or New Tendy",
    );
    expect(dialog.textContent!.endsWith("↑↓ move↵ run⌘↵ open beside")).toBe(
      true,
    );
    expect(
      dialog.textContent!.split("Jump to a garden, a Tendy or a setting")
        .length,
    ).toBe(2);
  });

  test("on a touch screen its foot, which names keys, is not drawn", () => {
    const { view } = shown();
    const foot = within(view.getByRole("dialog")).getByText(
      "move",
    ).parentElement!;
    expect(foot.className.split(" ")).toContain("touch:hidden");
  });

  test("typing narrows the rows, and bolds the letters that matched", () => {
    const { field } = shown();
    fireEvent.change(field(), { target: { value: "rowa" } });
    expect(options()).toEqual(["RowanFixer · in Moss", "MaplePlan · in Rowan"]);
    expect(document.querySelector('[role="option"] strong')?.textContent).toBe(
      "Rowa",
    );
  });

  test("nothing matching says so", () => {
    const { view, field } = shown();
    fireEvent.change(field(), { target: { value: "zzzz" } });
    expect(view.getByText("No matches")).toBeDefined();
  });

  test("an action two keys do is offered once, under the first key", () => {
    const { field } = shown();
    fireEvent.change(field(), { target: { value: ">sidebar" } });
    expect(
      options().filter((row) => row.includes("Hide or show the sidebar")),
    ).toEqual(["Hide or show the sidebar⌘B"]);
  });

  test("the first row is selected; the arrows move the selection and wrap at either end", () => {
    const { field } = shown();
    expect(selectedText()).toBe("New Tendyin Home");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(selectedText()).toBe("ArchiveRestore or delete what was archived");
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(selectedText()).toBe(options().at(-1)!);
    expect(field().getAttribute("aria-activedescendant")).toBe(
      document.querySelector('[role="option"][aria-selected="true"]')!.id,
    );
  });

  test("Enter runs the first row, and the selected row once the arrows moved", () => {
    const first = shown();
    fireEvent.change(first.field(), { target: { value: "Moss" } });
    fireEvent.keyDown(first.field(), { key: "Enter" });
    expect(first.ran).toEqual(["Moss"]);
    cleanup();
    const moved = shown();
    fireEvent.keyDown(moved.field(), { key: "ArrowDown" });
    fireEvent.keyDown(moved.field(), { key: "Enter" });
    expect(moved.ran).toEqual(["Archive"]);
  });

  test("a press on a row runs it", () => {
    const { ran } = shown();
    fireEvent.click(
      document.getElementById(`palette-tendy-${data.tendies[1]!.id}`)!,
    );
    expect(ran).toEqual(["Moss"]);
  });

  test("Enter while an input method is composing runs nothing", () => {
    const { ran, field } = shown();
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(field(), { key: "Enter", keyCode: 229 });
    expect(ran).toEqual([]);
  });

  test("Escape closes it, and so does a press outside it, never one inside", () => {
    const escaped = shown();
    fireEvent.keyDown(escaped.field(), { key: "Escape" });
    expect(escaped.closed).toEqual(["closed"]);
    cleanup();
    const pressed = shown();
    fireEvent.pointerDown(pressed.view.getByRole("dialog"));
    expect(pressed.closed).toEqual([]);
    fireEvent.pointerDown(document.querySelector("[data-palette]")!);
    expect(pressed.closed).toEqual(["closed"]);
  });

  test("the field is a query, not prose: no autocorrect, capitalisation, completion or spellcheck", () => {
    const field = shown().field();
    expect([
      field.getAttribute("autocorrect"),
      field.getAttribute("autocapitalize"),
      field.getAttribute("autocomplete"),
      field.getAttribute("spellcheck"),
    ]).toEqual(["off", "off", "off", "false"]);
  });

  test("Tab stays in the dialog", async () => {
    const { field } = shown();
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(fireEvent.keyDown(field(), { key: "Tab" })).toBe(false);
    expect(document.activeElement).toBe(field());
  });
});

describe("the keyboard owns the selection until the mouse moves", () => {
  test("a row's pointermove after a key leaves the selection alone; once the mouse moves again the row under it is selected", () => {
    const { field } = shown();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    const row = document.querySelectorAll<HTMLElement>('[role="option"]')[3]!;
    fireEvent.pointerMove(row, { clientX: 10, clientY: 40 });
    expect(selectedText()).toBe("ArchiveRestore or delete what was archived");
    fireEvent.pointerMove(row, { clientX: 12, clientY: 44 });
    expect(selectedText()).toBe(row.textContent);
  });

  test("a list scrolling under a resting pointer does not move the selection", () => {
    const { field } = shown();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    const rows = document.querySelectorAll<HTMLElement>('[role="option"]');
    fireEvent.pointerMove(rows[2]!, { clientX: 10, clientY: 40 });
    fireEvent.wheel(rows[2]!, { deltaY: 120 });
    fireEvent.pointerMove(rows[3]!, { clientX: 10, clientY: 40 });
    fireEvent.pointerMove(rows[4]!, { clientX: 10, clientY: 40 });
    expect(selectedText()).toBe("ArchiveRestore or delete what was archived");
  });
});

describe("the highlight stays on its row and the order holds while open", () => {
  const row = (id: string): PaletteRow => ({
    id,
    icon: "sprout",
    label: id,
    parts: [{ text: id, matched: false }],
    sub: "",
    run: { kind: "open", subject: { kind: "home" } },
  });
  const sectioned = (...ids: readonly string[]): PaletteView => ({
    title: "Jump",
    placeholder: "",
    sections: [
      { label: "Tendies", rows: ids.map(row) },
    ] satisfies readonly PaletteSection[],
  });
  const order = () =>
    [...document.querySelectorAll('[role="option"]')].map((each) =>
      each.id.replace("palette-", ""),
    );
  const palette = (view: PaletteView, ran: string[], query = "") => (
    <JumpPalette
      find={null}
      layout="panes"
      offered={offeredBy(EVERY_CALL)}
      draftingGarden={false}
      platform="other"
      view={view}
      query={query}
      onQuery={() => {}}
      onRun={(chosen) => ran.push(chosen.id)}
      onCommand={() => {}}
      onClose={() => {}}
    />
  );

  test("an update that moves the highlighted row leaves Enter on that row", () => {
    const ran: string[] = [];
    const view = render(palette(sectioned("a", "b", "c"), ran));
    const field = view.getByRole("combobox");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    view.rerender(palette(sectioned("b", "c", "a"), ran));
    fireEvent.keyDown(field, { key: "Enter" });
    expect(ran).toEqual(["b"]);
  });

  test("rows keep their opening order until the query changes, new rows join their section's end and gone rows drop out", () => {
    const view = render(palette(sectioned("a", "b", "c"), []));
    view.rerender(palette(sectioned("d", "c", "a", "b"), []));
    expect(order()).toEqual(["a", "b", "c", "d"]);
    view.rerender(palette(sectioned("c", "a", "d"), []));
    expect(order()).toEqual(["a", "c", "d"]);
    view.rerender(palette(sectioned("d", "c", "a"), [], "x"));
    expect(order()).toEqual(["d", "c", "a"]);
  });

  test("the highlight falls back to the first row only when its row is gone", () => {
    const ran: string[] = [];
    const view = render(palette(sectioned("a", "b", "c"), ran));
    const field = view.getByRole("combobox");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    view.rerender(palette(sectioned("a", "c"), ran));
    fireEvent.keyDown(field, { key: "Enter" });
    expect(ran).toEqual(["a"]);
  });
});

describe("the list scrolls only when the selection moves", () => {
  const watchScrolls = () => {
    const scrolled: string[] = [];
    document.querySelectorAll<HTMLElement>('[role="option"]').forEach((row) => {
      row.scrollIntoView = () => {
        scrolled.push(row.id);
      };
    });
    return scrolled;
  };

  test("an update with the same selection leaves the list where it was, and ArrowDown brings the new row into view", () => {
    const view = render(
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={viewOf("")}
        query=""
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={() => {}}
        onClose={() => {}}
      />,
    );
    const scrolled = watchScrolls();
    view.rerender(
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={viewOf("")}
        query=""
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={() => {}}
        onClose={() => {}}
      />,
    );
    expect(scrolled).toEqual([]);
    fireEvent.keyDown(view.getByRole("combobox"), { key: "ArrowDown" });
    expect(scrolled).toEqual(["palette-archive"]);
  });

  test("a wheel scroll stays where it was put when the data updates, even when the selected row leaves the list", () => {
    const row = (id: string): PaletteRow => ({
      id,
      icon: "sprout",
      label: id,
      parts: [{ text: id, matched: false }],
      sub: "",
      run: { kind: "open", subject: { kind: "home" } },
    });
    const sectioned = (...ids: readonly string[]): PaletteView => ({
      title: "Jump",
      placeholder: "",
      sections: [{ label: "Tendies", rows: ids.map(row) }],
    });
    const palette = (view: PaletteView) => (
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={view}
        query=""
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={() => {}}
        onClose={() => {}}
      />
    );
    const view = render(palette(sectioned("a", "b", "c", "d")));
    fireEvent.keyDown(view.getByRole("combobox"), { key: "ArrowDown" });
    const list = view.getByRole("listbox");
    fireEvent.wheel(list, { deltaY: 400 });
    list.scrollTop = 400;
    fireEvent.scroll(list);
    const scrolled = watchScrolls();
    view.rerender(palette(sectioned("a", "b", "c", "d", "e")));
    view.rerender(palette(sectioned("a", "c", "d", "e")));
    expect(selectedText()).toBe("a");
    expect(scrolled).toEqual([]);
    expect(list.scrollTop).toBe(400);
  });

  test("a new query brings its first row into view", () => {
    const { field } = shown();
    const scrolled = watchScrolls();
    fireEvent.change(field(), { target: { value: "rowa" } });
    expect(scrolled.length > 0).toBe(true);
  });
});

describe("closing returns focus to where it was", () => {
  function Opener({ ran }: { readonly ran: string[] }) {
    const [open, setOpen] = useState(false);
    const [opened, setOpened] = useState(false);
    return (
      <>
        <input aria-label="Draft" />
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        {opened ? <input aria-label="Opened" /> : null}
        {open ? (
          <JumpPalette
            find={null}
            layout="panes"
            offered={offeredBy(EVERY_CALL)}
            draftingGarden={false}
            platform="other"
            view={viewOf("")}
            query=""
            onQuery={() => {}}
            onRun={(chosen) => {
              ran.push(chosen.id);
              setOpen(false);
              setOpened(true);
            }}
            onCommand={() => {}}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </>
    );
  }

  const opened = () => {
    const ran: string[] = [];
    const view = render(<Opener ran={ran} />);
    const draft = view.getByRole("textbox", { name: "Draft" });
    draft.focus();
    fireEvent.click(view.getByRole("button", { name: "Open" }));
    draft.focus();
    const field = view.getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    field.focus();
    return { view, ran, draft, field };
  };

  test("Escape gives focus back to the field that had it", async () => {
    const { draft, field } = opened();
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(draft));
  });

  test("a row that ran does not pull focus back to the field", async () => {
    const { view, ran, draft, field } = opened();
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(view.queryByRole("textbox", { name: "Opened" }) === null).toBe(
        false,
      ),
    );
    expect(ran).toEqual(["spawn"]);
    expect(document.activeElement === draft).toBe(false);
  });
});

describe("shell commands in the palette on a phone", () => {
  test("hides pane-splitting, tabbing, and unoffered start/rename commands on one-pane phone reach", () => {
    const phone = offeredBy((name) => PHONE_CALLS.has(name));
    const labels = (query: string) =>
      shellRows(query, {
        keys: "pressed",
        layout: "one",
        offered: phone,
        draftingGarden: false,
      }).map((row) => row.label);
    expect([
      labels("split"),
      labels("new tab"),
      labels("close tab"),
      labels("start"),
      labels("rename"),
    ]).toEqual([[], [], [], [], []]);
    expect(labels("settings").length).toBeGreaterThan(0);
  });
});
