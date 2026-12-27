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
  ProgramName,
  type ModelOrder,
  type PickEntry,
  type ModelOffer,
} from "../../../../packages/protocol/src/index";
import { focusAskedWhile, noneScrolled } from "../../test-support/focus";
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

test.each([
  ["Model", "opus", "Model order"],
  ["Model", "gpt", "Accounts for every model"],
  ["Try next", "opus", "Model order"],
] as const)(
  "%s returns focus to Back after choosing %s for %s",
  async (opener, name, panel) => {
    const view = render(
      <ModelOrderEditor
        entries={entries}
        order={{
          models: order.models!.slice(0, 1),
          accounts: order.accounts!.slice(0, 1),
        }}
        available={[]}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    const button = (name: string) => view.getByRole("button", { name });
    const from = button(opener);
    from.focus();
    fireEvent.click(from);
    if (opener === "Try next") fireEvent.click(button("Add backup"));
    const field = view.getByRole("searchbox");
    expect(document.activeElement === field).toBe(true);
    fireEvent.change(field, { target: { value: name } });
    const asked = await focusAskedWhile(() =>
      fireEvent.keyDown(field, { key: "Enter" }),
    );
    expect(noneScrolled(asked)).toBe(true);
    expect(view.getByText(panel)).toBeTruthy();
    expect(document.activeElement === button("Back")).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(view.queryByText(panel)).toBeNull();
    expect(document.activeElement === from).toBe(true);
    expect(button("Save")).toBeTruthy();
  },
);

test("switching panels with a summary button leaves focus on that button", () => {
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={order}
      available={[]}
      save={async () => null}
    />,
    { wrapper: Timed },
  );
  const button = (name: string) => view.getByRole("button", { name });
  fireEvent.click(button("Model"));
  const accounts = button("Accounts");
  accounts.focus();
  fireEvent.click(accounts);
  expect(document.activeElement === accounts).toBe(true);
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
