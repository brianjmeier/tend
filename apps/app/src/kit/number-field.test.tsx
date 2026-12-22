import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { NumberField } from "./number-field";

afterEach(cleanup);

const typedThen = async (key: string, typed: string) => {
  const committed: number[] = [];
  const view = render(
    <NumberField
      label="Hours"
      value={2}
      least={0}
      most={99}
      digits={2}
      unit="h"
      steppers={false}
      onCommit={(value) => committed.push(value)}
    />,
  );
  const field = view.getByRole("textbox", {
    name: "Hours",
  }) as HTMLInputElement;
  await act(async () => field.focus());
  fireEvent.change(field, { target: { value: typed } });
  await act(async () => void fireEvent.keyDown(field, { key }));
  return { committed, field };
};

test("Enter writes the number typed and leaves the field in hand", async () => {
  const { committed, field } = await typedThen("Enter", "7");
  expect([committed, document.activeElement === field]).toEqual([[7], true]);
});

test("Escape puts the kept number back, and leaving the field then writes nothing", async () => {
  const { committed, field } = await typedThen("Escape", "7");
  const shown = field.value;
  await act(async () => field.blur());
  expect([shown, committed]).toEqual(["2", []]);
});

test("Escape puts the kept number back in a field that was emptied", async () => {
  const { committed, field } = await typedThen("Escape", "");
  expect([field.value, committed]).toEqual(["2", []]);
});

test("an Escape that puts the number back stops there, and one with nothing to put back goes on to what the field is in", async () => {
  const heard: string[] = [];
  const view = render(
    <div onKeyDown={(event) => heard.push(event.key)}>
      <NumberField
        label="Hours"
        value={2}
        least={0}
        most={99}
        digits={2}
        unit="h"
        steppers={false}
        onCommit={() => {}}
      />
    </div>,
  );
  const field = view.getByRole("textbox", { name: "Hours" });
  await act(async () => field.focus());
  fireEvent.change(field, { target: { value: "7" } });
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  const first = heard.length;
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  expect([first, heard]).toEqual([0, ["Escape"]]);
});
