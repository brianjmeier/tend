import { providerReply } from "../../../../test-support/providers";
import {
  changedChoices,
  changedThrough,
} from "../../../../test-support/settings-change";
import { everyRowOf } from "../../../../test-support/garden-settings";
import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
  type RenderResult,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  ComponentId,
  isRecord,
  RoleId,
  SettingId,
  TendyId,
  ToolkitId,
  type Json,
  type ListedSetting,
  type ListItem,
  type RoleBoard,
  type RolesStarted,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  drawnSettings,
  inGarden,
  settingsData,
  type Planted,
} from "../../../../test-support/settings-page";
import { FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const OUTER = TendyId.spelled("t-outer");
const INNER = TendyId.spelled("t-inner");
const ROLES = [
  { value: RoleId.spelled("builder"), label: "Builder" },
  { value: RoleId.spelled("fixer"), label: "Fixer" },
];
const OWN_BOARD: Readonly<Record<string, string>> = {
  builder: "board.garden",
  fixer: "pr.pull-request",
};
const BOARD = "roles.board";
const component = (id: string): ComponentId => ComponentId.spelled(id);
const SHIPPED: RolesStarted["kits"] = [
  {
    id: ToolkitId.spelled("board"),
    name: "Board",
    from: "tend",
    components: [
      "board.home",
      "board.garden",
      "board.blank",
      "board.agent",
      "board.code-tendy",
    ].map(component),
  },
  {
    id: ToolkitId.spelled("pr"),
    name: "Pull requests",
    from: "tend",
    components: [component("pr.pull-request")],
  },
];
const WITH_OWN: RolesStarted["kits"] = [
  ...SHIPPED,
  {
    id: ToolkitId.spelled("greeting"),
    name: "Greeting",
    from: "yours",
    components: [component("greeting.desk")],
  },
];
const CONTROL = {
  kind: "list",
  titledBy: "role",
  shows: [],
  starts: { role: "", component: "" },
  fields: [
    {
      path: ["role"],
      label: "Role",
      control: { kind: "role", none: null },
      when: null,
    },
    {
      path: ["component"],
      label: "Board starts from",
      control: { kind: "component" },
      when: null,
    },
  ],
} as const;

type Pair = { readonly role: string; readonly component: string };

type Writes =
  | { readonly kind: "kept" }
  | { readonly kind: "refused"; readonly why: string };

const KEPT: Writes = { kind: "kept" };

const passedWhy = (id: string): string =>
  `no loaded toolkit declares ${id}: its toolkit is gone, or the folder that holds it was refused`;

const gardenWith = (
  home: readonly Pair[],
  outer: readonly Pair[],
  kits: RolesStarted["kits"],
  answers: Writes,
) => {
  const kept = new Map<TendyId, readonly Json[]>([
    [HOME, home],
    [OUTER, outer],
  ]);
  const items = (): ListItem[] =>
    [OUTER, HOME].flatMap((at) =>
      kept
        .get(at)!
        .map((value): ListItem => ({ value, from: { kind: "chosen", at } })),
    );
  const listed = (): ListedSetting[] => [
    {
      setting: {
        id: SettingId.spelled(BOARD),
        path: [],
        label: "The board each role starts from here",
        control: { kind: "starts", list: CONTROL },
        value: items().map((item) => item.value),
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: kept.get(OUTER)!.length > 0,
      from:
        kept.get(OUTER)!.length > 0
          ? { kind: "chosen", at: OUTER }
          : { kind: "chosen", at: HOME },
      above: { kind: "chosen", at: HOME },
      critical: null,
      passes: null,
      aboveValue: kept.get(HOME)!,
      default: [],
      items: items(),
    },
  ];
  const loaded = new Set(kits.flatMap((kit) => kit.components));
  const pairs = (): readonly (Pair & { readonly at: TendyId })[] =>
    items().flatMap((item) =>
      isRecord(item.value) && item.from.kind === "chosen"
        ? [
            {
              role: item.value.role as string,
              component: item.value.component as string,
              at: item.from.at,
            },
          ]
        : [],
    );
  const startOf = (role: string): RoleBoard => {
    const mine = pairs().filter((pair) => pair.role === role);
    const picked = mine.findIndex((pair) =>
      loaded.has(component(pair.component)),
    );
    const passed = picked === -1 ? mine : mine.slice(0, picked);
    const skipped = passed.map((pair) => ({
      component: component(pair.component),
      at: pair.at,
      why: passedWhy(pair.component),
    }));
    const kept = mine.map((pair) => ({
      component: component(pair.component),
      at: pair.at,
    }));
    if (picked !== -1)
      return {
        role: RoleId.spelled(role),
        component: component(mine[picked]!.component),
        from: { kind: "garden", at: mine[picked]!.at },
        skipped,
        kept,
      };
    const own = OWN_BOARD[role];
    return {
      role: RoleId.spelled(role),
      component: own === undefined ? null : component(own),
      from: { kind: "role" },
      skipped,
      kept,
    };
  };
  const started = (): RolesStarted => ({
    roles: ROLES.map((one) => ({ id: one.value, name: one.label })),
    kits,
    started: [...new Set(pairs().map((pair) => pair.role))].map(startOf),
  });
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "tendies.settings": () => answered(listed()),
      "tendies.starts": () => answered(started()),
      "tendy.options": () => providerReply({ entries: [] }),
      "settings.change": changedThrough((choice) => {
        if (answers.kind === "refused")
          return answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: answers.why },
          });
        kept.set(choice.tendy, (choice.value ?? []) as readonly Json[]);
        return answered({ kind: "done", done: { written: choice.id } });
      }),
    },
  });
  const writes = (): readonly Json[] =>
    changedChoices(client.calls).map((choice) => choice.value);
  return { client, writes };
};

