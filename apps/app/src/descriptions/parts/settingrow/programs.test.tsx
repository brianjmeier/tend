import {
  changedChoices,
  changedThrough,
} from "../../../../test-support/settings-change";
import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { frame, openMenu } from "../../../../test-support/dom";

import {
  answered,
  fakeClient,
  type FakeClient,
  type Frame,
} from "../../../../../../packages/client/src/fake";
import {
  Effort,
  isRecord,
  ModelId,
  ProgramName,
  SettingId,
  TendyId,
  type Json,
  type ListedSetting,
  type Pickable,
  type PicksOf,
  type PickAsked,
  type SettingChoice,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { PROGRAMS_LIST } from "../../../../../../packages/programs/src/entries";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  markBeside,
  markOf,
  PLAIN,
  THREE_KINDS,
} from "../../../../test-support/program-marks";
import { UNSAID } from "../../../../test-support/picker";
import {
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const NOW = Date.parse("2026-11-18T10:00:00.000Z");
const CHECKED = "2026-11-18T09:55:00.000Z";

const NEW_MAP = { name: "", serves: [], start: null, cards: [], lines: [] };

const CLAUDE = {
  name: "claude",
  kind: "claude-code",
  machine: "local",
  executable: "/opt/claude",
  on: true,
};
const PI = {
  name: "work-pi",
  kind: "pi",
  machine: "local",
  executable: "/opt/pi",
  on: true,
};
const FAR = {
  name: "far-pi",
  kind: "pi",
  machine: "devbox",
  executable: "/opt/pi",
  on: true,
};

const OPUS = {
  id: ModelId.spelled("opus-x"),
  name: "Opus X",
  efforts: [Effort.spelled("low"), Effort.spelled("high")],
  defaultEffort: Effort.spelled("high"),
  preferred: true,
  ...UNSAID,
};
const HAIKU = {
  id: ModelId.spelled("haiku-x"),
  name: "Haiku X",
  efforts: [],
  defaultEffort: null,
  preferred: false,
  ...UNSAID,
};

const OFFERS: Readonly<Record<string, Pickable>> = {
  local: {
    entries: [
      {
        name: ProgramName.spelled("claude"),
        kind: "claude-code",
        shown: "Claude Code",
        on: true,
        models: {
          listed: { models: [OPUS, HAIKU], at: CHECKED },
          failed: null,
        },
        accounts: [{ kind: "home", name: "work" }],
      },
      {
        name: ProgramName.spelled("work-pi"),
        kind: "pi",
        shown: "Pi",
        on: true,
        models: {
          listed: null,
          failed: { why: "pi is signed out", at: CHECKED },
        },
        accounts: [],
      },
    ],
    ladders: [],
    maps: [],
    banned: [],
  },
  devbox: {
    entries: [
      {
        name: ProgramName.spelled("far-pi"),
        kind: "pi",
        shown: "Pi",
        on: true,
        models: null,
        accounts: [],
      },
    ],
    ladders: [],
    maps: [],
    banned: [],
  },
};

const FOUND: Readonly<Record<string, Json>> = {
  local: [
    {
      kind: "found",
      adapter: "claude-code",
      called: "Claude Code",
      path: "/opt/claude",
    },
    { kind: "missing", adapter: "pi", called: "Pi" },
    { kind: "missing", adapter: "opencode", called: "OpenCode" },
  ],
  devbox: [
    { kind: "missing", adapter: "claude-code", called: "Claude Code" },
    { kind: "found", adapter: "pi", called: "Pi", path: "/far/pi" },
    { kind: "missing", adapter: "opencode", called: "OpenCode" },
  ],
};

const own = (value: Json): ListedSetting["items"] =>
  (value as Json[]).map((item) => ({
    value: item,
    from: { kind: "chosen", at: HOME },
  }));

type Held = { programs: Json; ladders: Json };

const daemon = (
  held: Held,
  refuse: (choice: SettingChoice) => string | null,
) => {
  const listed = (): ListedSetting[] => [
    {
      setting: {
        id: SettingId.spelled("programs"),
        path: [],
        label: "Programs",
        control: { kind: "programs", list: PROGRAMS_LIST },
        value: held.programs,
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: [],
      default: [],
      items: own(held.programs),
    },
    {
      setting: {
        id: SettingId.spelled("models.ladders"),
        path: [],
        label: "Model defaults",
        control: {
          kind: "fallbacks",
          list: {
            kind: "list",
            titledBy: "name",
            shows: [],
            starts: NEW_MAP,
            fields: [
              {
                path: ["name"],
                label: "Name",
                control: { kind: "text", trims: false },
                when: null,
              },
            ],
          },
        },
        value: held.ladders,
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: [],
      default: [],
      items: own(held.ladders),
    },
  ];
  const client: FakeClient = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed()),
      "settings.change": changedThrough((choice): Frame => {
        const why = refuse(choice);
        if (why !== null)
          return answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why },
          });
        if (choice.id === "programs") held.programs = choice.value;
        else held.ladders = choice.value;
        return answered({ kind: "done", done: { written: choice.id } });
      }),
      "tendy.options": ({ of }: { of: PicksOf }) => {
        if (of.kind !== "garden") throw new Error("expected a garden");
        return answered({
          kind: "done",
          done: {
            options: {
              machine: of.machine,
              catalog: OFFERS[of.machine]!,
              current: null,
              custom: false,
              temporary: false,
              order: { models: [], accounts: [] },
              inherited: { models: [], accounts: [] },
              available: [],
              next: null,
              issue: null,
            },
          },
        });
      },
      "tendy.pick": ({ tendy, change }: PickAsked) => {
        if (change.kind !== "defaults")
          throw new Error("expected a defaults change");
        const why = refuse({
          tendy,
          id: SettingId.spelled("models.ladders"),
          path: [],
          value: change.value,
        });
        if (why)
          return answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why },
          });
        held.ladders = change.value;
        return answered({ kind: "done", done: { written: "models.ladders" } });
      },
      "machines.programs": (asked: { readonly machine: string }) =>
        answered(FOUND[asked.machine] ?? []),
    },
  });
  const writes = (): readonly SettingChoice[] => changedChoices(client.calls);
  return { client, writes };
};

