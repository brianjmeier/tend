import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { SettingId } from "../../../../packages/protocol/src/index";
import { TextField } from "./declared";

afterEach(cleanup);

const LABEL = "The label";

const drawn = (refuses: (value: string) => boolean) => {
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
        return refuses(value)
          ? { words: "Tend is busy", tone: "error" as const }
          : null;
      }}
    />,
  );
  const field = view.getByRole("textbox", { name: LABEL }) as HTMLInputElement;
  return { sent, field };
};

test("Escape puts the kept value back, and leaving the field then writes nothing", async () => {
  const { sent, field } = drawn(() => false);
  fireEvent.change(field, { target: { value: "decision" } });
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  await act(async () => void fireEvent.blur(field));
  expect([field.value, sent]).toEqual(["adr", []]);
});

test("a value refused once is sent again when it is typed again later", async () => {
  let busy = true;
  const { sent, field } = drawn(() => busy);
  const type = async (value: string): Promise<void> => {
    fireEvent.change(field, { target: { value } });
    await act(async () => void fireEvent.blur(field));
  };
  await type("one");
  await act(async () => void fireEvent.blur(field));
  busy = false;
  await type("two");
  await type("one");
  expect(sent).toEqual(["one", "two", "one"]);
});
