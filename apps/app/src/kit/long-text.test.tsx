import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { LongText } from "./long-text";
import { FOCUS_RING } from "./primitives";

afterEach(cleanup);

const RECIPE = "git worktree add ../shop-checkout\ncd ../shop-checkout";

test("long text is many lines under its label, saved whole with Save", () => {
  const saved: string[] = [];
  const view = render(
    <LongText
      label="Checkout recipe"
      value={RECIPE}
      json={false}
      onSave={(text) => saved.push(text)}
      onCancel={() => {}}
    />,
  );
  const box = view.getByRole("textbox", {
    name: "Checkout recipe",
  }) as HTMLTextAreaElement;
  expect([box.tagName, box.value]).toEqual(["TEXTAREA", RECIPE]);
  fireEvent.change(box, { target: { value: `${RECIPE}\nbun install` } });
  const save = view.getByRole("button", { name: "Save" });
  expect(save.querySelector("svg")).not.toBeNull();
  fireEvent.click(save);
  expect(saved).toEqual([`${RECIPE}\nbun install`]);
});

test("Cancel puts back the text it was given and saves nothing", () => {
  const said: string[] = [];
  const view = render(
    <LongText
      label="Checkout recipe"
      value={RECIPE}
      json={false}
      onSave={() => said.push("saved")}
      onCancel={() => said.push("cancelled")}
    />,
  );
  const box = view.getByRole("textbox", {
    name: "Checkout recipe",
  }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "rm everything" } });
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect([said, box.value]).toEqual([["cancelled"], RECIPE]);
});

test("JSON that does not parse is refused with why, and nothing is saved", () => {
  const saved: string[] = [];
  const view = render(
    <LongText
      label="Rules"
      value={'{"allow": []}'}
      json={true}
      onSave={(text) => saved.push(text)}
      onCancel={() => {}}
    />,
  );
  fireEvent.change(view.getByRole("textbox", { name: "Rules" }), {
    target: { value: '{"allow": [' },
  });
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect(saved).toEqual([]);
  expect(view.getByRole("alert").textContent).toStartWith(
    "This is not JSON, so nothing was sent: ",
  );
  fireEvent.change(view.getByRole("textbox", { name: "Rules" }), {
    target: { value: '{"allow": ["git"]}' },
  });
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect([saved, view.queryByRole("alert")]).toEqual([
    ['{"allow": ["git"]}'],
    null,
  ]);
});

test("Save on text left as it was given writes nothing, so a setting at its default stays there", () => {
  const saved: string[] = [];
  const view = render(
    <LongText
      label="Layout"
      value={'{\n  "columns": 2\n}'}
      json={true}
      onSave={(text) => saved.push(text)}
      onCancel={() => {}}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect(saved).toEqual([]);
});

test("long text draws the app's one focus ring and nothing takes it off", () => {
  const view = render(
    <LongText
      label="Checkout recipe"
      value={RECIPE}
      json={false}
      onSave={() => {}}
      onCancel={() => {}}
    />,
  );
  const box = view.getByRole("textbox", { name: "Checkout recipe" });
  expect([
    FOCUS_RING.split(" ").filter((one) => !box.classList.contains(one)),
    box.classList.contains("outline-none"),
  ]).toEqual([[], false]);
});
