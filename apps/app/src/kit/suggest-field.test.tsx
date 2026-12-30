import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { act, useState } from "react";

import { SuggestField } from "./suggest-field";

afterEach(cleanup);

test("Escape closes the suggestions first, then reaches the form around it with the words kept", async () => {
  const outside: string[] = [];
  function Field() {
    const [value, type] = useState("");
    return (
      <div role="none" onKeyDown={(event) => outside.push(event.key)}>
        <SuggestField
          label="Model"
          placeholder=""
          value={value}
          suggestions={["opus", "sonnet"]}
          onType={type}
          onEnter={() => {}}
        />
      </div>
    );
  }
  const view = render(<Field />);
  const field = view.getByRole("combobox", {
    name: "Model",
  }) as HTMLInputElement;
  await act(async () => {
    fireEvent.input(field, { target: { value: "op" } });
  });
  await act(async () => void fireEvent.keyDown(field, { key: "ArrowDown" }));
  expect(field.getAttribute("aria-expanded")).toBe("true");
  outside.length = 0;
  const escape = () =>
    act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  await escape();
  expect([field.value, outside]).toEqual(["op", []]);
  await escape();
  expect([field.value, outside]).toEqual(["op", ["Escape"]]);
});
