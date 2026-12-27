import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  RoleId,
  TendyId,
  type ItemField,
  type Json,
  type ListItem,
} from "../../../../packages/protocol/src/index";
import type { ToolsRead } from "../../../../packages/view/src/item-fields";
import type { ProgramsRead } from "../../../../packages/view/src/set-up";
import type { Notice } from "../kit/refusal";
import { FOLDERS_NOWHERE } from "../kit/folder-picker";
import type { ItemOffers } from "./item-entry";
import { ListRows } from "./list-items";
import { memoryStashes } from "../../test-support/bubbles";
import { Timed } from "../../test-support/descriptions/seen";

const SET_HERE = { words: "set here", tone: "accent" } as const;

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");

const FIELDS: readonly ItemField[] = [
  {
    path: ["name"],
    label: "Name",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["where", "machine"],
    label: "Machine",
    control: { kind: "machine" },
    when: null,
  },
  {
    path: ["who"],
    label: "Role",
    control: { kind: "role", none: "Every role" },
    when: null,
  },
  { path: ["until"], label: "Until", control: { kind: "moment" }, when: null },
];

const STARTS = { name: "", where: { machine: "" }, who: null, until: "" };

const offers = (asked: string[]): ItemOffers => ({
  machines: [
    { value: "local", label: "This machine" },
    { value: "devbox", label: "devbox" },
  ],
  roles: [{ value: RoleId.spelled("fixer"), label: "Fixer" }],
  timeZone: "Europe/Madrid",
  folders: FOLDERS_NOWHERE,
  hosts: async () => ({ kind: "read", hosts: { hosts: [], notes: [] } }),
  programsOn: async (machine): Promise<ProgramsRead> => {
    asked.push(machine);
    return { kind: "read", found: [] };
  },
  toolsOf: async (): Promise<ToolsRead> => ({ kind: "unsaved" }),
});

const shown = (items: readonly Json[]) => {
  const saved: (readonly Json[])[] = [];
  const save = async (own: readonly Json[]): Promise<Notice | null> => {
    saved.push(own);
    return null;
  };
  const listed: readonly ListItem[] = items.map((value) => ({
    value,
    from: { kind: "chosen", at: HOME },
  }));
  render(
    <ListRows
      grows
      unread={() => null}
      kept={memoryStashes()}
      actions={null}
      label="Shifts"
      titledBy="name"
      shows={[]}
      starts={STARTS}
      fields={FIELDS}
      fieldsOf={() => FIELDS}
      offers={offers([])}
      items={listed}
      isOwn={() => true}
      words={() => SET_HERE}
      write={() => {}}
      save={save}
    />,
    { wrapper: Timed },
  );
  return { saved };
};

const says = (value: string): Json => ({
  name: value,
  where: { machine: "local" },
  who: null,
  until: "2027-01-31T17:00:00.000Z",
});

const drawnWith = (
  items: readonly Json[],
  kept: ReturnType<typeof memoryStashes>,
  save: (own: readonly Json[]) => Promise<Notice | null>,
  grows = true,
  unread: (item: Json) => string | null = () => null,
  write: (own: readonly Json[]) => void = () => {},
) => (
  <ListRows
    grows={grows}
    unread={unread}
    kept={kept}
    actions={null}
    label="Shifts"
    titledBy="name"
    shows={[]}
    starts={STARTS}
    fields={FIELDS}
    fieldsOf={() => FIELDS}
    offers={offers([])}
    items={items.map((value) => ({
      value,
      from: { kind: "chosen", at: HOME },
    }))}
    isOwn={() => true}
    words={() => SET_HERE}
    write={write}
    save={save}
  />
);

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

const entry = (): HTMLElement =>
  document.querySelector("[data-list-entry]") as HTMLElement;

const pick = async (label: string, option: string): Promise<void> => {
  await press(within(entry()).getByRole("button", { name: label }));
  const menu = await waitFor(
    () =>
      document.querySelector(
        `[aria-label="${label}"][role="menu"]`,
      ) as HTMLElement,
  );
  await press(within(menu).getByRole("menuitem", { name: option }));
};

