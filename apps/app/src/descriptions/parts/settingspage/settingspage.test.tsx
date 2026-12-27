import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import type { Call } from "../../../../../../packages/client/src/index";
import {
  answered,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  fixture,
  settingsFixture,
} from "../../../../../../packages/view/src/fake";
import {
  SettingId,
  TEND_JOB_IDS,
  TEND_JOBS,
  type ListedSetting,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../../../test-support/appearance";
import { drawnShippedCalling } from "../../../../test-support/descriptions/seen-live";
import { keptAppearance } from "../../../settings/appearance";
import { MACHINE_SETTINGS, SETTINGS } from "../../../shipped/settings";
import type { UpdatesPort } from "../../../updates/updates";
import {
  AT_THE_TOP,
  NO_SETTINGS,
  sectionCallsOf,
  type SettingsPort,
  NO_KEEPERS,
} from "../../settings-port";
import { SETTINGS_ELSEWHERE } from "../settings/opened";

afterEach(cleanup);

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

const daemonOf = (script: Script) =>
  fakeClient({ live: [], reachable: true, stream: [], script });

const portOn = async (call: Call): Promise<SettingsPort> => ({
  kind: "open",
  sections: sectionCallsOf(call),
  appearance: await keptAppearance(
    fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false),
  ),
  updates: STILL,
  overlay: null,
  opensAt: AT_THE_TOP,
  lands: null,
  asked: 0,
  onShown: () => {},
  garden: null,
  critical: "writes at once",
  keepers: NO_KEEPERS,
});

const openPage = (text: string, call: Call) =>
  act(async () =>
    drawnShippedCalling(text, fixture(), call, await portOn(call)),
  );

const headingsIn = (page: HTMLElement): readonly string[] =>
  [...page.querySelectorAll("[data-settings-section] h2")].map(
    (one) => one.textContent!,
  );

const railIn = (page: HTMLElement): readonly HTMLElement[] =>
  within(
    within(page).getByRole("navigation", { name: "Settings sections" }),
  ).getAllByRole("button");

const glyphOf = (press: HTMLElement | undefined): string | null =>
  press?.querySelector("[data-glyph]")?.getAttribute("data-glyph") ?? null;

const JOB_NAMES = TEND_JOB_IDS.map((job) => TEND_JOBS[job].name);

test("the shipped settings draw Tend's six jobs under their names and a rail of the same six on the first draw, each with its glyph", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const rail = railIn(view.container);
  expect([
    view.container.querySelector("[data-settings] h1")?.textContent,
    headingsIn(view.container),
    rail.map((press) => press.textContent),
    rail.map(glyphOf),
  ]).toEqual([
    "Settings",
    JOB_NAMES,
    JOB_NAMES,
    ["users", "shield", "comment", "sprout", "monitor", "eye"],
  ]);
});

test("the page's title is the page heading with one line under it saying these are Home's settings, every garden starts from them, and Tendies and a person change them", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const title =
    view.container.querySelector<HTMLElement>("[data-settings] h1")!;
  expect([
    title.className.split(" ").filter((one) => one.startsWith("text-")),
    title.nextElementSibling?.textContent,
  ]).toEqual([
    ["text-page-heading", "text-ink"],
    "These are Home's settings, and every garden starts from them. Tendies change them for you, and you can change any of them by hand.",
  ]);
});

test("Secrets sit under Gardens and roles, headed as a group that notes it lists only the ones already kept", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const gardens = view.container.querySelector<HTMLElement>(
    '[data-settings-section="gardens"]',
  )!;
  const secrets = within(gardens).getByRole("region", { name: "Secrets" });
  expect([
    within(gardens).getByRole("heading", { level: 2 }).textContent,
    within(secrets).getByRole("heading", { level: 3 }).textContent,
    secrets.querySelector("[data-heading-note]")?.textContent,
  ]).toEqual(["Gardens and roles", "Secrets", "only ones already kept"]);
});

