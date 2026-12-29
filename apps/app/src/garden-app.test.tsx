import "../test-support/dom";
import {
  keptGardensIn,
  SAFETY_KEEPER,
  SETTINGS_KEEPER,
} from "../test-support/settings-page";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { WINDOW_REACH } from "./kit/offered";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import {
  answered,
  failed,
  fakeClient,
  waiting,
  type Scene,
  type Script,
} from "../../../packages/client/src/fake";
import {
  CallId,
  withQuestions,
  GIVE_CALL,
  NO_EDITS,
  ProgramName,
  RoleId,
  TendyId,
  type ArchivedLine,
  type NewHome,
  type Row,
  type SignInOpen,
  type SignInStarted,
  type TranscriptRow,
  type WaitingCall,
  tendJobListed,
} from "../../../packages/protocol/src/index";
import type { Data } from "../../../packages/view/src/index";
import {
  archivedFixture,
  backyardsFixture,
  FIXTURE_AT,
  FIXTURE_NOW,
  fixture,
  planted,
  sharedMapFixture,
  fromDevboxFixture,
  linkDownFixture,
  snoozedFixture,
  wokenIn,
} from "../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../packages/world/src/fake";
import { GardenApp, HOME_OPENING, NOW_EVERY_MS } from "./garden-app";
import { LINKS_EVERY_MS } from "./first-page";
import { openingOf, type Opening } from "./shell/tabs";
import { TOAST_MS } from "./kit/refusal";
import { frame, openMenu } from "../test-support/dom";
import { RESTING_APPEARANCE } from "../test-support/appearance";
import { markBeside, markOf, THREE_KINDS } from "../test-support/program-marks";
import { DESK_SCREENS } from "../test-support/screens";
import { fakeScroll, reachEarlier } from "../test-support/scroll";
import { revealedSections as revealed } from "../test-support/scrolled-sections";
import { pickingNothing } from "../test-support/files";
import { revealInBrowser } from "./files/downloads";
import { NO_ALERTS, type Alerts, type AskNote } from "./asks/alerts";
import { fakeVisibility } from "../test-support/visibility";
import { HOME_RUNS } from "../test-support/home-runs";
import { memoryNotes } from "../test-support/starts";
import { bubblesFolded } from "../test-support/descriptions/ports";
import { fakeStored } from "./stored/fake";
import type { UpdateSnapshot, UpdatesPort } from "./updates/updates";
import { REFRESH_LIMIT_MS } from "./updates/refreshing";
import { firstLineWithin } from "./start/first-line";
import { START_LIMIT_MS } from "./start/first-paint";
import {
  DUSK_OTTER,
  HOME_PROPOSAL,
  JUNIPER,
  MOSS,
  NOWHERE_OUTSIDE,
  NO_TRANSCRIPT,
  OWN_ASKS,
  REED,
  SPROUT,
  WREN,
  ageOn,
  askIn,
  body,
  callsTo,
  canvas,
  describedAs,
  gardenLine,
  headed,
  heardOn,
  homeProposing,
  lostLine,
  manualEvery,
  menuOf,
  mounted,
  mountedIn,
  mountedOn,
  mountedWide,
  mountedWith,
  narrowIn,
  outSeen,
  proposals,
  selected,
  sideTree,
  sprout,
  startTendy,
  startedWhenActive,
  strip,
  talk,
  talkedTo,
  tend,
  waited,
  type KeptRuns,
  TURNS_AT_ONCE,
} from "../test-support/garden-app-harness";

afterEach(cleanup);

const gardensShown = (panel: HTMLElement): readonly string[] =>
  [...panel.querySelectorAll<HTMLElement>("[data-garden-settings]")].map(
    (one) => one.dataset["gardenSettings"] ?? "",
  );

const railAt = (panel: HTMLElement): readonly string[] =>
  [
    ...within(panel)
      .getByRole("navigation", { name: "Settings sections" })
      .querySelectorAll("[aria-current]"),
  ].map((one) => one.textContent ?? "");

const gearOf = (name: string): Promise<HTMLElement> =>
  waitFor(() =>
    within(body().getByRole("tabpanel")).getByRole("button", {
      name: `${name}'s settings`,
    }),
  );

describe("the Settings tab", () => {
  test("opens one topic at a time and writes the selected setting to Home", async () => {
    const listed = {
      setting: {
        id: "agents.sound",
        path: [],
        label: "Sound",
        value: true,
        control: { kind: "toggle" },
      },
      heading: "Agents",
      job: tendJobListed("look"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([listed, ...HOME_RUNS]),
        "settings.change": (asked) =>
          answered({
            kind: "done",
            done: { changed: asked.changes.map((change) => change.id) },
          }),
      },
    });
    render(
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "settings" }], { kind: "settings" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{
          open: () => {},
          copy: async () => {},
          file: async () => ({ kind: "opened" }),
        }}
        leaves={{ random: () => 0, still: () => false }}
        turn={TURNS_AT_ONCE}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null}
        overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    );
    const panel = await body().findByRole("tabpanel", { name: "Settings" });
    expect(railAt(panel)).toEqual(["Programs and models"]);
    await act(
      async () =>
        void fireEvent.click(
          within(panel).getByRole("button", {
            name: "Appearance and shortcuts",
          }),
        ),
    );
    expect(
      within(panel).getByRole("radiogroup", { name: "Appearance" }),
    ).toBeDefined();
    expect(railAt(panel)).toEqual(["Appearance and shortcuts"]);
    expect(gardensShown(panel)).toEqual([]);
    fireEvent.click(
      await within(panel).findByRole("switch", { name: "Sound" }),
    );
    await waitFor(() =>
      expect(callsTo(client, "settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "agents.sound", value: false, was: null }],
        },
      ]),
    );
  });
});

describe("settings opened for the programs", () => {
  test("with no program on, the start's press to the garden's settings opens Settings at Programs and models, where the programs are", async () => {
    mounted({ stream: [fixture()] });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    const runs = await within(dialog).findByRole("button", {
      name: /^Runs on/,
    });
    await act(async () => fireEvent.click(runs));
    const press = await body().findByRole("button", {
      name: "Open the garden's settings",
    });
    await act(async () => fireEvent.click(press));
    expect(railAt(body().getByRole("tabpanel", { name: "Settings" }))).toEqual([
      "Programs and models",
    ]);
  });
});

describe("settings reopened in the same run", () => {
  test("closed at Machines and opened again from the sidebar, Settings scrolls to Machines", async () => {
    const { scroll } = mountedOn(
      { stream: [fixture()] },
      openingOf([{ kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    const first = await body().findByRole("tabpanel", { name: "Settings" });
    fireEvent.click(
      within(
        within(first).getByRole("navigation", { name: "Settings sections" }),
      ).getByRole("button", { name: "Machines" }),
    );
    await act(async () =>
      fireEvent.click(body().getByRole("button", { name: "Close Settings" })),
    );
    await waitFor(() =>
      expect(body().queryByRole("tabpanel", { name: "Settings" })).toBeNull(),
    );
    revealed(scroll);
    await act(async () =>
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-shell-side]")!,
        ).getByRole("button", { name: /^Settings/ }),
      ),
    );
    await body().findByRole("tabpanel", { name: "Settings" });
    expect(railAt(body().getByRole("tabpanel", { name: "Settings" }))).toEqual([
      "Machines",
    ]);
    expect(revealed(scroll)).toEqual([]);
  });

  test("closed on Willow's settings and opened again from the sidebar, Settings shows Willow's", async () => {
    mountedOn(
      { stream: [fixture()] },
      openingOf([{ kind: "tendy", tendy: DUSK_OTTER }], {
        kind: "tendy",
        tendy: DUSK_OTTER,
      }),
      { runs: [] },
    );
    await act(async () => fireEvent.click(await gearOf("Willow")));
    await body().findByRole("tabpanel", { name: "Settings" });
    await act(async () =>
      fireEvent.click(body().getByRole("button", { name: "Close Settings" })),
    );
    await waitFor(() =>
      expect(body().queryByRole("tabpanel", { name: "Settings" })).toBeNull(),
    );
    await act(async () =>
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-shell-side]")!,
        ).getByRole("button", { name: /^Settings/ }),
      ),
    );
    expect(
      gardensShown(await body().findByRole("tabpanel", { name: "Settings" })),
    ).toEqual([DUSK_OTTER]);
  });
});

describe("the gear in a garden's header", () => {
  const openSettingsFromGear = async (name: string): Promise<HTMLElement> => {
    fireEvent.click(await gearOf(name));
    return body().findByRole("tabpanel", { name: "Settings" });
  };

  test("opens the Settings tab with that garden's own settings shown, which reads that garden's settings", async () => {
    const { client } = mountedOn(
      { stream: [fixture()] },
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      { runs: [] },
    );
    const panel = await openSettingsFromGear("Moss");
    expect([selected(), gardensShown(panel)]).toEqual(["Settings", [MOSS]]);
    await waitFor(() =>
      expect(callsTo(client, "tendies.settings")).toContainEqual({
        tendy: MOSS,
      }),
    );
  });

  test("the garden it opened for stays shown after going to Machines and back to Garden settings", async () => {
    mountedOn(
      { stream: [fixture()] },
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      { runs: [] },
    );
    const panel = await openSettingsFromGear("Moss");
    const rail = within(
      within(panel).getByRole("navigation", { name: "Settings sections" }),
    );
    await act(async () =>
      fireEvent.click(rail.getByRole("button", { name: "Machines" })),
    );
    await act(async () =>
      fireEvent.click(rail.getByRole("button", { name: "Garden settings" })),
    );
    expect(
      gardensShown(body().getByRole("tabpanel", { name: "Settings" })),
    ).toEqual([MOSS]);
  });

  test("on Home's board it opens the page at its top with no garden's own settings shown, and a second press after going to another job opens the top again", async () => {
    mounted({});
    const panel = await openSettingsFromGear("Home");
    const first = [gardensShown(panel), railAt(panel)];
    fireEvent.click(
      within(
        within(panel).getByRole("navigation", { name: "Settings sections" }),
      ).getByRole("button", { name: "Appearance and shortcuts" }),
    );
    fireEvent.click(
      document.querySelector('[role="tab"][data-tab-id="home"]') as HTMLElement,
    );
    const reopened = await openSettingsFromGear("Home");
    expect([first, [gardensShown(reopened), railAt(reopened)]]).toEqual([
      [[], ["Programs and models"]],
      [[], ["Programs and models"]],
    ]);
  });
});

describe("the Archive tab", () => {
  const CLOVER = TendyId.spelled("t-clover");
  const archived = (): Script => ({
    ...NO_TRANSCRIPT,
    "tendies.archived": () => answered(archivedFixture()),
  });

  test("the sidebar's Archive press opens the Archive tab and then reads as where you are", async () => {
    mounted({ script: archived() });
    const foot = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-shell] [data-side-foot]")!,
    );
    await act(async () =>
      fireEvent.click(within(foot).getByRole("button", { name: "Archive" })),
    );
    expect([
      selected(),
      within(foot)
        .getByRole("button", { name: "Archive" })
        .getAttribute("aria-current"),
    ]).toEqual(["Archive", "page"]);
  });

  test("a tab whose Tendy left the data offers the archive, whose press opens the Archive tab with the rows tendies.archived answers, read again on each new data frame", async () => {
    const { client } = mounted({ stream: [fixture()], script: archived() });
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    expect(selected()).toBe("Moss");
    const before = fixture();
    const left = before.tendies.filter(
      (tendy) => tendy.id !== MOSS && tendy.parent !== MOSS,
    );
    act(() =>
      client.show({
        ...before,
        tendies: left,
        descriptions: before.descriptions.filter((one) =>
          left.some((tendy) => tendy.id === one.tendy),
        ),
      }),
    );
    const panel = await body().findByRole("tabpanel");
    expect(panel.textContent).toContain(
      "Moss is no longer here. It may have been archived.",
    );
    expect(callsTo(client, "tendies.archived")).toEqual([{}]);

    await act(async () =>
      fireEvent.click(
        within(panel).getByRole("button", { name: "Open the Archive" }),
      ),
    );
    expect(selected()).toBe("Archive");
    const archive = await body().findByRole("tabpanel", { name: "Archive" });
    await waitFor(() =>
      expect(
        [...archive.querySelectorAll("[data-archive-row]")].map((row) =>
          row.getAttribute("data-archive-row"),
        ),
      ).toEqual(["t-yarrow", "t-clover", "t-sorrel", "t-bracken"]),
    );
    expect(callsTo(client, "tendies.archived")).toEqual([{}, {}]);

    await act(async () => client.show(fixture()));
    expect(callsTo(client, "tendies.archived")).toEqual([{}, {}, {}]);
  });

  test("archiving from the sidebar while another garden is in view says so with its Restore, as archiving from its own tab does, and Archive then lists both", async () => {
    const FERN = TendyId.spelled("t-fern");
    const shelf: ArchivedLine[] = [];
    const shown = { data: fixture() };
    const ending = (tendy: TendyId): Data => {
      const record = shown.data.tendies.find((one) => one.id === tendy)!;
      shelf.unshift({
        id: tendy,
        name: record.name,
        role: record.role,
        parent: record.parent,
        startedAt: record.startedAt,
        endedAt: "2026-11-11T11:40:00.000Z",
        endedBy: { kind: "person" },
        why: null,
        kept: true,
        machine: "local",
        deletion: null,
        leaves: { kind: "nothing" },
      });
      const left = shown.data.tendies.filter(
        (one) => one.id !== tendy && one.parent !== tendy,
      );
      shown.data = {
        ...shown.data,
        tendies: left,
        descriptions: shown.data.descriptions.filter((one) =>
          left.some((each) => each.id === one.tendy),
        ),
      };
      return shown.data;
    };
    const { client } = mountedIn(FERN, {
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
        "tendies.archived": () => answered(shelf),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    expect(selected()).toBe("Fern");

    const answerMoss = client.holds();
    await menuOf(gardenLine(MOSS), "Archive");
    await act(async () => client.show(ending(MOSS)));
    await act(async () => answerMoss());
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Moss is archived."),
    );
    expect(
      within(strip()!).getByRole("button", { name: "Restore" }),
    ).toBeDefined();
    expect(selected()).toBe("Fern");

    const answerFern = client.holds();
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "e", metaKey: true }),
    );
    await act(async () => client.show(ending(FERN)));
    await act(async () => answerFern());
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Fern is archived."),
    );
    expect(
      within(strip()!).getByRole("button", { name: "Restore" }),
    ).toBeDefined();

    const jump = () =>
      body().getByRole("combobox", {
        name: "Jump to a garden, a Tendy or a setting",
      });
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
    );
    await act(
      async () =>
        void fireEvent.change(jump(), { target: { value: "> archive" } }),
    );
    await act(async () => void fireEvent.keyDown(jump(), { key: "Enter" }));
    const archive = await body().findByRole("tabpanel", { name: "Archive" });
    await waitFor(() =>
      expect(
        [...archive.querySelectorAll("[data-archive-row]")].map((row) =>
          row.getAttribute("data-archive-row"),
        ),
      ).toEqual(["t-fern", "t-moss"]),
    );
  });

  test("Restore on a row opens the restored Tendy's tab", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [fixture()],
      script: {
        ...archived(),
        "tendies.restore": () =>
          answered({ kind: "done", done: { restored: CLOVER } }),
      },
    });
    render(
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "archive" }], { kind: "archive" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{
          open: () => {},
          copy: async () => {},
          file: async () => ({ kind: "opened" }),
        }}
        leaves={{ random: () => 0, still: () => false }}
        turn={TURNS_AT_ONCE}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null}
        overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    );
    const row = (await body().findByText("Clover")).closest(
      "[data-archive-row]",
    ) as HTMLElement;
    await act(async () =>
      fireEvent.click(within(row).getByRole("button", { name: "Restore" })),
    );
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }]);
    expect(selected()).toBe("Clover");
  });
});

