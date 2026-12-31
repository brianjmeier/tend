import "../../test-support/dom";
import { render, fireEvent, cleanup, act } from "@testing-library/react";
import { test, expect, afterEach } from "bun:test";
import {
  ModelId,
  type ModelFamily,
} from "../../../../packages/protocol/src/index";
import { Timed } from "../../test-support/descriptions/seen";
import { connectedProgram, optionsFor } from "../../test-support/providers";
import { ModelFamilies } from "./model-families";

const catalog = optionsFor({
  entries: [
    {
      ...connectedProgram,
      models: {
        failed: null,
        listed: {
          at: "2026-01-01T00:00:00Z",
          models: ["us", "global"].map((region) => ({
            id: `gateway/${region}/kimi-k3.1`,
            name: "Moonshot Kimi",
            route: `gateway/${region}`,
            efforts: [],
            defaultEffort: null,
            preferred: false,
            price: null,
            context: null,
            output: null,
            reasoning: null,
            images: null,
          })),
        },
      },
    },
  ],
  banned: [],
});

afterEach(cleanup);
test("a family can combine exact and latest matching models, reorder them and keep its identity on rename", async () => {
  const id = ModelId.spelled("fast");
  const saved: ModelFamily[][] = [];
  const editor = (rows: readonly ModelFamily[]) => (
    <ModelFamilies
      rows={rows}
      catalogs={[catalog, catalog]}
      editable={true}
      mint={() => id}
      write={async (value) => {
        saved.push([...value]);
        return null;
      }}
    />
  );
  const view = render(editor([]), { wrapper: Timed });
  const press = (name: string) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  const enter = (name: string, value: string) =>
    fireEvent.change(view.getByRole("textbox", { name }), {
      target: { value },
    });
  await press("New family");
  enter("Family name", "Fast");
  const box = view.getByRole("combobox", {
    name: "Search models",
  }) as HTMLInputElement;
  const search = (value: string) =>
    act(
      async () =>
        void fireEvent.input(box, {
          inputType: "insertText",
          target: { value },
        }),
    );
  await search("moonSHOT");
  expect(view.getAllByRole("option")).toHaveLength(2);
  await search("/us/");
  const choice = view.getByRole("option");
  expect(choice.textContent).toContain("gateway/us/kimi-k3.1");
  await act(async () => void fireEvent.click(choice));
  expect(box.value).toBe("");
  await search("kimi");
  expect(view.getByRole("option").textContent).toContain(
    "gateway/global/kimi-k3.1",
  );
  await search("not listed");
  expect(view.getByText("No matching models")).toBeTruthy();
  await act(async () => void fireEvent.keyDown(box, { key: "Escape" }));
  await press("Advanced");
  enter("Custom ID or wildcard", "gemini-*-flash");
  await press("Add member");
  await press("Move member 2 up");
  await press("Save family");
  expect(saved[0]).toEqual([
    { id, name: "Fast", members: ["gemini-*-flash", "gateway/us/kimi-k3.1"] },
  ]);
  view.rerender(editor(saved[0]!));
  await press("Edit Fast");
  enter("Family name", "Quick");
  await press("Save family");
  expect(saved[1]).toEqual([{ ...saved[0]![0]!, name: "Quick" }]);
});
