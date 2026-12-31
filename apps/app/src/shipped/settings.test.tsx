import { chooseOption, optionsIn } from "../../test-support/select";
import { reviewerFixture } from "../../../../packages/view/src/fake";
import { providerReply } from "../../test-support/providers";
import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  mayNotCall,
  PHONE_CALLS,
} from "../../../../packages/protocol/src/phone";
import {
  PROCEDURES,
  type ProcedureName,
} from "../../../../packages/protocol/src/procedures";
import {
  CallId,
  GATE_WORDS,
  ProgramName,
  REPOSITORY,
  SettingId,
  TendyId,
  HOLDS_NOTHING,
  ToolkitId,
  RoleId,
  type Call,
  type Control,
  type From,
  type TendyHosting,
  type Json,
  type ListedJob,
  type ListedSetting,
  type ProposedRow,
  type TendJob,
  type ProgramAccounts,
  JobId,
  MCP_PROXY_SERVERS_LIST,
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  tendJobListed,
} from "../../../../packages/protocol/src/index";
import {
  BACKYARD,
  fixture,
  fromDevboxFixture,
  leftBehindFixture,
} from "../../../../packages/view/src/fake";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { chooseForAccount, chooseIn } from "../../test-support/menus";
import { HOME_RUNS } from "../../test-support/home-runs";
import { NO_ALERTS } from "../asks/alerts";
import type { Screens } from "../screen/screen";
import { heldScreens } from "../../test-support/screens";
import {
  bubbleOpened,
  frameShown,
  glyphed,
  jumpedTo,
  pageAs,
  pageOn,
} from "../../test-support/page";
import { revealedSections } from "../../test-support/scrolled-sections";
import { changeIn, letThrough } from "../../test-support/typed-gate";
import { describedAs } from "../../test-support/garden-app-harness";
import {
  JOB_KEEPERS,
  keptGardensIn,
  keptGardensOn,
  keptJobsOn,
  SAFETY_KEEPER,
  SETTINGS_KEEPER,
} from "../../test-support/settings-page";
import { THIS_PHONE } from "../descriptions/settings-port";
import { lines } from "../../../../packages/kit/src/part";
import { criticalListed } from "../../../../packages/view/src/setting-words";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import {
  NO_ARRIVALS,
  nativeReach,
  relayReach,
  WINDOW_REACH,
} from "../kit/offered";
import { GATHER_MS } from "../transcript/live-words";
import { computedStyleOf, isVisibleIn } from "../../test-support/drawn-style";
import { CHOSEN_ON_THE_COMPUTER } from "../settings/safety-row";
import type { UpdatesPort } from "../updates/updates";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const WILLOW = TendyId.spelled("t-dusk-otter");
const WORDS = "made-up-secret-words-7c2";

const declared = (
  id: string,
  heading: string,
  job: TendJob,
  label: string,
  control: Control,
  value: Json,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value, control },
  heading,
  job: tendJobListed(job),
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: value,
  default: value,
  items: null,
});

const SAFETY = declared(
  "gate.safety",
  "Tend",
  "safety",
  "Safety",
  {
    kind: "select",
    options: [
      { value: "reviewing", words: "Reviews each call" },
      { value: "yolo", words: "Lets every call through" },
    ],
  },
  "reviewing",
);
const DECISIONS: ListedSetting = {
  ...declared(
    "safety-rules.decisions",
    "Safety rules",
    "safety",
    "What Safety allows or refuses",
    {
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
    },
    [{ says: "dawn" }],
  ),
  chosen: true,
  from: { kind: "chosen", at: JUNIPER },
  items: [{ value: { says: "dawn" }, from: { kind: "chosen", at: JUNIPER } }],
};
const TOKEN: ListedSetting = {
  ...declared(
    "github.token",
    "GitHub",
    "gardens",
    "GitHub token",
    { kind: "secret" },
    null,
  ),
  chosen: true,
  from: { kind: "chosen", at: JUNIPER },
};

const ACCOUNTS: readonly ProgramAccounts[] = [
  {
    program: ProgramName.spelled("work-pi"),
    shown: "Pi",
    adapter: "pi",
    takes: "tag",
    underWay: [],
    signsIn: "none",
    accounts: [
      { kind: "own", spent: null },
      { kind: "tag", name: "spare", reset: null, spent: null },
    ],
  },
];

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

const GATE_OPENED = {
  id: SettingId.spelled("gate.safety"),
  value: "yolo",
  was: null,
  typed: GATE_WORDS,
};

const HOME_LET_THROUGH =
  "Safety stops checking calls in Home. Every command, file change and other call a Tendy makes there runs at once, and neither your rules nor the reviewer can refuse it. A garden inside it that takes this setting from it stops being checked too.";

const openingHome = (): Promise<HTMLElement> =>
  page().findByRole("alertdialog", {
    name: "Let every call through in Home?",
  });

const SETTINGS: Script = {
  "settings.list": () => answered([SAFETY, DECISIONS, TOKEN, ...HOME_RUNS]),
  "settings.change": (asked) =>
    answered({
      kind: "done",
      done: { changed: asked.changes.map((change) => change.id) },
    }),
  "settings.secret": (giving) =>
    answered({ kind: "done", done: { written: giving.id } }),
  "settings.removeSecret": (named) =>
    answered({ kind: "done", done: { removed: named.id } }),
  "tendies.settings": () => answered([SAFETY]),
  "accounts.list": () => answered(ACCOUNTS),
  "machines.links": () => answered([]),
};

const JOB_NAMES = TEND_JOB_IDS.map((one) => SETTINGS_TOPICS[one]);

const TOPICS = [
  "Programs and models",
  "Safety and permissions",
  "Pull requests and reviews",
  "Listeners and Backyard",
  "Garden settings",
  "Roles and toolkits",
  "Repositories and storage",
  "Secrets and credentials",
  "MCP servers",
  "Machines",
  "Resources",
  "Phone and relay",
  "Appearance and shortcuts",
  "Voice and screen",
  "Updates and setup",
];
const JOB_TOPICS = [
  TOPICS[0]!,
  TOPICS[1]!,
  TOPICS[2]!,
  TOPICS[4]!,
  TOPICS[9]!,
  TOPICS[12]!,
];

const POTS: ListedJob = { id: JobId.spelled("pots"), name: "Pots and beds" };

const POTS_KEEPER = TendyId.spelled("t-pots-kept");

const WATERING: ListedSetting = {
  setting: {
    id: SettingId.spelled("pots.water"),
    path: [],
    label: "Water the pots at dawn",
    value: false,
    control: { kind: "toggle" },
  },
  heading: "Pots",
  job: POTS,
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: false,
  default: false,
  items: null,
};

const WITH_POTS: Script = {
  ...SETTINGS,
  "settings.list": () =>
    answered([SAFETY, DECISIONS, TOKEN, ...HOME_RUNS, WATERING]),
};

const page = () => within(document.body);
const panel = (): HTMLElement =>
  page().getByRole("tabpanel", { name: "Settings" });
const headings = (): readonly string[] =>
  [...panel().querySelectorAll("[data-settings-section] h2")].map(
    (one) => one.textContent!,
  );
const railWords = (): readonly string[] =>
  within(within(panel()).getByRole("navigation", { name: "Settings sections" }))
    .getAllByRole("button")
    .map((one) => one.textContent!);
const section = (name: string): HTMLElement =>
  within(panel()).getByRole("region", { name });
const job = (id: string): HTMLElement =>
  panel().querySelector<HTMLElement>(`[data-settings-section="${id}"]`)!;
const rowsIn = (shown: HTMLElement): readonly string[] =>
  [...shown.querySelectorAll("[data-setting]")].map((one) =>
    one.getAttribute("data-setting")!,
  );
const groupsIn = (shown: HTMLElement): readonly string[] =>
  [...shown.querySelectorAll("h3")].map((one) => one.textContent!);
const gardenShown = (garden: TendyId): HTMLElement | null =>
  panel().querySelector<HTMLElement>(`[data-garden-settings="${garden}"]`);
const row = (id: string): HTMLElement =>
  [...panel().querySelectorAll<HTMLElement>(`[data-setting="${id}"]`)].at(-1)!;
const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));
const railButton = (name: string): HTMLElement =>
  within(
    within(panel()).getByRole("navigation", { name: "Settings sections" }),
  ).getByRole("button", { name });
const rail = (name: string): Promise<void> => press(railButton(name));

const settingsFromTheGear = async (garden: string): Promise<HTMLElement> => {
  await jumpedTo(garden);
  await press(
    await waitFor(() =>
      within(page().getByRole("tabpanel")).getByRole("button", {
        name: `${garden}'s settings`,
      }),
    ),
  );
  return page().findByRole("tabpanel", { name: "Settings" });
};

const settingsFromTheFoot = async (): Promise<HTMLElement> => {
  await press(
    within(
      (await frameShown()).querySelector<HTMLElement>("[data-shell-side]")!,
    ).getByRole("button", { name: /^Settings/ }),
  );
  return page().findByRole("tabpanel", { name: "Settings" });
};

const kitPress = (): HTMLElement =>
  within(section("Appearance and shortcuts")).getByRole("button", {
    name: /^The kit/,
  });

const sectionWords = (name: string): readonly string[] =>
  [...section(name).querySelectorAll("h3, button, [role=radio], summary")].map(
    (one) => one.textContent!.replace(/\d+$/, "").trim(),
  );

describe("Settings opened from the frame", () => {
  test("the frame opens one topic and includes toolkit destinations without changing the job list", async () => {
    pageAs(fixture(), WITH_POTS, WINDOW_REACH, STILL);
    await settingsFromTheFoot();
    await waitFor(() => expect(railWords()).toEqual([...TOPICS, POTS.name]));
    expect(panel().querySelector("[data-settings] h1")?.textContent).toBe(
      "Settings",
    );
    expect(headings()).toEqual(["Programs and models"]);
    expect(within(panel()).queryByRole("tablist")).toBeNull();
    expect(glyphed(railButton("Programs and models"))).toEqual([
      "Programs and models",
      true,
    ]);
    cleanup();
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    expect(railWords()).toEqual(TOPICS);
  });

  test("each destination opens the real controls and reads only its own machine data", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await frameShown();
    const before = callsTo("settings.list").length;
    await settingsFromTheFoot();
    await waitFor(() => expect(row("programs")).toBeDefined());
    expect([...rowsIn(job("models"))].sort()).toEqual(
      HOME_RUNS.map((r) => String(r.setting.id)).sort(),
    );
    expect(callsTo("settings.list").length - before).toBe(1);
    expect(callsTo("accounts.list").length).toBeGreaterThan(0);
    await rail("Safety and permissions");
    expect(rowsIn(job("safety"))).toEqual([
      "gate.safety",
      "safety-rules.decisions",
    ]);
    expect(groupsIn(job("safety"))).toContain("Reviewed now");
    await rail("Programs and models");
    expect(
      [...job("models").querySelectorAll("[data-accounts]")].map((el) =>
        el.getAttribute("data-accounts"),
      ),
    ).toEqual(["local", "devbox"]);
    expect(callsTo("accounts.list").slice(-2)).toEqual([
      { machine: "local" },
      { machine: "devbox" },
    ]);
    await rail("Secrets and credentials");
    expect(rowsIn(job("accounts"))).toContain("github.token");
    await rail("Machines");
    expect(
      [
        ...job("machines").querySelectorAll(
          "[data-machine-row] [data-row-label]",
        ),
      ].map((one) => one.firstChild?.textContent),
    ).toEqual(["This machine", "devbox"]);
    expect(callsTo("machines.links").length).toBeGreaterThan(0);
    expect(callsTo("settings.listHere").length).toBeGreaterThan(0);
    await rail("Phone and relay");
    expect(
      [...job("phone").querySelectorAll("[data-phone]")].map((el) =>
        el.getAttribute("data-phone"),
      ),
    ).toEqual(["local", "devbox"]);
    expect(callsTo("phone.state").length).toBeGreaterThanOrEqual(2);
    await rail("Appearance and shortcuts");
    expect(sectionWords("Appearance and shortcuts")).toEqual([
      "Light",
      "Dark",
      "System",
      "Keyboard shortcuts",
      "The kitK",
    ]);
    expect(glyphed(kitPress())).toEqual(["The kitK", true]);
    expect(panel().querySelectorAll("[data-topic-current]")).toHaveLength(1);
  });

  test("an empty topic says so without drawing an unrelated destination", async () => {
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Appearance and shortcuts");
    expect(job("look").querySelector("[role=status]")).toBeNull();
    await rail("Pull requests and reviews");
    expect(job("pullRequests").textContent).toContain(
      "Pull requests and reviews has no settings yet.",
    );
    expect(panel().textContent?.includes("Nothing declares a setting")).toBe(
      false,
    );
  });

  test("while Home's settings are read the page says so once, above the first job, and a refusal is said once", async () => {
    const { client } = pageOn(fixture(), SETTINGS);
    await frameShown();
    const release = client.holds();
    await settingsFromTheFoot();
    const reading = within(panel()).getAllByText("Reading Home's settings.");
    expect(reading[0]!.closest("header")).not.toBeNull();
    const readingFirst =
      reading.length === 1 &&
      (reading[0]!.compareDocumentPosition(job("models")) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0;
    await act(async () => release());
    cleanup();
    pageOn(fixture(), {
      ...SETTINGS,
      "settings.list": () =>
        failed(
          401,
          "unauthorized",
          "the app's credential is not this daemon's",
        ),
    });
    await settingsFromTheFoot();
    const refused = await waitFor(() => {
      const found = within(panel()).getAllByText(
        "the app's credential is not this daemon's",
      );
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    expect([readingFirst, refused.length]).toEqual([true, 1]);
  });

  test("with Home's machine not heard, the page says when it was last heard once, above the first job", async () => {
    pageOn(fromDevboxFixture(), SETTINGS);
    await settingsFromTheFoot();
    const heard = await waitFor(() => {
      const found = panel().querySelectorAll("[data-heard]");
      expect(found.length).toBeGreaterThan(0);
      return [...found];
    });
    expect([
      heard.length,
      heard[0]!.closest("[data-settings-section]"),
      (heard[0]!.compareDocumentPosition(job("models")) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0,
    ]).toEqual([1, null, true]);
  });

  test("⌘K finds a setting and lands on its row, lit, inside its job, with that job said where you are down the side", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await jumpedTo("lets every call through");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    act(() => scroll.resize());
    const landed = await waitFor(() => {
      const found = panel().querySelector<HTMLElement>(
        '[data-setting="gate.safety"][data-landed]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      landed
        .closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
      panel().querySelector(
        'nav[aria-label="Settings sections"] [aria-current]',
      )?.textContent,
    ]).toEqual(["safety", "Safety and permissions"]);
  });

  test("searching for Default models finds the model row and Escape restores all rows with focus still in search", async () => {
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("models.defaults")).toBeDefined());
    const field = within(panel()).getByRole("searchbox", {
      name: "Search settings",
    });
    field.focus();
    fireEvent.change(field, { target: { value: "default models" } });
    expect(
      within(panel()).getByRole("button", {
        name: /Default models.*Programs and models/,
      }),
    ).toBeTruthy();
    await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
    expect([
      document.activeElement === field,
      [...rowsIn(job("models"))].sort(),
    ]).toEqual([true, HOME_RUNS.map((one) => one.setting.id).sort()]);
  });

  test("Jump opens the default models row", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await jumpedTo("default models");
    await waitFor(() => expect(row("models.defaults")).toBeDefined());
    act(() => scroll.resize());
    await waitFor(() =>
      expect(row("models.defaults").hasAttribute("data-landed")).toBe(true),
    );
  });

  test("switching topics restores scroll position without gliding through other sections", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    const pane = panel().querySelector<HTMLElement>("[data-settings-measure]")!;
    pane.scrollTop = 210;
    await rail("Machines");
    expect(pane.scrollTop).toBe(0);
    await rail("Programs and models");
    expect(pane.scrollTop).toBe(210);
    expect(revealedSections(scroll)).toEqual([]);
  });

  test("a select of Home's under Safety writes it to Home's Tendy, and a kept secret replaced under Secrets goes from its field to settings.secret and its words are nowhere on the page after", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    await waitFor(() =>
      expect(
        section("Safety and permissions").querySelector(
          '[data-setting="gate.safety"]',
        ),
      ).not.toBeNull(),
    );
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letThrough(await openingHome());
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [GATE_OPENED],
        },
      ]),
    );
    await rail("Secrets and credentials");
    const token = section("Secrets").querySelector<HTMLElement>(
      '[data-setting="github.token"]',
    )!;
    await press(
      within(token).getByRole("button", { name: "Replace GitHub token" }),
    );
    const field = within(token).getByLabelText(
      "GitHub token value",
    ) as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: WORDS } });
    await press(within(token).getByRole("button", { name: "Keep" }));
    await waitFor(() =>
      expect(callsTo("settings.secret")).toEqual([
        { id: "github.token", value: WORDS },
      ]),
    );
    expect([
      token.querySelector("input"),
      document.body.innerHTML.includes(WORDS),
      panel().querySelectorAll('[data-setting="github.token"]').length,
    ]).toEqual([null, false, 1]);
  });

  test("a kept secret under Secrets says it is kept and what uses it; its trash asks first, naming it and Home, Cancel sends nothing, and Remove sends settings.removeSecret by its id", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Secrets and credentials");
    const token = await waitFor(() =>
      section("Secrets").querySelector<HTMLElement>(
        '[data-setting="github.token"]',
      )!,
    );
    const sub = token.querySelector("[data-row-sub]")?.textContent;
    await press(
      within(token).getByRole("button", { name: "Remove GitHub token" }),
    );
    const asked = page().getByRole("alertdialog");
    const title = asked.getAttribute("aria-label");
    await press(within(asked).getByRole("button", { name: "Cancel" }));
    const cancelled = callsTo("settings.removeSecret");
    await press(
      within(token).getByRole("button", { name: "Remove GitHub token" }),
    );
    await press(
      within(page().getByRole("alertdialog")).getByRole("button", {
        name: "Remove",
      }),
    );
    await waitFor(() =>
      expect(callsTo("settings.removeSecret")).toEqual([
        { id: "github.token" },
      ]),
    );
    expect([sub?.endsWith("used by GitHub"), title, cancelled]).toEqual([
      true,
      "Remove GitHub token from Home?",
      [],
    ]);
  });

  test("Health of every machine opens Health, and The kit under Appearance and shortcuts opens the kit", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    scroll.isNearView = () => false;
    await settingsFromTheFoot();
    await rail("Appearance and shortcuts");
    await press(kitPress());
    await waitFor(() =>
      expect(
        page().queryByRole("tabpanel", { name: "The kit" }),
      ).not.toBeNull(),
    );
    await settingsFromTheFoot();
    await rail("Machines");
    await chooseIn(
      panel().querySelector<HTMLElement>('[data-machine-row="local"]')!,
      "This machine",
      "Health of every machine",
    );
    await waitFor(() =>
      expect(page().queryByRole("tabpanel", { name: "Health" })).not.toBeNull(),
    );
  });

  test("a garden gear opens its own scope, without a second list of all the garden editors", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheGear("Moss");
    await waitFor(() =>
      expect(callsTo("tendies.settings")).toContainEqual({ tendy: MOSS }),
    );
    expect(
      gardenShown(MOSS)
        ?.closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("gardens");
    expect(gardenShown(WILLOW)).toBeNull();
    expect(
      within(panel())
        .getByRole("combobox", { name: "Garden" })
        .querySelector("[data-select-value]")
        ?.getAttribute("data-select-value"),
    ).toBe(MOSS);
  });

  test("a garden's repository chosen there reads set here and offers no way back of its own", async () => {
    const own = "/Users/you/code/moss-beds";
    const data = {
      ...fixture(),
      repositories: fixture().repositories.map((one) =>
        one.garden === MOSS
          ? {
              ...one,
              repository: own,
              from: { kind: "chosen" as const, at: MOSS },
            }
          : one,
      ),
    };
    const repository: ListedSetting = {
      setting: {
        id: REPOSITORY,
        path: [],
        label: "Repository",
        value: own,
        control: { kind: "repository" },
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: MOSS },
      above: { kind: "chosen", at: JUNIPER },
      critical: null,
      passes: null,
      aboveValue: "git@github.com:you/shelf.git",
      default: "",
      items: null,
    };
    pageOn(data, {
      ...SETTINGS,
      "tendies.settings": () => answered([repository]),
    });
    await settingsFromTheGear("Moss");
    await press(
      await within(gardenShown(MOSS)!).findByRole("button", {
        name: /Repositories and storage/,
      }),
    );
    const shown = await waitFor(() =>
      within(gardenShown(MOSS)!)
        .getByText("set here")
        .closest<HTMLElement>("[data-setting]")!,
    );
    expect([
      shown.dataset["setting"],
      within(shown).queryByRole("button", { name: /^Use / }),
    ]).toEqual([REPOSITORY, null]);
  });
});

