import { changedThrough } from "../../../../test-support/settings-change";
import { ringOf } from "../../../../test-support/dom";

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
  type Frame,
} from "../../../../../../packages/client/src/fake";
import {
  SettingId,
  TendyId,
  tendJobListed,
  type Control,
  type Json,
  type ListedSetting,
} from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");

type Kept = {
  readonly id: string;
  readonly label: string;
  readonly control: Control;
  readonly value: Json;
};

const MOST: Kept = {
  id: "databases.maxRunning",
  label: "The most databases running at once",
  control: { kind: "count", least: 1, most: 100 },
  value: 8,
};
const IDLE: Kept = {
  id: "databases.idleLimit",
  label: "Stop a database once it sits unused this long",
  control: { kind: "duration", least: 60_000 },
  value: 7_200_000,
};
const HOST: Kept = {
  id: "tunnels.host",
  label: "The remote machine the tunnels reach",
  control: { kind: "sshHost" },
  value: "",
};
const NOTE: Kept = {
  id: "pr.landedNote",
  label: "The note left on a pull request Tend lands",
  control: { kind: "text", trims: false },
  value: "Landed by Tend",
};

type Written = { readonly id: string; readonly value: Json | null };

const home = (kept: readonly Kept[], hosts: Frame) => {
  const values = new Map(kept.map((one) => [one.id, one.value]));
  const written: Written[] = [];
  const listed = (): ListedSetting[] =>
    kept.map((one) => ({
      setting: {
        id: SettingId.spelled(one.id),
        path: [],
        label: one.label,
        control: one.control,
        value: values.get(one.id) ?? null,
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: one.value,
      default: one.value,
      items: null,
    }));
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed()),
      "settings.listHere": () => answered([]),
      "accounts.list": () => answered([]),
      "machines.hosts": () => hosts,
      "settings.change": changedThrough((choice) => {
        written.push({ id: choice.id, value: choice.value });
        values.set(choice.id, choice.value);
        return answered({ kind: "done", done: { written: choice.id } });
      }),
    },
  });
  return { client, written };
};

const opened = async (client: ReturnType<typeof home>["client"]) =>
  (
    await act(async () =>
      drawnSettings(settingsData(HOME, [], "mac", ["devbox"]), {
        call: client.call,
        opensOn: atJob("gardens"),
        appearance: RESTING_APPEARANCE,
        updates: null,
        onShown: () => {},
      }),
    )
  ).view;

const rowOf = (id: string): HTMLElement =>
  document.querySelector(`[data-setting="${id}"]`) as HTMLElement;

const shownRow = async (id: string): Promise<HTMLElement> => {
  await waitFor(() => expect(rowOf(id)).not.toBeNull());
  return rowOf(id);
};

const NO_HOSTS = answered({ hosts: [], notes: [] });

