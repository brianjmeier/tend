import { frame, openMenu } from "../../test-support/dom";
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
test("choose the first of many accounts without changing the rest or saving early", async () => {
  const credentials = Array.from({ length: 30 }, (_, i) => ({
    kind: "home" as const,
    name: "desk-" + (i + 1),
  }));
  const work = { ...entries[0]!, accounts: credentials };
  const accounts = credentials.map((credential) => ({
    program: work.name,
    credential,
  }));
  const writes: ModelOrder[] = [];
  const view = render(
    <ModelOrderEditor
      entries={[work]}
      order={{ ...order, accounts }}
      available={[
        {
          account: accounts[1]!,
          reason: "Limited until noon",
          until: null,
          models: [],
        },
      ]}
      save={async (next) => {
        writes.push(next);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  const button = (name: string) => view.getByRole("button", { name });
  fireEvent.click(button("Accounts"));
  await act(async () => {
    openMenu(button("Choose first account"));
    await frame();
  });
  expect(
    view.getByRole("menuitem", { name: /desk-2 · Limited until noon/ }),
  ).toBeTruthy();
  await act(async () => {
    fireEvent.click(view.getByRole("menuitem", { name: "work · desk-30" }));
    await frame();
  });
  expect((button("Move work · desk-30 up") as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect(writes).toHaveLength(0);
  await act(async () => void fireEvent.click(button("Save")));
  expect(writes).toEqual([
    { ...order, accounts: [accounts[29]!, ...accounts.slice(0, 29)] },
  ]);
});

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
  expect(
    view.queryByRole("button", { name: "Choose first account" }),
  ).toBeNull();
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