describe("what Settings keeps while it is open and when it opens again", () => {
  test("left at Machines and opened again, it returns to that topic", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Machines");
    await press(
      document.querySelector<HTMLElement>('[role="tab"][data-tab-id="home"]')!,
    );
    await waitFor(() =>
      expect(page().queryByRole("tabpanel", { name: "Settings" })).toBeNull(),
    );
    revealedSections(scroll);
    await settingsFromTheFoot();
    expect(revealedSections(scroll)).toEqual([]);
    expect(railButton("Machines").getAttribute("aria-current")).toBe("page");
  });

  test("a name being typed and the garden shown stay as they are while new live data arrives", async () => {
    const { client } = pageOn(fixture(), SETTINGS);
    await settingsFromTheGear("Willow");
    await waitFor(() => expect(gardenShown(WILLOW)).not.toBeNull());
    await act(
      async () => void client.show({ ...fixture(), listenerSwitches: [] }),
    );
    expect(gardenShown(WILLOW)).not.toBeNull();
    await rail("Programs and models");
    const program = await waitFor(() =>
      panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!,
    );
    await chooseForAccount(panel(), "work-pi", "Pi", "Add key");
    fireEvent.change(
      within(program).getByRole("textbox", { name: "New Pi key name" }),
      { target: { value: "night-shift" } },
    );
    await act(
      async () => void client.show({ ...fixture(), listenerSwitches: [] }),
    );
    expect(
      (
        within(program).getByRole("textbox", {
          name: "New Pi key name",
        }) as HTMLInputElement
      ).value,
    ).toBe("night-shift");
  });

  test("an API key for a program on this computer is added from its menu in Settings, and is gone from the page once kept", async () => {
    const { callsTo } = pageOn(fixture(), {
      ...SETTINGS,
      "accounts.providers": () =>
        answered({
          keys: { kind: "known" },
          providers: [{ id: "litellm", how: "key", models: 40, spent: null }],
          named: [],
        }),
      "accounts.addKey": () =>
        answered({ kind: "done", done: { added: "api.k1" } }),
    });
    await settingsFromTheFoot();
    await rail("Programs and models");
    await chooseForAccount(panel(), "work-pi", "Pi", "Add API key");
    fireEvent.change(within(panel()).getByLabelText("API key value"), {
      target: { value: "example-private" },
    });
    await press(within(panel()).getByRole("button", { name: "Keep" }));
    expect(callsTo("accounts.addKey")).toEqual([
      expect.objectContaining({
        program: "work-pi",
        provider: "litellm",
        name: "LiteLLM 2",
        key: "example-private",
      }),
    ]);
    expect(within(panel()).queryByLabelText("API key value")).toBeNull();
    expect(panel().textContent).not.toContain("example-private");
  });

  test("Cancel in a list's opened item closes it, sends nothing, and puts focus back on the item that opened it", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const list = await waitFor(() => row("safety-rules.decisions"));
    await press(within(list).getByRole("button", { name: "dawn" }));
    expect(document.activeElement).toBe(
      within(list).getByRole("textbox", { name: "Says" }),
    );
    await press(within(list).getByRole("button", { name: "Cancel" }));
    expect([
      within(list).queryByRole("textbox", { name: "Says" }),
      document.activeElement ===
        within(list).getByRole("button", { name: "dawn" }),
      callsTo("settings.change"),
    ]).toEqual([null, true, []]);
  });
});

describe("covers in Settings hand focus back to the press that opened them", () => {
  test("Escape in an account's zone picker closes it and puts focus back on the zone press", async () => {
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Programs and models");
    const program = await waitFor(() =>
      panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!,
    );
    await waitFor(() => expect(program.textContent).toContain("spare"));
    await chooseForAccount(panel(), "work-pi", "spare", "Set daily reset");
    const zone = within(
      program.querySelector<HTMLElement>("[data-account-schedule]")!,
    ).getByRole("button", { name: "UTC" });
    zone.focus();
    await press(zone);
    const zones = page().getByRole("dialog", {
      name: "The zone spare resets in",
    });
    const heldWhileOpen = zones.contains(document.activeElement);
    await act(
      async () =>
        void fireEvent.keyDown(within(zones).getByRole("combobox"), {
          key: "Escape",
        }),
    );
    expect([
      heldWhileOpen,
      page().queryByRole("dialog", { name: "The zone spare resets in" }),
      document.activeElement === zone,
    ]).toEqual([true, null, true]);
  });

  test("Remove on a linked machine asks first, and Cancel closes the question, writes nothing and puts focus back on Remove", async () => {
    const linked: ListedSetting = {
      ...declared(
        "machines.linked",
        "Tend",
        "gardens",
        "Linked machines",
        { kind: "json" },
        { oakbank: "oakbank" },
      ),
      chosen: true,
      from: { kind: "machine" },
    };
    const { callsTo } = pageOn(fixture(), {
      ...SETTINGS,
      "settings.listHere": () => answered([linked]),
      "machines.hosts": () => answered({ hosts: ["oakbank"], notes: [] }),
    });
    await settingsFromTheFoot();
    await rail("Machines");
    const remove = await waitFor(() =>
      within(
        panel().querySelector<HTMLElement>('[data-linked-machine="oakbank"]')!,
      ).getByRole("button", { name: "Remove oakbank" }),
    );
    remove.focus();
    await press(remove);
    const asked = page().getByRole("alertdialog", { name: "Remove oakbank?" });
    const heldWhileAsked = asked.parentElement!.contains(
      document.activeElement,
    );
    await press(within(asked).getByRole("button", { name: "Cancel" }));
    expect([
      heldWhileAsked,
      page().queryByRole("alertdialog", { name: "Remove oakbank?" }),
      document.activeElement === remove,
      callsTo("settings.changeHere"),
    ]).toEqual([true, null, true, []]);
  });
});

const IPHONE = relayReach({
  name: "iPhone",
  relay: "https://relay.test",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null, outdated: false },
  forget: async () => {},
});

const RULES: ListedSetting = {
  ...DECISIONS,
  setting: {
    ...DECISIONS.setting,
    id: SettingId.spelled("safety-rules.rules"),
    label: "Rules Safety follows",
  },
};

const GATE_WHY = "every Tendy's tool calls pass through it";

const RULES_MODE = declared(
  "safety-rules.mode",
  "Safety rules",
  "safety",
  "How firm the rules are",
  {
    kind: "select",
    options: [
      { value: "gentle", words: "Gentle" },
      { value: "firm", words: "Firm" },
    ],
  },
  "gentle",
);

const GATE: ListedSetting = {
  ...SAFETY,
  setting: {
    ...SAFETY.setting,
    control: {
      kind: "gate",
      options: [
        { value: "reviewing", words: "Reviews each call" },
        { value: "yolo", words: "Lets every call through" },
      ],
    },
  },
};

const AT_THE_DOOR: Script = {
  ...SETTINGS,
  "settings.list": () =>
    answered([
      reviewerFixture({ model: null, effort: null, lock: null }),
      { ...GATE, critical: { why: GATE_WHY, runs: "never" } },
      RULES,
      DECISIONS,
      TOKEN,
      ...HOME_RUNS,
    ]),
  "models.startsOn": () => answered({ kind: "runs", program: "work-pi" }),
  ...Object.fromEntries(
    (Object.keys(PROCEDURES) as ProcedureName[])
      .filter((name) => !PHONE_CALLS.has(name))
      .map((name) => [
        name,
        () => failed(403, "unauthorized", mayNotCall(name)),
      ]),
  ),
};

const OPENING_CALLS = [
  "models.startsOn",
  "settings.list",
  "tendies.hosting",
  "tendy.options",
];

const IPHONE_WORDS = phoneWordsFor("phone");

const NATIVE_IPHONE = nativeReach(
  {
    name: "iPhone",
    relay: "https://relay.test",
    words: IPHONE_WORDS,
    versions: { here: "0.0.1", computer: null, outdated: false },
    forget: async () => {},
  },
  {
    kind: "native",
    pushFailure: null,
    read: {
      platform: "ios",
      push: { kind: "off" },
      pin: null,
      bubble: false,
      open: null,
      share: null,
      talk: null,
      assistant: "unavailable",
      update: false,
    },
    ask: async () => ({ kind: "done" }),
  },
  NO_ARRIVALS,
  null,
);

const phoneShown = (kind: string): boolean =>
  panel().querySelector<HTMLElement>(`[data-settings-section="${kind}"]`)!
    .hidden === false;

const shownRows = (): readonly string[] =>
  [...panel().querySelectorAll<HTMLElement>("[data-setting]")]
    .filter((one) => one.closest("[hidden]") === null)
    .map((one) => one.getAttribute("data-setting")!);

const searched = (words: string): Promise<void> =>
  act(
    async () =>
      void fireEvent.change(
        within(panel()).getByRole("searchbox", { name: "Search settings" }),
        { target: { value: words } },
      ),
  );

