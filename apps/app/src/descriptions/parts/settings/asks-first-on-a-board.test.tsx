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
  ProgramName,
  SettingId,
  TendyId,
  type Control,
  type From,
  type Json,
  type ListedSetting,
  type ProgramAccounts,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { chooseForAccount } from "../../../../test-support/menus";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live";
import {
  boardOf,
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";
import { AT_THE_TOP } from "../../settings-port";
import type { UpdateSnapshot, UpdatesPort } from "../../../updates/updates";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const EDITOR = "The editor Tend opens files in";
const WORDS = "made-up-secret-words-7c2";

const listedOf = (
  id: string,
  label: string,
  control: Control,
  value: Json,
  from: From,
  critical: string | null,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, control, value },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: false,
  from,
  above: { kind: "default" },
  critical: critical === null ? null : { why: critical, runs: "never" },
  passes: null,
  aboveValue: null,
  default: value,
  items: null,
});

const PI: ProgramAccounts = {
  program: ProgramName.spelled("work-pi"),
  shown: "Pi",
  adapter: "pi",
  takes: "tag",
  signsIn: "none",
  underWay: [],
  accounts: [{ kind: "tag", name: "team", reset: null, spent: null }],
};

const STAGED: UpdateSnapshot = {
  revision: 2,
  phase: "staged",
  currentVersion: "0.0.1-alpha.85",
  version: "0.0.1-alpha.86",
  token: "staged-86",
  downloaded: null,
  total: null,
  message: null,
  notes: null,
  staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false },
  waiting: null,
  kept: null,
  refreshedFrom: null,
  build: "",
  running: "released",
  offered: null,
  page: null,
  offers: "released",
};

const updatesPort = (installed: string[]): UpdatesPort => ({
  state: async () => STAGED,
  install: async (token) => {
    installed.push(token);
    return STAGED;
  },
  cancel: async () => STAGED,
  switchNow: async () => STAGED,
  retry: async () => STAGED,
  choose: async () => STAGED,
  subscribe: async () => () => {},
  builds: async () => ({ kind: "same", build: "0.0.1-alpha.85+aaaaaaaaaaaa" }),
  restart: async () => {},
});

const daemon = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () =>
        answered([
          listedOf(
            "github.token",
            "GitHub token",
            { kind: "secret" },
            null,
            { kind: "chosen", at: HOME },
            null,
          ),
        ]),
      "settings.secret": () => answered({ kind: "done", done: {} }),
      "settings.removeSecret": () => answered({ kind: "done", done: {} }),
      "settings.listHere": () =>
        answered([
          listedOf(
            "files.editor",
            EDITOR,
            { kind: "text", trims: true },
            "",
            { kind: "default" },
            null,
          ),
          listedOf(
            "machines.linked",
            "Linked machines",
            { kind: "json" },
            { devbox: "tend-devbox" },
            { kind: "machine" },
            "it lets Tend reach and run on another machine",
          ),
        ]),
      "settings.changeHere": (choice) =>
        answered({ kind: "done", done: { written: choice.id } }),
      "settings.listOn": () => answered([]),
      "accounts.list": () => answered([PI]),
      "accounts.remove": () => answered({ kind: "done", done: {} }),
      "accounts.add": () => answered({ kind: "done", done: {} }),
      "accounts.schedule": () => answered({ kind: "done", done: {} }),
      "code.yours": () => answered({ kind: "unnamed", from: "here" }),
      "phone.state": () =>
        answered({
          on: true,
          relay: "https://relay.example",
          line: { kind: "up" },
          devices: [],
          pairing: null,
          ended: null,
          ask: null,
          relayHere: { kind: "off" },
        }),
      "phone.pair": () =>
        answered({
          code: "ABCD2345",
          link: "tend://pair?code=ABCD2345",
          ends: "2026-11-23T10:10:00.000Z",
        }),
    },
  });

type Client = ReturnType<typeof daemon>;

const asked = (client: Client, name: string) =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);

const onBoard = (
  client: Client,
  section: string,
  updates: UpdatesPort | null,
) =>
  act(async () =>
    drawnOnBoard(
      `root = Stack("stack", [${section}])`,
      settingsData(HOME, [], "mac", []),
      HOME,
      client.call,
      boardOf(client.call, HOME, RESTING_APPEARANCE, updates),
    ),
  );

const onPage = (client: Client, updates: UpdatesPort | null) =>
  act(async () =>
    drawnSettings(settingsData(HOME, [], "mac", []), {
      call: client.call,
      opensOn: AT_THE_TOP,
      appearance: RESTING_APPEARANCE,
      updates,
      onShown: () => {},
    }),
  );

const press = async (button: HTMLElement): Promise<void> => {
  await act(async () => void fireEvent.click(button));
};

