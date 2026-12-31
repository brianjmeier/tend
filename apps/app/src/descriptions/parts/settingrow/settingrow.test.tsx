import { reviewerFixture } from "../../../../../../packages/view/src/fake";
import {
  connectedProgram,
  optionsFor,
  providerReply,
} from "../../../../test-support/providers";
import { openMenu } from "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { connectedApp } from "../../../../test-support/connected-app";
import { letThrough } from "../../../../test-support/typed-gate";
import type { Call } from "../../../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  waiting,
  type Frame,
} from "../../../../../../packages/client/src/fake";
import { PROGRAMS_LIST } from "../../../../../../packages/programs/src/entries";
import {
  SettingId,
  TendyId,
  type Control,
  ROLE_LISTENERS,
  sameJson,
  type Json,
  type ListedSetting,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  settingsFixture,
} from "../../../../../../packages/view/src/fake";
import { outcomeOf } from "../../../outcome";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
import {
  AT_THE_TOP,
  sectionCallsOf,
  type SettingsPort,
  NO_KEEPERS,
} from "../../settings-port";
import { keptAppearance } from "../../../settings/appearance";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../../../test-support/appearance";
import {
  portsFor,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  drawnLiveCalling,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { fakeScroll } from "../../../../test-support/scroll";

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

test("the Safety row changes Home from reviewing each call to letting calls through, once the words for it are typed", async () => {
  const { client, daemons } = await connectedApp();
  try {
    const data = await daemons.daemon(0).data();
    const { view } = drawnLiveCalling(
      'root = Stack("stack", [SettingRow("home", "gate.safety")])',
      data,
      client.call,
    );
    const choices = await waitFor(() => view.getAllByRole("radio"));
    expect(choices.map((choice) => choice.textContent)).toEqual([
      "Reviews each call",
      "Lets every call through",
    ]);
    expect(choices[0]?.getAttribute("aria-checked")).toBe("true");
    const allow = () =>
      view.getByRole("radio", { name: "Lets every call through" });
    await act(async () => void fireEvent.click(allow()));
    await letThrough(await view.findByRole("alertdialog"));
    await waitFor(() =>
      expect(allow().getAttribute("aria-checked")).toBe("true"),
    );
    const settings = outcomeOf(await client.call("settings.list", {}));
    if (settings.kind !== "answer") throw new Error(settings.why);
    expect(
      settings.answer.find((one) => one.setting.id === "gate.safety")?.setting
        .value,
    ).toBe("yolo");
  } finally {
    cleanup();
    await daemons.stop();
  }
});

test("every row on a board names its garden, the board's own too, and rows of one garden in a row share one name", async () => {
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [SettingRow("home", "gate.safety"), SettingRow("home", "agents.sound"), SettingRow("t-moss", "agents.sound")])',
    fixture(),
    daemon().call,
  );
  await waitFor(() =>
    expect(view.container.querySelectorAll("[data-setting]").length).toBe(3),
  );
  await act(async () => {});
  const rows = [
    ...view.container.querySelectorAll<HTMLElement>("[data-setting-row]"),
  ];
  expect(
    rows.map((row) => [
      row.dataset["settingGarden"],
      row.querySelector("[data-setting-garden-name]")?.textContent ?? null,
    ]),
  ).toEqual([
    [HOME, "Home"],
    [HOME, null],
    [MOSS, "Moss"],
  ]);
});

test("forty rows of one garden, some in its GardenSettings and some standing alone, ask for its settings once", async () => {
  const client = daemon();
  const alone = Array.from(
    { length: 38 },
    (_, at) =>
      `r${at} = SettingRow("t-moss", "${at % 2 === 0 ? "agents.sound" : "gate.safety"}")`,
  );
  const text = [
    `root = Stack("stack", [moss, ${alone.map((_, at) => `r${at}`).join(", ")}])`,
    'moss = GardenSettings("t-moss", "all")',
    ...alone,
  ].join("\n");
  const { view } = drawnLiveCalling(text, fixture(), client.call);
  await waitFor(() =>
    expect(view.container.querySelectorAll("[data-setting]").length).toBe(40),
  );
  expect([
    asked(client, "tendies.settings"),
    asked(client, "settings.list"),
  ]).toEqual([[{ tendy: MOSS }], []]);
});

test("a garden that names no garden is said in place of the row, and asks nothing", () => {
  const client = daemon();
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [SettingRow("not a garden", "gate.safety")])',
    fixture(),
    client.call,
  );
  expect([
    view.getByRole("alert").textContent?.startsWith("This names no garden"),
    client.calls.length,
  ]).toEqual([true, 0]);
});

const CHOSEN_AT_HOME = { kind: "chosen", at: HOME } as const;