describe("a list's item is drawn from the fields the list declares", () => {
  test("an item that does not read says so in its own row, under what it is called, and can be removed there", async () => {
    const written: (readonly Json[])[] = [];
    const [good, torn] = [says("Mail"), { name: "Notes" }];
    const view = render(
      drawnWith(
        [torn, good, {}],
        memoryStashes(),
        async () => null,
        false,
        (item) => (item === good ? null : "It allows nothing."),
        (own) => written.push(own),
      ),
      { wrapper: Timed },
    );
    const rows = [...view.container.querySelectorAll("[data-list-item]")];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Notes.*It allows nothing\./),
      expect.not.stringContaining("It allows nothing."),
      expect.stringMatching(/Unnamed.*It allows nothing\./),
    ]);
    await press(view.getByRole("button", { name: "Remove Notes" }));
    expect(written).toEqual([[good, {}]]);
  });

  test("a row says under its title the words of each choice the list shows, for the value each item holds", () => {
    const ends: readonly ItemField[] = [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["ends", "kind"],
        label: "Ends",
        control: {
          kind: "select",
          options: [
            { value: "at", words: "Ends at a set time" },
            { value: "never", words: "Does not end" },
          ],
        },
        when: null,
      },
    ];
    const listed: readonly ListItem[] = [
      { name: "night", ends: { kind: "never" } },
      { name: "day", ends: { kind: "at" } },
    ].map((value) => ({ value, from: { kind: "chosen", at: HOME } }));
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Shifts"
        titledBy="name"
        shows={[["ends", "kind"]]}
        starts={STARTS}
        fields={ends}
        fieldsOf={() => ends}
        offers={offers([])}
        items={listed}
        isOwn={() => true}
        words={() => SET_HERE}
        write={() => {}}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    expect([
      within(document.body).getByText("Does not end") !== null,
      within(document.body).getByText("Ends at a set time") !== null,
    ]).toEqual([true, true]);
  });

  test("a row prints each text its list shows after the field's label, and nothing for an empty one", () => {
    const signs: readonly ItemField[] = [
      {
        path: ["status"],
        label: "Status",
        control: { kind: "text", trims: true },
        when: null,
      },
      {
        path: ["says"],
        label: "The error holds",
        control: { kind: "text", trims: true },
        when: null,
      },
    ];
    const listed: readonly ListItem[] = (
      [
        { status: "422", says: "budget_exceeded" },
        { status: "", says: "ExceededBudget" },
      ] as readonly Json[]
    ).map((value) => ({ value, from: { kind: "chosen", at: HOME } }));
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Errors"
        titledBy="says"
        shows={[["status"]]}
        starts={{ status: "", says: "" }}
        fields={signs}
        fieldsOf={() => signs}
        offers={offers([])}
        items={listed}
        isOwn={() => true}
        words={() => ({ words: "set here", tone: "accent" })}
        write={() => {}}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    expect([
      within(document.body)
        .queryAllByText(/^Status/)
        .map((one) => one.textContent),
    ]).toEqual([["Status 422"]]);
  });

  test("a row prints the time of each moment its list shows, on the viewer's clock, after the choice's words", () => {
    const ends: readonly ItemField[] = [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["ends", "kind"],
        label: "Ends",
        control: {
          kind: "select",
          options: [
            { value: "at", words: "Ends at a set time" },
            { value: "never", words: "Does not end" },
          ],
        },
        when: null,
      },
      {
        path: ["ends", "at"],
        label: "Until",
        control: { kind: "moment" },
        when: { path: ["ends", "kind"], is: ["at"] },
      },
    ];
    const listed: readonly ListItem[] = (
      [
        { name: "night", ends: { kind: "never" } },
        { name: "day", ends: { kind: "at", at: "2027-11-27T16:51:00.000Z" } },
      ] as readonly Json[]
    ).map((value) => ({ value, from: { kind: "chosen", at: HOME } }));
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Shifts"
        titledBy="name"
        shows={[
          ["ends", "kind"],
          ["ends", "at"],
        ]}
        starts={STARTS}
        fields={ends}
        fieldsOf={() => ends}
        offers={offers([])}
        items={listed}
        isOwn={() => true}
        words={() => SET_HERE}
        write={() => {}}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    expect([
      within(document.body).getByText("Does not end") !== null,
      within(document.body).getByText(
        "Ends at a set time · 27 Nov 2027, 17:51",
      ) !== null,
    ]).toEqual([true, true]);
  });

  test("a new item names its machine and its role by the names people use and its until on the viewer's clock, at the places its fields name, with only its name typed", async () => {
    const { saved } = shown([]);
    await press(document.querySelector("button") as HTMLElement);
    expect(
      within(entry())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Name"]);
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "night" },
    });
    await pick("Machine", "devbox");
    await pick("Role", "Fixer");
    fireEvent.change(within(entry()).getByLabelText("Until"), {
      target: { value: "2027-01-31T18:00" },
    });
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([
      [
        {
          name: "night",
          where: { machine: "devbox" },
          who: "fixer",
          until: "2027-01-31T17:00:00.000Z",
        },
      ],
    ]);
  });

  test("an item kept before its fields, with no place for some of them and a machine that is not linked, opens, says so, and is saved as it was", async () => {
    const kept = { name: "old", where: { machine: "attic" }, extra: 1 };
    const { saved } = shown([kept]);
    await press(document.querySelector("li button") as HTMLElement);
    expect([
      within(entry()).getByRole("button", { name: "Machine" }).textContent,
      within(entry()).getByRole("button", { name: "Role" }).textContent,
      (within(entry()).getByLabelText("Until") as HTMLInputElement).value,
    ]).toEqual(["attic", "Choose a role", ""]);
    expect(within(entry()).getByRole("status").textContent).toBe(
      "attic is not linked: link it under This machine, or choose another.",
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([[kept]]);
  });

  test("saving one item writes every other item as it was kept, in its order, and keeps what no field of the item draws", async () => {
    const first = {
      name: "dawn",
      where: { machine: "local" },
      who: null,
      until: "",
      note: { deep: [1, "two"] },
    };
    const second = {
      name: "noon",
      where: { machine: "devbox", rack: 3 },
      who: "fixer",
      until: "2027-01-31T17:00:00Z",
      own: "kept",
    };
    const third = {
      name: "dusk",
      where: { machine: "devbox" },
      who: null,
      until: "",
    };
    const { saved } = shown([first, second, third]);
    await press(
      (document.querySelectorAll("li")[1] as HTMLElement).querySelector(
        "button",
      ) as HTMLElement,
    );
    await pick("Role", "Every role");
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([[first, { ...second, who: null }, third]]);
  });

  test("a field the item holds that its kind cannot write says so on the field from the start, and Save sends nothing while it stands", async () => {
    const kept = {
      name: 7,
      where: { machine: "devbox" },
      who: null,
      until: "2027-01-31T17:00:00Z",
    };
    const { saved } = shown([kept]);
    await press(document.querySelector("li button") as HTMLElement);
    const name = entry().querySelector('[data-field="name"]') as HTMLElement;
    expect(within(name).getByRole("status").textContent).toBe(
      "Its text field cannot write it.",
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect([saved, entry() === null]).toEqual([[], false]);
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "noon" },
    });
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([[{ ...kept, name: "noon" }]]);
  });

  test("a new item saved with fields still empty sends nothing, and each empty field says so in words for its control until it is filled", async () => {
    const { saved } = shown([]);
    await press(within(document.body).getByRole("button", { name: "Add" }));
    expect(entry().querySelectorAll("[data-field-said]")).toHaveLength(0);
    await press(within(entry()).getByRole("button", { name: "Save" }));
    const said = (): readonly (readonly [string | null, string | null])[] =>
      [...entry().querySelectorAll("[data-field-said]")].map((one) => [
        one.closest("[data-field]")!.getAttribute("data-field"),
        one.textContent,
      ]);
    expect([saved, said()]).toEqual([
      [],
      [
        ["name", "Nothing is typed yet."],
        ["where.machine", "Choose a machine."],
        ["until", "Choose a date and a time."],
      ],
    ]);
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "night" },
    });
    await pick("Machine", "devbox");
    expect(said()).toEqual([["until", "Choose a date and a time."]]);
  });

  test("a field offered from the machine shows what the machine chosen last has, though an earlier machine answers after it", async () => {
    const answers = new Map<string, (read: ProgramsRead) => void>();
    const fields: readonly ItemField[] = [
      {
        path: ["machine"],
        label: "Machine",
        control: { kind: "machine" },
        when: null,
      },
      {
        path: ["kind"],
        label: "Kind",
        control: { kind: "programKind", machine: ["machine"] },
        when: null,
      },
    ];
    const slow: ItemOffers = {
      ...offers([]),
      programsOn: (machine) =>
        new Promise((resolve) => void answers.set(machine, resolve)),
    };
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Programs"
        titledBy="name"
        shows={[]}
        starts={{ machine: "", kind: "" }}
        fields={fields}
        fieldsOf={() => fields}
        offers={slow}
        items={[]}
        isOwn={() => true}
        words={() => SET_HERE}
        write={() => {}}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    await press(document.querySelector("button") as HTMLElement);
    await pick("Machine", "devbox");
    await pick("Machine", "This machine");
    await act(async () =>
      answers.get("local")!({
        kind: "read",
        found: [
          { kind: "found", adapter: "pi", called: "Pi", path: "/bin/pi" },
        ],
      }),
    );
    await act(async () =>
      answers.get("devbox")!({
        kind: "read",
        found: [
          {
            kind: "found",
            adapter: "codex",
            called: "Codex",
            path: "/bin/codex",
          },
        ],
      }),
    );
    await press(within(entry()).getByRole("button", { name: "Kind" }));
    const menu = await waitFor(
      () =>
        document.querySelector(
          '[aria-label="Kind"][role="menu"]',
        ) as HTMLElement,
    );
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((one) => one.textContent),
    ).toEqual(["Pi"]);
  });

  test("opening the form puts the cursor in its first field, Enter there saves, and focus goes back to Add", async () => {
    const { saved } = shown([]);
    const add = within(document.body).getByRole("button", { name: "Add" });
    await press(add);
    expect(document.activeElement).toBe(
      within(entry()).getByRole("textbox", { name: "Name" }),
    );
    await pick("Machine", "devbox");
    fireEvent.change(within(entry()).getByLabelText("Until"), {
      target: { value: "2027-01-31T18:00" },
    });
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "night" },
    });
    await act(
      async () =>
        void fireEvent.keyDown(
          within(entry()).getByRole("textbox", { name: "Name" }),
          { key: "Enter" },
        ),
    );
    await waitFor(() => expect(entry()).toBeNull());
    expect(saved).toEqual([
      [
        {
          ...STARTS,
          name: "night",
          where: { machine: "devbox" },
          until: "2027-01-31T17:00:00.000Z",
        },
      ],
    ]);
    expect(document.activeElement).toBe(
      within(document.body).getByRole("button", { name: "Add" }),
    );
  });

  test("Escape inside an open menu closes only the menu; Escape in the form closes it, sends nothing, and focus goes back to the row that opened it", async () => {
    const kept = {
      name: "dawn",
      where: { machine: "local" },
      who: null,
      until: "",
    };
    const { saved } = shown([kept, { ...kept, name: "dusk" }]);
    await press(within(document.body).getByRole("button", { name: "dusk" }));
    await press(within(entry()).getByRole("button", { name: "Machine" }));
    const menu = await waitFor(
      () =>
        document.querySelector(
          '[aria-label="Machine"][role="menu"]',
        ) as HTMLElement,
    );
    await act(
      async () =>
        void fireEvent.keyDown(within(menu).getAllByRole("menuitem")[0]!, {
          key: "Escape",
        }),
    );
    await waitFor(() =>
      expect(
        document.querySelector('[aria-label="Machine"][role="menu"]'),
      ).toBeNull(),
    );
    expect(entry()).not.toBeNull();
    await act(
      async () =>
        void fireEvent.keyDown(
          within(entry()).getByRole("textbox", { name: "Name" }),
          { key: "Escape" },
        ),
    );
    expect(entry()).toBeNull();
    expect(saved).toEqual([]);
    expect(document.activeElement).toBe(
      within(document.body).getByRole("button", { name: "dusk" }),
    );
  });

  test("Enter on a picker saves nothing, and Cancel closes the form with focus back on Add", async () => {
    const { saved } = shown([]);
    await press(within(document.body).getByRole("button", { name: "Add" }));
    await act(
      async () =>
        void fireEvent.keyDown(
          within(entry()).getByRole("button", { name: "Machine" }),
          { key: "Enter" },
        ),
    );
    expect(saved).toEqual([]);
    await press(within(entry()).getByRole("button", { name: "Cancel" }));
    expect(entry()).toBeNull();
    expect(document.activeElement).toBe(
      within(document.body).getByRole("button", { name: "Add" }),
    );
  });

  test("every picker in the form is reached by Tab and worked by keys alone: a menu opens on ArrowDown and chooses on Enter, a choice of few moves on the arrows", async () => {
    const fields: readonly ItemField[] = [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["shift"],
        label: "Shift",
        control: {
          kind: "select",
          options: [
            { value: "day", words: "By day" },
            { value: "night", words: "By night" },
          ],
        },
        when: null,
      },
      {
        path: ["where", "machine"],
        label: "Machine",
        control: { kind: "machine" },
        when: null,
      },
      {
        path: ["who"],
        label: "Role",
        control: { kind: "role", none: "Every role" },
        when: null,
      },
      {
        path: ["until"],
        label: "Until",
        control: { kind: "moment" },
        when: null,
      },
      {
        path: ["on"],
        label: "Turned on",
        control: { kind: "toggle" },
        when: null,
      },
    ];
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Shifts"
        titledBy="name"
        shows={[]}
        starts={{
          name: "",
          shift: "day",
          where: { machine: "" },
          who: null,
          until: "",
          on: false,
        }}
        fields={fields}
        fieldsOf={() => fields}
        offers={offers([])}
        items={[]}
        isOwn={() => true}
        words={() => SET_HERE}
        write={() => {}}
        save={async () => null}
      />,
      { wrapper: Timed },
    );
    await press(within(document.body).getByRole("button", { name: "Add" }));
    const reached = [...entry().querySelectorAll("[data-field]")].map(
      (field) => [
        field.getAttribute("data-field"),
        [
          ...field.querySelectorAll<HTMLElement>(
            "input, button, textarea, [role=radio], [role=switch]",
          ),
        ].some(
          (one) => one.tabIndex >= 0 && one.getAttribute("type") !== "hidden",
        ),
      ],
    );
    expect(reached).toEqual([
      ["name", true],
      ["shift", true],
      ["where.machine", true],
      ["who", true],
      ["until", true],
      ["on", true],
    ]);
    await act(
      async () =>
        void fireEvent.keyDown(
          within(entry()).getByRole("radio", { name: "By day" }),
          { key: "ArrowRight" },
        ),
    );
    expect(
      within(entry())
        .getByRole("radio", { name: "By night" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    const byKeys = async (label: string, downs: number): Promise<void> => {
      await act(
        async () =>
          void fireEvent.keyDown(
            within(entry()).getByRole("button", { name: label }),
            { key: "ArrowDown" },
          ),
      );
      const menu = await waitFor(
        () =>
          document.querySelector(
            `[aria-label="${label}"][role="menu"]`,
          ) as HTMLElement,
      );
      await waitFor(() =>
        expect(menu.contains(document.activeElement)).toBe(true),
      );
      for (const _ of Array.from({ length: downs }))
        await act(
          async () =>
            void fireEvent.keyDown(document.activeElement as HTMLElement, {
              key: "ArrowDown",
            }),
        );
      await act(
        async () =>
          void fireEvent.keyDown(document.activeElement as HTMLElement, {
            key: "Enter",
          }),
      );
      await waitFor(() =>
        expect(
          document.querySelector(`[aria-label="${label}"][role="menu"]`),
        ).toBeNull(),
      );
    };
    await byKeys("Machine", 1);
    await byKeys("Role", 1);
    expect([
      within(entry()).getByRole("button", { name: "Machine" }).textContent,
      within(entry()).getByRole("button", { name: "Role" }).textContent,
    ]).toEqual(["devbox", "Fixer"]);
  });

  test("an until kept with no zone says on its field what was kept and that it is to be chosen again, until a time is chosen", async () => {
    const kept = {
      name: "dawn",
      where: { machine: "local" },
      who: null,
      until: "2027-01-31T17:00:00",
    };
    const { saved } = shown([kept]);
    await press(within(document.body).getByRole("button", { name: "dawn" }));
    const until = entry().querySelector('[data-field="until"]') as HTMLElement;
    expect([
      (within(until).getByLabelText("Until") as HTMLInputElement).value,
      within(until).getByRole("status").textContent,
    ]).toEqual([
      "",
      "This was kept as 2027-01-31T17:00:00 with no time zone: choose the time again.",
    ]);
    fireEvent.change(within(until).getByLabelText("Until"), {
      target: { value: "2027-01-31T18:00" },
    });
    expect(within(until).queryByRole("status")).toBeNull();
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([[{ ...kept, until: "2027-01-31T17:00:00.000Z" }]]);
  });

  test("a field declared as a name, an address or a path is saved trimmed, and one of the person's own words as typed", async () => {
    const fields: readonly ItemField[] = [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: true },
        when: null,
      },
      {
        path: ["says"],
        label: "Says",
        control: { kind: "text", trims: false },
        when: null,
      },
    ];
    const saved: (readonly Json[])[] = [];
    const save = async (own: readonly Json[]): Promise<Notice | null> => {
      saved.push(own);
      return null;
    };
    render(
      <ListRows
        grows
        unread={() => null}
        kept={memoryStashes()}
        actions={null}
        label="Notes"
        titledBy="name"
        shows={[]}
        starts={{ name: "", says: "" }}
        fields={fields}
        fieldsOf={() => fields}
        offers={offers([])}
        items={[]}
        isOwn={() => true}
        words={() => SET_HERE}
        write={() => {}}
        save={save}
      />,
      { wrapper: Timed },
    );
    await press(within(document.body).getByRole("button", { name: "Add" }));
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "  night shift\t" },
    });
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Says" }), {
      target: { value: "  keep it short  " },
    });
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(saved).toEqual([
      [{ name: "night shift", says: "  keep it short  " }],
    ]);
  });

  test("the title of a row wraps and is never cut", async () => {
    shown([
      {
        name: "a shift whose name is long enough to wrap onto a second line",
        where: { machine: "local" },
        who: null,
        until: "",
      },
    ]);
    expect(
      (document.querySelector("li button") as HTMLElement).className.includes(
        "truncate",
      ),
    ).toBe(false);
  });
});

