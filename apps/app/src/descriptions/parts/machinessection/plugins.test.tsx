import "../../../../test-support/dom";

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
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  RoleId,
  RUNS_WITH_ALL,
  SettingId,
  TendyId,
  ToolkitId,
  type ListedSetting,
  type PluginSheet,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { toolkitHelp } from "../../../../../../packages/protocol/src/toolkit-help";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";
import { PLUGIN_LABEL } from "../../../settings/plugins";
import { YOUR_FOLDER_EVERY_MS } from "../../../settings/your-folder";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const FOLDER = "/Users/you/tend-code";
const SOURCE = "/Users/someone/lamps";
const SHA = "ab".repeat(32);

const SHEET: PluginSheet = {
  kind: "install",
  name: "Lamps",
  version: "1.0.0",
  from: `the folder ${SOURCE}`,
  files: ["roles/lighter.ts", "toolkits/lamp.ts"],
  toolkits: [ToolkitId.spelled("lamp")],
  roles: [RoleId.spelled("lighter")],
  press: {
    kind: "install",
    source: { kind: "folder", path: SOURCE },
    sha256: SHA,
  },
};

const LOADED = {
  kind: "current",
  plugins: [],
  from: "here",
  notes: [],
  refused: [],
  folder: FOLDER,
  roles: [],
  toolkits: ["Kettle"],
};

type Script = {
  readonly look: () => unknown;
  readonly press: () => unknown;
  readonly yours: unknown;
};

const daemonWith = (script: Script) => {
  const listed: ListedSetting[] = [
    {
      setting: {
        id: SettingId.spelled("code.own"),
        path: [],
        label: "Your folder of toolkits/ and roles/",
        control: { kind: "text", trims: false },
        value: FOLDER,
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "machine" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: null,
      default: "",
      items: null,
    },
  ];
  return fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listed),
      "settings.listOn": () => answered([]),
      "accounts.list": () => answered([]),
      "code.yours": () => answered(script.yours),
      "plugins.look": () => answered(script.look()),
      "plugins.press": () => answered(script.press()),
      "tendies.say": () =>
        answered({ kind: "done", done: { delivered: true } }),
    },
  });
};