describe("the palette", () => {
  const CLOVER = TendyId.spelled("t-clover");
  const TITLE = "Jump to a garden, a Tendy or a setting";
  const jumpBox = () =>
    within(body().getByRole("navigation", { name: "Gardens" })).getByRole(
      "button",
      { name: /^Jump/ },
    );
  const palette = () => body().queryByRole("dialog", { name: TITLE });
  const field = () => body().getByRole("combobox", { name: TITLE });
  const commandK = (target: Element = document.body) =>
    fireEvent.keyDown(target, { key: "k", metaKey: true });
  const typed = async (words: string) =>
    act(async () => fireEvent.change(field(), { target: { value: words } }));
  const entered = async () =>
    act(async () => fireEvent.keyDown(field(), { key: "Enter" }));
  const archived = (restore: Script["tendies.restore"]): Script => ({
    ...NO_TRANSCRIPT,
    "tendies.archived": () => answered(archivedFixture()),
    "tendies.restore": restore,
  });
  const labels = () =>
    [...document.querySelectorAll('[role="group"]')].map((group) => [
      group.getAttribute("aria-label"),
      [...group.querySelectorAll('[role="option"] > span:nth-child(2)')].map(
        (label) => label.textContent,
      ),
    ]);

  test("the jump box opens it and a second press closes it, and ⌘K from anywhere on the page does the same", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    fireEvent.click(jumpBox());
    expect(palette()).not.toBeNull();
    fireEvent.click(jumpBox());
    expect(palette()).toBeNull();
    await act(async () => commandK(gardenLine(MOSS)));
    expect(palette()).not.toBeNull();
    await act(async () => commandK(field()));
    expect(palette()).toBeNull();
  });

  test("Ctrl+K opens it too; a held key, ⌘⇧K and ⌘⌥K do not", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    await act(async () =>
      fireEvent.keyDown(document.body, {
        key: "K",
        metaKey: true,
        shiftKey: true,
      }),
    );
    await act(async () =>
      fireEvent.keyDown(document.body, {
        key: "k",
        metaKey: true,
        altKey: true,
      }),
    );
    await act(async () =>
      fireEvent.keyDown(document.body, {
        key: "k",
        metaKey: true,
        repeat: true,
      }),
    );
    expect(palette()).toBeNull();
    await act(async () =>
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true }),
    );
    expect(palette()).not.toBeNull();
  });

  test("with nothing typed it lists the three actions, then Home and every Tendy", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    expect(labels()).toEqual([
      [
        "Actions",
        [
          "New Tendy",
          "Archive",
          "Health",
          "Split right",
          "Open in its own window",
        ],
      ],
      [
        "Tendies",
        [
          "Home",
          "Moss",
          "Linden",
          "Rowan",
          "Maple",
          "Willow",
          "Fern",
          "Poppy",
          "Thistle",
        ],
      ],
    ]);
  });

  test("Jump opens while composing a new Tendy and closing it keeps the draft", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    expect(
      body().getByRole("region", { name: "New Tendy in Home" }),
    ).toBeDefined();
    fireEvent.click(jumpBox());
    expect(palette()).not.toBeNull();
    fireEvent.keyDown(palette()!, { key: "Escape" });
    expect(
      body().getByRole("region", { name: "New Tendy in Home" }),
    ).toBeDefined();
  });

  test("⌘K with spent lists the setting for errors that mean a key is spent, and choosing it opens Settings gliding to its row, lit for a moment", async () => {
    const spent = {
      setting: {
        id: "models.spent",
        path: [],
        label: "Errors that mean a key is spent",
        value: [],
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
    const sound = {
      setting: {
        id: "agents.sound",
        path: [],
        label: "Sound",
        value: true,
        control: { kind: "toggle" },
      },
      heading: "Agents",
      job: tendJobListed("look"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    };
    const { scroll, clock } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([sound, spent, ...HOME_RUNS]),
        "settings.listHere": () => answered([]),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("spent");
    await waitFor(() =>
      expect(labels()).toContainEqual([
        "Settings",
        ["Errors that mean a key is spent"],
      ]),
    );
    const option = [
      ...document.querySelectorAll<HTMLElement>(
        '[role="group"][aria-label="Settings"] [role="option"]',
      ),
    ][0]!;
    await act(async () => fireEvent.click(option));
    await waitFor(() =>
      expect(
        document.querySelector('[data-setting="models.spent"]'),
      ).not.toBeNull(),
    );
    act(() => scroll.resize());
    const row = await waitFor(() => {
      const found = scroll.revealed.find(
        (one) => one.element.getAttribute("data-setting") === "models.spent",
      );
      expect(found?.way).toBe("glide");
      return found!.element;
    });
    const lit = row.hasAttribute("data-landed");
    act(() => clock.advance(2_000));
    expect([
      palette(),
      selected(),
      lit,
      row.hasAttribute("data-landed"),
    ]).toEqual([null, "Settings", true, false]);
  });

  test("a second ⌘K pick focuses the requested topic, removing inactive account controls", async () => {
    const token = {
      setting: {
        id: "linear.token",
        path: [],
        label: "Linear token",
        value: null,
        control: { kind: "secret" },
      },
      heading: "Linear",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: JUNIPER },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: null,
      default: null,
      items: null,
    };
    const sound = {
      setting: {
        id: "agents.sound",
        path: [],
        label: "Sound",
        value: true,
        control: { kind: "toggle" },
      },
      heading: "Agents",
      job: tendJobListed("look"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    };
    const { scroll } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([sound, token, ...HOME_RUNS]),
        "settings.listHere": () => answered([]),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    const picked = async (words: string, label: string): Promise<void> => {
      await act(async () => commandK());
      await typed(words);
      await waitFor(() =>
        expect(labels()).toContainEqual(["Settings", [label]]),
      );
      await act(async () =>
        fireEvent.click(
          [
            ...document.querySelectorAll<HTMLElement>(
              '[role="group"][aria-label="Settings"] [role="option"]',
            ),
          ][0]!,
        ),
      );
    };
    await picked("linear", "Linear token");
    const first = await waitFor(() =>
      document.querySelector<HTMLElement>('[data-setting="linear.token"]')!,
    );
    await picked("sound", "Sound");
    const landed = await waitFor(() => {
      const found = scroll.revealed.find(
        (one) => one.element.getAttribute("data-setting") === "agents.sound",
      );
      expect(found?.way).toBe("glide");
      return found!.element;
    });
    expect([!first.isConnected, landed.hasAttribute("data-landed")]).toEqual([
      true,
      true,
    ]);
  });

  test("⌘K offers a secret only once it is kept, as the page draws no row for one not kept", async () => {
    const secret = (id: string, label: string, from: unknown) => ({
      setting: {
        id,
        path: [],
        label,
        value: null,
        control: { kind: "secret" },
      },
      heading: "GitHub",
      job: tendJobListed("gardens"),
      chosen: false,
      from,
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: null,
      default: null,
      items: null,
    });
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () =>
          answered([
            secret("github.token", "GitHub token", { kind: "default" }),
            secret("linear.token", "Linear token", {
              kind: "chosen",
              at: JUNIPER,
            }),
            ...HOME_RUNS,
          ]),
        "settings.listHere": () => answered([]),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("token");
    await waitFor(() =>
      expect(labels()).toContainEqual(["Settings", ["Linear token"]]),
    );
  });

  test("⌘K lands on a setting of this machine in its row under Machines", async () => {
    const folder = {
      setting: {
        id: "your.folder",
        path: [],
        label: "Your folder",
        value: "/work",
        control: { kind: "text", trims: true },
      },
      heading: "Tend",
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "machine" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: "",
      default: "",
      items: null,
    };
    const { scroll } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([...HOME_RUNS]),
        "settings.listHere": () => answered([folder]),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("your folder");
    await waitFor(() =>
      expect(labels()).toContainEqual(["Settings", ["Your folder"]]),
    );
    await act(async () =>
      fireEvent.click(
        [
          ...document.querySelectorAll<HTMLElement>(
            '[role="group"][aria-label="Settings"] [role="option"]',
          ),
        ][0]!,
      ),
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-setting="your.folder"]'),
      ).not.toBeNull(),
    );
    act(() => scroll.resize());
    const row = await waitFor(() => {
      const found = scroll.revealed.find(
        (one) => one.element.getAttribute("data-setting") === "your.folder",
      );
      expect(found?.way).toBe("glide");
      return found!.element;
    });
    expect([
      row
        .closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
      row.hasAttribute("data-landed"),
    ]).toEqual(["machines", true]);
  });

  test("⌘K lands on Home's Safety in its row under Safety, the press down the side saying Safety is where you are", async () => {
    const gate = {
      setting: {
        id: "gate.safety",
        path: [],
        label: "Safety",
        value: "yolo",
        control: {
          kind: "gate",
          options: [
            { value: "reviewing", words: "Reviews each call" },
            { value: "yolo", words: "Lets every call through" },
          ],
        },
      },
      heading: "Tend",
      job: tendJobListed("safety"),
      chosen: true,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: "reviewing",
      default: "reviewing",
      items: null,
    };
    const { scroll } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([gate, ...HOME_RUNS]),
        "settings.listHere": () => answered([]),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("lets every call");
    await waitFor(() =>
      expect(labels()).toContainEqual(["Settings", ["Safety"]]),
    );
    await act(async () =>
      fireEvent.click(
        [
          ...document.querySelectorAll<HTMLElement>(
            '[role="group"][aria-label="Settings"] [role="option"]',
          ),
        ][0]!,
      ),
    );
    act(() => scroll.resize());
    const row = await waitFor(() => {
      const found = scroll.revealed.find(
        (one) => one.element.getAttribute("data-setting") === "gate.safety",
      );
      expect(found?.way).toBe("glide");
      return found!.element;
    });
    expect([
      row
        .closest("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
      row.hasAttribute("data-landed"),
      document.querySelector(
        'nav[aria-label="Settings sections"] [aria-current]',
      )?.textContent,
    ]).toEqual(["safety", true, "Safety and permissions"]);
  });

  test("a Tendy's row opens its tab", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("heron");
    await entered();
    expect(palette()).toBeNull();
    expect(selected()).toBe("Rowan");
  });

  test("New Tendy opens the dialog for the garden on screen", async () => {
    mounted({});
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    await act(async () => commandK());
    await typed("> spawn");
    expect(labels()).toEqual([["Actions", ["New Tendy"]]]);
    expect(document.querySelector('[role="option"]')!.textContent).toBe(
      "New Tendyin Moss",
    );
    await entered();
    expect(palette()).toBeNull();
    expect(
      body().getByRole("region", { name: "New Tendy in Moss" }),
    ).toBeDefined();
  });

  test("Archive opens the Archive tab", async () => {
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.archived": () => answered(archivedFixture()),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("> archive");
    await entered();
    expect(selected()).toBe("Archive");
    expect(
      await body().findByRole("tabpanel", { name: "Archive" }),
    ).toBeDefined();
  });

  test("an archived Tendy is found by its name, sends one tendies.restore, and opens a tab that reads its name before the data lists it", async () => {
    const { client } = mounted({
      script: archived(() =>
        answered({ kind: "done", done: { restored: CLOVER } }),
      ),
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    expect(callsTo(client, "tendies.archived")).toEqual([{}]);
    await typed("Clover");
    expect(labels()).toEqual([["Archived", ["Clover"]]]);
    expect(document.querySelector('[role="option"]')!.textContent).toBe(
      "CloverRestore and open archived Builder",
    );
    await entered();
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }]);
    expect(selected()).toBe("Clover");
  });

  test("an archived line whose earlier life was not kept is not offered", async () => {
    mounted({ script: archived(() => answered({ kind: "done", done: {} })) });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("Bracken");
    expect(body().getByText("No matches")).toBeDefined();
  });

  test("a refused restore shows the daemon's words in the strip and opens nothing", async () => {
    const { client } = mounted({
      script: archived(() =>
        answered({
          kind: "refused",
          refusal: {
            kind: { kind: "gone" },
            why: "Moss has ended: restore Moss first",
          },
        }),
      ),
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("Clover");
    await entered();
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }]);
    expect(strip()!.textContent).toContain(
      "Moss has ended: restore Moss first",
    );
    expect(selected()).toBe("Home");
  });

  test("a failed read of the archive lists no archived Tendy and still opens", async () => {
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.archived": () =>
          failed(500, "internal", "the archive did not read"),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("Clover");
    expect(palette()).not.toBeNull();
    expect(body().getByText("No matches")).toBeDefined();
    expect(strip()).toBeNull();
  });

  test("a row run before leads as Recent the next time it opens, and still does after the daemon is lost and back", async () => {
    const { client } = mounted({});
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("Fern");
    await entered();
    await act(async () => commandK());
    expect(labels()[0]).toEqual(["Recent", ["Fern"]]);
    await act(async () => commandK());
    await act(async () => client.breaks("the daemon ended the data stream"));
    await act(async () =>
      fireEvent.click(await body().findByRole("button", { name: "Try now" })),
    );
    await waitFor(() => expect(lostLine()).toBeNull());
    expect(selected()).toBe("Fern");
    await act(async () => commandK());
    expect(labels()[0]).toEqual(["Recent", ["Fern"]]);
  });

  test("a row run is kept by the daemon, so Recent still leads after the page is loaded again", async () => {
    const kept: KeptRuns = { runs: [] };
    const first = mountedOn({}, HOME_OPENING, kept);
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    await typed("Fern");
    await entered();
    expect(callsTo(first.client, "palette.record")).toEqual([
      { row: "tendy-t-fern", query: "Fern" },
    ]);
    await act(async () => first.view.unmount());
    const again = mountedOn({}, HOME_OPENING, kept);
    await waitFor(() => gardenLine(MOSS));
    expect(callsTo(again.client, "palette.history")).toEqual([{}]);
    await act(async () => commandK());
    expect(labels()[0]).toEqual(["Recent", ["Fern"]]);
    expect(callsTo(again.client, "palette.history")).toEqual([{}, {}]);
  });

  test("a history the daemon cannot read says why, and the palette still opens", async () => {
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "palette.history": () =>
          failed(
            400,
            "invalid",
            "The ⌘K history kept as palette/runs does not read",
          ),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => commandK());
    expect(palette()).not.toBeNull();
    expect(
      await body().findByText(
        "The ⌘K history kept as palette/runs does not read",
      ),
    ).toBeDefined();
  });
});

