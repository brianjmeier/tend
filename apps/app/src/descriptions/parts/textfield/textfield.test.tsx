import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { Surface, type Done, type Pressed } from "../../description";
import {
  drawnPressing,
  pressingPorts,
  redrawnPressing,
  Timed,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a TextField hands on what was typed when you leave it, and only when it changed", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [TextField("Account name", "shop-team", @Do("account"))])',
    onDo,
  );
  const box = view.getByRole("textbox", {
    name: "Account name",
  }) as HTMLInputElement;
  expect(box.value).toBe("shop-team");
  fireEvent.blur(box);
  fireEvent.change(box, { target: { value: "shop-two" } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.blur(box);
  expect(heard).toEqual([["account", { kind: "set", value: "shop-two" }]]);
});

test("a value the Tendy took and then put back can be typed and handed on again", () => {
  const { heard, onDo } = told();
  const ports = pressingPorts(onDo);
  const tree = (value: string) => (
    <Surface
      text={`root = Stack("stack", [TextField("Account name", "${value}", @Do("account"))])`}
      ports={ports}
    />
  );
  const view = render(tree("shop-team"), { wrapper: Timed });
  const box = () =>
    view.getByRole("textbox", { name: "Account name" }) as HTMLInputElement;
  fireEvent.change(box(), { target: { value: "shop-two" } });
  fireEvent.keyDown(box(), { key: "Enter" });
  view.rerender(tree("shop-two"));
  view.rerender(tree("shop-team"));
  expect(box().value).toBe("shop-team");
  fireEvent.change(box(), { target: { value: "shop-two" } });
  fireEvent.keyDown(box(), { key: "Enter" });
  fireEvent.blur(box());
  expect(heard).toEqual([
    ["account", { kind: "set", value: "shop-two" }],
    ["account", { kind: "set", value: "shop-two" }],
  ]);
});

test("what is typed and not yet handed on stays while the field is the same, and goes when its value, name or sentence changes", () => {
  const { heard, onDo } = told();
  const at = (name: string, value: string, sentence: string, note: string) =>
    `root = Stack("stack", [TextField("${name}", "${value}", @Do("${sentence}")), Text("${note}")])`;
  const view = redrawnPressing(
    at("Account name", "shop-team", "Name the account.", "Before"),
    onDo,
  );
  const box = (name: string) =>
    view.getByRole("textbox", { name }) as HTMLInputElement;
  fireEvent.change(box("Account name"), { target: { value: "shop-t" } });
  view.redraw(at("Account name", "shop-team", "Name the account.", "After"));
  expect(box("Account name").value).toBe("shop-t");
  view.redraw(at("Account name", "shop-crew", "Name the account.", "After"));
  expect(box("Account name").value).toBe("shop-crew");
  fireEvent.change(box("Account name"), { target: { value: "shop-c" } });
  view.redraw(
    at("Account name", "shop-crew", "Name the account for billing.", "After"),
  );
  expect(box("Account name").value).toBe("shop-crew");
  fireEvent.change(box("Account name"), { target: { value: "shop-c" } });
  view.redraw(
    at("Team name", "shop-crew", "Name the account for billing.", "After"),
  );
  expect(box("Team name").value).toBe("shop-crew");
  fireEvent.blur(box("Team name"));
  expect(heard).toEqual([]);
});
