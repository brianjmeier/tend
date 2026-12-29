import { providerReply } from "../../../../test-support/providers";
import { CarrySummary } from "../../../settings/carrying";
import { everyRowOf } from "../../../../test-support/garden-settings";
import {
  changedChoices,
  changedThrough,
} from "../../../../test-support/settings-change";
import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  render,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  isRecord,
  RoleId,
  SettingId,
  TendyId,
  ToolkitId,
  type Carrying,
  type Json,
  type ListedSetting,
  type ListItem,
  type RolesCarried,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  drawnSettings,
  inGarden,
  settingsData,
} from "../../../../test-support/settings-page";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const OUTER = TendyId.spelled("t-outer");
const FIXER = RoleId.spelled("fixer");
const ROLES = [
  { value: RoleId.spelled("builder"), label: "Builder" },
  { value: FIXER, label: "Fixer" },
];
const CARRY = SettingId.spelled("roles.carry");
const CARRIABLE: RolesCarried["carriable"] = [
  { id: ToolkitId.spelled("pr"), name: "Pull requests", from: "tend" },
  { id: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: "tend" },
  { id: ToolkitId.spelled("greeting"), name: "Greeting", from: "yours" },
];
const CONTROL = {
  kind: "list",
  titledBy: "role",
  shows: [],
  starts: { role: "", toolkit: "" },
  fields: [
    {
      path: ["role"],
      label: "Role",
      control: { kind: "role", none: null },
      when: null,
    },
    {
      path: ["toolkit"],
      label: "Toolkit",
      control: { kind: "toolkit" },
      when: null,
    },
  ],
} as const;

type Writes =
  | { readonly kind: "kept" }
  | { readonly kind: "refused"; readonly why: string };

const KEPT: Writes = { kind: "kept" };