const heldAtHome = (
  id: string,
  label: string,
  control: Control,
  value: Json,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, control, value },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: true,
  from: CHOSEN_AT_HOME,
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: Array.isArray(value) ? [] : "",
  default: Array.isArray(value) ? [] : "",
  items: Array.isArray(value)
    ? value.map((one) => ({ value: one, from: CHOSEN_AT_HOME }))
    : null,
});

const LAMP = {
  name: "lamp",
  kind: "pi",
  machine: "local",
  executable: "/programs/lamp",
  on: true,
};

const FERN = {
  name: "fern",
  kind: "pi",
  machine: "local",
  executable: "/programs/fern",
  on: true,
};

const SAYS = {
  kind: "list",
  titledBy: "says",
  shows: [],
  starts: { says: "" },
  fields: [
    {
      path: ["says"],
      label: "Says",
      control: { kind: "text", trims: false },
      when: null,
    },
  ],
} as const;

const HELD: readonly ListedSetting[] = [
  ...settingsFixture("home"),
  reviewerFixture({ model: null, effort: null, lock: null }),
  heldAtHome(
    "programs",
    "Programs",
    { kind: "programs", list: PROGRAMS_LIST },
    [LAMP, FERN],
  ),
  heldAtHome("agents.name", "Name", { kind: "text", trims: true }, "Juniper"),
  heldAtHome("safety-rules.decisions", "What Safety allows or refuses", SAYS, [
    { says: "Allow git status" },
  ]),
  heldAtHome(
    "models.defaults",
    "Default models",
    { ...SAYS, titledBy: "role" },
    [],
  ),
];

const holding = (change: (input: unknown) => Frame) =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(HELD),
      "settings.change": change,
      "models.startsOn": () => answered({ kind: "runs", program: "lamp" }),
      "tendy.options": () => providerReply({ entries: [connectedProgram] }),
    },
  });

type Room = { readonly window: number; readonly row: number };

const drawnOpen = async (text: string, call: Call, room: Room) => {
  const scroll = fakeScroll();
  scroll.wide = room.window;
  scroll.sizeOf = (element) =>
    element.closest("[data-setting-row]") === null
      ? null
      : { width: room.row, height: 0 };
  const appearance = await keptAppearance(
    fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false),
  );
  const settings: SettingsPort = {
    kind: "open",
    sections: sectionCallsOf(call),
    appearance,
    updates: null,
    overlay: null,
    opensAt: AT_THE_TOP,
    lands: null,
    asked: 0,
    onShown: () => {},
    garden: HOME,
    critical: "asks first",
    keepers: NO_KEEPERS,
  };
  const base = portsFor(
    { data: fixture(), now: FIXTURE_NOW, here: HOME, inView: GARDEN_IN_VIEW },
    recordedPresses(call).presses,
    () => {},
  );
  return render(
    <Surface
      text={text}
      ports={{
        ...base,
        settings,
        window: windowOf({ ...windowFactsOn(call, []), scroll }),
      }}
    />,
  );
};

test("a SettingRow of the programs list draws each program and its add, and one of Safety's gate draws the gate with what the reviewer runs on each machine, chosen by their declared kinds", async () => {
  const view = await drawnOpen(
    'root = Stack("stack", [SettingRow("home", "programs"), SettingRow("home", "gate.safety")])',
    holding(() => answered({ kind: "done", done: {} })).call,
    { window: 900, row: 900 },
  );
  await waitFor(() =>
    expect(
      view.container.querySelector(
        '[data-setting="programs"] [data-program="lamp"]',
      ),
    ).not.toBeNull(),
  );
  const gate = view.container.querySelector(
    '[data-setting-row="gate.safety"]',
  ) as HTMLElement;
  await waitFor(() =>
    expect(gate.querySelector("[data-reviewer-on]")).not.toBeNull(),
  );
  expect([
    within(
      view.container.querySelector('[data-setting="programs"]') as HTMLElement,
    ).getByRole("button", { name: "Add a program" }).textContent,
    within(gate)
      .getAllByRole("radio")
      .map((choice) => choice.textContent),
    [...gate.querySelectorAll("[data-reviewer-on]")].map((line) =>
      line.textContent?.endsWith("the reviewer runs on lamp."),
    ),
  ]).toEqual([
    "Add a program",
    ["Reviews each call", "Lets every call through"],
    [true, true],
  ]);
});

