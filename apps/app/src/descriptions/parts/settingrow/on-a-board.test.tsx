import {
  connectedProgram,
  optionsFor,
  providerReply,
} from "../../../../test-support/providers";
import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  GATE_WORDS,
  SettingId,
  TendyId,
  type Json,
  type ListedSetting,
  type ListItem,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import {
  reviewerFixture,
  fixture,
  settingsFixture,
} from "../../../../../../packages/view/src/fake";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import { problemsOf } from "../../../../test-support/descriptions/seen";
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live";
import {
  boardOf,
  drawnSettings,
  inGarden,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";
import {
  changeIn,
  letThrough,
  typedInto,
} from "../../../../test-support/typed-gate";
import type { UpdatesPort } from "../../../updates/updates";

afterEach(cleanup);

const HOME = TendyId.spelled("t-juniper");

const MOSS = TendyId.spelled("t-moss");

const daemon = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(settingsFixture("home")),
      "tendies.settings": ({ tendy }) => answered(settingsFixture(tendy)),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  });

const asked = (client: ReturnType<typeof daemon>, name: string) =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);

const onMoss = (text: string, client: ReturnType<typeof daemon>) =>
  drawnOnBoard(
    text,
    fixture(),
    MOSS,
    client.call,
    boardOf(client.call, MOSS, RESTING_APPEARANCE, null),
  );

const SAFETY_ROW = 'root = Stack("stack", [SettingRow("home", "gate.safety")])';

const pickedLetThrough = async (
  view: ReturnType<typeof onMoss>["view"],
): Promise<void> => {
  const pick = await waitFor(() =>
    view.getByRole("radio", { name: "Lets every call through" }),
  );
  await act(async () => void fireEvent.click(pick));
};

const OPENED_CHANGE = {
  garden: HOME,
  changes: [{ id: "gate.safety", value: "yolo", was: null, typed: GATE_WORDS }],
};

test("on a board, having Safety let every call through says what stops being checked and asks for typed words: Change works only once they match, and settings.change carries them", async () => {
  const client = daemon();
  const { view } = onMoss(SAFETY_ROW, client);
  await pickedLetThrough(view);
  const cover = view.getByRole("alertdialog");
  const blank = changeIn(cover).hasAttribute("disabled");
  await typedInto(cover, "let every call");
  const short = changeIn(cover).hasAttribute("disabled");
  await act(async () => void fireEvent.click(changeIn(cover)));
  const before = asked(client, "settings.change");
  await letThrough(cover);
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([OPENED_CHANGE]),
  );
  expect([
    cover.getAttribute("aria-label"),
    [...cover.querySelectorAll("p")].map((one) => one.textContent),
    cover.querySelector("label")?.textContent,
    blank,
    short,
    before,
    view.queryByRole("alertdialog"),
  ]).toEqual([
    "Let every call through in Home?",
    [
      "Safety stops checking calls in Home. Every command, file change and other call a Tendy makes there runs at once, and neither your rules nor the reviewer can refuse it. A garden inside it that takes this setting from it stops being checked too.",
    ],
    `Type ${GATE_WORDS} to go on`,
    true,
    true,
    [],
    null,
  ]);
});

test("Enter in the typed words goes on once they match, and does nothing before", async () => {
  const client = daemon();
  const { view } = onMoss(SAFETY_ROW, client);
  await pickedLetThrough(view);
  const cover = view.getByRole("alertdialog");
  const enter = () =>
    act(async () => void fireEvent.submit(within(cover).getByRole("textbox")));
  await enter();
  const before = asked(client, "settings.change");
  await typedInto(cover, `  ${GATE_WORDS.toUpperCase()} `);
  await enter();
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([OPENED_CHANGE]),
  );
  expect(before).toEqual([]);
});

const lettingThrough = () => {
  const open = settingsFixture("home").map((one) =>
    one.setting.id === "gate.safety"
      ? { ...one, chosen: true, setting: { ...one.setting, value: "yolo" } }
      : one,
  );
  return fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(open),
      "tendies.settings": () => answered(open),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  });
};

test("on a board, having Safety review each call again is one press, with nothing asked", async () => {
  const client = lettingThrough();
  const { view } = onMoss(SAFETY_ROW, client);
  const back = await waitFor(() =>
    view.getByRole("radio", { name: "Reviews each call" }),
  );
  await act(async () => void fireEvent.click(back));
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([
      {
        garden: HOME,
        changes: [{ id: "gate.safety", value: null, was: "yolo" }],
      },
    ]),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
});