test("the page's title is read before the list of its sections", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const title = view.container.querySelector("[data-settings] h1")!;
  const list = within(view.container).getByRole("navigation", {
    name: "Settings sections",
  });
  expect(
    title.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test("a SettingsPage holding the old Secrets and Updates sections and a line of text draws all three in its column, each section under its own heading and named down the side by it", async () => {
  const client = daemonOf({});
  const text =
    'root = Stack("stack", [SettingsPage([secrets, note, updates])])\nsecrets = SecretsSection()\nnote = Text("Ask Home\'s Tendy for the rest.")\nupdates = UpdatesSection()';
  const { view } = await openPage(text, client.call);
  expect([
    headingsIn(view.container),
    railIn(view.container).map((press) => press.textContent),
    within(view.container).queryByText("Ask Home's Tendy for the rest.") !==
      null,
  ]).toEqual([["Secrets", "Updates"], ["Secrets", "Updates"], true]);
});

test("a SettingsPage holding two old sections of one job, Machines and Phone, keeps a rail and a search with a press for each, as it did", async () => {
  const client = daemonOf({});
  const { view } = await openPage(
    'root = Stack("stack", [SettingsPage([MachinesSection(), PhoneSection()])])',
    client.call,
  );
  expect([
    railIn(view.container).map((press) => [press.textContent, glyphOf(press)]),
    within(view.container).queryByRole("searchbox", {
      name: "Search settings",
    }) !== null,
  ]).toEqual([
    [
      ["Machines", "monitor"],
      ["Phone", "phone"],
    ],
    true,
  ]);
});

test("a SettingsPage of one section draws it under the page's title with no rail", async () => {
  const client = daemonOf({});
  const { view } = await openPage(MACHINE_SETTINGS, client.call);
  expect([
    view.container.querySelector("[data-settings] h1")?.textContent,
    headingsIn(view.container),
    within(view.container).queryByRole("navigation", {
      name: "Settings sections",
    }),
  ]).toEqual(["Settings", ["Machines"], null]);
});

test("drawn where Tend's settings do not open, the page says once where they do, draws no section and asks the daemon nothing", () => {
  const client = daemonOf({});
  const { view } = drawnShippedCalling(
    SETTINGS,
    fixture(),
    client.call,
    NO_SETTINGS,
  );
  expect([
    view.container.textContent,
    view.container.querySelector("[data-settings-section]"),
    client.calls,
  ]).toEqual([SETTINGS_ELSEWHERE, null, []]);
});

test("the Gardens section and a SettingRow of Home in one description read Home once, and a press on the row shows on the page", async () => {
  let sound = false;
  const client = daemonOf({
    "settings.list": () =>
      answered(
        settingsFixture("home").map((one) =>
          one.setting.id === "agents.sound"
            ? { ...one, setting: { ...one.setting, value: sound } }
            : one,
        ),
      ),
    "settings.change": () => {
      sound = true;
      return answered({ kind: "done", done: { changed: true } });
    },
  });
  const text =
    'root = Stack("stack", [page, row])\npage = SettingsPage([GardensSection()])\nrow = SettingRow("home", "agents.sound")';
  const { view } = await openPage(text, client.call);
  const sounds = (): readonly (string | null)[] =>
    [
      ...view.container.querySelectorAll(
        '[data-setting="agents.sound"] [role="switch"]',
      ),
    ].map((one) => one.getAttribute("aria-checked"));
  await waitFor(() => expect(sounds()).toEqual(["false", "false"]));
  const listed = client.calls.filter(
    (call) => call.name === "settings.list",
  ).length;
  const row = view.container.querySelector<HTMLElement>(
    '[data-setting-row="agents.sound"]',
  )!;
  await act(async () => void fireEvent.click(within(row).getByRole("switch")));
  await waitFor(() => expect(sounds()).toEqual(["true", "true"]));
  expect(listed).toBe(1);
});

const SPENT: ListedSetting = {
  setting: {
    id: SettingId.spelled("models.spent"),
    path: [],
    label: "Errors that mean a key is spent",
    control: {
      kind: "list",
      titledBy: "status",
      shows: [],
      starts: { status: 0 },
      fields: [
        {
          path: ["status"],
          label: "Status",
          control: { kind: "count", least: 100, most: 599 },
          when: null,
        },
      ],
    },
    value: [],
  },
  heading: "Models",
  job: tendJobListed("models"),
  chosen: true,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: [],
  default: [],
  items: [],
};

const searched = async () => {
  const client = daemonOf({
    "settings.list": () => answered([...settingsFixture("home"), SPENT]),
  });
  const { view } = await openPage(SETTINGS, client.call);
  await waitFor(() =>
    expect(
      view.container.querySelector('[data-setting="models.spent"]'),
    ).not.toBeNull(),
  );
  const field = within(view.container).getByRole("searchbox", {
    name: "Search settings",
  });
  const rows = (): readonly string[] =>
    [...view.container.querySelectorAll("[data-setting]")].map((one) =>
      one.getAttribute("data-setting")!,
    );
  const status = (): string | null =>
    view.container.querySelector("[data-nothing-found]")?.textContent ?? null;
  const shownSections = (): readonly string[] =>
    [
      ...view.container.querySelectorAll<HTMLElement>(
        "[data-settings-section]:not([hidden])",
      ),
    ].map((one) => one.dataset["settingsSection"]!);
  return { view, field, rows, status, shownSections };
};

test("a word typed in Search settings narrows the page to the settings it finds, by a list field's label too, and to the job that holds them", async () => {
  const { view, field, rows, shownSections } = await searched();
  const reviewers = (): boolean =>
    within(view.container).queryByRole("heading", {
      name: "Reviewed now",
    }) !== null;
  const every = [rows(), reviewers()];
  fireEvent.change(field, { target: { value: "spent" } });
  const spent = rows();
  fireEvent.change(field, { target: { value: "status" } });
  expect([every, spent, rows(), shownSections(), reviewers()]).toEqual([
    [["models.spent", "gate.safety", "agents.sound"], true],
    ["models.spent"],
    ["models.spent"],
    ["models"],
    false,
  ]);
});

test("a word no setting holds says so in plain words, and Esc in the field brings the whole page back", async () => {
  const { field, rows, status, shownSections } = await searched();
  const every = shownSections();
  fireEvent.change(field, { target: { value: "budget" } });
  await waitFor(() => expect(status()).toBe("No setting matches “budget”."));
  const none = [rows(), shownSections()];
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
  expect([
    none,
    (field as HTMLInputElement).value,
    rows(),
    status(),
    shownSections(),
  ]).toEqual([
    [[], []],
    "",
    ["models.spent", "gate.safety", "agents.sound"],
    null,
    every,
  ]);
});

test("a word that names what a job draws beside its settings, such as Phone or Dark, shows that group and does not say nothing matches", async () => {
  const { view, field, status, shownSections } = await searched();
  const groups = (find: string): readonly (string | null)[] => {
    fireEvent.change(field, { target: { value: find } });
    return [...view.container.querySelectorAll("h3")]
      .filter((one) => one.closest("[hidden]") === null)
      .map((one) => one.textContent);
  };
  const phone = [groups("phone"), shownSections(), status()];
  const signIns = [groups("sign-ins"), shownSections(), status()];
  const dark = [groups("dark"), shownSections(), status()];
  expect([phone, signIns, dark]).toEqual([
    [["Phone"], ["machines"], null],
    [["Sign-ins"], ["models"], null],
    [[], ["look"], null],
  ]);
});

test("Appearance is reachable by its section name, theme and mode words", async () => {
  const { view, field, status } = await searched();
  const choices = within(view.container);
  const find = (words: string) => {
    fireEvent.change(field, { target: { value: words } });
    return choices.queryByRole("radiogroup", { name: "Appearance" }) !== null;
  };
  const terms = [
    "theme",
    "dark theme",
    "light theme",
    "system theme",
    "dark mode",
    "light mode",
    "Look and keys",
  ];
  expect(terms.filter((words) => !find(words))).toEqual([]);
  expect(find("model")).toBe(false);
  expect(find("dark mode")).toBe(true);
  expect(status()).toBeNull();
  const dark = choices.getByRole("radio", { name: "Dark" });
  await act(async () => void fireEvent.click(dark));
  expect(dark.getAttribute("aria-checked")).toBe("true");
});

test("a word typed before a garden's settings arrive says nothing matches only once that garden has answered", async () => {
  const client = daemonOf({
    "settings.list": () => answered([...settingsFixture("home"), SPENT]),
  });
  const arrived = Promise.withResolvers<void>();
  const call: Call = async (name, input) => {
    if (name === "settings.list") await arrived.promise;
    return client.call(name, input);
  };
  const { view } = await openPage(SETTINGS, call);
  const status = (): string | null =>
    view.container.querySelector("[data-nothing-found]")?.textContent ?? null;
  fireEvent.change(
    within(view.container).getByRole("searchbox", { name: "Search settings" }),
    { target: { value: "budget" } },
  );
  await act(async () => {});
  const reading = status();
  await act(async () => arrived.resolve());
  await waitFor(() =>
    expect([reading, status()]).toEqual([null, "No setting matches “budget”."]),
  );
});