const replaced = async (container: HTMLElement): Promise<void> => {
  const row = await waitFor(() => {
    const found = container.querySelector<HTMLElement>(
      '[data-setting="github.token"]',
    );
    if (found === null) throw new Error("the secret is not drawn yet");
    return found;
  });
  await press(
    within(row).getByRole("button", { name: "Replace GitHub token" }),
  );
  fireEvent.change(within(row).getByLabelText("GitHub token value"), {
    target: { value: WORDS },
  });
  await press(within(row).getByRole("button", { name: "Keep" }));
};

const typedEditor = async (container: HTMLElement): Promise<void> => {
  const field = await waitFor(() =>
    within(container).getByRole("textbox", { name: EDITOR }),
  );
  await act(
    async () => void fireEvent.change(field, { target: { value: "zed" } }),
  );
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
};

const askedTitle = async (view: {
  readonly getByRole: (role: string) => HTMLElement;
}): Promise<HTMLElement> => waitFor(() => view.getByRole("alertdialog"));

test("on a board, Replace on a kept secret asks first in words naming the secret and Home, and keeps it only once Change is pressed", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("gardens")', null);
  await replaced(view.container);
  const asking = await askedTitle(view);
  const before = asked(client, "settings.secret");
  await press(within(asking).getByRole("button", { name: "Change" }));
  await waitFor(() =>
    expect(asked(client, "settings.secret")).toEqual([
      { id: "github.token", value: WORDS },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.textContent?.includes("Every garden reads the secrets kept here."),
    asking.textContent?.includes(WORDS),
    before,
  ]).toEqual(["Replace GitHub token in Home?", true, false, []]);
});

test("on a board, Remove on a kept secret confirms as a critical row does, naming the secret and Home, and removes it only once Remove is pressed", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("gardens")', null);
  const row = await waitFor(() =>
    view.container.querySelector<HTMLElement>('[data-setting="github.token"]')!,
  );
  await press(within(row).getByRole("button", { name: "Remove GitHub token" }));
  const asking = await askedTitle(view);
  const before = asked(client, "settings.removeSecret");
  await press(within(asking).getByRole("button", { name: "Remove" }));
  await waitFor(() =>
    expect(asked(client, "settings.removeSecret")).toEqual([
      { id: "github.token" },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    before,
    view.queryAllByRole("alertdialog"),
  ]).toEqual(["Remove GitHub token from Home?", [], []]);
});

test("on a board, Cancel on that ask keeps no secret", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("gardens")', null);
  await replaced(view.container);
  await press(
    within(await askedTitle(view)).getByRole("button", { name: "Cancel" }),
  );
  expect([
    view.queryByRole("alertdialog"),
    asked(client, "settings.secret"),
  ]).toEqual([null, []]);
});

const ACCOUNT_GONE =
  "Every garden on this machine may spend its accounts. Where Safety's reviewer has no other account to run on, Safety turns off, and calls there run unchecked.";

test("on a board, Remove on an account asks first naming the account, its program, the machine and that Safety may turn off, and removes it only once Change is pressed", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("models")', null);
  await chooseForAccount(view.container, "work-pi", "team", "Remove");
  const asking = await askedTitle(view);
  const before = asked(client, "accounts.remove");
  await press(within(asking).getByRole("button", { name: "Change" }));
  await waitFor(() =>
    expect(asked(client, "accounts.remove")).toEqual([
      { machine: "mac", program: "work-pi", name: "team" },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.querySelector("p")?.textContent,
    before,
  ]).toEqual(["Remove team from Pi on this machine?", ACCOUNT_GONE, []]);
});

test("on the Settings page too, Remove on an account asks first, because Safety turns off where its reviewer has no other, and Cancel removes nothing", async () => {
  const client = daemon();
  const { view } = await onPage(client, updatesPort([]));
  await chooseForAccount(view.container, "work-pi", "team", "Remove");
  const asking = await askedTitle(view);
  await press(within(asking).getByRole("button", { name: "Cancel" }));
  expect([
    asking.getAttribute("aria-label"),
    asking.querySelector("p")?.textContent,
    asked(client, "accounts.remove"),
    view.queryByRole("alertdialog"),
  ]).toEqual(["Remove team from Pi on this machine?", ACCOUNT_GONE, [], null]);
});

test("on a board, Cancel on adding an account keeps the form open with the name typed, and adds nothing", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("models")', null);
  await chooseForAccount(view.container, "work-pi", "Pi", "Add key tag");
  fireEvent.change(view.getByRole("textbox", { name: "New Pi key tag name" }), {
    target: { value: "night" },
  });
  await press(view.getByRole("button", { name: "Add" }));
  const title = (await askedTitle(view)).getAttribute("aria-label");
  await press(
    within(view.getByRole("alertdialog")).getByRole("button", {
      name: "Cancel",
    }),
  );
  expect([
    title,
    (
      view.getByRole("textbox", {
        name: "New Pi key tag name",
      }) as HTMLInputElement
    ).value,
    asked(client, "accounts.add"),
  ]).toEqual(["Add night to Pi on this machine?", "night", []]);
});