test("a refused write says why once under the field, without the label again, and both stay when the field is left, which writes nothing again, until Escape puts the kept value back", async () => {
  const client = holding(() =>
    failed(
      400,
      "invalid",
      "Name cannot take that value: a name is one word, like juniper.",
    ),
  );
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [SettingRow("home", "agents.name")])',
    fixture(),
    client.call,
  );
  const field = await waitFor(() =>
    view.getByRole("textbox", { name: "Name" }),
  );
  await act(
    async () =>
      void fireEvent.change(field, { target: { value: "Juniper tree " } }),
  );
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
  const said = await waitFor(() => view.getByRole("alert"));
  const row = view.container.querySelector(
    '[data-setting="agents.name"]',
  ) as HTMLElement;
  expect([
    said.textContent,
    row.textContent?.split("Name").length,
    (field as HTMLInputElement).value,
  ]).toEqual(["A name is one word, like juniper.", 2, "Juniper tree "]);
  await act(async () => void fireEvent.blur(field));
  expect([
    (field as HTMLInputElement).value,
    view.queryByRole("alert")?.textContent,
    asked(client, "settings.change"),
  ]).toEqual([
    "Juniper tree ",
    "A name is one word, like juniper.",
    [
      {
        garden: HOME,
        changes: [{ id: "agents.name", value: "Juniper tree", was: "Juniper" }],
      },
    ],
  ]);
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  await act(async () => void fireEvent.blur(field));
  expect([
    (field as HTMLInputElement).value,
    view.queryByRole("alert"),
    asked(client, "settings.change").length,
  ]).toEqual(["Juniper", null, 1]);
});

test("a refused write to the programs list says why once, without the list's label", async () => {
  const client = holding(() =>
    failed(
      400,
      "invalid",
      "Programs cannot take that value: fern is still on a Fallbacks card: take it off first.",
    ),
  );
  const view = await drawnOpen(
    'root = Stack("stack", [SettingRow("home", "programs")])',
    client.call,
    { window: 900, row: 900 },
  );
  const fern = await waitFor(() => {
    const found = view.container.querySelector<HTMLElement>(
      '[data-setting="programs"] [data-program="fern"]',
    );
    if (found === null) throw new Error("fern is not drawn yet");
    return found;
  });
  await act(async () => void fireEvent.click(within(fern).getByRole("switch")));
  const said = await waitFor(() =>
    within(
      view.container.querySelector('[data-setting="programs"]') as HTMLElement,
    ).getAllByRole("alert"),
  );
  expect(said.map((one) => one.textContent)).toEqual([
    "Fern is still on a Fallbacks card: take it off first.",
  ]);
});

test("a program whose removal is refused stays in the list, which says why", async () => {
  const client = holding(() => failed(400, "invalid", "Fern is still in use."));
  const view = await drawnOpen(
    'root = Stack("stack", [SettingRow("home", "programs")])',
    client.call,
    { window: 900, row: 900 },
  );
  const programs = () =>
    within(
      view.container.querySelector('[data-setting="programs"]') as HTMLElement,
    );
  const fern = () =>
    view.container.querySelector<HTMLElement>(
      '[data-setting="programs"] [data-program="fern"]',
    );
  const more = await waitFor(() =>
    within(fern()!).getByRole("button", { name: /^Change/ }),
  );
  await act(async () => openMenu(more));
  const remove = await waitFor(() =>
    within(document.body).getByRole("menuitem", { name: "Remove" }),
  );
  await act(async () => void fireEvent.click(remove));
  await waitFor(() =>
    expect([
      programs()
        .getAllByRole("alert")
        .map((one) => one.textContent),
      fern() !== null,
    ]).toEqual([["Fern is still in use."], true]),
  );
});

test("leaving a text field while its Enter is still being written writes it once", async () => {
  const client = holding(() => answered({ kind: "done", done: {} }));
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [SettingRow("home", "agents.name")])',
    fixture(),
    client.call,
  );
  const field = await waitFor(() =>
    view.getByRole("textbox", { name: "Name" }),
  );
  const release = client.holds();
  await act(
    async () => void fireEvent.change(field, { target: { value: "Moss" } }),
  );
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
  await act(async () => void fireEvent.blur(field));
  await act(async () => release());
  await waitFor(() =>
    expect(
      client.calls.filter((call) => call.name === "settings.list").length,
    ).toBe(2),
  );
  expect(asked(client, "settings.change")).toEqual([
    {
      garden: HOME,
      changes: [{ id: "agents.name", value: "Moss", was: "Juniper" }],
    },
  ]);
});

test("on touch, the name of an item in a list setting is a press a finger can hit, 44 px high", async () => {
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [SettingRow("home", "safety-rules.decisions")])',
    fixture(),
    holding(() => answered({ kind: "done", done: {} })).call,
  );
  const name = await waitFor(() =>
    view.getByRole("button", { name: "Allow git status" }),
  );
  expect(name.className.split(" ")).toContain("touch:min-h-11");
});