test("on a board, Cancel on that ask writes nothing and leaves Safety as it was", async () => {
  const client = daemon();
  const { view } = onMoss(SAFETY_ROW, client);
  await pickedLetThrough(view);
  await act(
    async () =>
      void fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Cancel",
        }),
      ),
  );
  expect([
    view.queryByRole("alertdialog"),
    asked(client, "settings.change"),
    view
      .getByRole("radio", { name: "Reviews each call" })
      .getAttribute("aria-checked"),
  ]).toEqual([null, [], "true"]);
});

test("on a board, a press on a setting that is not critical writes at once, with no ask", async () => {
  const client = daemon();
  const { view } = onMoss(
    'root = Stack("stack", [SettingRow("home", "agents.sound")])',
    client,
  );
  const sound = await waitFor(() =>
    view.getByRole("switch", { name: "Sound" }),
  );
  await act(async () => void fireEvent.click(sound));
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([
      {
        garden: HOME,
        changes: [{ id: "agents.sound", value: null, was: false }],
      },
    ]),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
});

const safetyOnThePage = async (client: ReturnType<typeof daemon>) => {
  const { view } = await act(async () =>
    drawnSettings(fixture(), {
      call: client.call,
      opensOn: atJob("safety"),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  const pressed = async (name: string): Promise<void> => {
    const row = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>(
        '[data-settings-section="safety"] [data-setting="gate.safety"]',
      );
      if (found === null) throw new Error("Safety is not drawn yet");
      return found;
    });
    await act(
      async () =>
        void fireEvent.click(within(row).getByRole("radio", { name })),
    );
  };
  return { view, pressed };
};

test("on the shipped Settings page, where other settings write at once, letting every call through asks for the same typed words", async () => {
  const client = daemon();
  const { view, pressed } = await safetyOnThePage(client);
  await pressed("Lets every call through");
  const cover = await waitFor(() => view.getByRole("alertdialog"));
  const before = [
    asked(client, "settings.change"),
    changeIn(cover).hasAttribute("disabled"),
  ];
  await letThrough(cover);
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([OPENED_CHANGE]),
  );
  expect([before, view.queryByRole("alertdialog")]).toEqual([[[], true], null]);
});

test("on the shipped Settings page, having Safety review each call again writes at once", async () => {
  const client = lettingThrough();
  const { view, pressed } = await safetyOnThePage(client);
  await pressed("Reviews each call");
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([
      {
        garden: HOME,
        changes: [{ id: "gate.safety", value: null, was: "yolo" }],
      },
    ]),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
});

const NEVER = new Promise<never>(() => {});

const STILL: UpdatesPort = {
  state: () => NEVER,
  cancel: () => NEVER,
  install: () => NEVER,
  switchNow: () => NEVER,
  retry: () => NEVER,
  choose: () => NEVER,
  subscribe: () => NEVER,
  builds: () => NEVER,
  restart: () => NEVER,
};

