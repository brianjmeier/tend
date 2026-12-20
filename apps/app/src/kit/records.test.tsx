import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";

import { RecordLine, RecordOpen, Records } from "./records";

afterEach(cleanup);

test("records are a named list: the name with what stands beside it, then a row per record with its title, where it comes from, its own presses and the lines under it, or what opens in its place", () => {
  const view = render(
    <Records
      name="MCP servers"
      mark={null}
      head={<button type="button">Add a server</button>}
      rows={[
        <RecordLine
          busy={false}
          key="notes"
          marks={{ "data-server": "notes" }}
          title="notes"
          from={{ words: "set here", tone: "accent" }}
          facts={null}
          ends={<button type="button">Remove</button>}
          under={<p>https://notes.example</p>}
        />,
        <RecordOpen key="mail" marks={{ "data-server": "mail" }}>
          <p>editing mail</p>
        </RecordOpen>,
      ]}
      empty="No server yet."
    />,
  );
  const list = view.getByRole("list", { name: "MCP servers" });
  const rows = within(list).getAllByRole("listitem");
  expect([
    view.getByText("MCP servers").textContent,
    view.getByRole("button", { name: "Add a server" }) !== null,
    rows.map((row) => [row.getAttribute("data-server"), row.textContent]),
    view.queryByText("No server yet."),
  ]).toEqual([
    "MCP servers",
    true,
    [
      ["notes", "notesset hereRemovehttps://notes.example"],
      ["mail", "editing mail"],
    ],
    null,
  ]);
});

test("with no record it says so under its name", () => {
  const view = render(
    <Records
      name="MCP servers"
      mark={null}
      head={null}
      rows={[]}
      empty="No server yet."
    />,
  );
  expect([
    view.getByText("No server yet.").textContent,
    view.queryAllByRole("listitem"),
  ]).toEqual(["No server yet.", []]);
});

test("a record's title keeps room for its own words: when its presses would leave it narrower than 180px they go to the next line", () => {
  const view = render(
    <Records
      name="Programs"
      mark={null}
      head={null}
      rows={[
        <RecordLine
          busy={false}
          key="one"
          marks={{ "data-one": "" }}
          title="one"
          from={null}
          facts={null}
          ends={<button type="button">Remove</button>}
          under={null}
        />,
      ]}
      empty={null}
    />,
  );
  const head = view.container.querySelector("[data-record-title]")!
    .parentElement as HTMLElement;
  expect([
    head.hasAttribute("data-marked-head"),
    head.className.split(" ").filter((name) => name.startsWith("min-w-")),
  ]).toEqual([true, ["min-w-[180px]"]]);
});

test("a record's own presses are one group, so when there is no room they go to the next line together", () => {
  const view = render(
    <Records
      name="Programs"
      mark={null}
      head={null}
      rows={[
        <RecordLine
          busy={false}
          key="one"
          marks={{ "data-one": "" }}
          title="one"
          from={null}
          facts={null}
          ends={
            <>
              <button type="button">On</button>
              <button type="button">Remove</button>
            </>
          }
          under={null}
        />,
      ]}
      empty={null}
    />,
  );
  const [on, remove] = view.getAllByRole("button");
  expect([
    on!.parentElement === remove!.parentElement,
    on!.parentElement!.hasAttribute("data-record-ends"),
  ]).toEqual([true, true]);
});

test("a record's status stands apart from its presses, so on a narrow card it can sit under the name while the presses keep a line of their own", () => {
  const view = render(
    <Records
      name="Accounts"
      mark={null}
      head={null}
      rows={[
        <RecordLine
          busy={false}
          key="north"
          marks={{}}
          title="north"
          from={null}
          facts={<span>signed in</span>}
          ends={<button type="button">Remove north</button>}
          under={null}
        />,
      ]}
      empty={null}
    />,
  );
  const status = view.getByText("signed in");
  const remove = view.getByRole("button", { name: "Remove north" });
  expect([
    status.closest("[data-record-facts]") !== null,
    status.closest("[data-record-ends]"),
    remove.closest("[data-record-ends]") !== null,
    view.getByRole("listitem").textContent,
  ]).toEqual([true, null, true, "northsigned inRemove north"]);
});

test("a record's mark ends its title's line, apart from its presses, so when the presses wrap the mark stays beside the title", () => {
  const view = render(
    <Records
      name="Rules"
      mark={null}
      head={null}
      rows={[
        <RecordLine
          busy={false}
          key="own"
          marks={{ "data-one": "own" }}
          title="own"
          from={{ words: "set here", tone: "accent" }}
          facts={null}
          ends={<button type="button">Remove own</button>}
          under={null}
        />,
        <RecordLine
          busy={false}
          key="above"
          marks={{ "data-one": "above" }}
          title="above"
          from={{ words: "as Home", tone: "plain" }}
          facts={null}
          ends={null}
          under={null}
        />,
      ]}
      empty={null}
    />,
  );
  const kind = (child: Element): string =>
    child.hasAttribute("data-marked-head")
      ? "head"
      : child.hasAttribute("data-source-mark")
        ? "mark"
        : child.hasAttribute("data-record-title")
          ? "title"
          : "presses";
  const order = (one: string): readonly (readonly string[])[] => {
    const line = view.container.querySelector(`[data-one="${one}"] > div`)!;
    return [
      [...line.children].map(kind),
      [...line.querySelector("[data-marked-head]")!.children].map(kind),
    ];
  };
  expect([order("own"), order("above")]).toEqual([
    [
      ["head", "presses"],
      ["title", "mark"],
    ],
    [["head"], ["title", "mark"]],
  ]);
});