describe("Settings on the phone through the relay", () => {
  test("it shows This phone first and then Safety holding Home's rows, named again in that order down the side with a search box, and opening it makes only the calls Safety reads with", async () => {
    const { client } = pageAs(fixture(), AT_THE_DOOR, IPHONE, null);
    await frameShown();
    const before = client.calls.length;
    await settingsFromTheFoot();
    await waitFor(() =>
      expect(
        ["gate.safety", "safety-rules.rules", "safety-rules.decisions"].map(
          (id) =>
            section("Safety and permissions").querySelector(
              `[data-setting="${id}"]`,
            ) !== null,
        ),
      ).toEqual([true, true, true]),
    );
    expect([
      headings(),
      railWords(),
      within(section("This phone")).getByText("iPhone") !== null,
      section("Safety and permissions").textContent?.includes(
        "On this machine the reviewer runs on work-pi.",
      ),
      within(panel()).getByRole("searchbox", { name: "Search settings" })
        .tagName,
      within(panel()).queryByRole("region", { name: "Sign-ins" }),
      within(panel()).queryByRole("region", { name: "Gardens" }),
      page().queryByRole("tablist", { name: "Settings" }),
      [...new Set(client.calls.slice(before).map((call) => call.name))].sort(),
    ]).toEqual([
      ["This phone", "Safety and permissions"],
      ["This phone", "Safety and permissions"],
      true,
      true,
      "INPUT",
      null,
      null,
      null,
      OPENING_CALLS,
    ]);
  });

  test("⌘K on the phone lands on a row of This phone, lit, with This phone said where you are down the side", async () => {
    pageAs(fixture(), AT_THE_DOOR, IPHONE, null);
    await jumpedTo("pairing");
    const landed = await waitFor(() => {
      const found = panel().querySelector<HTMLElement>(
        '[data-setting="device.pairing"][data-landed]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      landed
        .closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
      panel().querySelector(
        'nav[aria-label="Settings sections"] [aria-current]',
      )?.textContent,
    ]).toEqual([THIS_PHONE, "This phone"]);
  });

  test("a change to Home's Safety from the phone asks the person to type what they are doing, writes nothing on Cancel or before the words are typed, and reaches the daemon with them after Change", async () => {
    const { callsTo } = pageAs(fixture(), AT_THE_DOOR, IPHONE, null);
    await settingsFromTheFoot();
    const choose = async (): Promise<HTMLElement> => {
      await press(
        await waitFor(() =>
          within(row("gate.safety")).getByRole("radio", {
            name: "Lets every call through",
          }),
        ),
      );
      return openingHome();
    };
    const asked = await choose();
    const says = asked.querySelector("p")?.textContent;
    const ready = !changeIn(asked).hasAttribute("disabled");
    await press(within(asked).getByRole("button", { name: "Cancel" }));
    const cancelled = callsTo("settings.change");
    const stillReviewing =
      within(row("gate.safety")).queryByRole("radio", {
        name: "Reviews each call",
        checked: true,
      }) !== null;
    await letThrough(await choose());
    expect([says, ready, cancelled, stillReviewing]).toEqual([
      HOME_LET_THROUGH,
      false,
      [],
      true,
    ]);
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [GATE_OPENED],
        },
      ]),
    );
  });

  test("Home's Safety goes back to reviewing each call in one press from the phone, critical or not, with nothing asked", async () => {
    const { callsTo } = pageAs(
      fixture(),
      {
        ...AT_THE_DOOR,
        "settings.list": () =>
          answered([
            {
              ...GATE,
              critical: { why: GATE_WHY, runs: "never" },
              chosen: true,
              from: { kind: "chosen", at: JUNIPER },
              setting: { ...GATE.setting, value: "yolo" },
            },
            ...HOME_RUNS,
          ]),
      },
      IPHONE,
      null,
    );
    await settingsFromTheFoot();
    await press(
      await waitFor(() =>
        within(row("gate.safety")).getByRole("radio", {
          name: "Reviews each call",
        }),
      ),
    );
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "gate.safety", value: null, was: "yolo" }],
        },
      ]),
    );
    expect(page().queryByRole("alertdialog")).toBeNull();
  });

  test("a setting of Home's that is not critical writes at once from the phone, with nothing asked", async () => {
    const { callsTo } = pageAs(
      fixture(),
      {
        ...AT_THE_DOOR,
        "settings.list": () => answered([RULES_MODE, ...HOME_RUNS]),
      },
      IPHONE,
      null,
    );
    await settingsFromTheFoot();
    await press(
      await waitFor(() =>
        within(row("safety-rules.mode")).getByRole("radio", {
          name: "Firm",
        }),
      ),
    );
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "safety-rules.mode", value: "firm", was: null }],
        },
      ]),
    );
    expect(page().queryByRole("alertdialog")).toBeNull();
  });

  test("searching on the phone: Alerts keeps this phone's Alerts row and hides Safety, safety keeps Safety's rows and hides This phone, and a word nothing matches says so", async () => {
    pageAs(fixture(), AT_THE_DOOR, NATIVE_IPHONE, null);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    await searched("Alerts");
    const alerts = [shownRows(), phoneShown(THIS_PHONE), phoneShown("safety")];
    await searched("safety");
    await waitFor(() => expect(phoneShown(THIS_PHONE)).toBe(false));
    const safety = [shownRows(), phoneShown(THIS_PHONE), phoneShown("safety")];
    await searched("zzqx");
    expect([
      alerts,
      safety,
      panel().querySelector("[data-nothing-found]")?.textContent,
    ]).toEqual([
      [["device.alerts"], true, false],
      [
        [
          "gate.safety",
          "safety-rules.rules",
          "safety-rules.decisions",
          "gate.reviewer",
        ],
        false,
        true,
      ],
      "No setting matches “zzqx”.",
    ]);
  });

  test("a section press leaves a search that hid the destination on the phone", async () => {
    const { scroll } = pageAs(fixture(), AT_THE_DOOR, NATIVE_IPHONE, null);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    await searched("Alerts");
    expect(phoneShown("safety")).toBe(false);
    expect(panel().querySelector("nav [aria-current]")).toBeNull();
    await rail("Safety and permissions");
    expect([
      phoneShown("safety"),
      scroll.revealed.at(-1)?.element.getAttribute("data-settings-section"),
      panel().querySelector("nav [aria-current]")?.textContent,
    ]).toEqual([true, "safety", "Safety and permissions"]);
    await searched("safety");
    expect(phoneShown(THIS_PHONE)).toBe(false);
    await rail("This phone");
    expect(phoneShown(THIS_PHONE)).toBe(true);
  });

  test("⌘K on the phone finds Home's Safety and lands on its row, lit, with Safety said where you are down the side", async () => {
    const { scroll } = pageAs(fixture(), AT_THE_DOOR, IPHONE, null);
    await jumpedTo("lets every call through");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    act(() => scroll.resize());
    const landed = await waitFor(() => {
      const found = panel().querySelector<HTMLElement>(
        '[data-setting="gate.safety"][data-landed]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      landed
        .closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
      panel().querySelector(
        'nav[aria-label="Settings sections"] [aria-current]',
      )?.textContent,
    ]).toEqual(["safety", "Safety and permissions"]);
  });

  test("with no reviewer chosen, Safety on the phone says it is off and that the reviewer is chosen on the computer, offering no pick and writing nothing", async () => {
    const { callsTo } = pageAs(
      fixture(),
      {
        ...AT_THE_DOOR,
        "settings.list": () =>
          answered([GATE, RULES, DECISIONS, TOKEN, ...HOME_RUNS]),
        "tendy.options": () => providerReply({ entries: [] }),
      },
      IPHONE,
      null,
    );
    await settingsFromTheFoot();
    const banner = await waitFor(() => {
      const found = section(
        "Safety and permissions",
      ).querySelector<HTMLElement>("[data-reviewer-missing]");
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      banner.textContent,
      within(banner).queryAllByRole("button").length,
      callsTo("settings.change"),
    ]).toEqual([
      `Safety is off for Home because no reviewer is chosen, so every call runs unchecked.${CHOSEN_ON_THE_COMPUTER}`,
      0,
      [],
    ]);
  });

  test("on the phone the Tendy that keeps the job in view sits in the garden's corner, folded to its face, and what is sent from its bubble reaches it through the phone's own calls", async () => {
    const { scroll, callsTo } = pageAs(
      keptGardensIn(fixture()),
      { ...AT_THE_DOOR, "tendies.say": () => answered(DELIVERED) },
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    const search = within(panel()).getByRole("searchbox");
    expect([
      railWords(),
      within(panel()).queryByRole("button", {
        name: "Say something to Settings",
      }),
    ]).toEqual([["This phone", "Safety and permissions"], null]);
    await rail("Safety and permissions");
    expect(search.isConnected).toBe(true);
    const folded =
      within(panel())
        .getByRole("button", {
          name: "Say something to Safety and permissions",
        })
        .querySelector("[data-sprite]") !== null;
    const sheet = await talkOpened("Safety and permissions");
    await sent(sheet, "use Opus to review");
    await waitFor(() =>
      expect(callsTo("tendies.say")).toEqual([saidTo(SAFETY_KEEPER)]),
    );
    expect(folded).toBe(true);
  });

  test("on the phone, Save on a proposed set that has Home let every call through asks the person to type it, saying what stops being checked; Cancel sends nothing, and the cover's own press sends Save with the words", async () => {
    const data = keptGardensIn(fixture());
    const { scroll, callsTo } = pageAs(
      { ...data, asks: [proposedBy(SAFETY_KEEPER), ...data.asks] },
      {
        ...AT_THE_DOOR,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
      },
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    expect(await inCorner()).toBe("Safety and permissions");
    const sheet = job("safety");
    const save = await within(sheet).findByRole("button", { name: "Save" });
    await waitFor(() =>
      expect(
        sheet.querySelector('[data-held-row="gate.safety"] [data-setting]'),
      ).not.toBeNull(),
    );
    await press(save);
    const cover = await page().findByRole("alertdialog");
    const asked = [
      cover.getAttribute("aria-label"),
      cover.querySelector("p")?.textContent,
      changeIn(cover).hasAttribute("disabled"),
    ];
    await press(within(cover).getByRole("button", { name: "Cancel" }));
    const cancelled = callsTo("asks.answer");
    await press(within(sheet).getByRole("button", { name: "Save" }));
    await letThrough(await openingHome());
    await waitFor(() => expect(callsTo("asks.answer")).toEqual([SAVE_TYPED]));
    expect([asked, cancelled]).toEqual([
      ["Let every call through in Home?", HOME_LET_THROUGH, true],
      [],
    ]);
  });

  test("on the phone, a proposed server command says under its row and on Save's cover that Safety reviews it before Tend first runs it, and Safety's gate beside it does not", async () => {
    const data = keptGardensIn(fixture());
    const script = declared(
      "servers.command",
      "Dev servers",
      "machines",
      "The command that starts a dev server",
      { kind: "text", trims: true },
      "bun run dev",
    );
    const { scroll } = pageAs(
      {
        ...data,
        asks: [
          proposalOf(SAFETY_KEEPER, [
            {
              kind: "setting",
              id: script.setting.id,
              value: "/tmp/up.sh",
              now: "bun run dev",
              says: null,
            },
            GATE_PROPOSED,
          ]),
          ...data.asks,
        ],
      },
      {
        ...AT_THE_DOOR,
        "settings.list": () =>
          answered([
            { ...GATE, critical: { why: GATE_WHY, runs: "never" } },
            {
              ...script,
              critical: criticalListed({
                why: "it is run for each server a Tendy leases",
                runs: "reviewed",
              }),
            },
            RULES,
            DECISIONS,
            TOKEN,
            ...HOME_RUNS,
          ]),
      },
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    expect(await inCorner()).toBe("Safety and permissions");
    const sheet = job("safety");
    const said = async (id: string) =>
      (
        await waitFor(() => {
          const row = sheet.querySelector(`[data-held-row="${id}"]`);
          expect(row?.querySelector("[data-setting]")).not.toBeNull();
          return row!;
        })
      ).querySelector("[data-critical-why]")?.textContent;
    const rows = [await said("servers.command"), await said("gate.safety")];
    await press(within(sheet).getByRole("button", { name: "Save" }));
    const cover = await page().findByRole("alertdialog");
    expect([
      rows,
      [...cover.querySelectorAll("p")].map((one) => one.textContent),
    ]).toEqual([
      [
        "It is run for each server a Tendy leases. Tend runs it later, and Safety reviews it before it first runs.",
        "Every Tendy's tool calls pass through it.",
      ],
      [
        "The command that starts a dev server to /tmp/up.sh: it is run for each server a Tendy leases. Tend runs it later, and Safety reviews it before it first runs.",
        HOME_LET_THROUGH,
      ],
    ]);
  });

  test("a paired phone never falls back to the general Settings keeper if Safety is missing", async () => {
    const data = keptGardensIn(fixture());
    const { scroll } = pageAs(
      {
        ...data,
        tendies: data.tendies.filter((one) => one.id !== SAFETY_KEEPER),
        asks: [proposedBy(SETTINGS_KEEPER)],
      },
      AT_THE_DOOR,
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    expect(
      within(panel()).queryAllByRole("button", { name: /^Say something to / }),
    ).toHaveLength(0);
    expect(
      panel().querySelector('[aria-description="waits on you"]'),
    ).toBeNull();
  });

  test("on the phone the Tendy in Settings' corner opens its bubble as a garden's does: beside the rows where the pane has room at its side, and over the whole pane at a phone's width", async () => {
    const opened = async (wide: number, screens: Screens): Promise<boolean> => {
      const { scroll } = pageAs(
        keptGardensIn(fixture()),
        AT_THE_DOOR,
        IPHONE,
        null,
        NO_ALERTS,
        screens,
      );
      scroll.wide = wide;
      await settingsFromTheFoot();
      await rail("Safety and permissions");
      await talkOpened("Safety and permissions");
      const whole = panel().querySelector("[data-phone-talk]") !== null;
      cleanup();
      return whole;
    };
    expect([
      await opened(1024, heldScreens("tablet", "one")),
      await opened(390, heldScreens("phone", "one")),
    ]).toEqual([false, true]);
  });

  test("reading a Safety reply on the phone only uses calls available through the relay", async () => {
    const { scroll, clock, client } = pageAs(
      keptGardensIn(fixture()),
      AT_THE_DOOR,
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const sheet = await talkOpened("Safety and permissions");
    await act(async () => {
      client.tell({
        kind: "stand",
        epoch: "safety",
        n: 1,
        page: {
          rows: [
            {
              n: 0,
              at: "2026-11-11T10:50:00Z",
              row: {
                kind: "agent",
                words: "I can review the changes.",
                ended: { kind: "whole" },
              },
            },
          ],
          older: null,
          newer: null,
        },
        open: [],
        queued: [],
      });
    });
    await within(sheet).findByText("I can review the changes.");
    await act(async () => clock.advance(GATHER_MS));
    expect(client.calls.filter((call) => !PHONE_CALLS.has(call.name))).toEqual(
      [],
    );
  });

  test("with Home's machine not heard, the phone shows This phone and Safety, says once that Home's settings are as last heard, and no error", async () => {
    pageAs(fromDevboxFixture(), AT_THE_DOOR, IPHONE, null);
    await settingsFromTheFoot();
    const heard = await waitFor(() => {
      const found = panel().querySelector("[data-heard]");
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      railWords(),
      heard.textContent,
      within(panel()).queryAllByRole("alert").length,
    ]).toEqual([
      ["This phone", "Safety and permissions"],
      "Home's settings as last heard 5m ago.",
      0,
    ]);
  });
});

describe("the sidebar's Settings press", () => {
  const settings = () =>
    within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole(
      "button",
      { name: "Settings" },
    );

  for (const [name, reach] of [
    ["desktop", WINDOW_REACH],
    ["phone", IPHONE],
  ] as const)
    test(`the ${name} press carries no Safety mark while Home reviews each call with no reviewer chosen`, async () => {
      pageAs(
        fixture(),
        {
          ...AT_THE_DOOR,
          "settings.list": () =>
            answered([GATE, RULES, DECISIONS, TOKEN, ...HOME_RUNS]),
          "tendy.options": () => providerReply({ entries: [] }),
        },
        reach,
        null,
      );
      await settingsFromTheFoot();
      if (name === "desktop") await rail("Safety and permissions");
      await waitFor(() =>
        expect(
          section("Safety and permissions").querySelector(
            "[data-reviewer-missing]",
          ),
        ).not.toBeNull(),
      );
      expect([
        settings().getAttribute("aria-description"),
        settings().querySelector("[data-warning]"),
        settings().textContent?.includes("Safety off"),
      ]).toEqual([null, null, false]);
    });
});

const DELIVERED = { kind: "done", done: { delivered: true } } as const;

const NEVER_STARTED: TendyHosting = {
  displayName: "Settings",
  alive: false,
  role: RoleId.spelled("settings-keeper"),
  worktree: false,
  pinned: null,

  steps: [],
  facts: [],
  limit: null,
  usage: [],
  runsOn: null,
  programs: [],
  can: { steer: false, compact: false },
  commands: [],
  widgets: [],
  continues: false,
};

const saidTo = (tendy: TendyId) => ({
  tendy,
  words: "use Opus to review",
  id: "id-1",
  goes: "now",
  files: [],
  pointed: [],
});

const inCorner = (): Promise<string> =>
  waitFor(() => {
    const seated = panel().querySelector<HTMLElement>("[data-tendy-press]");
    expect(seated).not.toBeNull();
    return seated!
      .getAttribute("aria-label")!
      .replace(/^Say something to |^Fold |'s bubble$/g, "");
  });

const noCorner = (): Element | null =>
  panel().querySelector("[data-tendy-corner]");

const messageIn = (talk: HTMLElement): Promise<HTMLTextAreaElement> =>
  within(talk).findByRole("textbox", {
    name: "Message",
  }) as Promise<HTMLTextAreaElement>;

const sent = async (talk: HTMLElement, words: string): Promise<void> => {
  const box = await messageIn(talk);
  await act(async () => {
    fireEvent.change(box, { target: { value: words } });
    fireEvent.click(within(talk).getByRole("button", { name: "Send" }));
  });
};

const talkOpened = async (name: string): Promise<HTMLElement> => {
  expect(await inCorner()).toBe(name);
  const open = page().queryByRole("dialog", { name: `Talking to ${name}` });
  if (open !== null) return open;
  await press(
    within(panel()).getByRole("button", { name: `Say something to ${name}` }),
  );
  return page().findByRole("dialog", { name: `Talking to ${name}` });
};

const PROPOSAL = CallId.spelled("ask-safety-proposal");

const GATE_PROPOSED: ProposedRow = {
  kind: "setting",
  id: SettingId.spelled("gate.safety"),
  value: "yolo",
  now: "Reviews each call",
  says: null,
};

const SOUND_PROPOSED: ProposedRow = {
  kind: "setting",
  id: SettingId.spelled("agents.sound"),
  value: true,
  now: "Off",
  says: { label: "Sound", to: "On", effect: null, critical: null },
};

const SAVE_TYPED = {
  ask: PROPOSAL,
  version: 1,
  replies: [{ kind: "picked", labels: ["Save"], words: GATE_WORDS }],
} as const;

const proposedBy = (from: TendyId): Call => proposalOf(from, [GATE_PROPOSED]);

const proposalOf = (from: TendyId, rows: readonly ProposedRow[]): Call => ({
  id: PROPOSAL,
  from,
  askedBy: "proposal",
  key: "proposals",
  version: 1,
  changes: [],
  context: "",
  wants: {
    kind: "answer",
    questions: [
      {
        question:
          "Change 1 setting in Home\nSafety: Reviews each call → Lets every call through",
        options: [
          {
            label: "Save",
            consequence: "Each is written as its row stands.",
            lean: false,
            whole: null,
          },
          {
            label: "Drop",
            consequence: "Nothing is written.",
            lean: false,
            whole: null,
          },
        ],
        several: false,
        ownWords: "each option",
        settings: {
          kind: "garden",
          garden: JUNIPER,
          rows,
        },
      },
    ],
    wait: { kind: "nothing" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-11-12T10:50:00Z",
  },
  raisedAt: "2026-11-11T10:50:00Z",
});

const SENDS_TO_A_TENDY = [
  "tendies.say",
  "tendies.steer",
  "tendies.continue",
  "tendies.resume",
  "tendies.start",
  "tendies.startOver",
  "tendies.told",
];

describe("Settings with the Tendy that keeps each job in the garden's corner", () => {
  test("with each job in view the Tendy in the corner is that job's own, and a send from its bubble reaches it; while a search is under way it is the Settings garden's own Tendy", async () => {
    const { callsTo } = pageOn(keptGardensIn(fixture()), {
      ...SETTINGS,
      "tendies.say": () => answered(DELIVERED),
    });
    await settingsFromTheFoot();
    const beside: string[] = [];
    for (const name of JOB_TOPICS) {
      await rail(name);
      beside.push(await inCorner());
    }
    await rail("Machines");
    await sent(await talkOpened("Machines"), "use Opus to review");
    await waitFor(() =>
      expect(callsTo("tendies.say")).toEqual([saidTo(JOB_KEEPERS.machines)]),
    );
    await searched("safety");
    expect([beside, await inCorner()]).toEqual([JOB_NAMES, "Settings"]);
  });

  test("a toolkit's job with a garden kept for it but no setting listed yet still has its entry down the side, a section that says it has no settings yet, and its own Tendy beside it", async () => {
    pageOn(
      keptJobsOn(fixture(), fixture().tendies[0]!.machine, [
        { id: POTS_KEEPER, job: POTS.id, name: POTS.name },
      ]),
      SETTINGS,
    );
    await settingsFromTheFoot();
    await waitFor(() => expect(railWords()).toContain(POTS.name));
    await rail(POTS.name);
    expect([
      within(job(POTS.id)).getByRole("status").textContent,
      (await talkOpened(POTS.name)).getAttribute("aria-label"),
    ]).toEqual([
      `${POTS.name} has no settings yet.`,
      `Talking to ${POTS.name}`,
    ]);
  });

  test("a toolkit's job draws a section of its own with its settings and its own Tendy beside them, though no code of the app names that job", async () => {
    const { callsTo } = pageOn(
      keptJobsOn(fixture(), fixture().tendies[0]!.machine, [
        { id: POTS_KEEPER, job: POTS.id, name: POTS.name },
      ]),
      { ...WITH_POTS, "tendies.say": () => answered(DELIVERED) },
    );
    await settingsFromTheFoot();
    await waitFor(() => expect(railWords()).toContain(POTS.name));
    await rail(POTS.name);
    await sent(await talkOpened(POTS.name), "use Opus to review");
    await waitFor(() =>
      expect(callsTo("tendies.say")).toEqual([saidTo(POTS_KEEPER)]),
    );
    expect([
      within(job(POTS.id)).getByRole("heading", { level: 2 }).textContent,
      rowsIn(job(POTS.id)),
      railButton(POTS.name)
        .querySelector("[data-glyph]")
        ?.getAttribute("data-glyph"),
    ]).toEqual([POTS.name, ["pots.water"], "package"]);
  });

  test("the Settings garden's own Tendy has the first entry down the side, named Settings: current at the top of the page with that Tendy beside the rows, marked while it waits on you, and pressed again after another job it goes back to the top", async () => {
    const data = keptGardensIn(fixture());
    const { scroll } = pageOn(
      { ...data, asks: [proposedBy(SETTINGS_KEEPER), ...data.asks] },
      SETTINGS,
    );
    await settingsFromTheFoot();
    const current = (): string | null =>
      panel().querySelector(
        'nav[aria-label="Settings sections"] [aria-current]',
      )?.textContent ?? null;
    const atTop = [
      railWords(),
      current(),
      (await talkOpened("Settings")).getAttribute("aria-label"),
      railButton("Overview").getAttribute("aria-description"),
      glyphed(railButton("Overview")),
    ];
    await rail("Machines");
    await talkOpened("Machines");
    scroll.revealed.splice(0);
    await rail("Overview");
    expect([
      atTop,
      current(),
      scroll.revealed.map((one) =>
        one.element.hasAttribute("data-settings-top"),
      ),
      (await talkOpened("Settings")).getAttribute("aria-label"),
    ]).toEqual([
      [
        ["Overview", ...TOPICS],
        "Overview",
        "Talking to Settings",
        "waits on you",
        ["Overview", true],
      ],
      "Overview",
      [],
      "Talking to Settings",
    ]);
  });

  test("Settings opens with its Tendy folded in the corner, one press opens it, and the one bubble stays folded or open as the job in view changes, on that job's Tendy", async () => {
    pageOn(keptGardensIn(fixture()), SETTINGS);
    await settingsFromTheFoot();
    const shown = (): string | null =>
      page()
        .queryAllByRole("dialog")
        .find((one) => one.hasAttribute("data-bubble"))
        ?.getAttribute("aria-label") ?? null;
    const atOpen = [await inCorner(), shown()];
    await rail("Safety and permissions");
    const foldedOn = [await inCorner(), shown()];
    await talkOpened("Safety and permissions");
    await rail("Garden settings");
    const openOn = [await inCorner(), shown()];
    await press(
      within(
        page().getByRole("dialog", { name: "Talking to Garden settings" }),
      ).getByRole("button", { name: "Fold Garden settings's bubble" }),
    );
    await rail("Machines");
    expect([atOpen, foldedOn, openOn, [await inCorner(), shown()]]).toEqual([
      ["Settings", null],
      ["Safety and permissions", null],
      ["Garden settings", "Talking to Garden settings"],
      ["Machines", null],
    ]);
  });

  test("with the bubble open where the pane has room for the rows beside it, down to an iPad's width, the page lays its rows out left of the bubble, and where it has not the bubble lies over the page", async () => {
    const room = async (wide: number) => {
      const { scroll } = pageOn(keptGardensIn(fixture()), SETTINGS);
      scroll.wide = wide;
      await settingsFromTheFoot();
      await rail("Safety and permissions");
      const bubble = await talkOpened("Safety and permissions");
      const held =
        panel().querySelector<HTMLElement>("[data-settings]")!.parentElement!;
      const made = [
        held.style.paddingRight,
        `${Number.parseInt(bubble.style.width, 10) + 16}px`,
      ];
      cleanup();
      return made;
    };
    const [wide, wideBubble] = await room(1440);
    const [tablet, tabletBubble] = await room(744);
    const [narrow] = await room(600);
    expect([wide, tablet, narrow]).toEqual([wideBubble, tabletBubble, ""]);
  });

  test("in a pane too narrow for the bubble's side, the rows end above a bubble that holds only the message field, and stay where they are behind one that covers the pane", async () => {
    const { scroll } = pageOn(keptGardensIn(fixture()), SETTINGS);
    scroll.wide = 600;
    scroll.tall = 900;
    scroll.sizeOf = (element) =>
      element.matches("[data-bubble]") ? { width: 568, height: 176 } : null;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const strip = () =>
      panel()
        .querySelector<HTMLElement>("[data-by-topic]")!
        .parentElement!.style.getPropertyValue("--tendy-strip");
    const bubble = within(await talkOpened("Safety and permissions"));
    const covering = strip();
    await press(bubble.getByRole("button", { name: "Make it smaller" }));
    expect([covering, strip()]).toEqual(["72px", "264px"]);
  });

  test("the rows end above the Tendy at rest, keep that strip free when it arrives, and leave none where no Tendy stands or its bubble is beside them", async () => {
    const { client } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const strip = () =>
      panel()
        .querySelector<HTMLElement>("[data-by-topic]")!
        .parentElement!.style.getPropertyValue("--tendy-strip");
    const without = strip();
    await act(async () => client.show(keptGardensIn(fixture())));
    expect(await inCorner()).toBe("Safety and permissions");
    const resting = strip();
    cleanup();
    const { scroll } = pageOn(keptGardensIn(fixture()), SETTINGS);
    scroll.wide = 1440;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    await talkOpened("Safety and permissions");
    expect([without, resting, strip()]).toEqual(["", "72px", ""]);
  });

  test("with no Settings garden of its own, the page draws no Settings entry down the side", async () => {
    const data = keptGardensIn(fixture());
    pageOn(
      {
        ...data,
        tendies: data.tendies.filter((one) => one.kept.kind !== "settings"),
      },
      SETTINGS,
    );
    await settingsFromTheFoot();
    expect(railWords()).toEqual(TOPICS);
  });

  test("a draft typed to one job's Tendy is still there after going to another job's Tendy and back", async () => {
    pageOn(keptGardensIn(fixture()), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    fireEvent.change(
      await messageIn(await talkOpened("Safety and permissions")),
      {
        target: { value: "only reviewed calls at night" },
      },
    );
    await rail("Garden settings");
    const elsewhere = (await messageIn(await talkOpened("Garden settings")))
      .value;
    await rail("Safety and permissions");
    expect([
      elsewhere,
      (await messageIn(await talkOpened("Safety and permissions"))).value,
    ]).toEqual(["", "only reviewed calls at night"]);
  });

  test("a question from a job's Tendy marks that job alone down the side and waits at the head of that job's section; one from the Settings garden's own Tendy marks the Settings entry and waits at the top of the page", async () => {
    const data = keptGardensIn(fixture());
    const marked = (): readonly string[] =>
      within(
        within(panel()).getByRole("navigation", { name: "Settings sections" }),
      )
        .getAllByRole("button")
        .filter(
          (one) => one.getAttribute("aria-description") === "waits on you",
        )
        .map((one) => one.textContent!);
    pageOn(
      { ...data, asks: [proposedBy(SETTINGS_KEEPER), ...data.asks] },
      SETTINGS,
    );
    await settingsFromTheFoot();
    const fromSettings = marked();
    const atTop = await waitFor(() => {
      const waiting = panel().querySelector(
        "[data-settings-measure] [data-asks]",
      );
      expect(waiting).not.toBeNull();
      return waiting as HTMLElement;
    });
    const topSaves = within(atTop).getAllByRole("button", {
      name: "Save",
    }).length;
    cleanup();
    pageOn(
      { ...data, asks: [proposedBy(JOB_KEEPERS.machines), ...data.asks] },
      SETTINGS,
    );
    await settingsFromTheFoot();
    const fromMachines = marked();
    await rail("Machines");
    const atMachines = await within(job("machines")).findAllByRole("button", {
      name: "Save",
    });
    expect([
      fromSettings,
      topSaves,
      fromMachines,
      atMachines.length,
      within(panel()).getAllByRole("button", { name: "Save" }).length,
      job("machines").querySelector(":scope > [data-asks]") !== null,
    ]).toEqual([["Overview"], 1, ["Machines"], 1, 1, true]);
  });

  test("a new proposal from the Tendy in Settings' corner shows no notice in the window while Settings is in front, as a garden in view shows none, and shows one once another tab is", async () => {
    const data = keptGardensIn(fixture());
    let focused = true;
    const notes: string[] = [];
    const { client } = pageAs(data, SETTINGS, WINDOW_REACH, null, {
      kind: "main",
      focus: { focused: () => focused },
      notifier: { notify: async (note) => void notes.push(note.title) },
      pairing: { notify: async () => {} },
    });
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    expect(await inCorner()).toBe("Safety and permissions");
    const ask = proposedBy(SAFETY_KEEPER);
    const show = (questions: readonly Call[]) =>
      act(async () =>
        client.show({ ...data, asks: [...questions, ...data.asks] }),
      );
    const notice = () => document.querySelector("[data-ask-notice]") !== null;
    await show([ask]);
    await within(job("safety")).findByRole("button", { name: "Save" });
    const inFront = notice();
    focused = false;
    await show([{ ...ask, id: CallId.spelled("ask-second-proposal") }]);
    const away = [notice(), [...notes]];
    focused = true;
    await press(
      document.querySelector<HTMLElement>('[role="tab"][data-tab-id="home"]')!,
    );
    await show([{ ...ask, id: CallId.spelled("ask-third-proposal") }]);
    expect([inFront, away, notice()]).toEqual([
      false,
      [false, ["Safety and permissions"]],
      true,
    ]);
  });

  test("Save on a set Safety's Tendy proposes that has Home let every call through, drawn at the head of Safety's section, takes typed words", async () => {
    const data = keptGardensIn(fixture());
    pageOn(
      { ...data, asks: [proposedBy(SAFETY_KEEPER), ...data.asks] },
      {
        ...SETTINGS,
        "settings.list": () =>
          answered([
            { ...GATE, critical: { why: GATE_WHY, runs: "never" } },
            ...HOME_RUNS,
          ]),
      },
    );
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const save = await within(job("safety")).findByRole("button", {
      name: "Save",
    });
    await waitFor(() =>
      expect(
        job("safety").querySelector(
          '[data-held-row="gate.safety"] [data-setting]',
        ),
      ).not.toBeNull(),
    );
    await press(save);
    expect(changeIn(await openingHome()).hasAttribute("disabled")).toBe(true);
  });

  test("clearing the Safety warning keeps its heading in view above the rows", async () => {
    let gateHolds = GATE.setting.value;
    const { scroll } = pageOn(keptGardensIn(fixture()), {
      ...SETTINGS,
      "settings.list": () =>
        answered([
          {
            ...GATE,
            chosen: true,
            setting: { ...GATE.setting, value: gateHolds },
          },
          ...HOME_RUNS,
        ]),
      "settings.change": () => {
        gateHolds = "yolo";
        return answered({ kind: "done", done: { changed: true } });
      },
      "tendy.options": () => providerReply({ entries: [] }),
    });
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    await waitFor(() =>
      expect(
        section("Safety and permissions").querySelector(
          "[data-reviewer-missing]",
        ),
      ).not.toBeNull(),
    );
    const page = panel().querySelector<HTMLElement>("[data-settings]")!;
    scroll.top = 300;
    scroll.foot = 1200;
    scroll.placeOf = () => ({ width: 360, height: 30 });
    scroll.boxOf = (element) => ({
      x: 0,
      y:
        element.dataset["settingsSection"] === "safety"
          ? 324
          : element.dataset["setting"] === "gate.safety"
            ? 354 + (page.querySelector("[data-reviewer-missing]") ? 105 : 0)
            : 0,
      width: 360,
      height: 30,
    });
    fireEvent.scroll(page);
    const gate = within(row("gate.safety")).getByRole("radio", {
      name: "Lets every call through",
    });
    fireEvent.pointerDown(gate);
    await press(gate);
    await letThrough(await openingHome());
    expect(
      section("Safety and permissions").querySelector(
        "[data-reviewer-missing]",
      ),
    ).toBeNull();
    act(() => scroll.resize());
    expect(scroll.top).toBe(300);
  });

  test("a set of settings Safety's Tendy proposes is drawn once, at the head of Safety's section, with Save and Drop, Safety down the side is marked as waiting on you, Save sends the set, and the mark goes once it is answered", async () => {
    const data = keptGardensIn(fixture());
    const { callsTo, client } = pageOn(
      { ...data, asks: [proposedBy(SAFETY_KEEPER), ...data.asks] },
      {
        ...SETTINGS,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
      },
    );
    await settingsFromTheFoot();
    const marked = within(
      within(panel()).getByRole("navigation", { name: "Settings sections" }),
    )
      .getAllByRole("button")
      .map((one) => [one.textContent, one.getAttribute("aria-description")]);
    await rail("Safety and permissions");
    expect(await inCorner()).toBe("Safety and permissions");
    const safety = job("safety");
    const save = await within(safety).findByRole("button", { name: "Save" });
    const drop = within(safety).getByRole("button", { name: "Drop" });
    const named = within(panel()).getAllByText(
      "Change 1 setting in Home",
    ).length;
    await press(save);
    await letThrough(await openingHome());
    await waitFor(() => expect(callsTo("asks.answer")).toEqual([SAVE_TYPED]));
    await act(async () => client.show(data));
    expect([
      marked.filter(([, told]) => told !== null),
      marked.length > 1,
      drop.textContent,
      named,
      railButton("Safety and permissions").getAttribute("aria-description"),
    ]).toEqual([
      [["Safety and permissions", "waits on you"]],
      true,
      "Drop",
      1,
      null,
    ]);
  });

  test("the Tendy in the corner opens its bubble with focus in its composer, and folding it or Escape gives focus back to its face", async () => {
    pageOn(keptGardensIn(fixture()), {
      ...SETTINGS,
      "tendies.hosting": () => answered(NEVER_STARTED),
      "palette.history": () => answered(paletteHistoryOf([])),
    });
    await settingsFromTheFoot();
    const talkPress = (): HTMLElement =>
      within(panel()).getByRole("button", {
        name: "Say something to Settings",
      });
    const folded = [
      talkPress().querySelector("[data-sprite]") !== null,
      railWords()[0],
    ];
    const opened = await talkOpened("Settings");
    const intoComposer = document.activeElement === (await messageIn(opened));
    await press(
      within(opened).getByRole("button", {
        name: "Fold Settings's bubble",
      }),
    );
    const putAway = [
      page().queryByRole("dialog", { name: "Talking to Settings" }),
      document.activeElement === talkPress(),
    ];
    const again = await talkOpened("Settings");
    await act(async () => void fireEvent.keyDown(again, { key: "Escape" }));
    expect([
      folded,
      intoComposer,
      putAway,
      page().queryByRole("dialog", { name: "Talking to Settings" }),
      document.activeElement === talkPress(),
    ]).toEqual([[true, "Overview"], true, [null, true], null, true]);
  });

  test("with no garden Tend keeps for Settings in the data the page draws every job's rows, with no Tendy in the corner and no press to one", async () => {
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("programs")).toBeDefined());
    await rail("Safety and permissions");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    expect([
      headings(),
      rowsIn(job("models")).length > 0,
      rowsIn(job("safety")),
      noCorner(),
      within(panel()).queryByRole("button", { name: /^Say something to/ }),
      within(panel()).queryByRole("textbox", { name: "Message" }),
    ]).toEqual([
      ["Programs and models", "Safety and permissions"],
      true,
      ["gate.safety", "safety-rules.decisions"],
      null,
      null,
      null,
    ]);
  });

  test("opening Settings and pressing its rows writes them and sends nothing to any Tendy, with the Tendy in the corner drawn", async () => {
    const { client, callsTo } = pageOn(keptGardensIn(fixture()), SETTINGS);
    await settingsFromTheFoot();
    const drawn = (await messageIn(await talkOpened("Settings"))) !== null;
    await rail("Safety and permissions");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letThrough(await openingHome());
    await rail("Safety and permissions");
    await talkOpened("Safety and permissions");
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [GATE_OPENED],
        },
      ]),
    );
    expect([
      drawn,
      client.calls.filter((call) => SENDS_TO_A_TENDY.includes(call.name)),
    ]).toEqual([true, []]);
  });

  test("a SettingsPage a Tendy draws on its own board seats no Tendy of Settings and no press to one, though Tend keeps gardens for Settings", async () => {
    pageOn(
      describedAs(
        keptGardensIn(fixture()),
        MOSS,
        lines(
          'root = Stack("stack", [SettingsPage([secrets, safety])])',
          'secrets = JobSection("gardens")',
          'safety = JobSection("safety")',
        ),
      ),
      SETTINGS,
    );
    await press(
      await waitFor(() =>
        within(page().getByRole("tree", { name: "Gardens" })).getByRole(
          "treeitem",
          { name: /^Moss/ },
        ),
      ),
    );
    const board = await page().findByRole("tabpanel", { name: "Moss" });
    await within(board).findByRole("navigation", { name: "Settings sections" });
    expect([
      within(board).queryByRole("dialog", {
        name: /^Talking to (Settings|Safety)$/,
      }),
      within(board).queryByRole("button", {
        name: /^Say something to (Settings|Safety)$/,
      }),
    ]).toEqual([null, null]);
  });

  test("kept gardens arriving while Settings is open and scrolled keep where the page is, and the search field's words and focus", async () => {
    const { client } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    const scrolled = panel().querySelector<HTMLElement>("[data-settings]")!;
    scrolled.scrollTop = 400;
    const search = within(panel()).getByRole("searchbox", {
      name: "Search settings",
    }) as HTMLInputElement;
    search.focus();
    fireEvent.change(search, { target: { value: "safety" } });
    await act(async () => client.show(keptGardensIn(fixture())));
    expect(await inCorner()).toBe("Settings");
    const now = within(panel()).getByRole("searchbox", {
      name: "Search settings",
    }) as HTMLInputElement;
    expect([
      panel().querySelector<HTMLElement>("[data-settings]")!.scrollTop,
      now.value,
      document.activeElement === now,
    ]).toEqual([400, "safety", true]);
  });

  test("scroll alone cannot change the keeper, and selecting Safety seats its own keeper without opening a conversation", async () => {
    const { scroll, clock, callsTo } = pageOn(
      keptGardensIn(fixture()),
      SETTINGS,
    );
    await settingsFromTheFoot();
    expect(await inCorner()).toBe("Settings");
    const TOPS: Readonly<Record<string, number>> = {
      models: 0,
      safety: 600,
      pullRequests: 800,
      gardens: 1000,
      machines: 1600,
      look: 2800,
    };
    scroll.boxOf = (element) => ({
      x: 0,
      y: TOPS[element.getAttribute("data-settings-section") ?? ""] ?? 0,
      width: 0,
      height: 0,
    });
    scroll.foot = 2600;
    const scrolled = panel().querySelector<HTMLElement>("[data-settings]")!;
    fireEvent.wheel(scrolled);
    for (const top of [620, 820, 620, 820, 620])
      await act(async () => {
        scroll.top = top;
        fireEvent.scroll(scrolled);
      });
    const before = await inCorner();
    await act(async () => clock.advance(1000));
    expect(await inCorner()).toBe("Settings");
    await rail("Safety and permissions");
    const after = await inCorner();
    const read = (tendy: TendyId): number =>
      callsTo("tendies.draft").filter(
        (input) => (input as { readonly tendy: TendyId }).tendy === tendy,
      ).length;
    expect([before, after, read(SETTINGS_KEEPER), read(SAFETY_KEEPER)]).toEqual(
      ["Settings", "Safety and permissions", 0, 0],
    );
  });

  test("a message sent to Safety's Tendy reaches it although the job in view changed before the daemon answered", async () => {
    const { client, callsTo } = pageOn(keptGardensIn(fixture()), {
      ...SETTINGS,
      "tendies.say": () => answered(DELIVERED),
    });
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const release = client.holds();
    await sent(
      await talkOpened("Safety and permissions"),
      "use Opus to review",
    );
    await rail("Garden settings");
    await talkOpened("Garden settings");
    await act(async () => release());
    await waitFor(() =>
      expect(callsTo("tendies.say")).toEqual([saidTo(SAFETY_KEEPER)]),
    );
  });

  test("gardens kept for Settings only on a machine that does not hold Home seat no Tendy in the corner", async () => {
    pageOn(keptGardensOn(fixture(), "devbox"), SETTINGS);
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    await waitFor(() => expect(row("gate.safety")).toBeDefined());
    expect([
      noCorner(),
      within(panel()).queryByRole("button", { name: /^Say something to/ }),
    ]).toEqual([null, null]);
  });
});

describe("a notification from a Settings keeper on the phone", () => {
  const notify = (tendy: TendyId, width: number) => {
    const data = keptGardensIn(fixture());
    const parented = {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === tendy && one.helping !== null
          ? { ...one, parent: SAFETY_KEEPER }
          : one,
      ),
    };
    let event: { readonly kind: "question"; readonly tendy: TendyId } | null =
      null;
    let changed = () => {};
    const { scroll, callsTo } = pageAs(
      { ...parented, asks: [proposedBy(tendy)] },
      AT_THE_DOOR,
      {
        ...NATIVE_IPHONE,
        arrivals: {
          next: () => event,
          taken: () => {
            event = null;
          },
          watch: (fn) => {
            changed = fn;
            return () => {
              changed = () => {};
            };
          },
        },
      },
      null,
    );
    scroll.wide = width;
    return {
      callsTo,
      tap: () =>
        act(async () => {
          event = { kind: "question", tendy };
          changed();
        }),
    };
  };
  test("a helper's question opens Settings at Safety with its keeper's bubble open, the proposal on the page at Safety's head, and marks Safety alone", async () => {
    const helper = fixture().tendies.find((one) => one.helping !== null)!;
    const { tap } = notify(helper.id, 820);
    await tap();
    const sheet = await page().findByRole("dialog", {
      name: "Talking to Safety and permissions",
    });
    expect(document.activeElement === (await messageIn(sheet))).toBe(true);
    expect(
      await within(job("safety")).findByRole("button", { name: "Save" }),
    ).toBeDefined();
    await press(
      within(sheet).getByRole("button", {
        name: "Fold Safety and permissions's bubble",
      }),
    );
    const nav = within(panel()).getByRole("navigation", {
      name: "Settings sections",
    });
    expect(
      [...nav.querySelectorAll('[aria-description="waits on you"]')].map(
        (one) => one.textContent,
      ),
    ).toEqual(["Safety and permissions"]);
  });

  test("a general Settings notification explains where to open it without exposing the conversation", async () => {
    const { tap, callsTo } = notify(SETTINGS_KEEPER, 390);
    await tap();
    expect(
      await page().findByText(
        "Open Settings on your computer to see this message.",
      ),
    ).toBeDefined();
    expect(page().queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(callsTo("tendies.draft")).not.toContainEqual({
      tendy: SETTINGS_KEEPER,
    });
  });
  test("a Safety notification opens its keeper's bubble over the page holding the waiting proposal, as a garden's does, and opens it again after it is folded", async () => {
    const { tap, callsTo } = notify(SAFETY_KEEPER, 390);
    for (let i = 0; i < 2; i++) {
      await tap();
      const sheet = await page().findByRole("dialog", {
        name: "Talking to Safety and permissions",
      });
      expect(
        await within(sheet).findByText("Change 1 setting in Home"),
      ).toBeDefined();
      await press(
        within(sheet).getByRole("button", {
          name: "Fold Safety and permissions's bubble",
        }),
      );
      await waitFor(() =>
        expect(
          page().queryByRole("dialog", {
            name: "Talking to Safety and permissions",
          }),
        ).toBeNull(),
      );
    }
    expect(callsTo("asks.answer")).toEqual([]);
  });
});

const CRITICAL_GATE: Script = {
  ...SETTINGS,
  "settings.list": () =>
    answered([
      { ...SAFETY, critical: { why: GATE_WHY, runs: "never" } },
      DECISIONS,
      TOKEN,
      ...HOME_RUNS,
    ]),
};

const answeredWith = (answers: Script): Script => ({
  ...answers,
  "asks.answer": (input) =>
    answered({
      ask: input.ask,
      by: "person",
      at: "2026-11-11T11:00:00.000Z",
      replies: input.replies,
    }),
});

const lettered = async (card: HTMLElement): Promise<void> => {
  await act(async () => void fireEvent.keyDown(card, { key: "a" }));
  await act(async () => void fireEvent.keyDown(card, { key: "Enter" }));
};

const optionIn = (card: HTMLElement, label: string): HTMLElement =>
  within(card).getByRole("radio", { name: label });

describe("Save on a held set of settings asks first wherever it is answered", () => {
  const homeAsks = (answers: Script, row: ProposedRow = GATE_PROPOSED) => {
    const data = fixture();
    const opened = pageOn(
      { ...data, asks: [proposalOf(JUNIPER, [row]), ...data.asks] },
      answeredWith(answers),
    );
    opened.scroll.wide = 500;
    act(() => opened.scroll.resize());
    return opened;
  };

  const askIn = async (): Promise<HTMLElement> =>
    waitFor(() => {
      const card = document.querySelector<HTMLElement>(
        `[data-bubble] [data-ask="${PROPOSAL}"]`,
      );
      expect(card).not.toBeNull();
      return card!;
    });

  test("on the phone, Save picked in a keeper's open bubble asks first, sends nothing before the cover's own press, and Cancel sends nothing", async () => {
    const { scroll, callsTo } = pageAs(
      keptGardensIn({
        ...fixture(),
        asks: [proposedBy(SAFETY_KEEPER), ...fixture().asks],
      }),
      answeredWith(AT_THE_DOOR),
      IPHONE,
      null,
    );
    scroll.wide = 390;
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const sheet = await talkOpened("Safety and permissions");
    await press(optionIn(sheet, "Save"));
    const cover = await page().findByRole("alertdialog");
    const asked = [cover.getAttribute("aria-label"), callsTo("asks.answer")];
    await press(within(cover).getByRole("button", { name: "Cancel" }));
    expect([
      asked,
      page().queryByRole("alertdialog"),
      callsTo("asks.answer"),
    ]).toEqual([["Let every call through in Home?", []], null, []]);
  });

  test("in a garden on the computer, Save picked on the conversation's ask card asks first by its press and by its letter and Enter, and only the cover's own press sends it", async () => {
    const { callsTo } = homeAsks(CRITICAL_GATE);
    await bubbleOpened();
    const card = await askIn();
    await press(optionIn(card, "Save"));
    const pressed = [
      (await page().findByRole("alertdialog")).getAttribute("aria-label"),
      callsTo("asks.answer"),
    ];
    await press(
      within(page().getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    const cancelled = callsTo("asks.answer");
    await lettered(card);
    const byLetter = [
      (await page().findByRole("alertdialog")).getAttribute("aria-label"),
      callsTo("asks.answer"),
    ];
    await letThrough(await openingHome());
    await waitFor(() => expect(callsTo("asks.answer")).toHaveLength(1));
    expect([pressed, cancelled, byLetter, callsTo("asks.answer")]).toEqual([
      ["Let every call through in Home?", []],
      [],
      ["Let every call through in Home?", []],
      [SAVE_TYPED],
    ]);
  });

  test("a held set with nothing critical answers in one press from the conversation's ask card, by its press and by its letter and Enter, and Drop is one press", async () => {
    const sent = async (key: "press" | "letter" | "drop") => {
      const { callsTo } = homeAsks(SETTINGS, SOUND_PROPOSED);
      await bubbleOpened();
      const card = await askIn();
      if (key === "press") await press(optionIn(card, "Save"));
      if (key === "letter") await lettered(card);
      if (key === "drop") await press(optionIn(card, "Drop"));
      await waitFor(() => expect(callsTo("asks.answer")).toHaveLength(1));
      const said = [page().queryByRole("alertdialog"), callsTo("asks.answer")];
      cleanup();
      return said;
    };
    const one = (label: string) => [
      null,
      [
        {
          ask: PROPOSAL,
          version: 1,
          replies: [{ kind: "picked", labels: [label], words: "" }],
        },
      ],
    ];
    expect([
      await sent("press"),
      await sent("letter"),
      await sent("drop"),
    ]).toEqual([one("Save"), one("Save"), one("Drop")]);
  });

  test("Drop on a held set holding a critical setting is one press, with nothing asked", async () => {
    const { callsTo } = homeAsks(CRITICAL_GATE);
    await bubbleOpened();
    await press(optionIn(await askIn(), "Drop"));
    await waitFor(() => expect(callsTo("asks.answer")).toHaveLength(1));
    expect(page().queryByRole("alertdialog")).toBeNull();
  });
});

const LOUD = (loud: boolean): ListedSetting => ({
  ...declared(
    "agents.loud",
    "Agents",
    "machines",
    "Loud",
    { kind: "toggle" },
    loud,
  ),
  chosen: true,
  from: { kind: "machine" },
});

const NO_SERVERS: ListedSetting = {
  setting: {
    id: SettingId.spelled("mcpProxy.servers"),
    path: [],
    label: "MCP servers",
    control: MCP_PROXY_SERVERS_LIST,
    value: [],
  },
  heading: "Tend",
  job: tendJobListed("machines"),
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: null,
  default: [],
  items: [],
};

const WITH_MCP: Script = {
  ...SETTINGS,
  "settings.listHere": () => answered([NO_SERVERS]),
  "settings.changeHere": (choice) =>
    answered({ kind: "done", done: { written: choice.id } }),
  "mcpProxy.list": () => answered([]),
};

const loudOnDevbox = (): string | null =>
  panel()
    .querySelector(
      '[data-machine-group="devbox"] [data-setting="agents.loud"] [role="switch"]',
    )
    ?.getAttribute("aria-checked") ?? null;

const readingSettings = (): boolean =>
  /Reading [^.]*'s settings\./.test(panel().textContent ?? "");

const leaveSettings = async (): Promise<void> => {
  await press(
    document.querySelector<HTMLElement>('[role="tab"][data-tab-id="home"]')!,
  );
  await waitFor(() =>
    expect(page().queryByRole("tabpanel", { name: "Settings" })).toBeNull(),
  );
};

const serverForm = (): HTMLElement | null =>
  within(panel()).queryByRole("group", { name: "New MCP server" });

const typedIn = (form: HTMLElement, label: string, value: string) =>
  act(
    async () =>
      void fireEvent.change(within(form).getByLabelText(label), {
        target: { value },
      }),
  );

const valueOf = (form: HTMLElement, label: string): string =>
  (within(form).getByLabelText(label) as HTMLInputElement).value;

describe("Settings left for another tab and shown again", () => {
  test("a linked machine's settings are on screen at once as last read, with no line saying they are being read, and a changed value arrives when the read behind them answers", async () => {
    let loud = true;
    const { client } = pageOn(fixture(), {
      ...SETTINGS,
      "settings.listOn": () => answered([LOUD(loud)]),
    });
    await settingsFromTheFoot();
    await rail("Machines");
    await waitFor(() => expect(loudOnDevbox()).toBe("true"));
    await leaveSettings();
    loud = false;
    const release = client.holds();
    await settingsFromTheFoot();
    const atOnce = [loudOnDevbox(), readingSettings()];
    await act(async () => release());
    await waitFor(() => expect(loudOnDevbox()).toBe("false"));
    expect(atOnce).toEqual(["true", false]);
  });

  test("a linked machine whose settings cannot be read again keeps what was shown and says they could not be read again", async () => {
    let reads = 0;
    pageOn(fixture(), {
      ...SETTINGS,
      "settings.listOn": () =>
        ++reads === 1
          ? answered([LOUD(true)])
          : failed(503, "unreachable", "devbox did not answer"),
    });
    await settingsFromTheFoot();
    await rail("Machines");
    await waitFor(() => expect(loudOnDevbox()).toBe("true"));
    await leaveSettings();
    await settingsFromTheFoot();
    const again = await waitFor(() => {
      const found = within(panel()).getByText(/could not be read again/);
      return found.textContent;
    });
    expect([loudOnDevbox(), again?.includes("devbox did not answer")]).toEqual([
      "true",
      true,
    ]);
  });

  test("a listing never read in this window still says it is being read", async () => {
    const { client } = pageOn(fixture(), {
      ...SETTINGS,
      "settings.listOn": () => answered([LOUD(true)]),
    });
    await frameShown();
    const release = client.holds();
    await settingsFromTheFoot();
    const reading = readingSettings();
    await act(async () => release());
    expect(reading).toBe(true);
  });

  test("a half-filled MCP server form is open again with the same fields, and its client secret starts empty", async () => {
    pageOn(fixture(), WITH_MCP);
    await settingsFromTheFoot();
    await rail("MCP servers");
    await press(
      await waitFor(() =>
        within(panel()).getByRole("button", { name: "Add a server" }),
      ),
    );
    const form = serverForm()!;
    await typedIn(form, "Name", "notes");
    await typedIn(form, "Address", "https://notes.example/mcp");
    await press(
      within(form).getByRole("radio", { name: "With a given client" }),
    );
    await typedIn(serverForm()!, "Client id", "notes-client");
    await typedIn(serverForm()!, "Client secret", "not-a-real-secret");
    await leaveSettings();
    await settingsFromTheFoot();
    const back = await waitFor(() => {
      const found = serverForm();
      expect(found).not.toBeNull();
      return found!;
    });
    expect([
      valueOf(back, "Name"),
      valueOf(back, "Address"),
      within(back)
        .getByRole("radio", { name: "With a given client" })
        .getAttribute("aria-checked"),
      valueOf(back, "Client id"),
      valueOf(back, "Client secret"),
      document.body.innerHTML.includes("not-a-real-secret"),
    ]).toEqual([
      "notes",
      "https://notes.example/mcp",
      "true",
      "notes-client",
      "",
      false,
    ]);
  });

  test("an MCP server form cancelled, or saved, is not drawn again on return, and a new one starts empty", async () => {
    const { callsTo } = pageOn(fixture(), WITH_MCP);
    await settingsFromTheFoot();
    await rail("MCP servers");
    const add = (): Promise<void> =>
      waitFor(() =>
        within(panel()).getByRole("button", { name: "Add a server" }),
      ).then(press);
    await add();
    await typedIn(serverForm()!, "Name", "notes");
    await press(within(serverForm()!).getByRole("button", { name: "Cancel" }));
    await leaveSettings();
    await settingsFromTheFoot();
    const afterCancel = serverForm();
    await add();
    const fresh = valueOf(serverForm()!, "Name");
    await typedIn(serverForm()!, "Name", "notes");
    await typedIn(serverForm()!, "Address", "https://notes.example/mcp");
    await press(within(serverForm()!).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(callsTo("settings.changeHere")).toHaveLength(1));
    await leaveSettings();
    await settingsFromTheFoot();
    await waitFor(() =>
      within(panel()).getByRole("button", { name: "Add a server" }),
    );
    expect([afterCancel, fresh, serverForm()]).toEqual([null, "", null]);
  });
});

describe("Settings by topic", () => {
  test("provider limits search reaches Programs and models where usage can be retried", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    const search = within(panel()).getByRole("searchbox", {
      name: "Search settings",
    });
    fireEvent.change(search, { target: { value: "provider limits" } });
    const result = await within(
      panel().querySelector<HTMLElement>("[data-settings-measure]")!,
    ).findByRole("button", { name: /^Programs and models/ });
    expect(callsTo("accounts.list").length).toBeGreaterThan(0);
    await press(result);
    expect(
      within(panel()).getByRole("heading", { name: "Programs and models" }),
    ).toBeDefined();
  });

  test("a shortened setting describes its controls in Home and in a garden", async () => {
    const words =
      "Choose whether these beds get watered. This explanation belongs to the watering control wherever its garden is edited.";
    const watering: ListedSetting = {
      ...WATERING,
      setting: { ...WATERING.setting, label: words },
    };
    pageOn(fixture(), {
      ...WITH_POTS,
      "settings.list": () => answered([watering, ...HOME_RUNS]),
      "tendies.settings": () => answered([watering]),
    });
    await settingsFromTheFoot();
    await rail("Pots and beds");
    const name = "Choose whether these beds get watered";
    const home = await within(panel()).findByRole("switch", { name });
    expect(home.getAttribute("aria-description")).toBe(words);
    await chooseOption(
      within(panel()).getByRole("combobox", { name: "Garden" }),
      "Moss",
    );
    const garden = await within(panel()).findByRole("combobox", { name });
    expect(garden.getAttribute("aria-description")).toBe(words);
  });

  test("a growing topic keeps the row being read at the same position", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("models.defaults")).toBeDefined());
    const pane = panel().querySelector<HTMLElement>("[data-settings-measure]")!;
    const anchor = row("models.defaults");
    let above = 280;
    scroll.top = 300;
    scroll.placeOf = () => ({ width: 300, height: 100 });
    scroll.boxOf = (element) => ({
      x: 0,
      y: element === anchor ? above : 0,
      width: 300,
      height: element === anchor ? 100 : 0,
    });
    fireEvent.scroll(pane);
    above += 70;
    act(() => scroll.resize());
    expect(scroll.moved.at(-1)).toBe(370);
    scroll.top = 0;
    fireEvent.scroll(pane);
    scroll.moved.splice(0);
    above += 70;
    act(() => scroll.resize());
    expect(scroll.moved).toEqual([]);
  });

  test("explanations reach numeric, choice, time and folder controls", async () => {
    const controls: readonly Control[] = [
      { kind: "count", least: 0, most: 10 },
      { kind: "duration", least: 0 },
      {
        kind: "select",
        options: [
          { value: "one", words: "One" },
          { value: "two", words: "Two" },
        ],
      },
      { kind: "role", none: null },
      { kind: "moment" },
      { kind: "folder" },
    ];
    const items = controls.map((control, index): ListedSetting => ({
      ...WATERING,
      setting: {
        ...WATERING.setting,
        id: SettingId.spelled(`pots.field${index}`),
        control,
        value: control.kind === "count" || control.kind === "duration" ? 1 : "",
        label: `Field ${index}. These explanatory words belong to this control even while the disclosure containing them is closed.`,
      },
    }));
    pageOn(fixture(), {
      ...WITH_POTS,
      "settings.list": () => answered([...HOME_RUNS, ...items]),
    });
    await settingsFromTheFoot();
    await rail("Pots and beds");
    for (const [index, one] of items.entries()) {
      await waitFor(() => expect(row(one.setting.id)).toBeDefined());
      const fields = within(row(one.setting.id));
      const name = `Field ${index}`;
      const control =
        one.setting.control.kind === "folder"
          ? fields.getByRole("button", { name: "Browse" })
          : fields.getByLabelText(
              one.setting.control.kind === "duration" ? `Hours: ${name}` : name,
            );
      expect(control.getAttribute("aria-description")).toBe(one.setting.label);
    }
  });

  test("a larger bubble at 936–960px leaves a usable compact topic or overlays it", async () => {
    for (const [width, enlarge] of [
      [936, true],
      [948, true],
      [960, true],
      [1440, true],
      [1440, false],
    ] as const) {
      const { scroll } = pageOn(keptGardensIn(fixture()), SETTINGS);
      scroll.wide = width;
      await settingsFromTheFoot();
      await rail("Safety and permissions");
      const bubble = await talkOpened("Safety and permissions");
      if (enlarge)
        await press(
          within(bubble).getByRole("button", { name: "Make it bigger" }),
        );
      const topic = panel().querySelector<HTMLElement>("[data-by-topic]")!;
      const beside =
        Number.parseFloat(topic.parentElement!.style.paddingRight) || 0;
      const available = width - beside;
      expect(available).toBeGreaterThanOrEqual(328);
      for (const appearance of ["light", "dark"] as const) {
        const env = { appearance, touch: false, containerWidth: available };
        const nav = within(topic).getByRole("navigation", {
          name: "Settings sections",
        });
        const picker = within(topic).getByRole("combobox", {
          name: "Settings topic",
        });
        expect([isVisibleIn(nav, env), isVisibleIn(picker, env)]).toEqual(
          available >= 740 ? [true, false] : [false, true],
        );
      }
      cleanup();
    }
  });

  test("the bottom reserve belongs to the scroll target and disappears with the phone keyboard", async () => {
    pageOn(keptGardensIn(fixture()), SETTINGS);
    await settingsFromTheFoot();
    const pane = panel().querySelector<HTMLElement>("[data-settings-measure]")!;
    for (const appearance of ["light", "dark"] as const) {
      const env = { appearance, touch: true, containerWidth: 390 };
      const style = computedStyleOf(pane, env);
      expect(style.get("margin-bottom") ?? "0px").toBe("0px");
      expect(style.get("border-bottom-width")).toBe("var(--tendy-strip,0px)");
      document.documentElement.setAttribute("data-keyboard", "");
      try {
        expect(computedStyleOf(pane, env).get("border-bottom-width")).toBe(
          "0px",
        );
      } finally {
        document.documentElement.removeAttribute("data-keyboard");
      }
    }
  });

  test("Safety separates the machine defaults from a garden exception and writes to the named machine only", async () => {
    const { callsTo } = pageOn(fixture(), {
      ...SETTINGS,
      "settings.list": () => answered([GATE, ...HOME_RUNS]),
      "settings.listHere": () => answered([GATE]),
      "settings.listOn": () => answered([GATE]),
      "settings.changeOn": ({ id }) =>
        answered({ kind: "done", done: { written: id } }),
      "tendies.settings": () => answered([GATE]),
    });
    await settingsFromTheFoot();
    await rail("Safety and permissions");
    const view = within(panel());
    const remote = await view.findByRole("radiogroup", {
      name: "Safety on devbox",
    });
    expect(
      view.getAllByRole("radiogroup", { name: /^Safety on / }),
    ).toHaveLength(2);
    expect(view.getByRole("combobox", { name: "Garden" }).textContent).toBe(
      "Machine defaults",
    );
    expect(view.queryByText(/Gardens and roles/)).toBeNull();
    await press(
      within(remote).getByRole("radio", { name: "Lets every call through" }),
    );
    await letThrough(
      await page().findByRole("alertdialog", {
        name: "Let every call through by default on devbox?",
      }),
    );
    expect(callsTo("settings.changeOn")).toEqual([
      {
        machine: "devbox",
        id: "gate.safety",
        value: "yolo",
        was: null,
        typed: "let every call through",
      },
    ]);
    expect(callsTo("settings.changeHere")).toHaveLength(0);
    expect(callsTo("settings.change")).toHaveLength(0);
    await chooseOption(view.getByRole("combobox", { name: "Garden" }), "Moss");
    await view.findByRole("button", { name: "See machine defaults" });
  });

  test("Programs and models reads its accounts without requesting unrelated service settings", async () => {
    const { callsTo } = pageOn(fixture(), WITH_POTS);
    await settingsFromTheFoot();
    await waitFor(() => expect(row("models.defaults")).toBeDefined());
    expect(panel().querySelector('[data-setting="gate.safety"]')).toBeNull();
    expect(callsTo("accounts.list").length).toBeGreaterThan(0);
    expect(callsTo("mcpProxy.list")).toHaveLength(0);
    await rail("Pull requests and reviews");
    expect(
      railButton("Pull requests and reviews").getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(panel()).queryByRole("heading", { name: "Garden settings" }),
    ).toBeNull();
    await rail("Pots and beds");
    expect(
      await within(panel()).findByRole("switch", {
        name: WATERING.setting.label,
      }),
    ).toBeTruthy();
  });

  test("a setting whose label is a paragraph shows a short name, with all its words behind What these settings do, whoever wrote it", async () => {
    const WAITS =
      "Reviewers whose objections must stay open. Write one login per reviewer, separated by commas.";
    const DRY =
      "Beds the watering leaves out while they are wet. Write each bed's own name, exactly as the plan shows it. A comma ends a name";
    const KEY =
      "The key of the weather service. It is read each morning before the watering starts, and by nothing else in the garden";
    pageOn(fixture(), {
      ...WITH_POTS,
      "settings.list": () =>
        answered([
          declared(
            "pr.protectedReviewers",
            "Pull requests",
            "pullRequests",
            WAITS,
            { kind: "text", trims: true },
            "",
          ),
          {
            ...WATERING,
            setting: {
              ...WATERING.setting,
              id: SettingId.spelled("pots.dry"),
              label: DRY,
              control: { kind: "text", trims: true },
              value: "",
            },
          },
          {
            ...TOKEN,
            setting: { ...TOKEN.setting, label: KEY },
          },
          ...HOME_RUNS,
        ]),
    });
    await settingsFromTheFoot();
    const seen = async (topic: string, name: string) => {
      await rail(topic);
      const here = within(panel());
      const label = await waitFor(() => {
        const found = [
          ...panel().querySelectorAll("[data-topic-current] [data-row-label]"),
        ].find((one) => one.textContent!.startsWith(name));
        expect(found).toBeDefined();
        return found!.childNodes[0]!.textContent;
      });
      const more = here
        .getAllByText("What these settings do")
        .find((one) => one.closest("[data-topic-current]"))!
        .closest("details")!;
      if (topic !== "Secrets and credentials") {
        const control = here.getByRole("textbox", { name: label! });
        expect(control.getAttribute("aria-description")).toBe(
          more.querySelector("dd")!.textContent,
        );
      } else {
        await press(here.getByRole("button", { name: `Replace ${label}` }));
        expect(
          here
            .getByLabelText(`${label} value`)
            .getAttribute("aria-description"),
        ).toBe(KEY);
      }
      return [label, more.open, more.querySelector("dd")!.textContent];
    };
    expect([
      await seen("Pull requests and reviews", "Reviewers whose objections"),
      await seen("Pots and beds", "Beds the watering"),
      await seen("Secrets and credentials", "The key of"),
    ]).toEqual([
      ["Reviewers whose objections must stay open", false, WAITS],
      ["Beds the watering leaves out while they are wet", false, DRY],
      ["The key of the weather service", false, KEY],
    ]);
  });

  test("Home off and a garden explicitly on stay distinct, including a pinned Off", async () => {
    const review = declared(
      "reviewers.liveProgress",
      "Reviewers",
      "pullRequests",
      "Live progress on GitHub",
      { kind: "toggle" },
      false,
    );
    const watch = declared(
      "reviewers.watch",
      "Reviewers",
      "pullRequests",
      "Watch this repository's pull requests here",
      { kind: "toggle" },
      false,
    );
    const owned = (one: ListedSetting): ListedSetting => ({
      ...one,
      chosen: true,
      from: { kind: "chosen", at: MOSS },
      setting: { ...one.setting, value: true },
    });
    const { callsTo } = pageOn(fixture(), {
      ...SETTINGS,
      "settings.list": () => answered([review, watch, ...HOME_RUNS]),
      "settings.compare": () =>
        answered([
          {
            garden: MOSS,
            values: [owned(watch), owned(review)].map(({ setting, from }) => ({
              id: setting.id,
              value: setting.value,
              from,
            })),
          },
        ]),
      "tendies.settings": ({ tendy }) =>
        answered(
          tendy === MOSS ? [owned(review), owned(watch)] : [review, watch],
        ),
    });
    await settingsFromTheFoot();
    await rail("Pull requests and reviews");
    const here = within(panel());
    const garden = await here.findByRole("button", {
      name: /Moss.*progress on/i,
    });
    expect(
      here
        .getByRole("switch", { name: "Live progress on GitHub" })
        .getAttribute("aria-checked"),
    ).toBe("false");
    expect(callsTo("tendies.settings")).toHaveLength(0);
    expect(callsTo("settings.compare")).toHaveLength(1);
    await press(garden);
    const choice = await here.findByRole("combobox", {
      name: "Live progress on GitHub",
    });
    expect(choice.textContent).toBe("Always on");
    expect((await optionsIn(choice)).join()).toContain("Follow Home");
    expect(callsTo("settings.change")).toHaveLength(0);
    await chooseOption(choice, "Always off");
    await waitFor(() => expect(callsTo("settings.change")).toHaveLength(1));
    expect(callsTo("settings.change")[0]).toMatchObject({
      garden: MOSS,
      changes: [{ id: "reviewers.liveProgress", value: false, was: true }],
    });
  });
});

