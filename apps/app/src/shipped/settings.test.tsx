import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered, type Script } from "../../../../packages/client/src/fake";
import {
  ProgramName,
  REPOSITORY,
  SettingId,
  TendyId,
  type Control,
  type Json,
  type ListedSetting,
  type SettingJob,
  type ProgramAccounts,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { chooseForAccount, chooseIn } from "../../test-support/menus";
import { HOME_RUNS } from "../../test-support/home-runs";
import {
  frameShown,
  glyphed,
  jumpedTo,
  pageAs,
  pageOn,
} from "../../test-support/page";
import { revealedSections } from "../../test-support/scrolled-sections";
import { relayReach, WINDOW_REACH } from "../kit/offered";
import type { UpdatesPort } from "../updates/updates";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const WILLOW = TendyId.spelled("t-dusk-otter");
const WORDS = "made-up-secret-words-7c2";

const declared = (
  id: string,
  heading: string,
  job: SettingJob,
  label: string,
  control: Control,
  value: Json,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value, control },
  heading,
  job,
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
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
  prepare: () => NEVER,
  cancel: () => NEVER,
  install: () => NEVER,
  switchNow: () => NEVER,
  retry: () => NEVER,
  subscribe: () => NEVER,
  builds: () => NEVER,
  restart: () => NEVER,
};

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
const gardenShown = (garden: TendyId): HTMLElement | null =>
  panel().querySelector<HTMLElement>(`[data-garden-settings="${garden}"]`);
const row = (id: string): HTMLElement =>
  [...panel().querySelectorAll<HTMLElement>(`[data-setting="${id}"]`)].at(-1)!;
const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));
const rail = (name: string): Promise<void> =>
  press(
    within(
      within(panel()).getByRole("navigation", { name: "Settings sections" }),
    ).getByRole("button", { name }),
  );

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
  within(section("Look and keys")).getByRole("button", { name: /^The kit/ });

const sectionWords = (name: string): readonly string[] =>
  [...section(name).querySelectorAll("h3, button, [role=radio], summary")].map(
    (one) => one.textContent!.replace(/\d+$/, "").trim(),
  );