describe("a list changed elsewhere while one of its items is open", () => {
  const editing = async (then: readonly string[]) => {
    const saved: (readonly Json[])[] = [];
    const kept = memoryStashes();
    const save = async (own: readonly Json[]): Promise<Notice | null> => {
      saved.push(own);
      return null;
    };
    const view = render(
      drawnWith(["dawn", "noon", "dusk"].map(says), kept, save),
      { wrapper: Timed },
    );
    await press(within(document.body).getByRole("button", { name: "noon" }));
    const name = () =>
      within(entry()).getByRole("textbox", {
        name: "Name",
      }) as HTMLInputElement;
    fireEvent.change(name(), { target: { value: "midday" } });
    view.rerender(drawnWith(then.map(says), kept, save));
    await press(within(entry()).getByRole("button", { name: "Save" }));
    return { saved, name };
  };

  test("the item before it goes: Save still writes the item that was opened", async () => {
    const { saved } = await editing(["noon", "dusk"]);
    expect(saved).toEqual([[says("midday"), says("dusk")]]);
  });

  test("the open item itself goes: Save writes nothing, says why, and keeps what was typed", async () => {
    const { saved, name } = await editing(["dawn", "dusk"]);
    expect([
      saved,
      name().value,
      within(entry()).getByRole("alert").textContent,
    ]).toEqual([
      [],
      "midday",
      "This changed or was removed elsewhere while it was open, so nothing was changed.",
    ]);
  });
});