describe("Resources", () => {
  const limit = (
    id: string,
    label: string,
    control: Control,
    value: Json,
  ): ListedSetting => ({
    ...declared(`resources.${id}`, "Resources", "machines", label, control, 0),
    from: { kind: "machine" },
    setting: {
      id: SettingId.spelled(`resources.${id}`),
      path: [],
      label,
      control,
      value,
    },
  });
  const COUNT: Control = { kind: "count", least: 1, most: 100 };
  const limits = (databases: number): readonly ListedSetting[] => [
    limit("queue", "Heavy commands wait in line", { kind: "toggle" }, false),
    limit("databases.maxRunning", "Databases at once", COUNT, databases),
    limit("browsers.maxRunning", "Browsers at once", COUNT, 4),
    limit("commands.maxRunning", "Heavy commands at once", COUNT, 3),
  ];
  const FOLDER = declared(
    "code.own",
    "Tend",
    "gardens",
    "Your folder",
    { kind: "text", trims: true },
    "",
  );
  const PROGRAM = declared(
    "databases.cli",
    "Databases",
    "machines",
    "The Supabase program",
    { kind: "text", trims: true },
    "supabase",
  );
  const opened = async (devbox: readonly ListedSetting[]) => {
    pageOn(fixture(), {
      ...SETTINGS,
      "settings.list": () => answered([SAFETY, PROGRAM, ...HOME_RUNS]),
      "settings.listHere": () => answered([FOLDER, ...limits(8)]),
      "settings.listOn": () => answered([FOLDER, ...devbox]),
    });
    await settingsFromTheFoot();
    await rail("Resources");
  };
  const block = (name: string): HTMLElement =>
    within(job("resources")).getByRole("region", { name });
  const ids = (at: HTMLElement): readonly string[] =>
    [...at.querySelectorAll("[data-setting]")].map((one) =>
      one.getAttribute("data-setting")!,
    );
  const LIMITS = limits(8).map((one) => one.setting.id as string);

  test("each machine's block holds its own limits, the switch first and then kind by kind, and nothing else is there", async () => {
    await opened(limits(2));
    await waitFor(() => expect(ids(block("devbox"))).toEqual(LIMITS));
    expect(ids(block("This machine"))).toEqual(LIMITS);
    expect(ids(job("resources"))).toEqual([...LIMITS, ...LIMITS]);
    const most = (machine: string): string | null =>
      within(block(machine))
        .getByRole("textbox", { name: "Databases at once" })
        .getAttribute("value");
    expect([most("This machine"), most("devbox")]).toEqual(["8", "2"]);
  });

  test("nothing there says that a garden holds them, and what a garden does choose is with its toolkits", async () => {
    await opened(limits(8));
    await waitFor(() => expect(ids(block("devbox"))).toEqual(LIMITS));
    expect(
      within(job("resources")).queryByRole("combobox", { name: "Garden" }),
    ).toBeNull();
    expect(job("resources").textContent).not.toMatch(/garden|home/i);
    await rail("Machines");
    expect(ids(job("machines"))).not.toContain("resources.queue");
    await rail("Roles and toolkits");
    expect(ids(job("roles"))).toContain("databases.cli");
  });

  test("a linked machine whose older Tend lists none of them says to update Tend there", async () => {
    await opened([]);
    await waitFor(() =>
      expect(block("devbox").textContent).toContain(
        "Update Tend on devbox to choose its limits here.",
      ),
    );
    expect(ids(block("devbox"))).toEqual([]);
    expect(ids(block("This machine"))).toEqual(LIMITS);
  });
});

