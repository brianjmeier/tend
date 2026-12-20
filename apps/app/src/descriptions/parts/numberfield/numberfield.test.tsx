import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done, Pressed } from "../../description";
import {
  drawnPressing,
  redrawnPressing,
} from "../../../../test-support/descriptions/seen";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a NumberField shows its value and unit, and a step hands on the new number", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [NumberField("Budget", 40, 0, 1000, "dollars", @Do("budget"))])',
    onDo,
  );
  expect(
    (view.getByRole("textbox", { name: "Budget" }) as HTMLInputElement).value,
  ).toBe("40");
  expect(view.getByText("dollars")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "More: Budget" }));
  expect(heard).toEqual([["budget", { kind: "set", value: 41 }]]);
});

test("a number typed and not yet handed on stays while the field is the same, and goes when the description gives another number", () => {
  const { heard, onDo } = told();
  const at = (value: number, note: string) =>
    `root = Stack("stack", [NumberField("Budget", ${value}, 0, 1000, "dollars", @Do("Keep to the budget the person set.")), Text("${note}")])`;
  const view = redrawnPressing(at(40, "Before"), onDo);
  const box = () =>
    view.getByRole("textbox", { name: "Budget" }) as HTMLInputElement;
  fireEvent.change(box(), { target: { value: "55" } });
  view.redraw(at(40, "After"));
  expect(box().value).toBe("55");
  view.redraw(at(60, "After"));
  expect(box().value).toBe("60");
  fireEvent.blur(box());
  expect(heard).toEqual([]);
});

test("a NumberField leaves breathing room after its unit so the unit is not flush against the right edge", () => {
  const view = drawnPressing(
    'root = Stack("stack", [NumberField("Stop starting Tendies after this much a day", 40, 0, 1000, "dollars", @Do("budget"))])',
    () => {},
  );
  const unit = view.getByText("dollars");
  const wrapper = unit.closest("[role=group]")!.firstElementChild!;
  const rightInset =
    computedStyleOf(unit, DESKTOP_LIGHT).get("padding-right") ??
    computedStyleOf(wrapper, DESKTOP_LIGHT).get("padding-right") ??
    "0px";
  expect(Number.parseFloat(rightInset)).toBeGreaterThan(0);
});
