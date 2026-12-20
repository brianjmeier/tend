import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a TimeField shows its time and hands on the time chosen, described by the whole sentence", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [TimeField("Resets daily at", "07:30", @Do("Reset the budget daily at the time the person chose."))])',
    ({ what, done }) => heard.push([what, done]),
  );
  expect(
    view.getByRole("group", {
      name: "Resets daily at",
      description: "Reset the budget daily at the time the person chose.",
    }),
  ).toBeTruthy();
  const field = view.getByLabelText("Resets daily at", {
    selector: "input",
  }) as HTMLInputElement;
  expect(field.value).toBe("07:30");
  fireEvent.change(field, { target: { value: "21:05" } });
  expect(heard).toEqual([
    [
      "Reset the budget daily at the time the person chose.",
      { kind: "set", value: "21:05" },
    ],
  ]);
});
