import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { Surface, type Done } from "../../description";
import {
  drawnPressing,
  pressingPorts,
  Timed,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Comment shows what it is about and its thread, and what is added to it is handed on and joins the thread", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [Comment("The folder box", 62, 46, [["You", "Should this be a picker?"], ["Iris", "Yes."]], @Do("box"))])',
    ({ what, done }) => heard.push([what, done]),
  );
  expect(view.getByText("The folder box")).toBeTruthy();
  expect(view.getByText("Should this be a picker?")).toBeTruthy();
  const box = view.getByRole("textbox", { name: "Add to The folder box" });
  fireEvent.change(box, { target: { value: "Then a picker it is." } });
  fireEvent.click(view.getByRole("button", { name: "Add" }));
  expect(heard).toEqual([
    ["box", { kind: "set", value: "Then a picker it is." }],
  ]);
  expect(view.getByText("Then a picker it is.")).toBeTruthy();
  expect((box as HTMLInputElement).value).toBe("");
});

test("a Comment adds nothing when nothing was typed", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [Comment("Start", 30, 78, [], @Do("start"))])',
    ({ what, done }) => heard.push([what, done]),
  );
  fireEvent.click(view.getByRole("button", { name: "Add" }));
  expect(heard).toEqual([]);
});

test("a turn the person added shows once the Tendy's thread holds it, and a new thread at the same place shows none of the old one's added turns", () => {
  const ports = pressingPorts(() => {});
  const tree = (about: string, thread: string) => (
    <Surface
      text={`root = Stack("stack", [Comment("${about}", 62, 46, ${thread}, @Do("Answer the remark."))])`}
      ports={ports}
    />
  );
  const view = render(tree("The folder box", '[["Iris", "A picker?"]]'), {
    wrapper: Timed,
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Add to The folder box" }),
    { target: { value: "Yes, tonight." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Add" }));
  view.rerender(
    tree("The folder box", '[["Iris", "A picker?"], ["You", "Yes, tonight."]]'),
  );
  expect(view.getAllByText("Yes, tonight.").length).toBe(1);
  fireEvent.change(
    view.getByRole("textbox", { name: "Add to The folder box" }),
    { target: { value: "And a test." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Add" }));
  view.rerender(tree("The save press", "[]"));
  expect([
    view.queryByText("Yes, tonight."),
    view.queryByText("And a test."),
  ]).toEqual([null, null]);
});
