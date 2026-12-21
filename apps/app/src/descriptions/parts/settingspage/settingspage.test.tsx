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
} from "../../settings-port";
import { SETTINGS_ELSEWHERE } from "../settings/opened";

afterEach(cleanup);

const NEVER = new Promise<never>(() => {});

const STILL: UpdatesPort = {
  state: () => NEVER,
  prepare: () => NEVER,
  cancel: () => NEVER,
  install: () => NEVER,
  switchNow: () => NEVER,
  retry: () => NEVER,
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
  talk: null,
  notice: null,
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

test("the shipped settings draw eight sections under their headings and a rail of eight presses on the first draw, Secrets with the key, Sign-ins with the person and Safety with the shield", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const words = [
    "Sign-ins",
    "Secrets",
    "Safety",
    "Gardens",
    "Machines",
    "Phone",
    "Look and keys",
    "Updates",
  ];
  const rail = railIn(view.container);
  const named = (word: string) =>
    rail.find((press) => press.textContent === word);
  expect([
    view.container.querySelector("[data-settings] h1")?.textContent,
    headingsIn(view.container),
    rail.map((press) => press.textContent),
    glyphOf(named("Secrets")),
    glyphOf(named("Sign-ins")),
    glyphOf(named("Safety")),
  ]).toEqual(["Settings", words, words, "key", "person", "shield"]);
});

test("the page's title is the page heading with a line under it saying Tendies change these and a person can too", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const title =
    view.container.querySelector<HTMLElement>("[data-settings] h1")!;
  expect([
    title.className.split(" ").filter((one) => one.startsWith("text-")),
    title.nextElementSibling?.textContent,
  ]).toEqual([
    ["text-page-heading", "text-ink"],
    "Tendies change these for you. Anything here you can also change by hand.",
  ]);
});

test("Machines is marked with a monitor and Look and keys with an eye in the rail, and the Secrets heading notes it lists only the ones already kept", async () => {
  const client = daemonOf({});
  const { view } = await openPage(SETTINGS, client.call);
  const rail = railIn(view.container);
  const named = (word: string) =>
    rail.find((press) => press.textContent === word);
  const secrets = view.container.querySelector<HTMLElement>(
    '[data-settings-section="secrets"]',
  )!;
  expect([
    glyphOf(named("Machines")),
    glyphOf(named("Look and keys")),
    secrets.querySelector("[data-heading-note]")?.textContent,
    within(secrets).getByRole("heading", { level: 2 }).textContent,
  ]).toEqual(["monitor", "eye", "only ones already kept", "Secrets"]);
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

test("a SettingsPage holding Secrets, a line of text and Updates draws all three in its column and a rail of the two sections", async () => {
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
  const client = daemonOf({
    "settings.list": () => answered(settingsFixture("home")),
    "settings.change": () =>
      answered({ kind: "done", done: { changed: true } }),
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

test("a word typed in Search settings narrows the page to the settings it finds, by a list field's label too, and the garden over them keeps its eyebrow", async () => {
  const { view, field, rows, shownSections } = await searched();
  const reviewers = (): boolean =>
    within(view.container).queryByRole("heading", {
      name: "Reviewed now",
    }) !== null;
  const every = [rows(), reviewers()];
  fireEvent.change(field, { target: { value: "spent" } });
  const spent = rows();
  fireEvent.change(field, { target: { value: "status" } });
  const home = view.container.querySelector<HTMLElement>(
    "[data-garden-settings]",
  )!;
  expect([
    every,
    spent,
    rows(),
    within(home).getByRole("heading", { level: 3 }).textContent,
    home.hidden,
    shownSections(),
    reviewers(),
  ]).toEqual([
    [["gate.safety", "agents.sound", "models.spent"], true],
    ["models.spent"],
    ["models.spent"],
    "Home",
    false,
    ["gardens"],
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
    ["gate.safety", "agents.sound", "models.spent"],
    null,
    every,
  ]);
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