const NOBODY = (): null => null;

const opened = async (client: FakeClient) => {
  const data = settingsData(HOME, [], "local", ["devbox"]);
  const drawn = await act(async () =>
    drawnSettings(data, {
      call: client.call,
      opensOn: atJob("gardens"),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  await act(async () => void drawn.movedTo(data, NOW));
  const view = drawn.view;
  await waitFor(() =>
    expect(document.querySelector('[data-setting="programs"]')).not.toBeNull(),
  );
  return view;
};

const programRow = (name: string): HTMLElement =>
  document.querySelector(`[data-program="${name}"]`) as HTMLElement;

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

describe("Settings › Programs", () => {
  test("each program is a row: its name, then one line of its kind in the words its machine's reading gives, its path, and what it offers, why its last ask failed, or that it was never asked, with on or off as a switch", async () => {
    const { client } = daemon(
      { programs: [CLAUDE, PI, FAR], ladders: [] },
      NOBODY,
    );
    await opened(client);
    await waitFor(() =>
      expect(programRow("far-pi").textContent).toContain(
        "Not asked for its models yet",
      ),
    );
    expect(within(programRow("claude")).getByText("Claude Code")).toBeDefined();
    await waitFor(() =>
      expect(
        within(programRow("claude")).getByText("/opt/claude"),
      ).toBeDefined(),
    );
    expect(
      [
        within(programRow("work-pi")).getByText("/opt/pi"),
        within(programRow("far-pi")).getByText("/opt/pi"),
      ].length,
    ).toBe(2);
    expect(
      within(programRow("claude"))
        .getByRole("switch", { name: "Claude Code is on" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      ["claude", "work-pi", "far-pi"].map((name) => [
        within(programRow(name)).getByRole("status").textContent,
        within(programRow(name))
          .getByRole("status")
          .closest("[data-row-sub]") !== null,
        programRow(name).querySelectorAll("[data-row-sub]").length,
      ]),
    ).toEqual([
      ["2 models · checked 5m ago", true, 1],
      ["Its last ask for models failed: pi is signed out", true, 1],
      ["Not asked for its models yet", true, 1],
    ]);
    expect(
      [programRow("claude"), programRow("work-pi"), programRow("far-pi")].map(
        (row) => within(row).queryAllByRole("textbox").length,
      ),
    ).toEqual([0, 0, 0]);
    expect(
      client.calls
        .filter((call) => call.name === "tendy.options")
        .map((call) => (call.input as { of: PicksOf }).of),
    ).toEqual(
      expect.arrayContaining([
        { kind: "garden", garden: HOME, machine: "local" },
        { kind: "garden", garden: HOME, machine: "devbox" },
      ]),
    );
  });

  test("a program its machine's reading does not list yet shows that its name is being read, never a name the page guesses", async () => {
    const north = {
      name: "north",
      kind: "claude-code",
      machine: "devbox",
      executable: "/opt/claude",
      on: true,
    };
    const { client } = daemon(
      { programs: [CLAUDE, north, { ...north, name: "south" }], ladders: [] },
      NOBODY,
    );
    await opened(client);
    await waitFor(() =>
      expect(
        within(programRow("north")).getByText("Reading its name…"),
      ).toBeDefined(),
    );
    expect(
      [programRow("north"), programRow("south")].map((row) => [
        within(row).queryByText("Claude Code"),
        within(row).getByRole("switch").getAttribute("aria-label"),
        within(row).getByText("Reading its name…") !== null,
      ]),
    ).toEqual([
      [null, "This program is on", true],
      [null, "This program is on", true],
    ]);
  });

  test("the switch turns a program off by writing the garden's programs whole with that one off", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [] }, NOBODY);
    await opened(shown.client);
    await press(
      within(programRow("claude")).getByRole("switch", {
        name: "Claude Code is on",
      }),
    );
    expect(shown.writes().map((write) => [write.id, write.value])).toEqual([
      ["programs", [{ ...CLAUDE, on: false }, PI]],
    ]);
    await waitFor(() =>
      expect(
        within(programRow("claude"))
          .getByRole("switch", { name: "Claude Code is off" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
  });

  const form = (): HTMLElement =>
    document.querySelector(
      '[role="group"][aria-label="New program"]',
    ) as HTMLElement;

  const pick = async (label: string, option: string): Promise<void> => {
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: label }));
      await frame();
    });
    await act(async () => {
      fireEvent.click(
        await waitFor(
          () =>
            [...document.querySelectorAll("[role=menuitem]")].find(
              (one) => one.textContent === option,
            ) as HTMLElement,
        ),
      );
      await frame();
    });
  };

  const notes = (field: string): string =>
    form().querySelector(`[data-field="${field}"] [role="status"]`)
      ?.textContent ?? "";

  const offers = (): HTMLElement =>
    document.querySelector(
      '[role="group"][aria-label="Add a program"]',
    ) as HTMLElement;

  const offer = (key: string): HTMLElement =>
    offers().querySelector(`[data-offer="${key}"]`) as HTMLElement;

  const offering = async (shown: ReturnType<typeof daemon>) => {
    await opened(shown.client);
    await press(
      within(
        document.querySelector('[data-setting="programs"]') as HTMLElement,
      ).getByRole("button", { name: "Add a program" }),
    );
  };

  const adding = async (shown: ReturnType<typeof daemon>) => {
    await offering(shown);
    await press(
      within(offers()).getByRole("button", { name: "Add one by its path" }),
    );
  };

  test("Add a program lists the programs Tend can run on each machine: one found is added by one press with its name and path, one kept says Added, and one not found says where", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    await offering(shown);
    await waitFor(() => expect(offer("devbox:pi")).not.toBeNull());
    expect(
      [...offers().querySelectorAll("[data-offer]")].map((one) => [
        one.getAttribute("data-offer"),
        one.querySelector("[data-offer-said]")!.textContent,
      ]),
    ).toEqual([
      ["local:claude-code", "Claude Code this machine · /opt/claude"],
      ["local:pi", "Pi not found on this machine"],
      ["local:opencode", "OpenCode not found on this machine"],
      ["devbox:claude-code", "Claude Code not found on devbox"],
      ["devbox:pi", "Pi devbox · /far/pi"],
      ["devbox:opencode", "OpenCode not found on devbox"],
    ]);
    expect(
      offer("local:claude-code").querySelector("[data-offer-kept]")!
        .textContent,
    ).toBe("Added");
    expect(
      within(offers())
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label") ?? one.textContent),
    ).toEqual(["Add Pi on devbox", "Add one by its path", "Cancel"]);
    expect(
      [...offers().querySelectorAll("button")].every(
        (one) => one.querySelector("svg") !== null,
      ),
    ).toBe(true);
    expect(form()).toBeNull();
    await press(
      within(offers()).getByRole("button", { name: "Add Pi on devbox" }),
    );
    expect(shown.writes().map((write) => write.value)).toEqual([
      [
        CLAUDE,
        {
          name: "pi",
          kind: "pi",
          machine: "devbox",
          executable: "/far/pi",
          on: true,
        },
      ],
    ]);
    await waitFor(() => expect(programRow("pi")).not.toBeNull());
    expect(offers()).toBeNull();
  });

  test("a kept program that is turned off says so beside Added", async () => {
    const shown = daemon(
      { programs: [{ ...CLAUDE, on: false }], ladders: [] },
      NOBODY,
    );
    await offering(shown);
    await waitFor(() => expect(offer("local:claude-code")).not.toBeNull());
    expect(
      offer("local:claude-code").querySelector("[data-offer-kept]")!
        .textContent,
    ).toBe("Added, turned off");
  });

  test("a refused add from the list stays open with the daemon's words, and a machine that was read leaves no note", async () => {
    const shown = daemon(
      { programs: [], ladders: [] },
      () => "the program pi's executable /far/pi is not on devbox",
    );
    await offering(shown);
    await waitFor(() => expect(offer("devbox:pi")).not.toBeNull());
    expect(offers().querySelector("[data-offers-note]")).toBeNull();
    await press(
      within(offers()).getByRole("button", { name: "Add Pi on devbox" }),
    );
    expect(within(offers()).getByRole("alert").textContent).toBe(
      "the program pi's executable /far/pi is not on devbox",
    );
  });

  test("Add asks for a name, a machine, a kind from what that machine can run and a path filled from the one it was found to have, with nothing typed but the name; Save writes it last, its name and path trimmed", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    await adding(shown);
    expect(
      within(form())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Name", "Path"]);
    expect([
      within(form()).getByRole("button", { name: "Machine" }).textContent,
      within(form()).getByRole("button", { name: "Kind" }).textContent,
      notes("kind"),
      notes("executable"),
    ]).toEqual([
      "Choose a machine",
      "Choose a kind",
      "Choose its machine first.",
      "Choose its machine first.",
    ]);
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: " spare  " },
    });
    await pick("Machine", "devbox");
    await waitFor(() => expect(notes("kind")).toBe(""));
    await pick("Kind", "Pi");
    await waitFor(() =>
      expect(
        (
          within(form()).getByRole("textbox", {
            name: "Path",
          }) as HTMLInputElement
        ).value,
      ).toBe("/far/pi"),
    );
    expect(
      within(form()).queryByRole("button", { name: "Use /far/pi" }),
    ).toBeNull();
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), {
      target: { value: "/usr/bin/pi" },
    });
    await press(within(form()).getByRole("button", { name: "Use /far/pi" }));
    expect(
      (
        within(form()).getByRole("textbox", {
          name: "Path",
        }) as HTMLInputElement
      ).value,
    ).toBe("/far/pi");
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), {
      target: { value: "/far/pi " },
    });
    expect(
      [...form().querySelectorAll("button")].every(
        (one) => one.querySelector("svg") !== null,
      ),
    ).toBe(true);
    expect(
      shown.client.calls
        .filter((call) => call.name === "machines.programs")
        .map((call) => call.input),
    ).toEqual([
      { machine: "local" },
      { machine: "local" },
      { machine: "devbox" },
      { machine: "devbox" },
    ]);
    await press(within(form()).getByRole("button", { name: "Save" }));
    expect(shown.writes().map((write) => write.value)).toEqual([
      [
        CLAUDE,
        {
          name: "spare",
          kind: "pi",
          machine: "devbox",
          executable: "/far/pi",
          on: true,
        },
      ],
    ]);
    await waitFor(() => expect(programRow("spare")).not.toBeNull());
    expect(form()).toBeNull();
  });

  test("the kinds and paths are asked again when the machine changes, and a kind the machine was not found to have stays chosen and says so on the kind, and that the path is typed on the path", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY);
    await adding(shown);
    await pick("Machine", "devbox");
    await pick("Kind", "OpenCode");
    await waitFor(() =>
      expect(notes("executable")).toBe(
        "devbox has no OpenCode on its path: type where it is.",
      ),
    );
    expect(notes("kind")).toBe(
      "devbox was not found to have OpenCode: it stays chosen, and its path is typed.",
    );
    await pick("Machine", "this machine");
    await waitFor(() =>
      expect(notes("executable")).toBe(
        "this machine has no OpenCode on its path: type where it is.",
      ),
    );
    expect([
      within(form()).getByRole("button", { name: "Kind" }).textContent,
      notes("kind"),
    ]).toEqual([
      "OpenCode",
      "this machine was not found to have OpenCode: it stays chosen, and its path is typed.",
    ]);
    await pick("Kind", "Claude Code");
    await waitFor(() =>
      expect(
        (
          within(form()).getByRole("textbox", {
            name: "Path",
          }) as HTMLInputElement
        ).value,
      ).toBe("/opt/claude"),
    );
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), {
      target: { value: "/home/me/claude" },
    });
    expect(
      within(form()).getByRole("button", { name: "Use /opt/claude" }),
    ).toBeDefined();
    expect(
      within(form())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Name", "Path"]);
    expect(
      shown.client.calls
        .filter((call) => call.name === "machines.programs")
        .map((call) => call.input),
    ).toEqual([
      { machine: "local" },
      { machine: "devbox" },
      { machine: "devbox" },
      { machine: "local" },
    ]);
  });

  test("a refused add keeps the form open with the daemon's words; a refused switch shows its words on that program's row", async () => {
    const shown = daemon(
      { programs: [CLAUDE], ladders: [] },
      () =>
        "the program spare's executable /opt/other is not on the machine you sit at",
    );
    await adding(shown);
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "spare" },
    });
    await pick("Machine", "this machine");
    await pick("Kind", "Claude Code");
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), {
      target: { value: "/opt/other" },
    });
    await press(within(form()).getByRole("button", { name: "Save" }));
    expect(within(form()).getByRole("alert").textContent).toBe(
      "the program spare's executable /opt/other is not on the machine you sit at",
    );
    expect(
      (
        within(form()).getByRole("textbox", {
          name: "Name",
        }) as HTMLInputElement
      ).value,
    ).toBe("spare");
    await press(
      within(programRow("claude")).getByRole("switch", {
        name: "Claude Code is on",
      }),
    );
    expect(within(programRow("claude")).getByRole("alert").textContent).toBe(
      "the program spare's executable /opt/other is not on the machine you sit at",
    );
  });

  test("a new program saved with no machine, kind or path sends nothing, and each of those fields says so in words for its control", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    await adding(shown);
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "spare" },
    });
    await press(within(form()).getByRole("button", { name: "Save" }));
    const said = [...form().querySelectorAll("[data-field-said]")].map(
      (one) => [
        one.closest("[data-field]")!.getAttribute("data-field"),
        one.textContent,
      ],
    );
    expect([shown.writes(), said]).toEqual([
      [],
      [
        ["machine", "Choose a machine."],
        ["kind", "Choose a kind."],
        ["executable", "Type its path, or use one found."],
      ],
    ]);
  });

  test("Add a program opens with the cursor on its first press, the form by a path opens with the cursor on its machine, and Escape closes either with focus back on Add a program", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    const add = (): HTMLElement =>
      within(
        document.querySelector('[data-setting="programs"]') as HTMLElement,
      ).getByRole("button", { name: "Add a program" });
    await offering(shown);
    expect(document.activeElement).toBe(
      within(offers()).getByRole("button", { name: "Add one by its path" }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement as HTMLElement, {
          key: "Escape",
        }),
    );
    expect(offers()).toBeNull();
    expect(document.activeElement).toBe(add());
    await press(add());
    await press(
      within(offers()).getByRole("button", { name: "Add one by its path" }),
    );
    expect(offers()).toBeNull();
    expect(document.activeElement).toBe(
      within(form()).getByRole("button", { name: "Machine" }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement as HTMLElement, {
          key: "Escape",
        }),
    );
    expect(form()).toBeNull();
    expect(document.activeElement).toBe(add());
    expect(shown.writes()).toEqual([]);
  });

  test("the kind is asked before the name, and an empty name fills from the kind chosen while a typed one stays", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY);
    await adding(shown);
    expect(
      [...form().querySelectorAll("[data-field]")].map((one) =>
        one.getAttribute("data-field"),
      ),
    ).toEqual(["machine", "kind", "name", "executable", "on"]);
    await pick("Machine", "this machine");
    await pick("Kind", "Claude Code");
    const name = within(form()).getByRole("textbox", {
      name: "Name",
    }) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe("claude-code"));
    fireEvent.change(name, { target: { value: "mine" } });
    await pick("Kind", "OpenCode");
    expect(name.value).toBe("mine");
  });

  test("the path follows the kind: emptied for a kind not found on the machine, and filled again when the found kind is chosen again", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY);
    await adding(shown);
    await pick("Machine", "this machine");
    await pick("Kind", "Claude Code");
    const path = within(form()).getByRole("textbox", {
      name: "Path",
    }) as HTMLInputElement;
    await waitFor(() => expect(path.value).toBe("/opt/claude"));
    await pick("Kind", "OpenCode");
    expect(path.value).toBe("");
    await pick("Kind", "Claude Code");
    await waitFor(() => expect(path.value).toBe("/opt/claude"));
  });

  test("a name that is not one word is said in plain words as it is typed, and nothing is sent", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY);
    await adding(shown);
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "Claude Code" },
    });
    const said = (): string =>
      form().querySelector('[data-field="name"] [data-field-said]')
        ?.textContent ?? "";
    expect(said()).toBe(
      `A program's name is one word of letters, digits, '.', '_', ':' or '-', like claude-code, and "Claude Code" is not one.`,
    );
    await press(within(form()).getByRole("button", { name: "Save" }));
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "claude-code" },
    });
    expect([said(), shown.writes()]).toEqual(["", []]);
  });

  test("a refusal said after Save leaves once the form is edited", async () => {
    const shown = daemon(
      { programs: [CLAUDE], ladders: [] },
      () => "two programs are named claude: give each its own name",
    );
    await adding(shown);
    await pick("Machine", "this machine");
    await pick("Kind", "Claude Code");
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "claude" },
    });
    await waitFor(() =>
      expect(
        (
          within(form()).getByRole("textbox", {
            name: "Path",
          }) as HTMLInputElement
        ).value,
      ).toBe("/opt/claude"),
    );
    await press(within(form()).getByRole("button", { name: "Save" }));
    expect(within(form()).getByRole("alert").textContent).toBe(
      "two programs are named claude: give each its own name",
    );
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), {
      target: { value: "claude-2" },
    });
    expect(within(form()).queryByRole("alert")).toBeNull();
  });

  test("the typed name and path are not capitalised, corrected or spell-checked", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY);
    await adding(shown);
    expect(
      within(form())
        .getAllByRole("textbox")
        .map((one) => [
          one.getAttribute("aria-label"),
          one.getAttribute("autocapitalize"),
          one.getAttribute("autocorrect"),
          one.getAttribute("spellcheck"),
        ]),
    ).toEqual([
      ["Name", "off", "off", "false"],
      ["Path", "off", "off", "false"],
    ]);
  });

  test("Remove, in the program's ⋯ menu, writes the programs without that one", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [] }, NOBODY);
    await opened(shown.client);
    expect(
      within(programRow("claude")).queryByRole("button", {
        name: "Remove Claude Code",
      }),
    ).toBeNull();
    await act(async () =>
      openMenu(
        within(programRow("claude")).getByRole("button", {
          name: "Change Claude Code",
        }),
      ),
    );
    await press(
      await waitFor(() =>
        within(document.body).getByRole("menuitem", { name: "Remove" }),
      ),
    );
    expect(shown.writes().map((write) => write.value)).toEqual([[PI]]);
  });
});

