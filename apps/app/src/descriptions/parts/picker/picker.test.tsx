import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { frame, openMenu } from "../../../../test-support/dom";
import type { Done, Pressed } from "../../description";
import {
  drawnFrom,
  drawnPressing,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a Picker shows what is picked, and picking another from its menu hands it on", async () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [Picker("Role", "Builder", ["Builder", "Reviewer"], @Do("role"))])',
    onDo,
  );
  const press = view.getByRole("button", { name: "Role" });
  expect(press.textContent).toBe("Builder");
  await act(async () => {
    openMenu(press);
    await frame();
  });
  fireEvent.click(
    within(view.getByRole("menu", { name: "Role" })).getByRole("menuitem", {
      name: "Reviewer",
    }),
  );
  expect(heard).toEqual([["role", { kind: "set", value: "Reviewer" }]]);
});

test("a Picker with nothing picked says to choose one", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Picker("Machine", "", ["This Mac", "devbox"], @Do("machine"))])',
  );
  expect(view.getByRole("button", { name: "Machine" }).textContent).toBe(
    "Choose one",
  );
});