test("Save pressed twice while the first press is still saving adds the item once", async () => {
  const saved: (readonly Json[])[] = [];
  let finish = (_: Notice | null): void => {};
  const save = (own: readonly Json[]): Promise<Notice | null> => {
    saved.push(own);
    return new Promise((resolve) => (finish = resolve));
  };
  render(drawnWith([says("dawn")], memoryStashes(), save), { wrapper: Timed });
  await press(within(document.body).getByRole("button", { name: "dawn" }));
  const button = within(entry()).getByRole("button", { name: "Save" });
  await press(button);
  await press(button);
  expect([
    saved.length,
    button.getAttribute("aria-busy"),
    button.textContent,
  ]).toEqual([1, "true", "Saving…"]);
  await act(async () => finish(null));
  expect(entry()).toBeNull();
});

describe("a list item while its save is still running", () => {
  const saving = async () => {
    const answer = Promise.withResolvers<Notice | null>();
    const kept = memoryStashes();
    const save = (): Promise<Notice | null> => answer.promise;
    const at = (names: readonly string[]) =>
      drawnWith(names.map(says), kept, save);
    const view = render(at(["dawn", "noon", "dusk"]), { wrapper: Timed });
    const page = within(document.body);
    await press(page.getByRole("button", { name: "dusk" }));
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), {
      target: { value: "night" },
    });
    await press(within(entry()).getByRole("button", { name: "Save" }));
    view.rerender(at(["dawn", "noon", "night"]));
    return {
      answer,
      page,
      show: (names: string[]) => view.rerender(at(names)),
    };
  };

  test("a slow save finishing after moving to another section leaves focus there", async () => {
    const { answer } = await saving();
    const other = render(
      <button type="button">Machines and phone</button>,
    ).getByRole("button", { name: "Machines and phone" });
    other.focus();
    await act(async () => answer.resolve(null));
    expect(entry()).toBeNull();
    expect(document.activeElement === other).toBe(true);
  });

  test("a save refused because the list moved keeps the form, what was typed and the reason", async () => {
    const { answer, show } = await saving();
    show(["noon", "dusk"]);
    await act(async () => answer.resolve({ words: "It moved", tone: "error" }));
    expect([
      (
        within(entry()).getByRole("textbox", {
          name: "Name",
        }) as HTMLInputElement
      ).value,
      within(document.body).getByRole("alert").textContent,
    ]).toEqual(["night", "It moved"]);
  });

  test("a save refused because the open item went keeps the form, what was typed and the reason", async () => {
    const { answer, show } = await saving();
    show(["dawn", "noon"]);
    await act(async () => answer.resolve({ words: "It went", tone: "error" }));
    expect([
      (
        within(entry()).getByRole("textbox", {
          name: "Name",
        }) as HTMLInputElement
      ).value,
      within(document.body).getByRole("alert").textContent,
    ]).toEqual(["night", "It went"]);
  });

  test("Cancel closes the form at once, and the save ending leaves the item opened since alone", async () => {
    const { answer, page } = await saving();
    await press(within(entry()).getByRole("button", { name: "Cancel" }));
    const closed = entry();
    await press(page.getByRole("button", { name: "dawn" }));
    await act(async () => answer.resolve(null));
    expect([closed, entry()?.getAttribute("aria-label")]).toEqual([
      null,
      "dawn",
    ]);
  });
});