const gardenWith = (
  home: readonly Json[],
  outer: readonly Json[],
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
        id: CARRY,
        path: [],
        label: "Toolkits each role carries here",
        control: { kind: "carried", list: CONTROL },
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
  const carried = (): RolesCarried => ({
    roles: [
      ...ROLES.map((one) => ({ id: one.value, name: one.label })),
      { id: RoleId.spelled("greeter"), name: "Greeter" },
    ],
    carriable: CARRIABLE,
    carried: [
      {
        role: FIXER,
        toolkit: ToolkitId.spelled("pr"),
        name: "Pull requests",
        from: { kind: "role" },
        fault: null,
      },
      ...items().flatMap((item): Carrying[] => {
        const pair = item.value;
        if (!isRecord(pair) || item.from.kind !== "chosen") return [];
        const toolkit = pair.toolkit as ToolkitId;
        return [
          {
            role: pair.role as RoleId,
            toolkit,
            name: CARRIABLE.find((one) => one.id === toolkit)?.name ?? toolkit,
            from: { kind: "garden", at: item.from.at, also: [] },
            fault: null,
          },
        ];
      }),
    ],
  });
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "tendies.settings": () => answered(listed()),
      "tendies.carried": () => answered(carried()),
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

const opened = async (
  client: ReturnType<typeof gardenWith>["client"],
): Promise<void> => {
  await act(async () =>
    drawnSettings(
      settingsData(
        HOME,
        [{ id: OUTER, name: "Outer", parent: HOME, machine: "local" }],
        "mac",
        [],
      ),
      {
        call: client.call,
        opensOn: inGarden(OUTER),
        appearance: RESTING_APPEARANCE,
        updates: null,
        onShown: () => {},
      },
    ),
  );
  await everyRowOf(OUTER);
};

const carrying = async (): Promise<HTMLElement> => {
  await waitFor(() =>
    expect(
      document.querySelector(`[data-setting="${CARRY}"] [data-carries]`),
    ).not.toBeNull(),
  );
  return document.querySelector(`[data-setting="${CARRY}"]`) as HTMLElement;
};

const linesOf = (role: string): readonly string[] =>
  [...document.querySelectorAll(`[data-carries="${role}"] [data-carried]`)].map(
    (line) =>
      [...line.querySelectorAll("span, button")]
        .map((part) => part.textContent)
        .join(" | "),
  );

const pick = async (trigger: string, option: string): Promise<void> => {
  await act(
    async () =>
      void fireEvent.click(
        within(document.body).getByRole("button", { name: trigger }),
      ),
  );
  const menu = await waitFor(
    () =>
      document.querySelector(
        `[aria-label="${trigger}"][role="menu"]`,
      ) as HTMLElement,
  );
  await act(
    async () =>
      void fireEvent.click(
        within(menu).getByRole("menuitem", { name: option }),
      ),
  );
};

describe("what each role carries in a garden is shown and set by picks", () => {
  test("each role's toolkits say where each comes from, with no box of JSON: its role always, a garden above with no remove here, and this garden with one", async () => {
    const shown = gardenWith(
      [{ role: "fixer", toolkit: "greeting" }],
      [{ role: "fixer", toolkit: "follow-ups" }],
      KEPT,
    );
    await opened(shown.client);
    const section = await carrying();
    expect([
      section.querySelectorAll("textarea, input").length,
      within(section).getByText("Fixer").textContent,
    ]).toEqual([0, "Fixer"]);
    await waitFor(() =>
      expect(linesOf("fixer")).toEqual([
        "Pull requests | Fixer always carries it",
        "Follow-ups | Added here | Remove",
        "Greeting | Added in Home: remove it there",
      ]),
    );
  });

  test("a toolkit is added to a role by picking the role and then the toolkit, with nothing typed, after the pairs kept here and none of those kept above, and focus lands on the new line's Remove", async () => {
    const shown = gardenWith(
      [{ role: "fixer", toolkit: "greeting" }],
      [{ role: "fixer", toolkit: "follow-ups" }],
      KEPT,
    );
    await opened(shown.client);
    await carrying();
    await pick("Add a toolkit to a role", "Builder");
    await pick("Add a toolkit to Builder", "Greeting, from your folder");
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [
          { role: "fixer", toolkit: "follow-ups" },
          { role: "builder", toolkit: "greeting" },
        ],
      ]),
    );
    await waitFor(() =>
      expect(linesOf("builder")).toEqual(["Greeting | Added here | Remove"]),
    );
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Remove Greeting from Builder",
      ),
    );
  });

  test("a role picked to add to stays drawn until what is read holds a toolkit for it, so a refused add leaves it there with the refusal", async () => {
    const shown = gardenWith([], [], {
      kind: "refused",
      why: "the garden's machine is away",
    });
    await opened(shown.client);
    await waitFor(() =>
      expect(
        document.querySelector(`[data-setting="${CARRY}"]`),
      ).not.toBeNull(),
    );
    await pick("Add a toolkit to a role", "Builder");
    await pick("Add a toolkit to Builder", "Greeting, from your folder");
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [{ role: "builder", toolkit: "greeting" }],
      ]),
    );
    await waitFor(() =>
      expect(
        within(
          document.querySelector(
            `[data-garden-settings="${OUTER}"]`,
          ) as HTMLElement,
        ).getByRole("alert").textContent,
      ).toContain("the garden's machine is away"),
    );
    expect([
      document.querySelector('[data-carries="builder"]') !== null,
      within(document.body).queryByRole("button", {
        name: "Add a toolkit to Builder",
      }) !== null,
    ]).toEqual([true, true]);
  });

  test("a role a person cannot start by hand, which a toolkit starts, is offered and named as the garden's machine has it", async () => {
    const shown = gardenWith([], [], KEPT);
    await opened(shown.client);
    await waitFor(() =>
      expect(
        document.querySelector(`[data-setting="${CARRY}"]`),
      ).not.toBeNull(),
    );
    await pick("Add a toolkit to a role", "Greeter");
    await pick("Add a toolkit to Greeter", "Greeting, from your folder");
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [{ role: "greeter", toolkit: "greeting" }],
      ]),
    );
  });

  test("a toolkit added here is removed with one press and no question, leaving out what is kept above, and the role it carried nothing else for leaves the page, focus going to the section's add", async () => {
    const shown = gardenWith(
      [{ role: "fixer", toolkit: "greeting" }],
      [
        { role: "fixer", toolkit: "follow-ups" },
        { role: "builder", toolkit: "pr" },
      ],
      KEPT,
    );
    await opened(shown.client);
    await carrying();
    await waitFor(() =>
      expect(linesOf("builder")).toEqual([
        "Pull requests | Added here | Remove",
      ]),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: "Remove Pull requests from Builder",
          }),
        ),
    );
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [{ role: "fixer", toolkit: "follow-ups" }],
      ]),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-carries="builder"]')).toBeNull(),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Add a toolkit to a role",
      ),
    );
  });

  test("removing one of a role's toolkits while its row stays puts focus on that role's add", async () => {
    const shown = gardenWith(
      [],
      [{ role: "fixer", toolkit: "follow-ups" }],
      KEPT,
    );
    await opened(shown.client);
    await carrying();
    await waitFor(() =>
      expect(linesOf("fixer")).toEqual([
        "Pull requests | Fixer always carries it",
        "Follow-ups | Added here | Remove",
      ]),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: "Remove Follow-ups from Fixer",
          }),
        ),
    );
    await waitFor(() =>
      expect(linesOf("fixer")).toEqual([
        "Pull requests | Fixer always carries it",
      ]),
    );
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Add a toolkit to Fixer",
      ),
    );
  });

  test("a role's menu offers only what it does not carry yet, and says so once nothing is left", async () => {
    const shown = gardenWith(
      [{ role: "fixer", toolkit: "greeting" }],
      [{ role: "fixer", toolkit: "follow-ups" }],
      KEPT,
    );
    await opened(shown.client);
    await carrying();
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: "Add a toolkit to Fixer",
          }),
        ),
    );
    const menu = await waitFor(
      () =>
        document.querySelector(
          '[aria-label="Add a toolkit to Fixer"][role="menu"]',
        ) as HTMLElement,
    );
    expect(menu.textContent).toBe(
      "Fixer carries every toolkit there is to carry here.",
    );
  });
});

test("the board asks about only the new assignment and can widen it without dropping existing assignments", async () => {
  const existing = { role: "fixer", toolkit: "pr" };
  const pair = { role: "builder", toolkit: "greeting" };
  const choices: Json[][] = [];
  const view = render(
    <CarrySummary
      info={{
        carriable: CARRIABLE,
        carried: [],
        roles: ROLES.map((role) => ({ id: role.value, name: role.label })),
      }}
      everywhere
      before={[existing]}
      own={[existing, pair]}
      change={(value) => choices.push(value)}
    />,
  );
  expect(
    view.getByText("Add Greeting to all Builders in all gardens?"),
  ).toBeTruthy();
  expect(view.queryByText("Pull requests")).toBeNull();
  fireEvent.click(
    view.getByRole("button", { name: "Choose roles for Greeting" }),
  );
  fireEvent.click(
    await within(document.body).findByRole("menuitem", { name: "Every role" }),
  );
  expect(choices).toEqual([[existing, { role: "*", toolkit: "greeting" }]]);
});
