import { changedThrough } from "../../../../test-support/settings-change";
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
  failed,
  fakeClient,
  type Frame,
} from "../../../../../../packages/client/src/fake";
import {
  SettingId,
  TendyId,
  tendJobListed,
  type Control,
  type FoldersAsked,
  type Json,
  type ListedSetting,
} from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import {
  boxHeightPx,
  breakSegmentsOf,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";
import type { OpensAt } from "../../settings-port";
import { atJob } from "../../../../test-support/settings-page";
import {
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const ME = "/Users/you";

type Kept = {
  readonly id: string;
  readonly label: string;
  readonly control: Control;
  readonly value: Json;
};

const OWN: Kept = {
  id: "code.own",
  label: "Your folder of toolkits/ and roles/",
  control: { kind: "folder" },
  value: "",
};
const REPOSITORY: Kept = {
  id: "repository",
  label: "Repository",
  control: { kind: "repository" },
  value: "",
};

type Machine = { readonly [at: string]: readonly string[] | string };

const TREE: Machine = {
  [ME]: [".config", "code", "Music"],
  [`${ME}/code`]: ["shelf", "tend-code"],
  [`${ME}/code/tend-code`]: [],
  [`${ME}/code/shelf`]: [],
  "/Users": ["you"],
};

const listedOf = (
  kept: readonly Kept[],
  values: Map<string, Json>,
  from: ListedSetting["from"],
): ListedSetting[] =>
  kept.map((one) => ({
    setting: {
      id: SettingId.spelled(one.id),
      path: [],
      label: one.label,
      control: one.control,
      value: values.get(one.id) ?? one.value,
    },
    heading: "Tend",
    job: tendJobListed("gardens"),
    chosen: values.has(one.id),
    from,
    above: { kind: "default" },
    critical: null,
    passes: null,
    aboveValue: one.value,
    default: one.value,
    items: null,
  }));

const page = (
  machines: { readonly [machine: string]: Machine },
  here: readonly Kept[],
  home: readonly Kept[],
  known: readonly string[],
) => {
  const values = new Map<string, Json>();
  const asked: FoldersAsked[] = [];
  const written: { readonly id: string; readonly value: Json | null }[] = [];
  const folders = (input: FoldersAsked): Frame => {
    asked.push(input);
    const machine =
      machines[input.on.kind === "machine" ? input.on.machine : "mac"] ?? {};
    const at = input.at ?? ME;
    const held = machine[at];
    if (held === undefined) return failed(400, "invalid", `${at} is not there`);
    if (typeof held === "string") return failed(400, "invalid", held);
    return answered({ at, folders: held, known });
  };
  const write = (id: string, value: Json | null): Frame => {
    written.push({ id, value });
    values.set(id, value);
    return answered({ kind: "done", done: { written: id } });
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () =>
        answered(listedOf(home, values, { kind: "chosen", at: HOME })),
      "settings.listHere": () =>
        answered(listedOf(here, values, { kind: "machine" })),
      "settings.listOn": () =>
        answered(listedOf(here, values, { kind: "machine" })),
      "accounts.list": () => answered([]),
      "code.yours": () => answered({ kind: "unnamed" }),
      "folders.list": folders,
      "settings.changeHere": (choice) => write(choice.id, choice.value),
      "settings.changeOn": (choice) => write(choice.id, choice.value),
      "settings.change": changedThrough((choice) =>
        write(choice.id, choice.value),
      ),
    },
  });
  return { client, asked, written };
};

const opened = async (
  client: ReturnType<typeof page>["client"],
  first: OpensAt,
) =>
  (
    await act(async () =>
      drawnSettings(settingsData(HOME, [], "mac", ["devbox"]), {
        call: client.call,
        opensOn: first,
        appearance: RESTING_APPEARANCE,
        updates: null,
        onShown: () => {},
      }),
    )
  ).view;

const rowOf = async (id: string): Promise<HTMLElement> => {
  await waitFor(() =>
    expect(document.querySelector(`[data-setting="${id}"]`)).not.toBeNull(),
  );
  return document.querySelector(`[data-setting="${id}"]`) as HTMLElement;
};

const browse = async (id: string): Promise<HTMLElement> => {
  const row = await rowOf(id);
  await act(
    async () =>
      void fireEvent.click(within(row).getByRole("button", { name: "Browse" })),
  );
  return within(document.body).getByRole("dialog");
};

const options = (dialog: HTMLElement): readonly string[] =>
  within(dialog)
    .queryAllByRole("option")
    .map((one) => one.textContent ?? "");

const listed = async (dialog: HTMLElement, label: string): Promise<void> =>
  waitFor(() => expect(options(dialog)).toContain(label));

const press = (dialog: HTMLElement, label: string) =>
  act(
    async () =>
      void fireEvent.click(within(dialog).getByRole("option", { name: label })),
  );