describe("the garden shell on the daemon's data", () => {
  test("opens on Home's board, drawn from the data, with the Tendies the daemon lists, and no shell but the frame", async () => {
    mounted({ stream: [fixture()] });
    expect(await body().findByRole("tabpanel", { name: "Home" })).toBeDefined();
    expect(selected()).toBe("Home");
    expect(
      [...sideTree().querySelectorAll('[role="treeitem"][aria-level="1"]')].map(
        (line) => line.getAttribute("data-garden"),
      ),
    ).toEqual([MOSS, TendyId.spelled("t-fern")]);
    expect(headed("Databases").textContent).toContain(
      "Waiting for room: 8 of 8 are running",
    );
    expect(
      [...document.querySelectorAll("nav, aside")].map((one) =>
        one.getAttribute("aria-label"),
      ),
    ).toEqual(["Gardens"]);
  });

  test("with Home on devbox and the link to devbox down, every read about Home refused as the daemon refuses it, the window still opens on Home's board", async () => {
    const down = () =>
      failed(503, "machine", "the link to devbox is down, so it got no answer");
    const data = fixture();
    const homeOnDevbox: Data = {
      ...data,
      tendies: data.tendies.map((one) =>
        one.parent === null ? { ...one, machine: "devbox" } : one,
      ),
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
        { kind: "connected", machine: "devbox" },
      ],
    };
    mounted({
      stream: [homeOnDevbox],
      script: {
        "boards.page": down,
        "tendies.transcript": down,
        "settings.list": down,
        "tendies.picks": down,
      },
    });
    expect(await body().findByRole("tabpanel", { name: "Home" })).toBeDefined();
    expect(selected()).toBe("Home");
  });

  test("a garden pressed opens its tab and its board, where the conversation region talks to that Tendy", async () => {
    const { client } = mountedWide({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    expect(selected()).toBe("Moss");
    const box = (await within(talk()).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    expect(
      within(talk()).getByRole("region", { name: "Conversation with Moss" }),
    ).toBeDefined();
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: MOSS,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
  });

  test("a Tendy's markdown page is drawn on its canvas when its board is opened", async () => {
    mounted({ stream: [fixture()] });
    fireEvent.click(
      await waitFor(() => gardenLine(TendyId.spelled("t-dusk-otter"))),
    );
    expect(selected()).toBe("Willow");
    expect(within(canvas()).getByRole("status").textContent).toBe(
      "Loading the page handoff",
    );
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-drawing-card] header h3")?.textContent,
      ).toBe("Rounding handed to review"),
    );
    expect(
      within(canvas()).getByRole("button", { name: /Copy/ }),
    ).toBeDefined();
  });

  test("a draft is kept per Tendy while the page is open: it survives stepping out to Home and back, and nothing is sent", async () => {
    const { client } = mountedWide({});
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    fireEvent.change(
      await within(talk()).findByRole("textbox", { name: "Message" }),
      { target: { value: "half a thought" } },
    );
    fireEvent.click(
      within(
        body().getByRole("navigation", { name: "Where you are" }),
      ).getByRole("button", { name: "Home" }),
    );
    await waitFor(() => expect(selected()).toBe("Home"));
    expect(body().queryByRole("complementary", { name: "Talk" })).toBeNull();
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    const box = (await within(talk()).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    expect(box.value).toBe("half a thought");
    expect(callsTo(client, "tendies.say")).toEqual([]);
  });

  test("the conversation's paperclip opens the picker, and with nothing picked the strip under the board says nothing", async () => {
    mountedWide({});
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    fireEvent.click(
      await within(talk()).findByRole("button", { name: "Attach a file" }),
    );
    await act(async () => {});
    expect(strip()).toBeNull();
  });

  test("New Tendy on Home offers the roles a Tendy may be given, in the order the daemon lists them, starts one under Home's Tendy on its machine with what it is for, and opens it once the daemon lists it", async () => {
    const { client } = mounted({
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    expect(
      body()
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Builder", "Fixer", "Gardener", "Plan", "Reviewer"]);
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: "Builder" })),
    );
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );

    expect(callsTo(client, "tendies.picks")).toContainEqual({
      kind: "start",
      parent: JUNIPER,
      role: "builder",
      machine: "local",
    });
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: JUNIPER,
        name: null,
        brief: "Add the products test",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
    expect(body().queryByRole("dialog")).toBeNull();
    const before = fixture();
    act(() => client.show(planted(before, [sprout])));
    await waitFor(() => expect(selected()).toBe("sprout"));
  });

  test("a Tendy started from Home opens its garden in a new tab beside Home, and Home stays in its own tab", async () => {
    const { client } = mounted({
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    act(() => client.show(planted(fixture(), [sprout])));
    await waitFor(() => expect(selected()).toBe("sprout"));
    expect(
      body()
        .getAllByRole("tab")
        .map((tab) => [
          tab.textContent!.trim(),
          tab.getAttribute("aria-selected"),
        ]),
    ).toEqual([
      ["Home", "false"],
      ["sprout", "true"],
    ]);
  });

  test.each([
    ["Basil", "Basil"],
    ["", "New Tendy"],
  ])(
    "a Tendy started with the name %p typed shows %p on its new tab before the daemon's data names it, never its id",
    async (typed, shown) => {
      mounted({
        stream: [fixture()],
        script: {
          ...NO_TRANSCRIPT,
          "tendies.start": () =>
            answered({ kind: "done", done: { started: SPROUT } }),
        },
      });
      await waitFor(() => gardenLine(MOSS));
      startTendy();
      const dialog = body().getByRole("region", { name: "New Tendy in Home" });
      await within(dialog).findByRole("button", {
        name: "Runs on: The garden's fallbacks",
      });
      fireEvent.input(within(dialog).getByRole("textbox", { name: "Name" }), {
        target: { value: typed },
      });
      fireEvent.input(
        within(dialog).getByRole("textbox", { name: "What it is for" }),
        { target: { value: "Add the products test" } },
      );
      await act(async () =>
        fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
      );
      expect(
        body()
          .getAllByRole("tab")
          .map((tab) => tab.textContent!.trim()),
      ).toEqual(["Home", shown]);
    },
  );

  test("⌘N opens New Tendy from the archive's search field, in Home; in the sheet and in Jump ⌘N and ⌘T are swallowed and open nothing more", async () => {
    mountedOn(
      { stream: [fixture()] },
      openingOf([{ kind: "archive" }], { kind: "archive" }),
      { runs: [] },
    );
    const search = await body().findByRole("searchbox", {
      name: "Search the archive",
    });
    search.focus();
    await act(
      async () => void fireEvent.keyDown(search, { key: "n", metaKey: true }),
    );
    const dialog = await body().findByRole("region", {
      name: "New Tendy in Home",
    });
    const own = within(dialog).getByRole("textbox", { name: "What it is for" });
    own.focus();
    const inSheet = [
      fireEvent.keyDown(own, { key: "n", metaKey: true }),
      fireEvent.keyDown(own, { key: "t", metaKey: true }),
    ];
    const sheets = body()
      .getAllByRole("region", { name: /^New Tendy/ })
      .map((one) => one.getAttribute("aria-label"));
    await act(async () => void fireEvent.keyDown(own, { key: "Escape" }));
    await act(
      async () => void fireEvent.keyDown(search, { key: "k", metaKey: true }),
    );
    const jump = body().getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    const inJump = [
      fireEvent.keyDown(jump, { key: "n", metaKey: true }),
      fireEvent.keyDown(jump, { key: "t", metaKey: true }),
    ];
    expect([
      inSheet,
      sheets,
      inJump,
      body().queryByRole("region", { name: "New Tendy in Home" }),
      body().getAllByRole("tab").length,
    ]).toEqual([
      [false, false],
      ["New Tendy in Home"],
      [false, false],
      null,
      2,
    ]);
  });

  test("on a Mac ⌃N, ⌃T, ⌃B, ⌃K and ⌃W in a field are left to the field and open nothing, and ⌘N still starts a Tendy", async () => {
    mountedWith(
      { stream: [fixture()] },
      openingOf([{ kind: "archive" }], { kind: "archive" }),
      { runs: [] },
      null,
      "mac",
      WINDOW_REACH,
      NOWHERE_OUTSIDE,
    );
    const search = await body().findByRole("searchbox", {
      name: "Search the archive",
    });
    search.focus();
    const tabs = body().getAllByRole("tab").length;
    const given: boolean[] = [];
    await act(
      async () =>
        void ["n", "t", "b", "k", "w"].forEach((key) =>
          given.push(fireEvent.keyDown(search, { key, ctrlKey: true })),
        ),
    );
    const left = [
      given,
      body().queryAllByRole("dialog").length,
      body().queryByRole("combobox", {
        name: "Jump to a garden, a Tendy or a setting",
      }) !== null,
      body().queryAllByRole("tab").length,
      body().queryByRole("navigation", { name: "Gardens" }) !== null,
    ];
    await act(
      async () => void fireEvent.keyDown(search, { key: "n", metaKey: true }),
    );
    expect([
      left,
      body().queryByRole("region", { name: "New Tendy in Home" }) !== null,
    ]).toEqual([[[true, true, true, true, true], 0, false, tabs, true], true]);
  });

  test("⌘T shows Home in a tab: in a new tab beside the garden in view when no tab holds Home, by bringing its tab into view when one does, and with a notice when Home is already in view", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    fireEvent.click(gardenLine(MOSS));
    await waitFor(() => expect(selected()).toBe("Moss"));
    const tabsShown = () =>
      body()
        .getAllByRole("tab")
        .map((tab) => [
          tab.textContent!.trim(),
          tab.getAttribute("aria-selected"),
        ]);
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "t", metaKey: true }),
    );
    const opened = tabsShown();
    fireEvent.click(body().getByRole("tab", { name: /^Moss/ }));
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "t", metaKey: true }),
    );
    const broughtBack = tabsShown();
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "t", metaKey: true }),
    );
    expect([opened, broughtBack, tabsShown(), strip()?.textContent]).toEqual([
      [
        ["Moss", "false"],
        ["Home", "true"],
      ],
      [
        ["Moss", "false"],
        ["Home", "true"],
      ],
      [
        ["Moss", "false"],
        ["Home", "true"],
      ],
      "Home is already open in this tab.",
    ]);
  });

  test("New Tendy does not offer a role that is not pickable, such as one a toolkit starts by handing it a part, and offers the same kind of role when it is", async () => {
    const data = fixture();
    const handedOnly = {
      id: RoleId.spelled("loop-worker"),
      name: "Loop worker",
      palette: "role-6",
      offeredFirst: false,
      pickable: false,
      worksIn: "folder",
    } as const;
    const free = {
      id: RoleId.spelled("note-taker"),
      name: "Note taker",
      palette: "role-1",
      offeredFirst: false,
      pickable: true,
      worksIn: "folder",
    } as const;
    const listed = [...data.roles, handedOnly, free];
    mounted({
      stream: [
        {
          ...data,
          roles: listed,
          machineRoles: data.machineRoles.map((one) =>
            one.machine === "local" ? { ...one, roles: listed } : one,
          ),
        },
      ],
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    const offered = body()
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect([
      offered.includes("Loop worker"),
      offered.includes("Note taker"),
    ]).toEqual([false, true]);
  });

  test("New Tendy offers the roles in the daemon's order, Tend's own first, then your folder's, and starts a role of your folder when it is chosen", async () => {
    const data = fixture();
    const alder = {
      id: RoleId.spelled("alder-keeper"),
      name: "Alder keeper",
      palette: "role-5",
      offeredFirst: false,
      pickable: true,
      worksIn: "folder",
    } as const;
    const listed = [...data.roles, alder];
    const { client } = mounted({
      stream: [
        {
          ...data,
          roles: listed,
          machineRoles: data.machineRoles.map((one) =>
            one.machine === "local" ? { ...one, roles: listed } : one,
          ),
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    const offered = body()
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: "Alder keeper" })),
    );
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Prune the hedges" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    expect([
      offered,
      callsTo(client, "tendies.start").map(
        (start) => (start as { readonly role: string }).role,
      ),
    ]).toEqual([
      ["Builder", "Fixer", "Gardener", "Plan", "Reviewer", "Alder keeper"],
      ["alder-keeper"],
    ]);
  });

  test("the frame's New Tendy starts one in the garden on screen, and a refused start opens the dialog again with the daemon's words", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          failed(404, "unknown", "no procedure tendies.start"),
      },
    });
    fireEvent.click(await waitFor(() => gardenLine(MOSS)));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Moss" });
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Tidy the README" } },
    );
    await act(async () =>
      fireEvent.keyDown(
        within(dialog).getByRole("textbox", { name: "What it is for" }),
        { key: "Enter", metaKey: true },
      ),
    );
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: MOSS,
        name: null,
        brief: "Tidy the README",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
    expect(await body().findByText("no procedure tendies.start")).toBeDefined();
  });

  test("the new garden stays visible while starting and opens its live tab when the daemon answers", async () => {
    const { client } = mounted({
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(within(dialog).getByRole("textbox", { name: "Name" }), {
      target: { value: "Thistle" },
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    const release = client.holds();
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    expect(body().getByText("Add the products test").tagName).toBe("P");
    const whileHeld = [
      body().getByRole("status", { name: "Starting Thistle" }).textContent,
      callsTo(client, "tendies.start").length,
      body().queryByText("Started Thistle in Home."),
    ];
    await act(async () => release());
    expect([
      whileHeld,
      (await body().findByText("Started Thistle in Home.")).textContent,
    ]).toEqual([["Starting Thistle…", 1, null], "Started Thistle in Home."]);
  });

  test("a Builder spawned where no repository is chosen asks for a folder; the one given goes with the start and no garden's repository is written, and a refused start opens the dialog again in the daemon's words", async () => {
    const spawned = async (start: () => ReturnType<typeof answered>) => {
      const data = fixture();
      const none = {
        ...data,
        repositories: data.repositories.map(
          (one) =>
            ({
              ...one,
              repository: "",
              from: { kind: "default" },
              above: { kind: "default" },
            }) as const,
        ),
      };
      const listed = (input: unknown) => {
        const at = (input as { readonly at: string | null }).at;
        return answered({ at: at ?? "/Users/you", folders: [], known: [] });
      };
      const looked = (input: unknown) =>
        answered({
          at: (input as { readonly at: string }).at,
          kind: "repository",
        });
      const { client, view } = mounted({
        stream: [none],
        script: {
          ...NO_TRANSCRIPT,
          "folders.list": listed,
          "folders.look": looked,
          "tendies.start": start,
        },
      });
      await waitFor(() => gardenLine(MOSS));
      startTendy();
      const dialog = body().getByRole("region", { name: "New Tendy in Home" });
      await within(dialog).findByRole("button", {
        name: "Runs on: The garden's fallbacks",
      });
      fireEvent.input(
        within(dialog).getByRole("textbox", { name: "What it is for" }),
        { target: { value: "Add the products test" } },
      );
      const waited =
        within(dialog)
          .getByRole("button", { name: /^Start/ })
          .getAttribute("aria-disabled") === "true";
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Choose a folder" }),
      );
      const picker = body().getByRole("dialog", {
        name: "The folder the new Tendy works in",
      });
      fireEvent.change(within(picker).getByRole("searchbox"), {
        target: { value: "/Users/you/code/shelf" },
      });
      await act(async () =>
        fireEvent.click(
          within(picker).getByRole("button", { name: "Choose shelf" }),
        ),
      );
      await act(async () => {});
      await act(async () =>
        fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
      );
      await act(async () => {});
      const again = body().queryByRole("region", { name: "New Tendy in Home" });
      const shown = {
        writes: callsTo(client, "settings.write"),
        starts: callsTo(client, "tendies.start").map(
          (one) => (one as { readonly works: unknown }).works,
        ),
        open: again !== null,
        words: again?.textContent ?? null,
      };
      view.unmount();
      return { waited, ...shown };
    };
    const why =
      "/Users/you/code/shelf could not be read, so Tend cannot tell which repository it is a checkout of: it is not there";
    const kept = await spawned(() =>
      answered({ kind: "done", done: { started: SPROUT } }),
    );
    const refused = await spawned(() =>
      answered({
        kind: "refused",
        refusal: { kind: { kind: "unreachable" }, why },
      }),
    );
    expect([kept.waited, kept.writes, kept.starts, kept.open]).toEqual([
      true,
      [],
      [{ kind: "repository", repository: "/Users/you/code/shelf" }],
      false,
    ]);
    expect([refused.open, refused.words?.includes(why)]).toEqual([true, true]);
  });

  test("a name typed in the spawn dialog goes with the start, and a name the daemon refuses opens the dialog again with its words and the name typed", async () => {
    const why =
      "Thistle is taken by Thistle: type a name no other Tendy here goes by.";
    const { client } = mounted({
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why },
          }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    const name = within(dialog).getByRole("textbox", {
      name: "Name",
    }) as HTMLInputElement;
    fireEvent.input(name, { target: { value: "Thistle" } });
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: JUNIPER,
        name: "Thistle",
        brief: "Add the products test",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
    const again = await body().findByRole("region", {
      name: "New Tendy in Home",
    });
    await within(again).findByText(why);
    expect(
      (within(again).getByRole("textbox", { name: "Name" }) as HTMLInputElement)
        .value,
    ).toBe("Thistle");
  });

  test("files a Tendy gave are read from this daemon, offered as Downloads (n) in its row's menu, and Retry's refusal shows in the strip", async () => {
    const record = (id: string, kind: "done" | "failed") => {
      const common = {
        id,
        give: `g-${id}`,
        machine: "devbox",
        tendy: MOSS,
        named: "Moss",
        name: `${id}.csv`,
        label: null,
        bytes: 10,
        at: "2026-11-19T10:00:00.000Z",
      };
      return kind === "done"
        ? {
            ...common,
            kind,
            path: `/Users/person/Downloads/Tend/moss/${id}.csv`,
          }
        : { ...common, kind, cause: "The link to devbox closed." };
    };
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "downloads.list": () =>
          answered([record("a", "done"), record("b", "failed")]),
        "downloads.retry": () =>
          failed(400, "invalid", "b.csv is still downloading."),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await waitFor(() =>
      expect(callsTo(client, "downloads.list").length).toBeGreaterThan(0),
    );
    await menuOf(gardenLine(MOSS), "Downloads (2)");
    const dialog = body().getByRole("dialog", { name: "Downloads from Moss" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
      await frame();
    });
    expect(callsTo(client, "downloads.retry")).toEqual([{ id: "b" }]);
    await waitFor(() =>
      expect(strip()?.textContent).toContain("b.csv is still downloading."),
    );
  });

  test("a row's menu acts through the daemon's own calls, and a refusal shows in the strip under the board until it leaves", async () => {
    const { client, clock } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Archive");
    expect(callsTo(client, "tendies.end")).toEqual([
      { tendy: MOSS, why: "Archived from its row's menu." },
    ]);
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Moss is archived."),
    );

    await act(async () => {
      openMenu(
        within(gardenLine(MOSS)).getByRole("button", { name: /^More: / }),
      );
      await frame();
    });
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Role/ }));
      await frame();
    });
    await act(async () => {
      fireEvent.click(body().getByRole("menuitemradio", { name: "Fixer" }));
      await frame();
    });
    expect(callsTo(client, "tendies.takeRole")).toEqual([
      { tendy: MOSS, role: "fixer" },
    ]);
    await waitFor(() =>
      expect(strip()!.textContent).toContain("no procedure tendies.takeRole"),
    );
    act(() => clock.advance(TOAST_MS));
    expect(strip()).toBeNull();
  });

  test("archiving a garden from this window forgets what was seen in it, so its fact leaves the store", async () => {
    const { stored } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
      },
    });
    await stored.write(`tend.canvas.seen.${MOSS}`, {
      plan: "2026-11-11T11:18:00.000Z",
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Archive");
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Moss is archived."),
    );
    expect(await stored.read(`tend.canvas.seen.${MOSS}`)).toEqual({
      kind: "read",
      value: null,
    });
  });

  test("a bubble that covers the whole canvas shows the ask and answers it there, at 1440 as at 380; at reading size the ask is on the canvas only, the bubble names no question and its first line says the Tendy waits", async () => {
    const ask = fixture().asks[0]!;
    const answering = {
      ...NO_TRANSCRIPT,
      "asks.answer": (input: {
        readonly ask: string;
        readonly replies: unknown;
      }) =>
        answered({
          ask: input.ask,
          by: "person",
          at: "2026-11-11T11:00:00.000Z",
          replies: input.replies,
        }),
    };
    const wide = mountedIn(WREN, {
      stream: [fixture()],
      script: answering as Script,
    });
    wide.scroll.wide = 1440;
    wide.scroll.tall = 900;
    act(() => wide.scroll.resize());
    await talkedTo(WREN);
    const bubble = () => document.querySelector<HTMLElement>("[data-bubble]")!;
    const reading = [
      bubble().querySelector("[data-conversation-asks]"),
      within(bubble())
        .getByRole("textbox", { name: "Message" })
        .getAttribute("placeholder"),
      bubble().querySelector("[data-state-words]")?.textContent,
      document.querySelector(`[data-ask="${ask.id}"]`) !== null,
    ];
    fireEvent.click(
      within(bubble()).getByRole("button", { name: "Make it bigger" }),
    );
    fireEvent.click(
      within(bubble()).getByRole("button", { name: "Make it bigger" }),
    );
    const card = await waitFor(() =>
      bubble().querySelector<HTMLElement>(
        `[data-conversation-asks] [data-ask="${ask.id}"]`,
      )!,
    );
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: "Per plan" }));
      await frame();
    });
    const wideAnswered = callsTo(wide.client, "asks.answer").length;
    cleanup();
    const narrow = narrowIn(WREN, {
      stream: [fixture()],
      script: answering as Script,
    });
    await talkedTo(WREN);
    const phoneCard = await waitFor(() =>
      bubble().querySelector<HTMLElement>(
        `[data-conversation-asks] [data-ask="${ask.id}"]`,
      )!,
    );
    await act(async () => {
      fireEvent.click(
        within(phoneCard).getByRole("radio", { name: "Per plan" }),
      );
      await frame();
    });
    expect([
      reading,
      wideAnswered,
      callsTo(narrow.client, "asks.answer").length,
    ]).toEqual([[null, "Answer, or steer…", "Needs you 10m", true], 1, 1]);
  });

  test("an open ask is a card in its Tendy's conversation, whose lettered option answers it through asks.answer, and which leaves with the next frame", async () => {
    const ask = fixture().asks[0]!;
    const { client } = narrowIn(WREN, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
      },
    });
    await talkedTo(WREN);
    const card = await waitFor(() => askIn(ask.id) as HTMLElement);
    expect(within(card).getByText("Linden")).toBeDefined();
    expect(
      within(card).getByText("Cap per endpoint, or per plan?"),
    ).toBeDefined();
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: "Per plan" }));
      await frame();
    });
    expect(callsTo(client, "asks.answer")).toEqual([
      {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
      },
    ]);
    await waitFor(() =>
      expect(strip()?.textContent).toContain("You answered Linden."),
    );
    act(() =>
      client.show({
        ...fixture(),
        asks: fixture().asks.filter((each) => each.id !== ask.id),
      }),
    );
    expect(askIn(ask.id)).toBeNull();
  });

  test("a program's ask is cleared through asks.dismiss, and a clearing that waits for a link holds the card as an answer does", async () => {
    const ask = { ...fixture().asks[0]!, askedBy: "program" as const };
    const { client } = narrowIn(WREN, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.dismiss": () => waiting("call-d", "devbox"),
      },
    });
    act(() =>
      client.show({ ...fixture(), asks: [ask, ...fixture().asks.slice(1)] }),
    );
    const card = () => askIn(ask.id) as HTMLElement;
    await talkedTo(WREN);
    await waitFor(() => card());
    await act(async () => {
      fireEvent.click(
        within(card()).getByRole("button", {
          name: /^Clear without answering/,
        }),
      );
    });
    await act(async () => {
      fireEvent.click(
        within(
          document.body.querySelector<HTMLElement>("[data-clear-asked]")!,
        ).getByRole("button", { name: "Clear" }),
      );
      await frame();
    });
    expect([callsTo(client, "asks.dismiss"), strip()]).toEqual([
      [{ ask: ask.id }],
      null,
    ]);
    act(() =>
      client.show({
        ...fixture(),
        asks: [ask, ...fixture().asks.slice(1)],
        waiting: [
          {
            id: "call-d",
            procedure: "asks.dismiss",
            about: { kind: "kept", what: "ask", id: ask.id },
            machine: "devbox",
            at: "2026-11-11T11:29:00.000Z",
            hand: { kind: "person" },
            from: { kind: "person" },
            refused: null,
          },
        ],
      }),
    );
    expect(within(card()).getByRole("status").textContent).toBe(
      "Your answer waits for the link to devbox.",
    );
    expect(
      (
        within(card()).getByRole("button", {
          name: /^Clear without answering/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  test("a refused answer shows in the strip and leaves the card free to press again", async () => {
    const ask = fixture().asks[0]!;
    const { client } = narrowIn(WREN, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": () =>
          failed(409, "refused", "That ask was already answered."),
      },
    });
    await talkedTo(WREN);
    const card = await waitFor(() => askIn(ask.id) as HTMLElement);
    await act(async () => {
      fireEvent.click(
        within(card).getByRole("radio", { name: "Per endpoint" }),
      );
      await frame();
    });
    await waitFor(() =>
      expect(strip()!.textContent).toContain("That ask was already answered."),
    );
    expect(
      (
        within(card).getByRole("radio", {
          name: "Per plan",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(callsTo(client, "asks.answer")).toEqual([
      {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }],
      },
    ]);
  });

  test("Needs you in the garden of the Tendy a call is about lists each call that waits and each refused when it landed, and Drop sends waiting.drop with its id", async () => {
    const { client } = mountedIn(REED, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "waiting.drop": () =>
          answered({ kind: "done", done: { dropped: true } }),
      },
    });
    const line = await waitFor(
      () =>
        proposals().querySelector(
          '[data-waiting-call="call-1"]',
        ) as HTMLElement,
    );
    expect(line.textContent).toContain("Words to Thistle");
    expect(
      within(
        proposals().querySelector(
          '[data-waiting-call="call-2"]',
        ) as HTMLElement,
      ).getByRole("alert").textContent,
    ).toBe("Refused on devbox: Thistle has ended on devbox");
    await act(async () => {
      fireEvent.click(
        within(line).getByRole("button", { name: "Drop Words to Thistle" }),
      );
      await frame();
    });
    expect(callsTo(client, "waiting.drop")).toEqual([{ id: "call-1" }]);
    expect(strip()).toBeNull();
  });

  test("a refused drop shows the daemon's words in the strip as an error and leaves the line free to press again", async () => {
    const { client } = mountedIn(REED, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "waiting.drop": () => failed(404, "unknown", "nothing waits as call-1"),
      },
    });
    const line = await waitFor(
      () =>
        proposals().querySelector(
          '[data-waiting-call="call-1"]',
        ) as HTMLElement,
    );
    await act(async () => {
      fireEvent.click(
        within(line).getByRole("button", { name: "Drop Words to Thistle" }),
      );
      await frame();
    });
    await waitFor(() =>
      expect(strip()!.textContent).toBe("nothing waits as call-1"),
    );
    expect(
      strip()!.querySelector("[data-tone]")!.getAttribute("data-tone"),
    ).toBe("error");
    await act(async () => {
      fireEvent.click(
        within(line).getByRole("button", { name: "Drop Words to Thistle" }),
      );
      await frame();
    });
    expect(callsTo(client, "waiting.drop")).toHaveLength(2);
  });

  test("an answer that waits is not thrown: the card holds its presses and says so once the data lists it, and is free again once it was refused when it landed", async () => {
    const ask = fixture().asks[0]!;
    const answering = (refused: WaitingCall["refused"]): Data => ({
      ...fixture(),
      waiting: [
        {
          id: "call-9",
          procedure: "asks.answer",
          about: { kind: "kept", what: "ask", id: ask.id },
          machine: "devbox",
          at: "2026-11-11T11:29:00.000Z",
          hand: { kind: "person" },
          from: { kind: "person" },
          refused,
        },
      ],
    });
    const { client } = narrowIn(WREN, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": () => waiting("call-9", "devbox"),
      },
    });
    const card = () => askIn(ask.id) as HTMLElement;
    await talkedTo(WREN);
    await waitFor(() => card());
    await act(async () => {
      fireEvent.click(
        within(card()).getByRole("radio", { name: "Per endpoint" }),
      );
      await frame();
    });
    expect(strip()).toBeNull();
    act(() => client.show(answering(null)));
    expect(within(card()).getByRole("status").textContent).toBe(
      "Your answer waits for the link to devbox.",
    );
    expect(
      (
        within(card()).getByRole("radio", {
          name: "Per plan",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    act(() =>
      client.show(
        answering({ kind: { kind: "gone" }, why: "the ask was withdrawn" }),
      ),
    );
    expect(within(card()).queryByRole("status")).toBeNull();
    expect(
      (
        within(card()).getByRole("radio", {
          name: "Per plan",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(callsTo(client, "asks.answer")).toEqual([
      {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }],
      },
    ]);
  });

  test("a change from a row's menu that waits informs in the strip with what waits and for which link; a refusal stays an error", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => waiting("call-9", "devbox"),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Archive");
    await waitFor(() =>
      expect(strip()!.textContent).toBe(
        "End Moss waits for the link to devbox.",
      ),
    );
    expect(
      strip()!.querySelector("[data-tone]")!.getAttribute("data-tone"),
    ).toBe("info");
    await menuOf(gardenLine(MOSS), "Start over");
    await waitFor(() =>
      expect(strip()!.textContent).toContain("no procedure tendies.startOver"),
    );
    expect(
      strip()!.querySelector("[data-tone]")!.getAttribute("data-tone"),
    ).toBe("error");
    expect(callsTo(client, "tendies.end")).toHaveLength(1);
  });

  test("a rename that waits closes the field and informs in the strip", async () => {
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.rename": () => waiting("call-9", "devbox"),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    });
    fireEvent.change(box, { target: { value: "bramble" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() =>
      expect(strip()!.textContent).toBe(
        "Rename Moss waits for the link to devbox.",
      ),
    );
    expect(
      strip()!.querySelector("[data-tone]")!.getAttribute("data-tone"),
    ).toBe("info");
    expect(within(gardenLine(MOSS)).queryByRole("textbox")).toBeNull();
  });

  test("Rename from a row's menu opens the row's name in place, selected, sends tendies.rename with what was typed, closes on done, and the row reads the new name once the data holds it", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.rename": () =>
          answered({ kind: "done", done: { renamed: true } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    }) as HTMLInputElement;
    expect([
      box.value,
      document.activeElement === box,
      box.selectionStart,
      box.selectionEnd,
      box.getAttribute("autocapitalize"),
      box.getAttribute("spellcheck"),
    ]).toEqual(["Moss", true, 0, 4, "off", "false"]);
    fireEvent.change(box, { target: { value: "Moss two" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));

    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "Moss two" },
    ]);
    expect(within(gardenLine(MOSS)).queryByRole("textbox")).toBeNull();
    expect(strip()).toBeNull();
    const before = fixture();
    act(() =>
      client.show({
        ...before,
        tendies: before.tendies.map((tendy) =>
          tendy.id === MOSS ? { ...tendy, name: "Moss two" } : tendy,
        ),
      }),
    );
    expect(gardenLine(MOSS).textContent).toContain("Moss two");
  });

  test("a refused rename keeps the field open on what was typed, with the daemon's words beside it", async () => {
    const { client } = mounted({});
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Moss two" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));

    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "Moss two" },
    ]);
    await waitFor(() =>
      expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe(
        "no procedure tendies.rename",
      ),
    );
    expect(
      within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }),
    ).toBe(box);
    expect(box.value).toBe("Moss two");
    expect(strip()).toBeNull();
  });

  test("a refused rename's words go as soon as the name in the field is another one, the field sizes to the name and does not shrink beside them, and it shows the name's start when it loses the focus", async () => {
    const empty = "A name cannot be empty: type the name Moss should go by.";
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.rename": (input) =>
          input.name === ""
            ? answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why: empty },
              })
            : answered({ kind: "done", done: { name: input.name } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() =>
      expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe(
        empty,
      ),
    );
    fireEvent.change(box, { target: { value: "Moss of the far east pond" } });
    const after = [
      within(gardenLine(MOSS)).queryByRole("alert")?.textContent ?? null,
      ["[field-sizing:content]", "shrink-0"].filter(
        (one) => !box.classList.contains(one),
      ),
    ];
    box.scrollLeft = 40;
    fireEvent.blur(box);
    expect([...after, box.scrollLeft]).toEqual([null, [], 0]);
  });

  test("a rename whose call fails before the daemon answers keeps the field open with what failed, and Enter sends it again", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.rename": () => {
          throw new Error("the socket closed");
        },
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Moss two" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() =>
      expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe(
        "The name was not sent: the call failed before the daemon answered: the socket closed",
      ),
    );
    expect(box.value).toBe("Moss two");
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "Moss two" },
      { tendy: MOSS, name: "Moss two" },
    ]);
  });

  test("Start over from a row's menu sends tendies.startOver at once, and a refusal shows in the strip", async () => {
    const { client } = mounted({});
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Start over");
    expect(callsTo(client, "tendies.startOver")).toEqual([{ tendy: MOSS }]);
    await waitFor(() =>
      expect(strip()!.textContent).toContain("no procedure tendies.startOver"),
    );
  });

  const grownIn = async (garden: string, why: string) => {
    await waitFor(() => gardenLine(MOSS));
    await act(async () => {
      openMenu(
        within(gardenLine(MOSS)).getByRole("button", { name: /^More: / }),
      );
      await frame();
    });
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Grows in/ }));
      await frame();
    });
    await act(async () => {
      fireEvent.click(
        within(
          body().getByRole("dialog", { name: "Move Moss into…" }),
        ).getByRole("option", { name: garden }),
      );
      await frame();
    });
    const dialog = body().getByRole("alertdialog", {
      name: `Move Moss into ${garden}?`,
    });
    await act(async () => {
      fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), {
        target: { value: why },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Ask to move" }),
      );
      await frame();
    });
  };

  test("a Grows in choice asks why, sends tendies.move with the garden chosen and the reason given, and a refusal shows in the strip", async () => {
    const { client } = mounted({});
    await grownIn("Fern", "the billing work lives in Fern");
    expect(callsTo(client, "tendies.move")).toEqual([
      {
        tendy: MOSS,
        parent: TendyId.spelled("t-fern"),
        why: "the billing work lives in Fern",
      },
    ]);
    expect(body().queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(strip()!.textContent).toContain("no procedure tendies.move"),
    );
  });

  test("a Grows in that waits on the Gardeners says in the strip who it waits for to agree", async () => {
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.move": () =>
          answered({
            kind: "queued",
            condition: {
              waitsFor: "Home and Fern to agree",
              on: { kind: "tendy" },
            },
          }),
      },
    });
    await grownIn("Fern", "the billing work lives in Fern");
    await waitFor(() =>
      expect(strip()!.textContent).toContain(
        "It waits for Home and Fern to agree.",
      ),
    );
  });

  test("Move down in a row's menu sends tendies.order, placing the garden after the one below it", async () => {
    const { client } = mounted({});
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Move down");
    expect(callsTo(client, "tendies.order")).toEqual([
      { tendy: MOSS, after: TendyId.spelled("t-fern") },
    ]);
  });

  test("a preset in a row's Snooze menu sends tendies.snooze with the preset, not a time", async () => {
    const { client } = mounted({});
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Snooze");
    await act(async () => {
      fireEvent.click(
        within(body().getByRole("menu", { name: "Snooze" })).getByRole(
          "menuitem",
          { name: /^Tomorrow morning/ },
        ),
      );
      await frame();
    });
    expect(callsTo(client, "tendies.snooze")).toEqual([
      {
        of: MOSS,
        until: { kind: "preset", preset: "tomorrowMorning" },
        why: "",
      },
    ]);
  });

  describe("a snoozed garden dragged off the Backyard shelf", () => {
    const FERN = TendyId.spelled("t-fern");
    const ROW = 32;
    const side = () => body().getByRole("navigation", { name: "Gardens" });
    const rows = () => [
      ...side().querySelectorAll<HTMLElement>('[role="treeitem"]'),
    ];
    const real = HTMLElement.prototype.getBoundingClientRect;
    beforeEach(() => {
      HTMLElement.prototype.getBoundingClientRect = function (
        this: HTMLElement,
      ) {
        const at = rows().indexOf(this);
        if (at < 0) return real.call(this);
        const box = { left: 0, top: at * ROW, width: 240, height: ROW };
        return {
          ...box,
          x: 0,
          y: box.top,
          right: 240,
          bottom: box.top + ROW,
          toJSON: () => box,
        } as DOMRect;
      };
    });
    afterEach(() => {
      HTMLElement.prototype.getBoundingClientRect = real;
    });
    const rowOf = (name: RegExp | string): HTMLElement =>
      within(side()).getByRole("treeitem", { name });
    const droppedOnMoss = async (
      woken: TendyId,
      meanwhile: (client: ReturnType<typeof mounted>["client"]) => void,
    ) => {
      const { client } = mounted({
        stream: [backyardsFixture()],
        script: {
          ...NO_TRANSCRIPT,
          "tendies.snooze": () => answered({ kind: "done", done: { woken } }),
          "tendies.move": () =>
            answered({ kind: "done", done: { moved: FERN } }),
        },
      });
      await waitFor(() => rowOf(/^Fern/));
      const y = (rows().indexOf(rowOf("Moss")) + 0.5) * ROW;
      await act(
        async () =>
          void fireEvent.pointerDown(rowOf(/^Fern/), {
            button: 0,
            pointerId: 1,
            pointerType: "mouse",
            clientX: 40,
            clientY: rows().indexOf(rowOf(/^Fern/)) * ROW + 16,
          }),
      );
      await act(
        async () =>
          void fireEvent.pointerMove(window, {
            pointerId: 1,
            clientX: 40,
            clientY: y,
          }),
      );
      await act(async () => {
        fireEvent.pointerUp(window, { pointerId: 1, clientX: 40, clientY: y });
        fireEvent.click(rowOf(/^Fern/));
      });
      const dialog = body().getByRole("alertdialog", {
        name: "Wake Fern and move it into Moss?",
      });
      await act(
        async () =>
          void fireEvent.change(
            within(dialog).getByRole("textbox", { name: "Why" }),
            { target: { value: "the rounding work is back" } },
          ),
      );
      await act(async () => meanwhile(client));
      await act(async () => {
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Wake and move" }),
        );
        await frame();
      });
      return client;
    };
    const wokenInto = async (woken: TendyId) => {
      const client = await droppedOnMoss(woken, () => {});
      await waitFor(() =>
        expect(callsTo(client, "tendies.snooze")).toHaveLength(1),
      );
      return client;
    };

    test("wakes it, then asks it to move into the garden it was dropped on with the reason given", async () => {
      const client = await wokenInto(JUNIPER);
      await waitFor(() =>
        expect(callsTo(client, "tendies.move")).toHaveLength(1),
      );
      expect([
        callsTo(client, "tendies.snooze"),
        callsTo(client, "tendies.move"),
      ]).toEqual([
        [{ of: FERN, until: { kind: "awake" }, why: "" }],
        [{ tendy: FERN, parent: MOSS, why: "the rounding work is back" }],
      ]);
    });

    test("asks no move when it woke in the garden it was dropped on", async () => {
      const client = await wokenInto(MOSS);
      await act(async () => frame());
      expect(callsTo(client, "tendies.move")).toEqual([]);
    });

    test("asks no move when it woke back inside a garden that is still snoozed, and says where it woke and until when", async () => {
      const client = await wokenInto(TendyId.spelled("t-quiet-heron"));
      await waitFor(() =>
        expect(strip()?.textContent).toContain(
          "Fern woke back inside Rowan, which is snoozed until Fri 9:00.",
        ),
      );
      expect(callsTo(client, "tendies.move")).toEqual([]);
    });

    test("only moves it when the wake came while the reason was being written", async () => {
      const client = await droppedOnMoss(JUNIPER, (fake) => {
        const woke = backyardsFixture();
        fake.show({
          ...woke,
          tendies: woke.tendies.map((one) =>
            one.id === FERN ? { ...one, parent: JUNIPER } : one,
          ),
          snoozes: woke.snoozes.filter((one) => one.garden !== FERN),
        });
      });
      await waitFor(() =>
        expect(callsTo(client, "tendies.move")).toHaveLength(1),
      );
      expect([
        callsTo(client, "tendies.snooze"),
        callsTo(client, "tendies.move"),
      ]).toEqual([
        [],
        [{ tendy: FERN, parent: MOSS, why: "the rounding work is back" }],
      ]);
    });
  });

  test("a Gardener's Agree on a move asked of it sends tendies.answerMove for that Gardener's side", async () => {
    const move = {
      id: "move-1",
      by: { kind: "person" as const },
      asker: "the person",
      tendy: TendyId.spelled("t-dusk-otter"),
      name: "Willow",
      from: MOSS,
      to: TendyId.spelled("t-fern"),
      about: "",
      why: "the work belongs there",
      at: FIXTURE_AT,
      changes: [],
      above: { from: [], to: [] },
      due: FIXTURE_AT,
      waiting: [MOSS, TendyId.spelled("t-fern")],
    };
    const { client } = mounted({ stream: [{ ...fixture(), moves: [move] }] });
    await waitFor(() => gardenLine(MOSS));
    await act(async () => {
      fireEvent.click(
        within(
          within(
            gardenLine(MOSS).closest('[role="tree"]') as HTMLElement,
          ).getByRole("group", { name: "Let Willow go to Fern?" }),
        ).getByRole("button", {
          name: "Agree to move Willow from Moss into Fern",
        }),
      );
      await frame();
    });
    expect(callsTo(client, "tendies.answerMove")).toEqual([
      {
        tendy: TendyId.spelled("t-dusk-otter"),
        head: MOSS,
        answer: "agree",
        words: "",
      },
    ]);
  });

  test("Discard and Lock layout on Home's board each name the board by Home's Tendy, and a board the daemon changed leaves the strip empty", async () => {
    const changed = () => answered({ kind: "changed" });
    const { client } = mounted({
      stream: [homeProposing()],
      script: {
        ...NO_TRANSCRIPT,
        "boards.discard": changed,
        "boards.lock": changed,
      },
    });
    await waitFor(
      () =>
        document.querySelector(
          `[data-proposals="databases"] [data-proposal="${HOME_PROPOSAL}"]`,
        ) as HTMLElement,
    );
    const layout = document.querySelector(
      '[data-layout="changes"]',
    ) as HTMLElement;

    await act(async () => {
      fireEvent.click(within(layout).getByRole("button", { name: "Discard" }));
      fireEvent.click(
        within(layout).getByRole("button", { name: "Lock layout" }),
      );
      await frame();
    });
    const board = { kind: "tendy", tendy: JUNIPER };
    expect(callsTo(client, "boards.discard")).toEqual([{ board }]);
    expect(callsTo(client, "boards.lock")).toEqual([{ board }]);
    expect(strip()).toBeNull();
  });

  test("a refused layout change shows the daemon's reasons in the strip", async () => {
    mounted({
      stream: [homeProposing()],
      script: {
        ...NO_TRANSCRIPT,
        "boards.lock": () =>
          answered({
            kind: "refused",
            reasons: [
              "The board changed since you looked.",
              "Look again first.",
            ],
          }),
      },
    });
    const layout = await waitFor(
      () => document.querySelector('[data-layout="changes"]') as HTMLElement,
    );

    await act(async () => {
      fireEvent.click(
        within(layout).getByRole("button", { name: "Lock layout" }),
      );
      await frame();
    });
    expect(strip()!.textContent).toBe(
      "The board changed since you looked. Look again first.",
    );
  });

  test("a start over the daemon does says so in the strip with one press that brings the earlier conversation back, and the press closes the strip once it is brought back", async () => {
    const done = () =>
      answered({ kind: "done", done: { startedOver: MOSS, setAside: true } });
    const back = () => answered({ kind: "done", done: { broughtBack: MOSS } });
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.startOver": done,
        "tendies.bringBack": back,
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Start over");
    expect(callsTo(client, "tendies.startOver")).toEqual([{ tendy: MOSS }]);
    await waitFor(() =>
      expect(strip()?.textContent).toBe(
        "Moss started over in a new conversation.Bring back the earlier conversation",
      ),
    );
    await act(async () =>
      fireEvent.click(
        within(strip()!).getByRole("button", {
          name: "Bring back the earlier conversation",
        }),
      ),
    );
    expect(callsTo(client, "tendies.bringBack")).toEqual([{ tendy: MOSS }]);
    await waitFor(() => expect(strip()).toBeNull());
  });

  test("a start over on a linked machine's older daemon, whose answer says nothing of setting aside, says so in the strip and never asks that daemon to bring anything back", async () => {
    const done = () => answered({ kind: "done", done: { startedOver: MOSS } });
    const { client } = mounted({
      script: { ...NO_TRANSCRIPT, "tendies.startOver": done },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Start over");
    await waitFor(() =>
      expect(strip()?.textContent).toBe(
        "Moss started over in a new conversation.",
      ),
    );
    expect([
      within(strip()!).queryAllByRole("button").length,
      callsTo(client, "tendies.bringBack"),
    ]).toEqual([0, []]);
  });

  test("a start over that set nothing aside says so in the strip and offers no press to bring anything back", async () => {
    const done = () =>
      answered({ kind: "done", done: { startedOver: MOSS, setAside: false } });
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.startOver": done } });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Start over");
    await waitFor(() =>
      expect(strip()?.textContent).toBe(
        "Moss started over in a new conversation.",
      ),
    );
    expect(
      within(strip()!)
        .queryAllByRole("button")
        .map((one) => one.textContent),
    ).toEqual([]);
  });

  test("ages follow the clock handed in", async () => {
    const { clock, ticks } = mounted({
      stream: [startedWhenActive(fixture())],
    });
    await waitFor(() => gardenLine(MOSS));
    expect(ageOn(MOSS)).toBe("10m");
    clock.advance(2 * 60 * 60_000);
    act(() => ticks.tick(NOW_EVERY_MS));
    expect(ageOn(MOSS)).toBe("2h");
  });

  test("the page's ages move once a minute, so nothing redraws at rest in between", async () => {
    const { clock, ticks } = mounted({
      stream: [startedWhenActive(fixture())],
    });
    await waitFor(() => gardenLine(MOSS));
    clock.advance(2 * 60 * 60_000);
    act(() => ticks.tick(1_000));
    expect(ageOn(MOSS)).toBe("10m");
    act(() => ticks.tick(60_000));
    expect(ageOn(MOSS)).toBe("2h");
  });

  describe("before and without the data", () => {
    test("says it is connecting until the data arrives", () => {
      mounted({ stream: [] });
      expect(body().getByRole("status").textContent).toBe(
        "Waiting for Tend on this machine to answer.",
      );
    });

    test("says the daemon is not reachable and tries again when asked", async () => {
      const { client } = mounted({ reachable: false });
      expect(
        (
          await body().findByRole("heading", {
            name: "The daemon is not reachable",
          })
        ).tagName,
      ).toBe("H1");
      await act(async () =>
        fireEvent.click(body().getByRole("button", { name: "Try now" })),
      );
      expect(
        await body().findByRole("heading", {
          name: "The daemon is not reachable",
        }),
      ).toBeDefined();
      expect(client.dials()).toBe(2);
      expect(client.calls).toEqual([]);
    });

    test("a first dial that fails shows the not-reachable page and still dials again by itself, and the board comes once one answers", async () => {
      const { client, clock } = mounted({ reachable: false });
      expect((await body().findByRole("alert")).textContent).toBe(
        "Tend is not answering",
      );
      expect(body().getByRole("status").textContent).toBe("Trying again.");
      await waited(clock, 1_000);
      expect(client.dials()).toBe(2);
      expect(
        body().getByRole("heading", { name: "The daemon is not reachable" }),
      ).toBeDefined();
      client.reaches(true);
      await waited(clock, 2_000);
      expect(await waitFor(() => gardenLine(MOSS))).toBeDefined();
      expect(lostLine()).toBeNull();
    });

    const refreshedPort = (refreshedFrom: string | null): UpdatesPort => {
      const snapshot: UpdateSnapshot = {
        revision: 1,
        phase: "idle",
        currentVersion: "0.0.26",
        version: null,
        token: null,
        downloaded: null,
        total: null,
        message: null,
        notes: null,
        staged: null,
        waiting: null,
        kept: null,
        refreshedFrom,
        build: "0.0.26+880.bbbbbbbb.0123456789ab",
        running: "candidate",
        offered: null,
        page: null,
        offers: "candidates",
      };
      return {
        state: async () => snapshot,
        cancel: async () => snapshot,
        install: async () => snapshot,
        switchNow: async () => snapshot,
        retry: async () => snapshot,
        choose: async () => snapshot,
        subscribe: async () => () => {},
        builds: async () => ({ kind: "same", build: snapshot.build }),
        restart: async () => {},
      };
    };
    const mountedAfter = (refreshedFrom: string | null) =>
      mountedWith(
        { reachable: false },
        HOME_OPENING,
        { runs: [] },
        refreshedPort(refreshedFrom),
        "other",
        WINDOW_REACH,
        NOWHERE_OUTSIDE,
      );
    const REPLACED = "0.0.26+872.ab12cd34.0123456789ab";

    for (const refreshedFrom of [null, REPLACED])
      test(`late first data has an accurate root heading, retries and opens the garden${refreshedFrom === null ? "" : " after Refresh"}`, async () => {
        const { client, clock } = mountedWith(
          { stream: [] },
          HOME_OPENING,
          { runs: [] },
          refreshedFrom === null ? null : refreshedPort(refreshedFrom),
          "other",
          WINDOW_REACH,
          NOWHERE_OUTSIDE,
          TURNS_AT_ONCE,
          (client, clock) => firstLineWithin(client, clock, START_LIMIT_MS),
        );
        await waited(clock, START_LIMIT_MS);
        expect(
          body().getByRole("heading", {
            name: "Still waiting for the gardens",
          }),
        ).toBeDefined();
        expect(
          body().queryByRole("heading", {
            name: "The daemon is not reachable",
          }),
        ).toBeNull();
        expect(body().getByRole("status").textContent).toContain(
          "Trying again.",
        );
        await waited(clock, 1_000);
        expect(client.dials()).toBe(2);
        await waited(clock, REFRESH_LIMIT_MS);
        expect(
          body().getByRole("heading", {
            name: "Still waiting for the gardens",
          }),
        ).toBeDefined();
        expect(
          body().queryByRole("heading", { name: "The new Tend did not start" }),
        ).toBeNull();
        const before = client.dials();
        await act(async () =>
          fireEvent.click(body().getByRole("button", { name: "Try now" })),
        );
        expect(client.dials()).toBe(before + 1);
        await act(async () => client.show(fixture()));
        expect(await waitFor(() => gardenLine(MOSS))).toBeDefined();
        expect(
          body().queryByRole("heading", {
            name: "Still waiting for the gardens",
          }),
        ).toBeNull();
      });

    test("after a Refresh, the window says the new Tend is starting until its daemon answers, then opens the board, and a later loss is the ordinary lost line", async () => {
      const { client, clock } = mountedAfter(REPLACED);
      const starting = await body().findByText("Starting the new Tend…");
      expect(starting.getAttribute("role")).toBe("status");
      expect(document.querySelector("[data-refreshing]")?.textContent).toBe(
        "Starting the new Tend…Candidate bbbbbbbb replaces Tend 0.0.26 (ab12cd34).",
      );
      await waited(clock, 3_000);
      expect([
        body().queryByRole("heading", { name: "The daemon is not reachable" }),
        body().queryByRole("alert"),
        body().getByRole("status").textContent,
      ]).toEqual([null, null, "Starting the new Tend…"]);
      expect(client.dials()).toBeGreaterThan(1);
      client.reaches(true);
      await waited(clock, 3_000);
      expect(await waitFor(() => gardenLine(MOSS))).toBeDefined();
      expect(document.querySelector("[data-refreshing]")).toBeNull();
      await act(async () => client.breaks("the daemon stopped"));
      expect(document.querySelector("[data-refreshing]")).toBeNull();
      expect(lostLine()).not.toBeNull();
    });

    test("a new daemon that has not answered within the limit shows the real error, with Try now", async () => {
      const { clock } = mountedAfter(REPLACED);
      await body().findByText("Starting the new Tend…");
      await waited(clock, REFRESH_LIMIT_MS - 1);
      expect(document.querySelector("[data-refreshing]")).not.toBeNull();
      await waited(clock, 1);
      expect(
        await body().findByRole("heading", {
          name: "The new Tend did not start",
        }),
      ).toBeDefined();
      expect(body().getByRole("alert").textContent).toBe(
        "Tend is not answering",
      );
      expect(body().getByRole("button", { name: "Try now" })).toBeDefined();
    });

    test("a window no Refresh opened shows the not-reachable page at once, as before", async () => {
      mountedAfter(null);
      expect(
        await body().findByRole("heading", {
          name: "The daemon is not reachable",
        }),
      ).toBeDefined();
      expect(document.querySelector("[data-refreshing]")).toBeNull();
    });

    test("data with no root on a linked machine, before Home's first listing, is unheard: the machine you sit at rows not connected, and no new Home is offered", async () => {
      mounted({ stream: [{ ...fromDevboxFixture(), tendies: [] }] });
      expect(await outSeen()).toEqual({
        out: "unheard",
        newHome: "waits",
        rows: [["local", "notConnected"]],
      });
    });
  });

  describe("the first page, on the machine you sit at before Home is started", () => {
    const ALONE: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
      ],
    };
    const TWO: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
        { kind: "connected", machine: "devbox" },
      ],
    };
    const STUDIO_DOWN: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
        {
          kind: "notConnected",
          machine: "studio",
          lastConnected: null,
          reach: { kind: "trying" },
          redials: true,
        },
      ],
    };
    const STUDIO_UP: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
        { kind: "connected", machine: "studio" },
      ],
    };
    const MISSING = "~/.ssh/config is not there, so no ssh hosts are offered.";
    const DOWN = { kind: "down", since: "2026-11-11T11:00:00.000Z" };
    const question = () =>
      body().findByRole("heading", { name: "Where should Home run?" });
    const programsQuestion = () =>
      body().findByRole("heading", {
        name: "Which programs should Tendies use?",
      });
    const mainPress = () =>
      body().getByRole("button", { name: /^(Start Home|Connect to)/ });
    const inputsOf = (
      calls: readonly { readonly name: string; readonly input: unknown }[],
      name: string,
    ) => calls.filter((call) => call.name === name).map((call) => call.input);
    const placeRows = () =>
      [...document.querySelectorAll("[data-place]")].map((row) => [
        row.getAttribute("data-place"),
        row.querySelector('[role="radio"]')!.getAttribute("aria-label"),
      ]);
    const rowOf = (machine: string): HTMLElement =>
      body()
        .getByRole("radio", { name: machine })
        .closest("[data-place]") as HTMLElement;
    const hostsAre = (
      hosts: readonly string[],
      notes: readonly string[] = [],
    ): Script => ({ "machines.hosts": () => answered({ hosts, notes }) });
    const linkOf = (machine: string, link: unknown, start: unknown) => ({
      machine,
      host: `${machine}-host`,
      link,
      seen: null,
      build: null,
      start,
      ownHandOff: { kind: "clear" },
    });
    const linkedHere = (value: unknown): Script => ({
      "settings.listHere": () =>
        answered([
          {
            setting: {
              id: "machines.linked",
              path: [],
              label: "Linked machines",
              value,
              control: { kind: "json" },
            },
            heading: "Tend",
            job: tendJobListed("machines"),
            chosen: true,
            from: { kind: "machine" },
            above: { kind: "default" },
            critical: null,
            passes: null,
            aboveValue: {},
            default: {},
            items: null,
          },
        ]),
    });
    const DONE = () => answered({ kind: "done", done: {} });

    const FERN_AWAY = TendyId.spelled("t-fern");
    const LOFT_UNHEARD = {
      kind: "notConnected",
      machine: "the loft",
      lastConnected: null,
      reach: { kind: "trying" },
      redials: true,
    } as const;
    const WAITS_ON_LOFT = { kind: "waiting", machines: ["the loft"] } as const;
    const OFFERED = { kind: "offered" } as const;
    const awayTo = (
      loft: Data["machines"][number],
      newHome: NewHome,
    ): Data => ({
      ...ALONE,
      machines: [
        { kind: "here", machine: "local", newHome, unreached: null },
        loft,
      ],
      homesAway: [
        { home: FERN_AWAY, to: { kind: "machine", machine: "the loft" } },
      ],
    });
    const outPress = (name: string) => body().getByRole("button", { name });
    const LINKS_READ: Script = {
      ...NO_TRANSCRIPT,
      "machines.links": () => answered([]),
    };

    test("away to a machine not heard from: its row is not connected, Try again restarts it, and no new Home is offered", async () => {
      const { client } = mounted({
        stream: [awayTo(LOFT_UNHEARD, WAITS_ON_LOFT)],
        script: {
          ...NO_TRANSCRIPT,
          "machines.press": () =>
            answered({ kind: "done", done: { restarted: "the loft" } }),
        },
      });
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "waits",
        rows: [["the loft", "notConnected"]],
      });
      await act(async () => void fireEvent.click(outPress("Try again")));
      expect(inputsOf(client.calls, "machines.press")).toEqual([
        { machine: "the loft", verb: "restart" },
      ]);
    });

    test("away with no machine named still rows each linked machine", async () => {
      mounted({
        stream: [
          {
            ...awayTo(LOFT_UNHEARD, WAITS_ON_LOFT),
            homesAway: [{ home: FERN_AWAY, to: { kind: "unnamed" } }],
          },
        ],
      });
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "waits",
        rows: [["the loft", "notConnected"]],
      });
    });

    test("a connected machine the daemon still waits on is not offered a new Home", async () => {
      mounted({
        stream: [awayTo(LOFT_EMPTY, WAITS_ON_LOFT)],
        script: LINKS_READ,
      });
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "waits",
        rows: [["the loft", "connected"]],
      });
    });

    const LOFT_EMPTY = { kind: "connected", machine: "the loft" } as const;
    const HOME_SHOWN = fixture().tendies.find((one) => one.parent === null)!.id;
    const homeShown = (away: TendyId): Data => ({
      ...fixture(),
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "runs", machine: "local" },
          unreached: null,
        },
        LOFT_EMPTY,
      ],
      homesAway: [{ home: away, to: { kind: "machine", machine: "the loft" } }],
    });
    const homeBack = (): Data => homeShown(HOME_SHOWN);
    const homeNew = (): Data => homeShown(FERN_AWAY);

    test("once the daemon offers a new Home, the machine holds none, and the press leads to where Home should run", async () => {
      mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: LINKS_READ });
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "offered",
        rows: [["the loft", "holdsNoHome"]],
      });
      await act(
        async () => void fireEvent.click(outPress("Start a new, empty Home")),
      );
      expect(await question()).toBeDefined();
    });

    test("with no machine linked, the screen rows none and offers a new Home", async () => {
      mounted({
        stream: [
          {
            ...ALONE,
            homesAway: [{ home: FERN_AWAY, to: { kind: "unnamed" } }],
          },
        ],
        script: LINKS_READ,
      });
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "offered",
        rows: [],
      });
    });

    test("the old Home coming back while the place page is up ends the setup and shows Home, never its programs step", async () => {
      const { client, clock } = mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: LINKS_READ,
      });
      const anew = await body().findByRole("button", {
        name: "Start a new, empty Home",
      });
      await act(async () => void fireEvent.click(anew));
      await question();
      await act(async () => client.show(homeBack()));
      await waited(clock, 0);
      expect([
        body().queryAllByRole("tree", { name: "Gardens" }).length > 0,
        body().queryByRole("heading", { name: "Where should Home run?" }),
        body().queryByRole("heading", {
          name: "Which programs should Tendies use?",
        }),
      ]).toEqual([true, null, null]);
    });

    test("the old Home that came back and is moved away again shows the screen out of Home, not the setup left behind", async () => {
      const { client, clock } = mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: LINKS_READ,
      });
      await act(
        async () =>
          void fireEvent.click(
            await body().findByRole("button", {
              name: "Start a new, empty Home",
            }),
          ),
      );
      await question();
      await act(async () => client.show(homeBack()));
      await waited(clock, 0);
      await act(async () => client.show(awayTo(LOFT_EMPTY, OFFERED)));
      expect(await outSeen()).toEqual({
        out: "away",
        newHome: "offered",
        rows: [["the loft", "holdsNoHome"]],
      });
    });

    test("the Home this setup started goes on to its programs step", async () => {
      const { client } = mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: {
          ...LINKS_READ,
          "tendies.startHome": () =>
            answered({ kind: "done", done: { started: "t-home" } }),
        },
      });
      const anew = await body().findByRole("button", {
        name: "Start a new, empty Home",
      });
      await act(async () => void fireEvent.click(anew));
      await question();
      await act(async () => void fireEvent.click(mainPress()));
      await act(async () => client.show(homeNew()));
      expect(await programsQuestion()).toBeDefined();
    });

    test("a Start refused in words leaves the setup placing, so the old Home coming back afterwards ends it and shows Home", async () => {
      const why = "The loft could not start Home.";
      const { client, clock } = mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: {
          ...LINKS_READ,
          "tendies.startHome": () =>
            answered({
              kind: "refused",
              refusal: { kind: { kind: "invalid" }, why },
            }),
        },
      });
      const anew = await body().findByRole("button", {
        name: "Start a new, empty Home",
      });
      await act(async () => void fireEvent.click(anew));
      await question();
      await act(async () => void fireEvent.click(mainPress()));
      expect((await body().findByRole("alert")).textContent).toBe(why);
      await act(async () => client.show(homeBack()));
      await waited(clock, 0);
      expect([
        body().queryAllByRole("tree", { name: "Gardens" }).length > 0,
        body().queryByRole("heading", { name: "Where should Home run?" }),
        body().queryByRole("heading", {
          name: "Which programs should Tendies use?",
        }),
      ]).toEqual([true, null, null]);
    });

    test("a machine only the links name, whose start failed, has Try again on its row", async () => {
      const shed = linkOf("the shed", DOWN, {
        kind: "failed",
        why: "the ssh host the shed did not answer",
      });
      mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: { ...NO_TRANSCRIPT, "machines.links": () => answered([shed]) },
      });
      const row = await waitFor(
        () =>
          document.querySelector<HTMLElement>('[data-out-row="the shed"]') ??
          Promise.reject(new Error("no row for the shed")),
      );
      expect([
        row.dataset.stage,
        within(row).queryByRole("button", { name: "Try again" }) !== null,
      ]).toEqual(["failed", true]);
    });

    test("a machine whose start failed because it is signed out has Sign in beside Try again, and Sign in begins that machine's sign-in", async () => {
      const shed = linkOf(
        "the shed",
        { kind: "signedOut" },
        { kind: "failed", why: "the shed is signed out: sign in to it again" },
      );
      const { client } = mounted({
        stream: [awayTo(LOFT_EMPTY, OFFERED)],
        script: {
          ...NO_TRANSCRIPT,
          "machines.links": () => answered([shed]),
          "machines.signIn.underWay": () => answered(null),
          "machines.signIn.begin": () =>
            answered({
              key: "k-shed",
              page: {
                kind: "anywhere",
                url: "https://sign-in.example.test/shed",
              },
              code: { kind: "asked" },
            }),
        },
      });
      const row = await waitFor(
        () =>
          document.querySelector<HTMLElement>('[data-out-row="the shed"]') ??
          Promise.reject(new Error("no row for the shed")),
      );
      expect(
        within(row)
          .getAllByRole("button")
          .map((press) => press.textContent),
      ).toEqual(["Sign in", "Try again"]);
      await act(
        async () =>
          void fireEvent.click(
            within(row).getByRole("button", { name: "Sign in" }),
          ),
      );
      expect(inputsOf(client.calls, "machines.signIn.begin")).toEqual([
        { machine: "the shed" },
      ]);
    });

    test("the out screen reads the links again only while a row is connecting or failed", async () => {
      const readsOver = async (
        link: unknown,
        stage: string,
      ): Promise<number> => {
        const { client, ticks } = mounted({
          stream: [awayTo(LOFT_EMPTY, WAITS_ON_LOFT)],
          script: {
            ...NO_TRANSCRIPT,
            "machines.links": () => answered([link]),
          },
        });
        await waitFor(async () =>
          expect((await outSeen()).rows).toEqual([["the loft", stage]]),
        );
        await act(async () => ticks.tick(LINKS_EVERY_MS));
        await act(async () => ticks.tick(LINKS_EVERY_MS));
        const reads = inputsOf(client.calls, "machines.links").length;
        cleanup();
        return reads;
      };
      const reads = [
        await readsOver(
          linkOf("the loft", { kind: "connected" }, { kind: "steady" }),
          "connected",
        ),
        await readsOver(
          linkOf("the loft", DOWN, { kind: "starting" }),
          "connecting",
        ),
        await readsOver(
          linkOf("the loft", DOWN, { kind: "failed", why: "the disk is full" }),
          "failed",
        ),
      ];
      expect(reads).toEqual([1, 3, 3]);
    });

    test("Machine settings draws the Settings page holding Machines under its heading, with no rail, no Home, no tabs and no press to Health, and Back comes back to the screen", async () => {
      mounted({
        stream: [awayTo(LOFT_UNHEARD, WAITS_ON_LOFT)],
        script: {
          ...NO_TRANSCRIPT,
          "settings.listHere": () => answered([]),
          "code.yours": () => answered({ kind: "unnamed", from: "here" }),
        },
      });
      await outSeen();
      await act(async () => void fireEvent.click(outPress("Machine settings")));
      await waitFor(() =>
        expect(
          document.querySelector(
            '[data-settings] [data-settings-section="machines"] [data-machine-group="the loft"]',
          ),
        ).not.toBeNull(),
      );
      expect([
        body().queryAllByRole("tab").length,
        body().queryByRole("alert"),
        body().queryByRole("button", { name: "Health of every machine" }),
        body().queryByRole("navigation", { name: "Settings sections" }),
        body().getByRole("heading", { level: 1 }).textContent,
        body()
          .getAllByRole("heading", { level: 2 })
          .map((heading) => heading.textContent),
      ]).toEqual([0, null, null, null, "Settings", ["Machines"]]);
      await act(async () => void fireEvent.click(outPress("Back")));
      expect((await outSeen()).out).toBe("away");
    });

    test("with this machine alone, it asks where Home should run, offers this machine chosen, and one press with a glyph", async () => {
      mounted({ stream: [ALONE] });
      expect(await question()).toBeDefined();
      const choices = body().getAllByRole("radio");
      expect(
        choices.map((one) => [
          one.getAttribute("aria-label"),
          one.getAttribute("aria-checked"),
        ]),
      ).toEqual([["This machine", "true"]]);
      expect([
        mainPress().textContent,
        mainPress().querySelector("svg")?.dataset.glyph,
      ]).toEqual(["Start Home here", "sprout"]);
      expect(document.querySelector("[data-home-out]")).toBeNull();
    });

    test("a connected linked machine is a choice that says so, and the press starts Home on the one chosen", async () => {
      const { client } = mounted({
        stream: [TWO],
        script: {
          ...NO_TRANSCRIPT,
          "machines.links": () =>
            answered([
              linkOf("devbox", { kind: "connected" }, { kind: "steady" }),
            ]),
          "tendies.startHome": () =>
            answered({ kind: "done", done: { started: "t-home" } }),
        },
      });
      await question();
      await waitFor(() =>
        expect(
          body()
            .getAllByRole("radio")
            .map((one) => one.textContent),
        ).toEqual(["This machine", "devboxconnected"]),
      );
      await act(
        async () =>
          void fireEvent.click(body().getByRole("radio", { name: "devbox" })),
      );
      expect(mainPress().textContent).toBe("Start Home on devbox");
      await act(async () => void fireEvent.click(mainPress()));
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([
        { machine: "devbox" },
      ]);
    });

    test("a refused start says the daemon's words under the press, and choosing again clears them", async () => {
      const why =
        "Home already runs on devbox. Moving it to another machine is not built.";
      mounted({
        stream: [TWO],
        script: {
          ...NO_TRANSCRIPT,
          "tendies.startHome": () =>
            answered({
              kind: "refused",
              refusal: { kind: { kind: "invalid" }, why },
            }),
        },
      });
      await question();
      await act(async () => void fireEvent.click(mainPress()));
      expect((await body().findByRole("alert")).textContent).toBe(why);
      await act(
        async () =>
          void fireEvent.click(body().getByRole("radio", { name: "devbox" })),
      );
      expect(body().queryByRole("alert")).toBeNull();
    });

    test("with no ssh hosts found, it offers this machine and says why in the read's own words, and the hosts are asked once", async () => {
      const { client, ticks } = mounted({
        stream: [ALONE],
        script: { ...NO_TRANSCRIPT, ...hostsAre([], [MISSING]) },
      });
      await question();
      expect(await body().findByText(MISSING)).toBeDefined();
      ticks.tick(LINKS_EVERY_MS);
      ticks.tick(NOW_EVERY_MS);
      expect([
        placeRows(),
        inputsOf(client.calls, "machines.hosts").length,
      ]).toEqual([[["here", "This machine"]], 1]);
    });

    test("with ssh hosts, each not yet linked is offered under this machine and the linked ones, and choosing one makes the press read Connect to it", async () => {
      const { client } = mounted({
        stream: [TWO],
        script: {
          ...NO_TRANSCRIPT,
          ...hostsAre(["devbox", "studio", "attic"]),
        },
      });
      await question();
      await waitFor(() =>
        expect(placeRows()).toEqual([
          ["here", "This machine"],
          ["linked", "devbox"],
          ["host", "studio"],
          ["host", "attic"],
        ]),
      );
      await act(
        async () =>
          void fireEvent.click(body().getByRole("radio", { name: "attic" })),
      );
      expect([
        mainPress().textContent,
        mainPress().querySelector("svg") !== null,
      ]).toEqual(["Connect to attic", true]);
      expect(inputsOf(client.calls, "settings.writeHere")).toEqual([]);
    });

    test("Connect to X writes that host alone into machines.linked, beside what is linked, name and alias the same, and starts nothing", async () => {
      const { client } = mounted({
        stream: [TWO],
        script: {
          ...NO_TRANSCRIPT,
          ...hostsAre(["studio", "attic"]),
          ...linkedHere({ devbox: "devbox-host" }),
          "settings.writeHere": DONE,
        },
      });
      await question();
      await act(
        async () =>
          void fireEvent.click(
            await body().findByRole("radio", { name: "studio" }),
          ),
      );
      await act(async () => void fireEvent.click(mainPress()));
      await waitFor(() =>
        expect(inputsOf(client.calls, "settings.writeHere")).toEqual([
          {
            id: "machines.linked",
            path: [],
            value: { devbox: "devbox-host", studio: "studio" },
          },
        ]),
      );
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([]);
    });

    test("each stage of the first connection shows on its row in the link's words as the page reads it again, and Start Home on X waits until it is connected", async () => {
      const at: { link: unknown } = {
        link: linkOf("studio", DOWN, { kind: "asking" }),
      };
      const { client, ticks } = mounted({
        stream: [STUDIO_DOWN],
        script: {
          ...NO_TRANSCRIPT,
          "machines.links": () => answered([at.link]),
          "tendies.startHome": DONE,
        },
      });
      await question();
      await act(
        async () =>
          void fireEvent.click(body().getByRole("radio", { name: "studio" })),
      );
      const seen: (readonly [string | null, string | null, boolean])[] = [];
      const look = async (link: unknown, words: string) => {
        at.link = link;
        await act(async () => ticks.tick(LINKS_EVERY_MS));
        await waitFor(() =>
          expect(within(rowOf("studio")).getByRole("status").textContent).toBe(
            words,
          ),
        );
        seen.push([
          within(rowOf("studio")).getByRole("status").textContent,
          mainPress().textContent,
          (mainPress() as HTMLButtonElement).disabled,
        ]);
      };
      await look(
        linkOf("studio", DOWN, { kind: "asking" }),
        "asking studio what it runs",
      );
      await look(
        linkOf("studio", DOWN, {
          kind: "placing",
          build: "tracer.4",
          step: { kind: "fetching" },
        }),
        "studio is downloading Tend tracer.4",
      );
      await look(
        linkOf("studio", DOWN, { kind: "starting" }),
        "starting Tend on studio",
      );
      expect(seen).toEqual([
        ["asking studio what it runs", "Start Home on studio", true],
        ["studio is downloading Tend tracer.4", "Start Home on studio", true],
        ["starting Tend on studio", "Start Home on studio", true],
      ]);
      at.link = linkOf("studio", { kind: "connected" }, { kind: "steady" });
      await act(async () => client.show(STUDIO_UP));
      await waitFor(() =>
        expect(within(rowOf("studio")).getByText("connected")).toBeDefined(),
      );
      expect([
        mainPress().textContent,
        (mainPress() as HTMLButtonElement).disabled,
      ]).toEqual(["Start Home on studio", false]);
      await act(async () => void fireEvent.click(mainPress()));
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([
        { machine: "studio" },
      ]);
    });

    test("a failed connection says why on its row with a way to try again, which starts Tend there again", async () => {
      const why =
        "Tend did not start on studio: the ssh host studio did not answer";
      const { client } = mounted({
        stream: [STUDIO_DOWN],
        script: {
          ...NO_TRANSCRIPT,
          "machines.links": () =>
            answered([
              linkOf("studio", DOWN, {
                kind: "failed",
                why: "the ssh host studio did not answer",
              }),
            ]),
          "machines.press": DONE,
        },
      });
      await question();
      expect(await within(rowOf("studio")).findByText(why)).toBeDefined();
      const again = within(rowOf("studio")).getByRole("button", {
        name: "Try again",
      });
      expect(again.querySelector("svg")).not.toBeNull();
      await act(async () => void fireEvent.click(again));
      expect(inputsOf(client.calls, "machines.press")).toEqual([
        { machine: "studio", verb: "restart" },
      ]);
    });

    test("a linked machine is let go from its row with one press that takes it alone out of machines.linked", async () => {
      const { client } = mounted({
        stream: [STUDIO_DOWN],
        script: {
          ...NO_TRANSCRIPT,
          ...linkedHere({ devbox: "devbox-host", studio: "studio" }),
          "settings.writeHere": DONE,
        },
      });
      await question();
      const letGo = within(rowOf("studio")).getByRole("button", {
        name: "Let go of studio",
      });
      expect(letGo.querySelector("svg")).not.toBeNull();
      await act(async () => void fireEvent.click(letGo));
      await waitFor(() =>
        expect(inputsOf(client.calls, "settings.writeHere")).toEqual([
          { id: "machines.linked", path: [], value: { devbox: "devbox-host" } },
        ]),
      );
    });

    describe("once Home is started, the programs found", () => {
      const homeOn = (machine: string): Data => ({
        ...fixture(),
        tendies: fixture().tendies.map((one) =>
          one.parent === null ? { ...one, machine } : one,
        ),
      });
      const keptAs = (id: string, value: unknown) => ({
        setting: { id, path: [], label: id, value, control: { kind: "json" } },
        heading: "Tend",
        job: tendJobListed("gardens"),
        chosen: true,
        from: { kind: "chosen", at: "t-juniper" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
        items: null,
      });
      const listedAre = (programs: unknown, ladders: unknown): Script => ({
        "settings.list": () =>
          answered([
            keptAs("programs", programs),
            keptAs("models.ladders", ladders),
          ]),
      });
      const ON = {
        name: "claude-code",
        kind: "claude-code",
        machine: "local",
        executable: "/usr/local/bin/claude",
        on: true,
      };
      const LADDER = {
        name: "agents",
        rungs: [
          {
            program: "claude-code",
            credential: { kind: "own" },
            model: null,
            effort: null,
          },
        ],
        onWarning: "stay",
        returnOnReset: true,
        onRefusal: null,
        serves: ["rest"],
      };
      const mainOn = (program: string) => [
        {
          kind: "fallbacks",
          name: "Standard",
          applies: { kind: "everything" },
          accounts: [{ program, credential: { kind: "own" } }],
          models: [],
        },
      ];
      const QUESTION = "Which programs should Tendies use?";
      const SAFETY_QUESTION = "Should Safety check each call?";
      const GO_ON = "Go on to Safety";
      const SAYS =
        "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it.";
      const SKIPPED =
        "If you skip Safety, Tendies can run calls without review. You can turn it on later in Settings › Safety and permissions.";
      const safetyQuestion = () =>
        body().findByRole("heading", { name: SAFETY_QUESTION });
      const WRITTEN = (input: unknown) =>
        answered({
          kind: "done",
          done: { written: (input as { readonly id: string }).id },
        });
      const CALLED: Readonly<Record<string, string>> = {
        "claude-code": "Claude Code",
        opencode: "OpenCode",
        pi: "Pi",
      };
      const found = (adapter: string, path: string) => ({
        kind: "found",
        adapter,
        called: CALLED[adapter] ?? adapter,
        path,
      });
      const missing = (adapter: string) => ({
        kind: "missing",
        adapter,
        called: adapter,
      });
      const programRows = () =>
        [...document.querySelectorAll("[data-program]")].map((row) => [
          row.getAttribute("data-program"),
          row.textContent,
        ]);
      const startedThen = async (
        client: ReturnType<typeof fakeClient>,
        data: Data,
      ) => {
        await question();
        await act(async () => client.show(data));
        return programsQuestion();
      };

      test("on the machine you sit at: each found program by name, machine and path, none chosen for the person, and the line about settings", async () => {
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([], []),
            "machines.programs": () =>
              answered([
                found("claude-code", "/usr/local/bin/claude"),
                missing("pi"),
                found("opencode", "/opt/bin/opencode"),
              ]),
          },
        });
        await startedThen(client, homeOn("local"));
        await waitFor(() =>
          expect(programRows()).toEqual([
            [
              "local:claude-code",
              "Claude Code on this machine/usr/local/bin/claudeAdd",
            ],
            ["local:opencode", "OpenCode on this machine/opt/bin/opencodeAdd"],
          ]),
        );
        expect([
          inputsOf(client.calls, "machines.programs"),
          inputsOf(client.calls, "settings.write"),
          body().getByText("Programs can be added later in settings.").tagName,
        ]).toEqual([[{ machine: "local" }], [], "P"]);
      });

      test("each found program is drawn with the mark of its kind before its name", async () => {
        const all = [
          found("claude-code", "/c"),
          found("pi", "/p"),
          found("opencode", "/o"),
        ];
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([], []),
            "machines.programs": () => answered(all),
          },
        });
        await startedThen(client, homeOn("local"));
        await waitFor(() =>
          expect(document.querySelectorAll("[data-program]").length).toBe(3),
        );
        expect(
          [...document.querySelectorAll("[data-program]")].map(markBeside),
        ).toEqual(THREE_KINDS.map(markOf));
        expect(
          body().getByRole("button", { name: "Add Pi on this machine" }),
        ).toBeDefined();
      });

      test("on two machines when Home runs elsewhere, Home's first; one already listed says so, and a press adds another with what every entry has", async () => {
        const listed = [
          {
            name: "claude-code",
            kind: "claude-code",
            machine: "devbox",
            executable: "/home/fern/.local/bin/claude",
            on: true,
          },
        ];
        const programs = (input: unknown) =>
          answered(
            (input as { readonly machine: string }).machine === "devbox"
              ? [found("claude-code", "/home/fern/.local/bin/claude")]
              : [found("pi", "/usr/local/bin/pi")],
          );
        const { client } = mounted({
          stream: [TWO],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre(listed, [LADDER]),
            "machines.programs": programs,
            "settings.write": DONE,
          },
        });
        await startedThen(client, {
          ...homeOn("devbox"),
          machines: TWO.machines,
        });
        await waitFor(() =>
          expect(programRows().map(([key]) => key)).toEqual([
            "devbox:claude-code",
            "local:pi",
          ]),
        );
        expect(
          within(
            document.querySelector(
              '[data-program="devbox:claude-code"]',
            ) as HTMLElement,
          ).getByText("Added"),
        ).toBeDefined();
        const add = body().getByRole("button", {
          name: "Add Pi on this machine",
        });
        expect(add.querySelector("svg")).not.toBeNull();
        await act(async () => void fireEvent.click(add));
        await waitFor(() =>
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            {
              tendy: "t-juniper",
              id: "programs",
              path: [],
              value: [
                ...listed,
                {
                  name: "pi",
                  kind: "pi",
                  machine: "local",
                  executable: "/usr/local/bin/pi",
                  on: true,
                },
              ],
            },
          ]),
        );
      });

      test("the page stays on the programs step after Home is known, until Go on to Safety leaves it for the Safety step", async () => {
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([], []),
            "machines.programs": () => answered([missing("claude-code")]),
          },
        });
        await startedThen(client, fixture());
        expect(
          await body().findByText(
            "No program Tend has an adapter for was found on this machine.",
          ),
        ).toBeDefined();
        expect(body().queryByRole("tabpanel", { name: "Home" })).toBeNull();
        const next = body().getByRole("button", { name: GO_ON });
        expect(next.querySelector("svg")).not.toBeNull();
        await act(async () => void fireEvent.click(next));
        expect(await safetyQuestion()).toBeDefined();
        expect([
          body().queryByRole("heading", { name: QUESTION }),
          body().queryByRole("tabpanel", { name: "Home" }),
        ]).toEqual([null, null]);
      });

      describe("then the Safety step", () => {
        const OFFER = {
          id: "fern-large",
          name: "Fern Large",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          route: null,
          price: null,
          context: null,
          output: null,
          reasoning: null,
          images: null,
        };
        const PICKS = {
          entries: [
            {
              name: "claude-code",
              kind: "claude-code",
              shown: "Claude Code",
              on: true,
              models: {
                listed: { models: [OFFER], at: "2026-11-11T11:00:00.000Z" },
                failed: null,
              },
              accounts: [],
            },
          ],
          ladders: [],
        };
        const REVIEWER_MAPS = ["accounts", "models"].map((kind) => ({
          kind,
          name: "safety-reviewer",
          applies: { kind: "roles", roles: ["safety-reviewer"] },
        }));
        const setUpPress = () =>
          body().getByRole("button", { name: "Set up Safety" });
        const skipPress = () =>
          body().getByRole("button", { name: "Skip Safety" });
        const onSafety = async (script: Script) => {
          const mounting = mounted({
            stream: [ALONE],
            script: {
              ...NO_TRANSCRIPT,
              ...listedAre([ON], []),
              "machines.programs": () =>
                answered([found("claude-code", "/usr/local/bin/claude")]),
              "tendies.picks": () => answered(PICKS),
              "settings.write": WRITTEN,
              ...script,
            },
          });
          await startedThen(mounting.client, homeOn("local"));
          await act(
            async () =>
              void fireEvent.click(body().getByRole("button", { name: GO_ON })),
          );
          await safetyQuestion();
          return mounting;
        };

        test("comes after the programs step and says what Safety is, with nothing chosen and nothing written", async () => {
          const { client } = await onSafety({});
          const step = document.querySelector(
            "[data-first-page]",
          ) as HTMLElement;
          expect(step.getAttribute("data-first-page")).toBe("safety");
          expect(
            step.querySelector(
              '[data-wordmark][data-glyph-at="initial"] .sr-only',
            )?.textContent,
          ).toBe("Tend");
          expect(within(step).getByText(SAYS).tagName).toBe("P");
          expect(within(step).queryByText("Nothing is chosen yet.")).toBeNull();
          expect([
            setUpPress().hasAttribute("disabled"),
            skipPress().hasAttribute("disabled"),
            body().queryByText("Choose what the reviewer runs on first."),
          ]).toEqual([true, false, null]);
          expect(
            [
              setUpPress(),
              skipPress(),
              body().getByRole("button", {
                name: "Choose what the reviewer runs on",
              }),
            ].map((press) => press.querySelector("svg") !== null),
          ).toEqual([true, true, true]);
          expect([
            document.querySelectorAll(
              '[aria-checked="true"], [aria-pressed="true"]',
            ).length,
            inputsOf(client.calls, "settings.write"),
          ]).toEqual([0, []]);
        });

        test("Set up Safety, once the reviewer's program and model are picked, writes the reviewer's map and Reviews each call, then opens Home", async () => {
          const { client } = await onSafety({});
          await act(
            async () =>
              void fireEvent.click(
                body().getByRole("button", {
                  name: "Choose what the reviewer runs on",
                }),
              ),
          );
          const picker = await body().findByRole("dialog", {
            name: "What the reviewer runs on",
          });
          expect(
            within(picker).queryByText("What the reviewer runs on"),
          ).toBeNull();
          await act(
            async () =>
              void fireEvent.click(
                within(picker).getByRole("option", { name: /^Claude Code/ }),
              ),
          );
          await act(
            async () =>
              void fireEvent.click(
                within(picker).getByRole("option", { name: "Fern Large" }),
              ),
          );
          expect(
            body().getByText("Claude Code · Fern Large · no effort setting"),
          ).toBeDefined();
          await act(async () => void fireEvent.click(setUpPress()));
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
          expect(inputsOf(client.calls, "tendies.picks")[0]).toEqual({
            kind: "garden",
            garden: "t-juniper",
            machine: "local",
          });
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            {
              tendy: "t-juniper",
              id: "models.ladders",
              path: [],
              value: REVIEWER_MAPS.map((map) => expect.objectContaining(map)),
            },
            {
              tendy: "t-juniper",
              id: "gate.safety",
              path: [],
              value: "reviewing",
            },
            {
              tendy: "t-juniper",
              id: "first-run",
              path: [],
              value: "answered",
            },
          ]);
        });

        test("Skip says beforehand that every call runs unchecked and where to turn Safety on, writes Lets every call through, then opens Home", async () => {
          const { client } = await onSafety({});
          expect(body().getByText(SKIPPED).tagName).toBe("P");
          await act(async () => void fireEvent.click(skipPress()));
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
          expect([
            inputsOf(client.calls, "settings.write"),
            body().queryByRole("heading", { name: SAFETY_QUESTION }),
          ]).toEqual([
            [
              {
                tendy: "t-juniper",
                id: "gate.safety",
                path: [],
                value: "yolo",
                firstRun: true,
              },
              {
                tendy: "t-juniper",
                id: "first-run",
                path: [],
                value: "answered",
              },
            ],
            null,
          ]);
        });

        test("a refused write stays on the step and says the daemon's words", async () => {
          const why =
            "gate.safety is chosen in Home's settings, on the machine Home runs on";
          await onSafety({
            "settings.write": () =>
              answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why },
              }),
          });
          await act(async () => void fireEvent.click(skipPress()));
          expect((await body().findByRole("alert")).textContent).toBe(why);
          expect(
            body().getByRole("heading", { name: SAFETY_QUESTION }),
          ).toBeDefined();
        });

        test("Back returns to the programs step", async () => {
          await onSafety({});
          await act(
            async () =>
              void fireEvent.click(
                body().getByRole("button", { name: "Back to programs" }),
              ),
          );
          expect(await programsQuestion()).toBeDefined();
        });
      });

      test("until Home's settings are read no program is offered, so a press never writes over what Home keeps", async () => {
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            "machines.programs": () =>
              answered([found("claude-code", "/usr/local/bin/claude")]),
          },
        });
        await startedThen(client, homeOn("local"));
        await waitFor(() =>
          expect(inputsOf(client.calls, "machines.programs")).toHaveLength(1),
        );
        await act(async () => frame());
        expect([
          programRows(),
          body().getByRole("status").textContent,
          body().getByRole("button", { name: GO_ON }).tagName,
        ]).toEqual([[], "Looking for programs.", "BUTTON"]);
      });

      test("a press, where Home keeps no fallback map, adds the program and then the map main that serves every role on it", async () => {
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([], []),
            "machines.programs": () =>
              answered([found("claude-code", "/usr/local/bin/claude")]),
            "settings.write": WRITTEN,
          },
        });
        await startedThen(client, homeOn("local"));
        await act(
          async () =>
            void fireEvent.click(
              await body().findByRole("button", {
                name: "Add Claude Code on this machine",
              }),
            ),
        );
        await waitFor(() =>
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            { tendy: "t-juniper", id: "programs", path: [], value: [ON] },
            {
              tendy: "t-juniper",
              id: "models.ladders",
              path: [],
              value: mainOn("claude-code"),
            },
          ]),
        );
      });

      test("a program listed while no fallback map is kept is offered again, and its press adds the map alone", async () => {
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([ON], []),
            "machines.programs": () =>
              answered([found("claude-code", "/usr/local/bin/claude")]),
            "settings.write": WRITTEN,
          },
        });
        await startedThen(client, homeOn("local"));
        await act(
          async () =>
            void fireEvent.click(
              await body().findByRole("button", {
                name: "Add Claude Code on this machine",
              }),
            ),
        );
        await waitFor(() =>
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            {
              tendy: "t-juniper",
              id: "models.ladders",
              path: [],
              value: mainOn("claude-code"),
            },
          ]),
        );
      });

      test("a refused ladder says the daemon's words under the press", async () => {
        const why =
          "models.ladders cannot take that value: the ladder main's rung 1 names the program claude-code, which is not listed under Programs for this garden: list it there first";
        const write = (input: unknown) =>
          (input as { readonly id: string }).id === "models.ladders"
            ? answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why },
              })
            : WRITTEN(input);
        const { client } = mounted({
          stream: [ALONE],
          script: {
            ...NO_TRANSCRIPT,
            ...listedAre([], []),
            "machines.programs": () =>
              answered([found("claude-code", "/usr/local/bin/claude")]),
            "settings.write": write,
          },
        });
        await startedThen(client, homeOn("local"));
        await act(
          async () =>
            void fireEvent.click(
              await body().findByRole("button", {
                name: "Add Claude Code on this machine",
              }),
            ),
        );
        expect((await body().findByRole("alert")).textContent).toBe(why);
      });

      test("a window opened on a Home with no program on opens on the programs step until Safety is skipped", async () => {
        for (const [programs, ladders] of [
          [[], [LADDER]],
          [[{ ...ON, on: false }], [LADDER]],
        ] as const) {
          mounted({
            stream: [fixture()],
            script: {
              ...NO_TRANSCRIPT,
              ...listedAre(programs, ladders),
              "machines.programs": () =>
                answered([found("claude-code", "/usr/local/bin/claude")]),
              "settings.write": WRITTEN,
            },
          });
          expect(await programsQuestion()).toBeDefined();
          await act(
            async () =>
              void fireEvent.click(body().getByRole("button", { name: GO_ON })),
          );
          await act(
            async () =>
              void fireEvent.click(
                await body().findByRole("button", { name: "Skip Safety" }),
              ),
          );
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
          expect(body().queryByRole("heading", { name: QUESTION })).toBeNull();
          cleanup();
        }
      });

      test("first run answered in one window with no program added, a second window on that Home opens on the board, and a Home started but not yet answered still asks", async () => {
        const kept = [
          keptAs("programs", []),
          keptAs("models.ladders", [LADDER]),
        ];
        const write = (input: unknown) => {
          const { id, value } = input as {
            readonly id: string;
            readonly value: unknown;
          };
          kept.push(keptAs(id, value));
          return WRITTEN(input);
        };
        const script = {
          ...NO_TRANSCRIPT,
          "settings.list": () => answered(kept),
          "machines.programs": () =>
            answered([found("claude-code", "/usr/local/bin/claude")]),
          "settings.write": write,
        };
        mounted({ stream: [fixture()], script });
        expect(await programsQuestion()).toBeDefined();
        await act(
          async () =>
            void fireEvent.click(body().getByRole("button", { name: GO_ON })),
        );
        await act(
          async () =>
            void fireEvent.click(
              await body().findByRole("button", { name: "Skip Safety" }),
            ),
        );
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
        cleanup();
        const { client } = mounted({ stream: [fixture()], script });
        await waitFor(() =>
          expect(
            inputsOf(client.calls, "settings.list").length,
          ).toBeGreaterThan(0),
        );
        await act(async () => frame());
        expect([
          body().queryByRole("heading", { name: QUESTION })?.textContent ??
            null,
          body().queryByRole("tabpanel", { name: "Home" }) === null,
        ]).toEqual([null, false]);
        cleanup();
        mounted({
          stream: [fixture()],
          script: {
            ...script,
            "settings.list": () =>
              answered([
                keptAs("gate.safety", "yolo"),
                keptAs("programs", []),
                keptAs("models.ladders", [LADDER]),
              ]),
          },
        });
        expect(await programsQuestion()).toBeDefined();
      });

      test("a window opened on a Home that can answer goes to the board and never draws the programs step", async () => {
        const drawn: string[] = [];
        const watch = new MutationObserver(() => {
          if (document.body.textContent?.includes(QUESTION))
            drawn.push(QUESTION);
        });
        watch.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        const { client } = mounted({
          stream: [fixture()],
          script: { ...NO_TRANSCRIPT, ...listedAre([ON], [LADDER]) },
        });
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
        await waitFor(() =>
          expect(inputsOf(client.calls, "settings.list")).toHaveLength(1),
        );
        await act(async () => frame());
        watch.disconnect();
        expect(drawn).toEqual([]);
      });

      test("a window opened, or reloaded, on a Home that keeps a program on but no Accounts map goes to the board, as every window does", async () => {
        for (const ladders of [[], [{ ...LADDER, rungs: [] }]]) {
          mounted({
            stream: [fixture()],
            script: {
              ...NO_TRANSCRIPT,
              ...listedAre([ON], ladders),
              "machines.programs": () =>
                answered([found("pi", "/usr/local/bin/pi")]),
            },
          });
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
          await act(async () => frame());
          expect(body().queryByRole("heading", { name: QUESTION })).toBeNull();
          cleanup();
        }
      });

      test("a window opened, or reloaded, after Home is started, whose settings cannot be read, goes to the board", async () => {
        mounted({ stream: [fixture()] });
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
        expect([
          body().queryByRole("heading", { name: "Where should Home run?" }),
          body().queryByRole("heading", {
            name: "Which programs should Tendies use?",
          }),
        ]).toEqual([null, null]);
      });
    });
  });

  describe("when the daemon goes away after the board was shown", () => {
    const LOST_WORDS =
      "Tend has not been reachable since 11:30 AM. Trying again.";

    const goneAway = () => goneAwayOn({});
    const goneAwayOn = async (scene: Partial<Scene>) => {
      const shown = mounted(scene);
      await waitFor(() => gardenLine(MOSS));
      shown.client.reaches(false);
      await act(async () =>
        shown.client.breaks("the daemon ended the data stream"),
      );
      return shown;
    };

    test("keeps the board and says, in one line under it, since when Tend is not reachable and that the page is trying again", async () => {
      await goneAway();
      expect(gardenLine(MOSS)).toBeDefined();
      expect(
        body().queryByRole("heading", { name: "The daemon is not reachable" }),
      ).toBeNull();
      expect(within(lostLine()!).getByRole("status").textContent).toBe(
        LOST_WORDS,
      );
      expect(
        within(lostLine()!)
          .getByRole("button", { name: "Try now" })
          .querySelector("svg"),
      ).not.toBeNull();
    });

    test("the sidebar's foot names no machine while every machine is in reach, nor while Tend is not reachable", async () => {
      const shown = mounted({});
      await waitFor(() => gardenLine(MOSS));
      const footSays = (): string =>
        document.querySelector("[data-side-foot]")?.textContent ?? "no foot";
      const before = footSays();
      shown.client.reaches(false);
      await act(async () =>
        shown.client.breaks("the daemon ended the data stream"),
      );
      const lost = [
        lostLine() !== null,
        footSays(),
        within(
          document.querySelector<HTMLElement>("[data-side-foot]")!,
        ).queryByRole("button", { name: "Settings" }) !== null,
      ];
      shown.client.reaches(true);
      for (let second = 0; second < 3; second += 1)
        await waited(shown.clock, 1_000);
      await waitFor(() => expect(lostLine()).toBeNull());
      expect([
        before.includes("reach"),
        lost[0],
        String(lost[1]).includes("reach"),
        lost[2],
        footSays().includes("reach"),
      ]).toEqual([false, true, false, true, false]);
    });

    test("a stream the daemon ends cleanly is lost the same way", async () => {
      const { client } = mounted({});
      await waitFor(() => gardenLine(MOSS));
      client.reaches(false);
      await act(async () => client.ends());
      expect(within(lostLine()!).getByRole("status").textContent).toBe(
        LOST_WORDS,
      );
    });

    test("dials again after 1 and 2 seconds, and every 3 seconds after that", async () => {
      const { client, clock } = await goneAway();
      for (const wait of [1_000, 2_000, 3_000, 3_000, 3_000]) {
        const dialed = client.dials();
        await waited(clock, wait - 1);
        expect(client.dials()).toBe(dialed);
        await waited(clock, 1);
        expect(client.dials()).toBe(dialed + 1);
      }
    });

    test("however long the daemon was away, the board comes back within 3 seconds of it answering again", async () => {
      const { client, clock } = await goneAway();
      for (let second = 0; second < 60; second += 1) await waited(clock, 1_000);
      expect(lostLine()).not.toBeNull();
      client.reaches(true);
      for (let second = 0; second < 3; second += 1) await waited(clock, 1_000);
      await waitFor(() => expect(lostLine()).toBeNull());
      expect(gardenLine(MOSS)).toBeDefined();
    });

    test("data arriving takes the line away, and the next loss starts again at 1 second", async () => {
      const { client, clock } = await goneAway();
      await waited(clock, 1_000);
      await waited(clock, 2_000);
      client.reaches(true);
      await waited(clock, 4_000);
      await waitFor(() => expect(lostLine()).toBeNull());
      client.reaches(false);
      await act(async () => client.breaks("the daemon ended the data stream"));
      expect(lostLine()).not.toBeNull();
      const dialed = client.dials();
      await waited(clock, 999);
      expect(client.dials()).toBe(dialed);
      await waited(clock, 1);
      expect(client.dials()).toBe(dialed + 1);
    });

    test("Try now dials at once and the wait it cut short dials nothing", async () => {
      const { client, clock } = await goneAway();
      const dialed = client.dials();
      await act(async () =>
        fireEvent.click(
          within(lostLine()!).getByRole("button", { name: "Try now" }),
        ),
      );
      expect(client.dials()).toBe(dialed + 1);
      await waited(clock, 1_000);
      expect(client.dials()).toBe(dialed + 1);
    });

    test("a page that is closed while it waits leaves no timer and dials nothing more", async () => {
      const { client, clock, view } = await goneAway();
      const dialed = client.dials();
      await act(async () => view.unmount());
      expect(clock.pending()).toEqual([]);
      await waited(clock, 60_000);
      expect(client.dials()).toBe(dialed);
    });

    test("a page closed while its stream is live leaves no timer and dials nothing more", async () => {
      const { client, clock, view } = mounted({});
      await waitFor(() => gardenLine(MOSS));
      await act(async () => view.unmount());
      expect(clock.pending()).toEqual([]);
      await waited(clock, 60_000);
      expect(client.dials()).toBe(1);
    });

    test("ages on the board keep following the page's clock while the line shows, and the line keeps the time Tend was lost", async () => {
      const { clock, ticks } = await goneAwayOn({
        stream: [startedWhenActive(fixture())],
      });
      await waited(clock, 60 * 60_000);
      await waited(clock, 60 * 60_000);
      act(() => ticks.tick(NOW_EVERY_MS));
      expect(ageOn(MOSS)).toBe("2h");
      expect(within(lostLine()!).getByRole("status").textContent).toBe(
        LOST_WORDS,
      );
    });

    test("the garden in view stays in view through the loss and after the daemon is back, with no press", async () => {
      const { client, clock } = mounted({});
      await waitFor(() => gardenLine(MOSS));
      fireEvent.click(gardenLine(MOSS));
      client.reaches(false);
      await act(async () => client.breaks("the daemon ended the data stream"));
      expect(selected()).toBe("Moss");
      client.reaches(true);
      await waited(clock, 1_000);
      await waitFor(() => expect(lostLine()).toBeNull());
      expect(selected()).toBe("Moss");
    });

    test("a draft typed before the loss is in its box while the line shows and after the daemon is back", async () => {
      const { client, clock } = mountedWide({});
      fireEvent.click(await waitFor(() => gardenLine(MOSS)));
      fireEvent.change(
        await within(talk()).findByRole("textbox", { name: "Message" }),
        { target: { value: "half a thought" } },
      );
      client.reaches(false);
      await act(async () => client.breaks("the daemon ended the data stream"));
      expect(
        (
          within(talk()).getByRole("textbox", {
            name: "Message",
          }) as HTMLTextAreaElement
        ).value,
      ).toBe("half a thought");
      client.reaches(true);
      await waited(clock, 1_000);
      await waitFor(() => expect(lostLine()).toBeNull());
      expect(
        (
          within(talk()).getByRole("textbox", {
            name: "Message",
          }) as HTMLTextAreaElement
        ).value,
      ).toBe("half a thought");
    });

    test("a late first line on reconnect preserves the mounted composer and edits until Try now succeeds", async () => {
      let arrives = true;
      const { client, clock } = mountedWith(
        {},
        HOME_OPENING,
        { runs: [] },
        null,
        "other",
        WINDOW_REACH,
        NOWHERE_OUTSIDE,
        TURNS_AT_ONCE,
        (client, clock) =>
          firstLineWithin(
            {
              ...client,
              data: (signal, seen) =>
                client.data(signal, (data) => {
                  if (arrives) seen(data);
                }),
            },
            clock,
            START_LIMIT_MS,
          ),
      );
      fireEvent.click(await waitFor(() => gardenLine(MOSS)));
      const field = (await within(talk()).findByRole("textbox", {
        name: "Message",
      })) as HTMLTextAreaElement;
      fireEvent.change(field, { target: { value: "half a thought" } });
      arrives = false;
      await act(async () => client.ends());
      await waited(clock, 1_000);
      await waited(clock, START_LIMIT_MS);
      expect(within(talk()).getByRole("textbox", { name: "Message" })).toBe(
        field,
      );
      expect(field.value).toBe("half a thought");
      expect(
        body().queryByRole("heading", {
          name: "Still waiting for the gardens",
        }),
      ).toBeNull();
      fireEvent.change(field, {
        target: { value: "a thought kept through the wait" },
      });
      arrives = true;
      await act(async () =>
        fireEvent.click(
          within(lostLine()!).getByRole("button", { name: "Try now" }),
        ),
      );
      expect(lostLine()).toBeNull();
      expect(within(talk()).getByRole("textbox", { name: "Message" })).toBe(
        field,
      );
      expect(field.value).toBe("a thought kept through the wait");
    });
  });
});