test("on a board, Cancel on a daily reset keeps its editor open, and schedules nothing", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("models")', null);
  await chooseForAccount(view.container, "work-pi", "team", "Set daily reset");
  const editor = view.container.querySelector<HTMLElement>(
    "[data-account-schedule]",
  )!;
  await press(within(editor).getByRole("button", { name: "Save" }));
  await press(
    within(await askedTitle(view)).getByRole("button", { name: "Cancel" }),
  );
  expect([
    view.container.querySelector("[data-account-schedule]") !== null,
    asked(client, "accounts.schedule"),
  ]).toEqual([true, []]);
});

test("on a board, Refresh asks first and Cancel installs nothing", async () => {
  const client = daemon();
  const installed: string[] = [];
  const { view } = await onBoard(
    client,
    'JobSection("look")',
    updatesPort(installed),
  );
  await press(
    await waitFor(() => view.getByRole("button", { name: "Refresh" })),
  );
  const asking = await askedTitle(view);
  const title = asking.getAttribute("aria-label");
  await press(within(asking).getByRole("button", { name: "Cancel" }));
  expect([
    title,
    asking.textContent?.includes(
      "Tend restarts for every garden on this machine.",
    ),
    view.queryByRole("alertdialog"),
    installed,
  ]).toEqual(["Refresh Tend to use the new version?", true, null, []]);
});

test("on a board, a machine's setting that is not critical asks first, naming the setting, the machine and the new value", async () => {
  const client = daemon();
  const { view } = await onBoard(client, "MachinesSection()", null);
  await typedEditor(view.container);
  const asking = await askedTitle(view);
  const before = asked(client, "settings.changeHere");
  await press(within(asking).getByRole("button", { name: "Change" }));
  await waitFor(() =>
    expect(asked(client, "settings.changeHere")).toEqual([
      { id: "files.editor", value: "zed", was: null },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.textContent?.includes(
      "It changes this machine for every garden on it.",
    ),
    before,
  ]).toEqual([`Change ${EDITOR} on this computer to zed?`, true, []]);
});

test("on a board, removing a linked machine confirms once, in its own words, and then writes", async () => {
  const client = daemon();
  const { view } = await onBoard(client, "MachinesSection()", null);
  const row = await waitFor(() => {
    const found = view.container.querySelector<HTMLElement>(
      '[data-linked-machine="devbox"]',
    );
    if (found === null) throw new Error("the linked machine is not drawn yet");
    return found;
  });
  await press(within(row).getByRole("button", { name: "Remove devbox" }));
  const asking = view
    .getAllByRole("alertdialog")
    .map((one) => one.getAttribute("aria-label"));
  await press(
    within(view.getByRole("alertdialog")).getByRole("button", {
      name: "Remove devbox",
    }),
  );
  await act(async () => {});
  expect([
    asking,
    view.queryAllByRole("alertdialog"),
    asked(client, "settings.changeHere"),
  ]).toEqual([
    ["Remove devbox?"],
    [],
    [{ id: "machines.linked", value: {}, was: null }],
  ]);
});

test("on a board, Pair a phone asks first naming the machine, and makes no code until Change is pressed", async () => {
  const client = daemon();
  const { view } = await onBoard(client, 'JobSection("machines")', null);
  await press(
    await waitFor(() => view.getByRole("button", { name: "Pair a phone" })),
  );
  const asking = await askedTitle(view);
  const before = asked(client, "phone.pair");
  await press(within(asking).getByRole("button", { name: "Change" }));
  await waitFor(() =>
    expect(asked(client, "phone.pair")).toEqual([{ machine: "mac" }]),
  );
  expect([asking.getAttribute("aria-label"), before]).toEqual([
    "Pair a phone with this machine?",
    [],
  ]);
});

test("on the Settings page, Replace, a machine's setting and Refresh each write at once, with no ask", async () => {
  const client = daemon();
  const installed: string[] = [];
  const { view } = await onPage(client, updatesPort(installed));
  await replaced(view.container);
  await typedEditor(view.container);
  await press(
    await waitFor(() => view.getByRole("button", { name: "Refresh" })),
  );
  await waitFor(() =>
    expect([
      asked(client, "settings.secret").length,
      asked(client, "settings.changeHere").length,
      installed,
    ]).toEqual([1, 1, ["staged-86"]]),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
});