const ONLY_OUTER: readonly Planted[] = [
  { id: OUTER, name: "Outer", parent: HOME, machine: "local" },
];

const openedOn = async (
  client: ReturnType<typeof gardenWith>["client"],
  data: Data,
  first: TendyId,
) => {
  const drawn = await act(async () =>
    drawnSettings(data, {
      call: client.call,
      opensOn: inGarden(first),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  await everyRowOf(first);
  return drawn;
};

const openedWith = async (
  client: ReturnType<typeof gardenWith>["client"],
  gardens: readonly Planted[],
  first: TendyId,
): Promise<RenderResult> =>
  (await openedOn(client, settingsData(HOME, gardens, "mac", []), first)).view;

const opened = (
  client: ReturnType<typeof gardenWith>["client"],
): Promise<RenderResult> => openedWith(client, ONLY_OUTER, OUTER);

const section = async (): Promise<HTMLElement> => {
  await waitFor(() =>
    expect(
      document.querySelector(`[data-setting="${BOARD}"][data-starting-read]`),
    ).not.toBeNull(),
  );
  return document.querySelector(`[data-setting="${BOARD}"]`) as HTMLElement;
};

const verbOf = (part: Element): string =>
  part.textContent || (part.getAttribute("aria-label") ?? "").split(" ")[0]!;

const partsOf = (box: Element, parts: string): string =>
  [...box.querySelectorAll(parts)].map(verbOf).join(" | ");

const linesOf = (role: string): readonly string[] =>
  [...document.querySelectorAll(`[data-starts="${role}"] [data-kept]`)].map(
    (line) => partsOf(line, "span, button, p"),
  );

const headOf = (role: string): string | null => {
  const head = document.querySelector(
    `[data-starts="${role}"] [data-starts-head]`,
  );
  return head === null
    ? null
    : partsOf(head, "[data-starts-name], [data-starts-words], button");
};

const noteOf = (role: string): string | null =>
  document.querySelector(`[data-starts="${role}"] [data-starts-note]`)
    ?.textContent ?? null;

const saidOf = (role: string): string | null =>
  document.querySelector(`[data-starts="${role}"] [data-starts-said]`)
    ?.textContent ?? null;

const focused = (): string | null =>
  document.activeElement?.getAttribute("aria-label") ?? null;

const menuOf = async (trigger: string): Promise<HTMLElement> => {
  await act(
    async () =>
      void fireEvent.click(
        within(document.body).getByRole("button", { name: trigger }),
      ),
  );
  return waitFor(
    () =>
      document.querySelector(
        `[aria-label="${trigger}"][role="menu"]`,
      ) as HTMLElement,
  );
};

const pick = async (trigger: string, option: string): Promise<void> => {
  const menu = await menuOf(trigger);
  await act(
    async () =>
      void fireEvent.click(
        within(menu).getByRole("menuitem", { name: option }),
      ),
  );
};

const press = async (name: string): Promise<void> =>
  act(
    async () =>
      void fireEvent.click(within(document.body).getByRole("button", { name })),
  );

const groupsIn = (menu: HTMLElement): readonly (readonly string[])[] =>
  [...menu.children].reduce<string[][]>(
    (groups, one) =>
      one.getAttribute("role") === "separator"
        ? [...groups, []]
        : [
            ...groups.slice(0, -1),
            [...(groups.at(-1) ?? []), one.textContent ?? ""],
          ],
    [[]],
  );

const startsAsked = (client: ReturnType<typeof gardenWith>["client"]): number =>
  client.calls.filter((call) => call.name === "tendies.starts").length;

describe("the board each role starts from is picked from what loaded toolkits declare", () => {
  test("a role's board is picked from every component the loaded toolkits declare, grouped by toolkit and named by both, with nothing typed; the pick writes what typing it wrote, is shown once on the role's row, and focus is back on its menu", async () => {
    const shown = gardenWith([], [], WITH_OWN, KEPT);
    await opened(shown.client);
    const drawn = await section();
    expect(drawn.querySelectorAll("textarea, input").length).toBe(0);
    await pick("Choose a board for a role", "Builder");
    const menu = await menuOf("Choose the board Builder starts from");
    expect(groupsIn(menu)).toEqual([
      [
        "Board · home",
        "Board · garden",
        "Board · blank",
        "Board · agent",
        "Board · code-tendy",
      ],
      ["Greeting, from your folder · desk"],
      ["Pull requests · pull-request"],
    ]);
    await act(
      async () =>
        void fireEvent.click(
          within(menu).getByRole("menuitem", {
            name: "Pull requests · pull-request",
          }),
        ),
    );
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [{ role: "builder", component: "pr.pull-request" }],
      ]),
    );
    await waitFor(() =>
      expect(headOf("builder")).toBe(
        "Builder | Pull requests · pull-request | Chosen here | Remove",
      ),
    );
    expect([
      linesOf("builder"),
      within(drawn).getAllByText(/pull-request/).length,
      focused(),
    ]).toEqual([[], 1, "Choose the board Builder starts from"]);
  });

  test("picking again for a role replaces its pair kept here in its place, keeps every other pair, and leaves the pairs kept above to their garden", async () => {
    const shown = gardenWith(
      [{ role: "builder", component: "board.home" }],
      [
        { role: "builder", component: "board.garden" },
        { role: "fixer", component: "board.blank" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(shown.client);
    await section();
    await waitFor(() =>
      expect(linesOf("builder")).toEqual([
        "Board · garden | Chosen here | Remove",
        "Board · home | Chosen in Home: change it there | Not used: the pair above it comes first.",
      ]),
    );
    await pick("Choose the board Builder starts from", "Board · agent");
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [
          { role: "builder", component: "board.agent" },
          { role: "fixer", component: "board.blank" },
        ],
      ]),
    );
  });

  test("with two pairs for one role kept here, each is its own line and Remove takes exactly that one; a pick replaces the one in use and keeps the other", async () => {
    const twins = gardenWith(
      [],
      [
        { role: "builder", component: "board.home" },
        { role: "builder", component: "board.home" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(twins.client);
    await section();
    await waitFor(() =>
      expect(linesOf("builder")).toEqual([
        "Board · home | Chosen here | Remove",
        "Board · home | Chosen here | Remove | Not used: the pair above it comes first.",
      ]),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getAllByRole("button", {
            name: "Remove Board · home from Builder",
          })[1]!,
        ),
    );
    await waitFor(() =>
      expect(twins.writes()).toEqual([
        [{ role: "builder", component: "board.home" }],
      ]),
    );
    cleanup();
    const fallback = gardenWith(
      [],
      [
        { role: "builder", component: "greeting.desk" },
        { role: "fixer", component: "board.blank" },
        { role: "builder", component: "board.home" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(fallback.client);
    await section();
    await waitFor(() => expect(linesOf("builder").length).toBe(2));
    expect(
      within(document.body).getByRole("button", {
        name: "Choose the board Builder starts from",
      }).textContent,
    ).toBe("Board · home");
    await pick("Choose the board Builder starts from", "Board · garden");
    await waitFor(() =>
      expect(fallback.writes()).toEqual([
        [
          { role: "builder", component: "greeting.desk" },
          { role: "fixer", component: "board.blank" },
          { role: "builder", component: "board.garden" },
        ],
      ]),
    );
  });

  test("a pair kept here whose toolkit is not loaded now is still listed, said not loaded and passed over in the words startOf gives, and the role's board comes from the next pair; the other pairs are still picked", async () => {
    const shown = gardenWith(
      [{ role: "builder", component: "board.home" }],
      [
        { role: "builder", component: "greeting.desk" },
        { role: "fixer", component: "board.blank" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(shown.client);
    await section();
    await waitFor(() =>
      expect(linesOf("builder")).toEqual([
        `greeting.desk | Chosen here | Remove | Passed over: ${passedWhy("greeting.desk")}.`,
        "Board · home | Chosen in Home: change it there",
      ]),
    );
    await pick("Choose the board Fixer starts from", "Board · garden");
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [
          { role: "builder", component: "greeting.desk" },
          { role: "fixer", component: "board.garden" },
        ],
      ]),
    );
  });

  test("with every pair for a role passed over it says the role's own board is used; a pair below the one used whose toolkit went says it is not loaded", async () => {
    const shown = gardenWith(
      [{ role: "fixer", component: "greeting.desk" }],
      [
        { role: "builder", component: "greeting.desk" },
        { role: "fixer", component: "board.blank" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(shown.client);
    await section();
    await waitFor(() =>
      expect(saidOf("builder")).toBe(
        "Starts from its own board, Board · garden.",
      ),
    );
    expect([headOf("builder"), noteOf("builder")]).toEqual([
      "Builder | greeting.desk | Chosen here | Remove",
      `Passed over: ${passedWhy("greeting.desk")}.`,
    ]);
    expect([saidOf("fixer"), linesOf("fixer")]).toEqual([
      null,
      [
        "Board · blank | Chosen here | Remove",
        "greeting.desk | Chosen in Home: change it there | No loaded toolkit declares greeting.desk now.",
      ],
    ]);
  });

  test("a component of your folder's toolkit is offered while the folder is loaded, and a pair naming it is said not loaded once it is not", async () => {
    const loaded = gardenWith(
      [],
      [{ role: "builder", component: "greeting.desk" }],
      WITH_OWN,
      KEPT,
    );
    await opened(loaded.client);
    await section();
    await waitFor(() =>
      expect(headOf("builder")).toBe(
        "Builder | Greeting, from your folder · desk | Chosen here | Remove",
      ),
    );
    cleanup();
    const gone = gardenWith(
      [],
      [{ role: "builder", component: "greeting.desk" }],
      SHIPPED,
      KEPT,
    );
    await opened(gone.client);
    await section();
    await waitFor(() =>
      expect([headOf("builder"), noteOf("builder")]).toEqual([
        "Builder | greeting.desk | Chosen here | Remove",
        `Passed over: ${passedWhy("greeting.desk")}.`,
      ]),
    );
    const menu = await menuOf("Choose the board Builder starts from");
    expect(within(menu).queryByRole("menuitem", { name: /desk/ })).toBeNull();
  });

  test("a role no longer loaded keeps its pair, says so in words naming the role as a person writes it, and offers no board to pick", async () => {
    const shown = gardenWith(
      [],
      [{ role: "night-owl", component: "board.blank" }],
      SHIPPED,
      KEPT,
    );
    await opened(shown.client);
    await section();
    await waitFor(() =>
      expect(headOf("night-owl")).toBe(
        "Night owl | Board · blank | Chosen here | Remove",
      ),
    );
    const row = document.querySelector(
      '[data-starts="night-owl"]',
    ) as HTMLElement;
    expect([
      within(row).getByText("No role called Night owl is loaded now.").tagName,
      within(document.body).queryByRole("button", {
        name: "Choose the board Night owl starts from",
      }),
    ]).toEqual(["P", null]);
  });

  test("Remove takes one pair with one press and puts focus on the role's menu, or on choosing a role once the row is gone", async () => {
    const shown = gardenWith(
      [],
      [
        { role: "builder", component: "board.garden" },
        { role: "fixer", component: "board.blank" },
        { role: "fixer", component: "board.home" },
      ],
      SHIPPED,
      KEPT,
    );
    await opened(shown.client);
    await section();
    await waitFor(() => expect(linesOf("fixer").length).toBe(2));
    await press("Remove Board · home from Fixer");
    await waitFor(() =>
      expect(headOf("fixer")).toBe(
        "Fixer | Board · blank | Chosen here | Remove",
      ),
    );
    await waitFor(() =>
      expect(focused()).toBe("Choose the board Fixer starts from"),
    );
    await press("Remove Board · blank from Fixer");
    await waitFor(() =>
      expect(document.querySelector('[data-starts="fixer"]')).toBeNull(),
    );
    await waitFor(() => expect(focused()).toBe("Choose a board for a role"));
    expect(shown.writes()).toEqual([
      [
        { role: "builder", component: "board.garden" },
        { role: "fixer", component: "board.blank" },
      ],
      [{ role: "builder", component: "board.garden" }],
    ]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test("a refused write is said with the role still drawn", async () => {
    const refused = gardenWith([], [], SHIPPED, {
      kind: "refused",
      why: "the garden's machine is away",
    });
    await opened(refused.client);
    await section();
    await pick("Choose a board for a role", "Fixer");
    await pick("Choose the board Fixer starts from", "Board · blank");
    await waitFor(() =>
      expect(
        within(
          document.querySelector(
            `[data-garden-settings="${OUTER}"]`,
          ) as HTMLElement,
        ).getByRole("alert").textContent,
      ).toContain("the garden's machine is away"),
    );
    expect(document.querySelector('[data-starts="fixer"]')).not.toBeNull();
  });

  test("a role half added in one garden is not carried to another garden's page", async () => {
    const shown = gardenWith([], [], SHIPPED, KEPT);
    const both: readonly Planted[] = [
      { id: OUTER, name: "Outer", parent: HOME, machine: "local" },
      { id: INNER, name: "Inner", parent: OUTER, machine: "local" },
    ];
    await openedWith(shown.client, both, OUTER);
    await section();
    await pick("Choose a board for a role", "Builder");
    await waitFor(() =>
      expect(document.querySelector('[data-starts="builder"]')).not.toBeNull(),
    );
    cleanup();
    await openedWith(shown.client, both, INNER);
    await waitFor(() =>
      expect(
        shown.client.calls
          .filter((call) => call.name === "tendies.starts")
          .map((call) => (call.input as { readonly tendy: TendyId }).tendy),
      ).toContain(INNER),
    );
    await waitFor(() =>
      expect(
        document.querySelector(`[data-setting="${BOARD}"][data-starting-read]`),
      ).not.toBeNull(),
    );
    expect(document.querySelector('[data-starts="builder"]')).toBeNull();
  });

  test("what each role starts from is read again when the roles the page knows change, as when a folder is loaded or refused", async () => {
    const shown = gardenWith(
      [],
      [{ role: "builder", component: "board.home" }],
      SHIPPED,
      KEPT,
    );
    const data = settingsData(HOME, ONLY_OUTER, "mac", []);
    const drawn = await openedOn(shown.client, data, OUTER);
    await section();
    await waitFor(() => expect(startsAsked(shown.client)).toBe(1));
    await act(
      async () =>
        void drawn.movedTo(
          {
            ...data,
            roles: data.roles.map((role) =>
              role.id === ROLES[1]!.value ? { ...role, pickable: false } : role,
            ),
          },
          FIXTURE_NOW,
        ),
    );
    await waitFor(() => expect(startsAsked(shown.client)).toBe(2));
  });
});