describe("where a new Tendy runs, and what is as last heard", () => {
  const EMBER = TendyId.spelled("t-ember");
  const STARTED = {
    ...NO_TRANSCRIPT,
    "tendies.start": () =>
      answered({ kind: "done", done: { started: SPROUT } }),
  };
  const LAST = "last heard 5m ago";
  const fetched = (data: Data): Data => ({
    ...data,
    repositories: data.repositories.map((one) => ({
      ...one,
      repository: "git@github.com:you/shelf.git",
    })),
  });
  const connectedFromDevbox = (): Data => ({
    ...fromDevboxFixture(),
    machines: [
      {
        kind: "here",
        machine: "devbox",
        newHome: { kind: "offered" },
        unreached: null,
      },
      { kind: "connected", machine: "local" },
    ],
  });
  const spawnOnHome = async (): Promise<HTMLElement> => {
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    return body().getByRole("region", { name: "New Tendy in Home" });
  };
  const startWith = async (dialog: HTMLElement) => {
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
  };
  const choose = async (dialog: HTMLElement, from: string, to: string) => {
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: from })),
    );
    const offered = body()
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: to })),
    );
    return offered;
  };

  test("with one machine the dialog offers no choice of where, and starts on the parent's machine", async () => {
    const { client } = mounted({
      script: STARTED,
      stream: [
        {
          ...fixture(),
          machines: [
            {
              kind: "here",
              machine: "local",
              newHome: { kind: "offered" },
              unreached: null,
            },
          ],
        },
      ],
    });
    const dialog = await spawnOnHome();
    expect(within(dialog).queryByText("Machine")).toBeNull();
    await startWith(dialog);
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: JUNIPER,
        name: null,
        brief: "Add the products test",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
  });

  test("with two it offers each machine, the parent's chosen at first, and the start goes to the machine chosen", async () => {
    const { client } = mounted({
      stream: [fetched(fixture())],
      script: STARTED,
    });
    const dialog = await spawnOnHome();
    expect(await choose(dialog, "This machine", "devbox")).toEqual([
      "This machine",
      "devbox",
    ]);
    await startWith(dialog);
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: JUNIPER,
        name: null,
        brief: "Add the products test",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
  });

  test("a Tendy spawned under one on devbox has devbox chosen at first", async () => {
    const { client } = mountedOn(
      { script: STARTED, stream: [fetched(fixture())] },
      openingOf([{ kind: "tendy", tendy: EMBER }], {
        kind: "tendy",
        tendy: EMBER,
      }),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Poppy"));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Poppy" });
    expect(
      within(dialog).getByRole("button", { name: "devbox" }),
    ).toBeDefined();
    await startWith(dialog);
    expect(callsTo(client, "tendies.start")).toEqual([
      {
        role: "builder",
        parent: EMBER,
        name: null,
        brief: "Add the products test",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]);
  });

  test("a machine whose link is down is still offered and says so, and choosing it is answered by the daemon's refusal, in the dialog opened again on that machine", async () => {
    const why = "the link to devbox is down, so tendies.start got no answer";
    mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () => failed(503, "machine", why),
      },
      stream: [fetched(linkDownFixture())],
    });
    const dialog = await spawnOnHome();
    expect(await choose(dialog, "This machine", `devbox · ${LAST}`)).toEqual([
      "This machine",
      `devbox · ${LAST}`,
    ]);
    await startWith(dialog);
    const again = await body().findByRole("region", {
      name: "New Tendy in Home",
    });
    await within(again).findByText(why);
    expect(
      within(again).getByRole("button", { name: `devbox · ${LAST}` }),
    ).toBeDefined();
  });

  test("from devbox with the link to Home down, Home's Tendies say they are as last heard, and a frame in which the link is back removes the words", async () => {
    const { client } = mounted({ stream: [fromDevboxFixture()] });
    await waitFor(() => gardenLine(MOSS));
    expect(heardOn(MOSS)).toEqual(LAST);
    act(() => client.show(connectedFromDevbox()));
    await waitFor(() => expect(heardOn(MOSS)).toBeNull());
  });

  test("the settings page read from devbox says above Home's settings that they are as last heard, and when, until the link is back", async () => {
    const { client } = mountedOn(
      { stream: [fromDevboxFixture()] },
      openingOf([{ kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    const panel = await body().findByRole("tabpanel", { name: "Settings" });
    const line = () => panel.querySelector("[data-heard]");
    expect([
      line()?.textContent,
      line()?.querySelector("svg") !== null,
    ]).toEqual(["Home's settings as last heard 5m ago.", true]);
    act(() => client.show(connectedFromDevbox()));
    await waitFor(() => expect(line()).toBeNull());
  });

  test("the settings page at Home says nothing new while a link to another machine is down", async () => {
    mountedOn(
      { stream: [linkDownFixture()] },
      openingOf([{ kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    const panel = await body().findByRole("tabpanel", { name: "Settings" });
    expect(panel.querySelector("[data-heard]")).toBeNull();
  });
});

describe("a question from a Tendy you are not looking at", () => {
  const EMBER = TendyId.spelled("t-ember");
  const askFrom = (
    data: Data,
    from: TendyId,
    id: string,
    words: string,
  ): Data => ({
    ...data,
    asks: [
      ...data.asks,
      {
        ...data.asks[0]!,
        id: CallId.spelled(id),
        from,
        wants: withQuestions(data.asks[0]!.wants, [
          {
            question: words,
            options: [],
            several: false,
            ownWords: "shown",
            settings: null,
          },
        ]),
      },
    ],
  });

  const alerted = (
    opening: Opening,
    alerts: (world: Alerted) => Alerts,
    script: Script,
  ) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script,
      stream: [fixture()],
    });
    const world: Alerted = { notes: [], focused: true };
    const scroll = fakeScroll();
    render(
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={opening}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{
          open: () => {},
          copy: async () => {},
          file: async () => ({ kind: "opened" }),
        }}
        leaves={{ random: () => 0, still: () => false }}
        turn={TURNS_AT_ONCE}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={scroll}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={alerts(world)}
        updates={null}
        overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    );
    const show = (data: Data) => act(async () => client.show(data));
    return { client, world, show, scroll };
  };

  type Alerted = { readonly notes: AskNote[]; focused: boolean };

  const mainAlerts = (world: Alerted): Alerts => ({
    kind: "main",
    notifier: { notify: async (note) => void world.notes.push(note) },
    pairing: { notify: async (note) => void world.notes.push(note) },
    focus: { focused: () => world.focused },
  });

  const notices = () => [
    ...document.querySelectorAll<HTMLElement>("[data-ask-notice]"),
  ];

  test("a refusal Safety raised, which waits as an assumption, raises a corner notice as any ask does, and Tend goes to it next", async () => {
    const refused = (data: Data): Data => ({
      ...data,
      waiting: [],
      asks: [
        {
          ...fixture().asks[0]!,
          id: CallId.spelled("ask-refused"),
          from: EMBER,
          wants: {
            kind: "answer",
            questions: [
              {
                question: 'Safety refused "make deploy-docs": let it run?',
                options: ["Allow once", "Always allow", "Refuse"].map(
                  (label) => ({
                    label,
                    consequence: label,
                    lean: false,
                    whole: null,
                  }),
                ),
                several: false,
                ownWords: "none",
                settings: null,
              },
            ],
            wait: { kind: "assumption", assumption: "it did not run" },
            holdsUp: null,
            answerBy: "2026-11-11T13:00:00Z",
            overdue: false,
            argument: { kind: "none" },
          },
        },
      ],
    });
    const { show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show({ ...fixture(), waiting: [], asks: [] });
    await show(refused(describedAs(fixture(), JUNIPER, OWN_ASKS)));
    const said = notices().map((notice) => notice.textContent ?? "");
    await tend();
    expect([
      said.length,
      said[0]?.includes('Safety refused "make deploy-docs"'),
      selected(),
    ]).toEqual([1, true, "Poppy"]);
  });

  test("a map two Tendies share raises one corner notice", async () => {
    const { show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    const shared = sharedMapFixture();
    await show({ ...shared, waiting: [], asks: [] });
    const fresh = shared.asks.map((ask, at) => ({
      ...ask,
      id: CallId.spelled(`ask-shared-${at}`),
    }));
    await show({ ...shared, waiting: [], asks: fresh });
    expect(notices().map((notice) => notice.textContent)).toEqual([
      expect.not.stringContaining("new questions"),
    ]);
  });

  test("a phone asking to pair opens the confirm over whatever page is showing, tells the system while Tend is not in front, and Pair answers it; a window of one board shows nothing", async () => {
    const ask = {
      id: "ask-1",
      name: "Rowan's iPhone",
      number: "482913",
      ends: "2026-11-11T12:02:00.000Z",
    };
    let asking: typeof ask | null = ask;
    const script: Script = {
      ...NO_TRANSCRIPT,
      "phone.state": () =>
        answered({
          on: true,
          relay: "https://relay.example",
          line: { kind: "up" },
          devices: [],
          pairing: null,
          ended: null,
          ask: asking,
          relayHere: { kind: "off" },
        }),
      "phone.approve": () => {
        asking = null;
        return answered({ kind: "done", done: { paired: "device-1" } });
      },
    };
    const main = alerted(
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      (world) => {
        world.focused = false;
        return mainAlerts(world);
      },
      script,
    );
    const confirm = await body().findByRole("alertdialog", {
      name: "Pair Rowan's iPhone?",
    });
    const said = [
      confirm.querySelector("[data-phone-ask-number]")?.textContent,
      main.world.notes,
    ];
    await act(async () =>
      fireEvent.click(within(confirm).getByRole("button", { name: "Pair" })),
    );
    await waitFor(() =>
      expect(callsTo(main.client, "phone.approve")).toEqual([
        { machine: "local", ask: "ask-1" },
      ]),
    );
    expect([said, document.querySelector("[data-phone-ask]")]).toEqual([
      [
        "482 913",
        [
          {
            title: "Pair Rowan's iPhone?",
            body: "Pair only if the phone shows 482 913.",
          },
        ],
      ],
      null,
    ]);
    cleanup();
    asking = ask;
    const board = alerted(HOME_OPENING, () => NO_ALERTS, script);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await tend();
    expect([
      document.querySelector("[data-phone-ask]"),
      callsTo(board.client, "phone.state"),
    ]).toEqual([null, []]);
  });

  test("the main window tells the system once when a machine crosses into out of reach and once when it is back; a window of one board tells nothing", async () => {
    const away = (alerting: boolean): Data => ({
      ...linkDownFixture(),
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
        {
          kind: "notConnected",
          machine: "devbox",
          lastConnected: null,
          reach: {
            kind: "down",
            since: "2026-11-11T11:00:00.000Z",
            cause: "no connection could be opened",
            alerting,
          },
          redials: true,
        },
      ],
    });
    const main = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await main.show(away(false));
    await main.show(away(true));
    await main.show(fixture());
    expect(main.world.notes).toEqual([
      {
        title: "devbox is out of reach",
        body: "devbox has been out of reach since 11:00 AM: no connection could be opened.",
      },
      { title: "devbox is back", body: "Tend reaches it again." },
    ]);
    cleanup();
    const board = alerted(HOME_OPENING, () => NO_ALERTS, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await board.show(away(true));
    await board.show(fixture());
    expect(board.world.notes).toEqual([]);
  });

  test("raises a corner notice whose Open shows that Tendy's tab with its ask card on the page, and none for a Tendy shown in a pane", async () => {
    const { show } = alerted(
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      mainAlerts,
      NO_TRANSCRIPT,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show(askFrom(fixture(), MOSS, "ask-moss", "Seen already?"));
    expect(notices()).toHaveLength(0);
    await show(
      askFrom(
        askFrom(fixture(), MOSS, "ask-moss", "Seen already?"),
        EMBER,
        "ask-ember",
        "Which branch on devbox?",
      ),
    );
    const notice = notices()[0]!;
    expect(notices()).toHaveLength(1);
    expect(notice.textContent).toContain("Which branch on devbox?");
    await act(async () =>
      fireEvent.click(within(notice).getByRole("button", { name: "Open" })),
    );
    await frame();
    expect(selected()).toBe(
      fixture().tendies.find((one) => one.id === EMBER)!.name,
    );
    expect(document.querySelector("[data-asks]")!.textContent).toContain(
      "Which branch on devbox?",
    );
  });

  test("a question from a Tendy Tend keeps for Settings raises a notice whose Open lands on Settings at that Tendy's section, with the question at the head of the section and that Tendy's bubble open in the corner", async () => {
    const { show, scroll } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    scroll.wide = 1440;
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show(keptGardensIn(fixture()));
    await show(
      askFrom(
        keptGardensIn(fixture()),
        SAFETY_KEEPER,
        "ask-safety",
        "Review with Opus from now on?",
      ),
    );
    const notice = notices().find((one) =>
      one.textContent?.includes("Review with Opus from now on?"),
    )!;
    await act(async () =>
      fireEvent.click(within(notice).getByRole("button", { name: "Open" })),
    );
    await frame();
    const bubble = await body().findByRole("dialog", {
      name: "Talking to Safety and permissions",
    });
    expect([
      selected(),
      bubble.hasAttribute("data-bubble"),
      document
        .querySelector('[data-settings-section="safety"] > [data-asks]')
        ?.textContent?.includes("Review with Opus from now on?"),
      body().queryByRole("tab", { name: "Safety and permissions" }),
    ]).toEqual(["Settings", true, true, null]);
  });

  test("a question from the Settings garden's own Tendy raises a notice whose Open lands on Settings at its top, with the question at the top of the page and that Tendy's bubble open in the corner", async () => {
    const { show, scroll } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    scroll.wide = 1440;
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show(keptGardensIn(fixture()));
    await show(
      askFrom(
        keptGardensIn(fixture()),
        SETTINGS_KEEPER,
        "ask-settings",
        "Tidy the models while you are at it?",
      ),
    );
    const notice = notices().find((one) =>
      one.textContent?.includes("Tidy the models while you are at it?"),
    )!;
    await act(async () =>
      fireEvent.click(within(notice).getByRole("button", { name: "Open" })),
    );
    await frame();
    const bubble = await body().findByRole("dialog", {
      name: "Talking to Settings",
    });
    expect([
      selected(),
      bubble.hasAttribute("data-bubble"),
      document
        .querySelector("[data-settings-measure] [data-asks]")
        ?.textContent?.includes("Tidy the models while you are at it?"),
      railAt(body().getByRole("tabpanel", { name: "Settings" })),
    ]).toEqual(["Settings", true, true, ["Overview"]]);
  });

  test("a background question and repeated window focus leave the active garden and its tabs alone, even after dismissing the notice", async () => {
    const { world, show } = alerted(
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      mainAlerts,
      NO_TRANSCRIPT,
    );
    await body().findByRole("tabpanel", { name: "Moss" });
    const tabs = () =>
      body()
        .getAllByRole("tab")
        .map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]);
    const before = tabs();
    world.focused = false;
    await show(
      askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"),
    );
    expect(world.notes).toHaveLength(1);
    expect(tabs()).toEqual(before);
    world.focused = true;
    fireEvent.focus(window);
    await frame();
    expect(tabs()).toEqual(before);
    fireEvent.click(
      within(notices()[0]!).getByRole("button", { name: "Dismiss" }),
    );
    fireEvent.focus(window);
    await frame();
    expect(tabs()).toEqual(before);
  });

  test("returning to a draft keeps it visible until the user opens the question, and leaves it ready to resume", async () => {
    const { world, show } = alerted(
      openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
      mainAlerts,
      NO_TRANSCRIPT,
    );
    fireEvent.click(await body().findByRole("button", { name: "New Tendy" }));
    const field = await body().findByRole("textbox", {
      name: "What it is for",
    });
    fireEvent.input(field, { target: { value: "Review receipts" } });
    world.focused = false;
    await show(askFrom(fixture(), MOSS, "ask-moss", "Which invoice?"));
    expect(world.notes).toHaveLength(1);
    world.focused = true;
    fireEvent.focus(window);
    await frame();
    expect(body().getByRole("textbox", { name: "What it is for" })).toBe(field);
    expect(notices()).toHaveLength(1);
    await act(async () =>
      fireEvent.click(
        within(notices()[0]!).getByRole("button", { name: "Open" }),
      ),
    );
    expect(
      body().queryByRole("textbox", { name: "What it is for" }),
    ).toBeNull();
    expect(
      body().getByRole("tabpanel", { name: "Moss" }).textContent,
    ).toContain("Which invoice?");
    fireEvent.click(body().getByRole("button", { name: /^Resume / }));
    expect(
      (
        body().getByRole("textbox", {
          name: "What it is for",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("Review receipts");
  });

  test("returning after several questions stays in Settings until Open takes you to Home", async () => {
    const { world, show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await act(async () =>
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-shell-side]")!,
        ).getByRole("button", { name: "Settings" }),
      ),
    );
    world.focused = false;
    await show(
      askFrom(
        askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"),
        MOSS,
        "ask-moss",
        "Ship it?",
      ),
    );
    const ember = fixture().tendies.find((one) => one.id === EMBER)!.name;
    expect(world.notes).toEqual([
      { title: ember, body: "Waiting: Which branch on devbox?" },
      {
        title: fixture().tendies.find((one) => one.id === MOSS)!.name,
        body: "Waiting: Ship it?",
      },
    ]);
    world.focused = true;
    fireEvent.focus(window);
    await frame();
    expect(selected()).toBe("Settings");
    expect(notices()).toHaveLength(1);
    await act(async () =>
      fireEvent.click(
        within(notices()[0]!).getByRole("button", { name: "Open" }),
      ),
    );
    await frame();
    expect(selected()).toBe("Home");
    expect(notices()).toHaveLength(0);
    expect(document.querySelector("[data-plots]")!.textContent).toContain(
      "Which branch on devbox?",
    );
  });

  test("an ask's notice sits in the frame over the garden, not fixed to the window, and New Tendy still opens its sheet", async () => {
    const { show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show(
      askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"),
    );
    const notice = notices()[0]!;
    const place = notice.closest<HTMLElement>("[data-notice-place]");
    expect([
      place?.closest("[data-shell]") !== null,
      notice.closest(".fixed") === null,
    ]).toEqual([true, true]);
    startTendy();
    expect(
      body().getByRole("region", { name: "New Tendy in Home" }),
    ).toBeDefined();
  });

  test("with the window away, a snoozed garden's questions post nothing, an awake Tendy's still does, and the wake posts nothing either", async () => {
    const { world, show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    world.focused = false;
    const asleep = askFrom(
      snoozedFixture(),
      EMBER,
      "ask-ember",
      "Which branch on devbox?",
    );
    await show(asleep);
    const posted = world.notes.map((note) => note.body);
    await show({
      ...asleep,
      snoozes: [],
      tendies: asleep.tendies.map((one) =>
        one.parent === asleep.backyards[0]!.garden
          ? { ...one, parent: MOSS }
          : one,
      ),
    });
    expect([posted, world.notes.map((note) => note.body)]).toEqual([
      ["Waiting: Which branch on devbox?"],
      ["Waiting: Which branch on devbox?"],
    ]);
  });

  test("at the wake, the one notice that it is back is the only notification: the questions it held while asleep post nothing", async () => {
    const { world, show } = alerted(HOME_OPENING, mainAlerts, NO_TRANSCRIPT);
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    world.focused = false;
    await show(snoozedFixture());
    const asleep = world.notes.length;
    await show(wokenIn(snoozedFixture()));
    expect([
      asleep,
      world.notes,
      notices().map((one) => one.textContent),
    ]).toEqual([
      0,
      [
        {
          title: "Rowan",
          body: "Look: Back from the Backyard: 2 decisions made alone, 1 question waiting.",
        },
      ],
      [
        "RowanBack from the Backyard: 2 decisions made alone, 1 question waiting.Open",
      ],
    ]);
  });

  test("a tab in a window of its own raises no corner notice and posts nothing", async () => {
    const { show } = alerted(
      openingOf([], { kind: "home" }),
      () => NO_ALERTS,
      NO_TRANSCRIPT,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-app]")).not.toBeNull(),
    );
    await show(
      askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"),
    );
    expect(notices()).toHaveLength(0);
    expect(document.querySelector("[data-ask-notices]")).toBeNull();
  });
});

describe("an ended Tendy's conversation", () => {
  const YARROW = TendyId.spelled("t-yarrow");
  const BRACKEN = TendyId.spelled("t-bracken");
  const RECEIPT = { id: "0a13cbcf", name: "sheet.csv", bytes: 2048 };
  const at = "2026-11-11T11:00:00.000Z";
  const rowsFor = (from: number, to: number): Row[] =>
    Array.from({ length: to - from }, (_, index) => ({
      n: from + index,
      at,
      row: {
        kind: "agent",
        words: `line ${from + index}`,
        ended: { kind: "whole" },
      } satisfies TranscriptRow,
    }));
  const gave: Row = {
    n: 60,
    at,
    row: {
      kind: "tool",
      tool: GIVE_CALL,
      called: { kind: "tend" },
      input: { kind: "said", input: { path: "/work/sheet.csv" } },
      output: JSON.stringify({ kind: "done", done: RECEIPT }),
      outcome: { kind: "done" },
      cut: { kind: "whole" },
      edits: NO_EDITS,
    },
  };
  const record = {
    kind: "done",
    id: "d-1",
    give: RECEIPT.id,
    machine: "devbox",
    tendy: YARROW,
    named: "Yarrow",
    name: "sheet.csv",
    label: null,
    bytes: 2048,
    at,
    path: "/Users/person/Downloads/Tend/yarrow/sheet.csv",
  };

  const archiveOpen = async (script: Script) => {
    const scroll = fakeScroll();
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.archived": () => answered(archivedFixture()),
        ...script,
      },
    });
    render(
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "archive" }], { kind: "archive" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{
          open: () => {},
          copy: async () => {},
          file: async () => ({ kind: "opened" }),
        }}
        leaves={{ random: () => 0, still: () => false }}
        turn={TURNS_AT_ONCE}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={scroll}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null}
        overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-archive-row="t-yarrow"]'),
      ).not.toBeNull(),
    );
    return { client, scroll };
  };

  const read = async (tendy: TendyId) => {
    await act(async () =>
      fireEvent.click(
        within(
          document.querySelector(
            `[data-archive-row="${tendy}"]`,
          ) as HTMLElement,
        ).getByRole("button", { name: "Read" }),
      ),
    );
    await waitFor(() =>
      expect(document.querySelector("[data-ended]")).not.toBeNull(),
    );
    await act(async () => frame());
  };

  test("Read opens its tab: its rows, read only, with earlier pages as a live one pages, and in place of the box who ended it, when and why, with Restore", async () => {
    const { client, scroll } = await archiveOpen({
      "tendies.transcript": (input) => {
        const asked = (
          input as {
            readonly at: { readonly kind: string; readonly row: number } | null;
          }
        ).at;
        if (asked === null)
          return answered({
            rows: [...rowsFor(50, 60), gave],
            older: { kind: "before", row: 50 },
            newer: null,
          });
        return answered({
          rows: rowsFor(40, 50),
          older: null,
          newer: { kind: "after", row: 49 },
        });
      },
      "downloads.list": () => answered([record]),
      "tendies.restore": () =>
        answered({ kind: "done", done: { restored: YARROW } }),
    });
    await read(YARROW);
    const surface = document.querySelector("[data-ended]") as HTMLElement;
    expect(selected()).toBe("Yarrow");
    expect(surface.textContent).toContain("line 59");
    expect(surface.querySelector("[data-ended-line]")!.textContent).toContain(
      "Yarrow was archived 10m ago by itself: Nothing left to fix.",
    );
    expect([
      surface.querySelector("textarea"),
      surface.querySelector("[data-conversation-asks]"),
      within(surface).queryByRole("button", { name: /Edit|Steer now|Send/ }),
    ]).toEqual([null, null, null]);
    await waitFor(() =>
      expect(
        within(surface).getByRole("button", { name: "Download again" }),
      ).toBeDefined(),
    );
    await act(async () => reachEarlier(scroll));
    await waitFor(() => expect(surface.textContent).toContain("line 40"));
    expect(callsTo(client, "tendies.transcript")).toEqual([
      { tendy: YARROW, at: null },
      { tendy: YARROW, at: { kind: "before", row: 50 } },
    ]);
    await act(async () =>
      fireEvent.click(
        within(
          surface.querySelector("[data-ended-line]") as HTMLElement,
        ).getByRole("button", { name: "Restore" }),
      ),
    );
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: YARROW }]);
  });

  test("a switch in its rows names each program as its garden's list shows it, read from the machine it ran on", async () => {
    const switched: Row = {
      n: 3,
      at,
      row: {
        kind: "switched",
        from: {
          program: ProgramName.spelled("claude-box"),
          credential: null,
          model: "opus-x",
          modelShown: "opus-x",
          effort: null,
        },
        to: {
          program: ProgramName.spelled("pi-box"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: [],
      },
    };
    const entry = (name: string, kind: string, shown: string) => ({
      name,
      kind,
      shown,
      on: true,
      models: null,
      accounts: [],
    });
    const { client } = await archiveOpen({
      "tendies.transcript": () =>
        answered({ rows: [switched], older: null, newer: null }),
      "tendies.picks": () =>
        answered({
          entries: [
            entry("claude-box", "claude-code", "Claude Code"),
            entry("pi-box", "pi", "Pi"),
          ],
          ladders: [],
        }),
    });
    await read(YARROW);
    const surface = document.querySelector("[data-ended]") as HTMLElement;
    await waitFor(() =>
      expect(
        [
          ...surface.querySelectorAll("[data-switch-routes] [data-route-said]"),
        ].map((side) => [
          side.querySelector("[role='img']")?.getAttribute("aria-label"),
          side.textContent,
        ]),
      ).toEqual([
        ["Claude Code", "opus-x"],
        ["Pi", "Pi"],
      ]),
    );
    expect(callsTo(client, "tendies.picks")).toContainEqual({
      kind: "garden",
      garden: "t-fern",
      machine: "devbox",
    });
  });

  test("a Tendy whose earlier life was not kept is read with no Restore, and one neither live nor archived keeps today's words", async () => {
    await archiveOpen({
      "tendies.transcript": () =>
        answered({ rows: rowsFor(0, 3), older: null, newer: null }),
    });
    await read(BRACKEN);
    const line = document.querySelector("[data-ended-line]") as HTMLElement;
    expect(within(line).queryByRole("button", { name: "Restore" })).toBeNull();
    expect(line.textContent).toContain(
      "Archived before Tend kept what a restore needs",
    );
  });
});