const opened = async (client: ReturnType<typeof daemonWith>) => {
  await act(async () =>
    drawnSettings(settingsData(HOME, [], "mac", []), {
      call: client.call,
      opensOn: atJob("machines"),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  await waitFor(() =>
    expect(
      document.querySelector('[data-your-folder="mac"]')?.textContent,
    ).toContain("Loaded."),
  );
  return document.querySelector('[data-your-folder="mac"]') as HTMLElement;
};

const lookedAt = async (folder: HTMLElement, plugin: string) => {
  const field = within(folder).getByRole("textbox", { name: PLUGIN_LABEL });
  await act(
    async () => void fireEvent.change(field, { target: { value: plugin } }),
  );
  await act(
    async () =>
      void fireEvent.click(
        within(folder).getByRole("button", { name: "Look at it" }),
      ),
  );
};

const callsOf = (client: ReturnType<typeof daemonWith>, name: string) =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);

describe("installing a plugin from this machine's settings", () => {
  test("on a phone the plugin field and its press are as tall as the foot's presses", async () => {
    const folder = await opened(
      daemonWith({
        look: () => ({ kind: "done", done: { sheet: SHEET } }),
        press: () => ({ kind: "done", done: {} }),
        yours: LOADED,
      }),
    );
    const touchHeight = (one: HTMLElement): boolean =>
      one.className.split(/\s+/).includes("touch:min-h-11");
    expect(
      [
        within(folder).getByRole("textbox", { name: PLUGIN_LABEL }),
        within(folder).getByRole("button", { name: "Look at it" }),
      ].map(touchHeight),
    ).toEqual([true, true]);
  });

  test("looking shows what the plugin places before anything is written, and the press installs exactly what was shown", async () => {
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: SHEET } }),
      press: () => ({
        kind: "done",
        done: {
          installed: { name: "Lamps", version: "1.0.0", files: SHEET.files },
        },
      }),
      yours: LOADED,
    });
    const folder = await opened(client);
    await lookedAt(folder, ` ${SOURCE} `);
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    const shown = [
      sheet.textContent?.includes(`From the folder ${SOURCE}.`),
      sheet.textContent?.includes(
        "It says it brings the toolkit lamp, and the role lighter.",
      ),
      sheet.textContent?.includes(RUNS_WITH_ALL),
      within(sheet)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ];
    const pressedBefore = callsOf(client, "plugins.press").length;
    await act(
      async () =>
        void fireEvent.click(
          within(sheet).getByRole("button", { name: "Install" }),
        ),
    );
    await waitFor(() =>
      expect(folder.textContent).toContain(
        "Installed Lamps 1.0.0 in your folder.",
      ),
    );
    expect([
      shown,
      callsOf(client, "plugins.look"),
      pressedBefore,
      callsOf(client, "plugins.press"),
      within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" }),
    ]).toEqual([
      [true, true, true, ["roles/lighter.ts", "toolkits/lamp.ts"]],
      [{ kind: "install", wanted: { kind: "folder", path: SOURCE } }],
      0,
      [SHEET.press],
      null,
    ]);
  });

  test("Install and Update carry the glyph the board card gives them", async () => {
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: SHEET } }),
      press: () => ({
        kind: "done",
        done: {
          installed: { name: "Lamps", version: "1.0.0", files: SHEET.files },
        },
      }),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const row = await waitFor(() => rowOf(folder, "Reviewers"));
    await lookedAt(folder, SOURCE);
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    const glyphOf = (button: HTMLElement): string | null =>
      button.querySelector("[data-glyph]")?.getAttribute("data-glyph") ?? null;
    expect([
      glyphOf(within(sheet).getByRole("button", { name: "Install" })),
      glyphOf(within(row).getByRole("button", { name: "Update" })),
    ]).toEqual(["play", "play"]);
  });

  test("a git address is looked at as a git address, and a refused look is said in its words with nothing to press", async () => {
    const why =
      "Lamps brings the toolkit lamp, and Lamp, a toolkit in your folder, has that id: Tend places nothing of it, so give one of them an id of its own";
    const client = daemonWith({
      look: () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why },
      }),
      press: () => ({ kind: "done", done: {} }),
      yours: LOADED,
    });
    const folder = await opened(client);
    await lookedAt(folder, "https://example.com/someone/lamps.git");
    await waitFor(() => expect(folder.textContent).toContain(why));
    expect([
      callsOf(client, "plugins.look"),
      within(folder).queryByRole("button", { name: "Install" }),
      callsOf(client, "plugins.press"),
    ]).toEqual([
      [
        {
          kind: "install",
          wanted: {
            kind: "git",
            address: "https://example.com/someone/lamps.git",
            folder: ".",
          },
        },
      ],
      null,
      [],
    ]);
  });

  test("Not now puts the sheet away and nothing is pressed; a refused press is said in its words", async () => {
    const why =
      "The files in the folder lamps are not the ones you were shown: look at the plugin again before installing it";
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: SHEET } }),
      press: () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why },
      }),
      yours: LOADED,
    });
    const folder = await opened(client);
    await lookedAt(folder, SOURCE);
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(sheet).getByRole("button", { name: "Not now" }),
        ),
    );
    const away = [
      within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" }),
      callsOf(client, "plugins.press").length,
    ];
    await lookedAt(folder, SOURCE);
    const again = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(again).getByRole("button", { name: "Install" }),
        ),
    );
    await waitFor(() => expect(folder.textContent).toContain(why));
    expect([away, callsOf(client, "plugins.press").length]).toEqual([
      [null, 0],
      1,
    ]);
  });

  test("Escape and Not now close the install sheet and return focus to Look at it", async () => {
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: SHEET } }),
      press: () => ({ kind: "done", done: {} }),
      yours: LOADED,
    });
    const folder = await opened(client);
    const look = within(folder).getByRole("button", { name: "Look at it" });
    const field = within(folder).getByRole("textbox", { name: PLUGIN_LABEL });
    await act(
      async () => void fireEvent.change(field, { target: { value: SOURCE } }),
    );
    look.focus();
    await act(async () => void fireEvent.click(look));
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    expect(sheet.contains(document.activeElement)).toBe(true);
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement as HTMLElement, {
          key: "Escape",
        }),
    );
    expect(
      within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" }),
    ).toBeNull();
    expect(document.activeElement).toBe(look);
    await act(async () => void fireEvent.click(look));
    const reopened = await waitFor(() =>
      within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(reopened).getByRole("button", { name: "Not now" }),
        ),
    );
    expect(
      within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" }),
    ).toBeNull();
    expect(document.activeElement).toBe(look);
  });
});