describe("Review settings in the frame", () => {
  const withReviewers = (data: ReturnType<typeof fixture>) => ({
    ...data,
    tendies: data.tendies.map((one) => ({
      ...one,
      holds: {
        ...HOLDS_NOTHING,
        toolkits: [
          {
            toolkit: ToolkitId.spelled("reviewers"),
            name: "Reviewers",
            from: [],
          },
        ],
      },
    })),
  });
  const auto = declared(
    "reviewers.autoReviewFor",
    "Reviewers",
    "pullRequests",
    "Auto Review",
    { kind: "text", trims: true },
    "off",
  );
  const watching = declared(
    "reviewers.watch",
    "Reviewers",
    "pullRequests",
    "Watch here",
    { kind: "toggle" },
    false,
  );
  const live = declared(
    "reviewers.liveProgress",
    "Reviewers",
    "pullRequests",
    "Show live review progress on GitHub",
    { kind: "toggle" },
    false,
  );
  const repo = declared(
    "repository",
    "Tend",
    "gardens",
    "Repository",
    { kind: "repository" },
    "git@github.com:fern/studio.git",
  );
  const own = (
    one: ListedSetting,
    garden: TendyId,
    value: Json,
  ): ListedSetting => ({
    ...one,
    setting: { ...one.setting, value },
    chosen: true,
    from: { kind: "chosen", at: garden },
  });
  const guardians = declared(
    "reviewers.guardians",
    "Reviewers",
    "pullRequests",
    "Guardians",
    {
      kind: "select",
      options: [
        { value: "off", words: "Off" },
        { value: "show", words: "Show" },
      ],
    },
    "off",
  );
  const watched = (garden: TendyId, approved: string | null) => {
    const defaults = own(auto, JUNIPER, "fern/studio");
    return [
      garden === WILLOW
        ? own(repo, WILLOW, "git@github.com:willow/studio.git")
        : repo,
      garden === WILLOW ? own(guardians, WILLOW, "off") : guardians,
      own(watching, garden, true),
      garden === MOSS ? own(live, MOSS, true) : live,
      approved === null
        ? { ...defaults, chosen: false }
        : own(auto, garden, approved),
    ];
  };
  const pair = async (
    project: string | null,
    machine: string,
    carrying = true,
  ) => {
    const data = withReviewers(fixture());
    const address = "/work/studio";
    const home = [
      own(repo, JUNIPER, address),
      own(watching, JUNIPER, true),
      auto,
      live,
      guardians,
    ];
    const reviews = watched(MOSS, "fern/studio");
    const retained = data.tendies.filter(
      (one) => one.id === JUNIPER || one.id === MOSS,
    );
    const { callsTo } = pageOn(
      {
        ...data,
        tendies: retained.map((one) =>
          one.id === MOSS
            ? {
                ...one,
                machine,
                name: "Reviews",
                holds: carrying ? one.holds : HOLDS_NOTHING,
              }
            : one,
        ),
      },
      {
        ...SETTINGS,
        "settings.list": () => answered([...home, ...HOME_RUNS]),
        "settings.compare": () =>
          answered(
            retained.map(({ id }) => ({
              garden: id,
              values: [
                ...(id === MOSS ? reviews : home).map(({ setting, from }) => ({
                  id: setting.id,
                  value: setting.value,
                  from,
                })),
                ...(id === JUNIPER
                  ? [
                      {
                        id: SettingId.spelled("repository.github"),
                        value: { address, project },
                        from: home[0]!.from,
                      },
                    ]
                  : []),
              ],
            })),
          ),
        "tendies.settings": () => answered(reviews),
      },
    );
    await settingsFromTheFoot();
    await rail("Pull requests and reviews");
    const page = within(panel());
    await page.findByRole("button", { name: /Reviews.*progress on/i });
    return { page, writes: () => callsTo("settings.change") };
  };
  test("an approval in a garden without Reviewers cannot displace a working manual watch", async () => {
    const { page, writes } = await pair("fern/studio", "local", false);
    const list = page.getByRole("region", { name: "Repositories" });
    expect(list.textContent).toContain("0 automatic · 1 watched");
    expect(
      page.getByRole("button", { name: /fern\/studio Home.*Manual only/i }),
    ).toBeTruthy();
    expect(
      page.getByRole("button", { name: /Reviews.*Reviewers not set up/i }),
    ).toBeTruthy();
    expect(writes()).toEqual([]);
  });
  test("Home and Reviews share a confirmed origin without sharing automatic reviews or progress", async () => {
    const { page, writes } = await pair("FERN/studio", "local");
    const list = page.getByRole("region", { name: "Repositories" });
    expect(list.textContent).toContain("1 automatic · 1 watched");
    const owner = page.getByRole("button", {
      name: /fern\/studio Reviews.*progress on.*Automatic/i,
    });
    await press(page.getByRole("button", { name: /Home.*\/work\/studio/i }));
    const home = page.getByRole("region", { name: "Pull requests · Home" });
    expect(home.textContent).toContain("Requests go to Reviews");
    expect(within(home).queryByRole("button", { name: "Turn on" })).toBeNull();
    expect(
      page.getByRole("region", { name: "Home defaults" }).textContent,
    ).toContain("Home");
    await press(owner);
    expect(await page.findByRole("button", { name: "Turn off" })).toBeTruthy();
    expect(writes()).toEqual([]);
  });
  test.each([
    ["other/studio", "local"],
    ["fern/studio", "devbox"],
    [null, "local"],
  ] as const)(
    "Home stays separate for origin %s and Reviews on %s",
    async (project, machine) => {
      const { page, writes } = await pair(project, machine);
      const list = page.getByRole("region", { name: "Repositories" });
      expect(list.textContent).toContain(
        project ? "1 automatic · 2 watched" : "1 unverified",
      );
      expect(list.textContent).toContain(project ?? "Check origin");
      if (machine === "devbox")
        expect(list.textContent).toContain(
          "Each machine reviews independently",
        );
      expect(writes()).toEqual([]);
    },
  );
  const open = async (approved: string | null) => {
    const { callsTo } = pageOn(withReviewers(fixture()), {
      ...SETTINGS,
      "settings.list": () =>
        answered([auto, watching, live, guardians, repo, ...HOME_RUNS]),
      "settings.compare": () =>
        answered(
          [MOSS, WILLOW].map((garden) => ({
            garden,
            values: watched(garden, approved).map(({ setting, from }) => ({
              id: setting.id,
              value: setting.value,
              from,
            })),
          })),
        ),
      "tendies.settings": ({ tendy }) => answered(watched(tendy, approved)),
    });
    await settingsFromTheFoot();
    await rail("Pull requests and reviews");
    const page = within(panel());
    const moss = await page.findByRole("button", { name: /fern\/studio Moss/ });
    return { page, moss, writes: () => callsTo("settings.change") };
  };
  test.each([null, "fern/other"])(
    "an inherited or different approval (%s) cannot opt a repository in",
    async (approved) => {
      const { page, moss, writes } = await open(approved);
      expect(moss.textContent).toContain("Manual only");
      expect(page.queryByRole("switch", { name: "Auto Review" })).toBeNull();
      await press(moss);
      await press(await page.findByRole("button", { name: "Turn on" }));
      const confirm = () =>
        within(document.body).getByRole("alertdialog", {
          name: "Allow automatic reviews?",
        });
      expect(confirm().textContent).toContain("fern/studio");
      expect(confirm().textContent).toContain("in your name");
      await press(within(confirm()).getByRole("button", { name: "Cancel" }));
      expect(writes()).toHaveLength(0);
      await press(page.getByRole("button", { name: "Turn on" }));
      await press(within(confirm()).getByRole("button", { name: "Turn on" }));
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            garden: MOSS,
            changes: [
              {
                id: "reviewers.autoReviewFor",
                value: "fern/studio",
                was: approved,
              },
            ],
          },
        ]),
      );
    },
  );
  describe("set in a Backyard that no list offers", () => {
    const values = (listed: readonly ListedSetting[]) =>
      listed.map(({ setting, from }) => ({
        id: setting.id,
        value: setting.value,
        from,
      }));
    const pageWith = async (
      yard: readonly ListedSetting[],
      repository: From,
    ) => {
      const data = withReviewers(leftBehindFixture());
      pageOn(
        {
          ...data,
          repositories: [
            {
              garden: BACKYARD,
              repository: "git@github.com:fern/studio.git",
              from: repository,
              above: { kind: "default" },
            },
          ],
        },
        {
          ...SETTINGS,
          "settings.list": () =>
            answered([auto, watching, live, guardians, repo, ...HOME_RUNS]),
          "settings.compare": () =>
            answered(
              data.tendies.map(({ id }) => ({
                garden: id,
                values: values(
                  id === BACKYARD ? yard : [repo, watching, live, auto],
                ),
              })),
            ),
          "tendies.settings": ({ tendy }) =>
            answered(tendy === BACKYARD ? yard : [repo, watching, live, auto]),
        },
      );
      await settingsFromTheFoot();
    };
    const HERE = { kind: "chosen", at: BACKYARD } as const;

    test.each([
      ["watched", auto, "0 automatic · 1 watched", "Manual only"],
      [
        "reviewed on its own",
        own(auto, BACKYARD, "fern/studio"),
        "1 automatic · 1 watched",
        "Automatic",
      ],
    ] as const)(
      "a repository %s there is counted and listed, and opens",
      async (_, approval, count, says) => {
        await pageWith(
          [repo, own(watching, BACKYARD, true), live, approval],
          HERE,
        );
        await rail("Pull requests and reviews");
        const here = within(panel());
        expect(
          here.getByRole("region", { name: "Repositories" }).textContent,
        ).toContain(count);
        const row = here.getByRole("button", {
          name: /fern\/studio Backyard/,
        });
        expect([
          row.textContent?.includes(says),
          here.queryByText("No garden is set to watch a repository."),
        ]).toEqual([true, null]);
        await press(row);
        expect(
          (
            await here.findByRole("switch", { name: "Watch pull requests" })
          ).getAttribute("aria-checked"),
        ).toBe("true");
      },
    );

    test("a repository chosen there is found by its name, and one it only inherits is not", async () => {
      const found = async (from: From): Promise<boolean> => {
        await pageWith([repo, watching, live, auto], from);
        await searched("fern/studio");
        const shown =
          within(panel()).queryByRole("button", {
            name: /fern\/studio · Backyard/,
          }) !== null;
        cleanup();
        return shown;
      };
      expect([
        await found(HERE),
        await found({ kind: "chosen", at: JUNIPER }),
      ]).toEqual([true, false]);
    });
  });

  test.each(["legacy", "unheard"] as const)(
    "a %s linked review permission never appears manual or offers to grant it",
    async (mode) => {
      const legacy = declared(
        "reviewers.autoReview",
        "Reviewers",
        "pullRequests",
        "Auto Review",
        { kind: "toggle" },
        false,
      );
      const unknown: ListedSetting = {
        ...auto,
        from: { kind: "unheard", at: MOSS },
      };
      const localWatch = own(watching, MOSS, true);
      const { callsTo } = pageOn(withReviewers(fixture()), {
        ...SETTINGS,
        "settings.list": () =>
          answered([auto, watching, live, repo, ...HOME_RUNS]),
        "settings.compare": () =>
          answered([
            {
              garden: MOSS,
              values: [
                repo,
                localWatch,
                live,
                ...(mode === "legacy" ? [] : [unknown]),
              ].map(({ setting, from }) => ({
                id: setting.id,
                value: setting.value,
                from,
              })),
            },
          ]),
        "tendies.settings": () =>
          answered([
            repo,
            localWatch,
            mode === "legacy" ? own(legacy, MOSS, true) : unknown,
            live,
          ]),
      });
      await settingsFromTheFoot();
      await rail("Pull requests and reviews");
      const page = within(panel());
      const result = await page.findByRole("button", {
        name: /fern\/studio Moss/,
      });
      expect(result.textContent).toContain("Unknown");
      expect(result.textContent).not.toContain("Manual only");
      expect(page.queryByText(/0 automatic/)).toBeNull();
      await press(result);
      expect(await page.findByText(/Update Tend/)).toBeTruthy();
      expect(page.queryByRole("button", { name: "Turn on" })).toBeNull();
      expect(page.queryByRole("switch", { name: "Auto Review" })).toBeNull();
      expect(callsTo("settings.change")).toHaveLength(0);
      if (mode === "legacy") {
        expect(page.getByText(/Auto Review is on/)).toBeTruthy();
        await press(
          page.getByRole("button", { name: "Turn off old Auto Review" }),
        );
        await waitFor(() =>
          expect(callsTo("settings.change")).toEqual([
            {
              garden: MOSS,
              changes: [
                { id: "reviewers.autoReview", value: false, was: true },
              ],
            },
          ]),
        );
      }
    },
  );

  test("a permission can be revoked after changing the watched repository", async () => {
    const { page, moss, writes } = await open("fern/old");
    await press(moss);
    await press(await page.findByRole("button", { name: "Revoke fern/old" }));
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain("fern/old");
    await press(within(sheet).getByRole("button", { name: "Turn off" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          garden: MOSS,
          changes: [
            { id: "reviewers.autoReviewFor", value: "off", was: "fern/old" },
          ],
        },
      ]),
    );
  });

  test("a repository name finds the review settings of the garden that watches it", async () => {
    const data = withReviewers(fixture());
    const { callsTo } = pageOn(
      {
        ...data,
        repositories: data.repositories.map((r) =>
          r.garden === MOSS
            ? { ...r, repository: "git@github.com:fern/studio.git" }
            : r,
        ),
      },
      {
        ...SETTINGS,
        "settings.list": () =>
          answered([auto, watching, live, repo, ...HOME_RUNS]),
        "tendies.settings": ({ tendy }) => answered(watched(tendy, null)),
      },
    );
    await settingsFromTheFoot();
    await searched("fern/studio");
    const page = within(panel());
    const result = await page.findByRole("button", {
      name: /fern\/studio.*Moss/,
    });
    expect(callsTo("tendies.settings")).toHaveLength(0);
    await press(result);
    expect(await page.findByRole("button", { name: "Turn on" })).toBeTruthy();
    expect(callsTo("tendies.settings")).toEqual([{ tendy: MOSS }]);
  });
  test("a local folder needs a named GitHub repository and a refused save leaves it manual", async () => {
    const folder = own(repo, MOSS, "/work/studio");
    const { callsTo } = pageOn(withReviewers(fixture()), {
      ...SETTINGS,
      "settings.list": () =>
        answered([auto, watching, live, repo, ...HOME_RUNS]),
      "settings.compare": () =>
        answered([
          {
            garden: MOSS,
            values: watched(MOSS, "off").map(({ setting, from }) => ({
              id: setting.id,
              value: setting.value,
              from,
            })),
          },
        ]),
      "tendies.settings": () =>
        answered([folder, own(watching, MOSS, true), auto, live]),
      "settings.change": () =>
        failed(503, "unreachable", "devbox did not answer"),
    });
    await settingsFromTheFoot();
    await rail("Pull requests and reviews");
    const page = within(panel());
    await press(await page.findByRole("button", { name: /fern\/studio Moss/ }));
    await press(await page.findByRole("button", { name: "Turn on" }));
    const sheet = within(within(document.body).getByRole("alertdialog"));
    const input = sheet.getByRole("textbox", { name: "GitHub repository" });
    const enable = sheet.getByRole("button", {
      name: "Turn on",
    }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "studio" } });
    expect(enable.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "fern/studio" } });
    await press(enable);
    expect(callsTo("settings.change")).toEqual([
      {
        garden: MOSS,
        changes: [
          { id: "reviewers.autoReviewFor", value: "fern/studio", was: null },
        ],
      },
    ]);
    expect(await page.findByText(/devbox did not answer/)).toBeTruthy();
    expect(page.getByRole("button", { name: "Turn on" })).toBeTruthy();
  });
  test("a shared guardian change previews the affected gardens and respects an explicit Off", async () => {
    const { page, writes } = await open(null);
    await chooseOption(
      page.getByRole("combobox", { name: "Ask guardians to review" }),
      "Show",
    );
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain("Uses this default · Moss");
    expect(sheet.textContent).toContain("Willow · Off");
    expect(writes()).toHaveLength(0);
    await press(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "reviewers.guardians", value: "show", was: null }],
        },
      ]),
    );
  });
  test("a garden can keep the same guardian preference as Home even if Home changes later", async () => {
    const { page, moss, writes } = await open(null);
    await press(moss);
    const field = await page.findByRole("combobox", {
      name: "Ask guardians to review",
    });
    expect(field.textContent).toContain("Follow Home");
    await chooseOption(field, "Off");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          garden: MOSS,
          changes: [{ id: "reviewers.guardians", value: "off", was: null }],
        },
      ]),
    );
  });
  test("turning automatic reviews off revokes only the selected garden's approval", async () => {
    const { page, moss, writes } = await open("fern/studio");
    await press(moss);
    await press(await page.findByRole("button", { name: "Turn off" }));
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain("fern/studio");
    await press(within(sheet).getByRole("button", { name: "Turn off" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          garden: MOSS,
          changes: [
            { id: "reviewers.autoReviewFor", value: "off", was: "fern/studio" },
          ],
        },
      ]),
    );
  });
  test("Home previews who follows live progress, and a garden can explicitly resume following", async () => {
    const { page, moss, writes } = await open("fern/studio");
    expect(moss.textContent).toContain("Automatic");
    await press(page.getByRole("switch", { name: "Live progress on GitHub" }));
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain("Willow");
    expect(sheet.textContent).toContain("Moss · Always on");
    await press(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(writes()).toHaveLength(0);
    await press(moss);
    const following = await page.findByRole("combobox", {
      name: "Live progress on GitHub",
    });
    const follow = (await optionsIn(following)).find((one) =>
      one.startsWith("Follow Home"),
    )!;
    await chooseOption(following, follow);
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          garden: MOSS,
          changes: [{ id: "reviewers.liveProgress", value: null, was: true }],
        },
      ]),
    );
  });
});