test("a kept board whose SettingsPage names the sections JobSection replaced draws the sections it still can, and lists each of the others under it", async () => {
  const client = daemon();
  const gone = [
    "SignInsSection",
    "SecretsSection",
    "SafetySection",
    "GardensSection",
    "PhoneSection",
    "LookSection",
    "UpdatesSection",
  ];
  const { view } = drawnOnBoard(
    `root = Stack("stack", [page, Text("After")])\npage = SettingsPage([${gone.map((name) => `${name}()`).join(", ")}, MachinesSection(), JobSection("pullRequests")])`,
    fixture(),
    MOSS,
    client.call,
    boardOf(client.call, MOSS, RESTING_APPEARANCE, STILL),
  );
  await waitFor(() =>
    expect(
      [...view.container.querySelectorAll("[data-settings-section] h2")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["Machines", "Pull requests and reviews"]),
  );
  expect(view.getByText("After")).toBeTruthy();
  expect(problemsOf(view)).toEqual(
    gone.map(
      (name) =>
        `In page, ${name} is a part Tend no longer has, so it is left out`,
    ),
  );
});

test("a SettingsPage on a board opens at its top and scrolls the board to no section, where the page opened for a garden goes to that garden's own settings", async () => {
  const client = daemon();
  const text =
    'root = Stack("stack", [SettingsPage([JobSection("gardens"), JobSection("machines")])])';
  const board = drawnOnBoard(
    text,
    fixture(),
    MOSS,
    client.call,
    boardOf(client.call, MOSS, RESTING_APPEARANCE, null),
  );
  await waitFor(() =>
    expect(
      board.view.container.querySelectorAll("[data-garden-settings]").length,
    ).toBe(1),
  );
  const onBoard = board.scroll.revealed.length;
  cleanup();
  const page = await act(async () =>
    drawnSettings(fixture(), {
      call: client.call,
      opensOn: inGarden(MOSS),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  expect([
    onBoard,
    page.scroll.revealed
      .map((one) => one.element.dataset["gardenSettings"])
      .at(-1),
  ]).toEqual([0, MOSS]);
});

const FERN = {
  id: "fern-large",
  name: "Fern Large",
  efforts: [],
  defaultEffort: null,
  preferred: false,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
};

const unreviewed = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () =>
        answered([...settingsFixture("home"), reviewerFixture()]),
      "tendies.settings": ({ tendy }) =>
        answered([...settingsFixture(tendy), reviewerFixture()]),
      "tendy.options": () =>
        providerReply({
          entries: [
            {
              name: "pi",
              kind: "pi",
              shown: "Pi",
              on: true,
              models: {
                listed: { models: [FERN], at: "2026-11-11T11:00:00.000Z" },
                failed: null,
              },
              accounts: [],
            },
          ],
        }),
      "models.startsOn": () => answered({ kind: "unserved" }),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  });

const pickedReviewer = async (
  view: ReturnType<typeof onMoss>["view"],
): Promise<void> => {
  const choose = await waitFor(() =>
    view.getByRole("button", { name: "Choose what the reviewer runs on" }),
  );
  await act(async () => void fireEvent.click(choose));
  const picker = await within(document.body).findByRole("dialog", {
    name: "What the reviewer runs on",
  });
  await act(
    async () =>
      void fireEvent.click(
        within(picker).getByRole("button", { name: /Fern Large/ }),
      ),
  );
  await act(async () => {});
};

test("on a board, picking what the reviewer runs on asks first naming Fallbacks and Home, and Cancel writes nothing to Home's Fallbacks", async () => {
  const client = unreviewed();
  const { view } = onMoss(SAFETY_ROW, client);
  await pickedReviewer(view);
  const asking = await waitFor(() => view.getByRole("alertdialog"));
  const title = asking.getAttribute("aria-label");
  await act(
    async () =>
      void fireEvent.click(
        within(asking).getByRole("button", { name: "Cancel" }),
      ),
  );
  expect([
    title,
    asking.textContent?.includes("It changes which provider reviews calls."),
    view.queryByRole("alertdialog"),
    asked(client, "settings.change"),
  ]).toEqual(["Change Safety reviewer in Home?", true, null, []]);
});

test("on a board, Change on that ask writes the reviewer's map to Home's Fallbacks", async () => {
  const client = unreviewed();
  const { view } = onMoss(SAFETY_ROW, client);
  await pickedReviewer(view);
  const asking = await waitFor(() => view.getByRole("alertdialog"));
  await act(
    async () =>
      void fireEvent.click(
        within(asking).getByRole("button", { name: "Change" }),
      ),
  );
  await act(async () => {});
  expect(asked(client, "settings.change")).toEqual([
    {
      garden: HOME,
      changes: [
        {
          id: "gate.reviewer",
          value: {
            routes: [
              {
                model: expect.any(String),
                effort: null,
                family: false,
                nearest: false,
                provider: optionsFor({ entries: [connectedProgram] }).providers
                  .catalog[0]!.id,
              },
            ],
          },
          was: null,
        },
      ],
    },
  ]);
});

const RULES = SettingId.spelled("safety-rules.rules");

const RULE_FIELDS = [
  {
    path: ["kind"],
    label: "Calls",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["tier"],
    label: "Then",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["pattern"],
    label: "Pattern",
    control: { kind: "text", trims: false },
    when: null,
  },
] as const;

const GIT = { kind: "command", tier: "allow", pattern: "git *" };

const LS = { kind: "command", tier: "allow", pattern: "ls*" };

const OLD = {
  bash: { allow: ["ls*", "wc*"], deny: ["drop *"], check: ["hg push*"] },
  tend: { read: { allow: ["*"], denyAbsolute: ["~/.ssh/*"] } },
};

const rulesListed = (
  own: TendyId,
  above: TendyId | null,
  value: readonly Json[],
  items: readonly ListItem[],
): ListedSetting => ({
  setting: {
    id: RULES,
    path: [],
    label: "The rules Safety judges every call by",
    control: {
      kind: "list",
      titledBy: "pattern",
      shows: [],
      starts: { kind: "command", tier: "allow", pattern: "" },
      fields: RULE_FIELDS,
    },
    value: [...value],
  },
  heading: "Safety rules",
  job: tendJobListed("safety"),
  chosen: true,
  from: { kind: "chosen", at: own },
  above: above === null ? { kind: "default" } : { kind: "chosen", at: above },
  critical: {
    why: "it is the fence every call of a Tendy passes",
    runs: "never",
  },
  passes: null,
  aboveValue: [],
  default: [],
  items: [...items],
});

const HOME_RULES = rulesListed(
  HOME,
  null,
  [GIT],
  [{ value: GIT, from: { kind: "chosen", at: HOME } }],
);

const MOSS_RULES = rulesListed(
  MOSS,
  HOME,
  [LS],
  [
    { value: GIT, from: { kind: "chosen", at: HOME } },
    { value: LS, from: { kind: "chosen", at: MOSS } },
  ],
);

const ruled = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([...settingsFixture("home"), HOME_RULES]),
      "tendies.settings": ({ tendy }) =>
        answered([...settingsFixture(tendy), MOSS_RULES]),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  });

