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
  Effort,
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

test("read-only defaults show every account because their order cannot be opened", () => {
  const view = render(
    <ModelOrderEditor
      entries={entries}
      order={{
        models: order.models,
        accounts: ["a", "b", "c", "d"].map((name) => ({
          program: entries[0]!.name,
          credential: { kind: "home", name },
        })),
      }}
      available={[]}
      save={null}
    />,
    { wrapper: Timed },
  );
  expect(view.getByRole("button", { name: "Accounts" }).textContent).toContain(
    "work · a → work · b → work · c → work · d",
  );
});

test("account summaries show three in order and count only eligible accounts for each model", () => {
  const work = entries[0]!;
  const accounts = ["a → b", "limited", "c", "d", "e"].map((name) => ({
    program: work.name,
    credential: { kind: "home" as const, name },
  }));
  const view = render(
    <ModelOrderEditor
      entries={[work]}
      order={{ models: order.models!.slice(0, 1), accounts }}
      available={accounts.map((account, i) => ({
        account,
        reason: null,
        until: null,
        models: (i === 1 ? ["opus"] : ["sonnet", "opus"]).map(ModelId.spelled),
      }))}
      save={async () => null}
    />,
    { wrapper: Timed },
  );
  const button = (name: string | RegExp) => view.getByRole("button", { name });
  const selected = "work · a → b → work · limited → work · c and 2 more";
  expect(button("Accounts").textContent).toContain(selected);
  fireEvent.click(button("Model"));
  expect(button(/^opus/).textContent).toContain(selected);
  const eligible = "work · a → b → work · c → work · d";
  expect(button(/^sonnet/).textContent).toContain(eligible + " and 1 more");
  fireEvent.click(button("Accounts"));
  expect(button("Move work · e up")).toBeTruthy();
  const preview = within(view.getByRole("group", { name: "Effective order" }));
  expect(preview.getByText(eligible + " → work · e")).toBeTruthy();
});

test("more accounts with the same offers do not multiply model lookups in the picker", () => {
  const preview = (count: number) => {
    let reads = 0;
    const sonnet = model("sonnet");
    const work = program("work", ["opus"]);
    const team = program("team", []);
    const cards = Array.from({ length: count }, (_, i) => ({
      program: team.name,
      credential: { kind: "home" as const, name: "desk-" + i },
    }));
    const observed = {
      ...sonnet,
      get id() {
        reads++;
        return sonnet.id;
      },
    };
    const catalog = {
      ...team,
      accounts: cards.map((card) => card.credential),
      models: {
        listed: { models: [observed], at: "2026-01-01T00:00:00.000Z" },
        failed: null,
      },
    };
    const view = render(
      <ModelOrderEditor
        entries={[work, catalog]}
        order={{ models: [], accounts: cards }}
        available={cards.map((account) => ({
          account,
          reason: null,
          until: null,
          models: [sonnet.id],
        }))}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    reads = 0;
    fireEvent.click(view.getByRole("button", { name: "Model" }));
    expect(view.getByRole("button", { name: /^sonnet/ }).textContent).toContain(
      count === 1
        ? "team · desk-0"
        : "team · desk-0 → team · desk-1 → team · desk-2 and 47 more",
    );
    expect(view.getByRole("button", { name: /^opus/ }).textContent).toContain(
      "No eligible account selected",
    );
    view.unmount();
    return reads;
  };
  expect(preview(50)).toBeLessThanOrEqual(preview(1));
});

test("the model preview keeps each account's restrictions and refreshes on a new read", () => {
  const work = entries[0]!;
  const accounts = ["shared", "limited", "signed-out", "last"].map((name) => ({
    program: work.name,
    credential: { kind: "home" as const, name },
  }));
  const picker = (limited: boolean) => (
    <ModelOrderEditor
      entries={entries}
      order={{ models: [], accounts }}
      available={accounts.map((account, i) => ({
        account,
        reason: i === 2 ? "Signed out" : null,
        until: null,
        models: (limited && i === 1 ? ["opus"] : ["sonnet", "opus"]).map(
          ModelId.spelled,
        ),
      }))}
      save={async () => null}
    />
  );
  const view = render(picker(true), { wrapper: Timed });
  fireEvent.click(view.getByRole("button", { name: "Model" }));
  const shared = "work · shared → work · last";
  const all = "work · shared → work · limited → work · last";
  const preview = (name: RegExp) => within(view.getByRole("button", { name }));
  expect(preview(/^sonnet/).getByText(shared)).toBeTruthy();
  expect(preview(/^opus/).getByText(all)).toBeTruthy();
  view.rerender(picker(false));
  expect(preview(/^sonnet/).getByText(all)).toBeTruthy();
});
