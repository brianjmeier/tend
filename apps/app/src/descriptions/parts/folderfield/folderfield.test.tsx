import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done, Pressed } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";
import {
  breakSegmentsOf,
  computedStyleOf,
  DESKTOP_LIGHT,
  type DrawnEnv,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a FolderField shows its path, and choosing a folder is handed to the page as a press", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [FolderField("Code", "~/work/shop", @Do("code-folder")), FolderField("Own", "", @Do("own-folder"))])',
    onDo,
  );
  expect(view.getByText("~/work/shop")).toBeTruthy();
  expect(view.getByText("No folder chosen")).toBeTruthy();
  fireEvent.click(
    view.getByRole("button", { name: "Choose a folder for Code" }),
  );
  expect(heard).toEqual([["code-folder", { kind: "pressed" }]]);
});

test("a FolderField path breaks after slashes rather than mid-word", () => {
  const view = drawnPressing(
    'root = Stack("stack", [FolderField("Code", "~/work/shop", @Do("code-folder"))])',
    () => {},
  );
  const path = view.getByText("~/work/shop");
  const style = computedStyleOf(path, DESKTOP_LIGHT);
  expect([
    style.get("word-break") === "break-all",
    style.get("overflow-wrap"),
  ]).toEqual([false, "break-word"]);
  expect(breakSegmentsOf(path)).toEqual(["~/", "work/", "shop"]);
});

test("a narrow FolderField stacks label above value whole and balances its label", () => {
  const pane: DrawnEnv = {
    appearance: "light",
    touch: false,
    containerWidth: 448,
  };
  const view = drawnPressing(
    'root = Stack("stack", [FolderField("Where code lives on this machine", "~/work/shop", @Do("code-folder"))])',
    () => {},
  );
  const label = view.getByText("Where code lives on this machine");
  const row = label.parentElement!;
  expect([
    computedStyleOf(row, pane).get("flex-wrap"),
    computedStyleOf(label, pane).get("text-wrap"),
  ]).toEqual(["wrap", "balance"]);
});