const PLACED = {
  name: "Reviewers",
  version: "0.1.0",
  from: "https://example.com/someone/garden-tools.git, at commit 0123456789",
  state: "as-placed",
};

const WITH_REVIEWERS = { ...LOADED, plugins: [PLACED] };

const UPDATE: PluginSheet = {
  kind: "update",
  name: "Reviewers",
  was: "0.1.0",
  version: "0.2.0",
  from: "https://example.com/someone/garden-tools.git, at commit fedcba9876",
  changes: [
    { file: "toolkits/reviewers/extra.ts", change: "added" },
    { file: "toolkits/reviewers/words.ts", change: "changed" },
  ],
  press: {
    kind: "update",
    name: "Reviewers",
    source: {
      kind: "git",
      address: "https://example.com/someone/garden-tools.git",
      revision: "fedcba9876543210fedcba9876543210fedcba98",
      folder: ".",
    },
    sha256: SHA,
  },
};

const REMOVE: PluginSheet = {
  kind: "remove",
  name: "Reviewers",
  version: "0.1.0",
  files: ["toolkits/reviewers/index.ts"],
  carried: ["In the garden Kitchen, Builder carries Reviewers."],
  changed: false,
  press: { kind: "remove", name: "Reviewers", sha256: SHA },
};

const rowOf = (folder: HTMLElement, name: string): HTMLElement =>
  folder.querySelector(`[data-plugin=${CSS.escape(name)}]`) as HTMLElement;