describe("a setting is drawn by what its value is", () => {
  test("a count, a length of time and an ssh host are drawn by their kind, none as a box of text or JSON; text is still a text field", async () => {
    const shown = home([MOST, IDLE, HOST, NOTE], NO_HOSTS);
    await opened(shown.client);
    const rows = await Promise.all(
      [MOST, IDLE, HOST].map((one) => shownRow(one.id)),
    );
    const typed = (row: HTMLElement) =>
      within(row)
        .queryAllByRole("textbox")
        .map((box) => (box as HTMLInputElement).inputMode);
    expect(
      rows.map((row) => [row.querySelectorAll("textarea").length, typed(row)]),
    ).toEqual([
      [0, ["numeric"]],
      [0, ["numeric", "numeric"]],
      [0, []],
    ]);
    expect(
      (
        within(await shownRow(NOTE.id)).getByRole("textbox", {
          name: NOTE.label,
        }) as HTMLInputElement
      ).value,
    ).toBe("Landed by Tend");
  });

  test("a text setting's field draws the app's one focus ring and nothing takes it off", async () => {
    const { client } = home([NOTE], NO_HOSTS);
    await opened(client);
    expect(
      ringOf(
        within(await shownRow(NOTE.id)).getByRole("textbox", {
          name: NOTE.label,
        }),
      ),
    ).toEqual([[], false]);
  });

  test("a text setting declared as a name, an address or a path is written trimmed, and one of a person's own words as typed", async () => {
    const SCRIPT: Kept = {
      id: "tunnels.script",
      label: "The tunnel script on this Mac",
      control: { kind: "text", trims: true },
      value: "tunnel",
    };
    const shown = home([SCRIPT, NOTE], NO_HOSTS);
    await opened(shown.client);
    for (const [one, typed] of [
      [SCRIPT, "  /usr/local/bin/tunnel \n"],
      [NOTE, "  Landed by Tend, please  "],
    ] as const) {
      const box = within(await shownRow(one.id)).getByRole("textbox", {
        name: one.label,
      });
      fireEvent.change(box, { target: { value: typed } });
      await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
    }
    await waitFor(() =>
      expect(shown.written).toEqual([
        { id: "tunnels.script", value: "/usr/local/bin/tunnel" },
        { id: "pr.landedNote", value: "  Landed by Tend, please  " },
      ]),
    );
  });

  test("a count shows its number and is set with a press, with no JSON typed", async () => {
    const shown = home([MOST], NO_HOSTS);
    await opened(shown.client);
    const row = await shownRow(MOST.id);
    const field = within(row).getByRole("textbox", {
      name: MOST.label,
    }) as HTMLInputElement;
    expect(field.value).toBe("8");
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: `More: ${MOST.label}` }),
        ),
    );
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: MOST.id, value: 9 }]),
    );
  });

  test("a length of time is shown in hours and minutes and set in them; the minutes written are kept in milliseconds", async () => {
    const shown = home([IDLE], NO_HOSTS);
    await opened(shown.client);
    const row = await shownRow(IDLE.id);
    const hours = within(row).getByRole("textbox", {
      name: `Hours: ${IDLE.label}`,
    }) as HTMLInputElement;
    const minutes = within(row).getByRole("textbox", {
      name: `Minutes: ${IDLE.label}`,
    }) as HTMLInputElement;
    expect([
      hours.value,
      minutes.value,
      row.textContent?.includes("7200000"),
    ]).toEqual(["2", "0", false]);
    await act(
      async () => void fireEvent.change(minutes, { target: { value: "30" } }),
    );
    await act(async () => void fireEvent.blur(minutes));
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: IDLE.id, value: 9_000_000 }]),
    );
  });

  test("a length of time is two short boxes followed by h and min with no step presses, and ArrowUp on the minutes writes one minute more", async () => {
    const shown = home([IDLE], NO_HOSTS);
    await opened(shown.client);
    const row = await shownRow(IDLE.id);
    const minutes = within(row).getByRole("textbox", {
      name: `Minutes: ${IDLE.label}`,
    });
    const steps = within(row)
      .queryAllByRole("button", { name: /^(More|Less): / })
      .map((one) => one.getAttribute("aria-label"));
    const units = [...row.querySelectorAll("[data-unit]")].map(
      (one) => one.textContent,
    );
    await act(async () => void fireEvent.keyDown(minutes, { key: "ArrowUp" }));
    await act(async () => void fireEvent.keyUp(minutes, { key: "ArrowUp" }));
    await act(async () => void fireEvent.blur(minutes));
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: IDLE.id, value: 7_260_000 }]),
    );
    expect([steps, units]).toEqual([[], ["h", "min"]]);
  });

  test("the hours and the minutes of a length of time wrap onto two lines where the row is too narrow for both", async () => {
    const shown = home([IDLE], NO_HOSTS);
    await opened(shown.client);
    const row = await shownRow(IDLE.id);
    const minutes = within(row).getByRole("textbox", {
      name: `Minutes: ${IDLE.label}`,
    });
    const holdsBoth = (from: HTMLElement): HTMLElement =>
      from.contains(minutes) ? from : holdsBoth(from.parentElement!);
    const both = holdsBoth(
      within(row).getByRole("textbox", { name: `Hours: ${IDLE.label}` }),
    );
    expect([
      both.className.split(" ").includes("flex-wrap"),
      both.className.split(" ").includes("max-w-full"),
    ]).toEqual([true, true]);
  });

  test("an ssh host is picked from the hosts of ~/.ssh/config on the machine the person sits at, by name", async () => {
    const shown = home(
      [HOST],
      answered({ hosts: ["devbox", "studio"], notes: [] }),
    );
    await opened(shown.client);
    const row = await shownRow(HOST.id);
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: HOST.label }),
        ),
    );
    const menu = await waitFor(
      () =>
        document.querySelector(
          `[aria-label="${HOST.label}"][role="menu"]`,
        ) as HTMLElement,
    );
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["devbox", "studio"]);
    await act(
      async () =>
        void fireEvent.click(
          within(menu).getByRole("menuitem", { name: "studio" }),
        ),
    );
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: HOST.id, value: "studio" }]),
    );
    expect(
      shown.client.calls.filter((call) => call.name === "machines.hosts")
        .length,
    ).toBe(1);
  });

  test("with no host in ~/.ssh/config, the pick says so in the reader's words", async () => {
    const shown = home([HOST], NO_HOSTS);
    await opened(shown.client);
    const row = await shownRow(HOST.id);
    await act(
      async () =>
        void fireEvent.click(
          within(row).getByRole("button", { name: HOST.label }),
        ),
    );
    const menu = await waitFor(
      () =>
        document.querySelector(
          `[aria-label="${HOST.label}"][role="menu"]`,
        ) as HTMLElement,
    );
    expect(menu.textContent).toBe(
      "~/.ssh/config names no ssh host Tend can connect to.",
    );
  });

  test("a role, a machine and an ssh host are picked from the same box with a chevron as any other one-of-many setting", async () => {
    const ROLE: Kept = {
      id: "hours.role",
      label: "Who keeps the hours",
      control: { kind: "role", none: "Nobody" },
      value: null,
    };
    const MACHINE: Kept = {
      id: "hours.machine",
      label: "Where the hours are kept",
      control: { kind: "machine" },
      value: "",
    };
    const SOUND: Kept = {
      id: "hours.sound",
      label: "Which sound plays",
      control: {
        kind: "select",
        options: ["Chime", "Bell", "Knock", "Whistle"].map((words) => ({
          value: words.toLowerCase(),
          words,
        })),
      },
      value: "bell",
    };
    const shown = home([ROLE, MACHINE, HOST, SOUND], NO_HOSTS);
    await opened(shown.client);
    const pressOf = async (kept: Kept): Promise<HTMLElement> =>
      within(await shownRow(kept.id)).getByRole("button", { name: kept.label });
    const sound = await pressOf(SOUND);
    const drawn = async (
      kept: Kept,
    ): Promise<readonly [string, number, string | null]> => {
      const press = await pressOf(kept);
      return [
        press.className,
        press.children.length,
        press.firstElementChild!.textContent,
      ];
    };
    expect([
      await drawn(ROLE),
      await drawn(MACHINE),
      (await drawn(HOST)).slice(0, 2),
    ]).toEqual([
      [sound.className, sound.children.length, "Nobody"],
      [sound.className, sound.children.length, "Choose a machine"],
      [sound.className, sound.children.length],
    ]);
  });

  test("a machine, a role and a moment are drawn by their kind: a machine and a role are picked by the names people use, and a moment is a date and time on the viewer's clock", async () => {
    const MACHINE: Kept = {
      id: "hours.machine",
      label: "Where the hours are kept",
      control: { kind: "machine" },
      value: "",
    };
    const ROLE: Kept = {
      id: "hours.role",
      label: "Who keeps the hours",
      control: { kind: "role", none: "Nobody" },
      value: null,
    };
    const UNTIL: Kept = {
      id: "hours.until",
      label: "Kept until",
      control: { kind: "moment" },
      value: "2027-01-31T17:00:00.000Z",
    };
    const shown = home([MACHINE, ROLE, UNTIL], NO_HOSTS);
    await opened(shown.client);
    const pickIn = async (
      id: string,
      label: string,
      option: string,
    ): Promise<void> => {
      const row = await shownRow(id);
      await act(
        async () =>
          void fireEvent.click(
            within(row).getByRole("button", { name: label }),
          ),
      );
      const menu = await waitFor(
        () =>
          document.querySelector(
            `[aria-label="${label}"][role="menu"]`,
          ) as HTMLElement,
      );
      await act(
        async () =>
          void fireEvent.click(
            within(menu).getByRole("menuitem", { name: option }),
          ),
      );
    };
    expect([
      within(await shownRow(MACHINE.id)).getByRole("button", {
        name: MACHINE.label,
      }).textContent,
      within(await shownRow(ROLE.id)).getByRole("button", { name: ROLE.label })
        .textContent,
    ]).toEqual(["Choose a machine", "Nobody"]);
    expect(
      (
        within(await shownRow(UNTIL.id)).getByLabelText(
          UNTIL.label,
        ) as HTMLInputElement
      ).value,
    ).toBe("2027-01-31T17:00");
    await pickIn(MACHINE.id, MACHINE.label, "devbox");
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: MACHINE.id, value: "devbox" }]),
    );
    await pickIn(ROLE.id, ROLE.label, "Fixer");
    await waitFor(() =>
      expect(shown.written.at(-1)).toEqual({ id: ROLE.id, value: "fixer" }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(await shownRow(UNTIL.id)).getByLabelText(UNTIL.label),
          { target: { value: "2027-02-01T09:30" } },
        ),
    );
    await waitFor(() =>
      expect(shown.written.at(-1)).toEqual({
        id: UNTIL.id,
        value: "2027-02-01T09:30:00.000Z",
      }),
    );
  });
});