describe("a machine out of reach, on the page", () => {
  const REACH_CAUSE = "no connection could be opened";
  const outOf = (data: Data, alerting: boolean): Data => ({
    ...data,
    machines: data.machines.map((one) =>
      one.kind === "notConnected" && one.reach.kind === "down"
        ? { ...one, reach: { ...one.reach, alerting } }
        : one,
    ),
  });
  const banners = (): readonly string[] =>
    [...document.querySelectorAll("[data-out-of-reach]")].map(
      (one) => one.textContent ?? "",
    );
  const EMBER = TendyId.spelled("t-ember");

  test("an alerting machine draws its banner above the board, whose press redials that machine and shows a refusal in the strip", async () => {
    const { client } = mounted({
      stream: [outOf(linkDownFixture(), true)],
      script: {
        ...NO_TRANSCRIPT,
        "machines.press": () =>
          failed(409, "invalid", "Tend links no machine devbox"),
      },
    });
    await waitFor(() =>
      expect(banners()).toEqual([
        `devbox has been out of reach since 11:25 AM: ${REACH_CAUSE}.Try again now`,
      ]),
    );
    expect(
      document
        .querySelector("[data-out-of-reach]")!
        .compareDocumentPosition(
          body().getByRole("tabpanel", { name: "Home" }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await act(
      async () =>
        void fireEvent.click(
          body().getByRole("button", { name: "Try again now" }),
        ),
    );
    expect(callsTo(client, "machines.press")).toEqual([
      { machine: "devbox", verb: "reconnect" },
    ]);
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Tend links no machine devbox"),
    );
  });

  test("nothing is drawn for a machine away less than ten minutes, and the machine you sit at draws the machine you sit at without the press", async () => {
    mounted({ stream: [outOf(linkDownFixture(), false)] });
    await waitFor(() => gardenLine(MOSS));
    expect(banners()).toEqual([]);
    cleanup();
    mounted({ stream: [outOf(fromDevboxFixture(), true)] });
    await waitFor(() =>
      expect(banners()).toEqual([
        "the machine you sit at has been out of reach since 11:25 AM: it has not reached this machine again.",
      ]),
    );
    expect(body().queryByRole("button", { name: "Try again now" })).toBeNull();
  });

  test("a conversation with a Tendy on a machine away past two minutes says so, with Retry, in place of its own line's banner", async () => {
    const { client } = mountedOn(
      {
        stream: [outOf(linkDownFixture(), false)],
        script: {
          ...NO_TRANSCRIPT,
          "machines.press": () =>
            answered({ kind: "done", done: { redialled: "devbox" } }),
        },
      },
      openingOf([{ kind: "tendy", tendy: EMBER }], {
        kind: "tendy",
        tendy: EMBER,
      }),
      { runs: [] },
    );
    fireEvent.click(
      await body().findByRole("button", { name: "Say something to Poppy" }),
    );
    const conversation = await body().findByRole("region", {
      name: "Conversation with Poppy",
    });
    await waitFor(() =>
      expect(within(conversation).getByRole("alert").textContent).toBe(
        "devbox is unreachable. This chat stopped updating.Retry",
      ),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(conversation).getByRole("button", { name: "Retry" }),
        ),
    );
    expect(callsTo(client, "machines.press")).toEqual([
      { machine: "devbox", verb: "reconnect" },
    ]);
  });

  test("a signed-out machine's Sign in, once the daemon gives the page's address, draws its link above the frame, and the link opens that address through the window", async () => {
    const PAGE = "https://sign-in.example.test/authorize?client=box";
    const STARTED: SignInStarted = {
      key: "k-box",
      page: { kind: "anywhere", url: PAGE },
      code: { kind: "asked" },
    };
    const signedOut = (data: Data): Data => ({
      ...data,
      machines: data.machines.map((one) =>
        one.kind === "notConnected" && one.reach.kind === "down"
          ? {
              ...one,
              reach: {
                kind: "signedOut",
                since: one.reach.since,
                cause: "its sign-in has run out",
                alerting: true,
              },
            }
          : one,
      ),
    });
    const opened: string[] = [];
    let open: SignInOpen | null = null;
    const script: Script = {
      ...NO_TRANSCRIPT,
      "machines.signIn.underWay": () => answered(open),
      "machines.signIn.begin": () => {
        open = {
          started: STARTED,
          standing: { step: 0, status: { kind: "waiting" } },
        };
        return answered(STARTED);
      },
    };
    const { clock } = mountedWith(
      { stream: [signedOut(linkDownFixture())], script },
      HOME_OPENING,
      { runs: [] },
      null,
      "other",
      WINDOW_REACH,
      { ...NOWHERE_OUTSIDE, open: (href) => void opened.push(href) },
    );
    await act(
      async () =>
        void fireEvent.click(
          await body().findByRole("button", { name: "Sign in" }),
        ),
    );
    await waited(clock, 2_000);
    const link = body().queryByRole("link", { name: "Open the sign-in page" });
    const drawn = {
      failed:
        document.querySelector("[data-could-not-draw]")?.textContent ?? null,
      link: link?.getAttribute("href") ?? null,
      frame: document.querySelector("[data-frame-host]") !== null,
    };
    expect(drawn).toEqual({ failed: null, link: PAGE, frame: true });
    await act(
      async () =>
        void fireEvent.click(
          body().getByRole("link", { name: "Open the sign-in page" }),
        ),
    );
    expect(opened).toEqual([PAGE]);
  });
});

describe("a sidebar update that cannot draw", () => {
  test("leaves the out-of-reach banner and the frame intact", async () => {
    const unreadable = {
      revision: 1,
      phase: "idle",
      currentVersion: "0.1.1",
      get version(): null {
        throw new Error("the snapshot cannot be read");
      },
      token: null,
      downloaded: null,
      total: null,
      message: null,
      notes: null,
      staged: null,
      waiting: null,
      kept: null,
      refreshedFrom: null,
      build: "",
      running: "released",
      offered: null,
      page: null,
      offers: "released",
    } satisfies UpdateSnapshot;
    const port: UpdatesPort = {
      state: async () => unreadable,
      cancel: async () => unreadable,
      install: async () => unreadable,
      switchNow: async () => unreadable,
      retry: async () => unreadable,
      choose: async () => unreadable,
      subscribe: async () => () => {},
      builds: async () => ({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" }),
      restart: async () => {},
    };
    const away: Data = {
      ...linkDownFixture(),
      machines: linkDownFixture().machines.map((one) =>
        one.kind === "notConnected" && one.reach.kind === "down"
          ? { ...one, reach: { ...one.reach, alerting: true } }
          : one,
      ),
    };
    mountedWith(
      { stream: [away] },
      HOME_OPENING,
      { runs: [] },
      port,
      "other",
      WINDOW_REACH,
      NOWHERE_OUTSIDE,
    );
    await waitFor(() =>
      expect(document.querySelector("[data-could-not-draw]")).not.toBeNull(),
    );
    expect({
      line: document.querySelector("[data-could-not-draw]")?.textContent,
      banner: document.querySelector('[data-out-of-reach="devbox"]') !== null,
      home: body().queryByRole("tabpanel", { name: "Home" }) !== null,
      window: document.querySelector("[data-could-not-draw-window]"),
    }).toEqual({
      line: "The sidebar update could not draw: the snapshot cannot be read",
      banner: true,
      home: true,
      window: null,
    });
  });
});

describe("leaving", () => {
  const PALE_RUSH = TendyId.spelled("t-pale-rush");
  const FERN = TendyId.spelled("t-fern");
  const tabNames = (): readonly string[] =>
    [...document.querySelectorAll('[role="tab"]')].map(
      (one) => one.textContent?.trim() ?? "",
    );
  const REFUSED = "Thistle is still starting: end it once it has started";

  test("Archive takes a Tendy off the page before the daemon answers and closes its tab; a refusal brings them back, but not the tab", async () => {
    const { client } = mountedOn(
      {
        script: {
          ...NO_TRANSCRIPT,
          "tendies.end": () => failed(409, "invalid", REFUSED),
        },
      },
      openingOf([{ kind: "tendy", tendy: REED }], { kind: "home" }),
      { runs: [] },
    );
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull());
    expect(tabNames()).toContain("Thistle");
    const release = client.holds();
    await menuOf(gardenLine(REED), "Archive");
    expect([gardenLine(REED) === null, tabNames().includes("Thistle")]).toEqual(
      [true, false],
    );
    await act(async () => release());
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull());
    expect([
      strip()?.textContent?.includes(REFUSED),
      tabNames().includes("Thistle"),
    ]).toEqual([true, false]);
  });

  test("an answer that waits brings it back, and an ended Tendy stays gone once the data no longer lists it", async () => {
    const ending = { answer: waiting("call-9", "devbox") };
    const { client } = mounted({
      script: { ...NO_TRANSCRIPT, "tendies.end": () => ending.answer },
    });
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull());
    await menuOf(gardenLine(REED), "Archive");
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull());
    ending.answer = answered({ kind: "done", done: { ended: REED } });
    const release = client.holds();
    await menuOf(gardenLine(REED), "Archive");
    expect(gardenLine(REED)).toBeNull();
    await act(async () => release());
    expect(gardenLine(REED)).toBeNull();
    const without = fixture();
    await act(async () =>
      client.show({
        ...without,
        tendies: without.tendies.filter(
          (one) => one.id !== REED && one.id !== PALE_RUSH,
        ),
      }),
    );
    expect(gardenLine(REED)).toBeNull();
  });

  test("a Tendy with Tendies under it that are not its helpers stays on the page, and the daemon's refusal says why", async () => {
    const UNDER = "Fern has Tendies under it that have not ended: Poppy";
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => failed(409, "invalid", UNDER),
      },
    });
    await waitFor(() => expect(gardenLine(FERN)).not.toBeNull());
    const release = client.holds();
    await menuOf(gardenLine(FERN), "Archive");
    expect(gardenLine(FERN)).not.toBeNull();
    await act(async () => release());
    await waitFor(() => expect(strip()?.textContent).toContain(UNDER));
  });
});

