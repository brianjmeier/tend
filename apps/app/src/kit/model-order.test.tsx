import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import {
  ModelId,
  Effort,
  ProgramName,
  type ModelOrder,
  type PickEntry,
  type ModelOffer,
} from "../../../../packages/protocol/src/index";
import { Timed } from "../../test-support/descriptions/seen";
import { ModelOrderEditor } from "./model-order";
afterEach(cleanup);
const model = (name: string): ModelOffer => ({
  id: ModelId.spelled(name),
  name,
  efforts: [],
  defaultEffort: null,
  preferred: true,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
});
const program = (name: string, models: string[]): PickEntry => ({
  name: ProgramName.spelled(name),
  kind: "pi",
  shown: name,
  on: true,
  models: {
    listed: { models: models.map(model), at: "2026-01-01T00:00:00.000Z" },
    failed: null,
  },
  accounts: [],
});
const entries = [
  program("work", ["sonnet", "opus"]),
  program("studio", ["gpt"]),
  program("team", ["sonnet", "gpt"]),
];
const order: ModelOrder = {
  accounts: entries.map((e) => ({
    program: e.name,
    credential: { kind: "own" },
  })),
  models: ["sonnet", "gpt"].map((m) => ({
    model: ModelId.spelled(m),
    effort: null,
  })),
};
test("one account reorder affects the preview for every model and writes once on Save", async () => {
  const writes: ModelOrder[] = [];
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={order}
      available={[]}
      save={async (o) => {
        writes.push(o);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  const press = (name: string) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  await press("Accounts");
  await press("Move team up");
  await press("Move team up");
  expect(writes).toHaveLength(0);
  const preview = within(view.getByRole("group", { name: "Effective order" }));
  expect(preview.getByText(/team.*→.*work/)).toBeTruthy();
  expect(preview.getByText(/team.*→.*studio/)).toBeTruthy();
  await press("Save");
  expect(writes).toEqual([
    {
      ...order,
      accounts: [order.accounts![2]!, order.accounts![0]!, order.accounts![1]!],
    },
  ]);
});
test("the model search spans programs and a cancelled choice leaves the current values unchanged", async () => {
  const writes: ModelOrder[] = [];
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={order}
      available={[]}
      save={async (o) => {
        writes.push(o);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Model" }));
  fireEvent.change(view.getByRole("searchbox"), { target: { value: "opu" } });
  fireEvent.click(view.getByRole("button", { name: /^opus/ }));
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(writes).toHaveLength(0);
  expect(view.getByRole("button", { name: "Model" }).textContent).toContain(
    "sonnet",
  );
});

const backupEditor = (entries: readonly PickEntry[], order: ModelOrder) => {
  const writes: ModelOrder[] = [];
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={order}
      available={[]}
      save={async (next) => {
        writes.push(next);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  const press = (name: string | RegExp) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  return { writes, view, press };
};

test("adding an existing model as a backup leaves the order and draft intact", async () => {
  const { writes, view, press } = backupEditor(entries, order);
  await press("Try next");
  await press("Add backup");
  const input = view.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "sonnet" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(view.getByRole("button", { name: "Model" }).textContent).toContain(
    "sonnet",
  );
  expect(view.queryByRole("button", { name: "Save" })).toBeNull();
  expect(view.getByRole("alert").textContent).toContain("already");
  fireEvent.change(input, { target: { value: "opus" } });
  await press(/^opus/);
  await press("Add backup");
  await press(/^gpt/);
  expect(view.getByRole("alert").textContent).toContain("already");
  await press("Save");
  expect(writes.map((o) => o.models?.map((m) => m.model))).toEqual([
    ["sonnet", "gpt", "opus"].map((name) => ModelId.spelled(name)),
  ]);
});

test("the same model at another effort is a distinct backup", async () => {
  const work = program("work", []);
  const { press, view, writes } = backupEditor(
    [
      {
        ...work,
        models: {
          listed: {
            at: "2026-01-01T00:00:00.000Z",
            models: [{ ...model("sonnet"), efforts: [Effort.spelled("high")] }],
          },
          failed: null,
        },
      },
    ],
    {
      accounts: order.accounts!.slice(0, 1),
      models: order.models!.slice(0, 1),
    },
  );
  await press("Try next");
  await press("Add backup");
  await press(/^sonnet/);
  await press("Model default");
  expect(view.getByRole("alert").textContent).toContain("already");
  await press("high");
  await press("Save");
  expect(writes[0]?.models).toEqual([
    ...order.models!.slice(0, 1),
    { model: ModelId.spelled("sonnet"), effort: Effort.spelled("high") },
  ]);
});

test("a model from another program leads straight to the eligible accounts and does not add one implicitly", () => {
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={{
        models: order.models?.slice(0, 1) ?? [],
        accounts: order.accounts!.slice(0, 1),
      }}
      available={[]}
      save={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Model" }));
  fireEvent.click(view.getByRole("button", { name: /^gpt/ }));
  expect(view.getByText("Accounts for every model")).toBeTruthy();
  expect(
    view.getByRole("button", { name: "Accounts" }).textContent,
  ).not.toContain("studio");
  fireEvent.click(view.getByRole("button", { name: /^studio ·/ }));
  expect(
    within(view.getByRole("group", { name: "Effective order" })).getByText(
      "studio",
    ),
  ).toBeTruthy();
});

test("large catalogs keep search across every program without rendering every match", () => {
  const view = render(
    <ModelOrderEditor
      entries={[
        program(
          "work",
          Array.from({ length: 1000 }, (_, i) => "model-" + i),
        ),
      ]}
      order={order}
      available={[]}
      save={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Model" }));
  expect(view.getAllByRole("button").length).toBeLessThan(100);
  fireEvent.change(view.getByRole("searchbox"), {
    target: { value: "model-999" },
  });
  expect(view.getByRole("button", { name: /^model-999/ })).toBeTruthy();
});

test("a remote order change during an edit requires a new choice and Cancel restores the latest order", async () => {
  const writes: ModelOrder[] = [];
  const picker = (value: ModelOrder) => (
    <ModelOrderEditor
      entries={entries}
      order={value}
      available={[]}
      save={async (next) => {
        writes.push(next);
        return null;
      }}
    />
  );
  const view = render(picker(order), { wrapper: Timed });
  const press = (name: string) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  await press("Accounts");
  await press("Move team up");
  view.rerender(picker({ ...order, accounts: [...order.accounts!].reverse() }));
  await press("Save");
  expect(view.getByRole("alert").textContent).toContain("changed elsewhere");
  expect(writes).toHaveLength(0);
  await press("Cancel");
  expect(view.getByRole("button", { name: "Accounts" }).textContent).toContain(
    "team → studio → work",
  );
});