describe("updating and removing a plugin from this machine's settings", () => {
  test("each plugin's row says where it came from, and its Update shows what changes before the press updates exactly that", async () => {
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: UPDATE } }),
      press: () => ({
        kind: "done",
        done: { updated: { name: "Reviewers", version: "0.2.0" } },
      }),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const row = await waitFor(() => rowOf(folder, "Reviewers"));
    const said = row.textContent;
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: "Update" }),
        ),
    );
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", {
        name: "Update Reviewers from 0.1.0 to 0.2.0",
      }),
    );
    const listed = within(sheet)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    const pressedBefore = callsOf(client, "plugins.press").length;
    await act(
      async () =>
        void fireEvent.click(
          within(sheet).getByRole("button", { name: "Update" }),
        ),
    );
    await waitFor(() =>
      expect(folder.textContent).toContain("Updated Reviewers to 0.2.0."),
    );
    expect([
      said?.includes("Reviewers 0.1.0"),
      said?.includes(`From ${PLACED.from}, as it was placed.`),
      callsOf(client, "plugins.look"),
      listed,
      pressedBefore,
      callsOf(client, "plugins.press"),
    ]).toEqual([
      true,
      true,
      [{ kind: "update", name: "Reviewers" }],
      [
        "toolkits/reviewers/extra.ts, added",
        "toolkits/reviewers/words.ts, changed",
      ],
      0,
      [UPDATE.press],
    ]);
  });

  test("an unchanged plugin offers an update and a separate, cancellable question to Home", async () => {
    const client = daemonWith({
      look: () => ({}),
      press: () => ({}),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const row = within(rowOf(folder, "Reviewers"));
    expect(row.getByRole("button", { name: "Update" })).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: "Ask Home" }));
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain(
      toolkitHelp({
        kind: "installed",
        name: PLACED.name,
        source: PLACED.from,
        reason: "",
      }),
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(callsOf(client, "tendies.say")).toEqual([]);
    expect(callsOf(client, "plugins.look")).toEqual([]);
  });

  test("a copy changed by hand can ask Home to preserve its edits without fetching or replacing anything", async () => {
    const changed = {
      ...PLACED,
      state: "changed",
      from: "https://a:secret@example.test/reviewers.git, at commit 0123456789",
    };
    const client = daemonWith({
      look: () => ({}),
      press: () => ({}),
      yours: { ...LOADED, plugins: [changed] },
    });
    const folder = await opened(client);
    const row = within(rowOf(folder, changed.name));
    expect(row.queryByRole("button", { name: "Update" })).toBeNull();
    expect(row.getByRole("button", { name: "Remove" })).toBeTruthy();
    expect(folder.textContent).not.toContain("secret@");
    const words = toolkitHelp({
      kind: "edited",
      name: changed.name,
      source: changed.from,
      reason: "",
    });
    fireEvent.click(row.getByRole("button", { name: "Ask Home" }));
    expect(callsOf(client, "tendies.say")).toEqual([]);
    const sheet = within(document.body).getByRole("alertdialog");
    expect(sheet.textContent).toContain(words);
    expect(sheet.textContent).not.toContain("secret");
    const send = within(sheet).getByRole("button", { name: "Send to Home" });
    await act(async () => {
      fireEvent.click(send);
      fireEvent.click(send);
    });
    expect(callsOf(client, "tendies.say")).toEqual([
      {
        tendy: HOME,
        words,
        id: expect.any(String),
        goes: "after",
        files: [],
        pointed: [],
      },
    ]);
    expect([
      ...callsOf(client, "plugins.look"),
      ...callsOf(client, "plugins.press"),
    ]).toEqual([]);
  });

  test("a copy edited since the last read can still refuse an update, showing the reason", async () => {
    const why =
      "you changed Reviewers by hand since it was placed, so Tend keeps your edit and does not update it: remove it and install it again to take its source's files, which deletes your edit";
    const client = daemonWith({
      look: () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why },
      }),
      press: () => ({ kind: "done", done: {} }),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const row = await waitFor(() => rowOf(folder, "Reviewers"));
    const said = row.textContent;
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: "Update" }),
        ),
    );
    await waitFor(() => expect(folder.textContent).toContain(why));
    expect([
      said?.includes("as it was placed."),
      within(folder).queryAllByRole("region").length,
      callsOf(client, "plugins.press"),
    ]).toEqual([true, 0, []]);
  });

  test("an open update preview closes when the next folder reading reports a local edit", async () => {
    const plugin = { ...PLACED };
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: UPDATE } }),
      press: () => ({}),
      yours: { ...LOADED, plugins: [plugin] },
    });
    const { clock } = await act(async () =>
      drawnSettings(settingsData(HOME, [], "mac", []), {
        call: client.call,
        opensOn: atJob("machines"),
        appearance: RESTING_APPEARANCE,
        updates: null,
        onShown: () => {},
      }),
    );
    const row = document.querySelector<HTMLElement>(
      '[data-plugin="Reviewers"]',
    )!;
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: "Update" }),
        ),
    );
    const title = "Update Reviewers from 0.1.0 to 0.2.0";
    expect(
      within(document.body).getByRole("region", { name: title }),
    ).toBeTruthy();
    plugin.state = "changed";
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS));
    expect(
      within(document.body).queryByRole("region", { name: title }),
    ).toBeNull();
    expect(within(row).queryByRole("button", { name: "Update" })).toBeNull();
    expect(within(row).getByRole("button", { name: "Ask Home" })).toBeTruthy();
    expect(callsOf(client, "plugins.press")).toEqual([]);
  });

  test("while a plugin's Update or Remove sheet is open, its row no longer offers Update and Remove, so each word shows once", async () => {
    const shownWith = async (
      sheet: PluginSheet,
      word: string,
    ): Promise<readonly [number, boolean]> => {
      const client = daemonWith({
        look: () => ({ kind: "done", done: { sheet } }),
        press: () => ({ kind: "done", done: {} }),
        yours: WITH_REVIEWERS,
      });
      const folder = await opened(client);
      const row = await waitFor(() => rowOf(folder, "Reviewers"));
      await act(
        async () =>
          void fireEvent.click(within(row).getByRole("button", { name: word })),
      );
      await waitFor(() => within(folder).getByRole("region"));
      const seen = [
        within(folder).getAllByRole("button", { name: word }).length,
        within(rowOf(folder, "Reviewers")).queryByRole("button", {
          name: word === "Update" ? "Remove" : "Update",
        }) === null,
      ] as const;
      cleanup();
      return seen;
    };
    expect([
      await shownWith(UPDATE, "Update"),
      await shownWith(REMOVE, "Remove"),
    ]).toEqual([
      [1, true],
      [1, true],
    ]);
  });

  test("the plugin field sits under a visible heading, with its label shown beside it", async () => {
    const folder = await opened(
      daemonWith({
        look: () => ({ kind: "done", done: { sheet: SHEET } }),
        press: () => ({ kind: "done", done: {} }),
        yours: LOADED,
      }),
    );
    const group = within(folder).getByRole("group", { name: "Plugins" });
    const field = within(group).getByRole("textbox", { name: PLUGIN_LABEL });
    expect([
      within(group).getByText("Plugins").tagName,
      within(group).getByText(PLUGIN_LABEL).tagName,
      field.id === within(group).getByText(PLUGIN_LABEL).getAttribute("for"),
    ]).toEqual(["P", "LABEL", true]);
  });

  test("Remove says which gardens' roles carry it and every file it deletes before the press removes it", async () => {
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: REMOVE } }),
      press: () => ({
        kind: "done",
        done: { removed: { name: "Reviewers", files: REMOVE.files } },
      }),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const row = await waitFor(() => rowOf(folder, "Reviewers"));
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: "Remove" }),
        ),
    );
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Remove Reviewers 0.1.0" }),
    );
    const shown = [
      sheet.textContent?.includes(
        "In the garden Kitchen, Builder carries Reviewers.",
      ),
      within(sheet)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ];
    await act(
      async () =>
        void fireEvent.click(
          within(sheet).getByRole("button", { name: "Remove" }),
        ),
    );
    await waitFor(() =>
      expect(folder.textContent).toContain(
        "Removed Reviewers from your folder.",
      ),
    );
    expect([
      shown,
      callsOf(client, "plugins.look"),
      callsOf(client, "plugins.press"),
    ]).toEqual([
      [true, ["toolkits/reviewers/index.ts"]],
      [{ kind: "remove", name: "Reviewers" }],
      [REMOVE.press],
    ]);
  });

  test("Escape and Not now close Update and Remove sheets and return focus to the row press that opened them", async () => {
    let next: PluginSheet = UPDATE;
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: next } }),
      press: () => ({ kind: "done", done: {} }),
      yours: WITH_REVIEWERS,
    });
    const folder = await opened(client);
    const update = within(rowOf(folder, "Reviewers")).getByRole("button", {
      name: "Update",
    });
    update.focus();
    await act(async () => void fireEvent.click(update));
    const sheet = await waitFor(() =>
      within(folder).getByRole("region", {
        name: "Update Reviewers from 0.1.0 to 0.2.0",
      }),
    );
    expect(sheet.contains(document.activeElement)).toBe(true);
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement as HTMLElement, {
          key: "Escape",
        }),
    );
    expect(
      within(folder).queryByRole("region", {
        name: "Update Reviewers from 0.1.0 to 0.2.0",
      }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      within(rowOf(folder, "Reviewers")).getByRole("button", {
        name: "Update",
      }),
    );
    next = REMOVE;
    const remove = within(rowOf(folder, "Reviewers")).getByRole("button", {
      name: "Remove",
    });
    remove.focus();
    await act(async () => void fireEvent.click(remove));
    const removeSheet = await waitFor(() =>
      within(folder).getByRole("region", { name: "Remove Reviewers 0.1.0" }),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(removeSheet).getByRole("button", { name: "Not now" }),
        ),
    );
    expect(
      within(folder).queryByRole("region", { name: "Remove Reviewers 0.1.0" }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      within(rowOf(folder, "Reviewers")).getByRole("button", {
        name: "Remove",
      }),
    );
  });

  test("each sheet opens with focus on Not now, so a held or repeated Enter never installs, updates or removes", async () => {
    const focusedOn = async (
      sheet: PluginSheet,
      opener: string,
    ): Promise<readonly [string, number]> => {
      const client = daemonWith({
        look: () => ({ kind: "done", done: { sheet } }),
        press: () => ({ kind: "done", done: {} }),
        yours: WITH_REVIEWERS,
      });
      const folder = await opened(client);
      await waitFor(() => rowOf(folder, "Reviewers"));
      if (opener === "Look at it") await lookedAt(folder, SOURCE);
      else
        await act(
          async () =>
            void fireEvent.click(
              within(rowOf(folder, "Reviewers")).getByRole("button", {
                name: opener,
              }),
            ),
        );
      await waitFor(() => within(folder).getByRole("region"));
      const seen = [
        document.activeElement?.textContent ?? "",
        callsOf(client, "plugins.press").length,
      ] as const;
      cleanup();
      return seen;
    };
    expect([
      await focusedOn(SHEET, "Look at it"),
      await focusedOn(UPDATE, "Update"),
      await focusedOn(REMOVE, "Remove"),
    ]).toEqual([
      ["Not now", 0],
      ["Not now", 0],
      ["Not now", 0],
    ]);
  });

  test("after a press is answered or refused, focus goes back to the press that opened the sheet, and to Look at it once a removed plugin's row is gone", async () => {
    const refusal = {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "The files are not the ones you were shown",
      },
    };
    const focusAfter = async (
      sheet: PluginSheet,
      answer: unknown,
      opener: string,
    ): Promise<string | null> => {
      const client = daemonWith({
        look: () => ({ kind: "done", done: { sheet } }),
        press: () => answer,
        yours: WITH_REVIEWERS,
      });
      const folder = await opened(client);
      await waitFor(() => rowOf(folder, "Reviewers"));
      if (opener === "Look at it") await lookedAt(folder, SOURCE);
      else
        await act(
          async () =>
            void fireEvent.click(
              within(rowOf(folder, "Reviewers")).getByRole("button", {
                name: opener,
              }),
            ),
        );
      const open = await waitFor(() => within(folder).getByRole("region"));
      await act(
        async () =>
          void fireEvent.click(
            within(open).getAllByRole("button")[0] as HTMLElement,
          ),
      );
      await waitFor(() =>
        expect(within(folder).queryAllByRole("region").length).toBe(0),
      );
      const focused = document.activeElement;
      const where =
        focused === within(folder).getByRole("button", { name: "Look at it" })
          ? "Look at it"
          : `${focused?.closest("[data-plugin]")?.getAttribute("data-plugin") ?? "the page"} ${focused?.tagName === "BUTTON" ? focused.textContent : ""}`;
      cleanup();
      return where;
    };
    expect([
      await focusAfter(
        SHEET,
        {
          kind: "done",
          done: {
            installed: { name: "Lamps", version: "1.0.0", files: SHEET.files },
          },
        },
        "Look at it",
      ),
      await focusAfter(SHEET, refusal, "Look at it"),
      await focusAfter(
        UPDATE,
        {
          kind: "done",
          done: { updated: { name: "Reviewers", version: "0.2.0" } },
        },
        "Update",
      ),
      await focusAfter(UPDATE, refusal, "Update"),
      await focusAfter(
        REMOVE,
        {
          kind: "done",
          done: { removed: { name: "Reviewers", files: REMOVE.files } },
        },
        "Remove",
      ),
      await focusAfter(REMOVE, refusal, "Remove"),
    ]).toEqual([
      "Look at it",
      "Look at it",
      "Reviewers Update",
      "Reviewers Update",
      "Look at it",
      "Reviewers Remove",
    ]);
  });

  test("a plugin whose name holds a quote and a bracket closes its sheet on Escape with focus back on its Update", async () => {
    const odd = 'Lamp "Pro" [two]';
    const client = daemonWith({
      look: () => ({ kind: "done", done: { sheet: { ...UPDATE, name: odd } } }),
      press: () => ({ kind: "done", done: {} }),
      yours: { ...LOADED, plugins: [{ ...PLACED, name: odd }] },
    });
    const folder = await opened(client);
    const update = await waitFor(() =>
      within(rowOf(folder, odd)).getByRole("button", { name: "Update" }),
    );
    await act(async () => void fireEvent.click(update));
    const sheet = await waitFor(() => within(folder).getByRole("region"));
    await act(
      async () =>
        void fireEvent.keyDown(
          within(sheet).getByRole("button", { name: "Not now" }),
          { key: "Escape" },
        ),
    );
    expect([
      within(folder).queryAllByRole("region").length,
      document.activeElement ===
        within(rowOf(folder, odd)).getByRole("button", { name: "Update" }),
    ]).toEqual([0, true]);
  });
});
