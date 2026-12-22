import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { useRef, useState } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { SettingId } from "../../../../packages/protocol/src/index";
import type { Notice } from "../kit/refusal";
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

// The field as its row draws it: a value on its way shows as the value until it is refused, and saves finish in order.
function Row({ refuse }: { readonly refuse: Promise<boolean> }) {
  const [value, setValue] = useState("adr");
  const before = useRef(refuse);
  return (
    <TextField
      setting={{
        path: [],
        id: SettingId.spelled("pr.adrLabel"),
        label: LABEL,
        control: { kind: "text", trims: true },
        value,
      }}
      control={{ kind: "text", trims: true }}
      value={value}
      onPutBack={() => {}}
      onCommit={async (next) => {
        SENT.push(next);
        setValue(next);
        const mine = before.current;
        before.current = Promise.resolve(false);
        if (!(await mine)) return null;
        setValue((now) => (now === next ? "adr" : now));
        return { words: "Tend is busy", tone: "error" };
      }}
    />
  );
}

const SENT: string[] = [];

const inRow = (refuse: Promise<boolean>) => {
  SENT.length = 0;
  const field = render(<Row refuse={refuse} />).getByRole("textbox", {
    name: LABEL,
  }) as HTMLInputElement;
  return {
    field,
    type: (value: string) => fireEvent.change(field, { target: { value } }),
    enter: () =>
      act(async () => void fireEvent.keyDown(field, { key: "Enter" })),
    leave: () => act(async () => void fireEvent.blur(field)),
  };
};

test("a value refused after its field was left comes back to the field", async () => {
  const answer = Promise.withResolvers<boolean>();
  const { field, type, enter, leave } = inRow(answer.promise);
  type("bad");
  await enter();
  await leave();
  await act(async () => answer.resolve(true));
  expect([field.value, SENT]).toEqual(["bad", ["bad"]]);
});

test("a save that ends while more is being typed leaves the typing alone", async () => {
  const answer = Promise.withResolvers<boolean>();
  const { field, type, enter } = inRow(answer.promise);
  type("one");
  await enter();
  type("one more");
  await act(async () => answer.resolve(false));
  expect(field.value).toBe("one more");
});

test("an Escape that puts the value back stops there, and one with nothing to put back goes on to what the field is in", async () => {
  const heard: string[] = [];
  const view = render(
    <div onKeyDown={(event) => heard.push(event.key)}>
      <Row refuse={Promise.resolve(false)} />
    </div>,
  );
  const field = view.getByRole("textbox", { name: LABEL });
  fireEvent.change(field, { target: { value: "decision" } });
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  const first = heard.length;
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  expect([first, heard]).toEqual([0, ["Escape"]]);
});

test("an older value refused after a newer one was sent does not come back over it", async () => {
  const answers = [
    Promise.withResolvers<Notice | null>(),
    Promise.withResolvers<Notice | null>(),
  ];
  let sent = 0;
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
      onCommit={() => answers[sent++]!.promise}
    />,
  );
  const field = view.getByRole("textbox", { name: LABEL }) as HTMLInputElement;
  const enter = async (value: string): Promise<void> => {
    fireEvent.change(field, { target: { value } });
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
  };
  await enter("bad");
  await enter("good");
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  await act(async () =>
    answers[0]!.resolve({ words: "Tend is busy", tone: "error" }),
  );
  await act(async () => answers[1]!.resolve(null));
  expect(field.value).toBe("adr");
});