test.each([
  [300, 900],
  [900, 300],
])(
  "model presets are available on a board at window width %i and row width %i",
  async (window, row) => {
    const view = await drawnOpen(
      'root = Stack("stack", [SettingRow("home", "models.defaults")])',
      holding(() => answered({ kind: "done", done: {} })).call,
      { window, row },
    );
    expect(
      await within(view.container).findByRole("button", {
        name: /Change model for/,
      }),
    ).toBeDefined();
  },
);

test("two listeners removed one after the other while the first is still saving both go", async () => {
  const listener = (id: string) => ({
    role: "builder",
    sdk: 1,
    id,
    when: `test -f ${id}`,
    every: 60_000,
    then: `echo ${id}`,
  });
  let kept: Json = ["one", "two", "three"].map(listener);
  const listed = HELD.find((one) => one.setting.id === "agents.name")!;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () =>
        answered([
          {
            ...listed,
            chosen: true,
            setting: {
              ...listed.setting,
              id: ROLE_LISTENERS,
              control: { kind: "json" },
              value: kept,
            },
          },
        ]),
      "settings.change": ({ changes }) => {
        const [change] = changes as readonly { value: Json; was: Json }[];
        if (!sameJson(change!.was, kept))
          return failed(400, "invalid", "It changed since it was read");
        kept = change!.value;
        return answered({ kind: "done", done: { changed: true } });
      },
    },
  });
  const { view } = drawnLiveCalling(
    `root = Stack("stack", [SettingRow("home", "${ROLE_LISTENERS}")])`,
    fixture(),
    client.call,
  );
  const remove = (id: string) =>
    act(
      async () =>
        void fireEvent.click(
          view.getByRole("button", { name: `Remove ${id} from all Builders` }),
        ),
    );
  await waitFor(() => view.getByRole("button", { name: /^Remove one/ }));
  const release = client.holds();
  await remove("one");
  await remove("two");
  await act(async () => release());
  await waitFor(() =>
    expect((kept as { id: string }[]).map((one) => one.id)).toEqual(["three"]),
  );
});

test.each(["saved", "refused", "waiting"] as const)(
  "a slow model change that is %s leaves the picker in step with Settings",
  async (outcome) => {
    let kept: Json = [];
    const program = {
      ...connectedProgram,
      models: {
        failed: null,
        listed: {
          at: "2026-01-01T00:00:00Z",
          models: ["Sonnet", "Opus"].map((name) => ({
            id: `claude-${name.toLowerCase()}-5-5`,
            name,
            efforts: ["high"],
            preferred: false,
            route: null,
            defaultEffort: null,
            price: null,
            context: null,
            output: null,
            reasoning: null,
            images: null,
          })),
        },
      },
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () =>
          answered([
            heldAtHome(
              "models.defaults",
              "Default models",
              { ...SAYS, titledBy: "role" },
              kept,
            ),
          ]),
        "tendy.options": () => providerReply({ entries: [program] }),
        "settings.change": ({ changes }) => {
          const [change] = changes;
          if (!change || !("was" in change) || !sameJson(change.was, kept))
            return failed(400, "invalid", "The choice changed");
          if (outcome === "waiting") return waiting("save", "other computer");
          if (
            outcome === "refused" &&
            JSON.stringify(change.value).includes("sonnet")
          )
            return failed(400, "invalid", "Sonnet is unavailable");
          kept = change.value;
          return answered({ kind: "done", done: { changed: true } });
        },
      },
    });
    const view = await drawnOpen(
      'root = Stack("stack", [SettingRow("home", "models.defaults")])',
      client.call,
      { window: 1024, row: 720 },
    );
    const press = async (name: RegExp) => {
      const button = view.getByRole("button", { name });
      await act(async () => void fireEvent.click(button));
    };
    await view.findByRole("button", { name: /^Change model for/ });
    await press(/^Change model for/);
    const release = client.holds();
    await press(/^Sonnet$/);
    if (outcome === "saved") {
      await press(/^Provider/);
      await press(/^Pi/);
    }
    if (outcome === "refused") await press(/^Opus$/);
    await act(async () => release());
    if (outcome === "waiting") {
      expect(
        view
          .getByRole("button", { name: /^Sonnet$/ })
          .getAttribute("aria-pressed"),
      ).toBe("false");
      expect(view.getAllByText(/other computer/)).toHaveLength(1);
    } else {
      expect(kept).toMatchObject([
        {
          routes: [
            {
              model:
                outcome === "saved" ? "claude-sonnet-5-5" : "claude-opus-5-5",
              provider: optionsFor({ entries: [program] }).providers.catalog[0]!
                .id,
            },
          ],
        },
      ]);
    }
  },
);
