import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import type { FolderListing } from "../../../../../../packages/protocol/src/index";
import { Surface, type Done, type Pressed } from "../../description";
import type { FoldersOn } from "../../../kit/folder-picker";
import {
  drawnFrom,
  pressingPorts,
  Timed,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const PICK =
  'root = Stack("stack", [FolderPick("Your folder", "/work/shop", "folder", @Do("Use the folder the person chose as their folder."))])';

const LISTED: FolderListing = {
  at: "/work/shop",
  folders: ["api", "web"],
  known: [],
};

const folders = (asked: (string | null)[]): FoldersOn => ({
  kind: "on",
  where: "the Mac",
  browse: async (at) => (
    asked.push(at),
    { kind: "read", listing: { ...LISTED, at: at ?? LISTED.at } }
  ),
});

const drawn = (on: FoldersOn, onDo: (pressed: Pressed) => void) =>
  render(
    <Surface
      text={PICK}
      ports={{ ...pressingPorts(onDo), offers: { folders: on, routes: null } }}
    />,
    { wrapper: Timed },
  );

test("a FolderPick shows its path, browses the folders the page hands in, and hands on the folder taken", async () => {
  const heard: [string, Done][] = [];
  const asked: (string | null)[] = [];
  const view = drawn(folders(asked), ({ what, done }) =>
    heard.push([what, done]),
  );
  expect(view.getByText("/work/shop")).toBeTruthy();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Browse" }));
  });
  const dialog = view.getByRole("dialog", { name: "Your folder" });
  await waitFor(() =>
    expect(within(dialog).getByRole("option", { name: "web" })).toBeTruthy(),
  );
  fireEvent.click(within(dialog).getByRole("option", { name: "web" }));
  await waitFor(() => expect(asked).toContain("/work/shop/web"));
  fireEvent.keyDown(within(dialog).getByRole("searchbox"), {
    key: "Enter",
    metaKey: true,
  });
  expect(heard).toEqual([
    [
      "Use the folder the person chose as their folder.",
      { kind: "set", value: "/work/shop/web" },
    ],
  ]);
  expect(view.queryByRole("dialog")).toBeNull();
});

test("where no folders are handed in, a FolderPick shows its path and says choosing is not offered here", () => {
  const view = drawnFrom(PICK);
  expect(view.getByText("/work/shop")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Browse" })).toBeNull();
  expect(view.getByText("Choosing a folder is not offered here.")).toBeTruthy();
});