const typeIn = (dialog: HTMLElement, text: string) =>
  act(
    async () =>
      void fireEvent.change(within(dialog).getByRole("searchbox"), {
        target: { value: text },
      }),
  );

const key = (dialog: HTMLElement, key: string, meta: boolean) =>
  act(
    async () =>
      void fireEvent.keyDown(within(dialog).getByRole("searchbox"), {
        key,
        metaKey: meta,
      }),
  );

describe("a folder is browsed, on the machine it is on", () => {
  test("your folder is named by clicks alone: the picker opens at home, opens a folder, and the folder shown is chosen", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    expect(options(dialog)).toEqual(["Up to Users", "code", "Music"]);
    expect(
      within(within(dialog).getByRole("group", { name: `In ${ME}` })).getByText(
        ME,
      ).textContent,
    ).toBe(ME);
    await press(dialog, "code");
    await listed(dialog, "tend-code");
    await press(dialog, "tend-code");
    await waitFor(() =>
      expect(
        within(dialog).getByText(`${ME}/code/tend-code holds no folder.`),
      ).toBeDefined(),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(dialog).getByRole("button", { name: "Choose tend-code" }),
        ),
    );
    await waitFor(() =>
      expect(shown.written).toEqual([
        { id: OWN.id, value: `${ME}/code/tend-code` },
      ]),
    );
    expect([
      shown.asked.map((one) => [one.on, one.at]),
      document.querySelector('[role="dialog"]'),
    ]).toEqual([
      [
        [{ kind: "machine", machine: "mac" }, null],
        [{ kind: "machine", machine: "mac" }, `${ME}/code`],
        [{ kind: "machine", machine: "mac" }, `${ME}/code/tend-code`],
      ],
      null,
    ]);
  });

  test("on a linked machine the list is that machine's, and the picker opens at the folder now set", async () => {
    const shown = page(
      { mac: TREE, devbox: { "/home/you/work": ["tend-code"] } },
      [{ ...OWN, value: "/home/you/work" }],
      [],
      [],
    );
    await opened(shown.client, atJob("machines"));
    await waitFor(() =>
      expect(
        document.querySelector('[data-machine-group="devbox"] [data-setting]'),
      ).not.toBeNull(),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(
            document.querySelector(
              '[data-machine-group="devbox"]',
            ) as HTMLElement,
          ).getByRole("button", { name: "Browse" }),
        ),
    );
    const dialog = within(document.body).getByRole("dialog");
    await listed(dialog, "tend-code");
    expect(shown.asked.at(-1)).toEqual({
      on: { kind: "machine", machine: "devbox" },
      at: "/home/you/work",
    });
  });

  test("on top it lists the folders Tend knows on that machine, and typing filters them with the rest", async () => {
    const shown = page(
      { mac: TREE },
      [OWN],
      [],
      [`${ME}/code/shelf`, "/Volumes/work"],
    );
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    expect(
      options(
        within(dialog).getByRole("group", { name: "Known on this machine" }),
      ),
    ).toEqual([`${ME}/code/shelf`, "/Volumes/work"]);
    await typeIn(dialog, "sh");
    expect(options(dialog)).toEqual([`${ME}/code/shelf`]);
    expect(
      within(dialog).getByText(`No folder in ${ME} matches sh.`),
    ).toBeDefined();
  });

  test("the keyboard works throughout: a path typed from the root goes there, arrows move, Enter opens, and the marked key takes the folder shown", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    await typeIn(dialog, `${ME}/code/`);
    await listed(dialog, "shelf");
    await key(dialog, "ArrowDown", false);
    await key(dialog, "ArrowDown", false);
    await key(dialog, "Enter", false);
    await waitFor(() =>
      expect(shown.asked.at(-1)?.at).toBe(`${ME}/code/shelf`),
    );
    await key(dialog, "Enter", true);
    await waitFor(() =>
      expect(shown.written).toEqual([
        { id: OWN.id, value: `${ME}/code/shelf` },
      ]),
    );
  });

  test("ArrowUp from no row marks the last one, and Escape gives focus back to Browse", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const row = await rowOf(OWN.id);
    within(row).getByRole("button", { name: "Browse" }).focus();
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    await key(dialog, "ArrowUp", false);
    expect(
      within(dialog).getByRole("option", { selected: true }).textContent,
    ).toBe("Music");
    await key(dialog, "Escape", false);
    expect(document.activeElement).toBe(
      within(row).getByRole("button", { name: "Browse" }),
    );
  });

  test("a folder whose name starts with a dot is listed once the typed text starts with one, and a path can still be typed whole and taken", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    await typeIn(dialog, ".");
    expect(options(dialog)).toEqual([".config"]);
    await typeIn(dialog, "/opt/tend-code");
    await key(dialog, "Enter", true);
    await waitFor(() =>
      expect(shown.written).toEqual([{ id: OWN.id, value: "/opt/tend-code" }]),
    );
  });

  test("a folder that cannot be read says so in the daemon's words, and the way up is still offered", async () => {
    const shown = page(
      {
        mac: {
          ...TREE,
          [`${ME}/code`]: `the folders in ${ME}/code could not be read (EACCES: permission denied)`,
        },
      },
      [{ ...OWN, value: `${ME}/code` }],
      [],
      [],
    );
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await waitFor(() =>
      expect(within(dialog).getByRole("alert").textContent).toBe(
        `the folders in ${ME}/code could not be read (EACCES: permission denied)`,
      ),
    );
    expect(options(dialog)).toEqual(["Up to you"]);
  });

  test("a repository kept per garden is browsed on the machine the garden is kept on, and an address git fetches from can be typed whole and taken", async () => {
    const shown = page({ mac: TREE }, [], [REPOSITORY], []);
    await opened(shown.client, atJob("gardens"));
    expect(
      document.querySelector(
        `[data-setting="${REPOSITORY.id}"] [data-folder-shown]`,
      )?.textContent,
    ).toBe("No repository");
    const dialog = await browse(REPOSITORY.id);
    expect(
      within(dialog).getByRole("searchbox").getAttribute("placeholder"),
    ).toBe("Filter, type a path, or paste a git address");
    await listed(dialog, "code");
    expect(shown.asked[0]).toEqual({
      on: { kind: "garden", garden: HOME },
      at: null,
    });
    await typeIn(dialog, "git@github.com:you/shelf.git");
    await key(dialog, "Enter", true);
    await waitFor(() =>
      expect(shown.written).toEqual([
        { id: REPOSITORY.id, value: "git@github.com:you/shelf.git" },
      ]),
    );
  });

  test("a known folder's path is said once and whole: the folder shown is not listed again among the known ones, and a known row is never cut", async () => {
    const LONG = `${ME}/code/shelf/a-folder-whose-name-runs-well-past-the-width-of-the-picker`;
    const shown = page({ mac: TREE }, [OWN], [], [ME, LONG]);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    const saying = (text: string) =>
      [...dialog.querySelectorAll<HTMLElement>("*")].filter(
        (one) =>
          [...one.children].every((child) => child.tagName === "WBR") &&
          one.textContent === text,
      );
    const long = saying(LONG);
    expect([
      saying(ME).length,
      long.length,
      long.map((one) => one.className.split(" ").includes("truncate")),
    ]).toEqual([1, 1, [false]]);
  });

  test("Escape closes the picker and nothing is written", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    await key(dialog, "Escape", false);
    expect([document.querySelector('[role="dialog"]'), shown.written]).toEqual([
      null,
      [],
    ]);
  });

  test("the folder picker search field and rows grow to at least 40px on touch while keeping desktop sizes", async () => {
    const shown = page({ mac: TREE }, [OWN], [], []);
    await opened(shown.client, atJob("machines"));
    const dialog = await browse(OWN.id);
    await listed(dialog, "code");
    const search = within(dialog).getByRole("searchbox");
    const option = within(dialog).getByRole("option", { name: "code" });
    expect(boxHeightPx(option, DESKTOP_LIGHT)).toBe(32);
    expect([
      boxHeightPx(search, PHONE_LIGHT) >= 40,
      boxHeightPx(option, PHONE_LIGHT) >= 40,
    ]).toEqual([true, true]);
  });

  test("the folder field's path and the picker's heading break after slashes rather than mid-word, and the heading still reads as one whole path", async () => {
    const shown = page(
      { mac: TREE },
      [{ ...OWN, value: `${ME}/code/tend-code` }],
      [],
      [],
    );
    await opened(shown.client, atJob("machines"));
    const shownPath = (await rowOf(OWN.id)).querySelector(
      "[data-folder-shown]",
    )!;
    const shownStyle = computedStyleOf(shownPath, DESKTOP_LIGHT);
    expect([
      shownStyle.get("word-break") === "break-all",
      shownStyle.get("overflow-wrap"),
    ]).toEqual([false, "break-word"]);
    expect(breakSegmentsOf(shownPath)).toEqual([
      "/Users/",
      "you/",
      "code/",
      "tend-",
      "code",
    ]);
    const dialog = await browse(OWN.id);
    await waitFor(() =>
      expect(within(dialog).getByText(`${ME}/code/tend-code`)).toBeTruthy(),
    );
    const heading = within(dialog).getByText(`${ME}/code/tend-code`);
    const headingStyle = computedStyleOf(heading, DESKTOP_LIGHT);
    expect([
      headingStyle.get("word-break") === "break-all",
      headingStyle.get("overflow-wrap"),
    ]).toEqual([false, "break-word"]);
    expect(heading.textContent).toBe(`${ME}/code/tend-code`);
    expect(breakSegmentsOf(heading)).toEqual([
      "/Users/",
      "you/",
      "code/",
      "tend-",
      "code",
    ]);
  });
});