describe("a Tendy's terminal in its tab", () => {
  const shellSaid = (said: readonly string[]): Script["terminals.read"] => {
    const reads = [
      ...said.map((text) => answered({ kind: "output", chunks: [btoa(text)] })),
      answered({ kind: "closed" }),
    ];
    return () => reads.shift() ?? answered({ kind: "closed" });
  };
  const TERMINAL: Script = {
    ...NO_TRANSCRIPT,
    "terminals.open": () => answered({ machine: "local" }),
    "terminals.read": shellSaid(["Moss$ "]),
    "tendies.end": () => answered({ kind: "done", done: { ended: MOSS } }),
  };

  test("a row's Open terminal opens the Tendy's terminal in a tab named for it, on a fresh lease; a shell that exits shows closed with Retry; archiving the Tendy closes the tab", async () => {
    const { client } = mounted({ script: TERMINAL });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Open terminal");

    await waitFor(() => expect(selected()).toBe("Terminal · Moss"));
    await waitFor(() =>
      expect(
        document
          .querySelector("[data-terminal-state]")
          ?.getAttribute("data-terminal-state"),
      ).toBe("closed"),
    );
    const [opened] = callsTo(client, "terminals.open") as readonly {
      readonly tendy: string;
      readonly lease: string;
      readonly rows: number;
      readonly cols: number;
    }[];
    expect([opened!.tendy, /^id-\d+$/.test(opened!.lease)]).toEqual([
      MOSS,
      true,
    ]);
    expect(
      callsTo(client, "terminals.read").every(
        (input) =>
          JSON.stringify(input) ===
          JSON.stringify({ tendy: MOSS, lease: opened!.lease }),
      ),
    ).toBe(true);
    expect(
      within(
        body().getByRole("tabpanel", { name: "Terminal · Moss" }),
      ).getByRole("status").textContent,
    ).toContain("closed · ");
    expect(
      within(
        body().getByRole("tabpanel", { name: "Terminal · Moss" }),
      ).getByRole("button", { name: "Retry" }),
    ).toBeDefined();

    await act(async () => {
      fireEvent.click(body().getByRole("tab", { name: /^Home/ }));
      await frame();
    });
    await menuOf(gardenLine(MOSS), "Archive");
    await waitFor(() =>
      expect(body().queryByRole("tab", { name: /Terminal · Moss/ })).toBeNull(),
    );
  });

  test("the terminal tab of Home is named Home, and a terminal tab whose Tendy is gone is dropped from a kept layout", async () => {
    const terminal = { kind: "terminal", tendy: JUNIPER } as const;
    const gone = {
      kind: "terminal",
      tendy: TendyId.spelled("t-gone"),
    } as const;
    const kept = JSON.stringify({
      panes: {
        kind: "leaf",
        id: 1,
        tabs: [{ kind: "home" }, terminal, gone],
        active: terminal,
        trail: { entries: [terminal], at: 0 },
      },
      focus: 1,
      minted: 1,
      tree: "shown",
    });
    mountedOn(
      { script: TERMINAL },
      { ...HOME_OPENING, place: { read: () => kept, write: () => {} } },
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Terminal · Home"));
    await waitFor(() =>
      expect(
        body()
          .getAllByRole("tab")
          .map((tab) => tab.textContent!.trim()),
      ).toEqual(["Home", "Terminal · Home"]),
    );
  });
});