describe("Settings opened from the frame", () => {
  test("its foot press opens one page headed Settings: eight sections in order, named again down the side, and no tabs; without an updates port Updates is left out", async () => {
    pageAs(fixture(), SETTINGS, WINDOW_REACH, STILL);
    await settingsFromTheFoot();
    const sections = [
      "Sign-ins",
      "Secrets",
      "Safety",
      "Gardens",
      "Machines",
      "Phone",
      "Look and keys",
      "Updates",
    ];
    expect([
      panel().querySelector("[data-settings] h1")?.textContent,
      headings(),
      railWords(),
      within(panel()).queryByRole("tablist"),
      glyphed(within(panel()).getByRole("button", { name: "Sign-ins" })),
    ]).toEqual(["Settings", sections, sections, null, ["Sign-ins", true]]);
    cleanup();
    pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    expect(headings()).toEqual(sections.slice(0, 7));
  });

  test("every section holds its own rows and presses, read once as the page opens: Home's settings once, the links, and accounts and phones per machine", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await frameShown();
    const listedBefore = callsTo("settings.list").length;
    await settingsFromTheFoot();
    await waitFor(() =>
      expect(
        section("Safety").querySelector('[data-setting="gate.safety"]'),
      ).not.toBeNull(),
    );
    expect({
      signins: [...section("Sign-ins").querySelectorAll("[data-accounts]")].map(
        (one) => one.getAttribute("data-accounts"),
      ),
      secrets: [...section("Secrets").querySelectorAll("[data-setting]")].map(
        (one) => one.getAttribute("data-setting"),
      ),
      safety: [...section("Safety").querySelectorAll("h3")].map(
        (one) => one.textContent,
      ),
      gardens: [...section("Gardens").querySelectorAll("h3")].map(
        (one) => one.textContent,
      ),
      machines: [
        ...section("Machines").querySelectorAll(
          "[data-machine-row] [data-row-label]",
        ),
      ].map((one) => one.firstChild?.textContent),
      phone: [...section("Phone").querySelectorAll("[data-phone]")].map((one) =>
        one.getAttribute("data-phone"),
      ),
      look: sectionWords("Look and keys"),
      listed: callsTo("settings.list").length - listedBefore,
      links: callsTo("machines.links").length > 0,
      accounts: callsTo("accounts.list"),
      here: callsTo("settings.listHere").length > 0,
      phones: callsTo("phone.state").slice(0, 2),
      press: glyphed(kitPress()),
      kit: kitPress().parentElement!.textContent,
    }).toEqual({
      signins: ["local", "devbox"],
      secrets: ["github.token"],
      safety: ["Reviewed now"],
      gardens: ["Home"],
      machines: ["This machine", "devbox"],
      phone: ["local", "devbox"],
      look: ["Light", "Dark", "System", "Keyboard shortcuts", "The kitK"],
      listed: 1,
      links: true,
      accounts: [{ machine: "local" }, { machine: "devbox" }],
      here: true,
      phones: [{ machine: "local" }, { machine: "devbox" }],
      press: ["The kitK", true],
      kit: "Every part Tend draws withThe kitK",
    });
  });

  test("a press down the side scrolls to that section", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    revealedSections(scroll);
    await rail("Machines");
    await rail("Look and keys");
    expect(revealedSections(scroll)).toEqual(["machines", "look"]);
  });

  test("a select of Home's under Safety writes it to Home's Tendy, and a kept secret replaced under Secrets goes from its field to settings.secret and is nowhere on the page after", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
    await waitFor(() =>
      expect(
        section("Safety").querySelector('[data-setting="gate.safety"]'),
      ).not.toBeNull(),
    );
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await waitFor(() =>
      expect(callsTo("settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "gate.safety", value: "yolo", was: null }],
        },
      ]),
    );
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
      section("Gardens").querySelector('[data-setting="github.token"]'),
    ]).toEqual([null, false, null]);
  });

  test("a kept secret under Secrets says it is kept and what uses it; its trash asks first, naming it and Home, Cancel sends nothing, and Remove sends settings.removeSecret by its id", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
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

  test("Health of every machine opens Health, and The kit under Look and keys opens the kit", async () => {
    const { scroll } = pageOn(fixture(), SETTINGS);
    scroll.isNearView = () => false;
    await settingsFromTheFoot();
    await press(kitPress());
    await waitFor(() =>
      expect(
        page().queryByRole("tabpanel", { name: "The kit" }),
      ).not.toBeNull(),
    );
    await settingsFromTheFoot();
    await chooseIn(
      panel().querySelector<HTMLElement>('[data-machine-row="local"]')!,
      "This machine",
      "Health of every machine",
    );
    await waitFor(() =>
      expect(page().queryByRole("tabpanel", { name: "Health" })).not.toBeNull(),
    );
  });

  test("the gear in a garden's header opens the page scrolled to Gardens with that garden shown under Home, reads that garden's settings, and draws no menu of gardens", async () => {
    const { callsTo, scroll } = pageOn(fixture(), SETTINGS);
    await settingsFromTheGear("Moss");
    await waitFor(() =>
      expect(callsTo("tendies.settings")).toContainEqual({ tendy: MOSS }),
    );
    expect([
      revealedSections(scroll),
      gardenShown(MOSS) !== null,
      within(section("Gardens")).queryByRole("button", { name: "Garden" }),
      panel().querySelector('[data-garden-picker], [role="menu"]'),
    ]).toEqual([["gardens"], true, null, null]);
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
      job: "gardens",
      chosen: true,
      from: { kind: "chosen", at: MOSS },
      above: { kind: "chosen", at: JUNIPER },
      critical: null,
      aboveValue: "git@github.com:you/shelf.git",
      default: "",
      items: null,
    };
    pageOn(data, {
      ...SETTINGS,
      "tendies.settings": () => answered([repository]),
    });
    await settingsFromTheGear("Moss");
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
  test("left at Machines and opened again, it scrolls to Machines", async () => {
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
    expect(revealedSections(scroll)).toEqual(["machines"]);
  });

  test("a name being typed and the garden shown stay as they are while new live data arrives", async () => {
    const { client } = pageOn(fixture(), SETTINGS);
    await settingsFromTheGear("Willow");
    await waitFor(() => expect(gardenShown(WILLOW)).not.toBeNull());
    await act(async () => void client.show({ ...fixture(), automations: [] }));
    expect(gardenShown(WILLOW)).not.toBeNull();
    const program = await waitFor(() =>
      panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!,
    );
    await chooseForAccount(panel(), "work-pi", "Pi", "Add key tag");
    fireEvent.change(
      within(program).getByRole("textbox", { name: "New Pi key tag name" }),
      { target: { value: "night-shift" } },
    );
    await act(async () => void client.show({ ...fixture(), automations: [] }));
    expect(
      (
        within(program).getByRole("textbox", {
          name: "New Pi key tag name",
        }) as HTMLInputElement
      ).value,
    ).toBe("night-shift");
  });

  test("Cancel in a list's opened item closes it, sends nothing, and puts focus back on the item that opened it", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS);
    await settingsFromTheFoot();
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
    const program = await waitFor(() =>
      panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!,
    );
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
      callsTo("settings.writeHere"),
    ]).toEqual([true, null, true, []]);
  });
});

describe("Settings on the phone through the relay", () => {
  test("it shows This phone alone, with no sections down the side, and reads none of the Mac's settings", async () => {
    const { client } = pageAs(
      fixture(),
      SETTINGS,
      relayReach({
        name: "iPhone",
        relay: "https://relay.test",
        words: phoneWordsFor("phone"),
        versions: { here: "0.0.1", computer: null },
        forget: async () => {},
      }),
      null,
    );
    await settingsFromTheFoot();
    await waitFor(() =>
      expect(page().getByRole("region", { name: "This phone" })).toBeDefined(),
    );
    expect([
      page().queryByRole("navigation", { name: "Settings sections" }),
      page().queryByRole("tablist", { name: "Settings" }),
      client.calls
        .filter(
          (call) =>
            call.name.startsWith("settings.") ||
            call.name.startsWith("accounts.") ||
            call.name.startsWith("phone."),
        )
        .map((call) => call.name),
    ]).toEqual([null, null, []]);
  });
});
