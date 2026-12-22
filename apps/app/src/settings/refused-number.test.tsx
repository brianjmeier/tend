import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import type { Json } from "../../../../packages/protocol/src/index";
import type { Notice } from "../kit/refusal";
import { HeldNumber } from "./held-number";

afterEach(cleanup);

const REFUSED: Notice = { words: "Tend is not answering", tone: "error" };

const drawn = (answers: (Notice | null)[]) => {
  const sent: Json[] = [];
  const said: string[] = [];
  const view = render(
    <HeldNumber
      value={2}
      pending={false}
      onChoose={async (value) => {
        sent.push(value);
        return answers.shift() ?? null;
      }}
      onPutBack={() => said.push("put back")}
    >
      {(value, choose) => (
        <input
          aria-label="Hours"
          value={String(value)}
          onChange={(event) => choose(Number(event.currentTarget.value))}
        />
      )}
    </HeldNumber>,
  );
  const field = view.getByRole("textbox", {
    name: "Hours",
  }) as HTMLInputElement;
  const type = (value: string) =>
    act(async () => void fireEvent.change(field, { target: { value } }));
  const key = (name: string) =>
    act(async () => void fireEvent.keyDown(field, { key: name }));
  return { sent, said, field, type, key };
};

test("a refused number stays, Enter sends it again, and once it is saved the kept one shows", async () => {
  const { sent, field, type, key } = drawn([REFUSED, null]);
  await type("7");
  const stays = field.value;
  await key("Enter");
  expect([stays, sent, field.value]).toEqual(["7", [7, 7], "2"]);
});

test("Escape puts the kept number back in place of a refused one, with its reason, and goes no further", async () => {
  const { sent, said, field, type, key } = drawn([REFUSED]);
  await type("7");
  await key("Escape");
  expect([field.value, said, sent]).toEqual(["2", ["put back"], [7]]);
});