const rulesRow = (
  view: ReturnType<typeof onMoss>["view"],
  garden: TendyId,
): Promise<HTMLElement> =>
  waitFor(() => {
    const found = view.container.querySelector<HTMLElement>(
      `[data-setting-row="${RULES}"][data-setting-garden="${garden}"] [data-setting="${RULES}"]`,
    );
    if (found === null) throw new Error("the rules row is not drawn yet");
    return found;
  });

const importedOld = async (row: HTMLElement): Promise<void> => {
  await act(
    async () =>
      void fireEvent.click(
        within(row).getByRole("button", { name: "Import rules from a file" }),
      ),
  );
  const input = row.querySelector('input[type="file"]') as HTMLInputElement;
  await act(
    async () =>
      void fireEvent.change(input, {
        target: {
          files: [
            new File([JSON.stringify(OLD)], "old-rules.json", {
              type: "application/json",
            }),
          ],
        },
      }),
  );
  await act(
    async () =>
      void fireEvent.click(
        await within(row).findByRole("button", {
          name: "Replace Home's 1 rule with these 6",
        }),
      ),
  );
};

test("on a board, importing Home's Safety rules asks first in words naming the rules and Home, and writes them once only when Change is pressed", async () => {
  const client = ruled();
  const { view } = onMoss(
    'root = Stack("stack", [SettingRow("home", "safety-rules.rules")])',
    client,
  );
  await importedOld(await rulesRow(view, HOME));
  const asking = await waitFor(() => view.getByRole("alertdialog"));
  const before = asked(client, "settings.change");
  await act(
    async () =>
      void fireEvent.click(
        within(asking).getByRole("button", { name: "Change" }),
      ),
  );
  await waitFor(() =>
    expect(asked(client, "settings.change")).toEqual([
      { garden: HOME, changes: [{ id: RULES, value: OLD, was: [GIT] }] },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.textContent?.includes(
      "It is the fence every call of a Tendy passes.",
    ),
    before,
  ]).toEqual([
    "Change The rules Safety judges every call by in Home?",
    true,
    [],
  ]);
});

test("on a board, Cancel on the ask to import Home's Safety rules writes nothing", async () => {
  const client = ruled();
  const { view } = onMoss(
    'root = Stack("stack", [SettingRow("home", "safety-rules.rules")])',
    client,
  );
  await importedOld(await rulesRow(view, HOME));
  await act(
    async () =>
      void fireEvent.click(
        within(await waitFor(() => view.getByRole("alertdialog"))).getByRole(
          "button",
          { name: "Cancel" },
        ),
      ),
  );
  expect([
    view.queryByRole("alertdialog"),
    asked(client, "settings.change"),
  ]).toEqual([null, []]);
});

test("on a board, a garden's Safety rules say they add to Home's and cannot loosen them, and offer no import", async () => {
  const { view } = onMoss(
    'root = Stack("stack", [SettingRow("t-moss", "safety-rules.rules")])',
    ruled(),
  );
  const row = await rulesRow(view, MOSS);
  expect([
    within(row).queryByText(
      "These rules add to Home's and cannot loosen them.",
    ) !== null,
    within(row).queryByRole("button", { name: "Import rules from a file" }),
  ]).toEqual([true, null]);
});