test("opening a second item while the first is still open shows the second one's own words, and Save writes only it", async () => {
  const saved: (readonly Json[])[] = [];
  const save = async (own: readonly Json[]): Promise<Notice | null> => {
    saved.push(own);
    return null;
  };
  render(drawnWith(["dawn", "noon", "dusk"].map(says), memoryStashes(), save), {
    wrapper: Timed,
  });
  const page = within(document.body);
  const name = () =>
    within(entry()).getByRole("textbox", { name: "Name" }) as HTMLInputElement;
  await press(page.getByRole("button", { name: "dawn" }));
  fireEvent.change(name(), { target: { value: "DAWN" } });
  await press(page.getByRole("button", { name: "dusk" }));
  const shown = name().value;
  fireEvent.change(name(), { target: { value: "night" } });
  await press(within(entry()).getByRole("button", { name: "Save" }));
  expect([shown, saved]).toEqual([
    "dusk",
    [[says("dawn"), says("noon"), says("night")]],
  ]);
});

test("a list only the card adds to offers to take an item out, and nothing to add or edit", () => {
  const { container } = render(
    drawnWith([says("Notes")], memoryStashes(), async () => null, false),
    { wrapper: Timed },
  );
  expect(
    [...container.querySelectorAll("button")].map(
      (one) => one.getAttribute("aria-label") ?? one.textContent,
    ),
  ).toEqual(["Remove Notes"]);
});
