import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { act, useState } from "react";

import { chooseOption, optionsIn } from "../../test-support/select";
import { lettersOf } from "../shell/keys";
import { Select } from "./select";

afterEach(cleanup);

function Fruit({ heard }: { readonly heard: (value: string) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Select
      label="Fruit"
      className=""
      value={value}
      placeholder="Choose a fruit"
      options={[
        { value: "a", label: "Apple" },
        { value: "b", label: "Blackberry", disabled: true },
      ]}
      groups={[{ name: "Citrus", options: [{ value: "l", label: "Lemon" }] }]}
      onChoose={(next) => {
        heard(next);
        setValue(next);
      }}
    />
  );
}

test("shows its placeholder, offers every option, and shows the one chosen", async () => {
  const heard: string[] = [];
  const view = render(<Fruit heard={(value) => heard.push(value)} />);
  const trigger = view.getByRole("combobox", { name: "Fruit" });
  expect(trigger.textContent).toBe("Choose a fruit");
  expect(await optionsIn(trigger)).toEqual(["Apple", "Blackberry", "Lemon"]);
  await chooseOption(trigger, "Blackberry");
  expect(heard).toEqual([]);
  await chooseOption(trigger, "Lemon");
  expect([heard, trigger.textContent]).toEqual([["l"], "Lemon"]);
  expect(document.querySelector("select")).toBeNull();
});

test("letters typed on a closed dropdown are its own, never a page shortcut", () => {
  const view = render(<Fruit heard={() => {}} />);
  expect(lettersOf(view.getByRole("combobox", { name: "Fruit" }))).toBe(
    "field",
  );
});

test("Escape closes the list alone and leaves what is around it open", async () => {
  const outside: string[] = [];
  const view = render(
    <div role="none" onKeyDown={(event) => outside.push(event.key)}>
      <Fruit heard={() => {}} />
    </div>,
  );
  const trigger = view.getByRole("combobox", { name: "Fruit" });
  await optionsIn(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(within(document.body).queryByRole("listbox")).toBeNull();
  expect(outside).toEqual([]);
  await act(async () => void fireEvent.keyDown(trigger, { key: "Escape" }));
  expect(outside).toEqual(["Escape"]);
});

test("choosing an option is not a press on what holds the dropdown", async () => {
  const pressed: EventTarget[] = [];
  const view = render(
    <div role="none" onClick={(event) => pressed.push(event.target)}>
      <Fruit heard={() => {}} />
    </div>,
  );
  const trigger = view.getByRole("combobox", { name: "Fruit" });
  await chooseOption(trigger, "Lemon");
  expect(trigger.textContent).toBe("Lemon");
  expect(pressed.every((target) => trigger.contains(target as Node))).toBe(
    true,
  );
});
