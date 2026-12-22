import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { SettingId } from "../../../../packages/protocol/src/index";
import { TextField } from "./declared";

afterEach(cleanup);

const LABEL = "The label";

const drawn = () => {
  const sent: string[] = [];
  const view = render(
    <TextField
      setting={{
        path: [],
        id: SettingId.spelled("pr.adrLabel"),
        label: LABEL,
        control: { kind: "text", trims: true },
        value: "adr",
      }}
      control={{ kind: "text", trims: true }}
      value="adr"
      onPutBack={() => {}}
      onCommit={async (value) => {
        sent.push(value);
        return null;
      }}
    />,
  );
  const field = view.getByRole("textbox", { name: LABEL }) as HTMLInputElement;
  return { sent, field };
};

test("Escape puts the kept value back, and leaving the field then writes nothing", async () => {
  const { sent, field } = drawn();
  fireEvent.change(field, { target: { value: "decision" } });
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  await act(async () => void fireEvent.blur(field));
  expect([field.value, sent]).toEqual(["adr", []]);
});