describe("Settings › Fallbacks", () => {
  const RUNG_ONE = {
    program: "claude",
    credential: { kind: "home", name: "work" },
    model: "opus-x",
    effort: "high",
  };
  const RUNG_TWO = {
    program: "work-pi",
    credential: { kind: "own" },
    model: null,
    effort: null,
  };
  const AGENTS = {
    name: "agents",
    rungs: [RUNG_ONE, RUNG_TWO],
    onWarning: "stay",
    returnOnReset: false,
    onRefusal: null,
    serves: ["builder"],
  };

  const poolRow = (name: string): HTMLElement =>
    document.querySelector(
      `[data-fallback-map="${name}"][data-kind="fallbacks"]`,
    ) as HTMLElement;
  const written = (
    shown: ReturnType<typeof daemon>,
  ): readonly Readonly<Record<string, unknown>>[] => {
    const { change } = shown.client.calls
      .filter((c) => c.name === "tendy.pick")
      .at(-1)!.input as PickAsked;
    if (change.kind !== "defaults") throw new Error("expected model defaults");
    const value = change.value;
    return Array.isArray(value) ? value.filter(isRecord) : [];
  };

  test.each(["accepted", "refused"])(
    "one Save sends the name and order together when a rename is %s",
    async (result) => {
      let refusal = result === "refused" ? "Home is busy" : null;
      const shown = daemon(
        { programs: [CLAUDE, PI], ladders: [AGENTS] },
        () => refusal,
      );
      const view = await opened(shown.client);
      const button = (name: string | RegExp) =>
        within(poolRow("agents")).getByRole("button", { name });
      await press(button("Model"));
      await press(button(/^Haiku X/));
      await press(button("Accounts"));
      await press(button("Move Pi up"));
      await press(button("Edit"));
      const name = () =>
        view.getByRole("textbox", {
          name: "Edit defaults name",
        }) as HTMLInputElement;
      fireEvent.change(name(), { target: { value: "Studio" } });
      const resume = shown.client.holds();
      await press(button("Save"));
      expect(button("Saving…").hasAttribute("disabled")).toBe(true);
      await act(async () => resume());
      expect(written(shown)[0]).toMatchObject({
        name: "Studio",
        models: [{ target: { model: "haiku-x" } }, { effort: null }],
        accounts: [{ program: "work-pi" }, { program: "claude" }],
      });
      if (result === "refused") {
        expect(name().value).toBe("Studio");
        expect(button("Model").textContent).toContain("Haiku X");
        expect(button("Accounts").textContent).toContain(
          "Pi → Claude Code · work",
        );
        expect(within(poolRow("agents")).getByRole("alert").textContent).toBe(
          "Home is busy",
        );
        refusal = null;
        await press(button("Save"));
      }
      expect(poolRow("Studio").textContent).toContain("Haiku X");
      expect(poolRow("Studio").textContent).toContain(
        "Pi → Claude Code · work",
      );
      expect(within(poolRow("Studio")).queryByRole("alert")).toBeNull();
      expect(
        shown.client.calls.filter((c) => c.name === "tendy.pick"),
      ).toHaveLength(result === "refused" ? 2 : 1);
    },
  );

  test("Cancel drops the renamed defaults and their account draft together", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY);
    await opened(shown.client);
    const card = within(poolRow("agents"));
    const edit = (name: string) => press(card.getByRole("button", { name }));
    await edit("Edit");
    const field = card.getByRole("textbox", { name: "Edit defaults name" });
    fireEvent.change(field, { target: { value: "Studio" } });
    await edit("Accounts");
    await edit("Move Pi up");
    await edit("Cancel");
    expect(card.getByText("agents")).toBeTruthy();
    expect(
      card.getByRole("button", { name: "Accounts" }).textContent,
    ).toContain("Claude Code · work → Pi");
    expect(card.queryByRole("button", { name: "Save" })).toBeNull();
    expect(
      shown.client.calls.filter((c) => c.name === "tendy.pick"),
    ).toHaveLength(0);
  });

  test("a second rename waits for the old name to be released and can retry after a refusal", async () => {
    let refusal: string | null = "Home is busy";
    const other = { ...AGENTS, name: "other", serves: ["gardener"] };
    const shown = daemon(
      { programs: [CLAUDE, PI], ladders: [AGENTS, other] },
      () => refusal,
    );
    const view = await opened(shown.client);
    const save = async (from: string, to: string) => {
      const card = within(poolRow(from));
      const click = async (name: string) =>
        press(card.getByRole("button", { name }));
      await click("Accounts");
      await click("Move Pi up");
      await click("Edit");
      fireEvent.change(
        card.getByRole("textbox", { name: "Edit defaults name" }),
        {
          target: { value: to },
        },
      );
      await click("Save");
    };
    const resume = shown.client.holds();
    await save("agents", "Studio");
    await save("other", "agents");
    await act(async () => resume());
    const card = (name: string) => within(poolRow(name));
    expect(
      view
        .getAllByRole("textbox", { name: "Edit defaults name" })
        .map((field) => (field as HTMLInputElement).value),
    ).toEqual(["Studio", "agents"]);
    expect(card("agents").getByRole("alert").textContent).toBe("Home is busy");
    expect(card("other").getByRole("alert").textContent).toContain(
      "being renamed",
    );
    refusal = null;
    for (const from of ["agents", "other"]) {
      await press(card(from).getByRole("button", { name: "Save" }));
    }
    expect(written(shown).map((pool) => pool.name)).toEqual([
      "Studio",
      "agents",
    ]);
    for (const name of ["Studio", "agents"]) {
      expect(
        card(name).getByRole("button", { name: "Accounts" }).textContent,
      ).toContain("Pi → Claude Code · work");
    }
  });

  test("another card still saves while a rename that only changes spacing is being saved", async () => {
    const other = { ...AGENTS, name: "other", serves: ["gardener"] };
    const shown = daemon(
      { programs: [CLAUDE, PI], ladders: [AGENTS, other] },
      () => null,
    );
    await opened(shown.client);
    const click = async (card: string, name: string) =>
      press(within(poolRow(card)).getByRole("button", { name }));
    const resume = shown.client.holds();
    await click("agents", "Edit");
    fireEvent.change(
      within(poolRow("agents")).getByRole("textbox", {
        name: "Edit defaults name",
      }),
      { target: { value: "agen ts" } },
    );
    await click("agents", "Save");
    await click("other", "Accounts");
    await click("other", "Move Pi up");
    await click("other", "Save");
    expect(within(poolRow("other")).queryByRole("alert")).toBeNull();
    await act(async () => resume());
    expect(written(shown).map((pool) => pool.name)).toEqual([
      "agen ts",
      "other",
    ]);
  });

  test("Escape in the name field leaves the open panel and the typed name alone", async () => {
    const shown = daemon(
      { programs: [CLAUDE, PI], ladders: [AGENTS] },
      () => null,
    );
    await opened(shown.client);
    const card = within(poolRow("agents"));
    await press(card.getByRole("button", { name: "Accounts" }));
    await press(card.getByRole("button", { name: "Edit" }));
    const field = card.getByRole("textbox", {
      name: "Edit defaults name",
    }) as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: "Studio" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect([document.activeElement === field, field.value]).toEqual([
      true,
      "Studio",
    ]);
    const move = card.getByRole("button", { name: "Move Pi up" });
    fireEvent.keyDown(move, { key: "Escape" });
    expect(card.queryByRole("button", { name: "Move Pi up" })).toBeNull();
  });

  test("a kept ladder draws as a fallback pool with its ordered accounts and models", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY);
    await opened(shown.client);
    await waitFor(() => expect(poolRow("agents")).not.toBeNull());
    const row = poolRow("agents");
    expect(within(row).getByText("Claude Code")).toBeTruthy();
    expect(within(row).getByText("Pi")).toBeTruthy();
    expect(within(row).getByText("Opus X · high")).toBeTruthy();
  });

  test("reordering accounts writes the pool in the new shape, and a daemon refusal is shown under the pool", async () => {
    const shown = daemon(
      { programs: [CLAUDE, PI], ladders: [AGENTS] },
      () => "the daemon will not take that order",
    );
    await opened(shown.client);
    await waitFor(() => expect(poolRow("agents")).not.toBeNull());
    await press(
      within(poolRow("agents")).getByRole("button", { name: "Accounts" }),
    );
    await press(
      within(poolRow("agents")).getByRole("button", { name: "Move Pi up" }),
    );
    await press(
      within(poolRow("agents")).getByRole("button", { name: "Save" }),
    );
    expect(
      written(shown).map((one) => [one["kind"], one["name"], one["applies"]]),
    ).toEqual([["fallbacks", "agents", { kind: "roles", roles: ["builder"] }]]);
    await waitFor(() =>
      expect(within(poolRow("agents")).getByRole("alert").textContent).toBe(
        "the daemon will not take that order",
      ),
    );
  });

  test.each(["accepted", "refused"])(
    "a draft keeps its model and account order when removing earlier defaults is %s",
    async (result) => {
      const first = { ...AGENTS, name: "other", serves: ["gardener"] };
      const shown = daemon(
        { programs: [CLAUDE, PI], ladders: [first, AGENTS] },
        () => (result === "refused" ? "Home is busy" : null),
      );
      await opened(shown.client);
      const edit = (name: string | RegExp) =>
        press(within(poolRow("agents")).getByRole("button", { name }));
      await edit("Model");
      await edit(/^Haiku X/);
      await edit("Try next");
      await edit("Add backup");
      await edit(/^Opus X/);
      await edit("low");
      await edit("Accounts");
      await edit("Move Pi up");
      const resume = shown.client.holds();
      await press(
        within(poolRow("other")).getByRole("button", { name: "Remove" }),
      );
      const waiting = poolRow("agents").textContent;
      await act(async () => resume());
      for (const text of [waiting, poolRow("agents").textContent]) {
        expect(text).toContain("Haiku X");
        expect(text).toContain("Opus X · low");
        expect(text).toContain("Pi → Claude Code · work");
      }
      expect(
        shown.client.calls.filter((c) => c.name === "tendy.pick"),
      ).toHaveLength(1);
      await edit("Save");
      expect(written(shown).map((one) => one["name"])).toEqual(
        result === "refused" ? ["other", "agents"] : ["agents"],
      );
      expect(written(shown).at(-1)).toMatchObject({
        accounts: [{ program: "work-pi" }, { program: "claude" }],
        models: [
          { target: { model: "haiku-x" } },
          { effort: null },
          { target: { model: "opus-x" }, effort: "low" },
        ],
      });
    },
  );

  test("Add model defaults writes a new pool beside what is kept", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    const view = await opened(shown.client);
    await press(
      within(
        document.querySelector(
          '[data-setting="models.ladders"]',
        ) as HTMLElement,
      ).getByRole("button", { name: "Add model defaults" }),
    );
    fireEvent.change(view.getByRole("textbox", { name: "Defaults name" }), {
      target: { value: "API" },
    });
    await press(view.getByRole("button", { name: "Accounts" }));
    await press(
      view.getByRole("button", { name: /Claude Code · account work/ }),
    );
    expect(
      shown.client.calls.filter((c) => c.name === "tendy.pick"),
    ).toHaveLength(0);
    await press(view.getByRole("button", { name: "Create defaults" }));
    expect(shown.writes()).toHaveLength(0);
    expect(written(shown)).toEqual([
      {
        kind: "fallbacks",
        name: "API",
        applies: { kind: "everything" },
        accounts: [
          { program: "claude", credential: { kind: "home", name: "work" } },
        ],
        models: [],
      },
    ]);
  });

  test.each(["Model defaults", "Turned on", "Safety"])(
    "searching for %s and clearing the filter keeps model and account edits",
    async (query) => {
      const shown = daemon(
        { programs: [CLAUDE, PI], ladders: [AGENTS] },
        NOBODY,
      );
      const view = await opened(shown.client);
      const card = () => within(poolRow("agents"));
      const edit = (name: string | RegExp) =>
        press(card().getByRole("button", { name }));
      await edit("Model");
      await edit(/^Haiku X/);
      await edit("Accounts");
      await edit("Move Pi up");

      const field = view.getByRole("searchbox", { name: "Search settings" });
      field.focus();
      fireEvent.change(field, { target: { value: query } });
      expect(
        view.queryByRole("button", { name: "Move Pi down" }) !== null,
      ).toBe(query === "Model defaults");
      await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
      expect(document.activeElement).toBe(field);
      expect(
        shown.client.calls.some((call) => call.name === "tendy.pick"),
      ).toBe(false);
      await edit("Save");
      expect(written(shown)[0]).toMatchObject({
        accounts: [{ program: "work-pi" }, { program: "claude" }],
        models: [
          { target: { model: "haiku-x" }, effort: null },
          { target: { kind: "default" }, effort: null },
        ],
      });
    },
  );

  test("a search with no results hides an unfinished defaults form until the filter clears", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    const view = await opened(shown.client);
    await press(view.getByRole("button", { name: "Add model defaults" }));
    const editor = () => view.queryByRole("textbox", { name: "Defaults name" });
    fireEvent.change(editor()!, { target: { value: "API" } });
    const field = view.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(field, { target: { value: "zzqqq" } });
    expect(view.getByText(/No setting matches/)).toBeTruthy();
    expect(editor()).toBeNull();
    await act(async () => void fireEvent.keyDown(field, { key: "Escape" }));
    expect((editor() as HTMLInputElement | null)?.value).toBe("API");
  });
});

describe("Settings › Programs draws each program's mark", () => {
  const OPEN = {
    name: "oc",
    kind: "opencode",
    machine: "local",
    executable: "/opt/opencode",
    on: true,
  };
  const MINE = {
    name: "mine",
    kind: "my-own-agent",
    machine: "local",
    executable: "/opt/mine",
    on: true,
  };

  const offers = (): HTMLElement =>
    document.querySelector(
      '[role="group"][aria-label="Add a program"]',
    ) as HTMLElement;
  const form = (): HTMLElement =>
    document.querySelector(
      '[role="group"][aria-label="New program"]',
    ) as HTMLElement;

  test("each kept program's row draws the mark of its kind before its name, and a kind Tend has no mark for the plain glyph", async () => {
    const { client } = daemon(
      { programs: [CLAUDE, PI, OPEN, MINE], ladders: [] },
      NOBODY,
    );
    await opened(client);
    expect(
      ["claude", "work-pi", "oc", "mine"].map((name) =>
        markBeside(programRow(name)),
      ),
    ).toEqual([...THREE_KINDS.map(markOf), PLAIN]);
    expect(
      within(programRow("claude")).getByRole("switch", {
        name: "Claude Code is on",
      }),
    ).toBeDefined();
  });

  test("a kept program's mark and its name are one line over its sub-line, so a narrow row never puts the mark on a line of its own and only the sub-line wraps", async () => {
    const { client } = daemon({ programs: [CLAUDE, PI], ladders: [] }, NOBODY);
    await opened(client);
    const units = ["claude", "work-pi"].map((name) => {
      const label = programRow(name).querySelector(
        "[data-row-label]",
      ) as HTMLElement;
      const line = label.parentElement as HTMLElement;
      return [
        line.querySelector("svg") !== null,
        line.className.includes("flex-wrap"),
        line.querySelector("[data-row-sub]"),
        line.nextElementSibling?.hasAttribute("data-row-sub"),
      ];
    });
    expect(units).toEqual([
      [true, false, null, true],
      [true, false, null, true],
    ]);
  });

  test("each program Tend can run is offered with the mark of its kind", async () => {
    const { client } = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY);
    await opened(client);
    await press(
      within(
        document.querySelector('[data-setting="programs"]') as HTMLElement,
      ).getByRole("button", { name: "Add a program" }),
    );
    await waitFor(() =>
      expect(offers().querySelector('[data-offer="devbox:pi"]')).not.toBeNull(),
    );
    expect(
      [...offers().querySelectorAll("[data-offer]")].map((one) =>
        markBeside(one.querySelector("[data-offer-said]")!),
      ),
    ).toEqual([
      markOf("claude-code"),
      markOf("pi"),
      markOf("opencode"),
      markOf("claude-code"),
      markOf("pi"),
      markOf("opencode"),
    ]);
  });

  test("the kind of a program added by its path is chosen from a menu whose rows and press draw each kind's mark", async () => {
    const { client } = daemon({ programs: [], ladders: [] }, NOBODY);
    await opened(client);
    await press(
      within(
        document.querySelector('[data-setting="programs"]') as HTMLElement,
      ).getByRole("button", { name: "Add a program" }),
    );
    await press(
      within(offers()).getByRole("button", { name: "Add one by its path" }),
    );
    expect(
      markBeside(within(form()).getByRole("button", { name: "Kind" })),
    ).toBe(PLAIN);
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: "Machine" }));
      await frame();
    });
    await act(async () => {
      fireEvent.click(
        await waitFor(
          () =>
            [...document.querySelectorAll("[role=menuitem]")].find(
              (one) => one.textContent === "this machine",
            ) as HTMLElement,
        ),
      );
      await frame();
    });
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: "Kind" }));
      await frame();
    });
    const rows = await waitFor(() => {
      const shown = [...document.querySelectorAll("[role=menuitem]")];
      expect(shown.map((one) => one.textContent)).toEqual([
        "Claude Code",
        "Pi",
        "OpenCode",
      ]);
      return shown;
    });
    expect(rows.map(markBeside)).toEqual([
      markOf("claude-code"),
      markOf("pi"),
      markOf("opencode"),
    ]);
    await act(async () => {
      fireEvent.click(rows[1]!);
      await frame();
    });
    expect(
      markBeside(within(form()).getByRole("button", { name: "Kind" })),
    ).toBe(markOf("pi"));
  });
});
